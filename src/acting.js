import * as THREE from 'three';
import {createArms} from './arms.js';
import {download} from './pack.js';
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
      decoded.set(index,download(reactionVoices[index]).then(bytes=>context.decodeAudioData(bytes.slice().buffer)).catch(()=>null));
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
  const arms=createArms(scene);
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
    {duck:18, sway:30, roll:.16, yaw:.28, guard:.84, asymmetry:.40},
    {duck:22, sway:28, roll:.14, yaw:.30, guard:.80, asymmetry:.45}
  ];
  const caption=document.querySelector("#reaction-caption");
  const threshold=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    capePose, voice, state,
    character(index){
      profile=index;voice.character(index);
      arms.character(index);
    },

    reset(){
      distress=0;age=20;guard=0;sustained=0;lean=0;jaw=0;last=time;pleaAt=-20;caption.hidden=true;voice.stop();
      tears.reset();
      arms.reset();
      for(const key of Object.keys(state))state[key]=0;
    },
    react(mouseX, amount, noise=true) {
      if(time-last<cadence)return;
      cadence=.94+Math.random()*.75;
      age=0;last=time;
      side=mouseX>6?-1:mouseX<-6?1:-side;
      arms.react(side,amount);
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
      capePose.value.set(side*(energy*.61+guard*.31),.35*guard+.59*energy,time);
      arms.update(dt,{guard,energy,x:state.x,duck:state.duck,roll:state.roll,pleading:state.pleading,jaw,halfWidth});
      tears.update(dt,distress,time);
    },
  };
}
