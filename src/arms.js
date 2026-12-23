// The character's own arms: jointed photo-skinned hands, shirt sleeves and the cape over them.
// Everything is posed in "outward" space (x grows away from the head) and mirrored per side.
import * as THREE from 'three';
import {unzip} from './pack.js';
import handPack from './assets/hand.bin';
import ilyaHand from './assets/hand-ilya.jpg';
import jeffHand from './assets/hand-jeff.jpg';
import marcHand from './assets/hand-marc.jpg';
import satyaHand from './assets/hand-satya.jpg';
import marquesHand from './assets/hand-marques.jpg';

const handBinary=await unzip(handPack);

const {sin,cos,abs,floor,min,max,exp,sqrt,PI,random}=Math;
const clamp=(v,a=0,b=1)=>min(b,max(a,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
const vec=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);

// ------------------------------------------------------------------ hand mesh and joints
const rig=(()=>{
  const bytes=handBinary.slice().buffer,view=new DataView(bytes);
  const [vertices,indices,joints,digits]=[0,4,8,12].map(o=>view.getUint32(o,true));
  let at=16;
  const bones=[],tips=[];
  for(let i=0;i<joints;i++,at+=32){
    const f=new Float32Array(bytes,at,8);
    bones.push({parent:f[0],head:vec(f[1],f[2],f[3]),frame:new THREE.Quaternion(f[4],f[5],f[6],f[7]).normalize()});
  }
  for(let i=0;i<digits;i++,at+=12)tips.push(vec(...new Float32Array(bytes,at,3)));
  const position=Float32Array.from(new Int16Array(bytes,at,vertices*3),v=>v/160);at+=vertices*6;
  const photoUV=new Uint16Array(bytes,at,vertices*4);at+=vertices*8;
  const index=new Uint16Array(bytes,at,indices);at+=indices*2;
  const skinIndex=new Uint8Array(bytes,at,vertices*4);at+=vertices*4;
  const skinWeight=new Uint8Array(bytes,at,vertices*4);at+=vertices*4;
  const palmSide=new Int8Array(bytes,at,vertices);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
  geometry.setAttribute('photoUV',new THREE.BufferAttribute(photoUV,4,true));
  geometry.setAttribute('skinIndex',new THREE.BufferAttribute(skinIndex,4));
  geometry.setAttribute('skinWeight',new THREE.BufferAttribute(skinWeight,4,true));
  // Which way the skin faces at rest, and which finger segment it belongs to.
  const place=new Float32Array(vertices*2);
  for(let i=0;i<vertices;i++){place[2*i]=palmSide[i]/127;place[2*i+1]=skinIndex[4*i];}
  geometry.setAttribute('place',new THREE.BufferAttribute(place,2));
  geometry.setIndex(new THREE.BufferAttribute(index,1));
  geometry.computeVertexNormals();
  return {geometry,bones,tips};
})();
// Bones: 0 forearm, 1 hand, 2-4 thumb, then per finger: palm bone, knuckle, middle joint, end joint.
const PHALANX=[2,3,4,6,7,8,10,11,12,14,15,16,18,19,20];
const handScale=1.5;

const photos=[];
function handPhoto(index){
  if(photos[index])return photos[index];
  const photo=photos[index]=new THREE.TextureLoader().load([ilyaHand,jeffHand,marcHand,satyaHand,marquesHand][index]);
  photo.colorSpace=THREE.SRGBColorSpace;
  photo.flipY=false;
  photo.anisotropy=8;
  return photo;
}
const skinPhoto={value:handPhoto(0)};

const photoNormal=`
  // Fine relief from the photo itself, so creases and cloth catch the light.
  float photoTone(vec2 uv){return sqrt(dot(texture2D(skinPhoto,uv,.8).rgb,vec3(.35,.5,.15)));}
  vec2 photoSlope(vec2 uv){
    float here=photoTone(uv);
    return clamp(vec2(photoTone(uv+dFdx(uv)),photoTone(uv+dFdy(uv)))-here,-.06,.06);
  }
  vec3 relief(vec3 n,vec3 eye,vec2 slope,float strength){
    vec3 dx=dFdx(eye),dy=dFdy(eye);
    vec3 r1=cross(dy,n),r2=cross(n,dx);
    float det=dot(dx,r1);
    return normalize(abs(det)*n-strength*sign(det)*(slope.x*r1+slope.y*r2));
  }`;

function skinMaterial(shade) {
  const material=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.56,specularIntensity:.62,transparent:true});
  material.customProgramCacheKey=()=>'hand-skin';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{skinPhoto,shade});
    shader.vertexShader=`
      attribute vec4 photoUV;attribute vec2 place;
      uniform vec4 shade[17];
      varying vec4 photoAt;varying float palmward,open;
    `+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      photoAt=photoUV;palmward=place.x;
      // Soft shade where fingers, palm and each other's skin come close.
      vec3 at=(modelMatrix*vec4(transformed,1.)).xyz;
      vec3 out_=normalize(mat3(modelMatrix)*objectNormal);
      float covered=0.;
      for(int i=0;i<17;i++){
        if(abs(shade[i].w)<.01)continue;
        float bone=i<3?float(i+2):i<15?float(6+(i-3)+(i-3)/3):-9.;
        if(abs(bone-place.y)<1.5)continue;
        if(i>14&&place.y<2.&&i==15)continue;
        vec3 to=shade[i].xyz-at;float d=length(to),r=shade[i].w;
        covered+=clamp(dot(out_,to/d)+.12,0.,1.)*min(1.,r*r/(d*d))*smoothstep(3.6*r,1.2*r,d);
      }
      open=exp(-.85*covered);
    `);
    shader.fragmentShader=`
      uniform sampler2D skinPhoto;
      varying vec4 photoAt;varying float palmward,open;
      ${photoNormal}
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 palmSkin=texture2D(skinPhoto,photoAt.xy).rgb,backSkin=texture2D(skinPhoto,photoAt.zw).rgb;
      float palmMix=smoothstep(-.42,.36,palmward);
      vec3 skin=mix(backSkin,palmSkin,palmMix);
      diffuseColor.rgb*=pow(skin,vec3(.93,.9,.88))*1.07;
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=relief(normal,-vViewPosition,mix(photoSlope(photoAt.zw),photoSlope(photoAt.xy),palmMix),2.6);
    `).replace('#include <opaque_fragment>',`
      // Blood-warm shade: occluded skin turns red before it turns dark, and thin edges glow.
      vec3 dim=pow(vec3(open),vec3(.72,1.12,1.22));
      outgoingLight*=dim;
      float edge=1.-abs(dot(normalize(vViewPosition),normal));
      outgoingLight+=diffuseColor.rgb*vec3(.16,.035,.018)*edge*edge*open;
      #include <opaque_fragment>
    `);
  };
  return material;
}

// ------------------------------------------------------------------ cloth
const WIDE=877,TALL=708;
const cuffRings=9,rings=44,sides=40;
const shirt=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.86,side:THREE.DoubleSide,transparent:true,vertexColors:true});
shirt.onBeforeCompile=shader=>{
  shader.uniforms.skinPhoto=skinPhoto;
  shader.vertexShader='attribute vec4 cuffUV;attribute vec3 weave;varying vec4 cuffAt;varying vec3 weaveAt;\n'+
    shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncuffAt=cuffUV;weaveAt=weave;');
  shader.fragmentShader=`uniform sampler2D skinPhoto;varying vec4 cuffAt;varying vec3 weaveAt;
    ${photoNormal}
  `+shader.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    vec3 cuff=mix(texture2D(skinPhoto,cuffAt.zw).rgb,texture2D(skinPhoto,cuffAt.xy).rgb,smoothstep(-.2,.2,weaveAt.z));
    // The rest of the sleeve repeats a flat patch of the same photographed cloth.
    vec2 tile=abs(fract(weaveAt.xy*.5)*2.-1.);
    vec3 plain=texture2D(skinPhoto,(vec2(632.,612.)+tile*vec2(126.,58.))/vec2(${WIDE}.,${TALL}.)).rgb;
    vec3 fabric=weaveAt.y<0.?cuff:plain;
    if(!gl_FrontFacing)fabric*=.42;
    diffuseColor.rgb*=fabric;
  `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    normal=relief(normal,-vViewPosition,photoSlope(cuffAt.xy)*step(weaveAt.y,0.)*step(0.,weaveAt.z),1.6);
  `);
};
const capeCloth=new THREE.MeshStandardMaterial({color:0x14343a,metalness:.12,roughness:.56,side:THREE.DoubleSide,transparent:true,vertexColors:true});
capeCloth.onBeforeCompile=shader=>{
  // Shade inside the hem.
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>','if(!gl_FrontFacing)outgoingLight*=.22;\n#include <opaque_fragment>');
};
const drapeRings=40,drapeSides=64;

function tube(ringCount,sideCount,material) {
  const geometry=new THREE.BufferGeometry(),index=[],count=(ringCount+1)*sideCount;
  for(let j=0;j<ringCount;j++)for(let i=0;i<sideCount;i++){
    const a=j*sideCount+i,b=j*sideCount+(i+1)%sideCount;
    index.push(a,a+sideCount,b,b,a+sideCount,b+sideCount);
  }
  for(const name of ['position','normal','color'])
    geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(count*3).fill(name==='color'?1:0),3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  const mesh=new THREE.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=11;
  return mesh;
}
// Fixed creases, so cloth keeps its own folds while the arm moves.
const ripple=(a,t,seed)=>{
  const q=sin(2*a+t*9+seed)+.7*sin(3*a-t*15+seed*2.3)+.5*sin(5*a+t*23+seed*.7);
  return 1-2*abs(.5*q/(1+.35*abs(q)));
};

const cuffTop=[[[.0,592],[.3,612],[.55,620],[.8,614],[1,594]],[[0,606],[.2,599],[.5,597],[.8,599],[1,606]]];
const lookup=(table,x)=>{
  let k=1;while(k<table.length-1&&table[k][0]<x)k++;
  const [a,p]=table[k-1],[b,q]=table[k];
  return mix(p,q,clamp((x-a)/(b-a)));
};

function makeSleeve() {
  const mesh=tube(rings,sides,shirt),count=(rings+1)*sides;
  const cuffUV=new Float32Array(count*4),weave=new Float32Array(count*3);
  for(let j=0;j<=rings;j++)for(let i=0;i<sides;i++){
    const k=j*sides+i,a=i*2*PI/sides,facing=sin(a),t=clamp((j-1)/(cuffRings-1));
    // Unroll each half of the cuff over its photo. cos(a) points outwards, towards the little finger.
    const q=.5*cos(a)+.5*Math.asin(cos(a))*2/PI;
    const u=.5-.485*q,v=.5+.485*q;
    const palmTop=lookup(cuffTop[0],u)+13,backTop=lookup(cuffTop[1],v)+7;
    cuffUV.set([(mix(mix(148,311,u),mix(139,317,u),t)-65)/WIDE,(mix(palmTop,713,t)-12)/TALL,
      (mix(mix(677,845,v),mix(666,850,v),t)-65)/WIDE,(mix(backTop,708,t)-12)/TALL],k*4);
    weave.set([i<=sides/2?i*4/sides:(sides-i)*4/sides,(j-cuffRings-.5)*.16,facing],k*3);
  }
  mesh.geometry.setAttribute('cuffUV',new THREE.BufferAttribute(cuffUV,4));
  mesh.geometry.setAttribute('weave',new THREE.BufferAttribute(weave,3));
  return mesh;
}

// ------------------------------------------------------------------ soft shadow on face and cape
// Drawn behind everything with a reversed depth test, so it only lands where the character is.
const SHADOWS=16;
function makeShadow() {
  const uniforms={limb:{value:Array.from({length:SHADOWS},()=>new THREE.Vector4())},girth:{value:new Float32Array(SHADOWS)},
    softness:{value:46},strength:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthFunc:THREE.GreaterDepth,
    vertexShader:'varying vec2 at;void main(){vec4 p=modelMatrix*vec4(position,1.);at=p.xy;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`uniform vec4 limb[${SHADOWS}];uniform float girth[${SHADOWS}],softness,strength;varying vec2 at;
      void main(){
        float shade=0.;
        for(int i=0;i<${SHADOWS};i++){
          vec2 a=limb[i].xy,b=limb[i].zw-a,p=at-a;
          float d=length(p-b*clamp(dot(p,b)/max(dot(b,b),1.),0.,1.));
          float s=1.-smoothstep(girth[i]-softness*.55,girth[i]+softness,d);
          shade=shade+s*s*(1.-shade)*.72;
        }
        gl_FragColor=vec4(.10,.035,.03,strength*shade);
      }`});
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  mesh.renderOrder=10;
  mesh.frustumCulled=false;
  return {mesh,uniforms};
}

// ------------------------------------------------------------------ poses
// at: wrist; f: where the fingers point; n: where the palm faces; bend: per finger [knuckle, middle joint] in degrees,
// index to little finger; fan: finger spread; thumb: [swing in, knuckle, end joint]; pole: which way the elbow hangs.
const pose=(at,f,n,bend,fan,thumb,pole=[.55,-1,-.05])=>({at,f,n,bend:bend.flat(),fan,thumb,pole});
export const poses={
  rest:  pose([330,-1190,390],[-.1,.95,.3],[-.55,-.1,.8],[[18,30],[22,34],[27,38],[32,40]],-.1,[14,14,16]),
  stop:  pose([336,-402,330],[-.10,.97,.16],[-.26,-.12,.95],[[3,12],[6,16],[10,20],[9,23]],.32,[12,16,16]),
  tense: pose([345,-318,340],[-.03,.98,.06],[-.32,-.02,.94],[[-10,10],[-7,8],[-6,11],[-10,16]],.75,[-6,4,4]),
  push:  pose([318,-352,390],[-.42,.86,.18],[-.52,-.12,.84],[[2,16],[10,24],[17,31],[20,36]],.3,[12,14,18]),
  plead: pose([286,-548,370],[-.30,.80,.48],[-.42,-.42,.80],[[22,30],[30,37],[36,42],[38,46]],.05,[18,20,24]),
  crown: pose([262,-232,150],[-.62,.78,-.12],[-.76,-.55,-.34],[[20,24],[23,27],[24,30],[22,33]],.35,[14,14,18],[.9,-.75,.15]),
  temple:pose([268,-356,215],[-.36,.93,-.10],[-.90,-.33,-.12],[[14,24],[17,28],[21,31],[26,34]],.05,[14,14,18],[.75,-1,.1]),
  shield:pose([232,-104,255],[-.88,.42,.14],[-.20,-.16,.96],[[6,20],[10,24],[15,28],[18,32]],.20,[16,16,20],[1,-.55,.1]),
  collar:pose([232,-618,330],[-.52,.84,.06],[-.72,-.36,-.58],[[52,58],[58,62],[62,64],[64,62]],-.15,[26,24,34]),
  wag:   pose([330,-400,340],[-.05,.99,.10],[-.42,-.04,.90],[[2,8],[62,78],[68,80],[70,76]],-.1,[34,30,36]),
};
// How each person refuses. `beats` are [hand nearest the tool, other hand, how often].
const people=[
  // Ilya: protects the hairline, anxious and restless.
  {beats:[['crown','stop',3],['stop','temple',3],['shield','plead',2],['temple','plead',2],['push','crown',2],['stop','collar',1]],
    tempo:1,hold:[1.1,2.3],shake:1,flinch:1,raise:1},
  // Jeff: pushes the tool away, the other hand stays low and loose.
  {beats:[['push','plead',4],['push','stop',2],['wag','collar',2],['stop','plead',2],['shield','push',1]],
    tempo:1.18,hold:[1.3,2.6],shake:.45,flinch:.75,raise:.92},
  // Marc: big, both hands up, slow heavy arms.
  {beats:[['stop','push',3],['shield','stop',3],['push','plead',2],['crown','stop',2],['stop','temple',1]],
    tempo:.84,hold:[1.2,2.4],shake:.6,flinch:1.15,raise:1},
  // Satya: courteous, reasons with open hands before he shields.
  {beats:[['plead','stop',3],['stop','plead',3],['temple','plead',2],['push','collar',1],['push','stop',1]],
    tempo:.92,hold:[1.5,2.9],shake:.4,flinch:.7,raise:.95},
  // Marques: lost a bet, so he mostly accepts it, then guards the top at the last second.
  {beats:[['plead','collar',3],['stop','plead',2],['crown','plead',2],['shield','stop',1],['push','plead',1]],
    tempo:1.05,hold:[1.3,2.5],shake:.5,flinch:.85,raise:.9},
];
const build=[[1,1,1],[1.05,.99,1.07],[1.07,.98,1.09],[.96,1.01,.96],[1.03,1.02,1.03]];

// Smooth wandering that never repeats.
const table=Float32Array.from({length:256},()=>random()*2-1);
const wander=(t,seed)=>{
  const p=t+seed*37.17,k=Math.floor(p),f=p-k,u=f*f*f*(f*(f*6-15)+10);
  return mix(table[k&255],table[(k+1)&255],u);
};
class Spring {
  constructor(size){this.x=new Float32Array(size);this.v=new Float32Array(size);}
  step(goal,stiffness,ratio,dt,from=0,to=this.x.length){
    const steps=max(1,Math.ceil(dt/.009)),h=dt/steps,damp=2*ratio*sqrt(stiffness);
    for(let i=from;i<to;i++)for(let n=0;n<steps;n++){
      this.v[i]+=((goal[i-from]-this.x[i])*stiffness-this.v[i]*damp)*h;
      this.x[i]+=this.v[i]*h;
    }
  }
  set(goal,from=0){for(let i=0;i<goal.length;i++){this.x[i+from]=goal[i];this.v[i+from]=0;}}
}

const shoulder=vec(),elbow=vec(),wrist=vec(),dir=vec(),pole=vec(),fingersTo=vec(),palmTo=vec(),side=vec(),p=vec(),q=vec(),r=vec();
const basis=new THREE.Matrix4(),turnA=new THREE.Quaternion(),turnB=new THREE.Quaternion(),euler=new THREE.Euler();
const toward=vec();
// Mesh axes: fingers +y, palm +z, thumb -x.
const orient=(out,fingers,palm)=>{
  p.copy(fingers).normalize();
  q.copy(palm).addScaledVector(p,-palm.dot(p)).normalize();
  r.crossVectors(p,q);
  return out.setFromRotationMatrix(basis.makeBasis(r,p,q));
};

function makeArm(scene,mirror) {
  const group=new THREE.Group();
  group.scale.x=mirror;
  scene.add(group);
  const shade={value:Array.from({length:17},()=>new THREE.Vector4())};
  const holder=new THREE.Group();
  group.add(holder);
  const hand=new THREE.SkinnedMesh(rig.geometry,skinMaterial(shade));
  hand.renderOrder=11;hand.frustumCulled=false;
  holder.add(hand);
  const bones=rig.bones.map(()=>new THREE.Bone()),rests=[];
  rig.bones.forEach(({parent,head,frame},i)=>{
    const bone=bones[i];
    if(parent<0){bone.position.copy(head);bone.quaternion.copy(frame);hand.add(bone);}
    else{
      const base=rig.bones[parent],undo=base.frame.clone().invert();
      bone.position.copy(head).sub(base.head).applyQuaternion(undo);
      bone.quaternion.copy(undo).multiply(frame);
      bones[parent].add(bone);
    }
    rests.push(bone.quaternion.clone());
  });
  hand.updateMatrixWorld(true);
  const skeleton=new THREE.Skeleton(bones,rig.bones.map(({head,frame})=>new THREE.Matrix4().compose(head,frame,vec(1,1,1)).invert()));
  hand.bind(skeleton,new THREE.Matrix4());
  const sleeve=makeSleeve(),drape=tube(drapeRings,drapeSides,capeCloth),shadow=makeShadow();
  group.add(sleeve,drape);
  scene.add(shadow.mesh);
  return {mirror,group,holder,hand,bones,rests,skeleton,sleeve,drape,shadow,shade,
    // wrist 0-2, fingers 3-5, palm 6-8, elbow pole 9-11, forearm roll 12-14, elbow cloth 15-17
    body:new Spring(18),
    // knuckle and middle joint per finger 0-7, fan 8, thumb 9-11
    grip:new Spring(12),
    pose:'rest',from:'rest',since:9,wait:0,jitter:new Float32Array(16),seed:mirror*3+11};
}

const X=vec(1,0,0),Y=vec(0,1,0),Z=vec(0,0,1);
const spin=(axis,angle)=>turnB.setFromAxisAngle(axis,angle);
const rad=PI/180;
function poseFingers(arm,time,shake) {
  const {bones,rests}=arm,g=arm.grip.x;
  const joint=(i,flex,fan=0,twist=0)=>{
    const bone=bones[i].quaternion.copy(rests[i]);
    if(fan)bone.multiply(spin(Y,fan*rad));
    if(twist)bone.multiply(spin(Z,twist*rad));
    if(flex)bone.multiply(spin(X,-flex*rad));
  };
  for(let k=0;k<4;k++){
    // Fingers are tied together, but never move as one.
    const tremor=shake*(1.5*sin(time*(41+k*3.1)+k*1.9)+1.1*sin(time*(27+k*2.3)+k));
    const drift=2.6*wander(time*.9,k*5+arm.seed)+tremor;
    const knuckle=g[2*k]+drift,middle=max(1,g[2*k+1]+drift*1.3);
    const cup=clamp(knuckle/70)*[0,1,5,9][k];
    joint(5+4*k,cup);
    const fan=g[8]*[7,1,-6,-13][k]*(1-clamp(knuckle/75))-[2.5,0,-3,-8][k]*(-.55+clamp(knuckle/60)*1.2);
    joint(6+4*k,knuckle,fan);
    joint(7+4*k,middle);
    joint(8+4*k,middle*.62+max(0,knuckle)*.06);
  }
  const drift=2*wander(time*.8,arm.seed+31)+shake*1.2*sin(time*33);
  joint(2,g[9]*.95+drift*.5,g[9]*.35);
  joint(3,g[10]+drift);
  joint(4,g[11]+drift*1.4);
}

function dressSleeve(arm,W,E,S,roll,out) {
  // Only as long as it shows: the rest is under the cape.
  const {geometry}=arm.sleeve,position=geometry.attributes.position.array,color=geometry.attributes.color.array;
  dir.copy(E).sub(W);const length=dir.length();dir.normalize();
  const shown=length*mix(.40,.54,smooth(-dir.y))+75;
  // Ring axes at the cuff follow the wrist; at the elbow they follow the arm's bend.
  q.copy(roll).addScaledVector(dir,-roll.dot(dir)).normalize();
  toward.copy(S).sub(E).normalize();
  const bend=clamp(1-toward.dot(dir)*.5,0,1.4);
  for(let j=0;j<=rings;j++){
    const cuff=j<=cuffRings;
    const t=cuff?0:(j-cuffRings)/(rings-cuffRings);
    const s=cuff?43+max(0,j-1)*8.4:43+67+t*max(60,shown-110);
    p.copy(W).addScaledVector(dir,s);
    const ax=q.x,ay=q.y,az=q.z;                                              // palm side
    const bx=ay*dir.z-az*dir.y,by=az*dir.x-ax*dir.z,bz=ax*dir.y-ay*dir.x;     // outward side
    const gather=cuff?0:smooth(t*9),full=smooth(t*2.2);
    const tuckIn=1-.3*smooth((t-.62)/.3);
    const lip=j===0?-3.4:j===cuffRings?1.2:0;
    const w=(cuff?51+.35*j:(54+9*gather+5*full)*tuckIn)+lip,h=(cuff?41+.35*j:(44+9*gather+6*full)*tuckIn)+lip;
    for(let i=0;i<sides;i++){
      const a=i*2*PI/sides,ca=cos(a),sa=sin(a);
      let fold=0,shadeFold=1;
      if(!cuff){
        // Pleats out of the cuff, long drag lines, and tight creases inside the elbow.
        const pleat=exp(-t*9)*(1.9*sin(9*a+1)+1.3*sin(14*a));
        const wave=ripple(a,t*1.15,arm.seed)*(2.2+3.6*exp(-(((t-.18)/.16)**2))+2.5*smooth((t-.2)/.5)*bend)*tuckIn*tuckIn;
        fold=pleat+wave*gather;
        shadeFold=clamp(.90+.035*fold,.62,1.06)*mix(.78,1,gather);
      }else shadeFold=j===0?.8:1;
      const u=(w+fold)*ca*out,v=(h+fold)*sa*out,o=(j*sides+i)*3;
      position[o]=p.x+u*bx+v*ax;position[o+1]=p.y+u*by+v*ay;position[o+2]=p.z+u*bz+v*az;
      color[o]=shadeFold*.99;color[o+1]=shadeFold;color[o+2]=shadeFold*1.01;
    }
  }
  geometry.attributes.position.needsUpdate=geometry.attributes.color.needsUpdate=true;
  geometry.computeVertexNormals();
}

const DEEP=vec(),OVER=vec(),UNDER=vec(),hem=vec(),bow=vec(),mid=vec(),point=vec(),tangent=vec(),u1=vec(),v1=vec();
function dressCape(arm,W,E,S,softElbow,out) {
  const {geometry}=arm.drape,position=geometry.attributes.position.array,color=geometry.attributes.color.array;
  dir.copy(W).sub(E);const length=dir.length();dir.normalize();
  // Cloth slides down a raised forearm and creeps up a level one.
  const slide=mix(.60,.46,smooth(dir.y));
  hem.copy(E).addScaledVector(dir,length*slide);
  bow.copy(E).lerp(softElbow,.7).addScaledVector(Y,-10);
  // The cape is pulled straight from the neck to the elbow, like a tent over the arm.
  const low=DEEP.set(S.x-150,S.y+4,S.z+10);
  mid.copy(E).lerp(low,.5).addScaledVector(softElbow,.12).addScaledVector(E,-.12);
  mid.y-=8;
  u1.set(0,0,1).addScaledVector(dir,-dir.z).normalize();
  for(let j=0;j<=drapeRings;j++){
    const t=j/drapeRings;
    // Smooth curve through hem, elbow, upper arm and shoulder.
    const along=t<.3?t/.3:t<.65?1+(t-.3)/.35:2+(t-.65)/.35,k=min(2,floor(along)),w=along-k,ww=w*w,www=ww*w;
    const c0=(-www+2*ww-w)/2,c1=(3*www-5*ww+2)/2,c2=(-3*www+4*ww+w)/2,c3=(www-ww)/2;
    const d0=(-3*ww+4*w-1)/2,d1=(9*ww-10*w)/2,d2=(-9*ww+8*w+1)/2,d3=(3*ww-2*w)/2;
    const A=k?[hem,bow][k-1]:OVER.copy(hem).multiplyScalar(2).sub(bow),B=[hem,bow,mid][k],C=[bow,mid,low][k],D=k<2?[mid,low][k]:UNDER.copy(low).multiplyScalar(2).sub(mid);
    point.set(0,0,0).addScaledVector(A,c0).addScaledVector(B,c1).addScaledVector(C,c2).addScaledVector(D,c3);
    tangent.set(0,0,0).addScaledVector(A,d0).addScaledVector(B,d1).addScaledVector(C,d2).addScaledVector(D,d3).normalize();
    // Carry the frame along so the folds do not twist.
    u1.addScaledVector(tangent,-u1.dot(tangent)).normalize();
    v1.crossVectors(tangent,u1);
    const roll=j===0?-7:j===1?-1.5:0;
    const radius=(88+roll+22*smooth(t*2.6)+8*smooth(t*1.3-.3)),taper=1-.52*smooth((t-.45)/.55),grow=.25+.75*smooth(t*3.2);
    for(let i=0;i<drapeSides;i++){
      const a=i*2*PI/drapeSides,ca=cos(a),sa=sin(a);
      const nx=u1.x*ca+v1.x*sa,ny=u1.y*ca+v1.y*sa,nz=u1.z*ca+v1.z*sa;
      const f=7*sin(5*a+t*2.4+arm.seed)+5*sin(8*a-t*3.1+1)+3.6*sin(13*a+t*2+arm.seed*2)+2*sin(23*a-t);
      const pull=ripple(a,t*.55,arm.seed+4)*6*exp(-(((t-.38)/.2)**2));
      const under=max(0,-ny),fall=under*under*(26+250*smooth(t*2.1)*(1-t*.7));
      const reach=(radius+(f*grow+pull))*taper*out,o=(j*drapeSides+i)*3;
      // Loose cloth hangs from the arm; the front falls lower than the back.
      const sagHem=(1-smooth(t*3))*(9*sin(2*a+arm.seed)+16*max(0,nz));
      position[o]=point.x+nx*reach;position[o+1]=point.y+ny*reach*(.9+.1*ca*ca)-fall*out-sagHem*out;position[o+2]=point.z+nz*reach*.94;
      const c=clamp(.93+.017*(f*grow+pull),.6,1.12)*(j<2?1.18:j===2||j===3?.8:1);
      color[o]=color[o+1]=color[o+2]=c;
    }
  }
  geometry.attributes.position.needsUpdate=geometry.attributes.color.needsUpdate=true;
  geometry.computeVertexNormals();
}

const goal=new Float32Array(18),gripGoal=new Float32Array(12),tipAt=vec();
export function createArms(scene) {
  const calm=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const arms=[makeArm(scene,-1),makeArm(scene,1)];
  let profile=0,time=0,mouseY=-160,mouseX=0,hold=0,beat=null,lead=1,raised=0,startle=9,startleSide=1;
  const settle=arm=>{
    const rest=poses.rest,n=arm.body;
    n.set([...rest.at,...rest.f,...rest.n,...rest.pole,...rest.n,360,-900,100]);
    arm.grip.set([...rest.bend,rest.fan,...rest.thumb]);
    arm.pose=arm.from='rest';arm.since=9;
  };
  arms.forEach(settle);
  window.addEventListener('pointermove',e=>{mouseX=e.clientX/innerWidth-.5;mouseY=e.clientY/innerHeight;},{passive:true});

  function choose(arm,name) {
    if(arm.pose===name)return;
    arm.from=arm.pose;arm.pose=name;arm.since=0;
    // No two passes through a pose are quite the same.
    for(let i=0;i<arm.jitter.length;i++)arm.jitter[i]=random()*2-1;
  }
  function nextBeat() {
    const {beats,hold:[short,long]}=people[profile];
    const options=beats.filter(b=>b!==beat);
    let pick=random()*options.reduce((sum,b)=>sum+b[2],0);
    beat=options.find(b=>(pick-=b[2])<=0)??options[0];
    hold=mix(short,long,random())*(calm?1.8:1);
  }
  return {
    arms,
    character(index){
      profile=index;
      skinPhoto.value=handPhoto(index);
      for(const arm of arms){arm.hand.scale.fromArray(build[index]).multiplyScalar(handScale);settle(arm);}
      beat=null;raised=0;
    },
    reset(){arms.forEach(settle);beat=null;raised=0;hold=0;startle=9;},
    // A fresh snip: arms jerk away before the mind picks what to do.
    react(side,amount){startle=0;startleSide=side;lead=-side;hold=min(hold,.35+random()*.9);},
    // force: test poses, [left, right]
    update(dt,{guard,energy,x,duck,roll=0,pleading,jaw,halfWidth,force}) {
      time+=dt;startle+=dt;hold-=dt;
      const person=people[profile],motion=calm?.45:1;
      const up=guard>.10;
      if(up&&(raised===0||hold<0)){nextBeat();raised=1;}
      if(!up&&guard<.07){raised=0;beat=null;}
      const tuck=clamp((440-halfWidth)/200);
      const jolt=(exp(-startle*5.2)-exp(-startle*26))*1.55*person.flinch*motion;
      arms.forEach((arm,i)=>{
        const s=arm.mirror,leads=s===lead;
        // The hand by the tool goes first; the other follows a beat later.
        const wanted=force?force[i]:beat?beat[leads?0:1]:'rest';
        if(wanted!==arm.pose){
          arm.wait+=dt;
          if(force||arm.wait>(leads?0:.11+.08*abs(arm.jitter[15]))){choose(arm,wanted);arm.wait=0;}
        }else arm.wait=0;
        arm.since+=dt;
        const to=poses[arm.pose],j=arm.jitter,resting=arm.pose==='rest';
        const wide=resting?0:1;
        const high=person.raise;
        let wx=to.at[0]+wide*j[0]*13,wy=to.at[1]+wide*(j[1]*17+(high-1)*160-(leads||resting?0:34)),wz=to.at[2]+wide*j[2]*16;
        // Reach for the tool, but only from beside the face.
        const reaching=arm.pose==='push'||arm.pose==='wag';
        if(reaching&&leads){
          wx-=24*clamp(s*mouseX*6+.6);
          wy+=clamp((.42-mouseY)*190,-55,60);
        }
        // Narrow screens: hold the hands in front of the chest, or edge-on beside the head.
        if(!resting&&tuck>0){
          const beside=arm.pose==='temple'||arm.pose==='crown'||arm.pose==='shield';
          const nx=beside?min(wx,halfWidth-28):min(wx,halfWidth-92),ny=beside?wy-(arm.pose==='temple'?40:0):min(wy,-685+j[1]*22);
          wx=mix(wx,nx,tuck);wy=mix(wy,ny,tuck);
        }
        // Hands on the head travel with it; the rest only sway with the body.
        const onHead=arm.pose==='crown'||arm.pose==='temple'||arm.pose==='shield';
        if(!resting){
          wx+=s*(onHead?x*.62-roll*(wy+330):x*.4);
          if(onHead)wy-=duck*.7;
        }
        // Speech lands on the hands.
        const talk=pleading*(leads?1:.6);
        wy+=talk*(12+34*jaw);wz+=talk*18;
        // Idle life: breath, weight shifts, a slow wave when saying stop.
        const live=resting?0:1;
        wx+=live*motion*7*wander(time*.62,arm.seed);
        wy+=live*motion*(8*wander(time*.55,arm.seed+3)+4*sin(time*2.6+i));
        const wave=arm.pose==='stop'||arm.pose==='wag'?smooth(arm.since-.35)*exp(-max(0,arm.since-.5)*.9)*sin(arm.since*(arm.pose==='wag'?13:8.5))*motion:0;
        // Startle: up and away from the tool, palms out.
        const near=s===-startleSide?1:.72;
        wx+=live*jolt*24*near;wy+=live*jolt*46*near;wz+=live*jolt*20;
        // Anticipation: a small dip the other way before a new pose.
        const windup=arm.since<.12&&arm.from!=='rest'&&!resting?sin(arm.since/.12*PI)*motion:0;
        const n=arm.body.x;
        if(windup){wx+=windup*(n[0]-wx)*.35;wy-=windup*26;}
        goal[0]=wx;goal[1]=wy;goal[2]=wz;
        for(let k=0;k<3;k++){
          goal[3+k]=to.f[k]+live*j[3+k]*.09;
          goal[6+k]=to.n[k]+live*(j[6+k]*.12-(k||leads?0:.22));
          goal[9+k]=to.pole[k]+live*j[9+k]*.08;
        }
        goal[3]+=wave*(arm.pose==='wag'?.30:.17)+live*.05*wander(time*.7,arm.seed+8);
        goal[6]+=live*.10*wander(time*.5,arm.seed+12);
        goal[4]-=jolt*.1;goal[5]-=live*jolt*.35+talk*jaw*.25*-1;
        const travel=abs(goal[0]-n[0])+abs(goal[1]-n[1]);
        const pace=person.tempo**2*(calm?.45:1)*(startle<.3?1.7:1);
        // Up fast, down slow; long moves get a little more push.
        const drive=(resting?24:leads?84:66)*pace*(1+min(.35,travel/1500));
        arm.body.step(goal,drive,resting?.95:.74,dt,0,3);
        arm.body.step(goal.subarray(3,9),drive*.72,.66,dt,3,9);
        arm.body.step(goal.subarray(9,12),drive*.6,1,dt,9,12);
        // Startled fingers fly open, then fold back into the pose one after another.
        const splay=live*clamp(jolt*1.25);
        const squeeze=live*(1-splay)*(3+4*energy)*wander(time*1.15,arm.seed+20);
        for(let k=0;k<4;k++){
          gripGoal[2*k]=mix(to.bend[2*k]+live*j[k]*4+squeeze-talk*jaw*9,poses.tense.bend[2*k],splay);
          gripGoal[2*k+1]=mix(to.bend[2*k+1]+live*j[k+4]*6+squeeze*1.6-talk*jaw*12,poses.tense.bend[2*k+1],splay);
        }
        gripGoal[8]=mix(to.fan+live*j[8]*.12,poses.tense.fan,splay);
        for(let k=0;k<3;k++)gripGoal[9+k]=mix(to.thumb[k]+live*j[9+k]*4+squeeze,poses.tense.thumb[k],splay);
        for(let k=0;k<4;k++)arm.grip.step(gripGoal.subarray(2*k,2*k+2),(splay>.1?230:[92,80,68,58][k])*(calm?.5:1),.8,dt,2*k,2*k+2);
        arm.grip.step(gripGoal.subarray(8,12),splay>.1?200:74,.8,dt,8,12);

        // ---- solve the arm in outward space
        const sway=s*x*.35,drop=-duck*.25;
        wrist.set(n[0]+sway*1.25,n[1]+drop,n[2]);
        const out=smooth((n[1]+1120)/330);
        const visible=n[1]>-1165;
        arm.group.visible=arm.shadow.mesh.visible=visible;
        if(!visible)return;
        shoulder.set(292+sway,-664+22*out+drop+14*jolt,-24);
        dir.copy(wrist).sub(shoulder);
        const upper=392,fore=404,reach=clamp(dir.length(),90,upper+fore-6);
        dir.normalize();wrist.copy(shoulder).addScaledVector(dir,reach);
        const alongUpper=(upper*upper-fore*fore+reach*reach)/(2*reach),lift=sqrt(max(0,upper*upper-alongUpper*alongUpper));
        pole.set(n[9],n[10],n[11]);pole.addScaledVector(dir,-pole.dot(dir)).normalize();
        elbow.copy(shoulder).addScaledVector(dir,alongUpper).addScaledVector(pole,lift);

        // Forearm points at the wrist and rolls with the palm; the wrist only bends so far.
        dir.copy(wrist).sub(elbow).normalize();
        fingersTo.set(n[3],n[4],n[5]).normalize();
        const angle=Math.acos(clamp(fingersTo.dot(dir),-1,1)),limit=58*rad;
        if(angle>limit)fingersTo.lerp(dir,1-limit/angle).normalize();
        palmTo.set(n[6],n[7],n[8]);
        arm.body.step([palmTo.x,palmTo.y,palmTo.z],drive*.8,.9,dt,12,15);
        toward.set(n[12],n[13],n[14]);
        orient(arm.holder.quaternion,dir,toward);
        arm.holder.position.copy(wrist);
        orient(turnA,fingersTo,palmTo);
        turnA.premultiply(arm.holder.quaternion.clone().invert());
        // Mesh-space turn, expressed in the wrist joint's own frame.
        const frame=rig.bones[1].frame;
        arm.bones[1].quaternion.copy(rig.bones[0].frame).invert().multiply(turnA).multiply(frame);
        poseFingers(arm,time,resting?0:person.shake*motion*(.18+.55*energy)*(.35+.65*clamp(1-arm.since*.4)));

        arm.body.step([elbow.x,elbow.y,elbow.z],58,.5,dt,15,18);
        toward.set(n[12],n[13],n[14]);
        dressSleeve(arm,wrist,elbow,shoulder,toward.clone(),1);
        point.set(n[15],n[16],n[17]);
        dressCape(arm,wrist,elbow,shoulder,p.copy(point).clone(),max(.05,out));

        // ---- finger positions feed the shading and the cast shadow
        arm.group.updateMatrixWorld(true);
        const spots=arm.shade.value,limbs=arm.shadow.uniforms.limb.value,girth=arm.shadow.uniforms.girth.value;
        const size=arm.hand.scale.x;
        const head=(b,target)=>target.setFromMatrixPosition(arm.bones[b].matrixWorld);
        let left=1e4,right=-1e4,low=1e4,top=-1e4;
        const lay=(k,a,b,w)=>{
          limbs[k].set(a.x,a.y-16,b.x,b.y-16);girth[k]=w;
          left=min(left,a.x,b.x);right=max(right,a.x,b.x);low=min(low,a.y,b.y);top=max(top,a.y,b.y);
        };
        let slot=0;
        for(let k=0;k<PHALANX.length;k++){
          const b=PHALANX[k],digit=Math.floor(k/3),last=k%3===2;
          head(b,p);
          if(last)q.copy(rig.tips[digit]).applyMatrix4(arm.skeleton.boneInverses[b]).applyMatrix4(arm.bones[b].matrixWorld);
          else head(PHALANX[k+1],q);
          r.copy(p).lerp(q,.55);
          spots[k].set(r.x,r.y,r.z,size*(digit?9.5:k===0?13:11.5));
          if(k%3===1){tipAt.copy(p);if(k>2)head(PHALANX[k-1],tipAt);lay(slot++,tipAt,q,size*8.5);}
          if(last)lay(slot++,p,q,size*8);
        }
        r.setFromMatrixPosition(arm.bones[1].matrixWorld);
        for(let f=0;f<4;f++){head(6+4*f,p);lay(slot++,r,p,size*11);}
        // Palm and heel of the hand.
        head(10,p).lerp(r,.42);
        spots[15].set(p.x,p.y,p.z,size*25);
        spots[16].set(0,0,0,0);
        p.copy(elbow).applyMatrix4(arm.group.matrixWorld);q.copy(shoulder).applyMatrix4(arm.group.matrixWorld);
        lay(slot++,r,p,50);
        while(slot<SHADOWS)limbs[slot].set(9999,9999,9999,9999),girth[slot++]=0;
        const {mesh,uniforms}=arm.shadow;
        const touchingHead=arm.pose==='crown'||arm.pose==='temple';
        uniforms.softness.value+=((touchingHead?24:44)-uniforms.softness.value)*min(1,dt*6);
        uniforms.strength.value=.50*out;
        mesh.position.set((left+right)/2,(low+top)/2,-2400);
        mesh.scale.set(right-left+240,top-low+240,1);
      });
    },
  };
}
