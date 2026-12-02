// Bound local storage waits without treating an unfinished operation as saved.
export function deadline(work,ms,message){let timer;return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms)})]).finally(()=>clearTimeout(timer))}
export function sceneChanged(previous,elements,background){return previous.elements!==elements||previous.background!==background}
