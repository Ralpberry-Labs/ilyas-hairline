import {Audio, Video} from '@remotion/media';
import {AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame} from 'remotion';

export const frameRate = 24;
export const scenes = [
  {clip:'intro', duration:68, title:'Ilya’s\nHairline', line:'An interactive 3D barbershop', accent:'#edddbc'},
  {clip:'buzz', duration:85, title:'Give him\na buzz.', line:'Drag the shaver to clear a path.', accent:'#f5d8a2'},
  {clip:'copper', duration:44, title:'Copper\nsweep', line:'Try on a new wig.', accent:'#f8b488'},
  {clip:'curls', duration:44, title:'Black\ncurls', line:'Turn the chair for a closer look.', accent:'#cae1d5'},
  {clip:'punk', duration:78, title:'Snip the\nmohawk.', line:'Hold the scissors for a closer cut.', accent:'#f3b4ca'},
  {clip:'squish', duration:62, title:'Pull.\nRelease.', line:'His face springs back.', accent:'#cfe0bb'},
  {clip:'outro', duration:84, title:'Take the\nchair.', line:'Play Ilya’s Hairline in your browser.', accent:'#edddbc'},
];

export const durationInFrames = scenes.reduce((total, scene) => total + scene.duration, 0);

const Shot = ({scene}: {scene:typeof scenes[number]}) => {
  const frame = useCurrentFrame();
  const titleIn = interpolate(frame,[0,13],[0,1],{extrapolateRight:'clamp',easing:Easing.bezier(.17,.71,.26,1)});
  const lineIn = interpolate(frame,[5,18],[0,1],{extrapolateRight:'clamp',extrapolateLeft:'clamp'});
  const close = scene.clip==='outro';
  return (
    <AbsoluteFill style={{background:'#102c29',color:'#fff8e8',fontFamily:'Arial',display:'grid',
      gridTemplateColumns:'1.08fr 1fr',alignItems:'center',gap:56,padding:'80px 106px'}}>
      <div style={{position:'absolute',inset:0,background:'radial-gradient(ellipse at 80% 42%, #2e5b50 0%, transparent 65%)'}} />
      <div style={{zIndex:1,display:'flex',flexDirection:'column',alignItems:'flex-start',gap:32}}>
        {scene.clip!=='intro' ? <span style={{fontSize:24,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'#c4dfd3'}}>Ilya’s Hairline</span> : null}
        <div style={{width:84,height:6,background:scene.accent,borderRadius:8}} />
        <div style={{whiteSpace:'pre',fontFamily:'Georgia',fontWeight:700,fontStyle:'italic',
          color:scene.accent,fontSize:scene.clip==='intro'?150:118,lineHeight:.91,letterSpacing:-6,
          opacity:titleIn,translate:`0px ${14*(1-titleIn)}px`}}>
          {scene.title}
        </div>
        <div style={{fontSize:35,fontWeight:500,lineHeight:1.21,opacity:lineIn,maxWidth:550}}>{scene.line}</div>
        {close ? <div style={{color:'#d2eadf',fontSize:22,marginTop:8}}>Unofficial fan project</div> : null}
      </div>
      <div style={{zIndex:1,display:'flex',height:900,width:751,justifySelf:'end',overflow:'hidden',
        borderRadius:46,outline:'2px solid #689187',boxShadow:'0px 24px 96px #071d1a90'}}>
        <Video src={staticFile(`clips/${scene.clip}.mp4`)} style={{width:'100%',height:'100%',objectFit:'cover'}} />
      </div>
    </AbsoluteFill>
  );
};

export const Launch = () => (
  <AbsoluteFill>
    <Audio src={staticFile('score.wav')} volume={.8}/>
    {scenes.map((scene,i)=><Sequence key={scene.clip} name={scene.clip} from={scenes.slice(0,i).reduce((sum,s)=>sum+s.duration,0)}
      durationInFrames={scene.duration}><Shot scene={scene}/></Sequence>)}
  </AbsoluteFill>
);
