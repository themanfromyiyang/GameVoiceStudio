import React,{useEffect,useRef,useState} from 'react'
import {AudioLines,Check,LoaderCircle,Pause,Play} from 'lucide-react'
import './review.css'

type Side=0|1
type Props={
 clips:[Blob|null,Blob|null]
 active:Side|null
 selected:Side|null
 select:(index:Side)=>void
 busy:boolean
}

function waveform(bytes:ArrayBuffer){
 // Canonical studio audio: 44-byte WAV header, 24 kHz mono PCM16.
 const pcm=new Int16Array(bytes,44)
 return Array.from({length:68},(_,i)=>{
  let peak=0
  for(let j=Math.floor(pcm.length*i/68);j<Math.floor(pcm.length*(i+1)/68);j++)peak=Math.max(peak,Math.abs(pcm[j]))
  return Math.max(5,Math.min(100,125*(peak/32768)**.62))
 })
}

function TakeCard({clips,active,selected,select,busy,index,solo}:Props&{index:Side,solo:(el:HTMLAudioElement)=>void}){
 const clip=clips[index],label=index===0?'A':'B',chosen=selected===index,waiting=active===index
 const audio=useRef<HTMLAudioElement>(null)
 const [bars,setBars]=useState<number[]>([]),[playing,setPlaying]=useState(false)
 const [pos,setPos]=useState(0),[failed,setFailed]=useState(false)
 const duration=clip?(clip.size-44)/48000:0
 const comparing=!!clips[0]&&!!clips[1]
 useEffect(()=>{
  const el=audio.current
  setBars([]);setFailed(false);setPlaying(false);setPos(0)
  if(!clip||!el)return
  const url=URL.createObjectURL(clip)
  let live=true
  el.src=url
  void clip.arrayBuffer().then(bytes=>{if(live)setBars(waveform(bytes))}).catch(()=>{if(live)setFailed(true)})
  return()=>{live=false;el.pause();el.removeAttribute('src');el.load();URL.revokeObjectURL(url)}
 },[clip])
 useEffect(()=>{if(busy)audio.current?.pause()},[busy])
 function toggle(){
  const el=audio.current
  if(!el||!clip||busy)return
  if(!el.paused){el.pause();return}
  solo(el)
  if(el.ended)el.currentTime=0
  setFailed(false)
  const current=el.src
  void el.play().catch(e=>{if(e.name!=='AbortError'&&el.src===current)setFailed(true)})
 }
 return <div className={'review-take'+(chosen?' chosen':'')+(waiting&&!clip?' receiving':'')} role="group" aria-label={label+' 版'}>
  <audio ref={audio} preload="metadata" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
   onTimeUpdate={e=>setPos(e.currentTarget.currentTime)} onEnded={()=>{setPlaying(false);setPos(0)}}/>
  <div className="review-head"><strong className="mono">{label}</strong>
   {clip?<span className="mono">{duration.toFixed(2)} s</span>:<span>{waiting?'接收中':'等待音频'}</span>}
  </div>
  {clip?<>
   <button type="button" className="review-listen" disabled={busy} onClick={toggle} aria-label={(playing?'暂停 ':'试听 ')+label}>
    <span className="review-play">{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</span>
    <span className="review-bars" aria-hidden="true">{bars.map((height,i)=><i key={i} style={{height:height+'%'}} className={pos>duration*i/bars.length?'heard':''}/>)}</span>
   </button>
   {failed&&<span className="error" role="alert">试听失败，请重试</span>}
   <button type="button" className="review-select" aria-pressed={chosen} disabled={busy||!comparing} onClick={()=>select(index)}>
    {chosen?<><Check/>已选用</>:'选用 '+label}
   </button>
  </>:<div className="review-placeholder" aria-hidden="true">{waiting?<LoaderCircle className="spin"/>:<AudioLines/>}</div>}
 </div>
}

export function PairReview(props:Props){
 const current=useRef<HTMLAudioElement|null>(null)
 function solo(el:HTMLAudioElement){
  if(current.current&&current.current!==el){
   current.current.pause()
   if(current.current.hasAttribute('src'))current.current.currentTime=0
  }
  current.current=el
 }
 return <div className="pair-review">
  <TakeCard {...props} index={0} solo={solo}/>
  <TakeCard {...props} index={1} solo={solo}/>
 </div>
}
