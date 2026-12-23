// Provider tests exercise the real request, parse and validation path with fake HTTP only.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createScript} from '../src/astra.mts'
import {defaults, moods} from '../src/shared.ts'
import {defaultCard, versionPatch} from '../src/director.ts'

const role = {...defaults[0], webVoice:'private voice', eleven:'privateVoice000', text:'other unsent draft'}
const card = defaultCard(role.id)
const brief = {mode:'scene',scene:'Thomas 登岛，联络员关心他。',source:'hidden source',line:'ARRIVE_10',notes:'只说一句。'}
const key = 'fake-test-key-never-used'
const versions = ['沉稳','轻松调侃','担忧'].map((mood,i)=>({
  title:'版本'+(i+1), summary:'先确认安全，再缓和气氛。', mood,
  lines:[{en:'All right, Thomas?',zh:'没事吧，托马斯？',cue:['calmly','dryly','quietly'][i],note:'在 Thomas 前停半拍。'}]
}))
const message = (...content)=>({type:'message',role:'assistant',status:'completed',content})
const text = value=>({type:'output_text',text:value})
const completed = (...output)=>Response.json({status:'completed',output})
const success = v=>completed(
  {type:'reasoning',summary:[]},
  {...message(text('other text')),phase:'commentary'},
  message(text(JSON.stringify({versions:v})))
)
const draft = (request,b=brief)=>createScript(role,card,b,key,request)

test('Astra sends only the visible writing context in one strict Responses API request',async()=>{
  const log=[]
  const result=await createScript(role,{...card,unknown:'private card field'},brief,key,async(url,init)=>{
    log.push({url,init})
    return success(versions)
  })
  assert.deepEqual(result,versions)
  assert.equal(log.length,1)
  const [{url,init}]=log
  assert.equal(url,'https://api.openai.com/v1/responses')
  assert.equal(init.headers.Authorization,'Bearer '+key)
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'error')
  assert.ok(init.signal instanceof AbortSignal)
  for(const secret of [role.text,role.webVoice,role.eleven,brief.source,'private card field',key]){
    assert(!init.body.includes(secret))
  }
  const body=JSON.parse(init.body)
  assert.equal(body.model,'gpt-6.3-astra')
  assert.equal(body.store,false)
  assert.equal(body.reasoning.effort,'low')
  assert.deepEqual(JSON.parse(body.input),{
    character:{name:role.name,bio:role.bio,...card},mood:role.mood,mode:'scene',
    scene:brief.scene,source:'',notes:brief.notes
  })
  assert.match(body.instructions,/场景创作/)
  const format=body.text.format
  assert.equal(format.type,'json_schema')
  assert.equal(format.strict,true)
  const list=format.schema.properties.versions
  assert.equal(list.minItems,3)
  assert.equal(list.maxItems,3)
  assert.equal(list.items.properties.lines.maxItems,8)
  assert.deepEqual(list.items.properties.mood.enum,Object.keys(moods))
  for(const o of [format.schema,list.items,list.items.properties.lines.items]){
    assert.equal(o.additionalProperties,false)
    assert.deepEqual(o.required,Object.keys(o.properties))
  }
})

test('Polish receives the original script and gives line-aligned web cues',async()=>{
  const b={...brief,mode:'polish',source:'Thomas, is everything okay?'}
  let sent
  const result=await draft(async(_,init)=>{sent=JSON.parse(init.body);return success(versions)},b)
  assert.match(sent.instructions,/润色/)
  assert.equal(JSON.parse(sent.input).source,b.source)
  assert.deepEqual(versionPatch(result[1],b.line),{
    line:b.line,text:'All right, Thomas?',direction:'dryly',mood:'轻松调侃'
  })
})

test('Director preserves punctuation and line breaks and rejects even one modified take',async()=>{
  const b={...brief,mode:'direct',source:'  All right, Thomas?\r\n  \r\nCheck in.  '}
  const directed=versions.map(v=>({...v,lines:[...v.lines,{en:'Check in.',zh:'报个平安。',cue:'quickly',note:'重读 Check。'}]}))
  const actual=await draft(async()=>success(directed),b)
  assert.equal(versionPatch(actual[0],b.line).text,'All right, Thomas?\nCheck in.')
  assert.equal(versionPatch(actual[0],b.line).direction,'calmly\nquickly')
  directed[2].lines[1].en='Check in!'
  await assert.rejects(draft(async()=>success(directed),b),/改动/)
})

test('No key makes no call. Status errors, aborts and connection errors never leak or retry',async()=>{
  let count=0
  await assert.rejects(createScript(role,card,brief,'',async()=>{count++}),/OpenAI/)
  assert.equal(count,0)
  const errors=[
    [()=>new Response(key,{status:401}),/验证/],
    [()=>new Response(key,{status:403}),/权限/],
    [()=>new Response(key,{status:404}),/权限/],
    [()=>new Response(key,{status:429}),/额度/],
    [()=>new Response(key,{status:500}),/不可用/],
    [()=>{throw new DOMException(key,'TimeoutError')},/超时/],
    [()=>{throw new Error(key)},/连接/]
  ]
  for(const [send,pattern] of errors){
    await assert.rejects(draft(async()=>{count++;return send()}),err=>pattern.test(err.message)&&!err.message.includes(key))
  }
  assert.equal(count,errors.length)
})

test('Refusal, partial, unsafe or malformed responses are never accepted as drafts',async()=>{
  const outputs=[
    completed(message({type:'refusal',refusal:key})),
    Response.json({status:'incomplete',output:[message(text(JSON.stringify({versions})))]}),
    Response.json({status:'failed',error:{message:key}}),
    completed({type:'reasoning'}),
    new Response(key),
    completed(message(text(key))),
    completed(message(text('{}'))),
    success(versions.slice(1)),
    success([{...versions[0],mood:key},...versions.slice(1)]),
    success(versions.map(v=>({...v,lines:[{...v.lines[0],cue:'[laughs]'}]})))
  ]
  for(const out of outputs)await assert.rejects(draft(async()=>out),err=>!err.message.includes(key))
})
