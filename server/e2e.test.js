// 端到端：起一个真服务器，两个客户端建房、加入、开局，按规则随机出牌直到有人赢。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import { legalTargets } from '../shared/engine.js';

const PORT = 18080 + Math.floor(Math.random() * 1000);

function startServer() {
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve) => proc.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(proc); }));
}

function client(playerId) {
  const socket = io(`http://localhost:${PORT}`, { auth: { playerId }, transports: ['websocket'] });
  const c = { socket, snap: null, waiters: [] };
  socket.on('state', (s) => { c.snap = s; c.waiters.splice(0).forEach((w) => w()); });
  c.emit = (ev, payload) => new Promise((res) => socket.emit(ev, payload, res));
  c.next = () => new Promise((res) => c.waiters.push(res));
  return c;
}
// 每步都等两个客户端都收到新快照，否则下一步可能拿另一人的旧视图出牌
const both = (...cs) => Promise.all(cs.map((c) => c.next()));

test('端到端：两人联机打完一整局', { timeout: 30000 }, async () => {
  const server = await startServer();
  const a = client('alice'), b = client('bob');
  try {
    const created = await a.emit('create', { name: '小明', options: { expansion: true } });
    assert.ok(created.ok);
    assert.ok((await b.emit('join', { code: created.code, name: '小红' })).ok);
    const bad = await b.emit('start', {});
    assert.equal(bad.ok, false, '非房主不能开局');
    const started = both(a, b);
    assert.ok((await a.emit('start', {})).ok);
    await started;

    const players = [a, b];
    let moves = 0;
    while (a.snap.game.phase !== 'gameOver' && moves < 2000) {
      const g = a.snap.game;
      const cur = players[g.current];
      const view = cur.snap.game;
      const hand = view.players[view.you].hand;
      let move;
      if (view.playable.length) {
        const card = view.playable[moves % view.playable.length];
        const ts = legalTargets(view, view.you, card);
        move = { type: 'play', card, target: ts[moves % Math.max(ts.length, 1)] };
      } else if (view.canSwap) move = { type: 'swapHand' };
      else move = { type: 'discard', card: hand[0] };
      const upd = both(a, b);
      const res = await cur.emit('move', { move });
      assert.ok(res.ok, `${JSON.stringify(move)} → ${res.error}`);
      await upd;
      moves++;
    }
    assert.equal(a.snap.game.phase, 'gameOver');
    assert.equal(b.snap.game.champion, a.snap.game.champion);
    assert.equal(a.snap.game.players[1].hand, undefined, '看不到对手手牌');
  } finally {
    a.socket.close(); b.socket.close(); server.kill();
  }
});
