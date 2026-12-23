import {useRef,useState,useEffect} from 'react'
import {connectTab,type TabLink} from './capture.ts'

export type QuickAction='capture'|'download'
export type WebPreference={tagged:boolean,tail:number}
export function readPreference(id:string):WebPreference {
 let data
 try{data=JSON.parse(localStorage.getItem('gvs.web.'+id)||'{}')}catch{}
 return {tagged:data?.tagged!==false,tail:[0,2.5,4].includes(data?.tail)?data.tail:2.5}
}
export function useWebPreferences(id:string){
 const [saved,setSaved]=useState<Record<string,WebPreference>>({})
 const pref=Object.hasOwn(saved,id)?saved[id]:readPreference(id)
 function change(patch:Partial<WebPreference>){
  const next={...pref,...patch}
  setSaved(all=>({...all,[id]:next}))
  try{localStorage.setItem('gvs.web.'+id,JSON.stringify(next))}catch{}
 }
 return {pref,change}
}

// A link is an explicitly shared browser tab. No audio is read between takes.
// Stop sharing on page exit, on demand, or after five minutes of inactivity.
export function useWebLink(){
 const link=useRef<TabLink|null>(null),lease=useRef(0),idleTimer=useRef(0)
 const idleDeadline=useRef(0)
 const [connected,setConnected]=useState(false)
 function disconnect(){
  ++lease.current
  window.clearTimeout(idleTimer.current);idleDeadline.current=0
  const old=link.current
  link.current=null;setConnected(false)
  old?.close()
 }
 function expire(){
  if(idleDeadline.current&&Date.now()>=idleDeadline.current)disconnect()
 }
 function idle(){
  window.clearTimeout(idleTimer.current)
  if(!link.current)return
  idleDeadline.current=Date.now()+300000
  idleTimer.current=window.setTimeout(disconnect,300000)
 }
 async function acquire(){
  expire()
  window.clearTimeout(idleTimer.current);idleDeadline.current=0
  if(link.current)return link.current
  const epoch=++lease.current
  const granted=await connectTab(()=>{
   if(epoch!==lease.current)return
   ++lease.current
   link.current=null;setConnected(false)
   window.clearTimeout(idleTimer.current);idleDeadline.current=0
  })
  if(lease.current!==epoch){granted.close();throw Error('共享已结束，请重新选择标签页。')}
  link.current=granted;setConnected(true)
  return granted
 }
 useEffect(()=>{
  window.addEventListener('pagehide',disconnect)
  window.addEventListener('focus',expire)
  return()=>{window.removeEventListener('pagehide',disconnect);window.removeEventListener('focus',expire);disconnect()}
 },[])
 return {connected,acquire,disconnect,idle}
}
export type WebLink=ReturnType<typeof useWebLink>
