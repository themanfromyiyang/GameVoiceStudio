import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {execFile} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {defaults,voices,moods,effects,engines,webSources,webVoice,wavName,type Role,type Take,type WebMethod} from './src/shared.ts'
import {captureWorklet} from './src/capture.ts'
import {DownloadInbox} from './src/inbox.mts'
import {writingDesk} from './src/writing.mts'
import {duoService} from './src/duo.mts'
import {eleven,realtime} from './src/providers.mts'
import dsp from './src/dsp.cjs'
const root=fileURLToPath(new URL('.',import.meta.url)),port=Number(process.env.GVS_PORT||47831),host='127.0.0.1:'+port
const folder=resolve(process.env.GVS_DATA||join(root,'data'))
const exportsFolder=join(folder,'exports')
const inbox=new DownloadInbox()
mkdirSync(folder,{recursive:true})
const db=new DatabaseSync(join(folder,'studio.sqlite'))
db.exec('CREATE TABLE IF NOT EXISTS takes(id TEXT PRIMARY KEY, meta TEXT NOT NULL, wav BLOB NOT NULL);CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,profile TEXT NOT NULL)')
// Migrate the editable profiles once. Old takes retain the exact original engine.
if(db.prepare('PRAGMA user_version').get()?.user_version===0){
 db.exec(`BEGIN IMMEDIATE;
 UPDATE profiles SET profile=json_set(profile,'$.engine','ElevenWeb') WHERE json_extract(profile,'$.engine')='ElevenLabs';
 PRAGMA user_version=1;
 COMMIT;`)
}
const keys:Record<string,string>={ElevenLabs:process.env.ELEVENLABS_API_KEY||'',OpenAI:process.env.OPENAI_API_KEY||''}
const fail=(s:string):never=>{throw Error(s)}
function role(input:Role){
 let result:any={}
 for(const k of Object.keys(defaults[0]) as (keyof Role)[]){
  const v=input?.[k]
  if(typeof v!==typeof defaults[0][k]||String(v).length>(k==='text'?1500:400))fail('角色或台词字段无效')
  result[k]=v
 }
 const r:Role=result
 if(input.archived===true)r.archived=true
 if(input.elevenName&&typeof input.elevenName==='string')r.elevenName=input.elevenName.slice(0,100)
 if(typeof input.webVoice==='string'){
  if(input.webVoice.length>100||/^sk[_-]/i.test(input.webVoice.trim())||input.webVoice&&Object.values(keys).includes(input.webVoice.trim()))fail('网页音色只需填写名称')
  r.webVoice=input.webVoice.trim()
 }
 if(r.eleven&&(/^sk[_-]/i.test(r.eleven)||Object.values(keys).includes(r.eleven)))fail('请填写 Voice ID，请勿使用 API 密钥')
 if(!/^[\w-]{1,64}$/.test(r.id)||!r.name.trim()||r.name.length>32||!/^\w[\w-]{0,30}$/.test(r.code)||!/^\w[\w-]{0,60}$/.test(r.line)||!Number.isInteger(r.icon)||r.icon<0||r.icon>3||!Object.hasOwn(moods,r.mood)||!Object.hasOwn(effects,r.effect)||!Object.hasOwn(engines,r.engine)||!voices.includes(r.voice)||!/^\d{1,2}$/.test(r.local)||r.eleven&&!/^[a-zA-Z0-9_-]{1,100}$/.test(r.eleven))fail('检查角色代号、台词编号和音色 ID，请用英文、数字、连字符或下划线')
 return r
}
function save(r:Role){
 if(db.prepare("SELECT id FROM profiles WHERE id != ? AND upper(json_extract(profile,'$.code')) = upper(?)").get(r.id,r.code))fail('角色代号已存在')
 if(r.archived&&!db.prepare("SELECT id FROM profiles WHERE id != ? AND json_extract(profile,'$.archived') IS NOT 1").get(r.id))fail('请至少保留一个在用角色')
 db.prepare('INSERT INTO profiles VALUES(?,?) ON CONFLICT(id) DO UPDATE SET profile=excluded.profile').run(r.id,JSON.stringify(r))
}
function add(r:Role,wav:Buffer,source:string,transcript='',web?:{method:WebMethod,tagged:boolean}){
 const m:Take={id:randomUUID(),role:r,source,at:Date.now(),transcript,duration:(wav.length-44)/48000}
 if(web){
  const filename=wavName(m,r.effect)
  const wet=r.effect==='Clean'?wav:dsp.encode(dsp.processAudio(dsp.read(wav),r.effect))
  try{
   mkdirSync(exportsFolder,{recursive:true})
   writeFileSync(join(exportsFolder,filename),wet,{flag:'wx'})
  }catch{fail('无法写入导出目录，请检查磁盘空间和目录权限后重试')}
  m.web={...web,filename}
 }
 try{db.prepare('INSERT INTO takes VALUES(?,?,?)').run(m.id,JSON.stringify(m),wav)}
 catch{
  if(m.web)try{unlinkSync(join(exportsFolder,m.web.filename))}catch{}
  fail('录音库写入失败，请确认本地资料目录可写')
 }
 return m
}
if(!db.prepare('SELECT id FROM profiles LIMIT 1').get()){
 defaults.forEach(save)
 add(defaults[0],readFileSync(join(root,'assets/island.wav')),'ElevenLabs · Lauren 参考')
}
const script=readFileSync(join(root,'src/local.ps1'),'utf8')
function sapi(index:string,text='',path=''){
 return new Promise<string>((resolve,reject)=>{
 const {OPENAI_API_KEY,ELEVENLABS_API_KEY,...system}=process.env
 const env={...system,GVS_VOICE:index,GVS_FILE:path,GVS_TEXT:Buffer.from(text).toString('base64')}
 execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:45000,env},(err,out)=>err?reject(Error('本机语音服务不可用，请检查 Windows 语音包或导入 WAV')):resolve(out))
 })
}
const localVoices=process.platform==='win32'?(await sapi('list').catch(()=>'')).trim().split(/\r?\n/).filter(Boolean):[]
async function local(r:Role){
 if(!localVoices[+r.local])fail('请选择本机可用的声音')
 const path=join(tmpdir(),'gvs-'+randomUUID()+'.wav')
 try{await sapi(r.local,r.text,path);return dsp.encode(dsp.read(readFileSync(path)))}finally{try{unlinkSync(path)}catch{}}
}
const writing=writingDesk(db)
const duo=duoService(root,folder)
let busy=false
const status=()=>({OpenAI:!!keys.OpenAI,ElevenLabs:!!keys.ElevenLabs,localVoices})
const state=()=>({status:status(),roles:db.prepare('SELECT profile FROM profiles ORDER BY rowid').all().map(x=>JSON.parse(String(x.profile))),takes:db.prepare('SELECT meta FROM takes ORDER BY rowid DESC').all().map(x=>JSON.parse(String(x.meta)))})
const files:Record<string,string>={'/':'text/html; charset=utf-8','/app.js':'text/javascript','/app.css':'text/css','/coast.svg':'image/svg+xml','/logo.svg':'image/svg+xml'}
const instance=createHash('sha256').update(resolve(root).toLowerCase()).digest('hex')
const server=createServer({maxHeaderSize:49152},async(req,res)=>{
 const send=(code:number,obj:any,type='application/json')=>{res.writeHead(code,{'Content-Type':type});res.end(Buffer.isBuffer(obj)?obj:JSON.stringify(obj))}
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
 try{
 if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host||req.headers['sec-fetch-site']==='cross-site')return send(403,{error:'仅本机访问'})
 const u=new URL(req.url||'/','http://'+host),p=u.pathname
 if(req.method==='GET'){
 if(Object.hasOwn(files,p))return send(200,readFileSync(join(root,'public',p==='/'?'index.html':p.slice(1))),files[p])
 if(p==='/api/health')return send(200,{app:'GameVoiceStudio',version:'2.1.0',instance,status:status()})
 if(p==='/capture-worklet.js')return send(200,Buffer.from(captureWorklet),'text/javascript')
 if(p==='/api/state')return send(200,{...state(),...writing.state()})
 if(p==='/api/duo/status')return send(200,await duo.status())
 if(p==='/api/audio'){
 const x=db.prepare('SELECT wav FROM takes WHERE id=?').get(u.searchParams.get('id')||'')
 const effect=u.searchParams.get('fx')||'Clean'
 if(!x||!Object.hasOwn(effects,effect))return send(404,{error:'没有这段录音'})
 const b=Buffer.from(x.wav as Uint8Array)
 return send(200,effect==='Clean'?b:dsp.encode(dsp.processAudio(dsp.read(b),effect)),'audio/wav')
 }
 return send(404,{})
 }
 if(req.method!=='POST'||req.headers['x-gvs']!=='1')return send(403,{})
 const data=[];let size=0
 for await(const chunk of req){size+=chunk.length;if(size>(p==='/api/import'||p==='/api/web-take'?32000000:24000))fail('文件或请求过大');data.push(chunk)}
 const raw=Buffer.concat(data)
 if(p==='/api/import'||p==='/api/web-take'){
 const r=role(JSON.parse(decodeURIComponent(String(req.headers['x-role']))))
 const a=dsp.read(raw)
 if(!a.some((v:number)=>Math.abs(v)>.001))fail('录音接近静音')
 if(p==='/api/web-take'){
  const method=String(req.headers['x-method']) as WebMethod
  if(!Object.hasOwn(webSources,method)||r.engine!=='ElevenWeb'||!r.text.trim())fail('请核对网页配音来源与台词')
  r.webVoice=webVoice(r)
  const variant=req.headers['x-variant']
  const source='ElevenLabs · '+webSources[method]+(variant==='A'||variant==='B'?' '+variant:'')
  // The web client already decodes to our canonical PCM format. Preserve the
  // original samples exactly, after checking the complete header and length.
  if(raw.length!==44+a.length*2||raw.readUInt32LE(4)!==raw.length-8||
     raw.toString('ascii',8,16)!=='WAVEfmt '||raw.readUInt32LE(16)!==16||
     raw.readUInt16LE(22)!==1||raw.readUInt32LE(24)!==24000||raw.readUInt32LE(28)!==48000||
     raw.readUInt16LE(32)!==2||raw.toString('ascii',36,40)!=='data'||raw.readUInt32LE(40)!==raw.length-44)
    fail('网页音频需转换为 24 kHz 单声道 PCM，请刷新后重新接收')
  return send(200,add(r,raw,source,'',{method,tagged:req.headers['x-tagged']==='1'}))
 }
 return send(200,add(r,dsp.encode(a),'本地导入'))
 }
 const body=JSON.parse(raw.toString())
 if(p==='/api/duo/audio')return send(200,await duo.audio(body.job,body.index),'application/octet-stream')
 if(p.startsWith('/api/duo/')){
  if(busy)fail('有任务正在处理，请稍后再试')
  busy=true
  try{
   switch(p){
    case '/api/duo/login':return send(200,await duo.login())
    case '/api/duo/logout':return send(200,await duo.logout())
    case '/api/duo/voices':return send(200,await duo.voices(body.search))
    case '/api/duo/generate':return send(200,await duo.generate(role(body.role),body.voiceId,body.tagged))
    default:return send(404,{})
   }
  }finally{busy=false}
 }
 if(p==='/api/card')return send(200,writing.card(body))
 if(p==='/api/brief')return send(200,writing.brief(body))
 if(p==='/api/direct'){
  if(busy)fail('有任务正在生成，请稍后再试')
  busy=true
  try{return send(200,await writing.direct(body,keys.OpenAI))}
  finally{busy=false}
 }
 if(p==='/api/inbox/start')return send(200,inbox.start())
 if(p==='/api/inbox/cancel'){inbox.cancel(body.token);return send(200,{ok:true})}
 if(p==='/api/inbox/poll'){
  const item=inbox.poll(body.token)
  if(!item){res.writeHead(204);res.end();return}
  res.setHeader('X-Filename',encodeURIComponent(item.name))
  return send(200,item.bytes,'application/octet-stream')
 }
 if(p==='/api/exports/open'){
  if(process.platform!=='win32')fail('请手动打开 data/exports 目录')
  mkdirSync(exportsFolder,{recursive:true})
  // Only this fixed folder can be opened. No client-supplied path or shell.
  await new Promise<void>((ok,bad)=>{
   const child=execFile('explorer.exe',[exportsFolder],{windowsHide:true})
   child.once('spawn',()=>ok()).once('error',()=>bad(Error('请手动打开 data/exports 目录')))
  })
  return send(200,{ok:true})
 }
 if(p==='/api/stop'&&body.instance===instance){
  if(busy)fail('生成任务进行中，请稍后再关闭')
  send(200,{ok:true})
  server.close(()=>{db.close();process.exit(0)})
  return
 }
 if(p==='/api/keys'){
 for(const k of ['ElevenLabs','OpenAI'])if(typeof body[k]==='string'){
 if(body[k]&&!/^[!-~]{8,512}$/.test(body[k]))fail('密钥格式不正确')
 }
 for(const k of ['ElevenLabs','OpenAI'])if(typeof body[k]==='string')keys[k]=body[k]
 return send(200,status())
 }
 if(p==='/api/voices'){
 if(!keys.ElevenLabs)fail('请配置 ElevenLabs 密钥')
 const response=await fetch('https://api.elevenlabs.io/v2/voices?page_size=100&search='+encodeURIComponent(String(body.search||'').slice(0,120)),{headers:{'xi-api-key':keys.ElevenLabs},redirect:'error',signal:AbortSignal.timeout(18000)})
 if(!response.ok)fail('无法读取音色，请检查密钥及 voices_read 权限')
 return send(200,(await response.json() as any).voices.map((x:any)=>({id:x.voice_id,name:x.name})))
 }
 const r=role(body)
 if(p==='/api/save'){save(r);return send(200,r)}
 if(p!=='/api/generate')return send(404,{})
 if(r.engine==='ElevenWeb')fail('网页模式请在 ElevenLabs 网页生成，再内录或接收下载')
 if(!r.text.trim())fail('请输入台词')
 if(busy)fail('正在生成，请稍后再试')
 busy=true
 try{
 if(r.engine==='Local')return send(200,add(r,await local(r),'本机试读'))
 const key=keys[r.engine]
 if(!key)fail('请先配置 API 密钥')
 const {pcm,transcript}=await (r.engine==='OpenAI'?realtime:eleven)(r,key)
 if(pcm.length<1920||pcm.length>11520000||pcm.length%2||pcm.toString('ascii',0,4)==='RIFF')fail('返回音频格式异常')
 const x=Float32Array.from({length:pcm.length/2},(_,i)=>pcm.readInt16LE(i*2)/32768)
 if(!x.some(v=>Math.abs(v)>.001))fail('返回音频静音')
 return send(200,add(r,dsp.encode(x),r.engine==='OpenAI'?'gpt-realtime-2.1':'eleven_v3',transcript))
 }finally{busy=false}
 }catch(err){const message=String((err as Error).message)
 send(400,{error:/^[\u4e00-\u9fff]|^ElevenLabs |^OpenAI |^Realtime /.test(message)?message.slice(0,175):'请求失败，请检查网络、输入格式和本地服务'})}
}).listen(port,'127.0.0.1',()=>console.log('Game Voice Studio http://'+host))
