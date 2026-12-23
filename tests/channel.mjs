// node tests/channel.mjs: no live streams or non-loopback connections.
import { chromium } from 'playwright-core'
import { captureWorklet } from '../src/capture.ts'
import { stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

const js=stripTypeScriptTypes(readFileSync(new URL('../src/capture.ts',import.meta.url),'utf8'))
const server=createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'self'")
 res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript; charset=utf-8')
 res.end(req.url==='/capture.js'?js:req.url==='/capture-worklet.js'?captureWorklet:'')
})
const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
try{
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const page=await browser.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:'+server.address().port)
 const results=await page.evaluate(async()=>{
  const {connectTab}=await import('/capture.js')
  const ensure=(ok,reason)=>{if(!ok)throw Error(reason)}
  const wait=ms=>new Promise(ok=>setTimeout(ok,ms))
  const until=async(condition,ms=5500)=>{
   const end=performance.now()+ms
   while(!condition()){if(performance.now()>end)throw Error('timeout: '+condition);await wait(20)}
  }
  const rejects=async(fn,pattern)=>{
   let message=''
   try{await fn()}catch(e){message=e.message}
   ensure(pattern.test(message),'wrong failure: '+message)
  }
  navigator.mediaDevices.getUserMedia=()=>{throw Error('microphone access')}
  const context=new AudioContext()
  await context.resume()
  const osc=context.createOscillator(),amp=context.createGain()
  amp.gain.value=0
  osc.frequency.value=630
  osc.connect(amp)
  osc.start()
  let stream,picks=0,disconnected=0,mode='browser',endCount=0
  const choose=()=>{
   navigator.mediaDevices.getDisplayMedia=async options=>{
    ensure(options.systemAudio==='exclude'&&options.surfaceSwitching==='exclude','picker settings')
    picks++
    stream=document.createElement('canvas').captureStream(1)
    stream.getVideoTracks()[0].getSettings=()=>({displaySurface:mode==='silent'?'browser':mode})
    if(mode!=='silent'){
     const dest=context.createMediaStreamDestination()
     amp.connect(dest)
     stream.addTrack(dest.stream.getAudioTracks()[0])
    }
    return stream
   }
   return connectTab(()=>{disconnected++})
  }
  const closed=()=>stream.getTracks().every(t=>t.readyState==='ended')
  for(mode of ['monitor','window',undefined,'silent']){
   await rejects(choose,mode==='silent'?/未共享音频/:/仅支持|只支持/)
   ensure(closed(),'invalid picker leaked a stream')
  }
  mode='browser'
  picks=0
  const link=await choose()
  const track=stream.getAudioTracks()[0]
  ensure(!track.enabled&&!stream.getVideoTracks()[0].enabled,'idle capture')
  ensure(disconnected===0,'disconnected on invalid picker')
  const source=amp.gain
  source.value=.8 // marker played during idle, must never enter the next file
  await wait(250)
  source.value=0
  let duration=0
  const meter=(_,seconds)=>duration=seconds
  const end=()=>{endCount++}
  const first=await link.arm(meter,end,.48)
  ensure(track.enabled,'no audio during take')
  await rejects(()=>link.arm(meter,end,.4),/录音进行中/)
  const t=context.currentTime
  // A short click precedes the speech by more than the timeout.
  source.setValueAtTime(.12,t+.1).setValueAtTime(0,t+.105)
  source.setValueAtTime(.21,t+.9).setValueAtTime(0,t+1.19)
  source.setValueAtTime(.16,t+1.48).setValueAtTime(0,t+1.74)
  await until(()=>endCount===1)
  ensure(!track.enabled&&stream.active,'first take did not leave an idle link')
  const wave=await first.stop()
  ensure((await first.stop())===wave,'non-idempotent stop')
  const samples=await context.decodeAudioData(await wave.arrayBuffer())
  ensure(samples.duration>2.12&&samples.duration<2.55,'bad silence handling '+samples.duration)
  const values=samples.getChannelData(0)
  let peak=0
  for(const v of values)peak=Math.max(peak,Math.abs(v))
  ensure(peak>.18&&peak<.32,'idle marker leaked into recording: '+peak)
  source.value=.22
  const second=await link.arm(meter,end,0)
  await wait(350)
  source.value=0
  await wait(580)
  ensure(endCount===1,'manual take stopped on silence')
  const b=await second.stop()
  ensure(!track.enabled&&b.size>30000,'manual stop')
  const third=await link.arm(meter,end,0)
  third.cancel();third.cancel()
  await rejects(()=>third.stop(),/取消/)
  ensure(!track.enabled&&stream.active&&endCount===1,'cancel leaked')
  source.value=.15
  const last=await link.arm(meter,end,0)
  await wait(450)
  stream.getVideoTracks()[0].dispatchEvent(new Event('ended'))
  await until(()=>endCount===2)
  const c=await last.stop()
  ensure(disconnected===1&&closed()&&c.size>10000,'lost last recording')
  link.close()
  await rejects(()=>link.arm(meter,end,0),/共享已结束/)
  ensure(picks===1&&disconnected===1,'repeated permission prompts')
  const next=await choose()
  const cancel=await next.arm(meter,end,0)
  next.close();next.close()
  await rejects(()=>cancel.stop(),/取消/)
  ensure(disconnected===2&&closed()&&endCount===2,'explicit close')
  const startup=await choose()
  const pending=startup.arm(meter,end,0)
  startup.close()
  await rejects(()=>pending,/共享已结束/)
  ensure(disconnected===3&&closed()&&endCount===2,'racing close')
  osc.stop()
  await context.close()
  return {seconds:samples.duration,peak,picks,disconnected,endCount}
 })
 assert.deepEqual(errors,[])
 console.log('Tab link QA passed, Edge synthetic streams',results)
} finally {
 server.close()
 await browser.close()
}
