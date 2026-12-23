// Offline Edge test. All navigations are fulfilled in memory. Never use the OS clipboard.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {chromium} from 'playwright-core'
const js=stripTypeScriptTypes(readFileSync(new URL('../src/transfer.ts',import.meta.url),'utf8'))
const browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
try{
 const source='http://127.0.0.1:47773/'
 const destination='https://elevenlabs.io/text-to-speech'
 const visits=[]
 const ctx=await browser.newContext({serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
  const url=route.request().url()
  if(url===source)return route.fulfill({contentType:'text/html',body:'<textarea id="editor">Current script</textarea><button id="send">Copy & open</button><dialog><p>Original content</p><input value="Dialog script"></dialog>'})
  if(url===destination){
   visits.push(url)
   return route.fulfill({contentType:'text/html',body:'<title>Offline destination</title><input id="voice">'})
  }
  return route.abort()
 })
 const page=await ctx.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(5000)
 await page.goto(source)
 const result=await page.evaluate(async source=>{
  const methods=await import(URL.createObjectURL(new Blob([source],{type:'text/javascript'})))
  const {copyLine,openStudioPage}=methods
  const fake={writeText:async text=>{window.last=text}}
  Object.defineProperty(navigator,'clipboard',{value:fake})
  const mockCopy=cmd=>{
   const e=document.activeElement
   if(cmd!=='copy'||e.tagName!=='TEXTAREA')throw Error('Unexpected fallback')
   window.last=e.value.slice(e.selectionStart,e.selectionEnd)
   return true
  }
  Object.defineProperty(document,'execCommand',{value:mockCopy,writable:true})
  if(navigator.clipboard!==fake||document.execCommand!==mockCopy)throw Error('Clipboard mocking failed')
  const check=[]
  const editor=document.getElementById('editor')
  editor.focus();editor.setSelectionRange(2,8,'backward')
  check.push(await copyLine('Hello, Thomas.')&&window.last==='Hello, Thomas.')
  check.push(!await copyLine('   ')&&window.last==='Hello, Thomas.')
  fake.writeText=async()=>{throw Error('denied')}
  check.push(await copyLine('current\n中文')&&window.last==='current\n中文')
  check.push(document.activeElement===editor&&editor.selectionStart===2&&editor.selectionEnd===8&&editor.selectionDirection==='backward')
  const dialog=document.querySelector('dialog'),input=dialog.querySelector('input')
  dialog.showModal()
  input.focus();input.setSelectionRange(1,3)
  check.push(await copyLine('dialog')&&window.last==='dialog'&&document.activeElement===input&&input.selectionStart===1&&input.selectionEnd===3)
  input.blur()
  const s=window.getSelection()
  s.selectAllChildren(dialog.querySelector('p'))
  check.push(await copyLine('dialog #2')&&s.toString()==='Original content')
  dialog.close()
  editor.focus();editor.setSelectionRange(1,4)
  document.execCommand=()=>false
  check.push(!await copyLine('nope')&&document.activeElement===editor&&editor.selectionStart===1&&editor.selectionEnd===4)
  document.execCommand=mockCopy
  let deny
  fake.writeText=()=>new Promise((_,reject)=>{deny=reject})
  const older=copyLine('older')
  fake.writeText=async text=>{window.last=text}
  await copyLine('newer')
  deny(Error('denied'))
  check.push(!await older&&window.last==='newer'&&document.querySelectorAll('textarea').length===1)
  const realOpen=window.open
  window.open=()=>null
  check.push(openStudioPage()===false)
  window.open=realOpen
  document.getElementById('send').onclick=()=>{
   const copied=copyLine('latest draft')
   window.ok=openStudioPage()
   copied.then(ok=>window.copied=ok)
  }
  return check
 },js)
 assert.deepEqual(result,[true,true,true,true,true,true,true,true,true])
 const open=async()=>{
  const [tab]=await Promise.all([ctx.waitForEvent('page',{timeout:5000}),page.click('#send')])
  await tab.waitForURL(destination,{timeout:5000})
  assert(await tab.evaluate(()=>window.opener===null))
  assert(await page.evaluate(()=>window.ok&&window.copied&&window.last==='latest draft'))
  return tab
 }
 const first=await open()
 await first.fill('#voice','Keep this voice')
 await page.bringToFront()
 await page.click('#send')
 assert(await page.evaluate(()=>window.ok))
 assert.equal(ctx.pages().length,2)
 assert.equal(await first.inputValue('#voice'),'Keep this voice')
 await first.close()
 const next=await open()
 assert.equal(await next.inputValue('#voice'),'')
 assert.deepEqual(visits,[destination,destination])
 assert.deepEqual(errors,[])
 console.log('Transfer QA passed: clipboard/fallback, modal, selection, focus, stale permission, opener, popup block, reuse, reopen')
}finally{await browser.close()}
