const rate = 24000

// Served by the local workbench as /capture-worklet.js. Detect end-of-speech in
// the audio thread so a background tab's throttled timers cannot move the cut.
export const captureWorklet = `
registerProcessor('studio-pcm', class extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.frames = 0
    this.done = false
    this.timeout = Math.round((options?.processorOptions?.silenceSeconds || 0) * sampleRate)
    this.hop = Math.round(sampleRate / 100)
    this.energy = this.quiet = this.hits = this.index = 0
    this.window = new Uint8Array(30)
    this.voiced = false
    this.reset()
    this.port.onmessage = () => { if (!this.done) this.flush(true) }
  }
  reset() {
    this.block = new Int16Array(2400)
    this.size = this.peak = 0
  }
  flush(done) {
    const samples = this.block.subarray(0, this.size)
    this.port.postMessage({samples, peak:this.peak, done}, [samples.buffer])
    this.done = done
    if (!done) this.reset()
  }
  quietTail(v) {
    this.energy += v*v
    if (this.frames % this.hop) return false
    const power = this.energy / this.hop
    this.energy = 0
    if (!this.voiced) {
      // Require 80 ms above -54 dB RMS in a 300 ms window. Leading silence and
      // isolated clicks must never start the countdown.
      this.hits -= this.window[this.index]
      this.window[this.index] = power >= 4e-6 ? 1 : 0
      this.hits += this.window[this.index]
      this.index = (this.index + 1) % this.window.length
      this.voiced = this.hits >= 8
      return false
    }
    // A lower release threshold keeps quiet final syllables and natural pauses.
    this.quiet = power < 2.5e-7 ? this.quiet + this.hop : 0
    return this.quiet >= this.timeout
  }
  process(inputs, outputs) {
    if (this.done) return false
    // The output stays silent. Missing input is silence, retaining gaps in playback.
    const channel = inputs[0][0] || outputs[0][0]
    for (let i=0; i<channel.length; i++) {
      const v = Math.max(-1, Math.min(1, channel[i]))
      this.peak = Math.max(this.peak, Math.abs(v))
      this.block[this.size++] = Math.round(v*32767)
      this.frames++
      if (this.frames >= sampleRate*239.9 || (this.timeout && this.quietTail(v))) {
        this.flush(true)
        return false
      }
      if (this.size === this.block.length) this.flush(false)
    }
    return true
  }
})
`

function wav(parts: Int16Array<ArrayBuffer>[], count: number) {
  const header = new DataView(new ArrayBuffer(44))
  const u16 = (i:number,n:number) => header.setUint16(i,n,true)
  const u32 = (i:number,n:number) => header.setUint32(i,n,true)
  const bytes = new Uint8Array(header.buffer)
  const chars = new TextEncoder()
  bytes.set(chars.encode('RIFF'))
  bytes.set(chars.encode('WAVEfmt '),8)
  bytes.set(chars.encode('data'),36)
  u32(4,36+count*2)
  u32(16,16)
  u16(20,1)
  u16(22,1)
  u32(24,rate)
  u32(28,rate*2)
  u16(32,2)
  u16(34,16)
  u32(40,count*2)
  return new Blob([header,...parts],{type:'audio/wav'})
}

export type CaptureSession = {stop:()=>Promise<Blob>,cancel:()=>void}
type Meter = (level:number, seconds:number)=>void
export type TabLink = {
  arm:(onMeter:Meter, onEnd:()=>void, silenceSeconds:number)=>Promise<CaptureSession>
  close:()=>void
}

async function pickStream(tabOnly:boolean) {
  if (!navigator.mediaDevices?.getDisplayMedia || !window.AudioContext || !window.AudioWorkletNode)
    throw Error('请在桌面版 Edge 或 Chrome 打开本机工作台，或直接导入下载的音频。')
  const options = {
    video:{displaySurface:'browser',frameRate:1},
    audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:false},
    selfBrowserSurface:'exclude', surfaceSwitching:'exclude',
    ...(tabOnly ? {systemAudio:'exclude',monitorTypeSurfaces:'exclude',windowAudio:'exclude'} : {systemAudio:'include'})
  }
  let stream:MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(options)
  } catch (e) {
    throw Error((e as Error).name==='NotAllowedError'
      ? '没有开始共享。请重试并勾选共享音频，或直接导入文件。'
      : '无法共享音频，请检查浏览器的屏幕共享权限，或导入下载的文件。')
  }
  // Screen capture requires video permission, but no video enters the graph.
  const videos = stream.getVideoTracks()
  for (const video of videos) video.enabled = false
  try {
    // Picker options are only hints. Some browsers may ignore them.
    if (tabOnly && (videos.length!==1 || videos[0].getSettings().displaySurface!=='browser'))
      throw Error('快捷内录只支持浏览器标签页，请选择 ElevenLabs 标签页并共享音频。')
    if (stream.getAudioTracks().length!==1)
      throw Error('未共享音频。请重新选择 ElevenLabs 标签页并勾选「共享标签页音频」。')
    if (stream.getTracks().some(t=>t.readyState==='ended')) throw Error('共享已结束，请重试。')
    return stream
  } catch (error) {
    stream.getTracks().forEach(t=>t.stop())
    throw error
  }
}

// A link owns the browser permission. Each arm creates a fresh graph and PCM
// buffers, then tears them down. No audio flows while the link is idle.
function linkStream(stream:MediaStream, single:boolean, onDisconnect:()=>void):TabLink {
  const audio = stream.getAudioTracks()[0]
  const tracks = stream.getTracks()
  audio.enabled = false
  let closed = false
  let active: { cancel:()=>void, endSharing:()=>void } | undefined
  function disconnect(external:boolean) {
    if (closed) return
    closed=true
    window.removeEventListener('pagehide',close)
    for (const track of tracks) track.removeEventListener('ended',endedByBrowser)
    if (external) active?.endSharing()
    else active?.cancel()
    tracks.forEach(t=>t.stop())
    onDisconnect()
  }
  function close(){disconnect(false)}
  function endedByBrowser(){disconnect(true)}
  for (const track of tracks) track.addEventListener('ended',endedByBrowser)
  window.addEventListener('pagehide',close)

  async function arm(onMeter:Meter,onEnd:()=>void,silenceSeconds:number):Promise<CaptureSession> {
    if (closed || tracks.some(t=>t.readyState==='ended')) {
      endedByBrowser()
      throw Error('共享已结束，请重新选择标签页。')
    }
    if (active) throw Error('已有录音进行中，请先结束本次内录。')
    if (!Number.isFinite(silenceSeconds) || silenceSeconds<0) throw Error('自动收尾时长无效。')
    const context=new AudioContext({sampleRate:rate})
    const parts:Int16Array<ArrayBuffer>[]=[]
    let size=0, peak=0, failure='', closing=false, done=false, manual=false, timer=0
    let node:AudioWorkletNode|undefined
    let source:MediaStreamAudioSourceNode|undefined
    let resolveDone!:()=>void
    const ended=new Promise<void>(resolve=>{resolveDone=resolve})
    function finish(message='') {
      if (done) return
      done=true
      failure=message
      clearTimeout(timer)
      audio.enabled=false
      source?.disconnect()
      node?.port.close()
      node?.disconnect()
      void context.close()
      active=undefined
      if (single) close()
      resolveDone()
      if (!manual) onEnd()
    }
    function cancel() {
      if (done) return
      manual=true
      parts.length=0
      finish('已取消内录。')
    }
    function endSharing() {
      if (closing || done) return
      if (!node) { cancel();return }
      closing=true
      audio.enabled=false
      // Flush the final partial block before closing the graph.
      timer=window.setTimeout(()=>finish('内录中断，请重新录制或导入文件。'),2500)
      node.port.postMessage('flush')
    }
    let result:Promise<Blob>|undefined
    function stop() {
      manual=true
      endSharing()
      return result??=ended.then(()=>{
        if (failure) throw Error(failure)
        if (size<rate*.04 || peak<=.001) throw Error('未录到声音。请勾选共享音频，开始内录后再播放网页配音。')
        const file=wav(parts,size)
        parts.length=0
        return file
      })
    }
    active={cancel,endSharing}
    try {
      await Promise.race([
        Promise.all([context.resume(),context.audioWorklet.addModule('/capture-worklet.js')]),
        new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error()),8000)}),
        ended
      ])
      if (closed || done || tracks.some(t=>t.readyState==='ended')) throw Error()
      node = new AudioWorkletNode(context,'studio-pcm',{
        channelCount:1,channelCountMode:'explicit',outputChannelCount:[1],
        processorOptions:{silenceSeconds}
      })
      node.port.onmessage=({data})=>{
        if (done) return
        parts.push(data.samples)
        size+=data.samples.length
        peak=Math.max(peak,data.peak)
        if (!closing) onMeter(data.peak,size/rate)
        if (data.done) finish()
      }
      node.onprocessorerror=()=>finish('内录处理失败，请重试或导入文件。')
      source=context.createMediaStreamSource(new MediaStream([audio]))
      audio.enabled=true
      source.connect(node).connect(context.destination)
    } catch {
      cancel()
      throw Error(closed&&!single?'共享已结束，请重试。':'内录初始化失败，请重启本地服务并刷新页面，或直接导入文件。')
    } finally {
      clearTimeout(timer)
    }
    return {stop,cancel}
  }
  return {arm,close}
}

// One-shot manual recording retains support for screen/system audio.
export async function startCapture(onMeter:Meter,onEnd:()=>void):Promise<CaptureSession> {
  const link=linkStream(await pickStream(false),true,()=>{})
  try{return await link.arm(onMeter,onEnd,0)}
  catch(error){link.close();throw error}
}

// Reuse is available only for an explicitly picked browser tab.
export async function connectTab(onDisconnect:()=>void):Promise<TabLink> {
  return linkStream(await pickStream(true),false,onDisconnect)
}
