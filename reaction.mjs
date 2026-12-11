import { mapEmotion } from './public/affect.js';

export { mapEmotion, voiceResponse } from './public/affect.js';

export function assessReaction({ turn, sentiment, voice, face, previous }) {
  const voiceRise = voice && previous?.voice && voice.activation - previous.voice.activation >= .22;
  const faceRise = face && previous?.face && face.calibrationId === previous.face.calibrationId
    && face.activation - previous.face.activation >= .23;
  const activationHigh = (voice?.activation ?? 0) >= .65 || (face?.activation ?? 0) >= .65;
  const emotion = mapEmotion({ voice, face, text: sentiment.label });
  const strongReaction = Boolean(voiceRise || faceRise || activationHigh || emotion?.label === '긴장·불안');
  const expressesDistress = sentiment.label === 'negative' || sentiment.label === 'mixed'
    || (emotion?.valence ?? 0) <= -.16;
  const mode = expressesDistress && strongReaction ? 'grounding'
    : expressesDistress ? 'gentle'
    : strongReaction ? 'clarify'
    : sentiment.label === 'positive' || (emotion?.valence ?? 0) >= .16 ? 'receptive'
    : 'standard';
  return { turn, text: sentiment.label, voice, face, emotion, mode };
}
