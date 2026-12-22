// Version tied to this dataset, candidate set and verifier. Never store credentials.
// Stable persisted storage identifier; preserve across the Airheart rebrand.
export const cacheName='flight-lab-ZTL-20261113-v1'
export function openCache(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(cacheName,1)
  req.onupgradeneeded=()=>req.result.createObjectStore('batches',{autoIncrement:true})
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
}
export function transaction(db,write,batch){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('batches',write?'readwrite':'readonly')
  const store=tx.objectStore('batches')
  const req=write?store.add(batch):store.getAll()
  tx.oncomplete=()=>resolve(req.result)
  tx.onabort=()=>reject(tx.error)
 })
}
