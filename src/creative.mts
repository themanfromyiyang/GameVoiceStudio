type Args = Record<string, unknown>
type Caller = {
  schema: (tool: string) => Promise<any>
  call: (tool: string, args: Args) => Promise<any>
}
type Row = Record<string, any>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,256}$/.test(v)
const incompatible = () => Error('ElevenLabs 工具参数不兼容，请检查连接和权限。')

// Only read machine-readable MCP content. Never expose server diagnostics or canvas links.
function records(reply: any): Row[] {
  if (!isRow(reply) || reply.isError) throw Error('ElevenLabs 操作失败。')
  const rows: Row[] = []
  function visit(value: unknown, depth = 0, key = '') {
    if (depth > 8 || rows.length >= 4096) return
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 4096)) visit(item, depth + 1, key)
    } else if (typeof value === 'string' && ['audio', 'audio_urls', 'media'].includes(key)) {
      rows.push({ audio_url: value })
    } else if (isRow(value)) {
      rows.push(value)
      for (const field of ['data', 'result', 'results', 'voices', 'items', 'sessions', 'generations', 'outputs', 'media', 'audio', 'audio_urls', 'files']) {
        if (Object.hasOwn(value, field)) visit(value[field], depth + 1, field)
      }
    }
  }
  visit(reply.structuredContent)
  if (Array.isArray(reply.content)) {
    for (const part of reply.content) {
      if (part?.type !== 'text' || typeof part.text !== 'string') continue
      try { visit(JSON.parse(part.text)) } catch { /* Not structured output. */ }
    }
  }
  return rows
}

function permittedURL(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\/(?:[a-z0-9-]+\.)*elevenlabsusercontent\.com\//i.test(value)
    || /[\s\\\u0000-\u001f]/.test(value) || value.length > 16384) return
  try {
    const url = new URL(value)
    if (!url.pathname || url.pathname === '/' || /\.(?:png|gif|webp|jpe?g|mp4|html?|json)$/i.test(url.pathname)) return
    url.hash = ''
    return url.href
  } catch { return }
}

function audioLinks(rows: Row[]) {
  const links = new Set<string>()
  for (const row of rows) {
    const type = row.mime_type ?? row.content_type ?? row.media_type ?? row.type
    if (typeof type === 'string' && /^(image|video|text|thumbnail|preview|canvas|application\/(?:json|pdf))/i.test(type)) continue
    for (const key of ['audio_url', 'download_url', 'url']) {
      const url = permittedURL(row[key])
      if (url) { links.add(url); break }
    }
  }
  return [...links].slice(0, 2)
}

function argsFor(schema: any, context: string) {
  const props = schema?.properties
  if (!isRow(props)) throw incompatible()
  const required: string[] = Array.isArray(schema.required) ? schema.required : []
  const args: Args = {}
  function set(keys: string[], value: unknown, essential = true) {
    const key = keys.find(k => required.includes(k) && Object.hasOwn(props, k)) ?? keys.find(k => Object.hasOwn(props, k))
    if (!key) {
      if (essential) throw incompatible()
      return
    }
    const spec = props[key]
    const type = Array.isArray(value) ? 'array' : typeof value
    const types = [spec?.type].flat()
    if (!isRow(spec) || (spec.type && !types.includes(type) && !(type === 'number' && types.includes('integer')))
      || (Object.hasOwn(spec, 'const') && spec.const !== value)
      || (Array.isArray(spec?.enum) && !spec.enum.includes(value))
      || (typeof value === 'number' && (value < spec.minimum || value > spec.maximum))
      || (typeof value === 'string' && (value.length < spec.minLength || value.length > spec.maxLength))) throw incompatible()
    args[key] = value
  }
  set(['context'], context, false)
  function done() {
    if (required.some(k => !Object.hasOwn(args, k))) throw incompatible()
    return args
  }
  return { props, required, set, done }
}

export function creative(caller: Caller) {
  async function voices(search: string) {
    const query = search.trim()
    const found = new Map<string, string>()
    let success = false
    for (const tool of ['creative_list_voices', 'voices_list_mine']) {
      try {
        const a = argsFor(await caller.schema(tool), 'Find a voice for game dialogue')
        const fields = ['search', 'query', 'search_term']
        const filtered = fields.some(k => Object.hasOwn(a.props, k))
        if (query || fields.some(k => a.required.includes(k))) a.set(fields, query, false)
        const rows = records(await caller.call(tool, a.done()))
        success = true
        for (const row of rows) {
          const id = row.voice_id ?? row.id
          const name = row.name ?? row.voice_name
          if (!validId(id) || typeof name !== 'string' || !name.trim() || name.length > 200 || /[\u0000-\u001f]/.test(name)) continue
          if (query && !filtered && !name.toLowerCase().includes(query.toLowerCase()) && id !== query) continue
          if (!found.has(id)) found.set(id, name.trim())
        }
      } catch { /* A workspace may only grant one of the two read tools. */ }
    }
    if (!success) throw Error('无法读取 ElevenLabs 音色，请检查授权。')
    return Array.from(found, ([id, name]) => ({ id, name }))
  }

  async function generate(voiceId: string, text: string) {
    if (!validId(voiceId) || typeof text !== 'string' || !text.trim()) throw Error('请先选择音色并填写台词。')
    const tool = 'creative_generate_speech'
    const status = 'creative_get_flow_run_status'
    const a = argsFor(await caller.schema(tool).catch(() => null), 'Generate two takes of one game dialogue line')
    a.set(['voice_id'], voiceId)
    a.set(['prompt', 'text', 'script'], text)
    const model = ['model_id', 'model'].find(k => isRow(a.props[k]))
    if (model) {
      const spec = a.props[model]
      const choices = Array.isArray(spec.enum) ? spec.enum : undefined
      if (/\[[^\]]+\]/.test(text) && (!choices || choices.includes('eleven_v3'))) a.set([model], 'eleven_v3')
      else if (a.required.includes(model)) a.set([model], spec.default || choices?.find((m: string) => m === 'eleven_multilingual_v2' || m === 'eleven_v3') || 'eleven_multilingual_v2')
    }
    const count = a.props.generations_count
    if (count) {
      const defaultCount = count.default ?? /defaults?\s*(?:to|:|=|is)?\s*(\d+)/i.exec(count.description)?.[1]
      if (Number(defaultCount) !== 2 || a.required.includes('generations_count')) {
        a.set(['generations_count'], count.type === 'string' ? '2' : 2)
      }
    }
    if (a.required.includes('estimate_only')) a.set(['estimate_only'], false)

    // A lost response may already have cost credits. Only poll the original run.
    const args = a.done()
    const takes = new Set<string>()
    try {
      let rows = records(await caller.call(tool, args))
      const run = rows.find(r => validId(r.flow_id) && Array.isArray(r.session_ids))
      let poll: Args | undefined
      const deadline = Date.now() + 180_000
      for (let attempt = 0; ; attempt++) {
        const links = audioLinks(rows)
        if (links.length === 2) return links
        for (const link of links) takes.add(link)
        const finished = rows.some(r => r.all_completed === true || r.has_failures === true)
        if (finished || takes.size === 2 || attempt >= 90 || !run || !run.session_ids.length || !run.session_ids.every(validId)) break
        if (takes.size && run.session_ids.length === 1 && !rows.some(r => r.all_completed === false)) break
        if (!poll) {
          const p = argsFor(await caller.schema(status), 'Check existing speech takes')
          p.set(['flow_id'], run.flow_id)
          p.set(['session_ids'], run.session_ids)
          if (p.required.includes('node_id') && validId(run.node_id)) p.set(['node_id'], run.node_id)
          poll = p.done()
        }
        const seconds = rows.find(r => Number.isFinite(r.poll_after_seconds))?.poll_after_seconds
        const wait = Math.max(0.25, seconds ?? 2) * 1000
        if (Date.now() + wait > deadline) break
        await new Promise(resolve => setTimeout(resolve, wait))
        rows = records(await caller.call(status, poll))
      }
    } catch { /* Exclude raw MCP responses and signed links from errors. */ }
    if (takes.size) return [...takes]
    throw Error('没有取得可用的配音文件，请先到 ElevenLabs 查看本次生成，避免重复扣费。')
  }

  return { voices, generate }
}
