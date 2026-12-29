// Keep each evidence snapshot separate from any paid checkpoints.
export function studyDirectory(name=process.env.ZTL_STUDY,legacy=false){
 if(name!=null&&!/^[a-z0-9][a-z0-9_-]{0,48}$/i.test(name))throw Error('Invalid ZTL_STUDY name')
 return new URL('../data/center-20261113-'+(legacy?'v3':'v4')+(name?'-'+name:'')+'/',import.meta.url)
}
