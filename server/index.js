// HTTP + Socket.IO 服务：托管前端，转发房间操作。Cloud Run 上需单实例（房间存在内存里）。
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Rooms } from './rooms.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.static(path.join(root, 'public')));
app.use('/shared', (req, res, next) => (req.path.endsWith('.test.js') ? res.sendStatus(404) : next()),
  express.static(path.join(root, 'shared')));
app.get('/healthz', (_req, res) => res.send('ok'));

const http = createServer(app);
const io = new Server(http, { pingInterval: 10000, pingTimeout: 20000 });
const rooms = new Rooms();

function broadcast(room) {
  for (const [, socket] of io.of('/').sockets) {
    if (socket.data.code === room.code) socket.emit('state', rooms.snapshot(room, socket.data.playerId));
  }
}

io.on('connection', (socket) => {
  const playerId = String(socket.handshake.auth?.playerId || socket.id).slice(0, 64);
  socket.data.playerId = playerId;

  // 统一包装：出错时把中文提示回给客户端
  const on = (event, fn) => socket.on(event, (payload, ack) => {
    try {
      const room = fn(payload || {});
      if (room) broadcast(room);
      if (typeof ack === 'function') ack({ ok: true, code: room?.code });
    } catch (err) {
      const message = err?.name === 'RuleError' ? err.message : '服务器出错了';
      if (err?.name !== 'RuleError') console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error: message });
    }
  });

  const enter = (room) => {
    if (socket.data.code && socket.data.code !== room.code) leave();
    socket.data.code = room.code;
    return room;
  };
  const leave = () => {
    const code = socket.data.code;
    if (!code) return;
    socket.data.code = null;
    // 同一玩家可能开了别的连接（重连），只有全部断开才算离开
    const still = [...io.of('/').sockets.values()].some((s) => s.id !== socket.id && s.data.playerId === playerId && s.data.code === code);
    if (still) return;
    const room = rooms.leave(code, playerId);
    if (room && rooms.rooms.has(code)) broadcast(room);
  };

  on('create', ({ name, options }) => enter(rooms.create(playerId, name, options)));
  on('join', ({ code, name }) => enter(rooms.join(code, playerId, name)));
  on('options', ({ options }) => rooms.setOptions(socket.data.code, playerId, options));
  on('start', () => rooms.start(socket.data.code, playerId));
  on('move', ({ move }) => rooms.move(socket.data.code, playerId, move));
  on('leave', () => { leave(); return null; });
  socket.on('disconnect', leave);
});

const port = Number(process.env.PORT) || 8080;
http.listen(port, () => console.log(`listening on http://localhost:${port}`));
