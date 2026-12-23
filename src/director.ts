import {moods,type Role} from './shared.ts'

export const cardFields={
 background:'身份背景',personality:'性格与动机',speech:'语言习惯',relationships:'人物关系',performance:'参考表演风格'
}
export type CharacterCard=Record<keyof typeof cardFields,string>
export type Brief={line:string,mode:'scene'|'polish'|'direct',scene:string,source:string,notes:string}
export type Version={title:string,summary:string,mood:keyof typeof moods,lines:{en:string,zh:string,cue:string,note:string}[]}
export type ScriptRun={id:string,roleId:string,at:number,brief:Brief,card:CharacterCard,versions:Version[],name:string,bio:string,mood:Role['mood']}
export const modes={scene:'场景创作',polish:'对白润色',direct:'表演指导'}
export const newBrief=(role:Role):Brief=>({line:role.line,mode:'scene',scene:'',source:'',notes:''})

export function defaultCard(id:string):CharacterCard{
 if(id==='handler')return {
  background:'通过无线电与 Thomas 联络，跟进他的登岛行动。',
  personality:'沉着敏锐，善用干幽默缓解紧张。即使担心对方，也很少直接说出口。',
  speech:'自然的美式短句。偶尔叫他 “Mr. Secret Agent”，不把每句话都说成俏皮话。',
  relationships:'与 Thomas 合作多年。两人靠默契交流，私下可以调侃，遇险时优先把信息说清楚。',
  performance:'成熟女中低音，近讲，克制而有温度。黑色电影式的冷幽默，笑意藏在尾音，重要信息前略停。'
 }
 if(id==='patrol')return {
  background:'在一线巡逻的普通士兵。',personality:'警觉，先确认异常，再通知同伴。',speech:'简短口语，指令先说动作，再说方向或目标。',
  relationships:'对附近同伴说话，紧张时压低音量。',performance:'保持自然呼吸和现场感。语速稍快，遇到可疑动静时短暂停顿。'
 }
 if(id==='dispatch')return {
  background:'向基地各单位传达公共指令。',personality:'沉稳，优先保证指令准确。',speech:'清晰、正式。保留地名、代号和数字，不随意发挥。',
  relationships:'面向全体人员广播，保持职业距离。',performance:'匀速，吐字清晰，重读地点与指令，给数字留出辨认时间。'
 }
 return {background:'',personality:'',speech:'',relationships:'',performance:''}
}
export function validateCard(value:unknown):CharacterCard{
 const card=defaultCard('')
 for(const key of Object.keys(card) as (keyof CharacterCard)[]){
  const field=(value as CharacterCard)?.[key]
  if(typeof field!=='string'||field.length>600)throw Error('请检查角色档案，每项最多 600 字')
  card[key]=field
 }
 return card
}
export function validateBrief(value:unknown,complete:boolean):Brief{
 const b=value as Brief
 if(!b||typeof b.mode!=='string'||!Object.hasOwn(modes,b.mode))throw Error('请选择创作模式')
 for(const [key,max] of [['line',60],['scene',2000],['source',1500],['notes',600]] as const){
  if(typeof b[key]!=='string'||b[key].length>max)throw Error('剧本输入过长或格式错误')
 }
 if(b.line&&!/^\w[\w-]*$/.test(b.line))throw Error('编号请以英文字母、数字或下划线开头')
 if(complete){
  if(!b.line)throw Error('请填写台词编号')
  if(b.mode==='scene'&&!b.scene.trim())throw Error('请描述当前场景')
  if(b.mode!=='scene'&&!b.source.trim())throw Error('请输入当前角色的原始对白')
  if(b.mode==='direct'){
   const original=spokenLines(b.source)
   if(original.length>8)throw Error('表演指导每次最多 8 行，请分段处理')
   if(original.some(v=>/[\[\]]/.test(v)))throw Error('请先移除原文中的方括号提示，仅保留要说的台词')
  }
 }
 // Hidden source text in scene mode is a local draft, never part of that request.
 return {mode:b.mode,line:b.line,scene:b.scene,source:complete&&b.mode==='scene'?'':b.source,notes:b.notes}
}
export const spokenLines=(text:string)=>text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)
export function versionPatch(v:Version,line:string){
 return {line,text:v.lines.map(l=>l.en).join('\n'),direction:v.lines.map(l=>l.cue).join('\n'),mood:v.mood}
}
export function validateVersions(value:unknown,brief:Brief):Version[]{
 if(!Array.isArray(value)||value.length!==3)throw Error('剧本需要三个完整版本，未覆盖旧稿')
 const original=spokenLines(brief.source)
 function field(raw:unknown,limit:number){
  if(typeof raw!=='string'||!raw.trim()||raw.trim().length>limit||/[\r\n\x00]/.test(raw.trim()))throw Error('剧本字段缺失、过长或包含额外换行，未保存结果')
  return raw.trim()
 }
 const versions=value.map((v):Version=>{
  if(!v||!Array.isArray(v.lines)||!v.lines.length||v.lines.length>8||typeof v.mood!=='string'||!Object.hasOwn(moods,v.mood))throw Error('剧本的情绪或行数无效')
  const lines:Version['lines']=v.lines.map((item:unknown)=>{
   const l=item as Version['lines'][number]
   const en=field(l?.en,1500),cue=field(l?.cue,48)
   if(/[\[\]]/.test(en+cue)||/[\u3400-\u9fff]/.test(cue)||!/[a-z]/i.test(cue))throw Error('英文台词和表演标签需要分开，请检查输出')
   return {en,zh:field(l?.zh,500),cue,note:field(l?.note,240)}
  })
  if(brief.mode==='direct'&&(original.length!==lines.length||lines.some((l,i)=>l.en!==original[i])))throw Error('表演指导改动了原文，已保留原台词并丢弃这次结果')
  const result:Version={title:field(v.title,24),summary:field(v.summary,180),mood:v.mood,lines}
  const patch=versionPatch(result,brief.line)
  if(patch.text.length>1500||patch.direction.length>400)throw Error('对白超出工作台长度限制，请分段创作')
  return result
 })
 return versions
}
