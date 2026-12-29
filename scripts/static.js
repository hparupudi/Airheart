// Build only the replay's public dependency graph and pinned data files.
// A fresh directory prevents stray secrets leaking through an earlier build.
import {readFileSync as read,writeFileSync,existsSync,mkdirSync,renameSync,mkdtempSync} from 'node:fs'
import {dirname,join,normalize} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const digest=b=>createHash('sha256').update(b).digest('hex')
const dir=mkdtempSync('./.replay-'),manifest={}
function write(name,data){
 if(!/^(?:ztl\/|data\/)?[\w.-]+$/.test(name))throw Error('Unexpected path')
 mkdirSync(dirname(join(dir,name)),{recursive:true})
 writeFileSync(join(dir,name),data)
 manifest[name]=digest(data)
}
function copy(name){
 if(manifest[name])return
 const data=read('public/'+name)
 write(name,data)
 if(name.endsWith('.js'))for(const [,path] of data.toString().matchAll(/(?:from|import)\s*['"](\.[^'"]+)['"]/g))
  copy(normalize(join(dirname(name),path)))
}
for(const f of ['ztl/view.js','ztl/view.css','plex-sans.woff2','mono.woff2','airheart.png','heart.png','icons.svg','logo.svg','november.html','atlanta-redirect.js'])copy(f)
if(existsSync('public/data/map.json'))copy('data/map.json')
else write('data/map.json',JSON.stringify({us:[],lakes:[],borders:[],unavailable:true}))
for(const key of ['center-initial','center-standardized','center-context','region','coverage','hybrid','fleet','leg-evidence','initial','schedule','cadence','schedule-review','metar'])copy('ztl/'+key+'.json')
const load=k=>JSON.parse(gunzipSync(read('public/ztl/'+k+'.json')))
for(let i=0,n=load('region').flights.length;i*500<n;i++)for(const key of ['paths','reports'])copy('ztl/'+key+i+'.json')
const verified='data/fleet-luna-20261113-v1/verified.json.gz'
let saved=false
if(existsSync(verified)){
 const compressed=read(verified),hash=digest(gunzipSync(compressed)),check=load('schedule-review')
 // Only the reviewed, derived decisions and paths for this exact snapshot.
 if(hash==='bd09f60833988fdf0114384f0a1be73914aa492838016a1d9748b870fb47b504'&&hash===check.reportHash&&
    check.terminalHash===manifest['ztl/schedule.json']&&JSON.parse(gunzipSync(compressed)).sourceHash===manifest['ztl/fleet.json']){
  write('ztl/verified.json',compressed);saved=true
 }
}
write('index.html',read('public/index.html','utf8').replace('<html ','<html data-static '+(saved?'data-saved ':' ')))
write('manifest.json',JSON.stringify(manifest,null,2)+'\n')
if(existsSync('dist')){
 const previous=mkdtempSync('./.replay-')
 renameSync('dist',join(previous,'dist'))
 console.log('Previous output retained at '+previous+'/dist')
}
renameSync(dir,'dist')
console.log('Static replay',Object.keys(manifest).length,'files, saved run',saved,'manifest',manifest['manifest.json'])
