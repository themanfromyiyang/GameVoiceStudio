import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {creative} from './creative.mts'
import {guidedScript,type Role} from './shared.ts'

const endpoint='https://api.elevenlabs.io/v1/mcp'
const profile='gamevoicestudio'
type Runner=(args:string[],body?:unknown,timeout?:number)=>Promise<any>
const allow=new Set(['creative_generate_speech','creative_get_flow_run_status','creative_list_voices','voices_list_mine'])
const validId=(id:unknown)=>typeof id==='string'&&/^[a-zA-Z0-9_-]{6,100}$/.test(id)

function client(root:string,folder:string):Runner{
 const bin=join(root,'connector/node_modules/@apify/mcpc/bin/mcpc')
 const env:NodeJS.ProcessEnv={MCPC_HOME_DIR:join(folder,'connection'),NO_COLOR:'1'}
 for(const name of ['SystemRoot','WINDIR','SystemDrive','PATH','TEMP','TMP','PATHEXT','ComSpec','USERPROFILE','APPDATA','LOCALAPPDATA','PROGRAMFILES','ProgramFiles(x86)','HOMEDRIVE','HOMEPATH','USERNAME','NODE_EXTRA_CA_CERTS','HTTPS_PROXY','HTTP_PROXY','NO_PROXY']){
  if(process.env[name])env[name]=process.env[name]
 }
 return async(args,body,timeout=60000)=>{
  if(!existsSync(bin))throw Error('此目录缺少双版连接组件，请使用完整运行包。')
  return new Promise((resolve,reject)=>{
   const proc=execFile(process.execPath,[bin,'--json',...args],{windowsHide:true,cwd:root,env,timeout,maxBuffer:5_000_000},(err,out)=>{
    // Never log CLI diagnostics, private OAuth state, or signed file URLs.
    if(err)return reject(Error(args[0]==='login'?'网页登录未完成或授权超时，请重新连接。':'连接 ElevenLabs 失败。请检查网络及授权，生成前先核对历史记录。'))
    if(['login','logout','connect','close'].includes(args[0]))return resolve({})
    try{resolve(JSON.parse(out))}catch{reject(Error('无法读取 ElevenLabs 响应，请检查授权和生成记录。'))}
   })
   proc.stdin?.on('error',()=>{})
   proc.stdin?.end(body===undefined?'':JSON.stringify(body))
  })
 }
}
export async function getAudio(raw:string,load:typeof fetch=fetch){
 const url=new URL(raw)
 if(url.protocol!=='https:'||url.port||url.username||url.password||!/(^|\.)elevenlabsusercontent\.com$/i.test(url.hostname))throw Error('音频地址无效')
 const response=await load(url,{signal:AbortSignal.timeout(45000),redirect:'error',credentials:'omit'})
 if(!response.ok||!response.body)throw Error('音频链接已过期或下载失败，请在 ElevenLabs 查看已生成的录次。')
 const parts:Uint8Array[]=[]
 let bytes=0
 for await(const chunk of response.body as any){
  bytes+=chunk.byteLength
  if(bytes>32000000)throw Error('单个录次音频超过 32 MB。')
  parts.push(chunk)
 }
 if(!bytes)throw Error('没有收到音频。')
 return Buffer.concat(parts)
}

export function duoService(root:string,folder:string,run:Runner=client(root,folder),download=getAudio){
 const tasks=new Map<string,{until:number,links:string[]}>()
 const status=async()=>{
  if(!existsSync(join(folder,'connection')))return {connected:false}
  const data=await run([])
  return {connected:!!data.profiles?.some((p:any)=>p.name===profile&&typeof p.serverUrl==='string'&&p.serverUrl.replace(/\/$/,'')===endpoint)}
 }
 async function login(){
  await run(['login',endpoint,'--profile',profile,'--scope','text_to_speech flows'],undefined,300000)
  if(!(await status()).connected)throw Error('授权未完成，请在浏览器确认选择了工作区。')
  return {connected:true}
 }
 async function logout(){
  await run(['logout',endpoint,'--profile',profile])
  tasks.clear()
  return {connected:false}
 }
 async function withTools<T>(use:(api:ReturnType<typeof creative>)=>Promise<T>){
  if(!(await status()).connected)throw Error('请先登录 ElevenLabs 并连接双版音色。')
  const name='@gvs-'+randomUUID().slice(0,12)
  try{
   await run(['connect',endpoint,name,'--profile',profile])
   const cache=new Map<string,any>()
   const api=creative({
    schema:async tool=>{
     if(!allow.has(tool))throw Error('不支持此工具。')
     if(!cache.has(tool)){
      const result=await run([name,'tools-get',tool])
      cache.set(tool,result.inputSchema)
     }
     return cache.get(tool)
    },
    call:async(tool,args)=>{
     if(!allow.has(tool))throw Error('不支持此工具。')
     return run([name,'tools-call',tool,'--timeout','100'],args,110000)
    }
   })
   return await use(api)
  }finally{await run(['close',name],undefined,10000).catch(()=>{})}
 }
 async function voices(search:unknown){
  if(typeof search!=='string'||search.length>100)throw Error('请输入有效的音色名称。')
  return {voices:await withTools(api=>api.voices(search.trim()))}
 }
 async function generate(role:Role,voiceId:string,tagged:boolean){
  if(role.engine!=='ElevenWeb'||!role.text.trim()||!validId(voiceId)||typeof tagged!=='boolean')throw Error('请确认台词和绑定的双版音色。')
  const text=tagged?guidedScript(role):role.text
  const links=await withTools(api=>api.generate(voiceId,text))
  if(!links.length)throw Error('未收到可播放的录次，请先检查 ElevenLabs 中的生成记录。')
  const job=randomUUID()
  for(const [key,t] of tasks)if(t.until<Date.now())tasks.delete(key)
  if(tasks.size>=24)tasks.delete(tasks.keys().next().value!)
  tasks.set(job,{until:Date.now()+20*60000,links:links.slice(0,2)})
  return {job,voiceId,count:Math.min(links.length,2)}
 }
 async function audio(job:unknown,index:unknown){
  const task=typeof job==='string'?tasks.get(job):undefined
  if(!task||task.until<Date.now()||(index!==0&&index!==1)||!task.links[index])throw Error('录次链接已失效，请前往 ElevenLabs 查看原始结果。')
  return download(task.links[index])
 }
 return {status,login,logout,voices,generate,audio}
}
