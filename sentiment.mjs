const positive = /기쁘|기뻐|기뻤|좋았|좋아|좋습|좋네|다행|안도|안심|고맙|감사|행복|편안|반갑|만족/gu;
const negative = /불안|걱정|무섭|무서웠|무서워|두렵|두려|긴장|화가\s*났|화가\s*나|화났|짜증|답답|억울|괴롭|슬프|슬퍼|속상|죄책감|후회|싫었|싫어|싫습|실망|불쾌|끔찍/gu;

export function analyzeSentiment(reply) {
  const text = reply.normalize('NFC');
  const matches = [];
  for (const [polarity, pattern] of [['positive', positive], ['negative', negative]]) {
    for (const match of text.matchAll(pattern)) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      if (/(?:^|\s)(?:안|못)\s*$/.test(before)
        || /^(?:하|해|했|되|됐)?(?:지\s*않|진\s*않|지\s*못)/.test(after)
        || /^(?:은|는|이|가|도)?\s*(?:안\s*(?:했|됐|들)|없)/.test(after)) continue;
      matches.push({ polarity, text: match[0], index: match.index });
    }
  }
  const positiveFound = matches.some(item => item.polarity === 'positive');
  const negativeFound = matches.some(item => item.polarity === 'negative');
  const label = positiveFound ? (negativeFound ? 'mixed' : 'positive') : (negativeFound ? 'negative' : 'neutral');
  return { label, cues: [...new Set(matches.sort((a, b) => a.index - b.index).map(item => item.text))] };
}
