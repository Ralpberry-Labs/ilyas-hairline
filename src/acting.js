import * as THREE from 'three';
import handBinary from './assets/hand.bin';
import handUV from './assets/hand-uv.bin';
import ilyaHand from './assets/hand-ilya.jpg';
import jeffHand from './assets/hand-jeff.jpg';
import marcHand from './assets/hand-marc.jpg';
import satyaHand from './assets/hand-satya.jpg';
import defaultPlea from './assets/plea.mp3';
import {reactionVoices, reactionLines} from './voices.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const smooth = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const point = (x,y,z) => new THREE.Vector3(x,y,z);
const sphere = new THREE.SphereGeometry(1, 24, 16);

function ellipsoid(parent, material, x, y, z, w, h, d) {
  const object = new THREE.Mesh(sphere, material);
  object.position.set(x,y,z);
  object.scale.set(w,h,d);
  parent.add(object);
  return object;
}

function buildHandGeometry() {
  const view=new DataView(handBinary.buffer,handBinary.byteOffset);
  const count=view.getUint32(0,true), indexCount=view.getUint32(4,true);
  const position=new Float32Array(3*count);
  const palmUV=new Float32Array(2*count), dorsalUV=new Float32Array(2*count);
  const uv=new DataView(handUV.buffer,handUV.byteOffset);
  for(let i=0;i<position.length;i++)position[i]=view.getInt16(8+i*2,true)/96;
  for(let i=0;i<count;i++)for(let axis=0;axis<2;axis++){
    palmUV[2*i+axis]=uv.getUint16(8*i+axis*2,true)/65535;
    dorsalUV[2*i+axis]=uv.getUint16(8*i+4+axis*2,true)/65535;
  }
  const wide=count>=65536,index=wide?new Uint32Array(indexCount):new Uint16Array(indexCount);
  for(let i=0;i<indexCount;i++) {
    const offset=8+position.length*2+i*(wide?4:2);
    index[i]=wide?view.getUint32(offset,true):view.getUint16(offset,true);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
  geometry.setAttribute('palmUV',new THREE.BufferAttribute(palmUV,2));
  geometry.setAttribute('dorsalUV',new THREE.BufferAttribute(dorsalUV,2));
  geometry.setIndex(new THREE.BufferAttribute(index,1));
  geometry.computeVertexNormals();
  return geometry;
}

const stitchedHand=buildHandGeometry();
const handPhotos=[ilyaHand,jeffHand,marcHand,satyaHand].map(source=>{
  const photo=new THREE.TextureLoader().load(source);
  photo.colorSpace=THREE.SRGBColorSpace;
  photo.flipY=false;
  photo.anisotropy=8;
  return photo;
});
const skinPhoto={value:handPhotos[0]};
// Build of each character's hands: width, length, depth.
const handSize=2.0;
const handBuild=[[1,1,1],[1.06,.98,1.08],[1.09,.97,1.12],[.96,1.01,.96]];
const fingerCurl={value:0};
const handSkin=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.62});
handSkin.onBeforeCompile=shader=>{
  shader.uniforms.skinPhoto=skinPhoto;
  shader.uniforms.fingerCurl=fingerCurl;
  shader.vertexShader=`
    attribute vec2 palmUV,dorsalUV;
    uniform float fingerCurl;
    varying vec2 frontCoords,backCoords;
    varying float surfaceSide;
  `+shader.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    frontCoords=palmUV;backCoords=dorsalUV;surfaceSide=normal.z;
    float knuckle=40.0-abs(position.x)*0.18;
    float finger=max(0.0,position.y-knuckle);
    float relaxed=1.0+0.28*smoothstep(-20.0,28.0,position.x);
    float bend=fingerCurl*relaxed*(0.12+0.0085*finger);
    transformed.y-=finger*(1.0-cos(bend));
    transformed.z+=finger*sin(bend);
  `);
  shader.fragmentShader=`
    uniform sampler2D skinPhoto;
    varying vec2 frontCoords,backCoords;
    varying float surfaceSide;
  `+shader.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    vec3 palm=texture2D(skinPhoto,frontCoords).rgb;
    vec3 back=texture2D(skinPhoto,backCoords).rgb;
    diffuseColor.rgb*=mix(back,palm,smoothstep(-.23,.34,surfaceSide));
  `);
};
const cloth=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.88,side:THREE.DoubleSide});

const capeCloth=new THREE.MeshStandardMaterial({color:0x24484e,metalness:.08,roughness:.55,side:THREE.DoubleSide});

const rings=26,sides=22,drapeRings=44,drapeSides=72;
function makeHand(parent, mirror) {
  const hand=new THREE.Group();
  hand.scale.set(mirror*handSize,handSize,handSize);
  hand.add(new THREE.Mesh(stitchedHand,handSkin));
  parent.add(hand);
  const geometry=new THREE.BufferGeometry();
  const positions=new Float32Array((rings+1)*sides*3);
  const indices=[];
  for(let ring=0;ring<rings;ring++)for(let i=0;i<sides;i++){
    const a=ring*sides+i,b=ring*sides+(i+1)%sides;
    indices.push(a,a+sides,b,b,a+sides,b+sides);
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(indices);
  const colors=new Float32Array(positions.length);
  const shirtColor=new THREE.Color(0x8298ba);
  for(let j=0;j<=rings;j++){
    const t=j/rings;
    for(let i=0;i<sides;i++){
      const fabric=shirtColor.clone();
      fabric.multiplyScalar(.89+.10*Math.sin(i*1.19+t*65));
      fabric.toArray(colors,(j*sides+i)*3);
    }
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const sleeve=new THREE.Mesh(geometry,cloth);
  sleeve.frustumCulled=false;
  parent.add(sleeve);

  // The barber cape lies over the shoulder, upper arm and elbow.
  const drapeGeometry=new THREE.BufferGeometry();
  const drapeIndex=[];
  for(let ring=0;ring<drapeRings;ring++)for(let i=0;i<drapeSides;i++){
    const a=ring*drapeSides+i,b=ring*drapeSides+(i+1)%drapeSides;
    drapeIndex.push(a,b,a+drapeSides,b,b+drapeSides,a+drapeSides);
  }
  drapeGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array((drapeRings+1)*drapeSides*3),3).setUsage(THREE.DynamicDrawUsage));
  drapeGeometry.setIndex(drapeIndex);
  const drape=new THREE.Mesh(drapeGeometry,capeCloth);
  drape.frustumCulled=false;
  parent.add(drape);
  return {hand,sleeve,drape};
}
const workingPoint=point(0,0,0);
const along=point(0,0,0);
const crossA=point(0,0,0);
const crossB=point(0,0,0);
const worldFront=point(0,0,1);

function positionDrape(geometry, shoulder, elbow, wrist, side) {
  const hem=elbow.clone().lerp(wrist,.74);
  const path=new THREE.CatmullRomCurve3([shoulder,shoulder.clone().lerp(elbow,.55).add(point(side*16,12,8)),elbow,hem],false,'centripetal');
  const position=geometry.attributes.position;
  for(let j=0;j<=drapeRings;j++){
    const t=j/drapeRings;
    path.getPoint(t,workingPoint);
    path.getTangent(t,along);
    crossA.crossVectors(along,worldFront).normalize();
    crossB.crossVectors(along,crossA).normalize();
    const radius=112-52*smooth(t/.85)+3*smooth((t-.85)/.15);
    const depth=(.35+.65*smooth(t*2.2))*(1-.55*smooth((t-.6)/.4));
    for(let i=0;i<drapeSides;i++){
      const a=i*2*Math.PI/drapeSides;
      const fold=depth*(5*Math.sin(5*a+t*5)+3*Math.sin(11*a-t*7)+1.6*Math.sin(19*a+t*3));
      // Loose cloth hangs below the arm.
      const sag=9*Math.sin(Math.PI*smooth(t))*Math.max(0,-Math.sin(a));
      const u=(radius+fold)*Math.cos(a),v=(radius*.86+fold)*Math.sin(a);
      position.setXYZ(j*drapeSides+i,workingPoint.x+u*crossA.x+v*crossB.x,
        workingPoint.y+u*crossA.y+v*crossB.y-sag,workingPoint.z+u*crossA.z+v*crossB.z);
    }
  }
  position.needsUpdate=true;
  geometry.computeVertexNormals();
}

function positionSleeve(geometry, shoulder, elbow, wrist) {
  const path=new THREE.CatmullRomCurve3([shoulder,elbow,wrist.clone().lerp(elbow,.44),wrist],false,'centripetal');
  const position=geometry.attributes.position;
  for(let j=0;j<=rings;j++){
    const t=j/rings;
    path.getPoint(t,workingPoint);
    path.getTangent(t,along);
    crossA.crossVectors(along,worldFront).normalize();
    crossB.crossVectors(along,crossA).normalize();
    const radius=39+4*(1-t)+1*Math.exp(-(((t-.39)/.21)**2));
    for(let i=0;i<sides;i++){
      const a=i*2*Math.PI/sides;
      const folds=1.6*Math.sin(t*56+3*a)*Math.exp(-(((t-.46)/.21)**2))+.9*Math.sin(7*a+t*12);
      const u=(radius+folds)*Math.cos(a), v=(radius*.79+folds)*Math.sin(a);
      position.setXYZ(j*sides+i,workingPoint.x+u*crossA.x+v*crossB.x,
        workingPoint.y+u*crossA.y+v*crossB.y,workingPoint.z+u*crossA.z+v*crossB.z);
    }
  }
  position.needsUpdate=true;
  geometry.computeVertexNormals();
}

function createTears(head, surface) {
  const drops=[], rims=[];
  const water = new THREE.MeshPhysicalMaterial({
    color:0xcbdce0, metalness:.12, roughness:.13, clearcoat:1,
    clearcoatRoughness:.08, transparent:true, opacity:.49, depthWrite:false,
  });
  const shine = new THREE.MeshBasicMaterial({
    color:0xfffcf1, transparent:true, opacity:.74, depthWrite:false,
  });
  for (const side of [-1,1]) {
    const points = Array.from({length:24},(_,i)=>{
      const t=i/23;
      return surface(side*(.27+t*.30),260-5*Math.sin(t*Math.PI)).add(point(0,0,1.6));
    });
    const rim=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),32,.64,5,false),water.clone());
    rim.visible=false;
    head.add(rim);
    rims.push(rim);
    for(let i=0;i<2;i++) {
      const bead = new THREE.Group();
      head.add(bead);
      bead.visible=false;
      ellipsoid(bead,water,0,0,0,2.65,5.1,2.12);
      ellipsoid(bead,shine,-.86,1.65,1.64,.57,1.28,.23);
      ellipsoid(bead,shine,.7,-2.15,1.38,.39,.55,.18);
      const trail = new THREE.Mesh(new THREE.BufferGeometry(),water.clone());
      trail.visible=false;
      head.add(trail);
      drops.push({side,bead,trail,progress:-1,channel:i,lastMilestone:-1});
    }
  }
  const track=(side,t,channel)=>{
    const y=262+t*163;
    return surface(side*(.49+.085*t+.020*Math.sin(t*11+channel)),y).add(point(0,0,2.3));
  };
  const lastTear=[-8,-8];
  return {
    reset() {
      lastTear.fill(-8);
      for(const d of drops){d.progress=-1;d.bead.visible=d.trail.visible=false;}
      for(const rim of rims)rim.visible=false;
    },
    update(dt, distress, time) {
      for(const rim of rims) {
        rim.visible=distress>.18;
        rim.material.opacity=clamp(distress)*.69;
      }
      for(const d of drops) {
        const newPlea=!d.channel && distress>.46 && time-lastTear[d.side===1?1:0]>3.8;
        if(d.progress<0 && (newPlea || (distress>.65 && Math.random()<dt*(d.channel?.45:1.4)))) {
          if(!d.channel)lastTear[d.side===1?1:0]=time;
          d.progress=0;d.lastMilestone=-1;
          d.trail.visible=false;d.bead.visible=true;
        }
        if(d.progress<0)continue;
        d.progress+=dt*(.31+.35*d.progress);
        const t=clamp(d.progress);
        const milestone=Math.floor(t*22);
        d.bead.position.copy(track(d.side,t,d.channel));
        d.bead.rotation.z=.07*d.side+.04*Math.sin(time*10);
        d.bead.scale.setScalar(.58+smooth(t*.85)*.69);
        if(milestone>1 && milestone!==d.lastMilestone) {
          const count=milestone+2;
          const path=new THREE.CatmullRomCurve3(Array.from({length:count},(_,i)=>track(d.side,t*i/(count-1),d.channel)));
          d.trail.geometry.dispose();
          d.trail.geometry=new THREE.TubeGeometry(path,count*2,.80,6,false);
          d.trail.material.opacity=.23+.1*distress;
          d.trail.visible=true;
          d.lastMilestone=milestone;
        }
        if(d.progress>1){
          d.bead.visible=false;
          d.trail.material.opacity=.40*(1-smooth((d.progress-1)/.33));
          if(d.progress>1.33){d.progress=-1;d.trail.visible=false;}
        }
      }
    },
  };
}

function createVoice() {
  let context, buffer, pleaBuffer, playing, muted=false, selected=0, started=-1, speech;
  const decoded=new Map();
  function loadPlea(){
    if(!context)return;
    const index=selected;
    if(!decoded.has(index)){
      const bytes=reactionVoices[index]??defaultPlea;
      decoded.set(index,context.decodeAudioData(bytes.slice().buffer).catch(()=>null));
    }
    void decoded.get(index).then(audio=>{if(index===selected)pleaBuffer=audio;});
  }
  try{muted=localStorage.getItem('ilya-muted')==='1';}catch{}
  function unlock(){
    if(muted)return;
    try {
      if(!context){
        context=new AudioContext();
        loadPlea();
      }
      if(context.state==='suspended')void context.resume().catch(()=>{});
      if(buffer)return;
      buffer=context.createBuffer(1,context.sampleRate*.39,context.sampleRate);
      const samples=buffer.getChannelData(0);
      let phase=0, noise=0;
      const filters = [[475,72,.63],[1040,120,.29],[2320,220,.13]].map(([frequency,width,gain])=>{
        const radius=Math.exp(-Math.PI*width/context.sampleRate);
        return {a:2*radius*Math.cos(2*Math.PI*frequency/context.sampleRate),b:radius*radius,drive:(1-radius)*gain,v1:0,v2:0};
      });
      for(let i=0;i<samples.length;i++){
        const t=i/context.sampleRate;
        const pitch=115-39*smooth(t/.31)+8*Math.sin(2*Math.PI*t*13)*Math.exp(-t*4);
        phase=(phase+pitch/context.sampleRate)%1;
        noise=.86*noise+.14*(Math.random()*2-1);
        const glottis=phase<.40 ? .52*Math.sin(phase*Math.PI/.40):-.1*Math.exp(-(phase-.40)*12);
        const env=smooth(t/.045)*(1-smooth((t-.19)/.20));
        let sample=glottis*.33+noise*.06;
        for(const f of filters){
          const value=(glottis+noise*.64)*f.drive+f.a*f.v1-f.b*f.v2;
          f.v2=f.v1;f.v1=value;sample+=value;
        }
        samples[i]=sample*env;
      }
    }catch{}
  }
  return {
    unlock,
    muted:()=>muted,
    character(index){
      selected=index;pleaBuffer=null;started=-1;speech=null;
      playing?.stop();loadPlea();
    },
    duration:()=>pleaBuffer?.duration ?? 2.65,
    stop(){
      playing?.stop();
      playing=null;
      speech=null;
      started=-1;
    },
    mouth(){
      if(!context || !speech || started<0)return null;
      const t=context.currentTime-started+.025;
      if(t>=speech.duration)return {open:0, round:0};
      const data=speech.getChannelData(0);
      const middle=Math.round(t*speech.sampleRate);
      const radius=Math.round(speech.sampleRate*.024);
      let energy=0, detail=0, previous=0;
      for(let i=Math.max(0,middle-radius);i<Math.min(data.length,middle+radius);i+=4){
        energy+=data[i]*data[i];
        detail+=(data[i]-previous)**2;
        previous=data[i];
      }
      const jaw=clamp((Math.sqrt(energy/(radius*.5))-.012)*7);
      const sharp=clamp(detail/Math.max(.002,energy)*1.4);
      return {open:jaw*(1-.52*sharp),round:jaw*clamp(.72-sharp*.68)};
    },
    toggle(){
      muted=!muted;
      try{localStorage.setItem('ilya-muted',muted?'1':'0');}catch{}
      if(muted)playing?.stop();
      else unlock();
      return muted;
    },
    plea(){
      if(muted || context?.state!=='running' || !pleaBuffer)return;
      if(playing)playing.stop();
      const source=context.createBufferSource();
      const level=context.createGain();
      source.buffer=pleaBuffer;level.gain.value=.91;
      speech=pleaBuffer;started=context.currentTime;
      source.connect(level).connect(context.destination);
      source.start();
      playing=source;
      source.onended=()=>{if(playing===source)playing=null;};
    },
    grunt(intensity){
      if(muted || context?.state!=='running' || !buffer || playing)return;
      const source=context.createBufferSource();
      const level=context.createGain();
      source.buffer=buffer;
      source.playbackRate.value=.89+Math.random()*.26;
      level.gain.value=.65+intensity*.68;
      source.connect(level).connect(context.destination);
      source.start();
      playing=source;
      source.onended=()=>{if(playing===source)playing=null;};
    },
  };
}

export function createActing(scene, head, surface) {
  const hands=[makeHand(scene,-1),makeHand(scene,1)];
  const tears=createTears(head,surface);
  const voice=createVoice();
  const capePose={value:new THREE.Vector3()};
  const state={x:0, duck:0, roll:0, tilt:0, yaw:0, wince:0, mouth:0, wet:0, pleading:0, round:0};
  let distress=0, time=0, age=20, last=-10, side=1, guard=0, pleaAt=-20;
  let sustained=0, lean=0, jaw=0, profile=0, cadence=1.1;
  const reactions=[
    {duck:30, sway:24, roll:.19, yaw:.15, guard:1, asymmetry:.50},
    {duck:14, sway:36, roll:.17, yaw:.36, guard:.73, asymmetry:.66},
    {duck:35, sway:19, roll:.12, yaw:.20, guard:.91, asymmetry:.25},
    {duck:18, sway:30, roll:.16, yaw:.28, guard:.84, asymmetry:.40}
  ];
  // Each arm has its own spring, so one leads, the other follows, and both settle softly.
  const arms=[0,1].map(()=>({lift:0,liftV:0,reach:0,reachV:0}));
  const springTo=(arm,key,goal,stiffness,damping,dt)=>{
    const steps=Math.max(1,Math.ceil(dt/.012)),h=dt/steps;
    for(let n=0;n<steps;n++){
      arm[key+'V']+=((goal-arm[key])*stiffness-arm[key+'V']*damping)*h;
      arm[key]+=arm[key+'V']*h;
    }
  };
  const caption=document.querySelector("#reaction-caption");
  const target=point(0,0,0), shoulder=point(0,0,0), elbow=point(0,0,0), sleeveTop=point(0,0,0), sleeveMid=point(0,0,0);
  const up=point(0,0,0);
  const threshold=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    capePose, voice, state,
    character(index){
      profile=index;voice.character(index);
      skinPhoto.value=handPhotos[index];
      hands.forEach(({hand},i)=>hand.scale.set((i?1:-1)*handSize*handBuild[index][0],handSize*handBuild[index][1],handSize*handBuild[index][2]));
    },

    reset(){
      distress=0;age=20;guard=0;sustained=0;lean=0;jaw=0;last=time;pleaAt=-20;caption.hidden=true;voice.stop();
      tears.reset();
      for(const arm of arms)arm.lift=arm.liftV=arm.reach=arm.reachV=0;
      for(const key of Object.keys(state))state[key]=0;
    },
    react(mouseX, amount, noise=true) {
      if(time-last<cadence)return;
      cadence=.94+Math.random()*.75;
      age=0;last=time;
      side=mouseX>6?-1:mouseX<-6?1:-side;
      distress=clamp(distress+.16+amount*.18);
      if(noise)voice.grunt(amount);
    },
    update(dt, active, touching, halfWidth=460) {
      time+=dt;age+=dt;
      distress=clamp(distress+(active ? .205:-.070)*dt);
      if(active && distress>.43 && time-pleaAt>9) {
        pleaAt=time;
        caption.textContent=reactionLines[profile];
        caption.hidden=false;
        voice.plea();
      }
      const speaking=time-pleaAt;
      const speechLength=voice.duration();
      if(speaking>speechLength+.2)caption.hidden=true;
      state.pleading=(speaking<speechLength ? (1-smooth((speaking-speechLength+.37)/.37))*smooth(speaking/.1):0)*Math.min(1,distress+.41);

      const pose=reactions[profile];
      const motion=threshold?.48:1;
      const impulse=smooth(age/.135)*(1-smooth((age-.18)/.94))*motion;
      const ease=(from,to,speed)=>from+(to-from)*(1-Math.exp(-speed*dt));
      sustained=ease(sustained,active?(.29+.40*distress)*motion:0,active?3.7:2.1);
      lean=ease(lean,side,active?4:2.5);
      const energy=Math.max(impulse,sustained);
      const breath=Math.sin(time*3.0+profile*.9);
      state.x=lean*(pose.sway*energy+2.7*breath*sustained);
      state.duck=pose.duck*(.55*sustained+.65*impulse)+2*breath*sustained;
      state.roll=lean*pose.roll*energy;
      state.tilt=.10*energy-.026*breath*sustained;
      state.yaw=lean*pose.yaw*energy;
      state.wince=Math.max(.94*impulse,.36*sustained+.10*distress)+(touching?.08:0);
      const speechJaw=voice.mouth();
      const mutedArticulation=state.pleading*.35*Math.max(0,Math.sin(speaking*11.3+Math.sin(speaking*6)));
      jaw=ease(jaw,speechJaw===null?mutedArticulation:speechJaw.open,19);
      state.round=ease(state.round,speechJaw?.round??.24*mutedArticulation,14);
      state.mouth=Math.max(jaw,.27*impulse+.08*sustained);
      state.wet=distress;
      const guardTarget=pose.guard*Math.max(sustained*.87,smooth((age-.10)/.28)*(1-smooth((age-.50)/.60))*motion);
      guard=ease(guard,guardTarget,guardTarget>guard?9:4);
      fingerCurl.value=.49-.36*guard+.07*Math.sin(time*7.8);
      capePose.value.set(side*(energy*.61+guard*.31),.35*guard+.59*energy,time);
      hands.forEach(({hand,sleeve,drape},i)=>{
        const s=i===0?-1:1;
        const emphasis=1-pose.asymmetry*(s===-side?.08:.38);
        const arm=arms[i], leads=s===-side;
        const goal=guardTarget*emphasis;
        // Quick to protect, slower to relax.
        const rising=goal>arm.lift;
        springTo(arm,'lift',goal,rising?(leads?150:96):30,rising?(leads?18.5:16):11,dt);
        springTo(arm,'reach',arm.lift,72,12.5,dt);
        const raise=clamp(arm.lift,0,1.06);
        const lag=clamp((arm.lift-arm.reach)*1.5,-.35,.35);
        const idle=raise*(Math.sin(time*1.7+i*2.1)+.5*Math.sin(time*2.9+i*4.4));
        hand.visible=sleeve.visible=drape.visible=raise>.024;
        if(!hand.visible)return;
        const towardTool=s===-side;
        const asking=state.pleading;
        const reach=profile===1&&towardTool?26*raise:profile===2?-11*raise:0;
        const shield=profile===3&&towardTool?30*raise:0;
        // Everything hangs from the character's own shoulder, so it moves with the body.
        // On narrow screens the arms fold in front of the chest so the hands stay in view.
        const tuck=clamp((440-halfWidth)/200);
        const forward=smooth(raise*3.4), lift=smooth(raise*1.18);
        const sway=state.x*.35, drop=-state.duck*.25;
        shoulder.set(s*318+sway,-668+26*raise+drop,-30);
        elbow.set(s*(330+(92-190*tuck)*raise)+sway,-960+285*lift+drop+4*breath*raise,20+185*forward);
        target.set(s*(338-(14+206*tuck)*raise-shield*.5*(1-tuck))+sway*1.6,-900+(545-120*tuck)*lift+drop+reach+15*asking*raise,
          60+(345+60*tuck)*forward+shield+8*breath*raise);
        target.x+=4*idle;target.y+=5*Math.sin(time*2.3+i*1.7)*raise;
        hand.position.copy(target);
        // The wrist trails the forearm, then catches up.
        hand.rotation.set(-.50+.62*raise+.9*lag+.025*idle,s*(.42-.30*raise),s*(.10*raise-.05)+s*.35*lag+.022*idle);
        if(!towardTool)hand.rotation.y+=s*.16;
        if(profile===1)hand.rotation.z-=s*.12*raise;
        if(profile===2)hand.rotation.x+=.16*raise;
        if(profile===3)hand.rotation.y-=s*.22*raise;
        up.set(0,-55*hand.scale.y,0).applyEuler(hand.rotation).add(hand.position);
        positionSleeve(sleeve.geometry,sleeveTop.lerpVectors(elbow,up,.42),sleeveMid.lerpVectors(elbow,up,.7),up);
        positionDrape(drape.geometry,shoulder,elbow,up,s);
      });
      tears.update(dt,distress,time);
    },
  };
}
