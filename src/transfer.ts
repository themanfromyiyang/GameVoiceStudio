const destination='https://elevenlabs.io/text-to-speech'
let tab:Window|null=null
let copyId=0

function fallback(text:string):boolean{
 const active=document.activeElement
 const field=active instanceof HTMLTextAreaElement||active instanceof HTMLInputElement?active:null
 const start=field?.selectionStart,end=field?.selectionEnd,direction=field?.selectionDirection
 const selection=window.getSelection()
 const ranges=selection?Array.from({length:selection.rangeCount},(_,i)=>selection.getRangeAt(i).cloneRange()):[]
 const area=document.createElement('textarea')
 area.readOnly=true
 area.value=text
 area.style.cssText='position:fixed;top:0;left:0;opacity:0;width:1px;height:1px;pointer-events:none'
 // A modal makes the rest of the document inert. Copy from within the modal.
 const parent=active?.closest('dialog[open]')||document.querySelector('dialog[open]')||document.body
 try{
  parent.append(area)
  area.focus({preventScroll:true})
  area.select()
  if(document.activeElement!==area||area.selectionStart!==0||area.selectionEnd!==area.value.length)return false
  return document.execCommand('copy')
 }finally{
  area.remove()
  if(active instanceof HTMLElement&&active.isConnected)active.focus({preventScroll:true})
  if(field&&start!=null&&end!=null){
   field.setSelectionRange(start,end,direction??'none')
  }else if(selection&&ranges.length){
   selection.removeAllRanges()
   for(const range of ranges)selection.addRange(range)
  }
 }
}

export async function copyLine(text:string):Promise<boolean>{
 const id=++copyId
 if(!text.trim())return false
 try{
  await navigator.clipboard.writeText(text)
  return id===copyId
 }catch{
  // A late permission rejection must not copy an older draft over a new one.
  if(id!==copyId)return false
  try{return fallback(text)}catch{return false}
 }
}

// Call in a user gesture. No script, voice or credentials are appended to the URL.
export function focusStudioPage():boolean{
 try{
  if(!tab||tab.closed)return false
  tab.focus()
  return true
 }catch{return false}
}
export function openStudioPage():boolean{
 if(focusStudioPage())return true
 let blank:Window|null=null
 try{
  blank=window.open('about:blank','_blank')
  if(!blank)return false
  // Detach the opener before handing the blank page to another origin.
  blank.opener=null
  if(blank.opener!==null){blank.close();return false}
  blank.location.replace(destination)
  tab=blank
  return true
 }catch{
  try{blank?.close()}catch{}
  return false
 }
}
