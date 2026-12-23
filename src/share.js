import {styles} from './groom.js';
import {beardCells} from './beard.js';

const SITE = 'https://ilyas-hairline.pages.dev/';
const COLUMNS = 64;
const ROWS = 24;

export function haircutCell(root) {
  const angle = (Math.atan2(root.x,root.z)/(2*Math.PI)+.5)%1;
  const row = Math.max(0,Math.min(ROWS-1,Math.floor((-root.y-48)*ROWS/310)));
  return row*COLUMNS+Math.floor(angle*COLUMNS);
}

const quantize=(remaining)=>remaining>.9?3:Math.max(0,Math.min(2,Math.round(remaining*3)));

function encodeCut(style, strands, character, beard) {
  const sums = new Float32Array(COLUMNS*ROWS);
  const totals = new Uint16Array(sums.length);
  for(const strand of strands) {
    sums[strand.cell]+=strand.l;
    totals[strand.cell]++;
  }
  const values = sums.map((sum,i)=>{
    if(!totals[i])return 3;
    return quantize(sum/totals[i]);
  });
  // Version 3 adds the beard grid after the scalp grid. Untouched beards keep the older format.
  const packed=[beard?3:2,style,character];
  const pack=grid=>{
    for(let i=0;i<grid.length;){
      const value=grid[i];
      let n=1;
      while(n<64 && grid[i+n]===value)n++;
      packed.push((value<<6)|(n-1));
      i+=n;
    }
  };
  pack(values);
  if(beard)pack(beard.map(quantize));
  return btoa(String.fromCharCode(...packed)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

const SAVED='hairline-last-cut';
export function loadSharedCut() {
  return decodeCut(new URLSearchParams(location.hash.slice(1)).get('cut'));
}
// The last chair, style and cut, kept in this browser so a refresh comes back to them.
export function loadSavedCut() {
  try{return decodeCut(localStorage.getItem(SAVED));}catch{return null;}
}
export function saveCut({style,strands,beard,character}) {
  try{localStorage.setItem(SAVED,encodeCut(style,strands,character,beard));}catch{}
}
function decodeCut(encoded) {
  if(!encoded || !/^[A-Za-z0-9_-]{4,3200}$/.test(encoded))return null;
  try {
    const bytes=Uint8Array.from(atob(encoded.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0));
    if(![1,2,3].includes(bytes[0]) || bytes[1]>=styles.length || (bytes[0]>=2&&bytes[2]>4))return null;
    const lengths=new Float32Array(COLUMNS*ROWS+(bytes[0]===3?beardCells:0));
    let index=0;
    for(const value of bytes.slice(bytes[0]>=2?3:2)){
      const length=(value&63)+1;
      if(index+length>lengths.length)return null;
      lengths.fill((value>>6)/3,index,index+=length);
    }
    if(index!==lengths.length)return null;
    return {
      style:bytes[1],
      lengths:lengths.slice(0,COLUMNS*ROWS),
      beard:bytes[0]===3?lengths.slice(COLUMNS*ROWS):null,
      character:bytes[0]>=2?bytes[2]:0,
    };
  }catch{return null;}
}

export function bindShare({getState, takePhoto}) {
  const nudge=document.querySelector('#share-nudge');
  const share=nudge.querySelector('#share-x');
  const message=nudge.querySelector('#share-note');
  const open=nudge.querySelector('#share-open');
  const expand=nudge.querySelector('#share-actions');
  const photo=nudge.querySelector('#share-photo');
  let timer;
  function prepare(){
    const {style,strands,beard,character,name}=getState();
    const address=new URL(SITE);
    address.hash='cut='+encodeCut(style,strands,character,beard);
    const composer=new URL('https://x.com/intent/tweet');
    composer.searchParams.set('text',`I gave ${name} a haircut. Try my ${styles[style].name.toLowerCase()} look on Ilya’s Hairline.`);
    composer.searchParams.set('url',address.toString());
    share.href=composer.toString();
  }
  share.addEventListener('click',prepare);
  open.onclick=()=>{
    expand.hidden=!expand.hidden;
    open.setAttribute('aria-expanded',String(!expand.hidden));
  };
  photo.onclick=()=>{
    photo.disabled=true;
    takePhoto().then(blob=>{
      if(!blob)throw new Error('No snapshot');
      const url=URL.createObjectURL(blob);
      const download=document.createElement('a');
      download.download='my-ilya.png';
      download.href=url;
      download.click();
      setTimeout(()=>URL.revokeObjectURL(url),10000);
      message.textContent='Snapshot saved. You can attach it in the X composer.';
    }).catch(()=>{
      message.textContent='Snapshot could not be saved. Try again.';
    }).finally(()=>{photo.disabled=false;});
  };
  nudge.querySelector('#share-hide').onclick=()=>{nudge.hidden=true;clearTimeout(timer);};
  return {
    changed(){
      clearTimeout(timer);
      timer=setTimeout(()=>{
        prepare();
        if(nudge.hidden) {
          expand.hidden=matchMedia('(max-width:960px), (max-height:650px)').matches;
          open.setAttribute('aria-expanded',String(!expand.hidden));
        }
        open.textContent='Share my '+getState().name.split(' ')[0];
        share.textContent=open.textContent+' on X';
        message.textContent='Share this cut pattern, or save an exact snapshot.';
        nudge.hidden=false;
      },600);
    },
    reset(){
      clearTimeout(timer);
      nudge.hidden=true;
    },
  };
}

export function capturePortrait(renderer,scene,camera,tools) {
  const canvas=renderer.domElement;
  // Draw the 3D frame without cursor tools and copy it before WebGL clears the buffer.
  const previous=tools.map(tool=>tool.visible);
  for(const tool of tools)tool.visible=false;
  renderer.render(scene,camera);
  const image=document.createElement('canvas');
  image.width=920;
  image.height=1080;
  const ctx=image.getContext('2d');
  const gradient=ctx.createLinearGradient(0,0,880,1080);
  gradient.addColorStop(0,'#e1eed0');
  gradient.addColorStop(1,'#87beb1');
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,image.width,image.height);
  const h=canvas.height,w=Math.min(canvas.width,h*image.width/image.height);
  const fullWidth=image.height*w/h;
  ctx.drawImage(canvas,(canvas.width-w)/2,0,w,h,(image.width-fullWidth)/2,0,fullWidth,image.height);
  ctx.fillStyle='#fff9e7';
  ctx.font='italic bold 52px Georgia';
  ctx.textAlign='center';
  ctx.fillText('Ilya’s Hairline',image.width/2,1030);
  tools.forEach((tool,i)=>{tool.visible=previous[i];});
  renderer.render(scene,camera);
  return new Promise(resolve=>image.toBlob(resolve,'image/png'));
}
