// Server-side signature and dimensions checks; no rendering or network access.
export const MAX_BYTES=20*1024*1024, MAX_PIXELS=16*1024*1024;
export function inspect(bytes,name){
 if(!bytes.length||bytes.length>MAX_BYTES)throw Error('附件为空或超过 20 MB');
 const ext=(name||'').split('.').pop().toLowerCase(),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const ascii=(start,n)=>String.fromCharCode(...bytes.subarray(start,start+n));
 if(ext==='pdf'&&/^%PDF-[12]\.\d/.test(ascii(0,8)))return {type:'pdf'};
 let width,height,type;
 if(ext==='png'&&bytes.length>=33&&bytes.slice(0,8).every((b,i)=>b===[137,80,78,71,13,10,26,10][i])&&v.getUint32(8)===13&&ascii(12,4)==='IHDR'){
  width=v.getUint32(16);height=v.getUint32(20);type='image/png';
 }else if(['jpg','jpeg'].includes(ext)&&bytes[0]===255&&bytes[1]===216){
  let p=2;
  while(p+4<=bytes.length){
   if(bytes[p++]!==255)break;while(bytes[p]===255)p++;
   const marker=bytes[p++];if(marker===217||marker===218||p+2>bytes.length)break;
   const size=v.getUint16(p);if(size<2||p+size>bytes.length)break;
   if([192,193,194].includes(marker)&&size>=8){height=v.getUint16(p+3);width=v.getUint16(p+5);type='image/jpeg';break}p+=size;
  }
 }
 if(!type)throw Error('仅支持有效的 PDF、PNG 和 JPEG 附件');
 if(!width||!height||width>16384||height>16384||width*height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');
 return {type,width,height};
}
