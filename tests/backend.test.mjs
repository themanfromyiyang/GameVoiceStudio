// Offline tests. The child gets a private SQLite directory and fake voice providers.
// Run from GameVoiceStudio with: node --test tests/backend.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaults } from '../src/shared.ts'
import { eleven, realtime } from '../src/providers.mts'

const root = fileURLToPath(new URL('../', import.meta.url))
const dummy = { ElevenLabs: 'mock-xi-voice-test', OpenAI: 'mock-realtime-test' }

// Simulate the actual wire events rather than replacing the provider functions.
class SimulatedRealtime extends EventEmitter {
  constructor(url, options) {
    super()
    assert.equal(new URL(url).searchParams.get('model'), 'gpt-realtime-2.1')
    assert.equal(options.headers.Authorization, 'Bearer mock-realtime-test')
    queueMicrotask(() => this.reply('session.created'))
  }
  reply(type, payload = {}) {
    this.emit('message', Buffer.from(JSON.stringify({ type, ...payload })))
  }
  send(raw) {
    const e = JSON.parse(raw)
    if (e.type === 'session.update') {
      assert.equal(e.session.audio.output.voice, 'cedar')
      assert.equal(e.session.audio.output.format.rate, 24000)
      this.reply('session.updated')
    } else if (e.type === 'conversation.item.create') {
      const text = JSON.parse(e.item.content[0].text)
      assert.equal(text.require_repeat_verbatim, true)
      this.line = text.response_text
    } else if (e.type === 'response.create') {
      assert.ok(this.line)
      this.reply('response.output_audio_transcript.delta', { delta: 'draft' })
      this.reply('response.output_audio_transcript.done', { transcript: this.line })
      for (const value of [38, 54]) {
        this.reply('response.output_audio.delta', { delta: Buffer.alloc(2400, value).toString('base64') })
      }
      this.reply('response.done', { response: { status: 'completed' } })
    } else assert.fail('Unknown event: ' + e.type)
  }
  close() { this.emit('close') }
}

async function simulatedHTTP(url, init) {
  const u = new URL(url)
  assert.equal(u.origin, 'https://api.elevenlabs.io')
  assert.equal(init.headers['xi-api-key'], 'mock-xi-voice-test')
  if (u.pathname === '/v2/voices') {
    assert.equal(u.searchParams.get('search'), 'Lauren & Co')
    return Response.json({ voices: [{ voice_id: 'fakeLauren', name: 'Lauren' }] })
  }
  assert.equal(u.pathname, '/v1/text-to-speech/fakeLauren')
  assert.equal(u.searchParams.get('output_format'), 'pcm_24000')
  assert.equal(init.method, 'POST')
  const body = JSON.parse(init.body)
  assert.equal(body.model_id, 'eleven_v3')
  if (body.text.includes('test quota')) return new Response('mock-xi-voice-test', { status: 429 })
  if (body.text.includes('test empty')) return new Response(Buffer.alloc(0))
  assert.match(body.text, /Thomas/)
  return new Response(Buffer.alloc(4800, 32), { headers: { 'Content-Type': 'audio/pcm' } })
}

// Only the subprocess has a fetch stub and a ws resolver. The test runner uses real
// loopback HTTP to check the same routes the UI calls.
const stubSocket = 'data:text/javascript,' + encodeURIComponent(
  "import {EventEmitter} from 'node:events'; import assert from 'node:assert/strict'; export default " + SimulatedRealtime
)
const childSource = [
  "import {registerHooks} from 'node:module'",
  "import assert from 'node:assert/strict'",
  "registerHooks({resolve(id,ctx,next) {return id === 'ws' ? {shortCircuit:true,url:" + JSON.stringify(stubSocket) + "} : next(id,ctx)}})",
  "globalThis.fetch = " + simulatedHTTP,
  "await import('./server.mts')"
].join(';\n')

async function freePort() {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const { port } = listener.address()
  await new Promise(resolve => listener.close(resolve))
  return port
}

async function start(dir) {
  const port = await freePort()
  const child = spawn(process.execPath, ['--input-type=module','-e',childSource], {
    cwd: root, windowsHide: true, stdio: ['ignore','pipe','pipe'],
    env: { ...process.env, GVS_DATA: dir, GVS_PORT: String(port), TEMP:dir, TMP:dir,
      OPENAI_API_KEY: '', ELEVENLABS_API_KEY: '' }
  })
  const closed = once(child, 'close')
  const stop = async () => {
    if (child.exitCode === null && !child.killed) child.kill()
    await closed
  }
  let error = ''
  child.stderr.on('data', chunk => { error += chunk })
  try {
    await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(30000) }),
      closed.then(() => { throw Error('Server exited: ' + error) })
    ])
  } catch (e) { await stop(); throw e }
  child.stdout.resume()
  const request = (path, options) => fetch('http://127.0.0.1:' + port + path, {
    signal: AbortSignal.timeout(10000), ...options
  })
  return { request, stop }
}

function sine(rate = 48000, seconds = .2) {
  const frames = Math.round(rate * seconds)
  const b = Buffer.alloc(44 + frames * 4)
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28)
  b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(frames * 4, 40)
  for (let i = 0; i < frames; i++) {
    b.writeInt16LE(Math.round(15000 * Math.sin(2 * Math.PI * i * 440 / rate)), 44 + i * 4)
    b.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * i * 880 / rate)), 46 + i * 4)
  }
  return b
}

function checkAudio(b, seconds) {
  assert.equal(b.toString('ascii',0,4), 'RIFF')
  assert.equal(b.toString('ascii',8,16), 'WAVEfmt ')
  assert.equal(b.readUInt32LE(4), b.length - 8)
  assert.equal(b.readUInt16LE(20), 1)
  assert.equal(b.readUInt16LE(22), 1)
  assert.equal(b.readUInt32LE(24), 24000)
  assert.equal(b.readUInt16LE(34), 16)
  assert.equal(b.readUInt32LE(40), b.length - 44)
  assert.equal((b.length - 44) / 2, Math.round(seconds * 24000))
  let peak = 0
  for (let i = 44; i < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)))
  assert.ok(peak > 100 && peak < 32767, 'unexpected absolute peak ' + peak)
}

test('Local studio | private server with simulated cloud services', async t => {
  const base = await realpath(tmpdir())
  const dir = await mkdtemp(join(base, 'gamevo-backend-test-'))
  let server
  t.after(async () => {
    await server?.stop()
    const resolved = await realpath(dir)
    assert.equal(dirname(resolved), base)
    assert.match(basename(resolved), /^gamevo-backend-test-[a-zA-Z0-9]{6}$/)
    await rm(resolved, { recursive: true, maxRetries: 4 })
  })
  server = await start(dir)
  const json = async (path, expected = 200, opts = {}) => {
    const res = await server.request(path, opts)
    const data = await res.json()
    assert.equal(res.status, expected, path + ' ' + (data.error || res.status))
    if (expected >= 400) assert.ok(data.error)
    return data
  }
  const state = () => json('/api/state')
  const post = (path, body, expected = 200) => json('/api/' + path, expected, {
    method: 'POST', headers: { 'Content-Type':'application/json', 'x-gvs':'1' }, body:JSON.stringify(body)
  })
  const audio = async (id, fx = 'Clean') => {
    const res = await server.request('/api/audio?id=' + id + '&fx=' + fx)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^audio\/wav/)
    return Buffer.from(await res.arrayBuffer())
  }
  const importClip = (role, wav, status = 200) => json('/api/import', status, {
    method: 'POST', headers: { 'x-gvs':'1', 'content-type':'audio/wav',
    'x-role': encodeURIComponent(JSON.stringify(role)) }, body:wav
  })
  const initial = await state()
  const [reference] = initial.takes
  const handler = initial.roles.find(r => r.id === 'handler')
  const profile = { ...handler, id:'test-guest', code:'GUEST', name:'来访者', line:'VISIT_01',
    text:'新来的访客，请登记。', direction:'平静', eleven:'fakeLauren' }
  await t.test('first run creates three roles and the original island dry take', async () => {
    assert.deepEqual(initial.roles.map(r => r.id), ['handler','patrol','dispatch'])
    assert.equal(initial.takes.length, 1)
    assert.equal(reference.role.id, handler.id)
    assert.equal(initial.status.OpenAI, false)
    assert.equal(initial.status.ElevenLabs, false)
    const source = await readFile(join(root, 'assets', 'island.wav'))
    const dry = await audio(reference.id)
    checkAudio(dry, reference.duration)
    assert.deepEqual(dry,source)
  })
  await t.test('local-only routes, missing keys and bad parameters do not create takes', async () => {
    for (const origin of ['https://example.invalid','null']) {
      await json('/api/state',403,{headers:{origin}})
    }
    assert.equal((await server.request('/api/save',{method:'POST',body:'{}'})).status,403)
    for (const patch of [{id:'../bad'}, {line:'?api'}, {code:'a/b'}, {text:'x'.repeat(1501)}, {name:' '},
      {effect:'unknown'}, {mood:'unknown'}, {voice:'other'}, {engine:'third-party'}, {icon:-1}]) {
      await post('save',{...profile,...patch},400)
    }
    await post('voices',{search:'Lauren'},400)
    await post('generate',profile,400)
    await post('generate',initial.roles[1],400)
    await post('generate',{...profile,text:' '},400)
    await post('generate',{...profile,engine:'Local',local:'99'},400)
    await post('keys',{OpenAI:'x'},400)
    await post('keys',{ElevenLabs:'unchanged-key',OpenAI:'x'},400)
    assert.equal((await state()).status.ElevenLabs,false)
    await post('save',{...profile,eleven:'sk_test_not_an_id'},400)
    await json('/api/audio?id=missing',404)
    await json('/api/audio?id='+reference.id+'&fx=unknown',404)
    assert.equal((await state()).takes.length,1)
  })
  await t.test('all five effects are distinct, deterministic and preserve dry audio', async () => {
    const dry = await audio(reference.id)
    const results = [dry]
    for (const [name,tail] of Object.entries({ RadioB:.255,RadioC:.255,Recorder:0,Close:0,Broadcast:.39 })) {
      const b = await audio(reference.id,name)
      checkAudio(b,reference.duration + tail)
      assert.ok(!results.some(x => b.equals(x)), name)
      results.push(b)
    }
    assert.ok((await audio(reference.id,'RadioB')).equals(results[1]))
    assert.ok((await audio(reference.id)).equals(dry))
  })
  await t.test('unsupported, truncated and silent WAVs fail without entries', async () => {
    const wrong = sine(); wrong.writeUInt16LE(24,34)
    const silent = sine(); silent.fill(0,44)
    for (const wav of [Buffer.from('not a wav'),sine().subarray(0,50),wrong,silent,sine(22050,.03)]) {
      await importClip(handler,wav,400)
    }
    assert.equal((await state()).takes.length,1)
  })
  let take
  await t.test('role creation, stereo WAV resampling and immutable take snapshot', async () => {
    const saved = await post('save',{...profile,unexpected:'skip this'})
    assert.equal(saved.unexpected,undefined)
    take = await importClip({...profile,bio:'档'.repeat(400),direction:'语'.repeat(400)},sine())
    assert.equal(take.role.text,profile.text)
    assert.equal(take.duration,.2)
    checkAudio(await audio(take.id),.2)
    await post('save',{...profile,text:'修订后的台词'})
    const after = await state()
    assert.equal(after.roles.find(r=>r.id===profile.id).text,'修订后的台词')
    assert.equal(after.takes.find(r=>r.id===take.id).role.text,profile.text)
  })
  await t.test('ElevenLabs voice lookup, PCM generation and failures via fake HTTP', async () => {
    const status = await post('keys',dummy)
    assert.ok(status.OpenAI && status.ElevenLabs)
    assert.deepEqual(await post('voices',{search:'Lauren & Co'}),[{name:'Lauren',id:'fakeLauren'}])
    const role = {...handler,engine:'ElevenLabs',eleven:'fakeLauren'}
    const rendered = await post('generate',role)
    checkAudio(await audio(rendered.id),.1)
    assert.equal(rendered.source,'eleven_v3')
    for (const patch of [{eleven:''},{text:'test empty'},{text:'test quota'}]) {
      const error = await post('generate',{...role,...patch},400)
      assert.ok(!error.error.includes(dummy.ElevenLabs))
    }
    assert.equal((await state()).takes.length,3)
  })
  await t.test('Realtime assembles ordered PCM chunks and the final transcript via fake WS', async () => {
    const patrol = initial.roles.find(x=>x.id==='patrol')
    const rendered = await post('generate',patrol)
    assert.equal(rendered.source,'gpt-realtime-2.1')
    assert.equal(rendered.transcript,patrol.text)
    const wav = await audio(rendered.id)
    checkAudio(wav,.1)
    assert.ok(wav[44]<wav[44+2400])
    const data = JSON.stringify(await state())
    for (const key of Object.values(dummy)) assert.ok(!data.includes(key))
  })
  await t.test('Windows offline preview yields PCM when local voices are installed', async subt => {
    const voices = initial.status.localVoices
    if (!voices.length) return subt.skip('Windows SAPI voice not installed')
    const index = Math.max(0, voices.findIndex(name => /Zira|English/i.test(name)))
    const local = { ...profile, engine:'Local', local:String(index), text:'Radio check. One, two.' }
    const preview = await post('generate', local)
    assert.equal(preview.source, '本机试读')
    assert.ok(preview.duration > .25)
    checkAudio(await audio(preview.id), preview.duration)
  })
  await t.test('relaunch keeps profiles and takes, drops session credentials', async () => {
    const before = await state()
    assert.equal(before.takes.length, initial.status.localVoices.length ? 5 : 4)
    await server.stop()
    server = await start(dir)
    const after = await state()
    assert.deepEqual(after.roles,before.roles)
    assert.deepEqual(after.takes,before.takes)
    assert.equal(after.status.OpenAI,false)
    assert.equal(after.status.ElevenLabs,false)
    checkAudio(await audio(take.id),.2)
    const db = await readFile(join(dir,'studio.sqlite'))
    for (const key of Object.values(dummy)) assert.ok(!db.includes(key))
  })
})

test('Realtime rejects partial, empty, interrupted and error responses', async () => {
  for(const kind of ['empty','failed','error','close','invalid']){
    class BadStream extends EventEmitter {
      constructor(){
        super()
        queueMicrotask(()=>{
          const send = e=>this.emit('message',JSON.stringify(e))
          if(kind!=='empty') send({type:'response.output_audio.delta',delta:'AQIDBA=='})
          if(kind==='error') send({type:'error',error:{code:'invalid_request_error'}})
          else if(kind==='close') this.emit('close')
          else if(kind==='invalid') this.emit('message','not JSON')
          else send({type:'response.done',response:{status:kind==='failed'?'failed':'completed'}})
        })
      }
      close(){}
    }
    await assert.rejects(realtime(defaults[1],dummy.OpenAI,BadStream))
  }
})

test('ElevenLabs rejects unexpected JSON instead of treating it as audio', async () => {
  await assert.rejects(eleven({...defaults[0],eleven:'fakeLauren'},dummy.ElevenLabs,
    async ()=>Response.json({error:'unexpected JSON'})))
})

