import { calibrationDuration, createFaceCalibration, expressionScores, loadFaceLandmarker } from './expression.js';
import { createLiveAffect } from './live-affect.js';
import { recordingType } from './prosody.js';
import { setupSpeech } from './speech.js';

const byId = id => document.getElementById(id);
const video = byId('camera');
const cameraButton = byId('camera-toggle');
const cameraStatus = byId('camera-status');
const calibrationProgress = byId('calibration-progress');
const calibrationButton = byId('calibration-reset');
const faceCalibration = createFaceCalibration();
calibrationProgress.max = calibrationDuration;
const liveAffect = createLiveAffect({
  plot: byId('affect-plot'),
  marker: byId('affect-marker'),
  label: byId('affect-label'),
  arousal: byId('affect-arousal'),
  valence: byId('affect-valence'),
  source: byId('affect-source'),
});
const speech = setupSpeech({
  input: byId('reply'),
  mic: byId('voice-input'),
  play: byId('speak-question'),
  autoplay: byId('auto-speak'),
  liveToggle: byId('live-voice'),
  status: byId('speech-status'),
  preview: byId('speech-preview'),
  submit: () => byId('answer-form').requestSubmit(),
  cloudOption: byId('cloud-stt'),
  transcribe: transcribeVoice,
  onVoiceUpdate: liveAffect.setVoice,
});
const demoSignal = [.16, .24, .55, .43, .37, .66, .50, .27];
const demoValence = [.08, .01, -.34, -.12, -.04, -.22, -.18, .06];

let sessionId;
let limit = 8;
let completed = 0;
let timeline = [];
let stream;
let sampleTimer;
let pendingCamera = false;
let cameraGeneration = 0;
let detector;
let lastVideoTime = -1;
let lastFrameAt = 0;
const samples = { count: 0, valenceSum: 0, valencePeak: 0, arousalPeak: 0, calibrationId: null };
let configuredInterviewer = 'local';

async function request(path, data) {
  const response = await fetch(path, data === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

async function transcribeVoice(audio, signal) {
  const response = await fetch('/api/transcribe', { method: 'POST', signal, body: audio,
    headers: { 'Content-Type': audio.type, 'X-Subtext-Session': sessionId },
  });
  if (!response.ok) throw new Error('Gemini 음성 인식에 실패했습니다.');
  return (await response.json()).transcript;
}

function sayError(error) {
  byId('error').textContent = error?.message ?? '';
  byId('error').hidden = !error;
}

function show(panel, label) {
  for (const id of ['brief', 'room', 'result']) byId(id).hidden = id !== panel;
  byId('phase').textContent = label;
}

function fillList(id, values) {
  const list = byId(id);
  list.replaceChildren(...values.map(value => {
    const item = document.createElement('li');
    item.textContent = value;
    return item;
  }));
}

function showNotes(notes) {
  byId('notes').replaceChildren(...Object.entries({
    '기록된 진술': notes.statements,
    '제시된 증거': notes.presented,
    '반응 체크포인트': notes.checkpoints,
  }).flatMap(([label, value]) => {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    return [term, description];
  }));
}

function addMessage(speaker, text) {
  const message = document.createElement('li');
  message.className = speaker;
  const label = document.createElement('strong');
  label.textContent = speaker === 'player' ? '윤재현' : '심문관';
  const body = document.createElement('p');
  body.textContent = text;
  message.append(label, body);
  const list = byId('messages');
  list.append(message);
  list.scrollTop = list.scrollHeight;
}

function formatTurn() {
  byId('turn').textContent = '질문 ' + String(completed + 1).padStart(2, '0')
    + ' / ' + String(limit).padStart(2, '0');
}

function sourceLabel(source) {
  if (source === 'face') return '웹캠 표정';
  if (source === 'voice') return '음성';
  return source === 'camera' ? '카메라 움직임' : '시뮬레이션';
}

function describeSentiment({ label, cues }) {
  const name = { positive: '긍정', negative: '부정', mixed: '혼합', neutral: '중립' }[label];
  return name + (cues.length ? ' · ' + cues.join(', ') : '');
}

function describeVoice(voice) {
  return '음성 Arousal ' + voice.activation.toFixed(2)
    + ' · 세기 변화 ' + voice.energyVariation.toFixed(1) + ' dB'
    + ' · 높낮이 변화 ' + voice.pitchVariation.toFixed(1) + ' 반음';
}

function describeEmotion(emotion) {
  return emotion.label + ' · Arousal ' + emotion.arousal.toFixed(2)
    + ' · Valence ' + emotion.valence.toFixed(2)
    + (emotion.valenceSource === 'text' ? ' (텍스트 기준)' : ' (표정 기준)');
}

function describeDelivery(mode) {
  return { grounding: '숨 고르기', gentle: '부드러운 확인', clarify: '한 지점 재확인',
    receptive: '진술을 받아 이어 묻기', standard: '기본 질문' }[mode];
}

function resetSamples() {
  samples.count = 0;
  samples.valenceSum = 0;
  samples.valencePeak = 0;
  samples.arousalPeak = 0;
  samples.calibrationId = null;
}

function setInterviewer(mode) {
  byId('interviewer-mode').textContent = {
    gemini: 'Gemini 심문관',
    fallback: 'Gemini 응답 지연·오류 · 로컬 질문 사용',
    local: '로컬 규칙 심문관',
  }[mode];
}

function drawChart(canvas) {
  if (!canvas.clientWidth) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const density = window.devicePixelRatio || 1;
  canvas.width = width * density;
  canvas.height = height * density;
  const context = canvas.getContext('2d');
  context.scale(density, density);
  const left = 33;
  const right = width - 12;
  const top = 12;
  const bottom = height - 24;
  const x = turn => left + (right - left) * (turn - 1) / (limit - 1);
  const y = value => bottom - (bottom - top) * (value + 1) / 2;
  context.font = '10px monospace';
  context.fillStyle = '#aeb6a8';
  for (const line of [-1, 0, 1]) {
    context.fillText(String(line), 5, y(line) + 3);
    context.globalAlpha = line === 0 ? .6 : .25;
    context.fillRect(left, y(line), right - left, 1);
  }
  context.globalAlpha = 1;
  context.textAlign = 'center';
  for (let turn = 1; turn <= limit; turn++) context.fillText(turn, x(turn), height - 6);

  timeline.forEach((sample, index) => {
    const previous = timeline[index - 1];
    for (const [key, color] of [['value', '#e5af70'], ['valence', '#9ec7a9']]) {
      if (!Number.isFinite(sample[key])) continue;
      const prior = previous?.source === sample.source && previous.turn + 1 === sample.turn
        && previous.calibrationId === sample.calibrationId && previous[key];
      if (Number.isFinite(prior)) {
        context.strokeStyle = color;
        context.setLineDash(sample.source === 'demo' ? [3, 3] : []);
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(x(previous.turn), y(prior));
        context.lineTo(x(sample.turn), y(sample[key]));
        context.stroke();
      }
      context.fillStyle = color;
      context.beginPath();
      context.arc(x(sample.turn), y(sample[key]), 3.5, 0, 2 * Math.PI);
      context.fill();
    }
  });
}

function showCameraStatus(text) {
  if (cameraStatus.textContent !== text) cameraStatus.textContent = text;
}

function showCalibration(result) {
  calibrationProgress.hidden = result.state !== 'calibrating';
  if (result.state === 'ready') {
    liveAffect.setFace({ activation: result.arousal, valence: result.valence });
    showCameraStatus('영점 보정 완료 · 표정 추적 중');
    return;
  }
  liveAffect.setFace(null);
  if (result.state === 'searching') {
    showCameraStatus('얼굴을 찾는 중');
    return;
  }
  if (samples.calibrationId !== null) resetSamples();
  const seconds = Math.ceil(result.remainingMs / 1000);
  calibrationProgress.value = calibrationDuration - result.remainingMs;
  showCameraStatus(seconds ? '영점 보정 중 · 평소 표정 유지 ' + seconds + '초'
    : '영점 보정 중 · 표정 표본을 모으는 중');
}

function sampleCamera() {
  const now = performance.now();
  if (video.readyState < 2 || video.currentTime === lastVideoTime) {
    if (lastFrameAt && now - lastFrameAt >= 550) showCalibration(faceCalibration.update(null, null, now));
    return;
  }
  lastVideoTime = video.currentTime;
  lastFrameAt = now;
  try {
    const frame = detector.detectForVideo(video, now);
    const result = faceCalibration.update(expressionScores(frame.faceBlendshapes[0]?.categories),
      frame.faceLandmarks[0], now);
    showCalibration(result);
    if (result.state !== 'ready' || byId('submit').disabled) return;
    if (samples.calibrationId !== result.calibrationId) resetSamples();
    samples.calibrationId = result.calibrationId;
    samples.count++;
    samples.valenceSum += result.valence;
    if (Math.abs(result.valence) > Math.abs(samples.valencePeak)) samples.valencePeak = result.valence;
    samples.arousalPeak = Math.max(samples.arousalPeak, result.arousal);
  } catch {
    stopCamera('표정 추적을 중단했습니다 · 시뮬레이션 모드');
  }
}

function stopCamera(status = '시뮬레이션 신호') {
  cameraGeneration++;
  pendingCamera = false;
  clearInterval(sampleTimer);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.hidden = true;
  detector?.close();
  detector = null;
  lastVideoTime = -1;
  lastFrameAt = 0;
  faceCalibration.reset();
  resetSamples();
  liveAffect.setFace(null);
  calibrationProgress.hidden = true;
  calibrationButton.hidden = true;
  cameraStatus.textContent = status;
  cameraButton.textContent = '카메라 켜기';
  cameraButton.disabled = false;
}

cameraButton.addEventListener('click', async () => {
  if (stream || pendingCamera) {
    stopCamera();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    stopCamera('카메라를 사용할 수 없어 시뮬레이션 중입니다.');
    return;
  }
  const generation = ++cameraGeneration;
  pendingCamera = true;
  cameraButton.textContent = '카메라 요청 취소';
  cameraStatus.textContent = '카메라 권한 요청 중';
  try {
    const requested = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    if (generation !== cameraGeneration) {
      requested.getTracks().forEach(track => track.stop());
      return;
    }
    stream = requested;
    requested.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
      if (generation === cameraGeneration) stopCamera('연결이 끊겨 시뮬레이션 중입니다.');
    }));
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (generation !== cameraGeneration) return;
    cameraStatus.textContent = '표정 분석 모델을 불러오는 중';
    const loaded = await loadFaceLandmarker();
    if (generation !== cameraGeneration) {
      loaded.close();
      return;
    }
    detector = loaded;
    pendingCamera = false;
    cameraButton.textContent = '카메라 끄기';
    showCameraStatus('얼굴을 찾는 중');
    calibrationButton.hidden = false;
    sampleTimer = setInterval(sampleCamera, 160);
  } catch {
    if (generation === cameraGeneration) {
      stopCamera('카메라 또는 표정 모델을 사용할 수 없어 시뮬레이션 중입니다.');
    }
  }
});

calibrationButton.addEventListener('click', () => {
  faceCalibration.reset();
  resetSamples();
  showCalibration({ state: 'searching' });
});
window.addEventListener('pagehide', () => {
  stopCamera();
  speech.stop();
});

function turnSignal() {
  if (!stream && !pendingCamera) {
    return { source: 'demo', value: demoSignal[completed], valence: demoValence[completed] };
  }
  if (!samples.count) return null;
  return {
    source: 'face',
    calibrationId: samples.calibrationId,
    value: samples.arousalPeak,
    valence: .65 * samples.valenceSum / samples.count + .35 * samples.valencePeak,
  };
}

function finish(report) {
  stopCamera();
  speech.stop();
  byId('verdict').textContent = report.verdict;
  byId('truth').textContent = report.truth;
  fillList('hypotheses', [
    ...report.notebook.hypotheses,
    ...report.contradictions.map(item => item.text + ' · ' + item.earlier + '턴과 ' + item.turn + '턴'),
  ]);
  fillList('outcome', report.outcome);
  const samplesByTurn = new Map(timeline.map(sample => [sample.turn, sample]));
  fillList('signal-values', Array.from({ length: limit }, (_, index) => {
    const turn = index + 1;
    const item = samplesByTurn.get(turn);
    if (!item) return turn + '턴 · 측정값 없음';
    const valence = item.valence === undefined ? '' : ' · Valence ' + item.valence.toFixed(2);
    return turn + '턴 · ' + sourceLabel(item.source) + ' · Arousal ' + item.value.toFixed(2) + valence;
  }));
  fillList('checkpoints', report.notebook.checkpoints.length
    ? report.notebook.checkpoints.map(item => item.turn + '턴 · ' + sourceLabel(item.source)
      + ' +' + item.change.toFixed(2) + ' · ' + item.question)
    : ['급상승 체크포인트가 없습니다.']);
  fillList('sentiment-results', report.notebook.sentiments.map((item, index) => {
    const reaction = report.notebook.reactions[index];
    const details = [item.turn + '턴', describeSentiment(item)];
    if (reaction.voice) details.push(describeVoice(reaction.voice));
    if (reaction.emotion) details.push(describeEmotion(reaction.emotion));
    if (index < limit - 1) details.push(describeDelivery(reaction.mode));
    return details.join(' · ');
  }));
  byId('report-json').textContent = JSON.stringify(report.notebook, null, 2);
  show('result', '심문 종료');
  drawChart(byId('report-chart'));
  byId('result-title').focus();
}

byId('start').addEventListener('click', async () => {
  byId('start').disabled = true;
  sayError(null);
  try {
    const session = await request('/api/session', {});
    sessionId = session.id;
    completed = 0;
    timeline = [];
    byId('messages').replaceChildren();
    byId('reply').value = '';
    speech.clearVoiceSignal();
    byId('latest-sentiment').textContent = '';
    byId('voice-reaction').textContent = '';
    byId('emotion-reaction').textContent = '';
    formatTurn();
    showNotes({ statements: 0, presented: 0, checkpoints: 0 });
    setInterviewer(configuredInterviewer);
    show('room', '심문 진행 중');
    addMessage('interviewer', session.opening);
    speech.setQuestion(session.opening);
    drawChart(byId('live-chart'));
    byId('room-title').focus();
  } catch (error) {
    sayError(error);
  } finally {
    byId('start').disabled = false;
  }
});

byId('answer-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = byId('reply');
  const submit = byId('submit');
  if (submit.disabled) return;
  const reply = input.value.trim();
  if (!reply) {
    sayError(new Error('답변을 입력해 주세요.'));
    input.focus();
    return;
  }
  input.readOnly = true;
  submit.disabled = true;
  submit.textContent = '진술 처리 중…';
  speech.setSubmitting(true);
  sayError(null);
  let nextQuestion;
  try {
    const result = await request('/api/answer', {
      id: sessionId, turn: completed + 1, reply, signal: turnSignal(), voiceSignal: speech.voiceSignal(reply),
    });
    resetSamples();
    completed = result.turn;
    timeline = result.timeline;
    addMessage('player', reply);
    input.value = '';
    speech.clearVoiceSignal();
    showNotes(result.notebook);
    byId('latest-sentiment').textContent = '최근 진술 · ' + describeSentiment(result.sentiment);
    byId('voice-reaction').textContent = result.reaction.voice ? describeVoice(result.reaction.voice) : '';
    byId('emotion-reaction').textContent = result.reaction.emotion ? describeEmotion(result.reaction.emotion) : '';
    if (result.report) {
      finish(result.report);
    } else {
      if (result.turn < limit - 1) setInterviewer(result.interviewer);
      formatTurn();
      addMessage('interviewer', result.message);
      nextQuestion = { text: result.message, mode: result.reaction.mode };
      drawChart(byId('live-chart'));
      input.focus();
    }
  } catch (error) {
    speech.stop('진술을 전송하지 못했습니다. 입력 내용을 확인한 뒤 다시 제출하세요.');
    sayError(error);
  } finally {
    input.readOnly = false;
    submit.disabled = false;
    submit.textContent = '진술 제출 ↗';
    speech.setSubmitting(false);
  }
  if (nextQuestion) speech.setQuestion(nextQuestion.text, nextQuestion.mode);
});

byId('reset').addEventListener('click', () => {
  sayError(null);
  show('brief', '사건 브리핑');
  byId('start').focus();
});

for (const id of ['live-chart', 'report-chart']) {
  const canvas = byId(id);
  new ResizeObserver(() => drawChart(canvas)).observe(canvas);
}

request('/api/case').then(({ brief, turnLimit, interviewer, audioTranscription }) => {
  limit = turnLimit;
  configuredInterviewer = interviewer;
  byId('gemini-notice').hidden = interviewer !== 'gemini';
  const cloudInput = Boolean(audioTranscription && recordingType(window));
  byId('cloud-stt-option').hidden = !cloudInput;
  byId('cloud-stt').checked = cloudInput;
  speech.refresh();
  byId('case-id').textContent = brief.id;
  const titleWords = brief.title.split(' ');
  byId('case-title').replaceChildren(titleWords[0], document.createElement('br'), ' ' + titleWords.slice(1).join(' '));
  byId('case-subtitle').textContent = brief.subtitle;
  byId('intro').textContent = brief.intro;
  byId('objective').textContent = brief.objective;
  fillList('memory', brief.memory);
  fillList('room-memory', brief.memory);
  byId('start').disabled = false;
}).catch(sayError);
