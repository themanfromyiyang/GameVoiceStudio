// Only the test client talks HTTP, to a temporary server on loopback.
// The server uses a fake Responses transport. The real providers and DB are never opened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const mockKey = 'studio-test-director-only'
const card = {
  background: '沿海监听站的老手', personality: '关心藏在幽默里', speech: '爱用简短反问',
  relationships: '和 Thomas 合作了九年', performance: '近讲，轻轻压低尾音'
}
const brief = {
  line: 'PIER_004', mode: 'scene', scene: '小艇靠上东码头。', source: '', notes: '保留熟人默契'
}
const original = 'Keep low.\nStay with me.'

// This function is injected into the test server before it imports any providers.
function mockResponses() {
  const calls = []
  process.on('message', () => process.send(calls))
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url: String(url), method: init.method, body,
      auth: new Headers(init.headers).get('authorization') })
    if (init.body.includes('QA_QUOTA')) return new Response('studio-test-director-only', { status: 429 })
    const words = ['Keep low.', 'Stay down.', 'Heads down.']
    const versions = ['克制', '打趣', '急切'].map((title, i) => ({
      title, summary: '压低音量，强调安全。', mood: ['沉稳','轻松调侃','紧急'][i],
      lines: [
        { en: init.body.includes('QA_FIXED') ? words[0] : words[i], zh: '趴低。', cue: ['quietly','teasing','urgent'][i], note: '重读动词，句尾收住。' },
        { en: 'Stay with me.', zh: '跟紧我。', cue: 'lower', note: '停半拍后再开口。' }
      ]
    }))
    if (init.body.includes('QA_PARTIAL')) versions.pop()
    return Response.json({ status: 'completed', output: [{ type:'message',
      content:[{type:'output_text', text: JSON.stringify({versions})}] }] })
  }
}

async function start(dir) {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener,'listening')
  const {port} = listener.address()
  await new Promise(resolve => listener.close(resolve))
  const child = spawn(process.execPath, ['--input-type=module','-e',
    '(' + mockResponses + ")(); await import('./server.mts')"], {
    cwd, windowsHide: true, stdio: ['ignore','pipe','pipe','ipc'],
    env: {...process.env, GVS_DATA:dir, GVS_DOWNLOADS:dir, GVS_PORT:String(port),
      TMP:dir, TEMP:dir, OPENAI_API_KEY:'', ELEVENLABS_API_KEY:''}
  })
  const closed = once(child,'close')
  const stop = async () => {
    if (!child.killed && child.exitCode === null) child.kill()
    await closed
  }
  let log = ''
  child.stderr.on('data', data => { log += data })
  try {
    await Promise.race([once(child.stdout,'data',{signal:AbortSignal.timeout(20000)}),
      closed.then(()=>{throw Error('Server exited: ' + log)})])
    child.stdout.resume()
  } catch (e) { await stop(); throw e }
  const calls = async () => {
    const reply = once(child,'message',{signal:AbortSignal.timeout(3000)})
    child.send('calls')
    return (await reply)[0]
  }
  async function api(path, body, reject=false) {
    const options = body === undefined ? {} : {
      method:'POST', headers:{'x-gvs':'1','Content-Type':'application/json'}, body:JSON.stringify(body)
    }
    const response = await fetch('http://127.0.0.1:'+port+'/api/'+path,
      { ...options, redirect:'error', signal:AbortSignal.timeout(10000) })
    const data = await response.json()
    assert(!JSON.stringify(data).includes(mockKey), 'API exposed the credential')
    if (reject) {
      assert(response.status >= 400 && data.error, path + ' accepted invalid input')
    } else assert.equal(response.status,200,path+' '+(data.error || response.status))
    return data
  }
  return {api, calls, stop}
}

test('Director | profiles, writing, coaching and script history', async t=>{
  const base = await realpath(tmpdir())
  const dir = await mkdtemp(join(base,'gvs-director-test-'))
  let server
  t.after(async()=>{
    await server?.stop()
    const checked = await realpath(dir)
    assert.equal(dirname(checked),base)
    assert.match(basename(checked),/^gvs-director-test-[a-zA-Z0-9]{6}$/)
    await rm(checked,{recursive:true,maxRetries:4})
  })
  server = await start(dir)
  const {api,calls} = server
  const state = () => api('state')
  const initial = await state()
  const roleId = 'handler'
  const direct = (changes={}, reject=false) => api('direct',{
    roleId, confirm:true, brief:{...brief,...changes}
  },reject)
  const handler = initial.roles.find(role=>role.id===roleId)
  assert.equal(handler.engine,'ElevenWeb')
  assert.equal(initial.status.OpenAI,false)
  assert.equal(initial.status.ElevenLabs,false)
  const other = {...card,background:'PRIVATE_OTHER_ROLE'}
  const otherBrief = {...brief,scene:'PRIVATE_OTHER_SCENE'}
  const empty = {...brief,mode:'polish',scene:'',source:''}

  await t.test('independent character cards and incomplete drafts stay local', async()=>{
    assert.deepEqual(await api('card',{roleId,card}),card)
    await api('card',{roleId:'patrol',card:other})
    assert.deepEqual(await api('brief',{roleId,brief:empty}),empty)
    await api('brief',{roleId:'patrol',brief:otherBrief})
    const saved=await state()
    assert.deepEqual(saved.cards[roleId],card)
    assert.deepEqual(saved.cards.patrol,other)
    assert.deepEqual(saved.briefs[roleId],empty)
    assert.deepEqual(saved.briefs.patrol,otherBrief)
    assert.deepEqual(await api('brief',{roleId,brief}),brief)
    assert.deepEqual(await calls(),[])
  })
  await t.test('bad fields, unknown role, missing key and absent confirmation never call the model', async()=>{
    for(const k of Object.keys(card)) await api('card',{roleId,card:{...card,[k]:'x'.repeat(601)}},true)
    for(const patch of [{mode:'invalid'},{scene:'x'.repeat(2001)},{notes:'x'.repeat(601)},
      {source:'x'.repeat(1501)},{line:'../old'}]) {
      await api('brief',{roleId,brief:{...brief,...patch}},true)
    }
    await api('card',{roleId:'missing',card},true)
    await api('brief',{roleId:'missing',brief},true)
    await direct({},true)
    await api('keys',{OpenAI:mockKey})
    await api('direct',{roleId,brief},true)
    await api('direct',{roleId,brief,confirm:false},true)
    await api('direct',{roleId,brief,confirm:'true'},true)
    await api('direct',{roleId:'missing',brief,confirm:true},true)
    await direct({scene:'   '},true)
    await direct({mode:'polish',source:''},true)
    await direct({mode:'direct',source:'   '},true)
    assert.deepEqual(await calls(),[])
    const after = await state()
    assert.deepEqual(after.scripts,initial.scripts)
    assert.deepEqual(after.cards[roleId],card)
    assert.deepEqual(after.briefs[roleId],brief)
  })
  let run
  await t.test('only the selected profile goes to Astra and the generated alternatives leave the voice draft alone', async()=>{
    run=await direct({source:'PRIVATE_HIDDEN_SOURCE'})
    const requests=await calls()
    assert.equal(requests.length,1)
    const {url,method,auth,body}=requests[0]
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(method,'POST')
    assert.equal(auth,'Bearer '+mockKey)
    assert.equal(body.model,'gpt-6.3-astra')
    assert.equal(body.store,false)
    const sent=JSON.stringify(body)
    for(const value of [handler.name,handler.bio,...Object.values(card),brief.scene,brief.notes]) {
      assert(sent.includes(value),'missing profile or brief field: '+value)
    }
    for(const value of [mockKey,other.background,otherBrief.scene,handler.text.split('\n')[0],'PRIVATE_HIDDEN_SOURCE']) {
      assert(!sent.includes(value),'unexpected context sent to Astra')
    }
    assert(run.id && run.at)
    assert.equal(run.roleId,roleId)
    assert.deepEqual(run.card,card)
    assert.deepEqual(run.brief,brief)
    assert.equal(run.versions.length,3)
    assert.deepEqual(run.versions[0].lines[0],{en:'Keep low.',zh:'趴低。',cue:'quietly',note:'重读动词，句尾收住。'})
    const after=await state()
    assert.deepEqual(after.scripts,[run,...initial.scripts])
    assert.deepEqual(after.roles,initial.roles)
    assert.deepEqual(after.takes,initial.takes)
    assert.equal(after.status.ElevenLabs,false)
  })
  await t.test('provider failure and partial output create no records, reveal no key and cause no retries', async()=>{
    const before=await state()
    await direct({notes:'QA_QUOTA'},true)
    await direct({notes:'QA_PARTIAL'},true)
    // The test provider rewrites two of the opening lines unless QA_FIXED is present.
    await direct({mode:'direct',source:original},true)
    assert.equal((await calls()).length,4)
    const after=await state()
    for(const key of ['roles','cards','briefs','takes','scripts']) assert.deepEqual(after[key],before[key])
  })
  await t.test('polish and direct preserve independent snapshots, including the fixed English script', async()=>{
    const changed={...card,performance:'稍微放松，末尾加速'}
    await api('card',{roleId,card:changed})
    const polished=await direct({line:'PIER_005',mode:'polish',source:'低头，跟着我。'})
    const coached=await direct({line:'PIER_006',mode:'direct',source:original,notes:'QA_FIXED'})
    assert.deepEqual(coached.card,changed)
    assert(coached.id!==polished.id && polished.id!==run.id)
    for(const variant of coached.versions) assert.equal(variant.lines.map(l=>l.en).join('\n'),original)
    const after=await state()
    assert.deepEqual(after.scripts,[coached,polished,run,...initial.scripts])
    assert.deepEqual(after.roles,initial.roles)
    assert.deepEqual(after.takes,initial.takes)
    assert.deepEqual(after.briefs.patrol,otherBrief)
    assert.equal((await calls()).length,6)
  })
  await t.test('server restart persists all authored material and drops the session key',async()=>{
    const before=await state()
    await server.stop()
    assert(!(await readFile(join(dir,'studio.sqlite'))).includes(mockKey))
    server=await start(dir)
    const after=await server.api('state')
    assert.equal(after.status.OpenAI,false)
    assert.equal(after.status.ElevenLabs,false)
    for(const key of ['roles','cards','briefs','scripts','takes'])assert.deepEqual(after[key],before[key])
    assert.deepEqual(await server.calls(),[])
  })
})
