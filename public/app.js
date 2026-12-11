const byId = id => document.getElementById(id);
const video = byId('camera');
const cameraButton = byId('camera-toggle');
const cameraStatus = byId('camera-status');
const sampleCanvas = document.createElement('canvas');
sampleCanvas.width = 48;
sampleCanvas.height = 36;
const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
const demoSignal = [.16, .24, .55, .43, .37, .66, .50, .27];

let sessionId;
let limit = 8;
let completed = 0;
let timeline = [];
let stream;
let sampleTimer;
let pendingCamera = false;
let cameraGeneration = 0;
let previousFrame;
let movement = 0;
let turnPeak = 0;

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
  return source === 'camera' ? '카메라 움직임' : '시뮬레이션';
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
  const y = value => bottom - (bottom - top) * value;
  context.font = '10px monospace';
  context.fillStyle = '#aeb6a8';
  for (const line of [0, .5, 1]) {
    context.fillText(line.toFixed(1), 5, y(line) + 3);
    context.fillRect(left, y(line), right - left, 1);
  }
  context.textAlign = 'center';
  for (let turn = 1; turn <= limit; turn++) context.fillText(turn, x(turn), height - 6);

  timeline.forEach((sample, index) => {
    const previous = timeline[index - 1];
    const color = sample.source === 'camera' ? '#9ec7a9' : '#e5af70';
    if (previous?.source === sample.source && previous.turn + 1 === sample.turn) {
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(x(previous.turn), y(previous.value));
      context.lineTo(x(sample.turn), y(sample.value));
      context.stroke();
    }
    context.fillStyle = color;
    context.beginPath();
    context.arc(x(sample.turn), y(sample.value), 3.5, 0, 2 * Math.PI);
    context.fill();
  });
}

function sampleCamera() {
  if (video.readyState < 2) return;
  sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
  const frame = sampleContext.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
  if (previousFrame) {
    let change = 0;
    for (let i = 0; i < frame.length; i += 4) {
      const difference = .2126 * (frame[i] - previousFrame[i])
        + .7152 * (frame[i + 1] - previousFrame[i + 1])
        + .0722 * (frame[i + 2] - previousFrame[i + 2]);
      change += Math.abs(difference);
    }
    movement = Math.min(1, change / (frame.length / 4) / 30);
    turnPeak = Math.max(turnPeak, movement);
    cameraStatus.textContent = '움직임 ' + movement.toFixed(2);
  }
  previousFrame = frame;
}

function stopCamera(status = '시뮬레이션 신호') {
  cameraGeneration++;
  pendingCamera = false;
  clearInterval(sampleTimer);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.hidden = true;
  previousFrame = null;
  turnPeak = 0;
  movement = 0;
  cameraStatus.textContent = status;
  cameraButton.textContent = '카메라 켜기';
  cameraButton.disabled = false;
}

cameraButton.addEventListener('click', async () => {
  if (stream || pendingCamera) {
    stopCamera();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !sampleContext) {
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
    pendingCamera = false;
    cameraButton.textContent = '카메라 끄기';
    cameraStatus.textContent = '움직임 측정 중';
    sampleTimer = setInterval(sampleCamera, 160);
  } catch {
    if (generation === cameraGeneration) stopCamera('카메라를 사용할 수 없어 시뮬레이션 중입니다.');
  }
});
window.addEventListener('pagehide', () => stopCamera());

function finish(report) {
  stopCamera();
  byId('verdict').textContent = report.verdict;
  byId('truth').textContent = report.truth;
  fillList('hypotheses', [
    ...report.notebook.hypotheses,
    ...report.contradictions.map(item => item.text + ' · ' + item.earlier + '턴과 ' + item.turn + '턴'),
  ]);
  fillList('outcome', report.outcome);
  fillList('signal-values', timeline.map(item => item.turn + '턴 · ' + sourceLabel(item.source)
    + ' ' + item.value.toFixed(2)));
  fillList('checkpoints', report.notebook.checkpoints.length
    ? report.notebook.checkpoints.map(item => item.turn + '턴 · ' + sourceLabel(item.source)
      + ' +' + item.change.toFixed(2) + ' · ' + item.question)
    : ['급상승 체크포인트가 없습니다.']);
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
    formatTurn();
    showNotes({ statements: 0, presented: 0, checkpoints: 0 });
    show('room', '심문 진행 중');
    addMessage('interviewer', session.opening);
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
  sayError(null);
  try {
    const signal = stream && previousFrame
      ? { source: 'camera', value: turnPeak }
      : { source: 'demo', value: demoSignal[completed] };
    const result = await request('/api/answer', { id: sessionId, turn: completed + 1, reply, signal });
    turnPeak = movement;
    completed = result.turn;
    timeline = result.timeline;
    addMessage('player', reply);
    input.value = '';
    showNotes(result.notebook);
    if (result.report) {
      finish(result.report);
    } else {
      formatTurn();
      addMessage('interviewer', result.message);
      drawChart(byId('live-chart'));
      input.focus();
    }
  } catch (error) {
    sayError(error);
  } finally {
    input.readOnly = false;
    submit.disabled = false;
  }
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

request('/api/case').then(({ brief, turnLimit }) => {
  limit = turnLimit;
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
