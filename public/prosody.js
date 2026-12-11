const interval = 45;

export function voiceFrame(samples, sampleRate) {
  const stride = 4;
  const frame = new Float32Array(Math.floor(samples.length / stride));
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    frame[i] = (samples[i * stride] + samples[i * stride + 1]
      + samples[i * stride + 2] + samples[i * stride + 3]) / stride;
    sum += frame[i];
  }
  const mean = sum / frame.length;
  let energy = 0;
  for (let i = 0; i < frame.length; i++) {
    frame[i] -= mean;
    energy += frame[i] ** 2;
  }
  const db = 10 * Math.log10(energy / frame.length);
  if (db < -57 || !Number.isFinite(db)) return null;

  const rate = sampleRate / stride;
  const firstLag = Math.max(2, Math.floor(rate / 380));
  const lastLag = Math.min(Math.ceil(rate / 70), Math.floor(frame.length / 2));
  let previous = 0;
  let rising = false;
  let pitch = null;
  for (let lag = firstLag; lag <= lastLag; lag++) {
    let product = 0;
    let left = 0;
    let right = 0;
    for (let i = 0; i < frame.length - lastLag; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      product += a * b;
      left += a * a;
      right += b * b;
    }
    const correlation = product / Math.sqrt(left * right);
    if (rising && correlation < previous && previous >= .68) {
      pitch = rate / (lag - 1);
      break;
    }
    rising = correlation > previous;
    previous = correlation;
  }
  return { db, pitch };
}

export function summarizeVoice(frames) {
  const voiced = frames.filter(frame => Number.isFinite(frame.pitch));
  if (voiced.length < 6) return null;
  const deviation = values => {
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length);
  };
  return {
    voicedMs: voiced.length * interval,
    energyVariation: deviation(voiced.map(frame => frame.db)),
    pitchVariation: deviation(voiced.map(frame => 12 * Math.log2(frame.pitch / 100))),
  };
}

export function captureVoice(browser) {
  const AudioContext = browser.AudioContext ?? browser.webkitAudioContext;
  if (!AudioContext || !browser.navigator?.mediaDevices?.getUserMedia) return null;
  const frames = [];
  let context;
  let stream;
  let timer;
  let stopped = false;

  function finish() {
    if (stopped) return null;
    stopped = true;
    clearInterval(timer);
    stream?.getTracks().forEach(track => track.stop());
    if (context && context.state !== 'closed') context.close().catch(() => {});
    return summarizeVoice(frames);
  }

  const open = async () => {
    try {
      const captured = await browser.navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
        video: false,
      });
      if (stopped) {
        captured.getTracks().forEach(track => track.stop());
        return;
      }
      stream = captured;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      timer = setInterval(() => {
        if (context.state !== 'running' || frames.length >= 1500) return;
        analyser.getFloatTimeDomainData(samples);
        const frame = voiceFrame(samples, context.sampleRate);
        if (frame) frames.push(frame);
      }, interval);
    } catch {
      finish();
    }
  };

  try {
    context = new AudioContext();
    context.resume().catch(finish);
    void open();
    return { finish };
  } catch {
    finish();
    return null;
  }
}
