import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const root = fileURLToPath(new URL('..', import.meta.url))
const bin = join(root, 'connector/node_modules/@apify/mcpc/bin/mcpc')
const base = resolve(tmpdir())
const home = mkdtempSync(join(base, 'gvs-mcpc-loop-'))
const env = {
  MCPC_HOME_DIR: join(home, 'connection'), NO_COLOR: '1', HOME: home, USERPROFILE: home,
  APPDATA: home, LOCALAPPDATA: home, TMP: home, TEMP: home, NO_PROXY: '127.0.0.1'
}
for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'PATH', 'PATHEXT', 'ComSpec', 'PROGRAMFILES', 'ProgramFiles(x86)']) {
  if (process.env[key]) env[key] = process.env[key]
}
const session = '@gvs-' + randomUUID().slice(0, 12)
const tool = {
  name: 'creative_generate_speech',
  description: 'Local speech fixture, never calls a provider',
  inputSchema: {
    type: 'object',
    properties: { context: { type: 'string' }, voice_id: { type: 'string' }, prompt: { type: 'string' }, generations_count: { type: 'integer' } },
    required: ['context', 'voice_id', 'prompt']
  }
}
const args = { context: 'Local mock', voice_id: 'mock001', prompt: '[quietly] Thomas.\n第二行，"rain" 🌧', generations_count: 2 }
const data = { flow_id: 'local-flow', session_ids: ['mockA', 'mockB'] }
const calls = []
let authSent = false
const server = createServer(async (req, res) => {
  if (req.headers.authorization || req.headers.cookie) authSent = true
  if (req.url !== '/mcp') return res.writeHead(404).end()
  if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end()
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const { method, params, id } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (id === undefined) return res.writeHead(202).end()
  let result
  switch (method) {
    case 'initialize':
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'local-fixture', version: '1.0.0' } }
      break
    case 'ping': result = {}; break
    case 'tools/list': result = { tools: [tool] }; break
    case 'tools/call':
      calls.push({ name: params.name, arguments: params.arguments })
      result = { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
      break
  }
  const payload = result ? { result } : { error: { code: -32601, message: 'Method not found' } }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id, ...payload }))
})

function run(argv, body) {
  return new Promise((resolve, reject) => {
    const proc = execFile(process.execPath, [bin, '--json', ...argv], {
      cwd: root, env, windowsHide: true, timeout: 20000, maxBuffer: 5000000
    }, (err, out, stderr) => {
      if (err) return reject(Error([err.message, stderr, out].join('\n').slice(0, 2000)))
      if (argv[0] === 'connect' || argv[0] === 'close') return resolve()
      try { resolve(JSON.parse(out)) } catch { reject(Error('Invalid JSON from ' + argv.join(' '))) }
    })
    proc.stdin?.on('error', () => {})
    proc.stdin?.end(body === undefined ? '' : JSON.stringify(body))
  })
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/mcp'
  let connected = false
  try {
    await run(['connect', endpoint, session])
    connected = true
    console.log('connect OK')
    const schema = await run([session, 'tools-get', tool.name])
    assert.deepEqual(schema.inputSchema, tool.inputSchema)
    console.log('tools-get inputSchema OK')
    const result = await run([session, 'tools-call', tool.name, '--timeout', '100'], args)
    assert.deepEqual(calls, [{ name: tool.name, arguments: args }])
    assert.deepEqual(result.structuredContent, data)
    assert.deepEqual(JSON.parse(result.content[0].text), data)
    assert.equal(authSent, false)
    console.log('tools-call stdin UTF-8, timeout and response OK')
  } finally {
    if (connected) await run(['close', session])
    else await run(['close', session]).catch(() => {})
  }
  const state = await run([])
  assert.deepEqual(state.sessions, [])
  assert.deepEqual(state.profiles, [])
  console.log('close OK, isolated home has no sessions or profiles')
} finally {
  server.close()
  server.closeAllConnections()
  if (dirname(home) === base && home.startsWith(join(base, 'gvs-mcpc-loop-'))) {
    rmSync(home, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  }
}
