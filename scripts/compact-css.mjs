import {readFileSync} from 'node:fs';

// Tests assert on CSS text; compacting first keeps them independent of formatting.
export function readCompactCss(path){
  return readFileSync(path,'utf8')
    .replace(/\/\*[\s\S]*?\*\//g,'')
    .replace(/\s+/g,' ')
    .replace(/\s*([{}:;,>()])\s*/g,'$1')
    .replace(/;}/g,'}')
    .replace(/@media\(/g,'@media(')
    .replace(/\+env/g,' + env').replace(/\)\+/g,') + ')
    .trim();
}
