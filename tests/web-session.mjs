// End-to-end test against the packaged application. No real browser profile,
// system clipboard, user downloads, display capture or cloud accounts are used.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync,realpathSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {defaults,guidedScript} from '../src/shared.ts'

const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'studio-web-test-'))
const downloads=join(dir,'声音下载'),exportsPath=join(dir,'exports')
mkdirSync(downloads)
mkdirSync('qa',{recursive:true})
const sample=readFileSync('assets/island.wav')
const orig={...defaults[0],engine:'ElevenLabs',eleven:'oldVoice1234'}
const db=new DatabaseSync(join(dir,'studio.sqlite'))
db.exec('CREATE TABLE profiles(id TEXT PRIMARY KEY, profile TEXT NOT NULL);CREATE TABLE takes(id TEXT PRIMARY KEY, meta TEXT NOT NULL, wav BLOB NOT NULL)')
db.prepare('INSERT INTO profiles VALUES(?,?)').run(orig.id,JSON.stringify(orig))
db.prepare('INSERT INTO takes VALUES(?,?,?)').run('example',JSON.stringify({id:'example',role:orig,source:'1.0',at:Date.now(),duration:(sample.length-44)/48000,transcript:''}),sample)
db.close()
writeFileSync(join(downloads,'ElevenLabs_older.wav'),sample)
const listener=createServer().listen(0,'127.0.0.1')
await once(listener,'listening')
const port=listener.address().port
await new Promise(r=>listener.close(r))
const host='http://127.0.0.1:'+port
const server=spawn(process.execPath,[process.env.GVS_TEST_SERVER||'runtime.mjs'],{
 windowsHide:true,env:{...process.env,GVS_PORT:String(port),GVS_DATA:dir,GVS_DOWNLOADS:downloads,ELEVENLABS_API_KEY:'',OPENAI_API_KEY:''}
})
const closed=once(server,'close')
let page,browser
const state=async()=>await (await fetch(host+'/api/state')).json()
try{
 server.stderr.pipe(process.stderr)
 await Promise.race([once(server.stdout,'data',{signal:AbortSignal.timeout(15000)}),closed.then(()=>{throw Error('Server failed')})])
 server.stdout.resume()
 const initial=await state()
 assert.equal(initial.roles[0].engine,'ElevenWeb')
 assert.equal(initial.roles[0].eleven,orig.eleven)
 assert.deepEqual(initial.takes[0].role,orig)
 assert.equal(initial.status.ElevenLabs,false)
 const post=async(path,obj)=>fetch(host+'/api/'+path,{method:'POST',headers:{'x-gvs':'1','content-type':'application/json'},body:JSON.stringify(obj)})
 const invalid=await post('generate',initial.roles[0])
 assert.equal(invalid.status,400)
 assert.match((await invalid.json()).error,/网页模式/)
 assert.equal((await post('inbox/poll',{token:'invalid'})).status,400)
 browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
 const ctx=await browser.newContext({viewport:{width:1280,height:720}})
 page=await ctx.newPage()
 const issues=[],blocked=[],outbound=[]
 page.on('pageerror',e=>issues.push(e.message))
 page.setDefaultTimeout(9000)
 await ctx.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin===host){
   if(['/api/keys','/api/voices','/api/generate'].includes(url.pathname))blocked.push(url.pathname)
   return route.continue()
  }
  outbound.push(url.href)
  return route.fulfill({contentType:'text/html',body:'<title>Offline demonstration</title>'})
 })
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copied=s}}})
  navigator.mediaDevices.getUserMedia=()=>{throw Error('Unexpected microphone request')}
  navigator.mediaDevices.getDisplayMedia=async()=>{
   const c=new AudioContext()
   await c.resume()
   const data=await (await fetch('/api/audio?id=example&fx=Clean')).arrayBuffer()
   const src=c.createBufferSource()
   src.buffer=await c.decodeAudioData(data)
   const out=c.createMediaStreamDestination()
   src.connect(out)
   const stream=document.createElement('canvas').captureStream(1)
   stream.addTrack(out.stream.getAudioTracks()[0])
   src.start(c.currentTime+.35)
   window.testStream=stream
   window.testContext=c
   return stream
  }
 })
 await page.goto(host)
 const click=(name)=>page.getByRole('button',{name,exact:true}).click()
 const shot=name=>page.screenshot({path:'qa/'+name+'.png',fullPage:true})
 const dialog=page.getByRole('dialog')
 const open=async()=>{await click('网页配音'); await dialog.waitFor()}
 const finished=async()=>{await dialog.waitFor({state:'hidden'});await page.locator('.web-receipt').waitFor();await page.locator('.peaks').waitFor()}
 const inputFile=async f=>dialog.locator('input[type=file]').setInputFiles(f)
 const verify=async(method,n)=>{
   const data=await state()
   assert.equal(data.takes.length,n+1)
   const take=data.takes[0],name=take.web.filename
   assert.equal(take.web.method,method)
   assert.equal(take.role.engine,'ElevenWeb')
   assert.equal(take.role.webVoice,'Lauren')
   assert.equal(take.role.line,'ISLAND_010')
   assert.equal(take.role.text,orig.text)
   assert.match(name,/^HANDLER_ISLAND_010_RadioB_[0-9a-f]{8}\.wav$/)
   assert.equal(readdirSync(exportsPath).length,n)
   const wav=readFileSync(join(exportsPath,name))
   assert.equal(wav.readUInt32LE(24),24000)
   assert.equal(wav.readUInt16LE(22),1)
   assert.equal(wav.readUInt16LE(34),16)
   const response=await fetch(host+'/api/audio?id='+take.id+'&fx=RadioB')
   assert(wav.equals(Buffer.from(await response.arrayBuffer())))
   const dry=Buffer.from(await (await fetch(host+'/api/audio?id='+take.id)).arrayBuffer())
   assert.equal(wav.length-dry.length,12240)
   if(method!=='capture')assert(dry.equals(sample),'already canonical WAV should keep every original sample')
   console.log('Verified dry/Radio B',method,name,take.duration)
   return take
 }
 await page.locator('.peaks').waitFor()
 assert.equal(await page.getByLabel('网页音色',{exact:true}).inputValue(),'Lauren')
 await open()
 assert(!(await dialog.innerText()).includes('密钥'))
 assert.equal(await page.locator('.web-script').textContent(),guidedScript(orig))
 await click('复制台词')
 assert.equal(await page.evaluate(()=>window.copied),guidedScript(orig))
 await click('纯台词')
 const [popup]=await Promise.all([ctx.waitForEvent('page'),dialog.getByRole('link').click()])
 await popup.waitForURL('https://elevenlabs.io/text-to-speech')
 assert.equal(popup.url(),'https://elevenlabs.io/text-to-speech')
 assert.equal(await page.evaluate(()=>window.copied),orig.text)
 await popup.close()
 await click('含表演提示')
 for(const [width,height] of [[1440,900],[1280,720],[390,844],[320,640]]){
  await page.setViewportSize({width,height})
  const dims=await dialog.evaluate(d=>[d.clientWidth,d.scrollWidth,d.clientHeight,d.scrollHeight])
  assert.equal(dims[0],dims[1])
  console.log('Dialog',width,dims)
  if(width>=390)await shot('web'+width)
 }
 await page.setViewportSize({width:1366,height:800})
 await inputFile({name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('broken')})
 await dialog.getByRole('alert').waitFor()
 assert.equal((await state()).takes.length,1)
 await inputFile('assets/island.wav')
 await finished()
 assert.equal((await verify('file',1)).web.tagged,true)
 await shot('web-saved')
 await open()
 await click('接收下载')
 await click('开始接收')
 await click('取消接收')
 await click('纯台词')
 await click('开始接收')
 await dialog.getByText('取消接收').waitFor()
 await shot('web-waiting')
 writeFileSync(join(downloads,'ElevenLabs_new.wav.crdownload'),sample)
 writeFileSync(join(downloads,'Other.wav'),sample)
 await new Promise(r=>setTimeout(r,1300))
 assert.equal((await state()).takes.length,2)
 writeFileSync(join(downloads,'ElevenLabs_联络员.wav'),sample)
 await finished()
 assert.equal((await verify('download',2)).web.tagged,false)
 await open()
 await click('开始内录')
 await click('放弃内录')
 assert.equal(await page.evaluate(()=>window.testStream.active),false)
 await page.evaluate(()=>window.testContext.close())
 assert.equal((await state()).takes.length,3)
 await click('开始内录')
 await page.waitForFunction(()=>parseFloat(document.querySelector('.web-meter i')?.style.width)>2)
 await shot('web-live')
 await page.waitForFunction(()=>window.testContext.currentTime>10.4,null,{timeout:16000})
 await click('停止并保存')
 await finished()
 const take=await verify('capture',3)
 assert(take.duration>9 && take.duration<10.3)
 assert.equal(await page.evaluate(()=>window.testStream.active),false)
 await page.reload()
 await page.locator('.web-receipt').waitFor()
 await click('录音库')
 await page.locator('input[type=search]').fill('Lauren')
 await page.locator('.record').nth(3).waitFor({state:'hidden'})
 assert.equal(await page.locator('.record').count(),3)
 assert.deepEqual(outbound,['https://elevenlabs.io/text-to-speech'])
 assert.deepEqual(blocked,[])
 assert.deepEqual(issues,[])
 console.log('Offline browser web-mode QA passed')
}catch(e){
 if(page){await page.screenshot({path:'qa/web-failure.png',fullPage:true}).catch(()=>{});console.error(await page.locator('body').innerText().catch(()=>''))}
 throw e
}finally{
 await browser?.close()
 if(server.exitCode===null)server.kill()
 await closed
 const checked=realpathSync(dir)
 if(dirname(checked)===base&&/^studio-web-test-[A-Za-z0-9]{6}$/.test(basename(checked)))rmSync(checked,{recursive:true,maxRetries:4})
}
