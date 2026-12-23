// Starts only the local copy in this folder. Never sends credentials to the browser.
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const home=path.resolve(__dirname)
const instance=crypto.createHash('sha256').update(home.toLowerCase()).digest('hex')
const port=Number(process.env.GVS_PORT||47831)
const address='http://127.0.0.1:'+port
const delay=t=>new Promise(r=>setTimeout(r,t))
async function running(){
 let r
 try{r=await fetch(address+'/api/health',{redirect:'error',signal:AbortSignal.timeout(1600)})}
 catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw Error('本地端口无法连接，请检查端口 '+port)}
 const reply=await r.json().catch(()=>({}))
 if(reply.app!=='GameVoiceStudio'||reply.instance!==instance)throw Error('端口 '+port+' 已被其他程序或另一份工作台使用。请先关闭之前的副本，再启动。')
 return true
}
async function start(){
 if(Number(process.versions.node.split('.')[0])<24)throw Error('需要 Node.js 24 或更新版本。')
 if(process.argv.includes('--stop')){
  if(!await running())return console.log('本工作台未运行。')
  const r=await fetch(address+'/api/stop',{method:'POST',headers:{'x-gvs':'1','Content-Type':'application/json'},body:JSON.stringify({instance})})
  if(!r.ok)throw Error('请等待正在进行的任务完成后再关闭。')
  console.log('本地服务已关闭。');return
 }
 if(!await running()){
  const log=fs.openSync(path.join(home,'service.log'),'a')
  const worker=spawn(process.execPath,[path.join(home,'runtime.mjs')],{detached:true,cwd:home,windowsHide:true,stdio:['ignore',log,log]})
  fs.closeSync(log);worker.unref()
  for(let n=0;n<80;n++){await delay(220);if(await running())break;if(worker.exitCode!=null)break}
  if(!await running())throw Error('启动失败，请查看目录下的 service.log。')
 }
 console.log('声场  '+address)
 if(!process.argv.includes('--no-browser'))spawn('explorer.exe',[address],{windowsHide:true,detached:true,stdio:'ignore'}).unref()
}
start().catch(e=>{console.error(e.message);process.exitCode=1})

