const fs = require("node:fs"), R=24000, pi=Math.PI, round=Math.round, N=t=>round(t*R), make=(t,fn)=>Float32Array.from({length:N(t)},(_,i)=>fn?fn(i/R,i):0), dur=x=>x.length/R, clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
let seed=56457
const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1)
function write(name,a){
 let b=Buffer.alloc(44+2*a.length), peak=0,s=0
 b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(R,24);b.writeUInt32LE(R*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40)
 a.forEach((v,i)=>{if(!Number.isFinite(v))throw new Error('Invalid');peak=Math.max(peak,Math.abs(v));s+=v*v;b.writeInt16LE(round(32766*clamp(v,-1,1)),44+i*2)})
 console.log(name,dur(a).toFixed(2)+' s', (20*Math.log10(peak)).toFixed(2)+' dB pk',(10*Math.log10(s/a.length)).toFixed(1)+' dB RMS')
 return b
}
function filter(a,f,hp=false,q=.707){
 const w=2*pi*f/R, c=Math.cos(w), z=Math.sin(w)/(q*2), t=(hp?1+c:1-c)/2/(1+z), b=(hp?-2:2)*t, d=2*c/(1+z), e=-(1-z)/(1+z)
 let x1=0,x2=0,y1=0,y2=0
 return a.map(x=>{let y=t*(x+x2)+b*x1+d*y1+e*y2;x2=x1;x1=x;y2=y1;y1=y;return y})
}
function bp(a,l,h){return filter(filter(a,l,true),h)}
function level(a,target=.118){
 let s=0,n=0
 for(let i=0;i<a.length;i+=441){let k=0;for(let j=i;j<Math.min(a.length,i+441);j++)k+=a[j]*a[j];if(k/441>1e-5){s+=k;n+=441}}
 let g=target*Math.sqrt(n/Math.max(s,1e-9));return a.map(x=>x*g)
}
function sound(a,mode){
 let [lo,hi,drive,mix]=[[70,9450,.85,.25],[215,5200,1.45,.55],[390,3000,3.6,.79],[98,7200,1.12,.35]][mode]
 let x=bp(a,lo,hi)
 if(mode===2||mode===1) x=filter(x,hi)
 let y=level(x),pk=.06
 y=y.map(v=>{pk+=(Math.abs(v)-pk)*(Math.abs(v)>pk?.012:.00053)
 return Math.tanh(v*drive*Math.pow(.09/(.032+pk),mix))/drive})
 y=level(filter(y,hi),.12)
 return y.map(v=>.83*Math.tanh(v/.83))
}
function add(dst,x,t=0,g=1){let start=N(t);for(let i=0;i<x.length;i++){if(i+start>=0&&i+start<dst.length)dst[i+start]+=x[i]*g}return dst}
function white(t){return make(t,noise)}
function rf(a,mode){
 let x=sound(a,mode),l=mode===2,dt=dur(a)+.255,s=make(dt)
 add(s,x,.118)
 if(!mode||mode===3)return s
 const rand=bp(white(dt),550,l?3800:6200)
 for(let i=0;i<s.length;i++){
  let t=i/R,rev=dt-t
  let f=clamp((t-.018)/.007)*clamp((rev-.035)/.018)
  let sh= Math.exp(-Math.max(0,t-.024)*41)+Math.exp(-Math.max(0,rev-.06)*34)
  s[i]+=rand[i]*f*((l?.019:.005)+sh*(l?.119:.069))
  if(t>.018&&t<.069)s[i]+=.042*Math.sin((t-.018)*2*pi*(l?875:1180))*Math.sin(pi*(t-.018)/.051)**2
 }
 return s
}


function read(b){
 if(b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')throw Error('请导入 PCM WAV 文件')
 let fmt,data
 for(let i=12;i+8<=b.length;){
  const id=b.toString('ascii',i,i+4),n=b.readUInt32LE(i+4)
  if(i+8+n>b.length)throw Error('WAV 文件不完整')
  if(id==='fmt ')fmt=b.subarray(i+8,i+8+n)
  if(id==='data')data=b.subarray(i+8,i+8+n)
  i+=8+n+n%2
 }
 if(!fmt||fmt.length<16||!data||fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(14)!==16)throw Error('仅支持 16 位 PCM WAV')
 const c=fmt.readUInt16LE(2),rate=fmt.readUInt32LE(4),n=data.length/(2*c)
 if(![1,2].includes(c)||rate<8000||rate>192000||!Number.isInteger(n)||n/rate>240||n/rate<.04)throw Error('需单声道或立体声，时长 0.04 至 240 秒')
 let x=Float32Array.from({length:n},(_,i)=>c===1?data.readInt16LE(i*2)/32768:(data.readInt16LE(i*4)+data.readInt16LE(i*4+2))/65536)
 if(rate>R)x=filterRate(filterRate(x,rate),rate)
 if(rate===R)return x
 return make(n/rate,(t)=>{const p=t*rate,j=Math.floor(p);return x[j]+((x[j+1]??x[j])-x[j])*(p-j)})
}
function filterRate(a,rate){return filter(a,10500*R/rate)}
function processAudio(a,effect){
 seed=56457
 if(effect==='Clean')return a
 if(effect==='RadioB'||effect==='RadioC')return rf(a,effect==='RadioB'?1:2).map(v=>v*.92)
 if(effect==='Broadcast'){const x=sound(a,2),s=make(dur(x)+.39);add(s,x,0,.86);add(s,x,.081,.19);add(s,x,.163,.10);add(s,x,.284,.05);return s.map(v=>clamp(v,-.96,.96))}
 if(effect==='Recorder')return sound(a,3).map(x=>x+.003*noise())
 return sound(a,0)
}
module.exports={read,processAudio,encode:a=>write('WAV',a)}

