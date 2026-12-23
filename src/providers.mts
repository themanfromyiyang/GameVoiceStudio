import WebSocket from 'ws'
import {moods,guidedScript, type Role} from './shared.ts'
export function elevenBody(r:Role){
 return {text:guidedScript(r),model_id:'eleven_v3'}
}
export async function eleven(r:Role,key:string,request=fetch){
 if(!/^[a-zA-Z0-9_-]{8,100}$/.test(r.eleven))throw Error('请填写正确的 ElevenLabs Voice ID')
 const res=await request('https://api.elevenlabs.io/v1/text-to-speech/'+r.eleven+'?output_format=pcm_24000',{method:'POST',redirect:'error',headers:{'xi-api-key':key,'Content-Type':'application/json'},body:JSON.stringify(elevenBody(r)),signal:AbortSignal.timeout(90000)})
 if(!res.ok)throw Error('ElevenLabs '+res.status+' · 请核对密钥、额度、音色和模型权限')
 if(res.headers.get('content-type')?.includes('json'))throw Error('未取得 PCM 音频')
 return {pcm:Buffer.from(await res.arrayBuffer()),transcript:''}
}
export function realtime(r:Role,key:string,Socket=WebSocket){
 return new Promise<{pcm:Buffer,transcript:string}>((resolve,reject)=>{
  const ws=new Socket('wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1',{headers:{Authorization:'Bearer '+key},handshakeTimeout:16000})
  let transcript='',size=0,ended=false,started=false
  const chunks:Buffer[]=[]
  const timer=setTimeout(()=>end('请求超时，请检查连接和用量记录'),90000)
  function end(err?:string){
   if(ended)return
   ended=true;clearTimeout(timer);ws.close()
   if(err||!size)reject(Error(err||'未返回音频'))
   else resolve({pcm:Buffer.concat(chunks),transcript})
  }
  const send=(msg:unknown)=>ws.send(JSON.stringify(msg))
  ws.on('error',()=>end('OpenAI 连接失败，请核对网络、密钥及 Realtime 权限'))
  ws.on('close',()=>end('OpenAI 连接中断，未保存不完整的录音'))
  ws.on('message',raw=>{
   if(ended)return
   try{
    const e=JSON.parse(raw.toString())
    if(e.type==='session.created')send({type:'session.update',session:{type:'realtime',output_modalities:['audio'],audio:{output:{voice:r.voice,format:{type:'audio/pcm',rate:24000}}},instructions:'You are a game voice actor. Read only response_text verbatim in its original language. Never reply, improvise or read the directions. Role: '+r.bio+' Delivery: '+moods[r.mood]+'. '+r.direction}})
    if(e.type==='session.updated'&&!started){
     started=true
     send({type:'conversation.item.create',item:{type:'message',role:'user',content:[{type:'input_text',text:JSON.stringify({require_repeat_verbatim:true,response_text:r.text})}]}})
     send({type:'response.create',response:{output_modalities:['audio']}})
    }
    if(e.type==='response.output_audio.delta'){const part=Buffer.from(e.delta,'base64');size+=part.length;if(size>12000000)return end('音频过长');chunks.push(part)}
    if(e.type==='response.output_audio_transcript.delta')transcript+=e.delta
    if(e.type==='response.output_audio_transcript.done')transcript=e.transcript||transcript
    if(e.type==='response.done')end(e.response.status==='completed'?'':'生成未完成，请核对模型权限、额度或内容限制')
    if(e.type==='error')end('OpenAI 请求失败 · '+String(e.error?.code||'检查参数与权限').slice(0,64))
   }catch{end('Realtime 响应格式异常')}
  })
 })
}
