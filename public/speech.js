import { captureVoice, recordingType } from './prosody.js';

const recognitionErrors = {
  'not-allowed': '마이크 권한이 필요합니다.',
  'service-not-allowed': '브라우저에서 음성 인식 서비스를 사용할 수 없습니다.',
  'audio-capture': '사용할 수 있는 마이크가 없습니다.',
  'no-speech': '음성을 듣지 못했습니다. 다시 시도해 주세요.',
  network: '음성 인식 서비스에 연결할 수 없습니다.',
};

export function setupSpeech({ input, mic, play, autoplay, liveToggle, status, preview, submit,
  cloudOption, transcribe, onVoiceUpdate }, browser = window) {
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

  function cloudEnabled() {
    return Boolean(cloudOption?.checked && transcribe && recordingType(browser));
  }

  function updateControls() {
    const canListen = Boolean(Recognition) || cloudEnabled();
    play.disabled = !canSpeak || !question || submitting || Boolean(recognition);
    play.textContent = speaking ? '음성 재생 중지' : '질문 듣기';
    autoplay.disabled = !canSpeak || live || submitting;
    if (cloudOption) cloudOption.disabled = Boolean(recognition) || submitting;
    liveToggle.disabled = !canListen || !canSpeak || !question || (submitting && !live);
    liveToggle.textContent = live ? '실시간 대화 끄기' : '실시간 대화 켜기';
    liveToggle.setAttribute('aria-pressed', String(live));
    mic.disabled = !canListen || submitting || Boolean(recognition?.finishing);
    mic.textContent = recognition
      ? (recognition.finishing ? '음성 처리 중…' : '음성 입력 끝내기')
      : live && speaking ? '질문 끊고 답하기' : '마이크로 답하기';
  }

  function cancelListening() {
    clearTimeout(nextListen);
    const active = recognition;
    recognition = null;
    active?.upload?.abort();
    active?.capture?.finish();
    if (active?.started && !active.engineEnded) active.engine.abort();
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

  async function completeRecognition(active) {
    if (recognition !== active || active.complete) return;
    active.complete = true;
    active.finishing = true;
    const signal = active.capture?.finish();
    let transcript = active.transcript;
    let source = '브라우저 인식';
    if (active.capture?.recording) {
      status.textContent = 'Gemini가 음성을 전사하는 중…';
      updateControls();
      const audio = await active.capture.recording;
      if (recognition !== active) return;
      if (audio) {
        try {
          active.upload = new AbortController();
          const improved = await transcribe(audio, active.upload.signal);
          if (recognition !== active) return;
          if (improved) {
            transcript = improved;
            source = 'Gemini 인식';
          }
        } catch {
          if (recognition !== active) return;
          source = '브라우저 예비 인식';
        }
      }
    }
    recognition = null;
    preview.textContent = '';
    updateControls();

    if (!transcript && active.error && active.error !== 'no-speech') {
      stop(recognitionErrors[active.error] ?? '음성 인식을 계속할 수 없습니다.');
      return;
    }
    if (!transcript) {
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
    const reply = existing ? existing + ' ' + transcript : transcript;
    input.value = reply.slice(0, input.maxLength);
    voiceDraft = !existing && signal ? { reply: input.value.trim(), signal } : null;
    silenceRetries = 0;
    if (live && reply.length <= input.maxLength) {
      submit();
    } else if (live) {
      stop('진술이 600자를 넘었습니다. 편집한 뒤 제출하세요.');
      input.focus();
    } else {
      status.textContent = source + ' · 내용을 확인한 뒤 제출하세요.';
      input.focus();
    }
  }

  function endListening(active) {
    if (recognition !== active || active.finishing) return;
    active.finishing = true;
    status.textContent = '음성 처리 중…';
    updateControls();
    if (active.started && !active.engineEnded) active.engine.stop();
    else void completeRecognition(active);
  }

  function startRecognition() {
    const record = cloudEnabled();
    if ((!Recognition && !record) || submitting || input.readOnly || recognition) return;
    clearTimeout(nextListen);
    stopSpeaking();
    try {
      const engine = Recognition ? new Recognition() : null;
      const active = { engine, transcript: '', error: null, finishing: false };
      recognition = active;
      if (engine) {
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
          if (live && !active.recordingReady) endListening(active);
        };
        engine.onerror = event => {
          if (recognition === active) active.error = event.error;
        };
        engine.onend = () => {
          active.engineEnded = true;
          if (!active.recordingReady || active.finishing) void completeRecognition(active);
        };
      }
      const end = () => endListening(active);
      active.capture = captureVoice(browser, { record, onLimit: end, onSilence: end, onUpdate: onVoiceUpdate });
      function begin(recordingReady = false) {
        if (recognition !== active || active.finishing) return;
        active.recordingReady = recordingReady;
        try {
          if (engine) {
            engine.start();
            active.started = true;
          }
        } catch {
          active.error = 'audio-capture';
        }
        if (!active.started && !recordingReady) stop('음성 입력을 시작하지 못했습니다.');
        else status.textContent = '듣는 중…';
      }
      if (active.capture?.recording) {
        status.textContent = '마이크를 여는 중…';
        active.capture.ready.then(begin);
      } else begin();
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
  cloudOption?.addEventListener('change', updateControls);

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
      status.textContent = Recognition || cloudEnabled() ? '' : '이 브라우저는 음성 입력을 지원하지 않습니다.';
      question = text;
      delivery = mode;
      silenceRetries = 0;
      updateControls();
      if (live || autoplay.checked) speakQuestion();
    },
    refresh: updateControls,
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
