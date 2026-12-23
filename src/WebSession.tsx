import React,{useEffect,useRef,useState,useImperativeHandle,useLayoutEffect} from 'react'
import {AudioLines,Check,Copy,Download,ExternalLink,FileAudio,Globe,LoaderCircle,Radio,Square,X} from 'lucide-react'
import {guidedScript,effects,webVoice,type Role,type Take,type WebMethod} from './shared.ts'
import {startCapture,type CaptureSession} from './capture.ts'
import {prepareWebAudio} from './webAudio.ts'
import {req,request} from './client.ts'
import {copyLine,openStudioPage,focusStudioPage} from './transfer.ts'
import {type WebLink,type QuickAction,type WebPreference} from './rapid.ts'
import './web.css'

type Phase='ready'|'starting'|'listening'|'recording'|'saving'|'retry'
type Pending={method:WebMethod,wave:Blob,tagged:boolean}
export type SessionButtons={quick:(action:QuickAction)=>void}
type Props={role:Role,close:()=>void,finish:(m:Take)=>void,link:WebLink,pref:WebPreference,change:(p:Partial<WebPreference>)=>void,ref:React.Ref<SessionButtons>}
const stopWatch=(token:string)=>void req('inbox/cancel',{token},{},true).catch(()=>{})
const clock=(time:number)=>String(Math.floor(time/60)).padStart(2,'0')+':'+String(Math.floor(time%60)).padStart(2,'0')

export function WebSession({role,close,finish,link,pref,change,ref}:Props){
 const tagged=pref.tagged
 const [quick,setQuick]=useState<QuickAction|null>(null)
 const [blocked,setBlocked]=useState(false)
 const [heard,setHeard]=useState(false)
 const [copied,setCopied]=useState('')
 const [tab,setTab]=useState<'capture'|'download'>('capture')
 const [phase,setPhase]=useState<Phase>('ready')
 const [error,setError]=useState('')
 const [meter,setMeter]=useState({level:0,seconds:0})
 const [folder,setFolder]=useState('')
 const dialog=useRef<HTMLDialogElement>(null),picker=useRef<HTMLInputElement>(null)
 const capture=useRef<CaptureSession|null>(null),token=useRef(''),timer=useRef(0)
 const pending=useRef<Pending|null>(null)
 const alive=useRef(true)
 const text=tagged?guidedScript(role):role.text
 const voice=webVoice(role).trim()
 const ready=phase==='ready'
 function cancel(){
  capture.current?.cancel()
  capture.current=null
  window.clearTimeout(timer.current)
  if(token.current)stopWatch(token.current)
  token.current=''
  pending.current=null
 }
 useLayoutEffect(()=>{
  alive.current=true
  dialog.current?.showModal()
  const leave=()=>{cancel();setPhase('ready')}
  window.addEventListener('pagehide',leave)
  return()=>{alive.current=false;cancel();window.removeEventListener('pagehide',leave)}
 },[])
 useEffect(()=>{
  const keys=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||e.isComposing||e.altKey||e.key!=='Enter'||!(e.ctrlKey||e.metaKey))return
   e.preventDefault()
   if(e.repeat)return
   if(phase==='recording'&&!e.shiftKey)void stop()
   else if(ready)startQuick(e.shiftKey?'download':'capture')
  }
  window.addEventListener('keydown',keys)
  return()=>window.removeEventListener('keydown',keys)
 })
 useImperativeHandle(ref,()=>({quick:startQuick}))
 function startQuick(action:QuickAction){
  if(!ready)return
  setQuick(action)
  setTab(action)
  void copy()
  if(action==='capture'){
   void record(true)
  }else{
   void watch()
   setBlocked(!openStudioPage())
  }
 }
 function fail(e:unknown){
  if(!alive.current)return
  setError(e instanceof Error?e.message:'操作失败，请重新尝试')
  if(!pending.current)setQuick(null)
  setPhase(pending.current?'retry':'ready')
 }
 async function copy(){
  const ok=await copyLine(text)
  if(alive.current)setCopied(ok?'已复制':'复制未成功，请选中上方台词按 Ctrl+C 再粘贴。')
 }
 function open(e:React.MouseEvent<HTMLAnchorElement>){
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
  e.preventDefault()
  void copy()
  setBlocked(!openStudioPage())
 }
 async function save(p:Pending){
  pending.current=p
  setPhase('saving');setError('')
  try{
   const take=await req('web-take',p.wave,{
    'x-role':encodeURIComponent(JSON.stringify(role)),'x-method':p.method,'x-tagged':p.tagged?'1':'0'
   })
   pending.current=null
   if(alive.current)finish(take)
  }catch(e){fail(e)}
 }
 async function receive(blob:Blob,method:WebMethod){
  if(!alive.current)return
  setPhase('saving');setError('')
  try{
   if(blob.size>32_000_000)throw Error('音频超过 32 MB，请分段导入。')
   const wave=await prepareWebAudio(blob,method==='capture')
   if(alive.current)await save({wave,method,tagged})
  }catch(e){fail(e)}
 }
 async function stop(){
  const current=capture.current
  if(!current)return
  capture.current=null
  setPhase('saving')
  try{
   const audio=await current.stop().finally(link.idle)
   await receive(audio,'capture')
  }catch(e){fail(e)}
 }
 async function record(reusable=false){
  setError('');setPhase('starting');setMeter({level:0,seconds:0});setHeard(false)
  const meterChanged=(level:number,seconds:number)=>{
   setMeter({level,seconds})
   if(level>.004)setHeard(true)
  }
  try{
   if(!reusable&&link.connected)link.disconnect()
   const session=reusable
     ?await (await link.acquire()).arm(meterChanged,()=>void stop(),pref.tail)
     :await startCapture(meterChanged,()=>void stop())
   if(!alive.current){session.cancel();return}
   capture.current=session
   setPhase('recording')
   if(reusable&&link.connected)focusStudioPage()
  }catch(e){if(reusable)link.disconnect();fail(e)}
 }
 async function watch(){
  setError('');setPhase('starting')
  try{
   const session=await req('inbox/start',{})
   if(!alive.current){stopWatch(session.token);return}
   token.current=session.token
   setFolder(session.folder);setPhase('listening')
   const poll=async()=>{
    try{
     const res=await request('inbox/poll',{token:session.token})
     if(token.current!==session.token)return
     if(res.status===204){timer.current=window.setTimeout(poll,1100);return}
     const blob=await res.blob()
     if(token.current!==session.token)return
     token.current=''
     await receive(blob,'download')
    }catch(e){
     if(token.current!==session.token)return
     cancel();fail(e)
    }
   }
   timer.current=window.setTimeout(poll,1000)
  }catch(e){fail(e)}
 }
 function discard(){
  cancel();if(quick==='capture')link.disconnect()
  setQuick(null);setError('');setPhase('ready')
 }
 function choose(method:'capture'|'download'){
  setTab(method);setError('')
 }
 const canClose=ready||phase==='listening'
 const compact=!!quick&&phase!=='ready'
 return <dialog className="web-dialog" ref={dialog} aria-labelledby="web-title" onCancel={e=>{e.preventDefault();if(canClose)close()}}>
  <div className="row spread">
   <h2 id="web-title"><Globe/>ElevenLabs 网页配音</h2>
   <button title="关闭" disabled={!canClose} onClick={close}><X/></button>
  </div>
  <div className="web-id row">
   <strong>{role.name}</strong><span className="mono">{role.line}</span>
   <span className="row"><Radio/>{effects[role.effect]}</span>
  </div>
  {compact&&copied==='已复制'?<div className="quick-summary">
   <div className="row spread"><span><Check/>已复制{tagged?'台词和提示':'纯台词'}</span><button onClick={copy}><Copy/>再次复制</button></div>
   <div className="web-script">{text}</div>
   {voice&&<p>网页音色 · {voice}</p>}
  </div>:<section>
   <div className="row spread">
    <h3><span>01</span> 复制台词</h3>
    <div className="switch">{[false,true].map(v=><button key={String(v)} disabled={!ready} aria-pressed={v===tagged} className={v===tagged?'on':''} onClick={()=>{change({tagged:v});setCopied('')}}>{v?'含表演提示':'纯台词'}</button>)}</div>
   </div>
   <div className="web-script" tabIndex={0}>{text.split(/(\[[^\]\n]*\])/g).map((part,i)=>i%2?<span key={i}>{part}</span>:part)}</div>
   <p className="web-note">在网页选择 <strong>{voice||'所需音色'}</strong>{voice==='Lauren'?' · Immersive, Gripping Narrator':''}，粘贴台词并生成。{tagged&&<span>若网页读出表演提示，可切换到「纯台词」。</span>}</p>
   <div className="row web-link">
    <button className="secondary" onClick={copy} aria-label="复制台词">{copied==='已复制'?<Check/>:<Copy/>}{copied==='已复制'?'已复制':'仅复制'}</button>
    <a className="primary" href="https://elevenlabs.io/text-to-speech" rel="noopener noreferrer" target="_blank" onClick={open}>复制并打开 ElevenLabs <ExternalLink/></a>
   </div>
   {copied&&copied!=='已复制'&&<p className="error">{copied}</p>}
  </section>}
  {blocked&&<p className="error">浏览器未能打开网页，请直接切到已有的 ElevenLabs 标签页，或允许本地工作台打开新页面。</p>}
  <section className="receive">
   {!compact&&<div className="row spread">
    <h3><span>02</span> 接收音频</h3>
    <button className="upload" disabled={!ready} onClick={()=>picker.current?.click()}><FileAudio/>选择文件</button>
    <input hidden type="file" ref={picker} accept=".wav,.mp3,.m4a,.ogg,.flac" onChange={e=>{
     const file=e.currentTarget.files?.[0];e.currentTarget.value=''
     if(file&&ready)void receive(file,'file')
    }}/>
   </div>}
   {ready&&<>
    <div className="web-tabs row">
     <button aria-pressed={tab==='capture'} onClick={()=>choose('capture')}><AudioLines/>网页内录</button>
     <button aria-pressed={tab==='download'} onClick={()=>choose('download')}><Download/>接收下载</button>
    </div>
    {tab==='capture'?<>
     <p>选择 ElevenLabs 标签页，勾选「共享标签页音频」，然后播放配音。也可共享整个屏幕的系统音频，会录入其他应用的声音。仅保存音频。</p>
     <button className="secondary wide" onClick={()=>record()}><span className="rec-dot"/>开始内录</button>
    </>:<>
     <p>先开启接收，再到网页下载。10 分钟内只接收一份新文件，文件名须以 ElevenLabs 开头。其他文件请点「选择文件」。</p>
     <button className="secondary wide" onClick={watch}><Download/>开始接收</button>
    </>}
   </>}
   {phase==='recording'&&<>
    <div className={'web-meter row'+(quick?' quick-live':'')}><span className="rec-dot"/>{quick&&!heard?'等待播放':'内录中'}<div><i style={{width:Math.min(100,Math.sqrt(meter.level)*120)+'%'}}/></div><span className="mono">{clock(meter.seconds)} / 04:00</span></div>
    {quick?<p>在共享的 ElevenLabs 标签页粘贴并生成，播放一次。{pref.tail?'有声后连续静音 '+pref.tail+' 秒即自动保存。':'回工作台按 Ctrl + Enter 停止并保存。'}本次结束后标签页保持连接，空闲 5 分钟断开。</p>:<p>现在播放网页配音。点击下方按钮或停止共享即可保存，自动裁去首尾较长的静音。</p>}
    <div className="row web-link"><button className="secondary" onClick={discard}>放弃内录</button><button className="primary" onClick={stop}><Square fill="currentColor"/>停止并保存</button></div>
   </>}
   {phase==='listening'&&<>
    <p className="row web-wait"><LoaderCircle className="spin"/>正在等待新的 ElevenLabs 下载</p>
    {quick&&<p>在网页粘贴并生成，再下载音频。10 分钟内只接收一个以 ElevenLabs 开头的新文件。</p>}
    <p className="mono">{folder}</p>
    <button onClick={discard} className="secondary wide">取消接收</button>
   </>}
   {phase==='retry'&&<div className="row web-link"><button className="secondary" onClick={discard}>放弃本次</button><button className="primary" onClick={()=>save(pending.current!)}>重试保存</button></div>}
   {(phase==='starting'||phase==='saving')&&<p className="row web-wait"><LoaderCircle className="spin"/>{phase==='saving'?'正在处理音频并导出 WAV…':tab==='capture'?'请在浏览器中选择共享来源…':'正在准备接收…'}</p>}
   {error&&<p role="alert" className="error">{error}</p>}
  </section>
  <p className="web-foot"><Check/>自动归档原声 · {effects[role.effect]} WAV 导出至 <span className="mono">data/exports</span></p>
 </dialog>
}
