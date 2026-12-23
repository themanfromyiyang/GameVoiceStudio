import fs from 'node:fs'
let seed=1119
const rnd=()=>((seed=seed*16807%2147483647)/2147483647)
let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 220" preserveAspectRatio="xMaxYMid slice"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#513736"/><stop offset=".61" stop-color="#ff9952"/><stop offset="1" stop-color="#794b39"/></linearGradient><linearGradient id="shade"><stop stop-color="#202227"/><stop offset=".32" stop-color="#202227"/><stop offset=".68" stop-color="#202227" stop-opacity=".04"/></linearGradient><filter id="grain"><feTurbulence baseFrequency=".65" numOctaves="3" stitchTiles="stitch"/></filter></defs><path fill="url(#sky)" d="M0 0h900v220H0z"/><circle cx="651" cy="90" r="49" fill="#ffd898"/>'
for(let i=0;i<42;i++)svg+='<rect x="'+(rnd()*780+280)+'" y="'+rnd()*120+'" width="'+(15+rnd()*185)+'" height="'+(rnd()*2+.3)+'" fill="#fcc18a" opacity=".21"/>'
for(let i=0;i<4;i++){
let d='M0 130'
for(let x=0;x<=901;x+=3)d+=' L'+x+' '+(94+i*13+13*Math.sin(x/66+i*5)+8*Math.sin(x/17+i*3)+rnd()*4+Math.max(0,1-Math.abs(x-655)/128)*19).toFixed(1)
svg+='<path fill="'+['#c17650','#a05942','#783f35','#442d2b'][i]+'" d="'+d+'V178H0Z"/>'
}
svg+='<path fill="#d28053" d="M0 151H900v69H0z"/>'
for(let i=0;i<520;i++){const x=390+rnd()*525,y=151+rnd()*69;svg+='<path stroke="'+(Math.abs(x-640)<rnd()*60?'#ffcf86':'#613837')+'" opacity=".5" d="M'+Math.floor(x)+' '+Math.floor(y)+'h'+(rnd()*47).toFixed(0)+'"/>'}
svg+='<g stroke="#251f22" fill="#251f22"><path d="M570 220l92-19 32-24 46-8 29-18 98-21 33-33v123z"/><path d="M747 177L765 29l19 134m-31-42 25 22-29 24m31-5-28-22 23-20-19-15 17-14-15-14 11-9-7-10m-3 33 18 16-18 13M765 29V9M713 176L765 52l56 109" fill="none" stroke-width="1.6"/><path d="M753 60h24v4h-24zm-3 30h31v4h-31zm-43 90v-23l15-8 15 8v18zM762 32h6v15h-6z"/><path stroke-width="3" d="M753 60V48m23 12V47M750 90V76m31 14V79"/></g><circle cx="765" cy="10" r="2" fill="#ff8257"/><g stroke="#ffcf97" fill="none" opacity=".48"><path d="M737 24q-17 15 0 30m55-30q17 15 0 30M728 14q-26 23 0 50m73-50q26 23 0 50"/></g>'
for(let i=0;i<85;i++){let x=789+rnd()*115,y=170-(x-789)*.34,h=8+rnd()*(x-765)*.68;svg+='<path transform="translate('+x+' '+y+') scale('+h/100+')" fill="#211f21" d="M0 -100l9 39-4-3 9 26-7-2 11 36H2v23h-5V-4h-15l9-34-6 4 10-31-5 8z"/>'}
svg+='<path fill="#191b20" d="M0 119L352 120l28 13 41 6 16 10 57 7 43 20 12 14 72 10 59 20H0z"/><rect width="100%" height="100%" filter="url(#grain)" opacity=".105"/><path fill="url(#shade)" d="M0 0H900V220H0z"/></svg>'
fs.writeFileSync('public/coast.svg',svg)
