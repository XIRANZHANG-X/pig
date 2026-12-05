// HTTP + Socket.IO 服务：托管前端，转发房间操作。Cloud Run 上需单实例（房间存在内存里）。
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Rooms } from './rooms.js';
import { EMOTES } from '../shared/emotes.js';

// 掉线多久算离开：大厅里短一点，游戏中留时间给刷新、切后台
const GRACE_LOBBY_MS = 30_000;
const GRACE_GAME_MS = 90_000;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.static(path.join(root, 'public')));
app.use('/shared', (req, res, next) => (req.path.endsWith('.test.js') ? res.sendStatus(404) : next()),
  express.static(path.join(root, 'shared')));
app.get('/health', (_req, res) => res.send('ok'));

const http = createServer(app);
const io = new Server(http, { pingInterval: 10000, pingTimeout: 20000 });
const rooms = new Rooms();
const timers = new Map(); // `${code}:${playerId}` → 掉线计时器

function broadcast(room) {
  for (const socket of io.of('/').sockets.values()) {
    if (socket.data.code === room.code) socket.emit('state', rooms.snapshot(room, socket.data.playerId));
  }
}

function clearTimer(code, playerId) {
  const key = `${code}:${playerId}`;
  clearTimeout(timers.get(key));
  timers.delete(key);
}

io.on('connection', (socket) => {
  const playerId = String(socket.handshake.auth?.playerId || socket.id).slice(0, 64);
  socket.data.playerId = playerId;

  // 统一包装：出错时把中文提示回给客户端
  const on = (event, fn) => socket.on(event, (payload, ack) => {
    try {
      const room = fn(payload || {});
      if (room && rooms.rooms.has(room.code)) broadcast(room);
      if (typeof ack === 'function') ack({ ok: true, code: room?.code });
    } catch (err) {
      const message = err?.name === 'RuleError' ? err.message : '服务器出错了';
      if (err?.name !== 'RuleError') console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error: message });
    }
  });

  const otherSocketInRoom = (code) => [...io.of('/').sockets.values()]
    .some((s) => s.id !== socket.id && s.data.playerId === playerId && s.data.code === code);

  const enter = (room) => {
    if (socket.data.code && socket.data.code !== room.code) exit();
    socket.data.code = room.code;
    clearTimer(room.code, playerId);
    return room;
  };

  // 主动退出房间（大厅里离开 / 游戏中弃权 / 结算后离开）
  const exit = () => {
    const code = socket.data.code;
    if (!code) return null;
    socket.data.code = null;
    clearTimer(code, playerId);
    const room = rooms.quit(code, playerId);
    if (room && rooms.rooms.has(code)) broadcast(room);
    return null;
  };

  on('create', ({ name, options }) => enter(rooms.create(playerId, name, options)));
  on('join', ({ code, name }) => enter(rooms.join(code, playerId, name)));
  on('options', ({ options }) => rooms.setOptions(socket.data.code, playerId, options));
  on('start', () => rooms.start(socket.data.code, playerId));
  on('move', ({ move }) => rooms.move(socket.data.code, playerId, move));
  on('quit', () => exit());

  // 快捷文字表情：只转发列表里的序号，同一个连接 1.2 秒内只能发一次
  let lastEmote = 0;
  socket.on('emote', (payload, ack) => {
    const id = payload?.id;
    const room = rooms.rooms.get(socket.data.code);
    const seat = room ? room.seats.findIndex((s) => s.id === playerId && !s.left) : -1;
    const ok = !!room && seat >= 0 && Number.isInteger(id) && id >= 0 && id < EMOTES.length && Date.now() - lastEmote > 1200;
    if (ok) {
      lastEmote = Date.now();
      for (const s of io.of('/').sockets.values()) if (s.data.code === room.code) s.emit('emote', { seat, id });
    }
    if (typeof ack === 'function') ack({ ok });
  });

  socket.on('disconnect', () => {
    const code = socket.data.code;
    if (!code || otherSocketInRoom(code)) return;
    const room = rooms.disconnect(code, playerId);
    if (!room) return;
    broadcast(room);
    const grace = room.game && room.game.phase !== 'gameOver' ? GRACE_GAME_MS : GRACE_LOBBY_MS;
    clearTimer(code, playerId);
    timers.set(`${code}:${playerId}`, setTimeout(() => {
      timers.delete(`${code}:${playerId}`);
      const changed = rooms.expire(code, playerId);
      if (changed && rooms.rooms.has(code)) broadcast(changed);
    }, grace));
  });
});

const port = Number(process.env.PORT) || 8080;
http.listen(port, () => console.log(`listening on http://localhost:${port}`));
