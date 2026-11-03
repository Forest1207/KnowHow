import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const lock=JSON.parse(readFileSync(new URL('./package-lock.json',import.meta.url),'utf8'));
const version=name=>lock.packages[`node_modules/${name}`]?.version;
function atLeast(actual,minimum){assert.match(actual,/^\d+\.\d+\.\d+$/);const a=actual.split('.').map(Number),b=minimum.split('.').map(Number);for(let i=0;i<3;i++){if(a[i]>b[i])return;if(a[i]<b[i])assert.fail(`${actual} is below patched ${minimum}`)}}
test('lockfile keeps Next and RSC above reviewed security floors',()=>{
 atLeast(version('next'),'16.3.8');atLeast(version('react-server-dom-webpack'),'19.2.8');
 assert.equal(version('react'),version('react-dom'));
 assert.equal(version('react'),version('react-server-dom-webpack'));
 assert.equal(version('next'),version('eslint-config-next'));
});
test('lockfile keeps reviewed image parsers and Vite above patched floors',()=>{
 atLeast(version('sharp'),'0.35.5');atLeast(version('image-size'),'2.0.3');atLeast(version('vite'),'8.0.16');
});
