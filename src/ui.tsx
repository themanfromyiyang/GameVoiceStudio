import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {AudioLines,Library,Settings2,Plus,SquarePen,FileText,Upload,ChevronDown,SlidersHorizontal,Mic,Radio,Check,X,Search,ShieldCheck,HardDrive,MonitorSpeaker,LoaderCircle,ChevronRight,ArrowLeft,Headphones,RefreshCw,BookOpen,Speech,Archive,Clock3,UserRound,ArchiveRestore,TriangleAlert} from 'lucide-react'
import {effects,engines,moods,voices,defaults,webVoice,type Role,type Take} from './shared.ts'
import {Globe,FolderOpen,BookUser,Clapperboard,Sparkles,Undo2} from 'lucide-react'
import {WebSession,type SessionButtons} from './WebSession.tsx'
import {flushSync} from 'react-dom'
import {useWebLink,useWebPreferences,type QuickAction} from './rapid.ts'
import {ExternalLink,Unplug,Download,Timer,TextQuote} from 'lucide-react'
import {openStudioPage} from './transfer.ts'
import {req} from './client.ts'
import {Portrait} from './Artwork.tsx'
import {Player} from './player.tsx'
import {Cast,Writer} from './WritersRoom.tsx'
import {useWriting,type WritingState} from './useWriting.ts'
import {modes,versionPatch,type Version,type ScriptRun} from './director.ts'
import './app.css'
import './director.css'
import './rapid.css'
import {Duo} from './Duo.tsx'
import './duo.css'

type Status={ElevenLabs:boolean,OpenAI:boolean,localVoices:string[]}
type View='studio'|'cast'|'writer'|'library'
function route():View{
 const view=location.hash.slice(1)
 return view==='cast'||view==='writer'||view==='library'?view:'studio'
}
type Studio=WritingState&{roles:Role[],takes:Take[],status:Status}
type Dlg=''|'keys'|'edit'|'voice'|'confirm'|'help'|'restore'|'import'|'new'|'local'|'archive'|'recover'|'web'|'astra'|'pass'
function Modal({title,close,children,busy}:{title:string,close:()=>void,children:React.ReactNode,busy?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{dialog.current?.showModal()},[])
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
 <div className="row spread"><h2>{title}</h2><button disabled={busy} onClick={close} title="关闭"><X/></button></div>
 {children}</dialog>
}
function Select({label,value,options,on,icon,disabled=false}:{label:string,value:string,options:Record<string,string>,on:(v:any)=>void,icon?:React.ReactNode,disabled?:boolean}){
 return <label className="field">{label}<div className="selection">{icon}<select value={value} onChange={e=>on(e.target.value)} disabled={disabled} className={icon?'withIcon':''}>
 {Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><ChevronDown/></div></label>
}
const norm=(v:string)=>v.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
function App({initial}:{initial:Studio}){
 const [roles,setRoles]=useState(initial.roles),[takes,setTakes]=useState(initial.takes),[status,setStatus]=useState(initial.status)
 const live=roles.filter(x=>!x.archived)
 const [selected,setSelected]=useState(live.find(x=>x.id===localStorage.getItem('gvs.active'))?.id||live[0].id)
 const [online,setOnline]=useState(true)
 useEffect(()=>{
  let stopped=false
  const check=async()=>{
    try{const info=await req('health');if(!stopped){setOnline(info.app==='GameVoiceStudio');if(info.status)setStatus(info.status)}}catch{if(!stopped)setOnline(false)}
  }
  window.addEventListener('focus',check)
  const pulse=setInterval(check,15000)
  return()=>{stopped=true;clearInterval(pulse);window.removeEventListener('focus',check)}
 },[])
 const [saved,setSaved]=useState('已保存'),[view,setView]=useState<View>(route),[filter,setFilter]=useState(''),[search,setSearch]=useState('')
 useEffect(()=>{
  const onHash=()=>{if(!document.querySelector('dialog[open]'))setView(route())}
  window.addEventListener('hashchange',onHash)
  return()=>window.removeEventListener('hashchange',onHash)
 },[])
 useEffect(()=>{history.replaceState(null,'',location.pathname+location.search+'#'+view)},[view])
 const [dlg,setDlg]=useState<Dlg>(''),[draft,setDraft]=useState(roles[0]),[err,setErr]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState('')
 const [active,setActive]=useState<Record<string,string>>({}),[keys,setKeys]=useState<Record<string,string>>({})
 const [options,setOptions]=useState<{id:string,name:string}[]>([]),[lookup,setLookup]=useState('')
 const [file,setFile]=useState<File|null>(null)
 const fileInput=useRef<HTMLInputElement>(null)
 const r=roles.find(x=>x.id===selected)!
 const {pref,change}=useWebPreferences(r.id)
 const link=useWebLink()
 const webSession=useRef<SessionButtons>(null)
 const library=view==='library'
 const desk=useWriting(initial,r)
 const [choice,setChoice]=useState<{v:Version,line:string}>()
 const [undo,setUndo]=useState<Role>()
 const items=takes.filter(t=>t.role.id===r.id)
 const t=items.find(x=>x.id===active[r.id])||items[0]
 const engine=r.engine,local=engine==='Local',eleven=engine==='ElevenLabs',web=engine==='ElevenWeb'
 const source=local?'Windows 语音':eleven?'Eleven v3':'gpt-realtime-2.1'
 const localList=Object.fromEntries(status.localVoices.map((v,i)=>[i,v.replace('Microsoft ','')]))
 const show=(name:Dlg)=>{setErr('');setDlg(name);setKeys({});setOptions([]);setDraft(r);setLookup(r.id==='handler'?'Lauren':'')}
 useEffect(()=>{if(notice){const h=setTimeout(()=>setNotice(''),3500);return()=>clearTimeout(h)}},[notice])
 const task=async(label:string,fn:()=>Promise<void>)=>{
  if(busy)return
  setErr('');setBusy(label)
  try{await fn()}catch(e){setErr((e as Error).message)}finally{setBusy('')}
 }
 const q=useRef(Promise.resolve()), pending=useRef<Role|undefined>(undefined), timer=useRef<number>(0)
 const flush=()=>{
  window.clearTimeout(timer.current)
  const target=pending.current
  if(!target)return q.current
  pending.current=undefined
  const job=q.current.then(async()=>{await req('save',target,{},true)})
  q.current=job.then(()=>{if(q.current===next&&!pending.current)setSaved('已保存')},e=>{setSaved('保存失败');setErr(e.message)})
  const next=q.current
  return next
 }
 useEffect(()=>{window.addEventListener('pagehide',flush);return()=>window.removeEventListener('pagehide',flush)},[])
 const update=(patch:Partial<Role>)=>{
  if(undo?.id===r.id&&['text','mood','line','direction'].some(key=>Object.hasOwn(patch,key)))setUndo(undefined)
  const next={...r,...patch}
  setRoles(list=>list.map(x=>x.id===r.id?next:x))
  pending.current=next;setSaved('保存中');window.clearTimeout(timer.current);timer.current=window.setTimeout(flush,400)
 }
 const go=(page:View)=>{
  void flush();void desk.flush();setView(page);setErr('');setNotice('')
  if(page==='library'){setFilter('');setSearch('')}
  window.scrollTo(0,0)
 }
 const select=(id:string)=>{
  flush();void desk.flush();setSelected(id);localStorage.setItem('gvs.active',id);if(library)setView('studio');setErr('');setNotice('')
 }
 const saveProfile=()=>task('保存中',async()=>{
  const fixed={...draft,name:draft.name.trim(),code:draft.code.trim().toUpperCase(),line:draft.line.trim()||'LINE_001'}
  if(roles.some(x=>x.id!==fixed.id&&x.code===fixed.code))throw Error('角色代号已存在')
  await flush();await req('save',fixed)
  setRoles(list=>list.some(x=>x.id===fixed.id)?list.map(x=>x.id===fixed.id?fixed:x):[...list,fixed])
  select(fixed.id);show('');setSaved('已保存');setNotice('角色已保存')
 })
 const archive=(item:Role,flag:boolean)=>task('保存中',async()=>{
  await flush()
  const updated=await req('save',{...item,archived:flag})
  setRoles(old=>old.map(x=>x.id===item.id?updated:x))
  if(flag)select(live.find(x=>x.id!==item.id)!.id)
  else select(item.id)
  show('');setNotice(flag?'已归档，历史录音保留':'已恢复角色')
 })
 const finish=(m:Take)=>{
  setTakes(items=>[m,...items]);setActive(a=>({...a,[m.role.id]:m.id}));show('')
  setNotice(m.web?'':'已保存到录音库 · '+m.duration.toFixed(2)+' 秒')
 }
 const generate=(role:Role)=>task('正在生成配音…',async()=>{
  await flush()
  const m=await req('generate',role)
  finish(m)
 })
 const run=()=>{
  if(!r.text.trim())return setErr('请先填写台词')
  if(web){
   document.querySelector('audio')?.pause()
   void flush()
   return show('web')
  }
  if(local)return show('local')
  if(!status[engine])return show('keys')
  if(eleven&&!r.eleven)return show('voice')
  show('confirm')
 }
 const load=(m:Take)=>{
  if(roles.find(x=>x.id===m.role.id)?.archived){show('recover');setActive(a=>({...a,[m.role.id]:m.id}));return}
  select(m.role.id);setActive(a=>({...a,[m.role.id]:m.id}))
 }
 const importWave=()=>file&&task('导入中…',async()=>{
   if(file.size>32000000)throw Error('文件超过 32 MB')
   await flush()
   finish(await req('import',file,{'x-role':encodeURIComponent(JSON.stringify({...r,line:draft.line,text:draft.text}))}))
   update({line:draft.line,text:draft.text})
 })
 const direct=()=>task('Astra 正在创作…',async()=>{
   await flush()
   if(!await desk.flush())throw Error('未能保存角色档案或剧本，请检查本地服务')
   const context={name:r.name,bio:r.bio,mood:r.mood,card:desk.card}
   const result:ScriptRun=await req('direct',{roleId:r.id,brief:desk.brief,context,confirm:true})
   desk.addRun(result);show('');setNotice('三版方案已保存到剧本历史')
 })
 const sendVersion=()=>task('保存中',async()=>{
   if(!choice)return
   if(!await desk.flush())throw Error('创作输入未能保存，请检查本地服务')
   await flush()
   const assigned={...r,...versionPatch(choice.v,choice.line)}
   const savedRole:Role=await req('save',assigned)
   setRoles(prev=>prev.map(x=>x.id===r.id?savedRole:x))
   setUndo(r);setSaved('已保存');show('');go('studio')
 })
 const bar=(name:string,fn:()=>void,disabled=false)=><div className="actions row"><button className="secondary" disabled={!!busy} onClick={()=>show('')}>取消</button><button className="primary" onClick={fn} disabled={!!busy||disabled}>{busy?<><LoaderCircle className="spin"/>{busy}</>:name}</button></div>
 const editLine=(obj:Role,change:(s:string)=>void)=><input onBlur={()=>{if(!obj.line)change('LINE_001')}} aria-label="台词编号" maxLength={60} className="mono lineid" value={obj.line} onChange={e=>change(e.target.value.replace(/[^a-zA-Z0-9_-]/g,'').toUpperCase())} placeholder="LINE_001"/>
 const seen=takes.filter(a=>(!filter||a.role.id===filter)&&[a.role.line,a.role.name,a.role.text,a.source,a.role.webVoice,a.web?.filename].join(' ').toLowerCase().includes(search.toLowerCase().trim()))
 const noKey=!local&&!web&&!status[engine]
 const emptyVoice=eleven&&!r.eleven
 const canGen=online&&!!r.text.trim()&&!!r.line&&(local?!!status.localVoices.length:true)
 const quick=(action:QuickAction)=>{
  if(!web||view!=='studio'||dlg||busy||!canGen)return
  // Mount the recipient before the gesture ends. Clipboard and display sharing
  // must both originate from this click or keystroke, not a deferred effect.
  flushSync(run)
  webSession.current?.quick(action)
 }
 useEffect(()=>{
  if(!web||view!=='studio'||dlg||busy)return
  const onKey=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||e.isComposing||e.altKey||e.key!=='Enter'||(!e.ctrlKey&&!e.metaKey)||document.querySelector('dialog[open]'))return
   e.preventDefault()
   if(e.repeat)return
   if(!canGen){setErr(online?'请先填写台词和编号':'本地服务已离线');return}
   quick(e.shiftKey?'download':'capture')
  }
  window.addEventListener('keydown',onKey)
  return()=>window.removeEventListener('keydown',onKey)
 })
 const cloudName=eleven?'ElevenLabs':'OpenAI'
 return <>
 <header><div className="row brand"><img src="/logo.svg" width="34" alt=""/><strong>声场</strong><span>GAME VOICE<br/>STUDIO</span></div>
 <nav className="row" aria-label="工作区">
  <button className={view==='cast'?'chosen':''} onClick={()=>go('cast')}><BookUser/>角色档案</button>
  <button className={view==='writer'?'chosen':''} onClick={()=>go('writer')}><Clapperboard/>剧本创作</button>
  <button className={view==='studio'?'chosen':''} onClick={()=>go('studio')}><AudioLines/>配音工作台</button>
  <button className={library?'chosen':''} onClick={()=>go('library')}><Library/>录音库</button>
 </nav>
 <div className="row topRight">{link.connected?<button className="disconnect" onClick={link.disconnect} aria-label="断开共享" title="标签页已连接，空闲时不录音，5 分钟后断开"><Unplug/><span>断开共享</span></button>:<span className="row online"><b style={{background:online?'#7dd9ae':'#ed8276'}}/>{online?'本地运行':'本地服务已离线'}</span>}<button onClick={()=>show('keys')} className="secondary"><Settings2/>API 设置</button></div></header>
 <div className="workspace">
 <aside className="rail">
 <div className="row spread"><h2>角色列表 <span className="number">{live.length}</span></h2><button className="add" title="添加角色" onClick={()=>{show('new');setDraft({...defaults[0],id:crypto.randomUUID(),icon:3,code:'ROLE_'+String(roles.length+1).padStart(2,'0'),name:'',line:'LINE_001',bio:'',text:'',direction:'',mood:'自然',effect:'Clean'})}}><Plus/></button></div>
 <div className="roles">{live.map(a=><button key={a.id} className={'role '+(a.id===r.id&&!library?'active':'')} onClick={()=>select(a.id)}><Portrait icon={a.icon}/><div><strong>{a.name}</strong><small className="mono">{a.code}</small></div>{a.id===r.id&&!library&&<span className="indicator"/>}</button>)}</div>
 <div className="railBottom">
 {roles.length>live.length&&<button className="guide" title="已归档" onClick={()=>show('recover')}><Archive/>已归档 ({roles.length-live.length})<ChevronRight/></button>}
 <button className="guide" onClick={()=>show('help')}><BookOpen/>使用指南<ChevronRight/></button>
 <div className="row disk"><HardDrive/><div>本地资料库<small>{takes.length} 条录音 · {roles.length} 个角色</small></div></div>
 </div></aside>
 {view==='cast'?<Cast role={r} desk={desk} edit={()=>show('edit')} write={()=>go('writer')}/>:view==='writer'?<Writer key={r.id} role={r} desk={desk} hasKey={status.OpenAI} keys={()=>show('keys')} cast={()=>go('cast')} confirm={()=>show('astra')} apply={(v,line)=>{setChoice({v,line});show('pass')}}/>:library?<main className="library">
 <div className="row spread"><h1>录音库</h1><button className="secondary" onClick={()=>go('studio')}><ArrowLeft/>返回工作台</button></div>
 <div className="row tools"><div className="query"><Search/><input type="search" placeholder="搜索台词、角色或编号" value={search} onChange={e=>setSearch(e.target.value)}/></div>
 <Select label="" value={filter} options={{'':'全部角色',...Object.fromEntries(roles.map(a=>[a.id,a.name]))}} on={setFilter}/></div>
 <div className="card records">
 {seen.map(m=><button key={m.id} className="record" onClick={()=>load(m)}>
 <Portrait icon={m.role.icon}/><div><strong>{m.role.name}{roles.find(a=>a.id===m.role.id)?.archived?'（已归档）':''}</strong> <span className="mono">{m.role.line}</span><p>{m.role.text||'导入的 WAV'}</p></div>
 <div className="details">{m.source}<small>{new Date(m.at).toLocaleString('zh-CN',{hour12:false})}</small></div><span className="mono">{m.duration.toFixed(2)}s</span><ChevronRight/></button>)}
 {!seen.length&&<div className="empty">没有匹配的录音</div>}
 </div>
 </main>:<>
 <main className="stage">
 <section className="hero"><div className="tag"><Radio size={15}/>{r.code}</div>
 <div className="row"><h1>{r.name}</h1><button title="编辑角色" onClick={()=>show('edit')}><SquarePen/></button></div><p title={r.bio}>{r.bio||'编辑角色，记录人物性格与声音特点。'}</p></section>
 <section className="card script">
 <div className="row spread"><h2><FileText/>台词编辑</h2><div className="studio-links row">{undo?.id===r.id&&<button className="upload" title="恢复送入剧本之前的台词和表演" onClick={()=>{update({text:undo.text,direction:undo.direction,line:undo.line,mood:undo.mood});setUndo(undefined)}}><Undo2/>撤回</button>}<button className="upload" onClick={()=>go('writer')}><Sparkles/>Astra 编剧</button><button className="upload" onClick={()=>fileInput.current?.click()}><Upload/>导入 WAV</button></div></div>
 <div className="writing"><textarea aria-label="台词" maxLength={1500} value={r.text} onChange={e=>update({text:e.target.value})} placeholder="输入这个角色要说的台词…" spellCheck={false}/>
 <div className="row spread foot"><div className="row"><span>编号</span>{editLine(r,line=>update({line}))}</div><span className="mono">{r.text.length} / 1500</span></div></div>
 </section>
 <Player key={r.id} r={r} t={t} upload={()=>fileInput.current?.click()} restore={()=>show('restore')}/>
   {t?.web&&<div className="web-receipt row" role="status">
    <div><span>{t.role.webVoice||'网页音色'} · {t.web.tagged?'含提示':'纯台词'} · 已导出 {effects[t.role.effect]}</span><small className="mono" title={t.web.filename}>{t.web.filename}</small></div>
    <button onClick={()=>task('打开中',async()=>{await req('exports/open',{})})} title="打开 data/exports"><FolderOpen/>打开目录</button>
   </div>}
 <div className="row subinfo"><span className="row">{saved==='已保存'?<Check/>:<Clock3/>}{saved==='已保存'?'草稿已保存到本地':saved}</span><span>WAV · 24 kHz · 16 bit · Mono</span></div>
 {t?.transcript&&norm(t.transcript)!==norm(t.role.text)&&<p className="warning">模型返回的转写与台词不同，请展开转写并试听核对。</p>}
 </main>
 <aside className="panel">
 <h2><SlidersHorizontal/>声音设置</h2>
 <Select label="配音引擎" value={engine} options={engines} on={v=>update({engine:v})} icon={web?<Globe/>:eleven?<strong className="engineLogo">Ⅱ</strong>:local?<MonitorSpeaker/>:<AudioLines/>}/>
 {web?<div className="field">
 <div className="row spread quick-first"><label htmlFor="web-voice-id">网页音色</label><button title="打开或返回 ElevenLabs 网页，无需密钥" onClick={()=>{if(!openStudioPage())setErr('浏览器未能打开网页，请允许弹出窗口后重试')}}>打开 ElevenLabs<ExternalLink/></button></div>
 <div className="web-voice"><UserRound/><input id="web-voice-id" title="仅作音色名称备忘，请在网页选择对应音色" aria-label="网页音色" value={webVoice(r)} maxLength={100} onChange={e=>update({webVoice:e.target.value})} placeholder="在网页选音色，如 Lauren"/></div></div>:eleven?<label className="field">角色音色<button className="selectbtn" onClick={()=>show('voice')}><UserRound/><span>{r.elevenName||r.eleven|| (r.id==='handler'?'Lauren · 待绑定':'选择音色')}</span><ChevronDown/></button></label>:local?<Select label="系统音色" icon={<UserRound/>} options={status.localVoices.length?localList:{'1':'未找到 Windows 语音'}} value={r.local} on={v=>update({local:v})}/>:<Select label="角色音色" icon={<UserRound/>} value={r.voice} options={Object.fromEntries(voices.map(x=>[x,x[0].toUpperCase()+x.slice(1)]))} on={v=>update({voice:v})}/>}
 <hr/>
 <Select label="表演情绪" disabled={local} value={r.mood} options={Object.fromEntries(Object.keys(moods).map(k=>[k,k]))} on={v=>update({mood:v})} icon={<Speech/>}/>
 <label className="field">表演指导 <small>可选</small>
 <textarea aria-label="表演指导" disabled={local} rows={3} maxLength={400} value={r.direction} placeholder={web||eleven?'如 quietly, with dry confidence':'描述语速、语气和停顿…'} onChange={e=>update({direction:e.target.value})}/></label>
 <hr/>
 <Select label="后期效果" icon={<Radio/>} value={r.effect} options={effects} on={effect=>update({effect})}/>
 {web?<div className="gen rapid">
  <Duo key={r.id} role={r} pref={pref} link={link} disabled={!canGen||!!busy}
   before={()=>{document.querySelector('audio')?.pause();void flush();setErr('')}}
   finish={group=>{setTakes(list=>[...group,...list]);setActive(a=>({...a,[r.id]:group[0].id}));setNotice('已归档 '+group.length+' 个录次并导出 WAV')}}/>
  <div className="row rapid-options">
   <button onClick={()=>change({tagged:!pref.tagged})} aria-pressed={pref.tagged} title="按角色记忆，点击切换纯台词或含表演提示"><TextQuote/>{pref.tagged?'含表演提示':'纯台词'}</button>
   <button onClick={()=>change({tail:pref.tail===2.5?4:pref.tail===4?0:2.5})} title="点击切换静音 2.5 秒、4 秒或手动停止"><Timer/>{pref.tail?'静音 '+pref.tail+' 秒收尾':'手动收尾'}</button>
  </div>
  <button className="primary" aria-keyshortcuts="Control+Enter" disabled={!canGen||!!busy} onClick={()=>quick('capture')} title="先打开 ElevenLabs，选好音色。首次选择该标签页并勾选共享音频，之后可复用。"><span className="q-dot"/>{link.connected?'复制并录下一条':'复制并内录'}<kbd>Ctrl ↵</kbd></button>
  <div className="row rapid-tools">
   <button aria-label="网页配音" title="手动网页配音、文件导入和系统音频内录" disabled={!canGen||!!busy} onClick={run}>手动配音</button>
   <button aria-keyshortcuts="Control+Shift+Enter" title="Ctrl + Shift + Enter · 复制台词、打开网页并接收一个新下载" disabled={!canGen||!!busy} onClick={()=>quick('download')}><Download/>快捷下载</button>
   <button disabled={!canGen||!!busy} onClick={()=>show('local')}>本机试读</button>
  </div>
 </div>:<div className="gen">
 {local?<p>本机试读仅用于核对台词和节奏。</p>:<button className="hint" onClick={()=>show(noKey?'keys':emptyVoice?'voice':'keys')}><b className={noKey||emptyVoice?'pending':''}/>{noKey?cloudName+' 密钥未配置':emptyVoice?'需绑定 Voice ID':source+' · 已配置'}<ChevronRight/></button>}
 <button className="primary" disabled={!canGen||!!busy} onClick={run}><Mic/>{local?'生成试读':'生成配音'}</button>
 {!local&&<button className="trial" disabled={!canGen||!!busy} onClick={()=>show('local')}><MonitorSpeaker/>本机试读</button>}</div>}
 </aside></>}
 </div>
 <input ref={fileInput} hidden type="file" accept=".wav" onChange={e=>{const f=e.target.files?.[0];if(f){setFile(f);show('import')}e.target.value=''}}/>
 {!online&&!dlg&&<div className="toast bad">请启动 Start.cmd，重新连接后刷新页面。</div>}
 {(notice||err)&&online&&!dlg&&<button role="status" className={'toast '+(err?'bad':'')} onClick={()=>{setErr('');setNotice('')}}>{err||notice}<X/></button>}
 {dlg==='web'&&<WebSession ref={webSession} role={draft} close={()=>show('')} finish={finish} link={link} pref={pref} change={change}/>}
 {dlg&&dlg!=='web'&&<Modal busy={!!busy} close={()=>show('')} title={({astra:'确认生成三版方案',pass:'送往配音工作台',keys:'API 设置',edit:'编辑角色',new:'添加角色',voice:'绑定 ElevenLabs 音色',confirm:'确认生成配音',local:'本机试读',import:'导入 WAV',restore:'载入录音台词',help:'使用指南',archive:'归档角色',recover:'已归档的角色'})[dlg]}>
 {dlg==='astra'&&<>
 <p><Sparkles/>GPT-6.3 Astra · {modes[desk.brief.mode]} · {r.name} · {desk.brief.line}</p>
 <blockquote>{[desk.brief.scene,desk.brief.mode==='scene'?'':desk.brief.source,desk.brief.notes].filter(Boolean).join('\n\n')}</blockquote>
 <p>将上面的内容、该角色的名称、简介、档案和当前情绪发送至 OpenAI。此次请求使用 API 额度，不发送录音，不会触发配音。生成结果保存在本机。</p>
 {bar('确认生成三版',direct)}
 </>}
 {dlg==='pass'&&choice&&<>
 <p>{r.name} · {choice.line} · {choice.v.title} · {choice.v.mood}</p>
 <blockquote>{choice.v.lines.map(l=>l.en).join('\n')}</blockquote>
 <p>替换当前台词草稿、编号、情绪和逐句英文提示。音色、引擎和后期保持不变，已有录音全部保留。切换后可以撤回本次替换。</p>
 {bar('确认送往工作台',sendVersion)}
 </>}
 {dlg==='keys'&&<>
 <p><ShieldCheck/>手动输入的密钥保留在本机服务内存中。留空保留现有配置。关闭网页不会清除密钥，双击 Stop.cmd 可停止服务。</p>
 <p>Astra 编剧和 GPT-Realtime-2.1 共用 OpenAI 密钥。ElevenLabs 网页配音无需密钥。</p>
 {(['OpenAI','ElevenLabs'] as const).filter(k=>k==='OpenAI'||eleven||status.ElevenLabs).map(k=><label key={k} className="field">{k} API Key <small>{status[k]?'已配置，未验证':'未配置'}</small>
 <input type="password" autoComplete="off" aria-label={k+' API Key'} value={keys[k]||''} onChange={e=>setKeys({...keys,[k]:e.target.value.trim()})} placeholder={'输入 '+k+' API Key'}/>
 {status[k]&&<button className="clearKey" onClick={e=>{e.preventDefault();task('清除中',async()=>{setStatus(await req('keys',{[k]:''}));setKeys({...keys,[k]:''})})}}>清除此密钥</button>}</label>)}
 <p>仅在确认创作、确认云端配音或查询 API 音色时发起对应请求。登岛剧本示例、网页配音和本机试读无需 OpenAI 密钥。</p>
 {bar('保存设置',()=>task('保存中',async()=>{setStatus(await req('keys',Object.fromEntries(Object.entries(keys).filter(([,v])=>v))));show('');setNotice('已更新本次会话的密钥')}))}
 </>}
 {(dlg==='edit'||dlg==='new')&&<>
 <div className="row icons">{[0,1,2,3].map(i=><button key={i} title={'头像 '+(i+1)} className={draft.icon===i?'pick':''} onClick={()=>setDraft({...draft,icon:i})}><Portrait icon={i}/></button>)}</div>
 <label className="field">角色名称<input value={draft.name} maxLength={32} placeholder="如 码头守卫" onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
 <label className="field">角色代号<input value={draft.code} maxLength={30} onChange={e=>setDraft({...draft,code:e.target.value.replace(/[^\w-]/g,'').toUpperCase()})}/></label>
 <label className="field">身份与性格<textarea rows={3} maxLength={400} value={draft.bio} onChange={e=>setDraft({...draft,bio:e.target.value})}/></label>
 <Select label="配音引擎" value={draft.engine} options={engines} on={engine=>setDraft({...draft,engine})}/>
 {dlg==='edit'&&live.length>1&&<button className="archive" onClick={()=>show('archive')}><Archive/>归档此角色</button>}
 {bar('保存角色',saveProfile,!draft.name.trim()||!draft.code)}
 </>}
 {dlg==='archive'&&<>
 <p>归档后，「{r.name}」会从角色列表中隐藏。录音和设置将保留，可随时恢复。</p>
 {bar('归档角色',()=>archive(r,true))}
 </>}
 {dlg==='recover'&&<>
 <p>恢复后可在工作台继续编辑和试听该角色的录音。</p>
 {roles.filter(x=>x.archived).map(x=><div key={x.id} className="row spread"><span>{x.name}</span><button className="secondary" disabled={!!busy} onClick={()=>archive(x,false)}><ArchiveRestore/>恢复角色</button></div>)}
 </>}
 {dlg==='voice'&&<>
 <p>用 Voice ID 固定该角色的声音。参考录音使用 Lauren · Immersive, Gripping Narrator，请核实账号中的实际音色。</p>
 <div className="row"><input type="search" aria-label="搜索音色" placeholder="按名称搜索我的音色" value={lookup} onChange={e=>setLookup(e.target.value)}/><button className="secondary" disabled={!!busy} onClick={()=>status.ElevenLabs?task('查询中',async()=>{const found=await req('voices',{search:lookup});setOptions(found);if(!found.length)setErr('未找到音色，请在平台添加到我的音色，或输入 Voice ID。')}):show('keys')}>{status.ElevenLabs?'查询':'设置密钥'}</button></div>
 <div className="results">{options.map(obj=><button key={obj.id} className={draft.eleven===obj.id?'pick':''} onClick={()=>setDraft({...draft,eleven:obj.id,elevenName:obj.name})}>{obj.name} · {obj.id}</button>)}</div>
 <label className="field">Voice ID（请勿填入 API 密钥）<input value={draft.eleven} maxLength={100} onChange={e=>setDraft({...draft,eleven:e.target.value.trim(),elevenName:''})}/></label>
 {bar('保存音色',()=>{if(draft.eleven&&(!/^[\w-]{8,100}$/.test(draft.eleven)||/^sk[_-]/i.test(draft.eleven)))return setErr('请输入有效的音色 ID');update({eleven:draft.eleven,elevenName:draft.elevenName});show('')})}
 </>}
 {dlg==='local'&&<>
 <p>使用 Windows 自带语音核对节奏，保留所选后期效果，不消耗云端额度。音色与表演不代表云端成品。</p>
 <Select label="系统音色" value={draft.local} options={localList} on={local=>setDraft({...draft,local})}/>
 {!status.localVoices.length&&<p>未检测到语音包，可先导入 WAV。</p>}
 <blockquote>{r.text}</blockquote>
 {bar('生成试读',()=>{update({local:draft.local});generate({...draft,engine:'Local'})},!localList[draft.local])}
 </>}
 {dlg==='import'&&<>
 <p>{file?.name} · 支持单声道或立体声、16 位 PCM，最长 4 分钟，最大 32 MB。保存为 24 kHz 单声道。</p>
 <label className="field">台词编号{editLine(draft,line=>setDraft({...draft,line}))}</label>
 <label className="field">关联台词<textarea rows={4} maxLength={1500} value={draft.text} onChange={e=>setDraft({...draft,text:e.target.value})}/></label>
 {bar('导入录音',importWave,!draft.line)}
 </>}
 {dlg==='restore'&&t&&<><p>替换当前草稿的编号、台词、表演指导和情绪。角色音色与引擎保持不变。</p><blockquote>{t.role.text}</blockquote>{bar('载入台词',()=>{const {text,direction,line,mood}=t.role;update({text,direction,line,mood});show('')})}</>}
 {dlg==='confirm'&&<>
 <p>{r.name} · {source} · {eleven?r.elevenName||r.eleven:r.voice}<br/>{r.text.length} 字符 · {r.mood} {r.direction&&' · '+r.direction}</p>
 <blockquote>{r.text}</blockquote>
 <p><TriangleAlert/>将台词和表演信息{!eleven?'（含角色描述）':''}发送至 {cloudName}，使用你的 API 额度。请核对台词与授权，生成后记得试听。</p>
 {bar('确认生成',()=>generate(r))}
 </>}
 {dlg==='help'&&<>
 <h3>角色与剧本</h3><p>在「角色档案」里填写身份、语言和表演设定，到「剧本创作」切换三种模式。表演指导保留英文原句。联络员自带三版登岛示例，选择一版送往配音工作台即可试用。只有确认调用 Astra 才会提交创作请求。</p>
 <h3>01　先试听一段</h3><p>选女性联络员，点击播放。点击波形定位，空格暂停。切换原声和效果，再导出当前试听版本。</p>
 <h3>02　录制新台词</h3><p>每个角色有独立的台词草稿。添加角色后，可设置引擎、音色、情绪和设备。使用本机试读检查长度，或导入已有 16 位 PCM WAV。</p>
 <h3>03　ElevenLabs 网页配音</h3><p>要直接生成两版，点「连接双版生成」，在浏览器授权 ElevenLabs 后为角色绑定音色。点「生成 A / B」将发送本句台词及所选提示并使用账号额度。可分别试听、选版、保存两版 WAV。也可以点「网页双录」手动播放两版，留足收尾静音。单条内录请点「打开 ElevenLabs」选音色，回到工作台按 Ctrl + Enter 复制并内录。首次选用带音频的浏览器标签页，播放结束后静音自动收尾。再次按 Ctrl + Enter 可手动收尾。空闲 5 分钟自动断开，可随时按右上「断开共享」。Ctrl + Shift + Enter 可复制并接收下载。要导入文件或共享系统声音，点「手动配音」。完成后自动保存原声，并把所选效果的 WAV 写到 data/exports。网页音色名称只用于备忘。</p>
 <h3>04　可选 API</h3><p>GPT-Realtime-2.1 需要 OpenAI 密钥。选用 ElevenLabs · API 才需要对应密钥和 Voice ID。确认后才会发送生成请求。</p>
 <h3>05　档案管理</h3><p>点击角色名称旁的编辑按钮可归档角色。如需恢复，在角色列表中打开已归档。</p><h3>06　使用范围</h3><p>示例来自 elevenlabs.io 免登录试玩，仅供非商业试配。公开分享时请按平台要求在标题注明来源。对外发布需按使用平台要求说明 AI 生成语音。</p>
 </>}
 {err&&<p role="alert" className="error">{err}</p>}
 </Modal>}
 </>
}
const root=createRoot(document.getElementById('root')!)
req('state').then(data=>root.render(<App initial={data}/>)).catch(e=>root.render(<div className="empty">{e.message}<button className="secondary" onClick={()=>location.reload()}><RefreshCw/>重试</button></div>))

