import * as T from 'three';

// Mesh columns and rows that can carry facial hair. One mask texel per face vertex.
const COLS=448, LEFT=96, TOP=64, WIDTH=256, HEIGHT=200;
const CELL=8, CELLS_X=WIDTH/CELL, CELLS_Y=HEIGHT/CELL;
export const beardCells=CELLS_X*CELLS_Y;

// Each beard is grown by build-beard.py; these only control how the strands sit.
const looks=[
  {width:.40, lift:.52, curl:.20, debris:0x2c1f19, bit:.75},
  {width:.36, lift:.62, curl:.07, debris:0xb8aea5, bit:.5},
  {width:.27, lift:.55, curl:.03, debris:0x8d6d58, bit:.35},
  {width:.29, lift:.55, curl:.03, debris:0x3b2d24, bit:.35},
  {width:.30, lift:.50, curl:.22, debris:0x14100e, bit:.4},
];

// The face moves its vertices on the CPU. Strand roots repeat the same motion here.
export const expression={mood:{value:new T.Vector4()},speech:{value:new T.Vector3()}};

export const shavedSkin=`
uniform sampler2D shaved,shorn;
varying vec2 grid;
float bare;
vec3 detail(vec2 uv){
 vec3 photo=texture2D(sheet,uv/vec2(2172.,724.)).rgb;
 if(bare<.004||uv.y<203.)return photo;
 vec2 q=vec2(uv.x/2172.,min(uv.y-200.,521.)/1048.);
 return mix(photo,texture2D(shaved,q).rgb,bare*texture2D(shaved,q+vec2(0.,.5)).r);
}
float bareSkin(float z){
 vec2 q=(grid-vec2(${LEFT-.5},${TOP-.5}))/vec2(${WIDTH}.,${HEIGHT}.);
 return texture2D(shorn,q).r*step(-34.,z)*step(0.,q.x)*step(q.x,1.);
}`;

const vertex=tissue=>tissue+`
attribute vec3 root,out3,flow,tint;
attribute vec4 trait;
attribute vec3 weight;
attribute float kept;
uniform vec4 mood;uniform vec3 speech;uniform vec3 look3;
varying vec3 shade;
float bell(float x,float y){return exp(-x*x-y*y);}
vec3 emote(vec3 p){
 if(p.z<69.)return p;
 float b=abs(p.x),y=-p.y;
 float dy=speech.z*weight.z+mood.x*weight.y+mood.y*bell((b-64.)/31.*.75,(y-222.)/16.)*clamp((p.z-72.)/55.,0.,1.);
 float jaw=mood.z*bell(p.x/57.,(y-398.)/36.)*clamp((p.z-103.)/42.,0.,1.);
 float inner=mood.w*7.*bell((b-37.)/25.,(y-224.)/14.);
 float tremor=mood.w*.55*sin(speech.y*19.)*bell(p.x/45.,(y-388.)/14.);
 float pout=speech.x*bell(p.x/54.,(y-379.)/17.)*clamp((p.z-120.)/36.,0.,1.);
 return vec3(p.x*(1.-.21*pout),p.y+dy+inner+tremor-8.*jaw,p.z+2.*jaw+5.*pout);
}
vec3 along(float t,vec3 across){
 float len=trait.x*kept,wave=trait.y*6.283;
 vec3 p=out3*(len*look3.y*trait.w*t*(1.5-.8*t)-.35)+flow*len*t*(.72+.2*t);
 return p+across*len*look3.z*(sin(wave+t*4.4)-sin(wave))*t+out3*len*look3.z*.5*(cos(wave*3.+t*4.)-cos(wave*3.))*t;
}
vec3 place(vec3 base,vec3 offset,float anchored){
 return mix((modelMatrix*vec4(compress(base+offset),1.)).xyz,root+offset,anchored);
}
void main(){
 if(kept<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 float t=position.x;
 vec3 across=normalize(cross(out3,flow)),base=emote(root);
 float anchored=smoothstep(456.,553.,-root.y)*smoothstep(.08,.65,weight.x);
 vec3 p=place(base,along(t,across),anchored),q=place(base,along(t+.12,across),anchored);
 vec2 d=q.xy-p.xy;
 d=length(d)>1e-4?normalize(d):vec2(0.,1.);
 p.xy+=vec2(-d.y,d.x)*position.y*look3.x*(1.-.72*t)*(.8+.4*trait.z);
 shade=tint*(.74+.34*t)*(.88+.24*trait.z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

export function growBeard(bytes, fitted, index, tissue, deform) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const count=view.getUint32(0,true), brows=view.getUint32(4,true), look=looks[index];
  let at=8+count*4;
  const plane=()=>bytes.subarray(at,at+=count);
  const signed=()=>{const p=plane();return i=>(p[i]<<24>>24)/15;};
  const flowX=signed(),flowY=signed(),flowZ=signed(),size=plane(),red=plane(),green=plane(),blue=plane(),bits=bytes.subarray(at);
  const roots=new Float32Array(count*3),normals=new Float32Array(count*3),flows=new Float32Array(count*3);
  const traits=new Float32Array(count*4),weights=new Float32Array(count*3),tints=new Uint8Array(count*3);
  const kept=new Float32Array(count).fill(1),cell=new Uint16Array(count);
  const sample=(r,c,n)=>{
    const j=Math.floor(r),i=Math.floor(c),v=r-j,u=c-i;
    const get=(a,b)=>fitted[(a*COLS+(b+COLS)%COLS)*6+n];
    return ((get(j,i)*(1-u)+get(j,i+1)*u)*(1-v)+(get(j+1,i)*(1-u)+get(j+1,i+1)*u)*v)/32;
  };
  const a=new T.Vector3,b=new T.Vector3;
  let seed=9127+index;
  const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
  for(let i=0;i<count;i++) {
    const r=view.getUint16(8+i*2,true)/65535*285, c=view.getUint16(8+count*2+i*2,true)/65535*COLS;
    for(let k=0;k<3;k++)roots[i*3+k]=sample(r,c,k);
    a.set(...[0,1,2].map(k=>sample(r,c+1,k)-sample(r,c-1,k)));
    b.set(...[0,1,2].map(k=>sample(r+1,c,k)-sample(r-1,c,k)));
    b.cross(a).normalize().toArray(normals,i*3);
    flows.set([flowX(i),flowY(i),flowZ(i)],i*3);
    traits.set([size[i]/12,random(),random(),i<count-brows?1:.42],i*4);
    weights.set([Math.max(0,(r-224)/60),sample(r,c,5),sample(r,c,3)+sample(r,c,4)],i*3);
    tints.set([red[i],green[i],blue[i]],i*3);
    const x=Math.max(0,Math.min(WIDTH-1,Math.round(c)-LEFT)),y=Math.max(0,Math.min(HEIGHT-1,Math.round(r)-TOP));
    cell[i]=(y/CELL|0)*CELLS_X+(x/CELL|0);
  }
  const geometry=new T.InstancedBufferGeometry, steps=4, strip=[], faces=[];
  for(let j=0;j<=steps;j++){strip.push(j/steps,-1,0,j/steps,1,0);if(j)faces.push(j*2-2,j*2-1,j*2,j*2,j*2-1,j*2+1);}
  geometry.setAttribute('position',new T.Float32BufferAttribute(strip,3));
  geometry.setIndex(faces);
  geometry.instanceCount=count;
  const keptAttribute=new T.InstancedBufferAttribute(kept,1).setUsage(T.DynamicDrawUsage);
  for(const [name,array,n] of [['root',roots,3],['out3',normals,3],['flow',flows,3],['trait',traits,4],['weight',weights,3]])
    geometry.setAttribute(name,new T.InstancedBufferAttribute(array,n));
  geometry.setAttribute('tint',new T.InstancedBufferAttribute(tints,3,true));
  geometry.setAttribute('kept',keptAttribute);
  const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{...deform,...expression,look3:{value:new T.Vector3(look.width,look.lift,look.curl)}},
    vertexShader:vertex(tissue),
    fragmentShader:'varying vec3 shade;void main(){gl_FragColor=vec4(shade,1.);}',
  }));
  mesh.frustumCulled=false;

  const pixels=new Uint8Array(WIDTH*HEIGHT), remaining=new Float32Array(WIDTH*HEIGHT).fill(1);
  const mask=new T.DataTexture(pixels,WIDTH,HEIGHT,T.RedFormat);
  mask.magFilter=mask.minFilter=T.LinearFilter;mask.needsUpdate=true;
  // Skin the razor can clear: anywhere a beard or brow shows in any of the photos.
  const active=[], ragged=new Float32Array(pixels.length);
  for(let i=0;i<pixels.length;i++)if(bits[i>>3]>>(i&7)&1){active.push(i);ragged[i]=(.88+.20*random())**2;}
  const paint=()=>{for(const i of active)pixels[i]=Math.round(255*(1-remaining[i]));mask.needsUpdate=true;keptAttribute.needsUpdate=true;};

  return {
    mesh, mask, look,
    // x and y are scene units, like the cursor.
    trim(matrix,x,y,radius,snip) {
      const m=matrix.elements, r2=radius*radius;
      let hits=0, touching=false;
      for(const i of active) {
        const k=((i/WIDTH|0)+TOP)*COLS*6+(i%WIDTH+LEFT)*6;
        const px=fitted[k]/32,py=fitted[k+1]/32,pz=fitted[k+2]/32;
        const dx=m[0]*px+m[4]*py+m[8]*pz+m[12]-x,dy=m[1]*px+m[5]*py+m[9]*pz+m[13]-y;
        if(dx*dx+dy*dy>r2*ragged[i] || m[2]*px+m[6]*py+m[10]*pz<-25)continue;
        touching=true;
        remaining[i]=snip?Math.max(0,remaining[i]-snip):0;
      }
      if(!touching)return {hits,touching};
      for(let i=0;i<count;i++) {
        if(kept[i]===0)continue;
        const j=i*3;
        if(m[2]*normals[j]+m[6]*normals[j+1]+m[10]*normals[j+2]<-.16)continue;
        const l=traits[i*4]*kept[i]*.45;
        const px=roots[j]+(normals[j]+flows[j])*l,py=roots[j+1]+(normals[j+1]+flows[j+1])*l,pz=roots[j+2]+(normals[j+2]+flows[j+2])*l;
        const dx=m[0]*px+m[4]*py+m[8]*pz+m[12]-x,dy=m[1]*px+m[5]*py+m[9]*pz+m[13]-y;
        if(dx*dx+dy*dy>r2*(.88+.20*traits[i*4+2])**2)continue;
        kept[i]=snip?Math.max(0,kept[i]-snip):0;
        hits++;
      }
      paint();
      return {hits,touching};
    },
    restore(){kept.fill(1);remaining.fill(1);paint();},
    // Average length per cell for share links, or null while the beard is untouched.
    cells() {
      if(kept.every(l=>l===1))return null;
      const sums=new Float32Array(beardCells),totals=new Uint16Array(beardCells);
      kept.forEach((l,i)=>{sums[cell[i]]+=l;totals[cell[i]]++;});
      return sums.map((sum,i)=>totals[i]?sum/totals[i]:1);
    },
    load(lengths) {
      for(let i=0;i<count;i++)kept[i]=lengths[cell[i]];
      for(const i of active){
        // Blend between cells so a replayed cut has no square edges on the skin.
        const x=Math.max(0,Math.min(CELLS_X-1,(i%WIDTH+.5)/CELL-.5)),y=Math.max(0,Math.min(CELLS_Y-1,(i/WIDTH|0)/CELL-.5));
        const u=x|0,v=y|0,U=Math.min(u+1,CELLS_X-1),V=Math.min(v+1,CELLS_Y-1),f=x-u,g=y-v;
        remaining[i]=(lengths[v*CELLS_X+u]*(1-f)+lengths[v*CELLS_X+U]*f)*(1-g)+(lengths[V*CELLS_X+u]*(1-f)+lengths[V*CELLS_X+U]*f)*g;
      }
      paint();
    },
  };
}
