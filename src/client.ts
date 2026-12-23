export async function request(path:string,data?:unknown,extra:Record<string,string>={},keepalive=false){
 let res:Response
 try{
  res=await fetch('/api/'+path,data===undefined?{}:{
   method:'POST',headers:{'x-gvs':'1','Content-Type':data instanceof Blob?'application/octet-stream':'application/json',...extra},
   body:data instanceof Blob?data:JSON.stringify(data),keepalive
  })
 }catch{throw Error('无法连接工作台，请确认本地服务已启动')}
 if(!res.ok){
  const info=await res.json().catch(()=>null)
  throw Error(info?.error||'操作失败，请检查输入或重启工作台')
 }
 return res
}
export async function req(...args:Parameters<typeof request>){
 const res=await request(...args)
 return res.json()
}
