import {createHash} from 'node:crypto';
import {mkdir,readFile,mkdtemp,writeFile,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const target=fileURLToPath(new URL('../public/papergraph/pyodide/',import.meta.url));
const hashes={
 'pyodide.js':'b4cb23a53aba19c221659b9fb40a2f18281d685691dc06647fb0afd0681baf98',
 'pyodide.mjs':'04c052c815abb0bf2981fa38c2dfa58e3120ee5288c956df2b2a15e301782c5f',
 'pyodide.asm.js':'6b4c90de5b7172873f04f21884d0e9d2274e305fe32116558fe3e4fbe3618d51',
 'pyodide.asm.wasm':'a50dd1843f805a0b7c45b61037ee0d7b26dfe85efe0e18ef95a34ad24e401f5f',
 'python_stdlib.zip':'16611534726e5d8ac2bd8f926410b2dcb8d6f49aa24913463533b457a2115c16',
 'pyodide-lock.json':'9c45b916001a750f4102fc287494f3eab215909c7535c626a20db80fd6333e2c'
};
const hash=contents=>createHash('sha256').update(contents).digest('hex');
const intact=async(dir,file)=>await readFile(join(dir,file)).then(b=>hash(b)===hashes[file],()=>false);
export async function preparePapergraphRuntime(){
 const files=Object.keys(hashes);
 if((await Promise.all(files.map(file=>intact(target,file)))).every(Boolean))return;
 const folder=await mkdtemp(join(tmpdir(),'knowhow-papergraph-'));
 try{
  const response=await fetch('https://registry.npmjs.org/pyodide/-/pyodide-0.27.7.tgz',{redirect:'error',signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error('Unable to download pinned PaperGraph runtime');
  const data=Buffer.from(await response.arrayBuffer());
  if(hash(data)!=='89d5d952675eb08e11286e52c7238f1248ce71726e896db9703e73bef23dc343')throw Error('PaperGraph runtime SHA-256 mismatch');
  const archive=join(folder,'runtime.tgz');await writeFile(archive,data);
  // --force-local: on Windows, bsdtar would otherwise parse the drive letter
  // in C:\... as a remote host and fail with "Cannot connect to C:".
  execFileSync('tar',['--force-local','-xzf',archive,'-C',folder,...files.map(f=>'package/'+f)]);
  await mkdir(target,{recursive:true});
  const source=join(folder,'package');
  for(const file of files){if(!await intact(source,file))throw Error('Invalid PaperGraph runtime file: '+file);await copyFile(join(source,file),join(target,file))}
 }finally{await rm(folder,{recursive:true,force:true})}
}
await preparePapergraphRuntime();
