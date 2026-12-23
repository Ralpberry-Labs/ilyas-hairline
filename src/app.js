let cuts=[[0,488],[27,486],[50,479],[67,462],[80,445],[94,422],[109,391],[122,366],[138,345],[155,332],[180,328]]
import * as T from 'three'
import {isShortStyle, styles, styleZoom} from './groom.js'
import {createActing} from './acting.js'
import {bindShare, capturePortrait, captureCard, haircutCell, loadSharedCut, loadSavedCut, saveCut} from './share.js'
import {expression as strandMotion, growBeard, shavedSkin} from './beard.js'
import {unpackMesh, unzip} from './pack.js'
import beardPack from './assets/beard.bin'
import headPack from './assets/head.bin'
import sculptPack from './assets/sculpt.bin'
import projectionPack from './assets/calibrated.bin'
import ilyaSheet from './assets/sheet.webp'
import ilyaShaved from './assets/shaved.webp'
const picture=async source=>{const image=new Image;image.src=source;await image.decode();return image}
const [model,sculpt,projection,ilyaBeard,ilyaPhoto,bareImage]=await Promise.all([
unpackMesh(headPack,9,257),unpackMesh(sculptPack),unpackMesh(projectionPack),unzip(beardPack),picture(ilyaSheet),picture(ilyaShaved)])
const $=s=>document.querySelector(s),canvas=$('canvas'),renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true}),scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,1,5000),V=T.Vector3,pi=Math.PI,{sin,cos,abs,sqrt,exp,pow,max,min,random:R}=Math,cl=x=>min(1,max(0,x)),mix=(a,b,t)=>a+(b-a)*t,g=(x,y)=>exp(-x*x-y*y)
cam.position.z=2000
function group(parent){let o=new T.Group;parent.add(o);return o}
let pivot=group(scene),head=group(pivot);pivot.position.y=-265;head.position.y=265
function mesh(p,geo,mat,x=0,y=0,z=0){let m=new T.Mesh(geo,mat);m.position.set(x,y,z);p.add(m);return m}
const mat=(color,metalness=0,roughness=.6)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide})
function grid(parent,w,h,fn,material){
let pos=[],uv=[],idx=[],columns=w+1
for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
let [x,y,z,u,v]=fn(i/w,j/h);pos.push(x,-y,z);uv.push(u||0,1-(v||0))
let k=j*columns+i;if(i*j)idx.push(k-columns-1,k-1,k,k-columns-1,k,k-columns)}
let geo=new T.BufferGeometry
geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();return mesh(parent,geo,material)}
function light(x,y,z,i,col){let l=new T.DirectionalLight(col,i);l.position.set(x,y,z);scene.add(l)}
scene.add(new T.HemisphereLight(0xfffaff,0xe7c4ad,1.5));light(4,6,5,1.65,0xfff3df);light(-5,3,-3,2.3,0xc1ffff);light(-3,1,5,.55,0xffffff)
function curve(rows,y){
let k=1;while(k<rows.length-1&&rows[k][0]<y)k++
let a=rows[k-1],b=rows[k],l=rows[max(0,k-2)],r=rows[min(rows.length-1,k+1)],d=b[0]-a[0],t=cl((y-a[0])/d)
return a.map((v,i)=>mix(v,b[i],t*t*(3-2*t))+d*t*(1-t)*((1-t)*(b[i]-l[i])/(b[0]-l[0])-t*(r[i]-v)/(r[0]-a[0])))}
const W=256,H=224
function surface(a,y){
let u=cl(.5+a/(2*pi))*W,v=cl((y-53)/438)*H,i=min(W-1,Math.floor(u)),j=min(H-1,Math.floor(v)),k=(i+j*(W+1))*9,l=k+9*(W+1)
const coord=n=>mix(mix(model[k+n],model[k+n+9],u-i),mix(model[l+n],model[l+n+9],u-i),v-j)/14
let h=coord(1)
 if(h<487){
 let end=curve(cuts,abs(a)*180/pi)[1]
 if(y>287)v=(287-53+204*cl((y-287)/(end-287)))*224/438
 let q=(.5+a/(2*pi))*448,ii=(Math.floor(q)+448)%448,jj=Math.floor(v),f=q-Math.floor(q),vv=v-jj
 function point(j,n){return mix(fitted[(448*j+ii)*6+n],fitted[(448*j+(ii+1)%448)*6+n],f)/32}
 return new V(...[0,1,2].map(n=>mix(point(jj,n),point(jj+1,n),vv)))
 }
 let calibrated=curve([[53,53],[110,100],[165,150],[261,248],[335,324],[386,379],[468,469],[488,489],[571,574]],h)[1]
 return new V(coord(0),-calibrated,coord(2))}
let registered=projection
let fitted=sculpt
let face,base,style=0,hairs=[],hairMesh,mode='shave',yaw=0,wide,high,mouse=new T.Vector2(),down=false,grab=null,stretch=new V,delta=new V,react=0,blink=0,clock=0
let turn={value:yaw},look={value:new T.Vector2()},lid={value:0}
const faceActing={value:new T.Vector3()}
const activeCharacter={value:0}
const characterNames=['Ilya Sutskever','Jeff Bezos','Marc Andreessen','Satya Nadella','Marques Brownlee']
const characterKeys=['ilya','jeff','marc','satya','marques']
const chair=document.querySelector('#characters')
const chairStatus=document.querySelector('#chair-status')
const edits=new Map()
let currentCharacter=0
// Ilya keeps his own hair, the bald guests start shaved, and Marques starts with a short taper fade to shave off.
const defaultStyle=index=>index===4?5:index?4:0
let poster=document.querySelector('#poster')
let initialAssets,activeSkin,beard
// A grown beard keeps its own cut, so it survives switching chairs and wigs.
const beards=new Map()
let switchNumber=0
// Damped soft-tissue response. All hair and skin vertices use the same rest-space force field.
const center=new V(),force=new V(),vel=new V(),ray=new T.Raycaster()
let depth=0,speed=0,elasticity=1
const deform={contact:{value:center},pull:{value:force},inward:{value:new V()}}
function press(){
 ray.setFromCamera(new T.Vector2(mouse.x*2*cam.zoom/wide,(mouse.y-(cam.top+cam.bottom)/2)*2*cam.zoom/high),cam)
 let hit=ray.intersectObject(face,false)[0]
 if(!hit)return
 center.copy(head.worldToLocal(hit.point.clone()))
 let ear=abs(center.x)>135&&-center.y>235,cheek=abs(center.x)>42&&-center.y>262
 elasticity=ear?1:cheek?.95:-center.y<211?.38:.68
 grab=mouse.clone();delta.set(0,0,0);react=1
}
function simulate(dt){
 let inv=head.getWorldQuaternion(new T.Quaternion()).invert()
 let goal=delta.clone().multiplyScalar(elasticity).applyQuaternion(inv)
 let target=grab?22*elasticity:0
 for(let i=0;i<6;i++){
 let step=dt/6,k=grab?570:360,friction=grab?36:19
 vel.addScaledVector(goal,k*step).addScaledVector(force,-k*step).multiplyScalar(exp(-friction*step))
 force.addScaledVector(vel,step)
 speed=(speed+(target-depth)*k*step)*exp(-friction*step)
 depth+=speed*step
 }
 deform.inward.value.set(0,0,-depth).applyQuaternion(inv)
}
const tissue=`
uniform vec3 contact,pull,inward;
vec3 compress(vec3 p){
 vec3 d=p-contact;
 float r2=dot(d,d);
 float w=exp(-r2/4600.)*(1.-smoothstep(490.,551.,-p.y));
 float ring=exp(-r2/8000.);
 vec3 spread=d*(.003*length(inward)*ring);
 return p+w*pull+inward*(1.42*w*w-.42*ring)+spread;
}`
function flexible(material){
 material.onBeforeCompile=shader=>{
 Object.assign(shader.uniforms,deform)
 shader.vertexShader=tissue+String.fromCharCode(10)+shader.vertexShader.replace('#include <begin_vertex>','vec3 transformed=compress(position);')
 }
 return material
}

// Short hair occludes light near its roots. Rebuild this mask after every pass of the tools.
const occlusion=new Uint8Array(192*64),coverage=new Float32Array(192*64)
const roots=new T.DataTexture(occlusion,192,64,T.RedFormat)
roots.wrapS=T.RepeatWrapping;roots.magFilter=roots.minFilter=T.LinearFilter
function updateScalp(){
 coverage.fill(0)
 if(isShortStyle(style))for(let h of hairs){
  if(!h.l)continue
  let u=(Math.atan2(h.p.x,h.p.z)/(2*pi)+.5)*192-.5,v=(-h.p.y-45)/5-.5
  let U=Math.floor(u),V=Math.floor(v)
  let d=(.22+.78*h.l)*(h.thin?.43:.95)
  for(let j=V-1;j<=V+2;j++)for(let i=U-1;i<=U+2;i++){
   coverage[j*192+(i+192)%192]+=d*max(0,2-abs(u-i))*max(0,2-abs(v-j))
  }
 }
 for(let i=0;i<coverage.length;i++)occlusion[i]=Math.round(255*(1-exp(-.013*coverage[i])))
 roots.needsUpdate=true
}

function wearBeard(index,data){
 if(beard)beard.mesh.visible=false
 if(!beards.has(index)){
  const grown=growBeard(data.whiskers,data.fitted,index,tissue,deform)
  head.add(grown.mesh);beards.set(index,grown)
 }
 beard=beards.get(index);beard.mesh.visible=true
 activeSkin.uniforms.shaved.value=data.bareSkin
 activeSkin.uniforms.shorn.value=beard.mask
}
function skinTexture(image){
 const texture=new T.Texture(image)
 texture.flipY=false;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;texture.needsUpdate=true
 return texture
}
async function init(){
function tex(im){let m=new T.Texture(im);m.flipY=false;m.needsUpdate=true;return m}
let atlas=tex(ilyaPhoto)
let skin=activeSkin=new T.ShaderMaterial({
side:T.DoubleSide,
uniforms:{...deform,roots:{value:roots},shaved:{value:null},shorn:{value:null},sheet:{value:atlas},turn,look,lid,faceActing,activeCharacter},
vertexShader:tissue+`
attribute vec2 frontXY,sideXY,refXY;
attribute vec2 reverseMid,gridXY;varying vec2 grid;attribute vec3 rest;attribute vec4 anatomy;
varying vec2 F,S,R,opposite;
varying vec3 P,N,world,undistorted; varying vec4 region;
void main(){
grid=gridXY;region=anatomy;opposite=reverseMid;F=frontXY;S=sideXY;R=refXY;
P=rest*vec3(1.,-1.,1.);N=normal;
float anchored=smoothstep(456.,553.,P.y)*smoothstep(.08,.65,anatomy.w);
world=mix((modelMatrix*vec4(compress(position),1.)).xyz,rest,anchored);
undistorted=mix((modelMatrix*vec4(rest,1.)).xyz,rest,anchored);
gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`,
fragmentShader:`
uniform sampler2D sheet,roots;
uniform float turn,lid,activeCharacter;uniform vec2 look;uniform vec3 faceActing;
varying vec2 F,S,R,opposite;
varying vec3 P,N,world,undistorted; varying vec4 region;
float soft(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
${shavedSkin}
void main(){
 bare=bareSkin(P.z);
 float x=P.x,y=P.y,z=P.z,b=abs(x);
 float noise=fract(sin(dot(floor(vec2(atan(x,z)*390.,y*2.8)),vec2(12.9898,78.233)))*43758.5453)-.5;
 float view=sin(turn);
 vec2 eye=vec2(F.x<372.?278.:472.,299.);
 vec2 diff=F-eye;
 float radius=length(diff*vec2(.74,1.18));
 vec3 A=detail(F-look*soft(21.,11.,radius));
 float eyelid=soft(32.,14.,abs(diff.x))*soft(16.,9.,abs(diff.y))*smoothstep(.3,.99,lid);
 A=mix(A,detail(eye+vec2(diff.x,-18.+diff.y*.44)),eyelid*.87);
 vec3 B=detail(R);
 vec3 C=detail(view>=0.?S:opposite);
 float facing=cos(turn);
 float a=abs(view);
 float mid=soft(.26,.64,a)*soft(.962,.73,a);
 float side=soft(.758,.98,a);
 vec3 base=mix(mix(A,C,mid),B,side);
 // Blend the less visible temple into the adjacent view on large turns.
 float hidden=soft(.09,-.46,facing);
 float u=atan(x,-z)*133.;
 vec2 tiled=abs(mod(vec2(u+y*.15,y*1.21+34.),vec2(214.,266.))-vec2(107.,133.));
 vec3 occiput=detail(vec2(1519.,172.)+tiled);
 vec3 nape=detail(vec2(1609.,495.)+abs(mod(vec2(u,y)*1.32,vec2(218.,288.))-vec2(109.,144.)));
 if(activeCharacter>.5){
   occiput=detail(vec2(306.+52.*sin(x*.012),130.+38.*sin((y+z)*.028)));
   nape=detail(vec2(325.+63.*sin(x*.014),653.+13.*sin(y*.02)));
 }
 vec3 backSkin=mix(occiput,nape,soft(231.,384.,y))*(.94+.08*soft(130.,72.,b));
 float backEar=soft(131.,149.,b)*soft(222.,253.,y)*soft(369.,337.,y);
 backSkin=mix(backSkin,detail(vec2(1590.+(b-140.)*1.1,214.+(y-300.)*.74))*vec3(1.13,.98,.96),backEar);
 base=mix(base,backSkin,hidden*soft(85.,-6.,z));
 base=mix(base,backSkin,soft(0.,-.8,facing)*soft(-55.,-25.,z)*soft(100.,51.,z)*soft(341.,409.,y));
 float shade=texture2D(roots,vec2(atan(x,z)/6.2831853+.5,(y-45.)/320.)).r;
 base=mix(base,vec3(.155,.115,.098)+noise*.084,shade*.79);
 vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
 vec3 restN=normalize(cross(dFdx(undistorted),dFdy(undistorted)));
 vec3 key=normalize(vec3(-.45,.7,.66));
 float pressure=length(world-undistorted);
 float lighting=clamp(1.+.39*dot(normal-restN,key),.53,1.35);
 float highlight=pow(max(0.,dot(normal,normalize(vec3(-.25,.4,.87)))),27.);
 base*=lighting;
 base+=.042*highlight+vec3(.041,-.017,-.02)*smoothstep(6.,46.,pressure);
 float lipY=379.+.0015*x*x;
 float mouth=soft(53.-12.*faceActing.z,18.,b)*soft(185.,0.,abs(z-170.))*faceActing.x;
 float opening=soft(2.+8.*mouth,1.,abs(y-lipY-3.*mouth));
 base=mix(base,base*vec3(.48,.29,.30),mouth*opening*.74);
 float tearY=y-254.;
 float stain=exp(-pow((b-65.-tearY*.16)/16.,2.))*soft(0.,17.,tearY)*soft(114.,23.,tearY)*faceActing.y;
 base=mix(base,base*vec3(.98,.77,.73)+.018,stain*.43);
 gl_FragColor=vec4(base+noise*.008,1.);
}
`})
// One wrapped grid from the crown down to the bottom of the collar.
const cols=448, rows=284, seam=224, vertices=[], maps=[[],[],[],[]], ids=[], cells=[]
const ease=t=>cl(t)**2*(3-2*cl(t))
function readRow(a,y){
 let u=cl(.5+a/(2*pi))*W,v=cl((y-53)/438)*H,i=min(W-1,Math.floor(u)),j=min(H-1,Math.floor(v)),k=(i+j*(W+1))*9,l=k+9*(W+1)
 return Array.from({length:9},(_,n)=>mix(mix(model[k+n],model[k+n+9],u-i),mix(model[l+n],model[l+n+9],u-i),v-j)/14)
}
for(let j=0;j<=rows;j++)for(let i=0;i<cols;i++){
 let a=(2*i/cols-1)*pi,degrees=abs(a)*180/pi,cy=curve(cuts,degrees)[1],t=cl((j-seam)/(rows-seam))
 let yy=53+438*min(j,seam)/seam
 if(yy>287)yy=287+(cy-287)*(yy-287)/204
 let geo=readRow(a,yy),[x,y,z]=geo
 if(!j){x=0;z=-22}
 let mask=0,ex=0,ey=0,throat=0
 // Fold the skin out along the helix. Parameter u runs from behind the ear to the tragus.
 if(degrees>65&&degrees<150&&y>216&&y<388){
 let v=(y-305)/55,u=(z+22-10*v)/45,r=sqrt(u*u+v*v)
 let cap=ease((1.1-r)/.21)
 let helix=5.4*g((r-.80)/.095,0),bowl=-7*g((u-.16)/.32,v/.46)
 let fork=4*g((u+.21-.25*v)/.13,(v+.1)/.45)+3*g((u-.07+.41*v)/.13,(v+.38)/.25)
 let tragus=5*g((u-.47)/.17,(v-.12)/.21),lobe=5*g((u-.03)/.55,(v-.78)/.21)
 let outline=160-4*v-7*v*v-6*max(0,v)
 let lateral=outline-13.5*(u+.78)+helix+bowl+fork+tragus+lobe
 lateral=min(lateral,outline+1.8)
 let earX=1696+u*64+14*v,earY=368+v*82
 x=Math.sign(x)*mix(abs(x),lateral,cap)
 z=mix(z,(earX-1741)/1.54,cap)
 ex=earX;ey=earY;mask=ease((1.01-r)/.13)
 }
 if(t>0){
 let ahead=ease((118-degrees)/67),rear=ease((degrees-105)/50)
 let theta=a*(1-.48*(1-abs(a)/pi)),k=ease(t/.63),down=t*t*(2-t)
 let w=96-6*t*t+5*g((abs(theta)-.85+.28*t)/.18,(t-.53)/.45)
 let endX=w*sin(theta),endZ=(w+13*rear*(1-t))*cos(theta)-8*(1-t)
 let q=readRow(a,cy-5)
 let roll=t*(1-t)**4*6
 x=mix(x,endX,k)+(x-q[0])*roll
 z=mix(z,endZ,k)+(z-q[2])*roll
 y=mix(y,571,mix(t,down,ahead*.74))
 throat=t
 }
 let n=(j*cols+i)*6
 x=fitted[n]/32;y=-fitted[n+1]/32;z=fitted[n+2]/32
 for(let l=0;l<6;l++)geo[3+l]=registered[n+l]/14
 vertices.push(x,-y,z)
 for(let m=0;m<3;m++)maps[m].push(geo[3+m*2],geo[4+m*2])
 maps[3].push(ex,ey,mask,throat);cells.push(i,j)
 let d=j*cols+i,e=j*cols+(i+1)%cols
 if(j){let c=j===1?0:d-cols;ids.push(c,d,e);if(j!==1)ids.push(c,e,e-cols)}
}
let geometry=new T.BufferGeometry
geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
geometry.setIndex(ids);geometry.computeVertexNormals()
face=mesh(head,geometry,skin)
base=geometry.attributes.position.array.slice()
geometry.setAttribute('rest',new T.BufferAttribute(base,3))
;['frontXY','sideXY','refXY','anatomy'].forEach((key,i)=>geometry.setAttribute(key,new T.Float32BufferAttribute(maps[i],i===3?4:2)))
geometry.setAttribute('gridXY',new T.Float32BufferAttribute(cells,2))
let reverseUV=new Float32Array(vertices.length/3*2)
for(let j=0;j<=rows;j++)for(let i=0;i<cols;i++){
 let m=(j*cols+(cols-i)%cols)*6
 reverseUV[2*(j*cols+i)]=registered[m+2]/14
 reverseUV[2*(j*cols+i)+1]=registered[m+3]/14
}
geometry.setAttribute("reverseMid",new T.BufferAttribute(reverseUV,2))
initialAssets={fitted,registered,atlas,whiskers:ilyaBeard,bareSkin:skinTexture(bareImage)}
wearBeard(0,initialAssets)
const fromShare=loadSharedCut()??loadSavedCut()??{character:4}
if(fromShare&&!fromShare.character){
  style=fromShare.style
  makeHair(fromShare.lengths)
  if(fromShare.beard)beard.load(fromShare.beard)
  updateStyleButtons()
}else makeHair()
chair.disabled=false
chairStatus.textContent=""
requestAnimationFrame(frame)
if(fromShare?.character)switchCharacter(fromShare.character,fromShare)
}
const glasses=group(head)
glasses.visible=false
const frameMaterial=mat(0x292a27,.20,.34)
const tube=(coords,r)=>mesh(glasses,new T.TubeGeometry(new T.CatmullRomCurve3(coords.map(v=>new V(...v))),36,r,8,false),frameMaterial)
for(const side of [-1,1]){
 const outline=[[27,-242,179],[38,-268,176],[75,-278,166],[103,-265,151],[109,-236,140],[92,-227,148],[44,-228,168],[27,-242,179]]
 tube(outline.map(([x,y,z])=>[x*side,y,z]),3.1)
 tube([[109*side,-236,140],[132*side,-237,95],[147*side,-243,23]],2.4)
}
tube([[-28,-243,178],[0,-236,187],[28,-243,178]],2.8)
const acting=createActing(scene,head,surface)
const sound=$('#sound')
function updateSoundButton(){
  const muted=acting.voice.muted()
  sound.setAttribute('aria-pressed',String(muted))
  sound.title=muted?'Unmute reactions':'Mute reactions'
  sound.setAttribute('aria-label',sound.title)
}
sound.onclick=()=>{acting.voice.toggle();updateSoundButton()}
updateSoundButton()
const capeMaterial=mat(0x122e33,.17,.48)
capeMaterial.onBeforeCompile=shader=>{
 shader.uniforms.capePose=acting.capePose
 shader.vertexShader='uniform vec3 capePose;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
 #include <begin_vertex>
 float across=clamp(position.x/340.,-1.,1.);
 float clavicle=smoothstep(78.,245.,abs(position.x))*smoothstep(-850.,-612.,position.y);
 float shoulder=(.36*capePose.y+.68*capePose.x*across)*clavicle;
 transformed.y+=27.*shoulder+1.8*sin(capePose.z*2.12)*clavicle;
 transformed.z+=11.*shoulder;
 transformed.x-=across*5.*shoulder;
 `)
}
// Neck and the gathered satin cape
let cape=[[525,109,109],[539,133,123],[567,215,166],[605,327,211],[655,413,250],[760,481,316],[1100,615,400]]
grid(scene,320,100,(u,v)=>{let y=525+575*v,a=u*pi*2,[,w,h]=curve(cape,y),fold=cl(v*7)*(9*sin(19*a+v)+5*sin(35*a-v)+3*sin(59*a+3*v)+15*cos(8*a));return [(w+fold)*sin(a),y+29*cos(a),(h+fold)*cos(a)]},capeMaterial)
for(let [y,d,w,col] of [[497,37,115,0x102023],[500,4,116,0xf6e8c8],[529,3,116,0xc29259]]){
grid(scene,128,5,(u,v)=>{let a=2*pi*u;return [w*sin(a),y+d*v+29*cos(a),w*cos(a)]},mat(col))}
grid(scene,160,9,(u,v)=>{let a=u*pi*2,r=75+40*v;return [r*sin(a),500+29*cos(a)+10*(1-v),r*cos(a)]},mat(0x142326))
const palettes=styles.map(style=>style.palette)
function makeHair(lengths,exactLengths){
let seedState=22973671+8377*style
function strandRandom(){
  seedState^=seedState<<13
  seedState^=seedState>>>17
  seedState^=seedState<<5
  return (seedState>>>0)/4294967296
}
if(hairMesh){head.remove(hairMesh);hairMesh.geometry.dispose();hairMesh.material.dispose()}
hairs=[]
if(style===4){hairMesh=null;updateScalp();return}
let verts=[],colors=[],indices=[]
const fine=style>=5,short=isShortStyle(style)
for(let i=0;i<styles[style].attempts;i++){
let a=(strandRandom()*2-1)*pi,f=cos(a),s=sin(a),y=53.2+300*strandRandom(),fr=cl(f),limit=235-117*fr**2+97*max(0,-f)-20*exp(-((f-.22)**2)*48)
if(style===5 || style===9)limit+=7*fr+5*sin(a*6+.28)-13*g((fr-.53)/.18,0)
if(style===6 || style===7 || style===8)limit+=18*fr+16*sin(a*2+.46)
if(style===0)limit+=12*fr-29*g((fr-.79)/.16,0)+11*sin(6*a+1.4)+12*strandRandom()
if(y>limit+strandRandom()*9||y>231&&abs(abs(a)-1.84)<.32&&y>244+520*(abs(a)-1.84)**2)continue
let p=surface(a,y),n=surface(a+.002,y).sub(p).cross(surface(a,y-.1).sub(p)).normalize(),thin=style===0&&f>-.32&&abs(p.x)<(75+strandRandom()*54)*cl((f+.32)/.53)
if(thin&&strandRandom()>.19+abs(p.x)*.0019)continue
if(style===3&&abs(p.x)>28+strandRandom()*16)continue
const sidewall=cl((y-113)/133)*cl(abs(p.x)/105+.58*max(0,-f))
const alongRim=cl((limit-y)/59)
const partField=p.x+48+.19*(y-105)+10*sin((y-68)*.022)
if(style===6&&f>.12 && abs(partField)<2.4 && y<145)continue
if(style===5&&sidewall>.50 &&
  strandRandom()>cl(.28+alongRim*.69-(sidewall-.5)*.65))continue
let color=new T.Color(palettes[style][Math.floor(strandRandom()*5)]).multiplyScalar(.64+.58*strandRandom())
let temple=cl((y-131)/100)*cl((abs(p.x)-90)/30)
 if(!style){
 if(strandRandom()<temple*.47)color.setHex(0x99867a)
 color.multiplyScalar(1.18+.95*temple)
 }
 let len=style===0?(thin?5:6)+strandRandom()*9:style===1?55+strandRandom()*30:style===2?53+strandRandom()*38:style===3?71+strandRandom()*36:
  style===5?(20+9*strandRandom())*(1-.92*sidewall)*(.14+.86*alongRim):
  style===6?(43+strandRandom()*23)*(1-.84*sidewall):
  style===7?(49+strandRandom()*34)*(1-.65*sidewall):
  style===8?(52+strandRandom()*24)*(1-.79*sidewall):
  (19+strandRandom()*17)*(1-.72*sidewall)*(.34+.66*alongRim)
let seed=strandRandom()*6.28,side=new V(f,.5*sin(seed),-s).normalize(),dir=new V(-s*.25+.24+strandRandom()*.26,-.51,-.85).projectOnPlane(n).normalize()
if(!style){
 let comb=cl((132-y)/57)*cl(f*1.7)
 dir.lerp(new V(-.96,-.21,.23).projectOnPlane(n).normalize(),comb*.78)
 }
 if(fine){
 let leftOfPart=partField<0?-1:1
 const flow=style===6?new V(.89*leftOfPart,-.22,-.32):
  style===7?new V(-.32-.39*s,-.24+.10*sin(a*3),-.86):
  style===8?new V(.30,-.19,-.91):new V(.18,-.34,-.60)
 dir.copy(flow.projectOnPlane(n).normalize())
}
let start=verts.length/3,steps=style===2||style===7?8:fine?5:4,points=[]
for(let j=0;j<=steps;j++){
let t=j/steps,pt=n.clone().multiplyScalar(short?-.34:-.8)
if(!style)pt.addScaledVector(n,len*(t*.69-.43*t*t)).addScaledVector(dir,len*t*1.16).addScaledVector(side,sin(seed)*t*3+sin(t*5+seed)*1.3)
if(style===1)pt.addScaledVector(n,len*(1.7*t-1.14*t*t)).addScaledVector(new V(.91*fr,-.77*(1-fr)+.28*fr,-.55),len*t).addScaledVector(side,sin(seed)*7*t)
if(style===2)pt.addScaledVector(n,len*t*.86).addScaledVector(side,7*(sin(seed+18*t)-sin(seed))*t)
  .addScaledVector(new V(0,1,.45),7*(cos(seed+18*t)-cos(seed))*t)
if(style===3)pt.addScaledVector(n,len*t).addScaledVector(side,-p.x*.65*t+sin(seed)*t*14)
if(fine){
 const lift=short?len*(1.1*t-.4*t*t):len*(1.33*t-.92*t*t)
 pt.addScaledVector(n,lift).addScaledVector(dir,len*t*(short?.35:.95))
 if(style===7){
   const waveGuide=sin(a*13+(y-60)*.071)*2.6
   pt.addScaledVector(side,(6+3*cos(seed))*(sin(waveGuide+9*t)-sin(waveGuide))*t)
   pt.addScaledVector(n,3.8*(sin(waveGuide+8*t)-sin(waveGuide))*t)
 }
 if(style===6 || style===8)pt.addScaledVector(side,(sin(seed+3*t)-sin(seed))*2.2*t)
}
const strandWidth=short?(thin?.30:.62):
  fine?(style===7?1.12:.83):style===1?1.3:style===2?1.47:1.63
let radius=strandWidth*(1-.88*t),c=color.clone().multiplyScalar(.52+t*.74)
for(let sign of [-1,1]){
let offset=pt.clone().addScaledVector(side,radius*sign)
points.push(offset);verts.push(offset.x+p.x,offset.y+p.y,offset.z+p.z);colors.push(c.r,c.g,c.b)}
let k=start+j*2;if(j)indices.push(k-2,k-1,k,k,k-1,k+1)
}
const cell=haircutCell(p)
const remaining=lengths?.[cell]??exactLengths?.[hairs.length]??1
if(remaining!==1){
  points.forEach((offset,index)=>{
    const k=(start+index)*3
    verts[k]=p.x+offset.x*remaining
    verts[k+1]=p.y+offset.y*remaining
    verts[k+2]=p.z+offset.z*remaining
  })
}
hairs.push({p,n,thin,start,points,l:remaining,cell})}
updateScalp();let geo=new T.BufferGeometry()
geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setIndex(indices)
hairMesh=mesh(head,geo,flexible(new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:short,opacity:short?.88:1})))
}
const steel=mat(0xb9c8ca,.38,.24),dark=mat(0x142329,.24,.32),red=mat(0xe63820,.21,.3),gold=mat(0xffb43b,.27,.32)
let razor=group(scene),shears=group(scene)
function box(o,x,y,z,w,h,d,m){return mesh(o,new T.BoxGeometry(w,h,d),m,x,y,z)}
function oval(o,x,y,z,w,h,d,m){let q=mesh(o,new T.SphereGeometry(1,32,16),m,x,y,z);q.scale.set(w,h,d);return q}
oval(razor,0,-97,0,34,86,26,dark);oval(razor,0,-87,7,33,81,24,red)
box(razor,0,-30,2,66,31,36,dark);box(razor,0,-15,6,76,22,24,steel)
for(let i=-9;i<=9;i++)box(razor,i*4,-3,7,2.6,14,19,steel)
oval(razor,0,-83,31,9,23,4,dark);oval(razor,0,-77,35,6,10,3,steel)
for(let j=0;j<3;j++)box(razor,0,-120-j*6,29-j,9,2,3,steel)
razor.rotation.set(-.25,.43,.48)
let blades=[-1,1].map(s=>{
let o=group(shears);o.position.set(0,-72,3*s)
let blade=mesh(o,new T.ConeGeometry(6,95,5),steel,0,43);blade.scale.z=.4
box(o,0,-24,0,7,51,5,steel);mesh(o,new T.TorusGeometry(17,4,12,40),gold,-s*8,-62);return o})
oval(shears,0,-72,9,6,6,4,dark);shears.rotation.z=.69
let debris=[],bit=new T.BoxGeometry(2,8,1),bitMat=palettes.map(c=>mat(c[1]??0x1b1614))
const shareUI=bindShare({
 getState:()=>({style,strands:hairs,beard:beard?.cells(),character:currentCharacter,name:characterNames[currentCharacter]}),
 takePhoto:()=>capturePortrait(renderer,scene,cam,[razor,shears]),
 takeCard:()=>captureCard(renderer,scene,cam,[razor,shears],characterNames[currentCharacter]),
})
let lastCut=0,onBeard=false
const whiskerMat=new Map()
function drop(x,y,material,size=1){
if(debris.length>=170)return
let m=mesh(scene,bit,material,x,y,310);m.scale.setScalar(size);m.vel=new V(R()*180-90,R()*150,0);debris.push(m)}
function trim(){
let now=performance.now()
if(mode==='cut'&&now-lastCut<240)return
lastCut=now
let hit=0,radius=mode==='cut'?48:40
if(hairMesh){
let attr=hairMesh.geometry.attributes.position,tmp=new V()
for(let h of hairs){
if(h.l===0||h.n.x*sin(pivot.rotation.y)+h.n.z*cos(pivot.rotation.y)<-.16)continue
let where=false
for(let j=0;j<h.points.length;j+=4){
tmp.copy(h.points[j]).multiplyScalar(h.l).add(h.p).applyMatrix4(head.matrixWorld)
if((tmp.x-mouse.x)**2+(tmp.y-mouse.y)**2<radius**2){where=true;break}}
if(!where)continue
h.l=mode==='cut'?max(0,h.l-.34):0
h.points.forEach((p,j)=>attr.setXYZ(h.start+j,h.p.x+p.x*h.l,h.p.y+p.y*h.l,h.p.z+p.z*h.l))
if(hit++%29===0)drop(tmp.x,tmp.y,bitMat[style])
}
if(hit){updateScalp();attr.needsUpdate=true}}
if(beard){
const facial=beard.trim(head.matrixWorld,mouse.x,mouse.y,radius,mode==='cut'?.34:0)
onBeard=facial.touching
if(facial.hits){
hit+=facial.hits
if(!whiskerMat.has(currentCharacter))whiskerMat.set(currentCharacter,mat(beard.look.debris))
for(let i=0;i<min(9,facial.hits/40);i++)drop(mouse.x+(R()-.5)*radius*1.5,mouse.y+(R()-.5)*radius*1.5,whiskerMat.get(currentCharacter),beard.look.bit*(.6+.6*R()))
}}
if(hit){react=.65;shareUI.changed();remember();acting.react(mouse.x,mode==='cut'?.90:.63)}}
function size(){
let w=innerWidth,h=innerHeight
renderer.setPixelRatio(min(devicePixelRatio,2));renderer.setSize(w,h,false)
high=max(750,475*h/w);wide=high*w/h
let center=high*.5-(w<700?max(64,(high-700)*.39):22)
Object.assign(cam,{left:-wide/2,right:wide/2,top:high/2-center,bottom:-high/2-center});cam.updateProjectionMatrix()}
window.onresize=size;size()
let over=false,button=null
// The tool gives way to a normal pointer on and just around every button, also while held.
const toolCursor=()=>mode==='touch'?'grab':mode==='wig'?'default':'none'
function buttonAt(e){
if(down&&e.pointerType!=='mouse')return null
const pad=down?4:12
for(const el of document.querySelectorAll('.turn,nav button,header button,#styles button,#chair-picker select')){
const b=el.getBoundingClientRect()
if(b.width&&e.clientX>b.left-pad&&e.clientX<b.right+pad&&e.clientY>b.top-pad&&e.clientY<b.bottom+pad)return el}
return null}
function point(e){button=grab?null:buttonAt(e);canvas.style.cursor=button?'pointer':toolCursor()}
function move(e){point(e);mouse.set((e.clientX/innerWidth-.5)*wide/cam.zoom,(cam.top+cam.bottom)/2+(.5-e.clientY/innerHeight)*high/cam.zoom);over=true
if(down&&grab)delta.set(mouse.x-grab.x,mouse.y-grab.y,0).clampLength(0,78)}
canvas.onpointermove=move;canvas.onpointerleave=()=>over=false
canvas.onpointerdown=e=>{move(e);if(button?.matches('button')){button.click();return}
canvas.setPointerCapture(e.pointerId);down=true;lastCut=0;onBeard=false;acting.voice.unlock()
if(mode==='touch'){press();if(grab)acting.react(mouse.x,.35)}}
canvas.onpointerup=e=>{const el=down&&button;release();if(el&&el.matches('button'))el.click();point(e)}
canvas.onlostpointercapture=canvas.onpointercancel=()=>release()
function release(){down=false;grab=null;delta.set(0,0,0)}
$('#left').onclick=()=>yaw-=pi/4;$('#right').onclick=()=>yaw+=pi/4
addEventListener('keydown',e=>{if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||e.target.closest?.('select,input,textarea,dialog'))return
if(e.key==='ArrowLeft')$('#left').click();else if(e.key==='ArrowRight')$('#right').click()})
let hints={shave:'Drag the shaver over his hair or beard',cut:'Hold or drag to snip in stages',touch:'Press and pull his face'}
function select(m){mode=m;over=false
document.querySelectorAll('nav button').forEach(el=>el.classList.toggle('on',el.id===m))
$('#hint').hidden=m==='wig';$('#styles').hidden=m!=='wig';$('#hint').textContent=hints[m]
canvas.style.cursor=toolCursor()}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{select(b.id);if(mode==='wig'&&!style)change(1)})
const characterCache=new Map()
async function switchCharacter(index, incoming){
 if(!initialAssets||index<0||index>=characterKeys.length)return
 if(index===currentCharacter && !incoming && chair.getAttribute('aria-busy')!=='true')return
 const selection=++switchNumber
 chairStatus.textContent='Loading '+characterNames[index]+'…'
 chair.setAttribute('aria-busy','true')
 try{
  let data=initialAssets
  if(index){
   const key=characterKeys[index]
   const root='characters/'+key+'/'
   const embedded=document.getElementById('guest-'+key)
   const files=embedded?JSON.parse(embedded.textContent):null
   const url=(filename,type)=>files?'data:'+type+';base64,'+files[filename]:root+filename+'?v='+GUEST_VERSION
   if(!characterCache.has(index)){
    const bytes=async filename=>{
     const response=await fetch(url(filename,'application/octet-stream'),{signal:AbortSignal.timeout(15000)})
     if(!response.ok)throw new Error('Character file unavailable')
     return new Uint8Array(await response.arrayBuffer())
    }
    const file=async filename=>unpackMesh(await bytes(filename))
    const picture=async filename=>{
     const response=await fetch(url(filename,filename.endsWith('.webp')?'image/webp':'image/jpeg'),{signal:AbortSignal.timeout(15000)})
     if(!response.ok)throw new Error('Portrait unavailable')
     return createImageBitmap(await response.blob())
    }
    const [fitted,registered,photo,bare,whiskers]=await Promise.all([
     file('shape.pack'),file('projection.pack'),picture('sheet.jpg'),picture('shaved.webp'),bytes('beard.pack').then(unzip)
    ])
    const atlas=new T.Texture(photo)
    atlas.flipY=false;atlas.needsUpdate=true
    if(fitted.length!==initialAssets.fitted.length||registered.length!==initialAssets.registered.length)throw new Error('Wrong mesh size')
    characterCache.set(index,{fitted,registered,atlas,whiskers,bareSkin:skinTexture(bare)})
   }
   data=characterCache.get(index)
  }
  if(selection!==switchNumber)return
  edits.set(currentCharacter,{style,lengths:hairs.map(h=>h.l)})
  currentCharacter=index
  fitted=data.fitted;registered=data.registered
  activeSkin.uniforms.sheet.value=data.atlas
  activeCharacter.value=index
  acting.character(index)
  glasses.visible=index===3
  wearBeard(index,data)
  if(incoming)incoming.beard?beard.load(incoming.beard):beard.restore()
  const position=face.geometry.attributes.position
  const attributes=['frontXY','sideXY','refXY','reverseMid'].map(name=>face.geometry.attributes[name])
  for(let j=0;j<=284;j++)for(let i=0;i<448;i++){
   const vertex=j*448+i, k=vertex*6, reflected=(j*448+(448-i)%448)*6
   position.setXYZ(vertex,fitted[k]/32,fitted[k+1]/32,fitted[k+2]/32)
   for(let m=0;m<3;m++)attributes[m].setXY(vertex,registered[k+m*2]/14,registered[k+m*2+1]/14)
   attributes[3].setXY(vertex,registered[reflected+2]/14,registered[reflected+3]/14)
  }
  position.needsUpdate=true
  attributes.forEach(attribute=>attribute.needsUpdate=true)
  base.set(position.array);face.geometry.attributes.rest.needsUpdate=true
  face.geometry.computeVertexNormals()
  face.geometry.computeBoundingSphere()
  const stored=edits.get(index)
  style=incoming?.style??stored?.style??defaultStyle(index)
  makeHair(incoming?.lengths,stored?.lengths)
  updateStyleButtons()
  shareUI.reset()
  acting.reset()
  yaw=0
  chair.value=String(index)
  document.querySelector('#chair-status').textContent=characterNames[index]+' is in the chair.'
  remember()
 }catch(error){
  if(selection!==switchNumber)return
  document.querySelector('#chair-status').textContent='This character couldn’t load. Try again.'
  chair.value=String(currentCharacter)
  console.error(error)
 }finally{
  if(selection===switchNumber)chair.removeAttribute('aria-busy')
 }
}
// Fetch the guests as soon as someone reaches for the picker, so switching feels instant.
let guestsAhead=false
function fetchGuests(){
 if(guestsAhead||location.protocol==='file:')return
 guestsAhead=true
 for(const key of characterKeys.slice(1))for(const name of ['shape.pack','projection.pack','beard.pack','shaved.webp','sheet.jpg'])void fetch('characters/'+key+'/'+name+'?v='+GUEST_VERSION).catch(()=>{})
}
for(const type of ['pointerenter','pointerdown','focus'])chair.addEventListener(type,fetchGuests)
chair.onchange=()=>void switchCharacter(Number(chair.value))
function updateStyleButtons(){
 document.querySelectorAll('#styles button').forEach((button,index)=>button.classList.toggle('on',index===style))
}
var rememberTimer
function remember(){clearTimeout(rememberTimer);rememberTimer=setTimeout(()=>saveCut({style,strands:hairs,beard:beard?.cells(),character:currentCharacter}),400)}
function change(i){
 style=i;makeHair();updateStyleButtons();shareUI.changed();remember()
}
document.querySelectorAll('#styles button').forEach((b,i)=>b.onclick=()=>change(i))
$('#reset').onclick=()=>{beard?.restore();change(defaultStyle(currentCharacter));yaw=0;for(let m of debris)scene.remove(m);debris=[];acting.reset();shareUI.reset();select('shave')}
select(mode)
let last=0,next=3.7,anchor=new V,probe=new V
function frame(ms){
let dt=min(.06,(ms-last)/1000);last=ms;clock+=dt;let t=clock
if(t>next+.22)next=t+2.1+R()*3
blink=cl(1.32-abs(t-next)*10)
react=max(0,react-dt*1.1)
const toolDown=down && !button && (mode==='cut'||mode==='shave')
const aimedAtHair=toolDown && abs(mouse.x-pivot.position.x)<185 && mouse.y>-300 && mouse.y<40 || toolDown && onBeard
acting.update(dt,aimedAtHair,!!grab,wide/cam.zoom/2)
const expression=acting.state
blink=max(blink,cl(expression.wince))
faceActing.value.set(expression.mouth,expression.wet,expression.round)
pivot.rotation.y+= (yaw+expression.yaw+.026*sin(t*.93)+.011*sin(t*1.72)-pivot.rotation.y)*min(1,dt*8)
turn.value=pivot.rotation.y
lid.value=blink
look.value.lerp(new T.Vector2((over?2.8*mouse.x/200:sin(t*1.6)*1.1)-3*sin(turn.value),over?(-mouse.y-261)*.008:.3*sin(t*2.3)).clampLength(0,4),min(1,dt*13))
pivot.rotation.order="ZXY"
pivot.rotation.z=expression.roll-.003*sin(turn.value)+.012*sin(t*1.12)+.028*react
pivot.rotation.x=expression.tilt-.003*sin(turn.value)+.012*sin(t*1.8)+.031*react
pivot.position.x=expression.x
pivot.position.y=-265-expression.duck+2*sin(t*2)
cam.zoom+=(styleZoom(style)-cam.zoom)*min(1,dt*9);cam.updateProjectionMatrix()
pivot.updateMatrixWorld()

simulate(dt)
let pos=face.geometry.attributes.position,smile=(grab?react*8:react*1.4)+2*sin(t*1.6)-expression.mouth*7,brow=3*sin(t*1.9)+react*9-expression.wince*5
strandMotion.mood.value.set(smile/9,brow,expression.mouth,expression.pleading)
strandMotion.speech.value.set(expression.round,t,blink)
for(let i=0;i<pos.count;i++){
let x=base[i*3],y=-base[i*3+1],z=base[i*3+2]
if(z<69)continue
let b=abs(x),ey=y-261,xx=(b-64)/31
let dy=(blink*(fitted[i*6+3]+fitted[i*6+4])+smile/9*fitted[i*6+5])/32+brow*g(xx*.75,(y-222)/16)*cl((z-72)/55)
const jaw=expression.mouth*g(x/57,(y-398)/36)*cl((z-103)/42)
const innerBrow=expression.pleading*7*g((b-37)/25,(y-224)/14)
const lipTremor=expression.pleading*.55*sin(t*19)*g(x/45,(y-388)/14)
const lipRound=expression.round*g(x/54,(y-379)/17)*cl((z-120)/36)
pos.setXYZ(i,x*(1-.21*lipRound),-y+dy+innerBrow+lipTremor-8*jaw,z+2*jaw+5*lipRound)}
pos.needsUpdate=true
razor.visible=over&&!button&&mode==='shave';shears.visible=over&&!button&&mode==='cut'
razor.position.set(mouse.x,mouse.y,440);shears.position.set(mouse.x+17,mouse.y-19,440)
blades.forEach((o,j)=>o.rotation.z=(j?1:-1)*(down?.18+.17*cos(ms*.026):.3))
if(toolDown){
 trim()
 if(aimedAtHair && clock>1.6)acting.react(mouse.x,mode==='cut'?.63:.35)
}
debris=debris.filter(m=>{m.vel.y-=690*dt;m.position.addScaledVector(m.vel,dt);m.rotation.z+=dt*8;if(m.position.y<cam.bottom){scene.remove(m);return false}return true})
renderer.render(scene,cam);if(poster){const shown=poster;poster=null;shown.classList.add('done');setTimeout(()=>shown.remove(),400)}
requestAnimationFrame(frame)}
init()