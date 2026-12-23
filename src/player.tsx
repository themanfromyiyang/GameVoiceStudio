import React,{useEffect,useRef,useState} from 'react'
import {Headphones,Play,Pause,SkipBack,Volume2,VolumeX,Download,AudioLines,FileAudio,AlertCircle,RotateCcw} from 'lucide-react'
import {effects,wavName,type Take,type Role} from './shared.ts'
const clock=(s:number)=>{const ms=Math.round(s*100);return String(Math.floor(ms/6000)).padStart(2,'0')+':'+String(Math.floor(ms/100)%60).padStart(2,'0')+'.'+String(ms%100).padStart(2,'0')}
type Track={id:string,fx:Role['effect'],url:string,len:number,bars:number[]}
export function Player({r,t,upload,restore}:{r:Role,t?:Take,upload:()=>void,restore:()=>void}){
 const [clean,setClean]=useState(false),fx=clean?'Clean':r.effect
 const [track,setTrack]=useState<Track>(),[playing,setPlaying]=useState(false),[pos,setPos]=useState(0),[volume,setVolume]=useState(.78),[error,setError]=useState('')
 const audio=useRef<HTMLAudioElement>(null),current=useRef<Track|undefined>(undefined)
 const ready=track&&t&&track.id===t.id&&track.fx===fx
 useEffect(()=>{const el=audio.current;return()=>{el?.pause()}},[!!t])
 useEffect(()=>{setClean(false)},[r.effect,t?.id])
 useEffect(()=>{
  const el=audio.current
  if(!el||!t)return
  const controller=new AbortController()
  let url=''
  setError('')
  const prior=current.current, same=prior?.id===t.id
  const offset=(e?:string)=>(e==='RadioB'||e==='RadioC') ? .118 : 0
  const priorTime=el.currentTime
  const time=same&&priorTime>0&&!el.ended?Math.max(0,priorTime-offset(prior?.fx)+offset(fx)):0
  const resume=same&&!el.paused
  el.pause()
  setPos(time)
  ;(async()=>{
    try{
      const resp=await fetch('/api/audio?id='+t.id+'&fx='+fx,{signal:controller.signal})
      if(!resp.ok)throw Error()
      const bytes=await resp.arrayBuffer()
      if(controller.signal.aborted)return
      const pcm=new Int16Array(bytes,44)
      const bars=Array.from({length:208},(_,i)=>{
        let v=0
        for(let j=Math.floor(i*pcm.length/208);j<(i+1)*pcm.length/208;j++)v=Math.max(v,Math.abs(pcm[j]))
        return Math.max(3,Math.min(100,112*(v/32768)**.68))
      })
      url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
      const item={id:t.id,fx,url,bars,len:pcm.length/24000}
      current.current=item;setTrack(item);el.src=url;el.currentTime=Math.min(time,item.len)
      if(resume)void el.play().catch(()=>{})
    }catch{if(!controller.signal.aborted)setError('读取失败，请刷新并确认本地服务正在运行')}
  })()
  return ()=>{controller.abort();if(url)URL.revokeObjectURL(url)}
 },[t?.id,fx])
 useEffect(()=>{if(audio.current)audio.current.volume=volume},[volume,t?.id])
 const play=()=>{const el=audio.current;if(!el||!ready)return;if(!el.paused)el.pause();else void el.play().catch(()=>setError('无法播放，请检查音频设备'))}
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{if(e.code==='Space'&&e.target===document.body&&!document.querySelector('dialog[open]')){e.preventDefault();if(!e.repeat)play()}}
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
 })
 const seek=(time:number)=>{if(audio.current){audio.current.currentTime=time;setPos(time)}}
 const changed=t&&(t.role.text!==r.text||t.role.line!==r.line)
 return <section className="card player">
   <div className="row spread"><h2><Headphones/>声音试听</h2>
    <div className="switch"><button className={fx==='Clean'?'on':''} onClick={()=>setClean(true)}>原声</button><button disabled={r.effect==='Clean'} className={fx!=='Clean'?'on':''} onClick={()=>setClean(false)}>效果</button></div>
   </div>
   {!t?<div className="empty"><AudioLines size={36}/><p>生成配音或导入 WAV 后即可试听</p><button className="secondary" onClick={upload}><FileAudio/>导入 WAV</button></div>:<>
    <div className="meta row" title={t.role.text}><span className="mono">{t.role.line}</span><i/> {t.source} {changed&&<button onClick={restore}><RotateCcw/>试听的是旧稿 · 载入台词</button>}</div>
    <audio ref={audio} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onTimeUpdate={e=>setPos(e.currentTarget.currentTime)} onSeeking={e=>setPos(e.currentTarget.currentTime)} onEnded={()=>setPlaying(false)}/>
    {error?<p className="error">{error}</p>:!ready?<div className="empty">正在载入波形…</div>:<>
     <div className="track">
      <div className="peaks">{track.bars.map((h,i)=><span key={i} style={{height:h+'%',backgroundColor:i/track.bars.length<pos/track.len?'#ffdfbb':undefined}}/>)}</div>
      <div className="playhead" style={{left:(pos/track.len*100)+'%'}}/>
      <input type="range" className="seek" aria-label="播放位置" min={0} max={track.len} step=".01" value={pos} onChange={e=>seek(Number(e.target.value))}/>
     </div>
     <div className="controls row">
      <button className="circle" title={playing?'暂停':'播放'} onClick={play}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button>
      <button title="回到开头" onClick={()=>seek(0)}><SkipBack fill="currentColor"/></button>
      <span className="mono time">{clock(pos)} <em>/ {clock(track.len)}</em></span>
      <div className="volume row"><button title={volume?'静音':'恢复音量'} onClick={()=>setVolume(volume?0:.78)}>{volume?<Volume2/>:<VolumeX/>}</button>
      <input aria-label="音量" type="range" min={0} max={1} step=".01" value={volume} onChange={e=>setVolume(Number(e.target.value))}/></div>
      <a className="secondary export" title={'导出当前试听 · '+effects[fx]+' · '+track.len.toFixed(2)+' 秒'} href={track.url} download={wavName(t,fx)}><Download/>导出 WAV</a>
     </div></>}
     {t.transcript&&<details><summary><AlertCircle size={14}/>核对模型转写</summary>{t.transcript}</details>}
    </>}
 </section>
}
