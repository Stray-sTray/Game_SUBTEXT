const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = value => Number(value.toFixed(2));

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
  const strongReaction = Boolean(voiceRise || faceRise || activationHigh);
  const expressesDistress = sentiment.label === 'negative' || sentiment.label === 'mixed';
  const mode = expressesDistress && strongReaction ? 'grounding'
    : expressesDistress ? 'gentle'
    : strongReaction ? 'clarify'
    : sentiment.label === 'positive' ? 'receptive'
    : 'standard';
  return { turn, text: sentiment.label, voice, face, mode };
}
