import type {CaptureSession,TabLink} from './capture.ts'

type Index=0|1
type PairCallbacks={
  onClip:(blob:Blob,index:Index)=>void
  onMeter:(level:number,seconds:number,index:Index)=>void
  onError:(error:Error)=>void
  onDone:()=>void
}

// One explicit request, two sequential takes on the user's already shared tab.
// The caller owns the link and the returned files, including any async save work.
export function capturePair(link:TabLink,tail:number,callbacks:PairCallbacks) {
  let finished=false
  let current:CaptureSession|undefined
  let signalStop:(()=>void)|undefined

  function cancel() {
    if (finished) return
    finished=true
    signalStop?.()
    current?.cancel()
    current=undefined
  }

  async function run() {
    if (!Number.isFinite(tail)||tail<0) throw Error('自动收尾时长无效。')
    for (const index of [0,1] as const) {
      if (finished) return
      // Each arm gets a distinct signal. A late meter or end signal for clip
      // one cannot stop clip two, even when the caller clicks stop repeatedly.
      let ending=false, wake!:()=>void
      const stopped=new Promise<void>(resolve=>{wake=resolve})
      function stop() {
        if (ending) return
        ending=true
        wake()
      }
      signalStop=stop
      const session=await link.arm((level,seconds)=>{
        if (!finished&&!ending) callbacks.onMeter(level,seconds,index)
      },stop,tail)
      if (finished) {session.cancel();return}
      current=session
      if (!ending) callbacks.onMeter(0,0,index)
      await stopped
      if (finished) return
      signalStop=undefined
      const clip=await session.stop()
      current=undefined
      if (finished) return
      if (!clip.size) throw Error('未录到声音，请重新播放该段配音。')
      // Deliver before re-arming so the first clip survives a disconnect.
      // Do not await UI processing, file writes or network requests here.
      callbacks.onClip(clip,index)
    }
    if (!finished) {
      finished=true
      callbacks.onDone()
    }
  }

  void run().catch(error=>{
    if (finished) return
    cancel()
    callbacks.onError(error instanceof Error?error:Error('网页内录失败，请检查共享的标签页。'))
  })
  return {stopClip:()=>signalStop?.(),cancel}
}
