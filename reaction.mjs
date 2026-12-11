const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = value => Number(value.toFixed(2));

export function mapEmotion({ voice, face, text }) {
  if (!voice && !face) return null;
  const arousal = Math.max(voice?.activation ?? 0, face?.activation ?? 0);
  const valence = face?.valence ?? ({ positive: .45, negative: -.45 })[text];
  if (valence === undefined) return null;
  const high = arousal >= .5;
  const label = valence >= .16 ? (high ? '기쁨·들뜸' : '안정·만족')
    : valence <= -.16 ? (high ? '긴장·불안' : '불편·침체')
    : high ? '중립·높은 Arousal' : '중립·낮은 Arousal';
  return { label, arousal: round(arousal), valence: round(valence), valenceSource: face ? 'face' : 'text' };
}

export function voiceResponse(signal) {
  if (!signal || ![signal.voicedMs, signal.energyVariation, signal.pitchVariation].every(Number.isFinite)
    || signal.voicedMs < 270 || signal.energyVariation < 0 || signal.pitchVariation < 0) return null;
  const energyVariation = clamp(signal.energyVariation, 0, 24);
  const pitchVariation = clamp(signal.pitchVariation, 0, 18);
  return {
    voicedMs: Math.min(67500, Math.round(signal.voicedMs)),
    energyVariation: round(energyVariation),
    pitchVariation: round(pitchVariation),
    activation: round(.55 * clamp(energyVariation / 9, 0, 1) + .45 * clamp(pitchVariation / 5, 0, 1)),
  };
}

export function assessReaction({ turn, sentiment, voice, face, previous }) {
  const voiceRise = voice && previous?.voice && voice.activation - previous.voice.activation >= .22;
  const faceRise = face && previous?.face && face.activation - previous.face.activation >= .23;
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
