import React,{useEffect,useState,useRef} from 'react'
import {ArrowRight,AudioLines,BookUser,Check,ChevronDown,Clapperboard,Clock3,Download,Drama,FileText,History,MessageSquareText,Mic2,NotebookPen,Radio,RefreshCw,Sparkles,SquarePen,Users} from 'lucide-react'
import {type Role,engines,webVoice,effects} from './shared.ts'
import {cardFields,modes,validateBrief,type Brief,type Version,type ScriptRun,type CharacterCard} from './director.ts'
import {exampleBrief,exampleVersions} from './example.ts'
import {Portrait} from './Artwork.tsx'
import type {Desk} from './useWriting.ts'

const fields={
 background:[BookUser,'身份、职业、过往经历，以及他知道的事'],
 personality:[Drama,'最在意什么？遇到压力会有什么反应？'],
 speech:[MessageSquareText,'口头禅、常用称呼、句式、口音与禁用词'],
 relationships:[Users,'面对不同对象的亲疏、信任与冲突'],
 performance:[Mic2,'音色、气息、节奏、重音、情感边界。用具体的声音特征描述。']
} as const
function Sync({desk}:{desk:Desk}){
 return desk.issue?<button className="d-error" title={desk.issue} onClick={desk.flush}><RefreshCw/>保存失败 · 重试</button>:<span className="d-sync row">{desk.saving?<><Clock3/>正在保存</>:<><Check/>已保存到本地</>}</span>
}
type Base={role:Role,desk:Desk}
export function Cast({role:r,desk,edit,write}:Base&{edit:()=>void,write:()=>void}){
 const card=desk.card
 const voice=r.engine==='ElevenWeb'?webVoice(r):r.engine==='OpenAI'?r.voice:r.engine==='Local'?'':r.elevenName
 return <main className="cast-page">
  <section className="cast-banner">
   <div className="row cast-person"><Portrait icon={r.icon}/><div>
    <div className="tag"><Radio/>{r.code}</div>
    <div className="row"><h1>{r.name}</h1><button title="编辑角色" onClick={edit}><SquarePen/></button></div>
   </div></div>
   <p>{r.bio||'点名称旁的编辑按钮，补充角色简介。'}</p>
   <div className="row cast-credit"><span><AudioLines/>{engines[r.engine]}</span>{voice&&<span>{voice}</span>}<span>{effects[r.effect]}</span></div>
  </section>
  <div className="row spread cast-title"><h2><NotebookPen/>角色设定</h2><Sync desk={desk}/></div>
  <div className="cast-grid">
   {(Object.keys(cardFields) as (keyof CharacterCard)[]).map(k=>{
    const [Icon,hint]=fields[k]
    return <label className="cast-field" key={k}>
     <span className="row"><Icon/>{cardFields[k]}<small className="mono">{card[k].length} / 600</small></span>
     <textarea aria-label={cardFields[k]} placeholder={hint} maxLength={600} rows={3} value={card[k]} onChange={e=>desk.setCard({...card,[k]:e.target.value})}/>
    </label>
   })}
  </div>
  <div className="row spread cast-next"><p>确认生成时，Astra 会参考这个角色的简介、设定和当前情绪。</p><button className="primary" onClick={write}>为此角色写剧本<ArrowRight/></button></div>
 </main>
}
const modeHelp={
 scene:'描述发生了什么、对谁说、想让对方怎么做。',
 polish:'将中英文原稿润色为自然的美式对白，保留任务信息。',
 direct:'保留每行英文原文，只设计三种演法。每次最多 8 行。'
}
const formatTime=(at:number)=>new Date(at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
type WriterProps=Base&{hasKey:boolean,keys:()=>void,cast:()=>void,confirm:()=>void,apply:(v:Version,line:string)=>void}
function exportText(role:Role,brief:Brief,versions:Version[],run?:ScriptRun){
 const parts=[(run?.name||role.name)+' · '+brief.line,run?'GPT-6.3 Astra · '+new Date(run.at).toLocaleString('zh-CN'):'本地示例',modes[brief.mode],brief.scene,brief.source,brief.notes]
 versions.forEach((v,i)=>{
  parts.push('','ABC'[i]+'　'+v.title+' · '+v.mood,v.summary)
  for(const l of v.lines)parts.push('',l.en,l.zh,'['+l.cue+'] '+l.note)
 })
 const url=URL.createObjectURL(new Blob(['\ufeff',parts.join('\r\n')],{type:'text/plain;charset=utf-8'}))
 const a=document.createElement('a')
 a.download=role.code+'_'+brief.line+'_'+(run?.id.slice(0,8)||'sample')+'.txt'
 a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function Writer({role,desk,hasKey,keys,cast,confirm,apply}:WriterProps){
 const {brief:b,setBrief,runs}=desk
 const remembered=desk.selections.get(role.id)
 const [chosen,setChosen]=useState(remembered?.id||runs[0]?.id||'sample'),[idx,setIdx]=useState(remembered?.index||0)
 const [previous,setPrevious]=useState<Brief>(),[error,setError]=useState('')
 const [showNotes,setShowNotes]=useState(true)
 const latest=runs[0]?.id
 const [snapshot,setSnapshot]=useState(false)
 const choose=(id:string)=>{setChosen(id);setIdx(0);setSnapshot(false)}
 const lastRun=useRef(latest)
 useEffect(()=>{
  if(!latest||lastRun.current===latest)return
  lastRun.current=latest;choose(latest)
  if(window.matchMedia('(max-width:740px)').matches)document.querySelector('.director')?.scrollIntoView()
 },[latest])
 useEffect(()=>{desk.selections.set(role.id,{id:chosen,index:idx})},[chosen,idx,role.id])
 const run=runs.find(r=>r.id===chosen)
 const sample=!run&&role.id==='handler'
 const versions=run?.versions||(sample?exampleVersions:[])
 const version=versions[idx]
 const used=run?.brief||exampleBrief
 const patch=(props:Partial<Brief>)=>{setBrief({...b,...props});setError('')}
 const replace=(next:Brief)=>{setPrevious(b);patch(next)}
 const generate=()=>{
  try{validateBrief(b,true)}catch(e){setError((e as Error).message);return}
  setError('')
  if(hasKey)confirm()
  else keys()
 }
 const line=b.line||'未编号'
 return <main className="writer-page">
  <section className="writer-input">
   <div className="row spread"><h2><Clapperboard/>剧本创作</h2><Sync desk={desk}/></div>
   <button className="writer-role" onClick={cast} title="查看角色档案">
    <Portrait icon={role.icon}/><span><strong>{role.name}</strong><small>{role.mood} · {role.code}</small></span><span className="cast-link">角色档案<ArrowRight/></span>
   </button>
   <div>
    <div className="d-modes">{(Object.keys(modes) as Brief['mode'][]).map(m=><button key={m} aria-pressed={b.mode===m} onClick={()=>patch({mode:m})}>{modes[m]}</button>)}</div>
    <p className="d-hint">{modeHelp[b.mode]}</p>
   </div>
   <label className="writer-line row">台词编号<input className="mono" aria-label="剧本编号" maxLength={60} placeholder="LINE_001" value={b.line} onChange={e=>patch({line:e.target.value.replace(/[^\w-]/g,'').toUpperCase()})}/></label>
   {b.mode!=='scene'&&<div className="writer-text">
    <div className="row spread"><label htmlFor="draft-src">{b.mode==='direct'?'英文原文':'原始对白'}</label>
     <button disabled={!role.text.trim()} onClick={()=>replace({...b,line:role.line,source:role.text})}><FileText/>取用工作台台词</button></div>
    <textarea id="draft-src" aria-label="原始对白" maxLength={1500} rows={4} spellCheck={false} placeholder={b.mode==='direct'?'输入英文原句，每句一行':'输入中文或英文原稿'} value={b.source} onChange={e=>patch({source:e.target.value})}/>
   </div>}
   <label className="writer-text"><span className="row spread">场景描述<small>{b.mode==='scene'?b.scene.length+' / 2000':'可选'}</small></span>
    <textarea aria-label="场景描述" rows={b.mode==='scene'?6:2} value={b.scene} maxLength={2000} placeholder="例：Thomas 冒雨登岛，联络员故作轻松地询问他的情况。" onChange={e=>patch({scene:e.target.value})}/>
   </label>
   <label className="writer-text"><span className="row spread">导演要求<small>可选</small></span>
    <textarea aria-label="导演要求" rows={3} maxLength={600} value={b.notes} placeholder="例：用冷幽默掩饰担心，三句以内。保留人名和任务代号。" onChange={e=>patch({notes:e.target.value})}/>
   </label>
   {previous&&<button className="d-undo" onClick={()=>{patch(previous);setPrevious(undefined)}}><History/>撤回载入</button>}
   {error&&<p className="d-error" role="alert">{error}</p>}
   <div className="d-action">
    <button className="row" onClick={keys}><b className={hasKey?'':'pending'}/> GPT-6.3 Astra · {hasKey?'密钥已配置':'配置 OpenAI 密钥'}</button>
    <button className="primary" onClick={generate}><Sparkles/>生成三版{b.mode==='direct'?'表演方案':'对白'}</button>
   </div>
  </section>
  <section className="director">
   <div className="row spread d-top"><h2><Mic2/>配音导演</h2>
    {version&&<button className="upload" onClick={()=>exportText(role,used,versions,run)}><Download/>导出剧本</button>}
   </div>
   {version?<>
    <div className="row d-history">
     <History/>
     <select aria-label="剧本历史" value={chosen} onChange={e=>choose(e.target.value)}>
      {runs.map(r=><option key={r.id} value={r.id}>{r.brief.line} · {modes[r.brief.mode]} · {formatTime(r.at)}</option>)}
      {role.id==='handler'&&<option value="sample">本地示例 · 雨中登岛 · ISLAND_010</option>}
     </select><ChevronDown/>
     <button onClick={()=>setSnapshot(!snapshot)} aria-expanded={snapshot}>创作依据</button>
    </div>
    {snapshot&&<div className="d-context">
     <strong>{sample?'本地示例，未调用云端':run?.name+' · '+run?.mood+' · GPT-6.3 Astra'}</strong>
     {[used.scene,used.source,used.notes].filter(Boolean).map((text,i)=><p key={i}>{text}</p>)}
     {run&&<details><summary>当时的角色档案</summary><p>{run.bio}</p>{(Object.keys(cardFields) as (keyof CharacterCard)[]).map(k=>run.card[k]&&<p key={k}>{cardFields[k]}　{run.card[k]}</p>)}</details>}
     <button onClick={()=>{replace(used);setSnapshot(false)}}><RefreshCw/>载入创作输入</button>
    </div>}
    <div className="version-tabs">{versions.map((v,i)=><button key={i} title={v.title} aria-pressed={idx===i} onClick={()=>setIdx(i)}><span className="mono">{'ABC'[i]}</span><strong>{v.title}</strong></button>)}</div>
    <div className="d-intent"><span>{version.mood}</span>{version.summary}</div>
    <div className="row spread d-toggle"><span className="mono">{used.line} · {version.lines.length} 句</span><button aria-pressed={showNotes} onClick={()=>setShowNotes(!showNotes)}><MessageSquareText/>{showNotes?'隐藏':'显示'}导演提示</button></div>
    <div className="d-lines" key={chosen+idx}>
     {version.lines.map((l,i)=><div key={i} className="d-line">
      <span className="mono">{String(i+1).padStart(2,'0')}</span><div><p lang="en">{l.en}</p><p>{l.zh}</p>
      {showNotes&&<div className="d-cue"><span>[{l.cue}]</span> {l.note}</div>}</div>
     </div>)}
    </div>
    <div className="row spread d-send">
     <span>{sample?'本地示例':'已保存结果'} · {'ABC'[idx]} 版{line!==used.line?' · '+used.line:''}</span>
     <button className="primary" onClick={()=>apply(version,used.line)}>送往配音工作台<ArrowRight/></button>
    </div>
   </>:<div className="d-blank">
    <div className="d-coast"><Radio/></div>
    <h3>为{role.name}准备三种演法</h3>
    <p>填写创作输入，确认后生成三版英文对白、中文译文和逐句表演指导。选中一版即可送往配音工作台。</p>
   </div>}
  </section>
 </main>
}
