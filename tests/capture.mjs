// Standalone: node tests/capture.mjs. Synthetic audio and video only.
import { chromium } from 'playwright-core'
import { build } from 'esbuild'
import { captureWorklet } from '../src/capture.ts'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

const bundle=await build({entryPoints:['src/capture.ts'],bundle:true,minify:true,write:false,globalName:'capture'})
const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
const requests=[]
const server=createServer((req,res)=>{
  requests.push(req.url)
  res.setHeader('Content-Security-Policy',"default-src 'self'")
  if (req.url==='/') {
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.end('<script src="/bundle.js"></script>')
  }
  res.setHeader('Content-Type','text/javascript; charset=utf-8')
  if (req.url==='/bundle.js') return res.end(bundle.outputFiles[0].text)
  if (req.url==='/capture-worklet.js') return res.end(captureWorklet)
  res.writeHead(204).end()
})
try {
  const page=await browser.newPage()
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const host='http://127.0.0.1:'+server.address().port
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  page.on('console', message=>{if(message.type()==='error')console.log(message.text())})
  await page.goto(host)
  const result=await page.evaluate(async ()=>{
    const make=async mode=>{
      const context=new AudioContext()
      await context.resume()
      const osc=context.createOscillator(), dest=context.createMediaStreamDestination()
      const gain=context.createGain()
      gain.gain.value=mode==='silent'?0:.25
      osc.frequency.value=660
      osc.connect(gain).connect(dest)
      osc.start()
      const screen=document.createElement('canvas').captureStream(1)
      if (mode!=='noaudio') screen.addTrack(dest.stream.getAudioTracks()[0])
      navigator.mediaDevices.getDisplayMedia=async options=>{
        if (options.selfBrowserSurface!=='exclude' || options.systemAudio!=='include') throw Error('bad controls')
        if (mode==='denied') throw new DOMException('denied','NotAllowedError')
        return screen
      }
      navigator.mediaDevices.getUserMedia=()=>{throw Error('mic forbidden')}
      const wait=()=>new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout '+mode)),6000))
      let notify,meter,endCount=0,peak=0
      const ended=new Promise(resolve=>{notify=resolve})
      const ready=new Promise(resolve=>{meter=resolve})
      let session
      try {
        session=await capture.startCapture((value,seconds)=>{
          peak=Math.max(peak,value)
          if (seconds>=.45) meter()
        },()=>{endCount++;notify()})
        if (screen.getVideoTracks()[0].enabled) throw Error('video enabled')
        await Promise.race([ready,wait()])
        if (mode==='cancel') {session.cancel();return {endCount}}
        if (mode==='ended') {
          screen.getVideoTracks()[0].dispatchEvent(new Event('ended'))
          await Promise.race([ended,wait()])
        }
        const output=await session.stop()
        if (output!==await session.stop()) throw Error('not idempotent')
        const raw=await output.arrayBuffer()
        const info=new DataView(raw)
        const decoded=await context.decodeAudioData(raw.slice(0))
        return {type:output.type,peak,endCount,duration:decoded.duration,channels:decoded.numberOfChannels,hz:info.getUint32(24,true)}
      } catch(e) {
        return {error:e.message}
      } finally {
        if (mode!=='denied' && screen.getTracks().some(t=>t.readyState!=='ended')) throw Error('share not closed: '+mode)
        screen.getTracks().forEach(t=>t.stop())
        session?.cancel()
        osc.stop()
        await context.close()
      }
    }
    const results={}
    for (const mode of ['normal','ended','cancel','silent','noaudio','denied']) results[mode]=await make(mode)
    return results
  })
  for(const [key,count] of [['normal',0],['ended',1]]){
    const data=result[key]
    assert(!data.error,data.error)
    assert.equal(data.type,'audio/wav')
    assert.equal(data.hz,24000)
    assert.equal(data.channels,1)
    assert.equal(data.endCount,count)
    assert(data.peak>.2&&data.peak<.4)
    assert(data.duration>.45)
  }
  assert.deepEqual(result.cancel,{endCount:0})
  assert.match(result.silent.error,/未录到声音/)
  assert.match(result.noaudio.error,/未共享音频/)
  assert.match(result.denied.error,/没有开始共享/)
  assert(requests.includes('/capture-worklet.js'))
  assert.deepEqual(errors,[])
  console.log('Capture tests passed (Edge, synthetic MediaStream, CSP self)')
} finally {
  server.close()
  await browser.close()
}
