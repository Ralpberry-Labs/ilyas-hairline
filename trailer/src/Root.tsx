import {Composition} from 'remotion';
import {Launch, durationInFrames, frameRate} from './Composition';

export const RemotionRoot = () => (
  <Composition id="IlyasHairline" component={Launch} durationInFrames={durationInFrames}
    fps={frameRate} width={1920} height={1080} />
);
