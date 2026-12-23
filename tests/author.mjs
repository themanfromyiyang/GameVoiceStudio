// Only loopback HTTP. Never uses the real clipboard, API credentials, profile or database.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync} from 'node:fs'
import {join,basename,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {exampleBrief,exampleVersions} from '../src/example.ts'
import {validateVersions} from '../src/director.ts'
import {defaults} from '../src/shared.ts'

assert.equal(exampleVersions[0].lines.map(i=>i.en).join('\n'),defaults[0].text)
assert.deepEqual(validateVersions(exampleVersions,exampleBrief),exampleVersions)
const listener=createServer().listen(0,'127.0.0.1')
await once(listener,'listening')
const {port}=listener.address()
await new Promise(done=>listener.close(done))
const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'gvs-2-ui-')),host='http://127.0.0.1:'+port
mkdirSync('qa',{recursive:true})
const file=process.env.GVS_TEST_SERVER||'runtime.mjs'
const substitute=async(url,options)=>{
 if(url!=='https://api.openai.com/v1/responses')throw Error('Bad endpoint')
 const request=JSON.parse(options.body)
 if(request.model!=='gpt-6.3-astra'||request.store!==false)throw Error('Bad model')
 const input=JSON.parse(request.input)
 if(input.character.relationships!=='First watch together.')throw Error('Stale profile')
 if(input.scene.includes('quota'))return new Response('',{status:429})
 const versions=['冷静','急切','压低声音'].map((title,i)=>({
  title,summary:'提醒搭档保持安静。',mood:['沉稳','紧急','低声'][i],
  lines:(input.mode==='direct'?input.source.split('\n'):['Thomas, listen.','Keep your head down.']).map((en,j)=>({
   en,zh:j?'低头。':'听。',cue:['quietly','urgent','softly'][i]+(j?', tense':''),note:'在动词之前放慢。'
  }))
 }))
 return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({versions})}]}]})
}
const code='globalThis.fetch='+substitute.toString()+'; await import('+JSON.stringify('./'+file)+')'
const server=spawn(process.execPath,['--input-type=module','-e',code],{windowsHide:true,env:{...process.env,OPENAI_API_KEY:'',ELEVENLABS_API_KEY:'',GVS_PORT:String(port),GVS_DATA:dir,GVS_DOWNLOADS:dir}})
const closed=once(server,'close')
server.stderr.pipe(process.stderr)
let browser,page
try{
 await Promise.race([once(server.stdout,'data',{signal:AbortSignal.timeout(16000)}),closed.then(()=>{throw Error('server closed')})])
 server.stdout.resume()
 const state=async()=>await (await fetch(host+'/api/state')).json()
 browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
 page=await browser.newPage({viewport:{width:1440,height:900}})
 page.setDefaultTimeout(6000)
 const errors=[],forbidden=[]
 let calls=0
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(u.pathname==='/api/direct')calls++
  if(u.origin!==host||['/api/generate','/api/voices'].includes(u.pathname)){
   forbidden.push(u.href);return route.abort()
  }
  return route.continue()
 })
 await page.goto(host)
 const by=name=>page.getByRole('button',{name,exact:true})
 const click=name=>by(name).click()
 const fill=(name,text)=>page.getByLabel(name,{exact:true}).fill(text)
 const stable=()=>page.locator('.d-sync',{hasText:'已保存到本地'}).waitFor()
 const shot=async name=>page.screenshot({path:'qa/'+name+'.png',fullPage:true})
 const checkLayout=async(name,width,height)=>{
   await page.setViewportSize({width,height})
   await page.mouse.move(0,0)
   await page.waitForTimeout(170)
   const dims=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.documentElement.scrollHeight])
   console.log(name,dims)
   await shot(name+width)
   assert.equal(dims[0],dims[1],name+' horizontal overflow')
 }
 await page.locator('.peaks').waitFor()
 await click('角色档案')
 await stable()
 for(const dims of [[1440,900],[1280,720],[390,844]])await checkLayout('cast',...dims)
 await page.setViewportSize({width:1440,height:900})
 await fill('人物关系','First watch together.')
 await page.locator('.role').nth(1).click()
 assert.notEqual(await page.getByLabel('人物关系',{exact:true}).inputValue(),'First watch together.')
 await page.locator('.role').nth(0).click()
 await stable()
 await click('为此角色写剧本')
 await page.locator('.d-line').first().waitFor()
 for(const dims of [[1440,900],[1280,720],[1024,768],[768,900],[390,844],[320,680]])await checkLayout('writer',...dims)
 await page.setViewportSize({width:1280,height:800})
 await page.locator('.version-tabs button').nth(2).click()
 await click('隐藏导演提示')
 assert.equal(await page.locator('.d-cue').count(),0)
 await click('显示导演提示')
 await click('送往配音工作台')
 await click('确认送往工作台')
 await page.locator('.peaks').waitFor()
 assert.equal((await state()).roles[0].text,exampleVersions[2].lines.map(l=>l.en).join('\n'))
 await click('网页配音')
 assert((await page.locator('.web-script').innerText()).includes('[softly relieved] You made it ashore, Thomas.'))
 await page.locator('dialog [title=关闭]').click()
 await click('撤回')
 await page.locator('.subinfo',{hasText:'草稿已保存'}).waitFor()
 assert.equal((await state()).roles[0].text,defaults[0].text)
 await click('Astra 编剧')
 await fill('剧本编号','ISLAND_020')
 await fill('场景描述','码头，听见远处脚步。')
 await click('生成三版对白')
 await page.getByLabel('OpenAI API Key').fill('offline-mock-credentials')
 assert.equal(await page.getByLabel('ElevenLabs API Key').count(),0)
 await click('保存设置')
 await click('生成三版对白')
 await click('取消')
 assert.equal(calls,0)
 await click('生成三版对白')
 await click('确认生成三版')
 await page.locator('dialog').waitFor({state:'hidden'})
 await page.locator('.version-tabs',{hasText:'急切'}).waitFor()
 await page.locator('.version-tabs button').nth(1).click()
 await click('创作依据')
 await shot('writer-history')
 await click('创作依据')
 await click('送往配音工作台')
 await click('确认送往工作台')
 await click('网页配音')
 assert.equal(await page.locator('.web-script').innerText(),'[urgent but controlled] [urgent] Thomas, listen.\n[urgent, tense] Keep your head down.')
 await page.locator('dialog [title=关闭]').click()
 assert.equal((await state()).roles[0].engine,'ElevenWeb')
 await click('剧本创作')
 await click('对白润色')
 await click('取用工作台台词')
 await click('生成三版对白')
 await click('确认生成三版')
 await page.locator('dialog').waitFor({state:'hidden'})
 await click('表演指导')
 await fill('原始对白','Wait a minute.\nIs that you?')
 await click('生成三版表演方案')
 await click('确认生成三版')
 await page.locator('dialog').waitFor({state:'hidden'})
 await page.locator('.d-line',{hasText:'Wait a minute.'}).waitFor()
 await fill('场景描述','quota')
 await click('生成三版表演方案')
 await click('确认生成三版')
 await page.locator('dialog .error',{hasText:'用量'}).waitFor()
 await click('取消')
 await stable()
 await page.reload()
 await click('剧本创作')
 assert.equal(await page.getByLabel('原始对白',{exact:true}).inputValue(),'Wait a minute.\nIs that you?')
 assert.equal(await page.locator('.d-history option').count(),4)
 const [dl]=await Promise.all([page.waitForEvent('download'),click('导出剧本')])
 const script=readFileSync(await dl.path(),'utf8')
 assert(script.includes('Wait a minute.')&&script.includes('[urgent, tense]')&&script.includes('低头。'))
 const actual=await state()
 assert.equal(actual.scripts.length,3)
 assert.equal(actual.takes.length,1)
 assert.equal(actual.cards.handler.relationships,'First watch together.')
 assert.equal(calls,4)
 assert.deepEqual(errors,[])
 assert.deepEqual(forbidden,[])
 console.log('2.0 authoring QA passed')
}catch(e){
 if(page){await page.screenshot({path:'qa/d-failure.png',fullPage:true});console.log((await page.locator('body').innerText()).slice(-650))}
 throw e
}finally{
 await browser?.close()
 if(server.exitCode===null)server.kill()
 await closed
 const checked=realpathSync(dir)
 if(dirname(checked)===base&&/^gvs-2-ui-[A-Za-z0-9]{6}$/.test(basename(checked)))rmSync(checked,{recursive:true,maxRetries:4})
}
