import { arousalBoundary, mapEmotion, valenceBoundary, voiceResponse } from './affect.js';

export function createLiveAffect({ plot, marker, label, arousal, valence, source }) {
  let face = null;
  let voice = null;
  plot.style.setProperty('--neutral-width', valenceBoundary * 100 + '%');
  plot.style.setProperty('--arousal-line', (1 - arousalBoundary) * 100 + '%');

  function render() {
    const emotion = mapEmotion({ face, voice });
    label.textContent = emotion?.label ?? (voice ? '음성 Arousal 측정 중' : '측정 대기 중');
    arousal.textContent = (emotion?.arousal ?? voice?.activation)?.toFixed(2) ?? '—';
    valence.textContent = emotion?.valence.toFixed(2) ?? '—';
    source.textContent = face && voice ? '표정 + 음성'
      : face ? '표정'
      : voice ? '음성 · Valence를 보려면 카메라를 켜세요.'
      : '카메라를 켜거나 마이크로 답하면 표시됩니다.';
    marker.hidden = !emotion;
    if (emotion) {
      marker.style.left = (emotion.valence + 1) * 50 + '%';
      marker.style.top = (1 - emotion.arousal) * 100 + '%';
    }
  }

  render();
  return {
    setFace(sample) {
      face = sample;
      render();
    },
    setVoice(signal) {
      voice = voiceResponse(signal);
      render();
    },
  };
}
