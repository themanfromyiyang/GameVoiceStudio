// Run from GameVoiceStudio with node tests/quick-session.mjs after building qa/stage.
// The browser uses a private context and a synthetic, user-triggered tab audio stream.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync,realpathSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {guidedScript} from '../src/shared.ts'

const socket=createServer().listen(0,'127.0.0.1')
await once(socket,'listening')
const {port}=socket.address()
await new Promise(done=>socket.close(done))
const host='http://127.0.0.1:'+port
const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'gvs-quick-test-'))
const inbox=join(dir,'声音下载'),exportsDir=join(dir,'exports')
mkdirSync(inbox)
const sample=readFileSync('assets/island.wav')
writeFileSync(join(inbox,'ElevenLabs_existing.wav'),sample)
const server=spawn(process.execPath,[process.env.GVS_TEST_SERVER||'qa/stage/runtime.mjs'],{
 windowsHide:true,env:{...process.env,GVS_DATA:dir,GVS_DOWNLOADS:inbox,GVS_PORT:String(port),
 OPENAI_API_KEY:'',ELEVENLABS_API_KEY:'',TEMP:dir,TMP:dir}
})
const closed=once(server,'close')
server.stderr.pipe(process.stderr)
const state=async()=>await (await fetch(host+'/api/state')).json()
const errors=[],forbidden=[],outbound=[]
let browser,page
try{
 await Promise.race([once(server.stdout,'data',{signal:AbortSignal.timeout(18000)}),closed.then(()=>{throw Error('Server failed')})])
 server.stdout.resume()
 const initial=await state()
 const role=initial.roles.find(r=>r.id==='handler')
 assert.equal(role.engine,'ElevenWeb')
 assert.equal(initial.status.OpenAI,false)
 assert.equal(initial.status.ElevenLabs,false)
 browser=await chromium.launch({
  executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true
 })
 const ctx=await browser.newContext({viewport:{width:1280,height:720},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==host){
   outbound.push(url.href)
   return route.fulfill({contentType:'text/html',body:'<title>Mock voice site</title>'})
  }
  if(['/api/keys','/api/voices','/api/generate','/api/direct'].includes(url.pathname)){
   forbidden.push(url.pathname)
   return route.abort()
  }
  return route.continue()
 })
 await ctx.addInitScript(()=>{
  const qa=window.quickQA={clipboard:[],shares:0,mic:0}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{qa.clipboard.push(s)}}})
  document.execCommand=cmd=>{
   if(cmd!=='copy')return false
   const el=document.activeElement
   qa.clipboard.push(el?.value?.slice(el.selectionStart,el.selectionEnd)??window.getSelection().toString())
   return true
  }
  navigator.mediaDevices.getUserMedia=async()=>{qa.mic++;throw Error('Unexpected mic request')}
  navigator.mediaDevices.getDisplayMedia=async()=>{
   qa.shares++
   const audio=qa.audio=new AudioContext()
   await audio.resume()
   const out=audio.createMediaStreamDestination()
   const canvas=qa.canvas=document.createElement('canvas')
   const stream=qa.stream=canvas.captureStream(1)
   const video=stream.getVideoTracks()[0]
   const settings=video.getSettings()
   video.getSettings=()=>({...settings,displaySurface:'browser'})
   stream.addTrack(out.stream.getAudioTracks()[0])
   qa.tone=async()=>{
    await audio.resume()
    const osc=audio.createOscillator(),gain=audio.createGain()
    gain.gain.value=.25
    osc.frequency.value=560
    osc.connect(gain).connect(out)
    const ended=new Promise(done=>{osc.onended=()=>done()})
    osc.start()
    osc.stop(audio.currentTime+.55)
    await ended
   }
   return stream
  }
 })
 page=await ctx.newPage()
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(12000)
 await page.goto(host)
 await page.locator('.peaks').waitFor()
 await page.screenshot({path:'qa/quick-studio.png'})
 const dialog=page.getByRole('dialog')
 const line=page.getByLabel('台词',{exact:true})
 const ctrl=()=>page.keyboard.press('Control+Enter')
 const download=()=>page.keyboard.press('Control+Shift+Enter')
 const copied=async text=>page.waitForFunction(s=>window.quickQA.clipboard.at(-1)===s,text)
 const tone=()=>page.evaluate(()=>window.quickQA.tone())
 const shares=()=>page.evaluate(()=>window.quickQA.shares)
 const verify=async(n,method,text)=>{
  await dialog.waitFor({state:'hidden'})
  await page.locator('.web-receipt').waitFor()
  const data=await state()
  assert.equal(data.takes.length,initial.takes.length+n)
  const take=data.takes[0]
  assert.equal(take.role.id,role.id)
  assert.equal(take.role.text,text)
  assert.equal(take.role.effect,role.effect)
  assert.equal(take.web.method,method)
  assert.equal(take.web.tagged,true)
  assert.equal(readdirSync(exportsDir).length,n)
  assert.match(take.web.filename,/^HANDLER_ISLAND_010_RadioB_[0-9a-f]{8}\.wav$/)
  const wet=readFileSync(join(exportsDir,take.web.filename))
  const dry=Buffer.from(await (await fetch(host+'/api/audio?id='+take.id)).arrayBuffer())
  assert.equal(wet.length-dry.length,12240)
  if(method==='download')assert(dry.equals(sample))
  else assert(take.duration>.45&&take.duration<1.6,'Unexpected trimmed duration '+take.duration)
  console.log('Saved',n,method,take.duration)
 }
 // Ctrl+Enter should copy without putting a stray newline in the active script.
 await line.focus()
 await ctrl()
 await page.locator('.quick-live').waitFor()
 await copied(guidedScript(role))
 await page.screenshot({path:'qa/quick-live.png'})
 assert.equal(await page.evaluate(()=>window.quickQA.clipboard.length),1)
 assert.equal(await shares(),1)
 assert.equal(await line.inputValue(),role.text)
 // No automatic stop during initial silence. A short utterance should then finish hands-free.
 await page.waitForTimeout(2800)
 assert(await page.locator('.quick-live').isVisible())
 assert.equal((await state()).takes.length,initial.takes.length)
 await tone()
 await verify(1,'capture',role.text)
 assert(await page.evaluate(()=>window.quickQA.stream.active))
 assert(await page.evaluate(()=>window.quickQA.stream.getAudioTracks().every(t=>!t.enabled)))
 await page.screenshot({path:'qa/quick-connected.png'})
 // Playing audio between takes must not create any extra takes.
 await tone()
 const second='Thomas, take the north path.'
 await line.fill(second)
 await ctrl()
 await page.locator('.quick-live').waitFor()
 await copied(guidedScript({...role,text:second}))
 assert.equal(await shares(),1,'The second take should reuse the approved tab')
 await tone()
 await page.waitForTimeout(180)
 await ctrl()
 await verify(2,'capture',second)
 await page.getByRole('button',{name:'断开共享',exact:true}).click()
 await page.waitForFunction(()=>window.quickQA.stream.getTracks().every(t=>t.readyState==='ended'))
 await page.evaluate(()=>window.quickQA.audio.close())

 const third='Hold position until my signal.'
 await line.fill(third)
 await download()
 await page.getByRole('button',{name:'取消接收',exact:true}).waitFor()
 await copied(guidedScript({...role,text:third}))
 writeFileSync(join(inbox,'ElevenLabs_new.wav'),sample)
 await page.bringToFront()
 await verify(3,'download',third)
 assert.equal(await shares(),1)

 // Neither shortcut should submit a paid generation or start a web flow on a different engine.
 const count=await page.evaluate(()=>window.quickQA.clipboard.length)
 const opened=outbound.length
 await page.locator('.role',{hasText:'PATROL'}).click()
 await page.locator('h1',{hasText:'巡逻士兵'}).waitFor()
 await line.focus()
 await ctrl()
 await download()
 await page.waitForTimeout(300)
 assert.equal(await dialog.count(),0)
 assert.equal(await page.evaluate(()=>window.quickQA.clipboard.length),count)
 assert.equal(outbound.length,opened)
 assert(outbound.every(s=>s==='https://elevenlabs.io/text-to-speech'),'Unexpected destination')
 assert.equal(await shares(),1)
 assert.equal(await page.evaluate(()=>window.quickQA.mic),0)
 assert.equal((await state()).takes.length,initial.takes.length+3)
 assert.deepEqual(forbidden,[])
 assert.deepEqual(errors,[])
 console.log('Quick recording and download QA passed')
}catch(e){
 if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-700))
 console.error(errors,forbidden)
 throw e
}finally{
 await browser?.close()
 if(server.exitCode===null)server.kill()
 await closed
 const checked=realpathSync(dir)
 if(dirname(checked)===base&&/^gvs-quick-test-[A-Za-z0-9]{6}$/.test(basename(checked)))rmSync(checked,{recursive:true,maxRetries:4})
}
