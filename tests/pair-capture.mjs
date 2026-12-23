// No browser, microphone, credentials, files or network needed.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {capturePair} from '../src/pairCapture.ts'

const tick=()=>new Promise(done=>setImmediate(done))
function mock(tail=2.5,custom={}) {
 const sessions=[],errors=[],clips=[],meter=[]
 let completions=0
 const control=capturePair({
  async arm(vol,end,time) {
   const take={
    vol,end,time,cancelled:0,stops:0,
    cancel(){this.cancelled++},
    async stop(){
     this.stops++
     return custom.stop?custom.stop(this):new Blob(['take'])
    }
   }
   sessions.push(take)
   await custom.arm?.(sessions.length)
   return take
  },
  close(){assert.fail('non-owner tried to close the link')}
 },tail,{
  onClip(blob,index){clips.push(index);return custom.save?.(blob,index)},
  onMeter(level,sec,index){meter.push([level,sec,index])},
  onError(error){errors.push(error.message)},
  onDone(){completions++}
 })
 return {sessions,errors,clips,meter,control,get completions(){return completions}}
}

test('two automatic takes, no save delay or cross-talk',async()=>{
 const s=mock(2.5,{save(){return new Promise(()=>{})}})
 const a=s.sessions[0]
 a.end();a.end()
 await tick()
 assert.deepEqual(s.clips,[0])
 assert.equal(s.sessions.length,2)
 const b=s.sessions[1]
 assert.equal(a.time,2.5);assert.equal(b.time,2.5)
 b.vol(.3,1)
 a.vol(.9,3);a.end()
 await tick()
 assert.deepEqual(s.meter.at(-1),[.3,1,1])
 assert.equal(b.stops,0)
 b.end();s.control.stopClip()
 await tick()
 s.control.stopClip();s.control.cancel()
 assert.equal(s.sessions.length,2)
 assert.deepEqual(s.sessions.map(x=>[x.stops,x.cancelled]),[[1,0],[1,0]])
 assert.deepEqual(s.clips,[0,1])
 assert.equal(s.completions,1)
 assert.deepEqual(s.errors,[])
})

test('manual stops during setup and after activation',async()=>{
 const s=mock(0)
 s.control.stopClip();s.control.stopClip()
 await tick()
 assert.deepEqual(s.clips,[0])
 assert.deepEqual(s.sessions.map(x=>x.time),[0,0])
 s.control.stopClip()
 await tick()
 assert.deepEqual(s.clips,[0,1])
 assert.equal(s.completions,1)
})

test('cancelling before arm, between takes or during finalization emits no late callbacks',async()=>{
 for (const phase of ['starting','recording','second','stopping']) {
  let finish
  const s=mock(2.5,{stop:()=>phase==='stopping'?new Promise(resolve=>{finish=resolve}):new Blob(['take'])})
  if (phase!=='starting') await tick()
  if (phase==='second'||phase==='stopping') {s.control.stopClip();await tick()}
  s.control.cancel();s.control.cancel()
  finish?.(new Blob(['lost']))
  await tick()
  const last=s.sessions.at(-1)
  const count=s.meter.length
  last.vol(.2,5);last.end()
  await tick()
  assert.equal(last.cancelled,1)
  assert.equal(s.meter.length,count)
  assert.deepEqual(s.clips,phase==='second'?[0]:[])
  assert.equal(s.sessions.length,phase==='second'?2:1)
  assert.equal(s.completions,0)
  assert.deepEqual(s.errors,[])
 }
})

test('disconnect preserves a captured first take and reports the missing second',async()=>{
 const s=mock(2.5,{arm:n=>{if(n===2)throw Error('共享已结束')}})
 await tick()
 s.sessions[0].end()
 await tick()
 assert.deepEqual(s.clips,[0])
 assert.deepEqual(s.errors,['共享已结束'])
 assert.equal(s.completions,0)
})

test('silence or an empty second blob cannot count as a successful pair',async()=>{
 for (const silent of [0,1]) {
  let i=0
  const s=mock(2.5,{stop(){
   if(i++!==silent)return new Blob(['take'])
   if(silent===0)throw Error('未录到声音')
   return new Blob([])
  }})
  await tick()
  s.sessions[0].end()
  await tick()
  s.sessions[1]?.end()
  await tick()
  assert.deepEqual(s.clips,silent===0?[]:[0])
  assert.equal(s.completions,0)
  assert.equal(s.errors.length,1)
  assert.match(s.errors[0],/未录到声音/)
 }
})
