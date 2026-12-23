import test from 'node:test'
import assert from 'node:assert/strict'
import {duoService,getAudio} from '../src/duo.mts'
import {defaults,guidedScript} from '../src/shared.ts'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('Single OAuth generation sends only one script and voice, then delivers two bounded audio choices',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-duo-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const calls=[]
 const urls=['https://elevenlabsusercontent.com/a.wav?private=1','https://us.elevenlabsusercontent.com/b.wav?private=2']
 const profile={name:'gamevoicestudio',serverUrl:'https://api.elevenlabs.io/v1/mcp'}
 let signed=false
 const run=async (args,body)=>{
  calls.push({args,body})
  if(args[0]==='login'){mkdirSync(join(dir,'connection'));signed=true}
  if(args[0]==='logout')signed=false
  if(!args.length)return {profiles:signed?[profile]:[]}
  if(args[1]==='tools-get')return {inputSchema:{properties:{text:{type:'string'},voice_id:{type:'string'},context:{type:'string'},generations_count:{type:'integer',default:2}}}}
  if(args[1]==='tools-call')return {structuredContent:{media:urls.map(url=>({url}))}}
  return {}
 }
 const bridge=duoService(dir,dir,run,async url=>Buffer.from(urls.indexOf(url)?'B':'A'))
 const voice='vABCDEFGHIJK12345678'
 const role=defaults[0]
 assert.equal((await bridge.status()).connected,false)
 await assert.rejects(bridge.generate(role,voice,true))
 await bridge.login()
 assert.equal((await bridge.status()).connected,true)
 await assert.rejects(bridge.generate({...role,engine:'OpenAI'},voice,true))
 const result=await bridge.generate(role,voice,true)
 assert.equal(result.count,2)
 assert.equal(JSON.stringify(result).includes('private'),false)
 const send=calls.filter(c=>c.args[1]==='tools-call')
 assert.equal(send.length,1)
 assert.equal(send[0].body.voice_id,voice)
 assert.equal(send[0].body.text,guidedScript(role))
 assert.equal(send[0].args.join(' ').includes('Thomas'),false)
 assert.equal((await bridge.audio(result.job,0)).toString(),'A')
 assert.equal((await bridge.audio(result.job,1)).toString(),'B')
 await assert.rejects(bridge.audio(result.job,2))
 await assert.rejects(bridge.audio('https://example.org/1',1))
 await bridge.logout()
 await assert.rejects(bridge.audio(result.job,0))
 assert.equal((await bridge.status()).connected,false)
})
test('Signed media is restricted to the service origin, no redirect or authorization forwarded',async ()=>{
 const reject=async()=>{throw Error('unexpected request')}
 for(const url of ['https://127.0.0.1/m','http://elevenlabsusercontent.com/x','https://elevenlabsusercontent.com.bad.test/x','https://user@elevenlabsusercontent.com/x']){
  await assert.rejects(getAudio(url,reject),/音频地址无效/)
 }
 const bytes=await getAudio('https://cd1.us.elevenlabsusercontent.com/test',async(u,opts)=>{
  assert.equal(opts.redirect,'error')
  assert.equal(opts.credentials,'omit')
  assert.equal(opts.headers,undefined)
  return new Response('audio')
 })
 assert.equal(bytes.toString(),'audio')
})
