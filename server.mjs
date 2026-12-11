import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { answer, playerBrief, startSession, turnLimit } from './case.mjs';

const port = Number(process.env.PORT ?? 4173);
const sessions = new Map();
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readJSON(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 8192) chunks.push(chunk);
  }
  if (size > 8192) throw new Error('요청이 너무 깁니다.');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  try {
    if (req.method === 'GET' && assets.has(path)) {
      const [file, type] = assets.get(path);
      const bytes = await readFile(new URL('./public/' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return res.end(bytes);
    }
    if (req.method === 'GET' && path === '/api/case') {
      return send(res, 200, { brief: playerBrief, turnLimit });
    }
    if (req.method === 'POST' && path === '/api/session') {
      const id = randomUUID();
      const session = startSession();
      session.started = Date.now();
      sessions.set(id, session);
      if (sessions.size > 300) sessions.delete(sessions.keys().next().value);
      return send(res, 201, { id, opening: session.chat[0].text });
    }
    if (req.method === 'POST' && path === '/api/answer') {
      let payload;
      try {
        payload = await readJSON(req);
      } catch {
        return send(res, 400, { error: '답변을 읽을 수 없습니다.' });
      }
      const session = sessions.get(payload?.id);
      if (!session || Date.now() - session.started > 3_600_000) {
        return send(res, 404, { error: '세션이 만료되었습니다. 새 심문을 시작해 주세요.' });
      }
      const turn = session.statementsTurn ?? 0;
      const reply = typeof payload.reply === 'string' ? payload.reply.trim() : '';
      if (!reply || reply.length > 600) {
        return send(res, 400, { error: '1~600자의 답변을 입력해 주세요.' });
      }
      if (payload.turn === turn && session.lastReply === reply) return send(res, 200, session.lastResult);
      if (turn >= turnLimit || payload.turn !== turn + 1) {
        return send(res, 409, { error: '현재 답변 순서와 일치하지 않습니다.' });
      }
      session.lastResult = answer(session, reply, payload.signal);
      session.lastReply = reply;
      return send(res, 200, session.lastResult);
    }
    return send(res, 404, { error: '페이지를 찾을 수 없습니다.' });
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: '요청을 처리하는 중 오류가 발생했습니다.' });
  }
});

server.listen(port, () => {
  console.log('SUBTEXT · http://localhost:' + server.address().port);
});
