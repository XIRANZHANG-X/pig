// 房间管理：昵称、房间码、座位、开局、转发操作。不碰网络，方便测试。
import { createGame, applyMove, viewFor, RuleError } from '../shared/engine.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉了容易看错的 I O 0 1

export class Rooms {
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.rooms = new Map(); // code → room
  }

  newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(this.random() * CODE_CHARS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** 创建房间，创建者是房主。 */
  create(playerId, name, options = {}) {
    const code = this.newCode();
    const room = {
      code,
      hostId: playerId,
      options: sanitizeOptions(options),
      seats: [{ id: playerId, name: cleanName(name), connected: true }],
      game: null,
      createdAt: Date.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  /** 加入房间；同一个 playerId 再次加入视为重连。 */
  join(code, playerId, name) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new RuleError('找不到这个房间码');
    const seat = room.seats.find((s) => s.id === playerId);
    if (seat) { seat.connected = true; if (!room.game) seat.name = cleanName(name); return room; }
    if (room.game) throw new RuleError('这个房间已经开局了');
    if (room.seats.length >= 4) throw new RuleError('房间已满（最多 4 人）');
    room.seats.push({ id: playerId, name: cleanName(name), connected: true });
    return room;
  }

  leave(code, playerId) {
    const room = this.rooms.get(code);
    if (!room) return null;
    if (room.game) {
      const seat = room.seats.find((s) => s.id === playerId);
      if (seat) seat.connected = false;
    } else {
      room.seats = room.seats.filter((s) => s.id !== playerId);
      if (room.hostId === playerId && room.seats[0]) room.hostId = room.seats[0].id;
    }
    if (room.seats.every((s) => !s.connected) || room.seats.length === 0) this.rooms.delete(code);
    return room;
  }

  setOptions(code, playerId, options) {
    const room = this.mustHost(code, playerId);
    if (room.game) throw new RuleError('已经开局，不能改设置');
    room.options = sanitizeOptions(options);
    return room;
  }

  start(code, playerId) {
    const room = this.mustHost(code, playerId);
    if (room.game && room.game.phase !== 'gameOver') throw new RuleError('游戏正在进行');
    if (room.seats.length < 2) throw new RuleError('至少要 2 人才能开局');
    room.game = createGame({ players: room.seats.map((s) => s.name), ...room.options });
    return room;
  }

  move(code, playerId, move) {
    const room = this.rooms.get(code);
    if (!room || !room.game) throw new RuleError('游戏还没开始');
    const seat = room.seats.findIndex((s) => s.id === playerId);
    if (seat < 0) throw new RuleError('你不在这个房间里');
    if (move?.type === 'nextRound') {
      if (playerId !== room.hostId) throw new RuleError('只有房主能开始下一局');
      room.game = applyMove(room.game, { type: 'nextRound' });
    } else {
      room.game = applyMove(room.game, { ...move, player: seat });
    }
    return room;
  }

  mustHost(code, playerId) {
    const room = this.rooms.get(code);
    if (!room) throw new RuleError('找不到这个房间');
    if (room.hostId !== playerId) throw new RuleError('只有房主能这样做');
    return room;
  }

  /** 发给某位玩家的完整状态。 */
  snapshot(room, playerId) {
    const seat = room.seats.findIndex((s) => s.id === playerId);
    return {
      code: room.code,
      you: seat,
      isHost: room.hostId === playerId,
      options: room.options,
      seats: room.seats.map((s) => ({ name: s.name, connected: s.connected, host: s.id === room.hostId })),
      game: room.game ? viewFor(room.game, seat) : null,
    };
  }
}

function cleanName(name) {
  const n = String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return n || '无名农场主';
}

function sanitizeOptions(o = {}) {
  const expansion = !!o.expansion;
  return { expansion, blitz: !!o.blitz, tournament: expansion && !!o.tournament };
}
