import {build} from 'esbuild'
import {copyFileSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
const out=process.argv.includes('--stage')?'qa/stage/':''
if(out){
 for(const file of ['public/logo.svg','public/coast.svg','public/index.html','assets/island.wav','src/local.ps1']){
  mkdirSync(dirname(out+file),{recursive:true})
  copyFileSync(file,out+file)
 }
}
await build({entryPoints:['src/ui.tsx'],bundle:true,external:['/coast.svg'],minify:true,legalComments:'external',outfile:out+'public/app.js',define:{'process.env.NODE_ENV':'"production"'}})
await build({entryPoints:['server.mts'],platform:'node',target:'node24',format:'esm',bundle:true,legalComments:'external',outfile:out+'runtime.mjs',banner:{js:'import {createRequire as makeRequire} from "node:module"; const require=makeRequire(import.meta.url);'}})

