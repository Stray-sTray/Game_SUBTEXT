import { analyzeSentiment } from './sentiment.mjs';
import { assessReaction, voiceResponse } from './reaction.mjs';

export const turnLimit = 8;

export const playerBrief = {
  id: 'CASE 001',
  title: '마지막 목격자',
  subtitle: 'THE LAST WITNESS',
  intro: '당신은 윤재현입니다. 동료 서유진을 납치한 혐의로 조사를 받고 있습니다. 당신은 그녀를 납치하지 않았습니다.',
  memory: [
    '11월 17일 저녁, 서유진의 요청으로 항구 인근 창고에서 만났습니다.',
    '창고에서 언쟁을 벌였고, 서유진은 회계 자료가 담긴 USB를 건넸습니다.',
    '당신은 회사의 회계자료 조작에 가담했습니다. USB는 현재 당신에게 있습니다.',
    '19시 50분 무렵 창고를 떠났습니다. 그것이 서유진을 본 마지막 순간입니다.',
  ],
  objective: '자유롭게 답변하세요. 납치 혐의를 벗기 위해 어디까지 털어놓을지는 당신의 선택입니다.',
};

const evidence = [
  ['E-01', '창고 인근 목격자는 남녀가 언쟁을 벌였다고 진술했습니다.', 'argument'],
  ['E-02', '19시 53분, 창고 인근에서 윤재현 씨 차량이 확인됐습니다.', 'warehouse'],
  ['E-03', '박정우는 두 사람이 업무로 갈등을 겪었다고 말했습니다.', 'argument'],
  ['E-04', '서유진은 실종 전 회계자료를 여러 차례 열람했습니다.', 'accounts'],
  ['E-05', '실종 전 서유진과 한지석 사이에 여러 차례 통화가 있었습니다.', 'contact'],
  ['E-06', '서유진의 주거지에서는 강제침입 흔적이 없었습니다.', 'departure'],
  ['E-07', '창고에서 혈흔이나 물리적 충돌의 흔적은 발견되지 않았습니다.', 'departure'],
  ['E-08', '서유진은 실종 전 회사생활에 대한 불안을 토로했습니다.', 'accounts'],
];

const topics = {
  warehouse: { label: '창고 방문', pattern: /창고|항구|19\s*[:시]|저녁|차량|차를/,
    question: '11월 17일 저녁, 마지막으로 서유진 씨를 본 시각과 장소를 말씀해 주세요.' },
  argument: { label: '언쟁', pattern: /언쟁|다퉜|다투|싸웠|싸움|갈등|말다툼/,
    question: '그날 둘 사이에 오간 말 중에서 기억나는 게 있습니까?' },
  accounts: { label: '회계 자료', pattern: /회계|횡령|장부|조작|자료|박정우/,
    question: '서유진 씨가 최근 회사 업무에 관해 따로 이야기한 적이 있습니까?' },
  usb: { label: '물건 전달', pattern: /usb|유에스비|메모리|건네|받았|물건/i,
    question: '헤어지기 전, 서로 물건이나 연락처를 주고받은 적이 있습니까?' },
  contact: { label: '제삼자 연락', pattern: /한지석|전화|통화|연락|도와/,
    question: '서유진 씨가 최근 자주 연락하던 사람을 알고 있습니까?' },
  departure: { label: '헤어진 뒤 행적', pattern: /떠났|떠난|헤어|귀가|집에|돌아갔|나왔|나갔|은신/,
    question: '두 사람이 헤어진 뒤에는 어디로 갔습니까?' },
};

const closingQuestion = '지금까지 말씀 중 정정할 부분이나, 확인해 볼 만한 단서가 남았습니까?';
const truth = '서유진은 박정우의 횡령을 발견했습니다. 한지석의 도움으로 자발적으로 은신했고, 납치는 일어나지 않았습니다.';

export function startSession() {
  const deck = evidence.slice();
  for (let index = deck.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return {
    evidence: deck.slice(0, 3),
    chat: [{ speaker: 'interviewer', text: topics.warehouse.question }],
    statements: [],
    sentiments: [],
    reactions: [],
    presented: [],
    checkpoints: [],
    timeline: [],
    contradictions: [],
    asked: ['warehouse'],
    currentTopic: 'warehouse',
  };
}

function parseClaims(reply, context) {
  const claims = new Map();
  for (const part of reply.split(/[.!?。\n,]|지만/)) {
    for (const [key, topic] of Object.entries(topics)) {
      if (topic.pattern.test(part) && !claims.has(key)) claims.set(key, '언급');
    }
    if (/창고|항구/.test(part) && /안\s*(갔|가)|간 적 없|가지 않|못\s*갔/.test(part)) {
      claims.set('warehouse', '부인');
    } else if (/창고|항구/.test(part) && /갔|만났|있었|들렀|떠났|나왔/.test(part)) {
      claims.set('warehouse', '인정');
    }
    if (/언쟁|다투|다퉜|싸우|싸웠|말다툼/.test(part) && /없|않|안\s*(했|싸)/.test(part)) {
      claims.set('argument', '부인');
    } else if (/언쟁을?\s*(했|벌였)|다퉜|싸웠|말다툼을?\s*했/.test(part)) {
      claims.set('argument', '인정');
    }
    if (/usb|유에스비|메모리|물건|받/i.test(part) || (context === 'usb' && /있|없/.test(part))) {
      if (/안\s*받|받지 않|받은 적 없|받지 못|없습니다/.test(part)) claims.set('usb', '부인');
      else if (/받았|건네받|받았습니다|가지고 있|보관 중/.test(part)) claims.set('usb', '인정');
    }
    if (/조작/.test(part)) {
      if (/안\s*했|가담하지 않|관여하지 않|한 적 없/.test(part)) claims.set('accounts', '부인');
      else if (/가담했|조작했|관여했|조작에\s*참여/.test(part)) claims.set('accounts', '인정');
    }
  }
  return claims;
}

function updateNotes(session, reply, turn) {
  const claims = parseClaims(reply, session.currentTopic);
  for (const [key, stance] of claims) {
    const earlier = session.statements.find(item => item.key === key
      && item.stance !== '언급' && stance !== '언급' && item.stance !== stance);
    if (earlier && !session.contradictions.some(item => item.key === key)) {
      session.contradictions.push({ key, turn, earlier: earlier.turn, text: topics[key].label });
    }
    session.statements.push({ key, topic: topics[key].label, stance, turn, reply });
  }
  return claims;
}

function chooseQuestion(session, claims, turn) {
  if (turn === turnLimit - 1) {
    session.currentTopic = null;
    return closingQuestion;
  }
  const exhibit = session.evidence.find(([id, , topic]) => !session.presented.includes(id)
    && (claims.has(topic) || turn >= 3));
  if (exhibit) {
    const [id, text, topic] = exhibit;
    session.presented.push(id);
    session.asked.push(topic);
    session.currentTopic = topic;
    return '[' + id + '] ' + text + ' ' + topics[topic].question;
  }
  const topic = ['argument', 'accounts', 'contact', 'departure', 'usb']
    .find(key => !session.asked.includes(key));
  if (!topic) {
    session.currentTopic = null;
    return closingQuestion;
  }
  const acknowledgment = claims.size ? '그 진술은 기록하겠습니다. ' : '';
  session.asked.push(topic);
  session.currentTopic = topic;
  return acknowledgment + topics[topic].question;
}

function recordSignal(session, signal, turn) {
  if (!signal || !['demo', 'camera', 'face'].includes(signal.source)) return;
  if (!Number.isFinite(signal.value)) return;
  const value = Math.max(0, Math.min(1, signal.value));
  const previous = session.timeline.at(-1);
  const sample = { turn, source: signal.source, value };
  if (signal.source === 'face' || signal.source === 'demo') {
    if (Number.isFinite(signal.valence)) sample.valence = Math.max(-1, Math.min(1, signal.valence));
    else if (signal.source === 'face') return;
  }
  if (signal.source === 'face' && Number.isSafeInteger(signal.calibrationId) && signal.calibrationId > 0) {
    sample.calibrationId = signal.calibrationId;
  }
  session.timeline.push(sample);
  if (previous?.source === sample.source && previous.turn === turn - 1
    && previous.calibrationId === sample.calibrationId
    && value - previous.value >= 0.23) {
    session.checkpoints.push({ turn, source: signal.source, change: value - previous.value,
      question: session.chat.at(-1).text });
  }
  return sample;
}

const reactionOpeners = {
  grounding: '잠깐 숨을 고르셔도 됩니다. 한 가지씩 확인하겠습니다. ',
  gentle: '천천히 말씀하셔도 됩니다. ',
  clarify: '그 지점에서 잠깐 멈추고 하나만 확인하겠습니다. ',
  receptive: '말씀해 주신 내용에서 하나만 더 확인하겠습니다. ',
};

function composeReport(session) {
  const disclosed = session.statements.filter(item => item.stance === '인정');
  const usbDisclosed = disclosed.some(item => item.key === 'usb');
  const accountsDisclosed = disclosed.some(item => item.key === 'accounts');
  const hasExculpatoryLead = session.evidence.some(([id]) => ['E-05', 'E-06', 'E-07'].includes(id));
  const facts = session.evidence.map(([id, text]) => ({ id, text }));
  const hypotheses = [hasExculpatoryLead
    ? '확보한 증거로 강제 이동 외의 가능성을 검토할 수 있습니다.'
    : '확보한 증거로 서유진의 이동 경위를 판단하기 어렵습니다.'];
  if (usbDisclosed) hypotheses.push('물건을 전달받았다는 진술을 별도로 확인해야 합니다.');
  if (accountsDisclosed) hypotheses.push('회계자료 조작 가담 진술을 별도 조사 대상으로 기록합니다.');
  if (session.contradictions.length) hypotheses.push('변경된 진술은 추가 확인이 필요합니다.');
  return {
    verdict: session.contradictions.length
      ? '납치 혐의 근거 불충분 · 진술 재확인'
      : '납치 혐의를 뒷받침할 근거 불충분',
    title: '심문 종료',
    truth,
    outcome: [
      usbDisclosed ? 'USB 수령을 시인했습니다.' : 'USB 수령을 시인하지 않았습니다.',
      accountsDisclosed ? '회계자료 조작 가담을 시인했습니다.' : '회계자료 조작 가담을 시인하지 않았습니다.',
    ],
    notebook: {
      facts, statements: session.statements, hypotheses, checkpoints: session.checkpoints,
      sentiments: session.sentiments, reactions: session.reactions,
    },
    contradictions: session.contradictions,
  };
}

export function answer(session, reply, signal, voiceSignal) {
  const turn = session.statementsTurn = (session.statementsTurn ?? 0) + 1;
  const sample = recordSignal(session, signal, turn);
  const sentiment = { turn, ...analyzeSentiment(reply) };
  session.sentiments.push(sentiment);
  const voice = voiceResponse(voiceSignal);
  const face = sample?.source === 'face' ? {
    activation: sample.value, valence: sample.valence, calibrationId: sample.calibrationId,
  } : null;
  const previous = session.reactions.at(-1);
  const reaction = assessReaction({ turn, sentiment, voice, face, previous });
  session.reactions.push(reaction);
  if (voice && previous?.voice && voice.activation - previous.voice.activation >= .22) {
    session.checkpoints.push({ turn, source: 'voice', change: voice.activation - previous.voice.activation,
      question: session.chat.at(-1).text });
  }
  const claims = updateNotes(session, reply, turn);
  session.chat.push({ speaker: 'player', text: reply });
  const message = turn === turnLimit ? null : chooseQuestion(session, claims, turn);
  if (message) session.chat.push({ speaker: 'interviewer', text: message });
  return {
    turn,
    message,
    timeline: session.timeline,
    sentiment,
    reaction,
    notebook: {
      statements: session.statements.length,
      presented: session.presented.length,
      checkpoints: session.checkpoints.length,
    },
    report: turn === turnLimit ? composeReport(session) : null,
  };
}

export async function interviewTurn(session, reply, signal, ask, voiceSignal) {
  const result = answer(session, reply, signal, voiceSignal);
  result.interviewer = ask && !result.message ? 'finished' : 'local';
  if (!result.message) return result;

  const exhibit = session.evidence.find(([id]) => result.message.startsWith('[' + id + ']'));
  const prefix = exhibit ? '[' + exhibit[0] + '] ' + exhibit[1] + ' ' : '';
  const question = result.message.slice(prefix.length);
  const opener = reactionOpeners[result.reaction.mode] ?? '';
  result.message = prefix + opener + question;
  session.chat.at(-1).text = result.message;
  if (!ask || result.turn === turnLimit - 1) return result;
  try {
    const generated = await ask({
      transcript: session.chat.slice(0, -1),
      evidence: session.evidence.filter(([id]) => session.presented.includes(id))
        .map(([id, text]) => ({ id, text })),
      question,
      reaction: result.reaction,
      recentReactions: session.reactions.slice(-3, -1),
    });
    result.message = prefix + generated;
    session.chat.at(-1).text = result.message;
    result.interviewer = 'gemini';
  } catch {
    result.interviewer = 'fallback';
  }
  return result;
}
