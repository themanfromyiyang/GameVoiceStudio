import type {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import type {Role} from './shared.ts'
import {validateCard,validateBrief,defaultCard,type ScriptRun} from './director.ts'
import {createScript} from './astra.mts'

export function writingDesk(db:DatabaseSync) {
 db.exec('CREATE TABLE IF NOT EXISTS character_cards(role_id TEXT PRIMARY KEY, data TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS script_briefs(role_id TEXT PRIMARY KEY, data TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS script_runs(id TEXT PRIMARY KEY, role_id TEXT NOT NULL, data TEXT NOT NULL);')
 const profile=db.prepare('SELECT profile FROM profiles WHERE id=?')
 const getCard=db.prepare('SELECT data FROM character_cards WHERE role_id=?')
 const storeCard=db.prepare('INSERT INTO character_cards VALUES(?,?) ON CONFLICT(role_id) DO UPDATE SET data=excluded.data')
 const storeBrief=db.prepare('INSERT INTO script_briefs VALUES(?,?) ON CONFLICT(role_id) DO UPDATE SET data=excluded.data')
 const insertRun=db.prepare('INSERT INTO script_runs VALUES(?,?,?)')
 const readCard=(id:string)=>{
  const raw=getCard.get(id)
  return raw?validateCard(JSON.parse(String(raw.data))):defaultCard(id)
 }
 function findRole(roleId:unknown){
  const row=typeof roleId==='string'&&profile.get(roleId)
  if(!row)throw Error('角色不存在，请刷新工作台')
  const role:Role=JSON.parse(String(row.profile))
  if(role.archived)throw Error('请先恢复该角色')
  return role
 }
 return {
  state(){
   const cards=Object.fromEntries(db.prepare('SELECT id FROM profiles').all().map(r=>[r.id,readCard(String(r.id))]))
   const briefs=Object.fromEntries(db.prepare('SELECT * FROM script_briefs').all().map(row=>[String(row.role_id),JSON.parse(String(row.data))]))
   const scripts=db.prepare('SELECT data FROM script_runs ORDER BY rowid DESC').all().map(row=>JSON.parse(String(row.data)))
   return {cards,briefs,scripts}
  },
  card(body:{roleId:string,card:unknown}){
   const role=findRole(body?.roleId)
   const card=validateCard(body.card)
   storeCard.run(role.id,JSON.stringify(card))
   return card
  },
  brief(body:{roleId:string,brief:unknown}){
   const role=findRole(body?.roleId)
   const brief=validateBrief(body.brief,false)
   storeBrief.run(role.id,JSON.stringify(brief))
   return brief
  },
  async direct(body:{roleId:string,brief:unknown,confirm:boolean,context?:{name:string,bio:string,mood:string,card:unknown}},key:string){
   if(body?.confirm!==true)throw Error('请先确认使用 OpenAI 生成剧本')
   if(!key)throw Error('请在 API 设置中配置 OpenAI 密钥')
   const role=findRole(body.roleId)
   const brief=validateBrief(body.brief,true)
   const card=readCard(role.id)
   const expected=body.context
   if(expected&&(expected.name!==role.name||expected.bio!==role.bio||expected.mood!==role.mood||
     JSON.stringify(validateCard(expected.card))!==JSON.stringify(card)))
     throw Error('角色设定已经变化，请刷新后检查。未向 OpenAI 提交请求')
   const versions=await createScript(role,card,brief,key)
   const run:ScriptRun={id:randomUUID(),roleId:role.id,at:Date.now(),name:role.name,bio:role.bio,mood:role.mood,brief,card,versions}
   insertRun.run(run.id,role.id,JSON.stringify(run))
   return run
  }
 }
}
