export const effects={Clean:'原声',RadioB:'战术无线电 B',RadioC:'老式电台 C',Broadcast:'公共广播',Recorder:'磁带录音',Close:'近讲'}
export const engines={ElevenWeb:'ElevenLabs · 网页',OpenAI:'GPT-Realtime-2.1',Local:'本机试读',ElevenLabs:'ElevenLabs · API'}
export const moods={'自然':'natural, conversational','轻松调侃':'softly teasing, with a dry smile','沉稳':'quietly, with dry confidence','警觉':'alert and understated','紧急':'urgent but controlled','低声':'under the breath','严肃':'firm and authoritative','担忧':'quietly concerned'}
export const voices=['cedar','marin','ash','ballad','coral','echo','sage','shimmer','verse','alloy']
export type Role={id:string,name:string,elevenName?:string,webVoice?:string,archived?:boolean,code:string,icon:number,bio:string,engine:keyof typeof engines,voice:string,eleven:string,local:string,effect:keyof typeof effects,mood:keyof typeof moods,text:string,line:string,direction:string}
export const webSources={capture:'网页内录',download:'自动接收',file:'网页文件',duo:'双版生成'}
export type WebMethod=keyof typeof webSources
export type Take={id:string,role:Role,at:number,source:string,transcript:string,duration:number,web?:{method:WebMethod,filename:string,tagged:boolean}}
export function webVoice(r:Role){
 return r.webVoice??(r.elevenName||(r.id==='handler'?'Lauren':''))
}
export const wavName=(t:Take,fx:Role['effect'])=>[t.role.code,t.role.line,fx,t.id.slice(0,8)].join('_')+'.wav'
// The optional API and the web clipboard use the same performance cues.
export function guidedScript(r:Role){
 const tags=r.direction.trim().replace(/[\[\]\r]/g,' ').split('\n')
 const lines=r.text.split('\n')
 return lines.map((line,i)=>{
   const tag=(tags.length===lines.length?tags[i]:i===0?tags.join(', '):'').trim()
   return (i===0?'['+moods[r.mood]+'] ':'')+(tag?'['+tag+'] ':'')+line
 }).join('\n')
}
export const defaults:Role[]=[
{id:'handler',name:'女性联络员',code:'HANDLER',icon:0,bio:'成熟冷静的情报联络员，习惯用干幽默缓和紧张气氛。',engine:'ElevenWeb',eleven:'',voice:'marin',local:'1',effect:'RadioB',mood:'轻松调侃',direction:'quietly, with dry confidence\nslightly amused\nsoftly teasing',text:'Alright, Thomas. Looks like you’ve made it to the island.\nBit of a drizzle out there, huh?\nBut a little rain’s no match for you, Mr. Secret Agent.',line:'ISLAND_010'},
{id:'patrol',name:'巡逻士兵',code:'PATROL',icon:1,bio:'一线步兵，语速略快，咬字简短，警觉地观察环境。',engine:'OpenAI',eleven:'',voice:'cedar',local:'1',effect:'Close',mood:'警觉',direction:'Listen for movement. Keep your voice low.',text:'Hold up. Did you hear that? Check the west gate.',line:'PATROL_010'},
{id:'dispatch',name:'军事广播员',code:'DISPATCH',icon:2,bio:'基地广播员，声音沉稳，保持距离，指令清晰。',engine:'OpenAI',eleven:'',voice:'ash',local:'1',effect:'Broadcast',mood:'严肃',direction:'Measured military PA announcement. Crisp diction.',text:'Attention all units. The east pier is now closed. Return to your posts.',line:'BASE_010'}]
