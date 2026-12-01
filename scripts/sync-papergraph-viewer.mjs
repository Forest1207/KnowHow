import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../public/papergraph/viewer/',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
const names=['knowhow-bridge.js','app.js'],javascripts=await Promise.all(names.map(read));
const hashes=javascripts.map(js=>"'sha256-"+createHash('sha256').update(js).digest('base64')+"'");
let html=(await read('index.html')).replace("script-src 'self'; style-src 'self' 'unsafe-inline'","script-src "+hashes.join(' ')+"; style-src 'unsafe-inline'");
const styles=await read('styles.css');
html=html.replace('<link rel="stylesheet" href="styles.css">',()=>'<style>'+styles+'</style>');

for(const [i,name] of names.entries()){
 const script=javascripts[i];
 if (/<\/script/i.test(script)) throw Error('Cannot embed this script');
 html=html.replace('<script src="'+name+'"></script>',()=>'<script>'+script+'</script>');
}
await writeFile(new URL('embedded.html',root),html);
