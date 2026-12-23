// Run node tests/pair-review.mjs after a staged build.
// Only the private test server can receive real browser requests. All duo requests
// are intercepted in the test context and answered with local sample data.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join,basename,dirname} from 'node:path'
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs'
import {chromium} from 'playwright-core'

const wavA=readFileSync('assets/island.wav')
const wavB=Buffer.from(wavA)
assert.equal(wavB.readUInt16LE(22),1)
assert.equal(wavB.readUInt32LE(24),24000)
assert.equal(wavB.readUInt16LE(34),16)
new Int16Array(wavB.buffer,wavB.byteOffset+44,(wavB.length-44)/2).reverse()
assert(!wavA.equals(wavB))
const samples=[wavA,wavB]
const socket=createServer().listen(0,'127.0.0.1')
await once(socket,'listening')
const {port}=socket.address()
await new Promise(resolve=>socket.close(resolve))
const host='http://127.0.0.1:'+port
const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'gvs-duo-test-'))
mkdirSync('qa',{recursive:true})
const server=spawn(process.execPath,[process.env.GVS_TEST_SERVER||'qa/stage/runtime.mjs'],{
 windowsHide:true,env:{...process.env,GVS_DATA:dir,GVS_DOWNLOADS:dir,GVS_PORT:String(port),
  OPENAI_API_KEY:'',ELEVENLABS_API_KEY:'',TEMP:dir,TMP:dir}
})
const closed=once(server,'close')
server.stderr.pipe(process.stderr)
const state=async()=>await (await fetch(host+'/api/state')).json()
const voiceId='vABCDEFGHIJK12345678',job='job-id'
const voices=[],generations=[],audios=[],errors=[],forbidden=[]
let browser,page
try{
 await Promise.race([once(server.stdout,'data',{signal:AbortSignal.timeout(18000)}),
   closed.then(()=>{throw Error('Private server failed to start')})])
 server.stdout.resume()
 const initial=await state()
 const role=initial.roles.find(r=>r.id==='handler')
 assert.equal(role.engine,'ElevenWeb')
 assert.equal(initial.status.ElevenLabs,false)
 assert.equal(initial.status.OpenAI,false)
 browser=await chromium.launch({
  executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true
 })
 const ctx=await browser.newContext({viewport:{width:1366,height:860},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url())
  const path=url.pathname,method=request.method()
  const refuse=()=>{forbidden.push(method+' '+url.origin+path);return route.abort()}
  if(url.origin!==host)return refuse()
  if(path==='/api/duo/status'&&method==='GET')return route.fulfill({json:{connected:true}})
  if(path==='/api/duo/voices'&&method==='POST'){
   voices.push(request.postDataJSON())
   return route.fulfill({json:{voices:[{id:voiceId,name:'Lauren'}]}})
  }
  if(path==='/api/duo/generate'&&method==='POST'){
   generations.push(request.postDataJSON())
   return route.fulfill({json:{count:2,job,voiceId}})
  }
  if(path==='/api/duo/audio'&&method==='POST'){
   const payload=request.postDataJSON()
   audios.push(payload)
   if(payload.job!==job||![0,1].includes(payload.index))return refuse()
   return route.fulfill({contentType:'audio/wav',body:samples[payload.index]})
  }
  if(path.startsWith('/api/duo/')||['/api/keys','/api/voices','/api/generate','/api/direct'].includes(path))return refuse()
  return route.continue()
 })
 await ctx.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}})
  document.execCommand=()=>false
  navigator.mediaDevices.getDisplayMedia=navigator.mediaDevices.getUserMedia=async()=>{throw Error('No capture in this test')}
 })
 page=await ctx.newPage()
 page.setDefaultTimeout(12000)
 page.on('pageerror',error=>errors.push(error.message))
 const button=name=>page.getByRole('button',{name,exact:true})
 const click=name=>button(name).click()
 await page.goto(host)
 await page.locator('.peaks').waitFor()
 await click('绑定双版音色')
 const lauren=page.getByRole('button',{name:/Lauren/i}).first()
 await lauren.waitFor()
 await lauren.click()
 await page.screenshot({path:'qa/duo-studio.png'})
 assert(voices.length>0)
 assert.equal(generations.length,0)
 await click('生成 A / B')
 await page.locator('.review-take').nth(1).waitFor()
 await page.waitForFunction(()=>[...document.querySelectorAll('.review-take')].filter(x=>x.querySelectorAll('.review-bars i').length).length===2)
 assert.equal(generations.length,1)
 assert.equal(generations[0].voiceId,voiceId)
 assert.equal(generations[0].role.text,role.text)
 assert.equal(typeof generations[0].tagged,'boolean')
 assert.deepEqual(audios.map(a=>a.index).sort(),[0,1])
 const audio=page.locator('.review-take audio')
 assert.deepEqual(await audio.evaluateAll(els=>els.map(e=>e.paused)),[true,true])
 assert.equal((await state()).takes.length,initial.takes.length)
 await click('试听 A')
 await page.waitForFunction(()=>document.querySelectorAll('.review-take audio')[0]?.currentTime>.12)
 await click('试听 B')
 await page.waitForFunction(()=>document.querySelectorAll('.review-take audio')[1]?.currentTime>.12)
 assert.deepEqual(await audio.evaluateAll(els=>els.map(e=>e.paused)),[true,false])
 await click('暂停 B')
 await click('选用 B')
 await page.locator('.review-take').nth(1).getByRole('button',{name:'已选用'}).waitFor()
 await page.mouse.move(0,0)
 await page.waitForTimeout(180)
 await page.screenshot({path:'qa/duo-preview.png'})
 await click('保存两版')
 await page.getByRole('dialog').waitFor({state:'hidden'})
 await page.waitForFunction(async count=>(await (await fetch('/api/state')).json()).takes.length===count,initial.takes.length+2)
 const final=await state()
 const saved=final.takes.filter(t=>!initial.takes.some(prev=>prev.id===t.id))
 assert.equal(saved.length,2)
 assert.equal(new Set(saved.map(t=>t.id)).size,2)
 for(const take of saved){
  assert.equal(take.role.id,role.id)
  assert.equal(take.role.text,role.text)
  assert.equal(take.role.line,role.line)
  assert.equal(take.role.effect,role.effect)
 }
 const clips=await Promise.all(saved.map(async t=>Buffer.from(await (await fetch(host+'/api/audio?id='+t.id+'&fx=Clean')).arrayBuffer())))
 assert(samples.every(wav=>clips.some(c=>c.equals(wav))),'Saved pair does not match both WAV fixtures')
 assert.equal(generations.length,1)
 assert.deepEqual(forbidden,[])
 assert.deepEqual(errors,[])
 console.log('Duo QA passed: one mocked generation, two distinct WAVs, exclusive playback, B selected, both saved')
}catch(e){
 if(page)console.error((await page.locator('body').innerText().catch(()=>'')).slice(-850))
 console.error({forbidden,errors,voiceCalls:voices.length,generateCalls:generations.length,audioCalls:audios.length})
 throw e
}finally{
 await browser?.close()
 if(server.exitCode===null)server.kill()
 await closed
 const checked=realpathSync(dir)
 if(dirname(checked)===base&&/^gvs-duo-test-[A-Za-z0-9]{6}$/.test(basename(checked)))rmSync(checked,{recursive:true,maxRetries:4})
}
