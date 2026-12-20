const DB_NAME='aufmass-db', STORE='projects';

function openDb() {
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new Error('IndexedDB unavailable'));return;}
    const request=indexedDB.open(DB_NAME,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:'id'});
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

async function tx(mode, action) {
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(STORE,mode);
    const request=action(transaction.objectStore(STORE));
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    transaction.oncomplete=()=>db.close();
  });
}

export async function listProjects(){try{return await tx('readonly',store=>store.getAll());}catch{return [];}}
export async function saveProject(project){try{await tx('readwrite',store=>store.put(project));return true;}catch{return false;}}
export async function deleteProject(id){try{await tx('readwrite',store=>store.delete(id));return true;}catch{return false;}}
export async function requestPersistentStorage(){try{if(navigator.storage?.persist)return await navigator.storage.persist();}catch{}return false;}
