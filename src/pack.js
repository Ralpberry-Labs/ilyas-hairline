// Lossless packing for the asset files: each value is stored as the difference from its
// neighbours, low and high bytes apart, then gzipped. Meshes shrink about tenfold.
import {gunzipSync} from 'three/examples/jsm/libs/fflate.module.js';

export function delta(values, width, columns) {
  const row=width*columns, count=values.length, rows=count/row, bytes=new Uint8Array(count*2);
  let at=0;
  for(let k=0;k<width;k++)for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
    const i=y*row+x*width+k;
    const left=x?values[i-width]:0, up=y?values[i-row]:0, corner=x&&y?values[i-row-width]:0;
    const d=(values[i]-left-up+corner)<<16>>16, z=(d<<1)^(d>>15);
    bytes[at]=z;bytes[at+++count]=z>>8;
  }
  return bytes;
}

export function undelta(bytes, width, columns) {
  const count=bytes.length/2, row=width*columns, rows=count/row, values=new Int16Array(count);
  let at=0;
  for(let k=0;k<width;k++)for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
    const z=(bytes[at]|bytes[at+count]<<8)&65535, d=(z>>>1)^-(z&1), i=y*row+x*width+k;at++;
    values[i]=d+(x?values[i-width]:0)+(y?values[i-row]:0)-(x&&y?values[i-row-width]:0);
  }
  return values;
}

export async function download(source) {
  if(typeof source!=='string')return source;
  const response=await fetch(source,{signal:AbortSignal.timeout?.(60000)});
  if(!response.ok)throw new Error('Could not load '+source);
  return new Uint8Array(await response.arrayBuffer());
}
export const unzip=async source=>gunzipSync(await download(source));
export const unpackMesh=async(source,width=6,columns=448)=>undelta(await unzip(source),width,columns);
