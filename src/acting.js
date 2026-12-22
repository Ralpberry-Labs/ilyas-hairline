import * as THREE from 'three';
import handBinary from './assets/hand.bin';
import handUV from './assets/hand-uv.bin';
import handPhoto from './assets/hand-texture.jpg';
import pleaBytes from './assets/plea.mp3';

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
const skinPhoto=new THREE.TextureLoader().load(handPhoto);
skinPhoto.colorSpace=THREE.SRGBColorSpace;
skinPhoto.flipY=false;
skinPhoto.anisotropy=4;
const handSkin=new THREE.MeshStandardMaterial({color:0xf5e4d9,roughness:.68});
handSkin.onBeforeCompile=shader=>{
  shader.uniforms.skinPhoto={value:skinPhoto};
  shader.vertexShader=`
    attribute vec2 palmUV,dorsalUV;
    varying vec2 frontCoords,backCoords;
    varying float surfaceSide;
  `+shader.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    frontCoords=palmUV;backCoords=dorsalUV;surfaceSide=normal.z;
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
const cloth=new THREE.MeshStandardMaterial({color:0x788eaf,roughness:.88,side:THREE.DoubleSide});
const clothEdge=new THREE.MeshStandardMaterial({color:0x94a7c4,roughness:.78});
const buttonPearl=new THREE.MeshStandardMaterial({color:0xd5d1c2,roughness:.31,metalness:.05});

const rings=26,sides=22;
function makeHand(parent, mirror) {
  const hand=new THREE.Group();
  hand.scale.x=mirror;
  hand.add(new THREE.Mesh(stitchedHand,handSkin));
  parent.add(hand);
  const cuffGeometry=new THREE.CylinderGeometry(17.5,20.5,22,28,4,true);
  cuffGeometry.translate(0,-40,0);
  const cuff=new THREE.Mesh(cuffGeometry,clothEdge);
  hand.add(cuff);
  const stitch=new THREE.Mesh(new THREE.TorusGeometry(17.8,.45,8,34),clothEdge);
  stitch.rotation.x=Math.PI/2;
  stitch.position.y=-31;
  hand.add(stitch);
  ellipsoid(hand,buttonPearl,11,-42,17,4.4,4.4,1.4);

  const geometry=new THREE.BufferGeometry();
  const positions=new Float32Array((rings+1)*sides*3);
  const indices=[];
  for(let ring=0;ring<rings;ring++)for(let i=0;i<sides;i++){
    const a=ring*sides+i,b=ring*sides+(i+1)%sides;
    indices.push(a,a+sides,b,b,a+sides,b+sides);
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(indices);
  const sleeve=new THREE.Mesh(geometry,cloth);
  sleeve.frustumCulled=false;
  parent.add(sleeve);
  return {hand,sleeve};
}
const workingPoint=point(0,0,0);
const along=point(0,0,0);
const crossA=point(0,0,0);
const crossB=point(0,0,0);
const worldFront=point(0,0,1);

function positionSleeve(geometry, shoulder, elbow, wrist) {
  const path=new THREE.CatmullRomCurve3([shoulder,elbow,wrist.clone().lerp(elbow,.44),wrist],false,'centripetal');
  const position=geometry.attributes.position;
  for(let j=0;j<=rings;j++){
    const t=j/rings;
    path.getPoint(t,workingPoint);
    path.getTangent(t,along);
    crossA.crossVectors(along,worldFront).normalize();
    crossB.crossVectors(along,crossA).normalize();
    const radius=20+14*(1-t)+4*Math.exp(-(((t-.39)/.21)**2));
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
  let context, buffer, pleaBuffer, playing, muted=false;
  try{muted=localStorage.getItem('ilya-muted')==='1';}catch{}
  function unlock(){
    if(muted)return;
    try {
      if(!context){
        context=new AudioContext();
        void context.decodeAudioData(pleaBytes.slice().buffer).then(audio=>{pleaBuffer=audio;}).catch(()=>{});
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
      source.buffer=pleaBuffer;level.gain.value=.85;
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
  const state={x:0, duck:0, roll:0, tilt:0, yaw:0, wince:0, mouth:0, wet:0, pleading:0};
  let distress=0, time=0, age=20, last=-10, side=1, guard=0, pleaAt=-20;
  const caption=document.querySelector("#reaction-caption");
  const target=point(0,0,0);
  const up=point(0,0,0);
  const threshold=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    capePose, voice, state,
    reset(){
      distress=0;age=20;guard=0;last=time;pleaAt=-20;caption.hidden=true;
      tears.reset();
      for(const key of Object.keys(state))state[key]=0;
    },
    react(mouseX, amount, noise=true) {
      if(time-last<1.02)return;
      age=0;last=time;
      side=mouseX>6?-1:mouseX<-6?1:-side;
      distress=clamp(distress+.16+amount*.18);
      if(noise)voice.grunt(amount);
    },
    update(dt, active, touching) {
      time+=dt;age+=dt;
      distress=clamp(distress+(active ? .205:-.070)*dt);
      if(active && distress>.43 && time-pleaAt>9) {
        pleaAt=time;
        caption.hidden=false;
        voice.plea();
      }
      const speaking=time-pleaAt;
      if(speaking>2.65)caption.hidden=true;
      state.pleading=(speaking<2.39 ? (1-smooth((speaking-2.02)/.37))*smooth(speaking/.1):0)*Math.min(1,distress+.41);

      const motion=threshold?.48:1;
      const flinch=(smooth(age/.095)*(1-smooth((age-.19)/.67)))*motion;
      const recover=smooth((age-.34)/.16)*(1-smooth((age-.57)/.41));
      state.x=side*(29*flinch-4*recover);
      state.duck=24*flinch+7*recover;
      state.roll=side*.22*flinch;
      state.tilt=.12*flinch-.047*recover;
      state.yaw=side*.24*flinch;
      state.wince=Math.max(.92*flinch,.22*distress)+(touching?.1:0);
      state.mouth=Math.max(
        flinch*(.37+.4*Math.sin(clamp(age/.30)*Math.PI)),
        state.pleading*(.24+.52*Math.abs(Math.sin(speaking*13.2)) )
      );
      state.wet=distress;
      const lift=smooth((age-.075)/.24)*(1-smooth((age-.44)/.46));
      guard+=(lift*motion-guard)*Math.min(1,dt*13);
      capePose.value.set(side*(flinch*.61+guard*.31),.35*guard+.59*flinch,time);
      hands.forEach(({hand,sleeve},i)=>{
        const s=i===0?-1:1;
        const emphasis=.57+.40*(s===side*-1?1:0);
        const raise=guard*emphasis;
        hand.visible=sleeve.visible=raise>.024;
        if(!hand.visible)return;
        target.set(s*(235-78*raise),-820+467*raise,135+100*raise);
        const shoulder=point(s*205,-640,18);
        const elbow=point(s*(270-9*raise),-724-44*raise,165-38*raise);
        hand.position.copy(target);
        hand.rotation.set(-.62+.72*raise,s*(.41-.22*raise),-s*(.25+.20*(1-raise)));
        up.set(0,-47,-1).applyEuler(hand.rotation).add(hand.position);
        positionSleeve(sleeve.geometry,shoulder,elbow,up);
      });
      tears.update(dt,distress,time);
    },
  };
}
