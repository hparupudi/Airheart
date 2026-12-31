import {build} from './environment.mjs'
import {createInterface} from 'node:readline'
const [mode,graph,seed]=process.argv.slice(2)
const env=await build(mode,graph,Number(seed))
console.log(JSON.stringify({mode,seed,perturbed:env.perturbed,source:env.source}))
const lines=createInterface({input:process.stdin})
for await(const line of lines){
 const req=JSON.parse(line)
 if(req.stop)break
 const {run}=await import('./controller.mjs')
 const result=await run(env,req)
 console.log(JSON.stringify(result))
}
