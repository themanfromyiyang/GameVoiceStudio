import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {AudioLines,Check,LoaderCircle,Search,Unplug,X,Layers2} from 'lucide-react'
import {req,request} from './client.ts'
import {guidedScript,webVoice,effects,type Role,type Take} from './shared.ts'
import {PairReview} from './PairReview.tsx'
import {prepareWebAudio} from './webAudio.ts'
import {copyLine,focusStudioPage} from './transfer.ts'
import {capturePair} from './pairCapture.ts'
import {type WebLink,type WebPreference} from './rapid.ts'

type Side=0|1
type Voice={id:string,name:string}
type Props={role:Role,pref:WebPreference,link:WebLink,disabled:boolean,before:()=>void,finish:(takes:Take[])=>void}
type Mode='bind'|'cloud'|'pair'
const message=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重试'
const key=(r:Role)=>'gvs.duo.'+r.id
function read(r:Role):Voice|null{
 try{const binding=JSON.parse(localStorage.getItem(key(r))||'null')
  if(binding?.memo===webVoice(r)&&binding.id&&binding.name)return binding
 }catch{}
 return null
}

export function Duo({role,pref,link,disabled,before,finish}:Props){
 const [voice,setVoice]=useState(()=>read(role))
 const [connected,connect]=useState(false),[mode,setMode]=useState<Mode|null>(null)
 const [waiting,wait]=useState(''),[error,fail]=useState(''),[query,input]=useState('')
 const [voices,list]=useState<Voice[]>([]),[clips,setClips]=useState<[Blob|null,Blob|null]>([null,null])
 const [chosen,select]=useState<Side|null>(null),[active,activate]=useState<Side|null>(null)
 const [meter,level]=useState(0),[copied,copy]=useState(false)
 const rec=useRef<ReturnType<typeof capturePair>|null>(null),serial=useRef(0),dialog=useRef<HTMLDialogElement>(null)
 const saved=useRef<[Take|null,Take|null]>([null,null])
 const busy=!!waiting
 const memo=webVoice(role)
 const complete=!!(clips[0]&&clips[1])
 useEffect(()=>{setVoice(read(role))},[role.id,memo])
 useEffect(()=>{
  let live=true
  void req('duo/status').then(info=>{if(live)connect(info.connected)}).catch(()=>{})
  return()=>{live=false;serial.current++;rec.current?.cancel();if(rec.current)link.disconnect()}
 },[])
 useLayoutEffect(()=>{if(mode)dialog.current?.showModal()},[mode])
 function start(next:Mode){
  if(mode||busy)return
  before()
  fail('');list([]);select(null);activate(null);level(0);copy(false)
  setClips([null,null]);saved.current=[null,null]
  setMode(next)
  return ++serial.current
 }
 function close(){
  if(busy&&mode!=='bind')return
  if(rec.current){rec.current.cancel();rec.current=null;link.disconnect()}
  serial.current++
  setMode(null);wait('');fail('')
 }
 async function find(search:string,n=serial.current){
  fail('');wait('正在查找音色…');list([])
  try{
   const result=await req('duo/voices',{search})
   if(n!==serial.current)return
   list(result.voices)
   if(!result.voices.length)fail('没有匹配的可用音色。请换个关键词，或在 ElevenLabs 添加后再搜索。')
  }catch(e){if(n===serial.current)fail(message(e))}
  finally{if(n===serial.current)wait('')}
 }
 async function bind(){
  const n=start('bind')
  if(!n)return
  const search=voice?.name||memo
  input(search)
  if(!connected){
   wait('请在浏览器登录 ElevenLabs 并授权，完成后会自动显示音色。')
   try{
    await req('duo/login',{})
    connect(true)
    if(n!==serial.current)return
   }catch(e){if(n===serial.current){wait('');fail(message(e))}return}
  }
  await find(search,n)
 }
 function choose(v:Voice){
  setVoice(v)
  try{localStorage.setItem(key(role),JSON.stringify({...v,memo}))}catch{}
  close()
 }
 async function unbind(){
  wait('正在断开连接…')
  try{await req('duo/logout',{});connect(false);setVoice(null);try{localStorage.removeItem(key(role))}catch{};close()}
  catch(e){fail(message(e))}finally{wait('')}
 }
 async function receive(input:Blob,i:Side,n:number,trim=false){
  if(input.size>32000000)throw Error('音频超过 32 MB。')
  const wav=await prepareWebAudio(input,trim)
  if(n===serial.current)setClips(prev=>i?[prev[0],wav]:[wav,prev[1]])
 }
 async function generate(){
  if(!voice||disabled||!connected)return
  const n=start('cloud')
  if(!n)return
  wait('正在生成两个录次，请勿重复提交…')
  try{
   const result=await req('duo/generate',{voiceId:voice.id,role,tagged:pref.tagged})
   if(n!==serial.current)return
   if(result.voiceId!==voice.id||!result.job)throw Error('返回的任务与音色不匹配。请先检查 ElevenLabs 的生成记录。')
   wait('正在加载原声…')
   const loaded=await Promise.allSettled(([0,1] as const).map(async index=>{
    if(index>=result.count)return
    const res=await request('duo/audio',{job:result.job,index})
    await receive(await res.blob(),index,n)
   }))
   const bad=loaded.find(x=>x.status==='rejected')
   if(bad?.status==='rejected')throw bad.reason
   if(result.count!==2)fail('仅收到一版，已保留可试听的音频。请核对平台记录，未自动补生成。')
  }catch(e){if(n===serial.current)fail(message(e))}
  finally{if(n===serial.current)wait('')}
 }
 async function recordPair(){
  const n=start('pair')
  if(!n)return
  wait('请选择 ElevenLabs 标签页并共享音频。')
  void copyLine(pref.tagged?guidedScript(role):role.text).then(ok=>{if(n===serial.current)copy(ok)})
  try{
   const tab=await link.acquire()
   if(n!==serial.current)return
   wait('')
   const end=()=>{rec.current=null;activate(null);link.idle()}
   rec.current=capturePair(tab,pref.tail,{
    onMeter:(v,t,i)=>{activate(i);level(v);if(t===0&&i===0&&link.connected)focusStudioPage()},
    onClip:(b,i)=>void receive(b,i,n,true).catch(e=>{if(n===serial.current)fail(message(e))}),
    onDone:end,onError:e=>{end();fail(message(e))}
   })
  }catch(e){link.disconnect();wait('');fail(message(e))}
 }
 async function save(){
  if(busy||rec.current)return
  wait('正在归档录音并导出 WAV…');fail('')
  try{
   const last=chosen??0
   const order:Side[]=last?[0,1]:[1,0]
   for(const i of order){
    if(!clips[i]||saved.current[i])continue
    saved.current[i]=await req('web-take',clips[i],{
     'x-role':encodeURIComponent(JSON.stringify(mode==='cloud'?{...role,webVoice:voice?.name.slice(0,100),eleven:voice?.id}:role)),
     'x-method':mode==='cloud'?'duo':'capture','x-tagged':pref.tagged?'1':'0','x-variant':i?'B':'A'
    })
   }
   const group=order.reverse().map(i=>saved.current[i]).filter((t):t is Take=>!!t)
   setMode(null);finish(group)
  }catch(e){fail(message(e))}
  finally{wait('')}
 }
 return <>
  <div className="duo-controls">
   <div className="row spread">
    <button className="duo-voice" aria-label="绑定双版音色" title={connected?'搜索、切换双版音色或断开授权':'通过浏览器登录，无需 API Key'} onClick={bind}>
     {connected?<Check/>:<Layers2/>}<span>{connected?voice?.name||'绑定双版音色':'连接双版生成'}</span>
    </button>
    <button onClick={recordPair} disabled={disabled} title="手动在网页依次播放两版，声场自动分段收录">网页双录</button>
   </div>
   {voice&&connected&&<button className="primary duo-go" onClick={generate} aria-label="生成 A / B" disabled={disabled||busy} title="发送台词和所选音色到 ElevenLabs，生成两版并消耗账号额度"><AudioLines/>生成 A / B <small>消耗额度</small></button>}
  </div>
  {mode&&<dialog className="web-dialog pair-dialog" ref={dialog} aria-label="ElevenLabs 双版配音" onCancel={e=>{e.preventDefault();close()}}>
   <div className="row spread"><h2><Layers2/>{mode==='bind'?'ElevenLabs · 双版音色':'ElevenLabs · A / B 试听'}</h2><button aria-label="关闭双版配音" disabled={busy&&mode!=='bind'} onClick={close}><X/></button></div>
   <div className="web-id row"><strong>{role.name}</strong><span className="mono">{role.line}</span><span className="row">{mode==='cloud'?voice?.name:memo}</span></div>
   {mode==='bind'?<>
    <p>每个角色只需绑定一次。确认后，点击「生成 A / B」会将当前英文台词和选中的提示发送给 ElevenLabs，使用账号额度生成两版。网页登录无需 API Key。</p>
    {connected&&<>
     <form className="row duo-search" onSubmit={e=>{e.preventDefault();void find(query)}}>
      <input aria-label="双版音色名称" value={query} maxLength={100} onChange={e=>input(e.target.value)} placeholder="输入音色名称"/>
      <button className="secondary" disabled={busy}><Search/>搜索</button>
     </form>
     <div className="duo-list">{voices.map(v=><button onClick={()=>choose(v)} key={v.id}><span>{v.name}</span><small className="mono">{v.id}</small></button>)}</div>
     <button disabled={busy} className="duo-unlink" onClick={unbind}><Unplug/>断开本机双版连接</button>
    </>}
   </>:<>
    <div className="web-script">{pref.tagged?guidedScript(role):role.text}</div>
    <PairReview clips={clips} active={active} selected={chosen} select={select} busy={busy}/>
    {active!==null&&<><p>{copied?'已复制台词。':'请复制上方台词。'}在共享标签页播放 {active?'B':'A'} 版。{pref.tail?'两次播放之间留出至少 '+(pref.tail+1)+' 秒静音。':'每次播完回到声场，点击结束本段。'}</p>
     <div className="web-meter row"><span className="rec-dot"/>{active?'B':'A'} 内录中<div><i style={{width:Math.min(100,Math.sqrt(meter)*120)+'%'}}/></div><button className="secondary" onClick={()=>rec.current?.stopClip()}>结束本段</button></div></>}
    {!busy&&active===null&&clips.some(Boolean)&&<>
     <p>试听为原声。保存后可切换后期效果，当前选择为「{effects[role.effect]}」。</p>
     <div className="row web-link"><button className="secondary" onClick={close}>放弃</button><button className="primary" onClick={save}>{complete?'保存两版':'保存已有录音'}</button></div>
    </>}
   </>}
   {busy&&<p className="row web-wait" role="status"><LoaderCircle className="spin"/>{waiting}</p>}
   {error&&<p role="alert" className="error">{error}</p>}
  </dialog>}
 </>
}
