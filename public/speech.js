import { captureVoice } from './prosody.js';

const recognitionErrors = {
  'not-allowed': '마이크 권한이 필요합니다.',
  'service-not-allowed': '브라우저에서 음성 인식 서비스를 사용할 수 없습니다.',
  'audio-capture': '사용할 수 있는 마이크가 없습니다.',
  'no-speech': '음성을 듣지 못했습니다. 다시 시도해 주세요.',
  network: '음성 인식 서비스에 연결할 수 없습니다.',
};

export function setupSpeech({ input, mic, play, autoplay, liveToggle, status, preview, submit }, browser = window) {
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const synthesis = browser.speechSynthesis;
  const Utterance = browser.SpeechSynthesisUtterance;
  const canSpeak = Boolean(synthesis && Utterance);
  let recognition;
  let speaking;
  let nextListen;
  let question = '';
  let delivery = 'standard';
  let voiceDraft;
  let live = false;
  let submitting = false;
  let silenceRetries = 0;

  function updateControls() {
    play.disabled = !canSpeak || !question || submitting || Boolean(recognition);
    play.textContent = speaking ? '음성 재생 중지' : '질문 듣기';
    autoplay.disabled = !canSpeak || live || submitting;
    liveToggle.disabled = !Recognition || !canSpeak || !question || (submitting && !live);
    liveToggle.textContent = live ? '실시간 대화 끄기' : '실시간 대화 켜기';
    liveToggle.setAttribute('aria-pressed', String(live));
    mic.disabled = !Recognition || submitting || Boolean(recognition?.finishing);
    mic.textContent = recognition
      ? (recognition.finishing ? '음성 처리 중…' : '음성 입력 끝내기')
      : live && speaking ? '질문 끊고 답하기' : '마이크로 답하기';
  }

  function cancelListening() {
    clearTimeout(nextListen);
    const active = recognition;
    recognition = null;
    active?.capture?.finish();
    active?.engine.abort();
    preview.textContent = '';
  }

  function stopSpeaking() {
    if (!speaking) return;
    speaking = null;
    synthesis.cancel();
  }

  function stop(message = '') {
    live = false;
    cancelListening();
    stopSpeaking();
    status.textContent = message;
    updateControls();
  }

  function queueListening() {
    clearTimeout(nextListen);
    if (live && !submitting) nextListen = setTimeout(startRecognition, 220);
  }

  function speakQuestion() {
    if (!canSpeak || recognition || submitting || !question) return;
    clearTimeout(nextListen);
    stopSpeaking();
    const utterance = new Utterance(question.replace(/^\[E-\d+\]\s*/, ''));
    utterance.lang = 'ko-KR';
    utterance.rate = { grounding: .82, gentle: .88, clarify: .91, standard: .95 }[delivery] ?? .95;
    const voices = synthesis.getVoices().filter(voice => /^ko(?:[-_]|$)/i.test(voice.lang));
    const voice = voices.find(item => item.localService) ?? voices[0];
    if (voice) utterance.voice = voice;

    function finish(error) {
      if (speaking !== utterance) return;
      speaking = null;
      status.textContent = error
        ? '질문 음성을 재생하지 못했습니다. 화면의 질문에 답할 수 있습니다.'
        : '';
      updateControls();
      queueListening();
    }

    utterance.onend = () => finish(false);
    utterance.onerror = () => finish(true);
    speaking = utterance;
    status.textContent = '심문관이 말하는 중…';
    updateControls();
    try {
      synthesis.speak(utterance);
    } catch {
      finish(true);
    }
  }

  function completeRecognition(active) {
    if (recognition !== active) return;
    recognition = null;
    const signal = active.capture?.finish();
    preview.textContent = '';
    updateControls();

    if (active.error && active.error !== 'no-speech') {
      stop(recognitionErrors[active.error] ?? '음성 인식을 계속할 수 없습니다.');
      return;
    }
    if (!active.transcript) {
      if (live && silenceRetries < 2) {
        silenceRetries++;
        status.textContent = '음성을 기다리는 중…';
        queueListening();
      } else {
        stop(recognitionErrors['no-speech']);
      }
      return;
    }

    const existing = input.value.trimEnd();
    const reply = existing ? existing + ' ' + active.transcript : active.transcript;
    input.value = reply.slice(0, input.maxLength);
    voiceDraft = !existing && signal ? { reply: input.value.trim(), signal } : null;
    silenceRetries = 0;
    if (live && reply.length <= input.maxLength) {
      submit();
    } else if (live) {
      stop('진술이 600자를 넘었습니다. 편집한 뒤 제출하세요.');
      input.focus();
    } else {
      status.textContent = '음성을 추가했습니다. 확인한 뒤 제출하세요.';
      input.focus();
    }
  }

  function endListening(active) {
    if (recognition !== active || active.finishing) return;
    active.finishing = true;
    status.textContent = '음성 처리 중…';
    updateControls();
    active.engine.stop();
  }

  function startRecognition() {
    if (!Recognition || submitting || input.readOnly || recognition) return;
    clearTimeout(nextListen);
    stopSpeaking();
    try {
      const engine = new Recognition();
      const active = { engine, transcript: '', error: null, finishing: false };
      recognition = active;
      engine.lang = 'ko-KR';
      engine.continuous = false;
      engine.interimResults = live;
      engine.onresult = event => {
        if (recognition !== active) return;
        const results = Array.from(event.results);
        active.transcript = results.filter(result => result.isFinal)
          .map(result => result[0].transcript.trim()).filter(Boolean).join(' ');
        if (live) {
          preview.textContent = results.map(result => result[0].transcript.trim())
            .filter(Boolean).join(' ');
        }
      };
      engine.onspeechend = () => {
        if (live) endListening(active);
      };
      engine.onerror = event => {
        if (recognition === active) active.error = event.error;
      };
      engine.onend = () => completeRecognition(active);
      engine.start();
      active.capture = captureVoice(browser);
      status.textContent = '듣는 중…';
      updateControls();
    } catch {
      stop('음성 입력을 시작하지 못했습니다.');
    }
  }

  mic.addEventListener('click', () => {
    if (recognition) endListening(recognition);
    else if (live && speaking) {
      stopSpeaking();
      status.textContent = '마이크를 여는 중…';
      updateControls();
      queueListening();
    } else startRecognition();
  });

  play.addEventListener('click', () => {
    if (speaking) {
      stopSpeaking();
      status.textContent = '';
      updateControls();
      queueListening();
    } else speakQuestion();
  });

  autoplay.addEventListener('change', () => {
    if (autoplay.checked) speakQuestion();
    else {
      stopSpeaking();
      status.textContent = '';
      updateControls();
    }
  });

  liveToggle.addEventListener('click', () => {
    if (live) {
      stop('실시간 대화를 중지했습니다.');
      return;
    }
    if (input.value.trim()) {
      status.textContent = '현재 초안을 제출하거나 비운 뒤 실시간 대화를 시작하세요.';
      return;
    }
    cancelListening();
    live = true;
    silenceRetries = 0;
    speakQuestion();
  });

  input.addEventListener('input', () => {
    voiceDraft = null;
    if (live) stop('텍스트를 편집하는 동안 실시간 대화를 일시 중지했습니다.');
  });

  updateControls();

  return {
    setQuestion(text, mode = 'standard') {
      stopSpeaking();
      status.textContent = Recognition ? '' : '이 브라우저는 음성 입력을 지원하지 않습니다.';
      question = text;
      delivery = mode;
      silenceRetries = 0;
      updateControls();
      if (live || autoplay.checked) speakQuestion();
    },
    voiceSignal(reply) {
      return voiceDraft && voiceDraft.reply === reply ? voiceDraft.signal : null;
    },
    clearVoiceSignal() {
      voiceDraft = null;
    },
    setSubmitting(value) {
      submitting = value;
      if (submitting) {
        cancelListening();
        stopSpeaking();
        status.textContent = '심문관이 진술을 검토하는 중…';
      }
      updateControls();
    },
    stop,
  };
}
