const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const target = process.argv[2] || path.join(root, 'trailer/public');
const raw = path.join(target, 'frames');
fs.mkdirSync(raw, { recursive: true });
const source = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const insert = `
window.director = {
  start(styleNumber, modeName, angle) {
    clearTools(); next = clock + 1.05;
    change(styleNumber); select(modeName); yaw = angle;
    pivot.rotation.y = angle;
    cam.zoom = styleNumber === 3 ? .84 : (styleNumber && styleNumber !== 4 ? .885 : 1);
    pivot.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    this.step();
  },
  pose(y) { yaw = y; },
  hand(x,y,active) { mouse.set(x,y); if (grab) delta.set(x-grab.x,y-grab.y,0).clampLength(0,78); over = true; down = active; },
  pinch(x,y) { this.hand(x,y,true); press(); },
  release() { down = false; grab = null; delta.set(0,0,0); },
  step() { frame(last + 1000 / 24); },
};
function clearTools() {director.release();over=false;for(const item of debris)scene.remove(item);debris=[];lastCut=0;}`;
const captureSrc = source
  .replaceAll('requestAnimationFrame(frame)', 'void 0')
  .replace('let now=performance.now()', 'let now=clock*1000')
  .replace('base=geometry.attributes.position.array.slice()', 'base=geometry.attributes.position.array.slice();window.captureReady=true')
  .replace(/\ninit\(\)\s*$/, '\n'+insert+'\ninit()');
const bundled = require('esbuild').buildSync({
  stdin: {contents: captureSrc, resolveDir: path.join(root,'src')},
  bundle: true, write: false, loader:{'.bin':'binary','.mp3':'binary','.jpg':'dataurl'},
}).outputFiles[0].text;
let html = fs.readFileSync(path.join(root,'src/index.html'), 'utf8');
for (const [placeholder, file] of Object.entries({PHOTO:'sheet.png',MODEL:'head.bin',SCULPT:'sculpt.bin',REGISTRATION:'calibrated.bin'})) {
  html = html.replace(placeholder,fs.readFileSync(path.join(root,'src/assets',file)).toString('base64'));
}
html = html.replace('</style>', 'header,#dock,footer,.turn{display:none!important}</style>');
const temp = path.join(raw,'capture.html');
fs.writeFileSync(temp,html.replace('CODE',()=>bundled.replaceAll('</script','<\\/script')));
const plans = [
  ['intro', 0,'wig',.07,68],
  ['buzz',0,'shave',-.12,85],
  ['copper',1,'wig',.08,44],
  ['curls',2,'wig',-.03,44],
  ['punk',3,'cut',.04,78],
  ['squish',0,'touch',-.1,62],
  ['outro',0,'wig',-.14,84]
];

(async()=>{
  const browser = await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport:{width:884,height:770}});
    page.on('pageerror', e => { console.error(e); process.exitCode = 1; });
    await page.goto(pathToFileURL(temp).href);
    await page.waitForFunction(()=>window.captureReady);
    for (const [name,style,mode,angle,length] of plans) {
      await page.evaluate(([style,mode,angle])=>director.start(style,mode,angle),[style,mode,angle]);
      const dir = path.join(raw,name);fs.mkdirSync(dir,{recursive:true});
      for (let frame = 0; frame < length; frame++) {
        await page.evaluate(([name,frame,length,angle])=>{
          const t=frame/(length-1);
          const slide=(start,end)=>Math.min(1,Math.max(0,(t-start)/(end-start)));
          director.pose(angle + Math.sin(t*Math.PI)*({intro:.11,buzz:.05,copper:.53,curls:-.44,punk:.19,squish:.07,outro:.17}[name]));
          if(name==='buzz'){
            if(t<.88)director.hand(-160+300*slide(.13,.78),-140+25*Math.sin(t*3),t>.13&&t<.78);
            else director.hand(310,-160,false);
          }
          if(name==='punk'){
            if(t<.84)director.hand(-45+110*slide(.2,.72),-32-22*Math.sin(t*4),t>.2&&t<.71);
            else director.hand(302,-112,false);
          }
          if(name==='squish'){
            if(frame===11)director.pinch(86,-328);
            if(frame>11&&frame<43)director.hand(86+59*slide(.185,.4),-328+32*slide(.185,.4),true);
            if(frame>=43)director.release();
          }
          director.step();
        },[name,frame,length,angle]);
        await page.screenshot({path:path.join(dir,String(frame).padStart(4,'0')+'.jpg'),quality:93});
      }
      console.log(name,length);
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
