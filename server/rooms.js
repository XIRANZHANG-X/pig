// 房间管理：昵称、房间码、座位、开局、退出、转发操作。不碰网络和计时器，方便测试。
//
// 座位顺序 = 本局游戏里的玩家顺序，所以开局后不删座位，只标记：
//   connected=false  掉线（可以用同一个 playerId 重连回来）
//   left=true        主动退出或掉线太久；下一局开局时才真正移除
import { createGame, applyMove, viewFor, RuleError } from '../shared/engine.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉了容易看错的 I O 0 1

const inProgress = (room) => !!room.game && room.game.phase !== 'gameOver';

export class Rooms {
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.rooms = new Map(); // code → room
  }

  get(code) { return this.rooms.get(String(code || '').toUpperCase().trim()); }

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
      seats: [{ id: playerId, name: cleanName(name), connected: true, left: false }],
      game: null,
    };
    this.rooms.set(code, room);
    return room;
  }

  /** 加入房间；同一个 playerId 再次加入视为重连。 */
  join(code, playerId, name) {
    const room = this.get(code);
    if (!room) throw new RuleError('找不到这个房间码，可能房间已经解散了');
    const seat = room.seats.find((s) => s.id === playerId);
    if (seat) {
      if (seat.left && inProgress(room)) throw new RuleError('你已经退出了这局，等这局结束后再加入吧');
      seat.connected = true;
      seat.left = false;
      if (!room.game) seat.name = cleanName(name);
      return room;
    }
    if (inProgress(room)) throw new RuleError('这个房间正在游戏中，等这局结束再来吧');
    if (room.seats.filter((s) => !s.left).length >= 4) throw new RuleError('房间已满（最多 4 人）');
    room.seats.push({ id: playerId, name: cleanName(name), connected: true, left: false });
    return room;
  }

  /** 掉线（关页面、断网、刷新）：先保留座位等重连，由服务器过一段时间再调用 expire。 */
  disconnect(code, playerId) {
    const room = this.get(code);
    if (!room) return null;
    const seat = room.seats.find((s) => s.id === playerId);
    if (seat) seat.connected = false;
    return room;
  }

  /** 掉线太久还没回来：开局前移除座位，游戏中算退出。返回房间（若有变化）。 */
  expire(code, playerId) {
    const room = this.get(code);
    if (!room) return null;
    const seat = room.seats.find((s) => s.id === playerId);
    if (!seat || seat.connected || seat.left) return null;
    return this.quit(code, playerId);
  }

  /** 主动退出：游戏进行中算弃权，剩下的人继续玩。 */
  quit(code, playerId) {
    const room = this.get(code);
    if (!room) return null;
    const idx = room.seats.findIndex((s) => s.id === playerId);
    if (idx < 0) return room;
    if (!room.game) {
      this.removeSeat(room, playerId);
    } else {
      const seat = room.seats[idx];
      if (!seat.left && inProgress(room) && idx < room.game.players.length) {
        room.game = applyMove(room.game, { type: 'quit', player: idx });
      }
      seat.left = true;
      seat.connected = false;
      if (room.hostId === playerId) {
        const next = room.seats.find((s) => !s.left);
        if (next) room.hostId = next.id;
      }
    }
    this.cleanup(room);
    return room;
  }

  removeSeat(room, playerId) {
    room.seats = room.seats.filter((s) => s.id !== playerId);
    if (room.hostId === playerId && room.seats[0]) room.hostId = room.seats[0].id;
  }

  /** 所有人都退出了就解散房间。 */
  cleanup(room) {
    if (room.seats.every((s) => s.left)) this.rooms.delete(room.code);
  }

  setOptions(code, playerId, options) {
    const room = this.mustHost(code, playerId);
    if (room.game) throw new RuleError('已经开局，不能改设置');
    room.options = sanitizeOptions(options);
    return room;
  }

  /** 开局 / 再来一局：先移除已退出的座位。 */
  start(code, playerId) {
    const room = this.mustHost(code, playerId);
    if (inProgress(room)) throw new RuleError('游戏正在进行');
    const seats = room.seats.filter((s) => !s.left);
    if (seats.length < 2) throw new RuleError('至少要 2 人才能开局');
    room.seats = seats;
    room.game = createGame({ players: seats.map((s) => s.name), ...room.options });
    return room;
  }

  move(code, playerId, move) {
    const room = this.get(code);
    if (!room || !room.game) throw new RuleError('游戏还没开始');
    const seat = room.seats.findIndex((s) => s.id === playerId);
    if (seat < 0 || seat >= room.game.players.length || room.seats[seat].left) throw new RuleError('你不在这局游戏里');
    if (move?.type === 'nextRound') {
      if (playerId !== room.hostId) throw new RuleError('只有房主能开始下一局');
      room.game = applyMove(room.game, { type: 'nextRound' });
    } else if (move?.type === 'quit') {
      throw new RuleError('请用退出按钮');
    } else {
      room.game = applyMove(room.game, { ...move, player: seat });
    }
    return room;
  }

  mustHost(code, playerId) {
    const room = this.get(code);
    if (!room) throw new RuleError('找不到这个房间');
    if (room.hostId !== playerId) throw new RuleError('只有房主能这样做');
    return room;
  }

  /** 发给某位玩家的完整状态。不在本局里的人（结算后才进来的）只看到等待室。 */
  snapshot(room, playerId) {
    const seat = room.seats.findIndex((s) => s.id === playerId);
    const inGame = room.game && seat >= 0 && seat < room.game.players.length && !room.seats[seat].left;
    return {
      code: room.code,
      you: seat,
      isHost: room.hostId === playerId,
      options: room.options,
      seats: room.seats.map((s) => ({ name: s.name, connected: s.connected, left: s.left, host: s.id === room.hostId })),
      game: inGame ? viewFor(room.game, seat) : null,
      previousGameOver: !inGame && !!room.game && room.game.phase === 'gameOver',
    };
  }
}

function cleanName(name) {
  const n = String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return n || '无名农场主';
}

function sanitizeOptions(o = {}) {
  const expansion = !!o.expansion;
  return { expansion, blitz: !!o.blitz, tournament: expansion && !!o.tournament, extraDiscard: !!o.extraDiscard };
}
