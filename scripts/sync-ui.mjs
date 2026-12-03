import {renderPublicPage} from './public-page.mjs';
import {buildWhiteboard} from './build-whiteboard.mjs';
import './prepare-papergraph-runtime.mjs';
import './sync-papergraph.mjs';
import './sync-papergraph-viewer.mjs';
import {build} from 'esbuild';
import {readFile,writeFile,copyFile,mkdir,cp,readdir,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const whiteboard=await buildWhiteboard();
const source='ui/';
await build({entryPoints:['ui/features/papergraph/index.mjs'],outfile:'public/papergraph/reader.mjs',bundle:true,format:'esm',target:['es2022'],jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
// Hash the shared dependency first so any geometry change also versions app.js.
const shapes=await readFile('lib/canvas-shapes.mjs');
const shapesAsset='canvas-shapes.'+createHash('sha256').update(shapes).digest('hex').slice(0,16)+'.mjs';
const geometry=await readFile('lib/canvas-geometry.mjs');
const geometryAsset='canvas-geometry.'+createHash('sha256').update(geometry).digest('hex').slice(0,16)+'.mjs';
const projectModel=await readFile('lib/research-projects.mjs');
const projectAsset='research-projects.'+createHash('sha256').update(projectModel).digest('hex').slice(0,16)+'.mjs';
const quoteSource=await readFile(source+'pdf-quote.mjs');
const quoteAsset='pdf-quote.'+createHash('sha256').update(quoteSource).digest('hex').slice(0,16)+'.mjs';
const graphVersion=createHash('sha256').update(await readFile('public/papergraph/reader.mjs')).digest('hex').slice(0,16);
const readerBundle=await build({plugins:[{name:'reader-assets',setup(builder){builder.onResolve({filter:/^\/papergraph\/reader\.mjs$/},()=>({path:'/papergraph/reader.mjs?v='+graphVersion,external:true}))}}],entryPoints:[source+'attachment-preview.mjs'],bundle:true,format:'esm',target:['es2022'],jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},write:false,external:['/pdfjs/*','/papergraph/*']});
const readerPreview=readerBundle.outputFiles[0].text;
const readerVersion=createHash('sha256').update(readerPreview).digest('hex').slice(0,16);
const motionVersion=createHash('sha256').update(await readFile('public/page-motion.mjs')).digest('hex').slice(0,16);
// Real ESM entry points replace source concatenation and regex import rewrites.
const appDir='public/workbench';
await mkdir(appDir,{recursive:true});
const bundled=await build({
 entryPoints:['ui/main.js'],outdir:appDir,bundle:true,format:'esm',splitting:true,minify:true,
 target:['es2022'],jsx:'automatic',metafile:true,
 entryNames:'app-[hash]',chunkNames:'[name]-[hash]',assetNames:'[name]-[hash]',
 plugins:[{name:'workbench-assets',setup(builder){
  builder.onResolve({filter:/^(?:\.\/)?(?:research-projects|canvas-shapes|canvas-geometry)\.mjs$/},args=>({path:path.resolve('lib',path.basename(args.path))}));
  builder.onResolve({filter:/^\/attachment-preview\.mjs$/},()=>({path:'/attachment-preview.mjs?v='+readerVersion,external:true}));
  builder.onResolve({filter:/^\/page-motion\.mjs$/},()=>({path:'/page-motion.mjs?v='+motionVersion,external:true}));
  builder.onResolve({filter:/^__WHITEBOARD_JS__$/},()=>({path:whiteboard.js,external:true}));
 }}],external:['/page-motion.mjs*','/attachment-preview.mjs*','/whiteboard/*'],
 define:{'process.env.NODE_ENV':'"production"','__WHITEBOARD_CSS__':JSON.stringify(whiteboard.css)},
});
const entry=Object.entries(bundled.metafile.outputs).find(([,value])=>value.entryPoint==='ui/main.js');
const appAsset=entry[0].replace(/^public\//,'');
const liveOutputs=new Set(Object.keys(bundled.metafile.outputs).map(file=>path.basename(file)));
for(const file of await readdir(appDir))if(!liveOutputs.has(file))await unlink(appDir+'/'+file);
await writeFile('public/app.js',"import '/"+appAsset+"';\n");
await writeFile('public/'+projectAsset,projectModel);
await writeFile('public/research-projects.mjs',projectModel);
await writeFile('public/'+shapesAsset,shapes);
await writeFile('public/canvas-shapes.mjs',shapes);
await writeFile('public/'+geometryAsset,geometry);
await writeFile('public/canvas-geometry.mjs',geometry);
await build({entryPoints:['ui/style.css'],outfile:'public/style.css',bundle:true,minify:true,external:['/fonts/*']});
await build({entryPoints:['ui/login.css'],outfile:'public/login.css',bundle:true,minify:true,external:['/fonts/*']});
await build({entryPoints:['ui/login.js'],outfile:'public/login.js',bundle:true,format:'iife',target:['es2022'],minify:true});
await build({entryPoints:['ui/knowhow-brand.css'],outfile:'public/knowhow-brand.css',bundle:true,minify:true});
const brandVersion='?v='+createHash('sha256').update(await readFile('public/knowhow-brand.css')).digest('hex').slice(0,8);
const brandTemplate=html=>html.replace('href="/knowhow-brand.css"','href="/knowhow-brand.css'+brandVersion+'"');
const template=brandTemplate(await readFile(source+'index.html','utf8'));
if(!template.includes('<script type="module" src="main.js"></script>'))throw new Error('Missing main.js template reference');
const version=async file=>'?v='+createHash('sha256').update(await readFile(['style.css','login.css','login.js'].includes(file)?'public/'+file:source+file)).digest('hex').slice(0,8);
let html=template.replace('<script type="module" src="main.js"></script>','<script type="module" src="'+appAsset+'"></script>');
for(const file of ['style.css','attachment-reader.css','appearance.css']){const suffix=await version(file);if(!html.includes('href="'+file+'"'))throw new Error('Missing '+file+' template reference');html=html.replace('href="'+file+'"','href="'+file+suffix+'"')}
let loginHtml=brandTemplate(await readFile(source+'login.html','utf8'));
loginHtml=loginHtml.replace(/href="(\/?login\.css)"/,'href="$1'+await version('login.css')+'"');
loginHtml=loginHtml.replace('src="/login.js"','src="/login.js'+await version('login.js')+'"');
await writeFile('lib/ui.ts','export const html = '+JSON.stringify(html)+';\n');
await writeFile('lib/login-ui.ts','export const loginHtml = '+JSON.stringify(loginHtml)+';\n');
for(const file of ['appearance.js','appearance.css']) await copyFile(source+file,'public/'+file);

await writeFile('public/attachment-preview.mjs',readerPreview);
await writeFile('public/'+quoteAsset,quoteSource);
await copyFile('ui/attachment-reader.css','public/attachment-reader.css');
await mkdir('public/pdfjs',{recursive:true});
for(const file of ['pdf.mjs','pdf.worker.mjs'])await copyFile('node_modules/pdfjs-dist/build/'+file,'public/pdfjs/'+file);
for(const folder of ['cmaps','standard_fonts'])await cp('node_modules/pdfjs-dist/'+folder,'public/pdfjs/'+folder,{recursive:true});
await copyFile('node_modules/pdfjs-dist/LICENSE','public/pdfjs/LICENSE');
await mkdir('public/pdfjs/decoders',{recursive:true});
for(const file of ['openjpeg_nowasm_fallback.js','jbig2_nowasm_fallback.js','LICENSE_OPENJPEG','LICENSE_PDFJS_OPENJPEG','LICENSE_JBIG2','LICENSE_PDFJS_JBIG2'])await copyFile('node_modules/pdfjs-dist/wasm/'+file,'public/pdfjs/decoders/'+file);

await writeFile('lib/home-ui.ts','export const homeHtml = '+JSON.stringify(brandTemplate(renderPublicPage(await readFile('ui/home.html','utf8'),process.env.KNOWHOW_PUBLIC_ORIGIN)))+';\n');

for(const file of await readdir('public'))if(/^app\.[a-f0-9]{16}\.js$/.test(file)&&file!==appAsset)await unlink('public/'+file);

for(const file of await readdir('public'))if(/^canvas-shapes\.[a-f0-9]{16}\.mjs$/.test(file)&&file!==shapesAsset)await unlink('public/'+file);

for(const file of await readdir('public'))if(/^canvas-geometry\.[a-f0-9]{16}\.mjs$/.test(file)&&file!==geometryAsset)await unlink('public/'+file);

for(const file of await readdir('public'))if(/^research-projects\.[a-f0-9]{16}\.mjs$/.test(file)&&file!==projectAsset)await unlink('public/'+file);
