import {build} from 'esbuild';
import {mkdir,cp,copyFile,readFile,writeFile,rm} from 'node:fs/promises';

// Browser-only island: keep Excalidraw out of the React RSC/server graph.
// Two narrow, version-checked compatibility changes keep our strict CSP:
// local fonts only; SVG embeds the selected WOFF2 ranges without the optional
// upstream WASM glyph-subsetter (which requires eval). Drawing is unmodified.
async function cspCompatibleSource(path){
 let source=await readFile(path,'utf8');
 source=source.replace(/return (\w+)\.push\(new URL\((\w+),\w+\.ASSETS_FALLBACK_URL\)\),\1/g,'return $1');
 if(path.endsWith('/chunk-K2UTITRG.js')){
  const start=source.indexOf('qd=async(e,t)=>{let{Commands:'),end=source.indexOf('},pa=null',start);
  if(start<0||end<start)throw Error('Excalidraw font adapter no longer matches 0.18.1; review before upgrading');
  source=source.slice(0,start)+`qd=async(e)=>{const bytes=new Uint8Array(e);let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text)`+source.slice(end);
 }
 return {contents:source,loader:'js'};
}
export async function buildWhiteboard(){
 const pkg=JSON.parse(await readFile('node_modules/@excalidraw/excalidraw/package.json','utf8'));
 if(pkg.version!=='0.18.1')throw Error('Review font adapter before upgrading Excalidraw');
 const dir='public/whiteboard';await rm(dir,{recursive:true,force:true});await mkdir(dir,{recursive:true});
 const result=await build({
  entryPoints:['ui/whiteboard/entry.jsx'],outdir:dir,
  banner:{js:"window.EXCALIDRAW_ASSET_PATH='/whiteboard/';"},
  bundle:true,conditions:['production'],format:'esm',splitting:true,minify:true,metafile:true,
  entryNames:'editor-[hash]',chunkNames:'chunk-[hash]',assetNames:'asset-[hash]',
  define:{'process.env.NODE_ENV':'"production"'},loader:{'.woff2':'file'},target:['es2022'],
  plugins:[{name:'local-fonts-strict-csp',setup(b){b.onLoad({filter:/excalidraw\/dist\/prod\/.*\.js$/},args=>cspCompatibleSource(args.path))}}]
 });
 await cp('node_modules/@excalidraw/excalidraw/dist/prod/fonts',dir+'/fonts',{recursive:true});
 await copyFile('licenses/Excalidraw-MIT.txt',dir+'/LICENSE-Excalidraw');
 await copyFile('licenses/Excalidraw-fonts.txt',dir+'/LICENSE-fonts');
 const entry=Object.entries(result.metafile.outputs).find(([,v])=>v.entryPoint==='ui/whiteboard/entry.jsx');
 const manifest={js:'/'+entry[0].replace(/^public\//,''),css:'/'+entry[1].cssBundle.replace(/^public\//,'')};
 await writeFile(dir+'/manifest.json',JSON.stringify(manifest));return manifest;
}
