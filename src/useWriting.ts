import {useEffect,useRef,useState} from 'react'
import {defaultCard,newBrief,type CharacterCard,type Brief,type ScriptRun} from './director.ts'
import {exampleBrief} from './example.ts'
import {req} from './client.ts'
import type {Role} from './shared.ts'

export type WritingState={cards:Record<string,CharacterCard>,briefs:Record<string,Brief>,scripts:ScriptRun[]}
type Change={kind:'brief',value:Brief,roleId:string}|{kind:'card',value:CharacterCard,roleId:string}
export function useWriting(initial:WritingState,role:Role){
 const [cards,setCards]=useState(initial.cards),[briefs,setBriefs]=useState(initial.briefs)
 const [scripts,setScripts]=useState(initial.scripts)
 const selections=useRef(new Map<string,{id:string,index:number}>())
 const [saving,setSaving]=useState(false),[issue,setIssue]=useState('')
 const waiting=useRef(new Map<string,Change>()),timer=useRef(0)
 const queue=useRef(Promise.resolve(true))
 // Serialize writes from a role without losing changes while switching tabs.
 const flush=()=>{
  clearTimeout(timer.current)
  const job=queue.current.then(async()=>{
   for(const [id,item] of waiting.current){
    try{
     await req(item.kind,{roleId:item.roleId,[item.kind]:item.value},{},true)
     if(waiting.current.get(id)===item)waiting.current.delete(id)
    }catch(e){
     setIssue((e as Error).message);setSaving(false);return false
    }
   }
   setIssue('');setSaving(waiting.current.size>0)
   return true
  })
  queue.current=job
  return job
 }
 const schedule=(change:Change)=>{
  waiting.current.set(change.kind+':'+change.roleId,change)
  setSaving(true);setIssue('');clearTimeout(timer.current)
  timer.current=window.setTimeout(flush,420)
 }
 useEffect(()=>{
  const warn=(e:BeforeUnloadEvent)=>{if(waiting.current.size){e.preventDefault();e.returnValue=true}}
  window.addEventListener('beforeunload',warn)
  window.addEventListener('pagehide',flush)
  return()=>{window.removeEventListener('pagehide',flush);window.removeEventListener('beforeunload',warn)}
 },[])
 const roleId=role.id
 const card=Object.hasOwn(cards,roleId)?cards[roleId]:defaultCard(roleId)
 const brief=Object.hasOwn(briefs,roleId)?briefs[roleId]:(roleId==='handler'?exampleBrief:newBrief(role))
 function setCard(value:CharacterCard){
  setCards(prev=>({...prev,[roleId]:value}))
  schedule({roleId,kind:'card',value})
 }
 function setBrief(value:Brief){
  setBriefs(prev=>({...prev,[roleId]:value}))
  schedule({roleId,kind:'brief',value})
 }
 return {card,brief,setCard,setBrief,flush,saving,issue,selections:selections.current,runs:scripts.filter(s=>s.roleId===roleId),
  addRun:(run:ScriptRun)=>setScripts(prev=>[run,...prev])}
}
export type Desk=ReturnType<typeof useWriting>
