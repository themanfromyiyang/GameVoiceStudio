// Offline integration test. Synthetic sine wave only. No credentials, sharing or cloud calls.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,mkdirSync,realpathSync,rmSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {defaults,guidedScript,effects} from '../src/shared.ts'
import dsp from '../src/dsp.cjs'

const base=realpathSync(tmpdir()),root=mkdtempSync(join(base,'gvs-dual-'))
const downloads=join(root,'Downloads')
mkdirSync(downloads)
mkdirSync('qa',{recursive:true})
const listener=createServer().listen(0,'127.0.0.1')
await once(listener,'listening')
const port=listener.address().port
await new Promise(resolve=>listener.close(resolve))
const host='http://127.0.0.1:'+port
const app=spawn(process.execPath,[process.env.GVS_TEST_SERVER||'runtime.mjs'],{
 windowsHide:true, env:{...process.env,GVS_PORT:String(port),GVS_DATA:root,GVS_DOWNLOADS:downloads,
 OPENAI_API_KEY:'',ELEVENLABS_API_KEY:''}
})
const closed=once(app,'close')
let browser
const state=async()=>await (await fetch(host+'/api/state')).json()
try {
 app.stderr.pipe(process.stderr)
 await Promise.race([once(app.stdout,'data',{signal:AbortSignal.timeout(14000)}),closed.then(()=>{throw Error('test service stopped')})])
 app.stdout.resume()
 const initial=await state()
 assert.equal(initial.status.OpenAI,false)
 assert.equal(initial.status.ElevenLabs,false)
 const issues=[]
 browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
 const context=await browser.newContext({viewport:{width:1366,height:800}})
 await context.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==host||['/api/voices','/api/keys','/api/direct','/api/generate'].includes(url.pathname)){
   issues.push(url.href)
   return route.abort()
  }
  return route.continue()
 })
 const page=await context.newPage()
 page.on('pageerror',err=>issues.push(err.message))
 page.setDefaultTimeout(6000)
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.testCopy=text}}}))
 await page.goto(host)
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 const saved=()=>page.locator('.subinfo',{hasText:'草稿已保存到本地'}).waitFor()
 const dialog=page.getByRole('dialog')
 const selects=page.locator('.panel select')
 for(const role of defaults.filter(r=>r.id==='patrol'||r.id==='dispatch')){
  const memo=role.id==='patrol'?'Test Patrol':'Test PA'
  await page.locator('.role',{hasText:role.code}).click()
  assert.equal(await selects.first().inputValue(),'OpenAI')
  assert.equal(await selects.nth(1).inputValue(),role.voice)
  await selects.first().selectOption('ElevenWeb')
  const webVoice=page.getByLabel('网页音色',{exact:true})
  await webVoice.fill(memo)
  await saved()
  await page.reload()
  await webVoice.waitFor()
  assert.equal(await webVoice.inputValue(),memo)
  assert.equal(await selects.last().inputValue(),role.effect)
  assert.equal(await page.getByLabel('台词',{exact:true}).inputValue(),role.text)
  await click('网页配音')
  await dialog.waitFor()
  assert.equal(await dialog.locator('.web-script').textContent(),guidedScript(role))
  const body=await dialog.innerText()
  for(const value of [role.name,role.line,memo,effects[role.effect],'开始内录','接收下载'])assert(body.includes(value))
  assert(!body.includes('密钥'))
  assert.equal(await dialog.getByRole('link').getAttribute('href'),'https://elevenlabs.io/text-to-speech')
  await page.screenshot({path:'qa/dual-'+role.id+'.png',fullPage:true})
  await click('纯台词')
  await click('复制台词')
  assert.equal(await page.evaluate(()=>window.testCopy),role.text)
  const frequency=role.id==='patrol'?500:900
  const tone=dsp.encode(Float32Array.from({length:12000},(_,i)=>.16*Math.sin(i*2*Math.PI*frequency/24000)))
  await dialog.locator('input[type=file]').setInputFiles({buffer:tone,name:'test.wav',mimeType:'audio/wav'})
  await dialog.waitFor({state:'hidden'})
  await page.locator('.web-receipt').waitFor()
  const take=(await state()).takes[0]
  assert.equal(take.role.id,role.id)
  assert.equal(take.role.text,role.text)
  assert.equal(take.role.webVoice,memo)
  assert.equal(take.role.effect,role.effect)
  assert.equal(take.role.engine,'ElevenWeb')
  const result=readFileSync(join(root,'exports',take.web.filename))
  assert(result.equals(dsp.encode(dsp.processAudio(dsp.read(tone),role.effect))))
  await selects.first().selectOption('OpenAI')
  await saved()
  await page.reload()
  await saved()
  assert.equal(await selects.nth(1).inputValue(),role.voice)
  const updated=(await state()).roles.find(r=>r.id===role.id)
  assert.deepEqual(updated,{...role,webVoice:memo})
  console.log('PASS',role.id,role.voice,'> ElevenWeb >',updated.voice,role.line,role.effect,result.length)
 }
 const final=await state()
 assert.equal(final.takes.length,initial.takes.length+2)
 assert.deepEqual(final.roles[0],initial.roles[0])
 assert.deepEqual(final.status,initial.status)
 assert.deepEqual(issues,[])
 console.log('No non-local request or cloud action. Both roles keep independent voice settings.')
}finally{
 await browser?.close()
 if(app.exitCode===null)app.kill()
 await closed
 const path=realpathSync(root)
 if(dirname(path)===base&&/^gvs-dual-[A-Za-z0-9]{6}$/.test(basename(path)))rmSync(path,{recursive:true,maxRetries:4})
}
