const recognitionErrors = {
  'not-allowed': '마이크 권한이 필요합니다.',
  'service-not-allowed': '브라우저에서 음성 인식 서비스를 사용할 수 없습니다.',
  'audio-capture': '사용할 수 있는 마이크가 없습니다.',
  'no-speech': '음성을 듣지 못했습니다. 다시 시도해 주세요.',
  network: '음성 인식 서비스에 연결할 수 없습니다.',
};

export function setupSpeech({ input, mic, play, autoplay, status }, browser = window) {
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const synthesis = browser.speechSynthesis;
  const Utterance = browser.SpeechSynthesisUtterance;
  const canSpeak = Boolean(synthesis && Utterance);
  let recognition;
  let speaking;
  let question = '';

  mic.disabled = !Recognition;
  autoplay.disabled = !canSpeak;
  play.disabled = true;
  if (!Recognition) status.textContent = '이 브라우저는 음성 입력을 지원하지 않습니다.';

  function updatePlayback() {
    play.disabled = !canSpeak || !question || Boolean(recognition);
    play.textContent = speaking ? '음성 재생 중지' : '질문 듣기';
  }

  function clearRecognition() {
    const active = recognition;
    recognition = null;
    mic.textContent = '마이크로 답하기';
    updatePlayback();
    return active;
  }

  function stopSpeaking() {
    if (speaking) {
      speaking = null;
      synthesis.cancel();
    }
    updatePlayback();
  }

  function speakQuestion() {
    if (!canSpeak || recognition || !question) return;
    stopSpeaking();
    const utterance = new Utterance(question.replace(/^\[E-\d+\]\s*/, ''));
    utterance.lang = 'ko-KR';
    utterance.rate = .95;
    const voices = synthesis.getVoices().filter(voice => /^ko(?:[-_]|$)/i.test(voice.lang));
    const voice = voices.find(item => item.localService) ?? voices[0];
    if (voice) utterance.voice = voice;
    const done = () => {
      if (speaking !== utterance) return;
      speaking = null;
      updatePlayback();
    };
    utterance.onend = done;
    const reportPlaybackError = () => {
      if (speaking === utterance) status.textContent = '질문 음성을 재생할 수 없습니다. 한국어 음성 설정을 확인해 주세요.';
      done();
    };
    utterance.onerror = reportPlaybackError;
    speaking = utterance;
    updatePlayback();
    try {
      synthesis.speak(utterance);
    } catch {
      reportPlaybackError();
    }
  }

  function startRecognition() {
    if (!Recognition || input.readOnly) return;
    if (recognition) {
      recognition.stop();
      mic.textContent = '음성 처리 중…';
      mic.disabled = true;
      return;
    }
    stopSpeaking();
    let active;
    try {
      active = new Recognition();
      recognition = active;
      active.lang = 'ko-KR';
      active.continuous = false;
      active.interimResults = false;
      active.onresult = event => {
        if (recognition !== active || input.readOnly) return;
        const parts = Array.from(event.results).slice(event.resultIndex)
          .filter(result => result.isFinal).map(result => result[0].transcript.trim());
        const draft = parts.join(' ').trim();
        if (!draft) return;
        const existing = input.value.trimEnd();
        input.value = (existing ? existing + ' ' + draft : draft).slice(0, input.maxLength);
        status.textContent = '음성을 추가했습니다. 확인한 뒤 제출하세요.';
        input.focus();
      };
      active.onerror = event => {
        if (recognition !== active) return;
        status.textContent = recognitionErrors[event.error] ?? '음성 입력을 완료하지 못했습니다.';
      };
      active.onend = () => {
        if (recognition !== active) return;
        clearRecognition();
        mic.disabled = input.readOnly;
        if (status.textContent === '듣는 중…') status.textContent = '';
      };
      active.start();
      mic.textContent = '음성 입력 끝내기';
      status.textContent = '듣는 중…';
      updatePlayback();
    } catch {
      clearRecognition();
      status.textContent = '음성 입력을 시작하지 못했습니다.';
    }
  }

  mic.addEventListener('click', startRecognition);
  play.addEventListener('click', () => speaking ? stopSpeaking() : speakQuestion());
  autoplay.addEventListener('change', () => autoplay.checked ? speakQuestion() : stopSpeaking());

  return {
    setQuestion(text) {
      stopSpeaking();
      status.textContent = Recognition ? '' : '이 브라우저는 음성 입력을 지원하지 않습니다.';
      question = text;
      updatePlayback();
      if (autoplay.checked) speakQuestion();
    },
    setSubmitting(submitting) {
      if (submitting) {
        clearRecognition()?.abort();
        stopSpeaking();
      }
      mic.disabled = submitting || !Recognition;
    },
    stop() {
      clearRecognition()?.abort();
      stopSpeaking();
    },
  };
}
