import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rooms } from './rooms.js';

test('房间：创建、加入、房主开局、按座位出牌', () => {
  const r = new Rooms();
  const room = r.create('h', '房主', { expansion: true, tournament: true });
  assert.match(room.code, /^[A-Z2-9]{4}$/);
  r.join(room.code.toLowerCase(), 'g', '客人');
  assert.throws(() => r.start(room.code, 'g'), /只有房主/);
  r.start(room.code, 'h');
  assert.equal(room.game.players.length, 2);
  assert.deepEqual(room.options, { expansion: true, blitz: false, tournament: true, extraDiscard: false });

  const snap = r.snapshot(room, 'g');
  assert.equal(snap.you, 1);
  assert.equal(snap.game.players[0].hand, undefined);
  assert.equal(snap.game.players[1].hand.length, 3);

  const cur = room.game.current;
  const other = cur === 0 ? 'g' : 'h';
  assert.throws(() => r.move(room.code, other, { type: 'discard', card: room.game.players[1 - cur].hand[0] }), /还没轮到你/);
  const me = cur === 0 ? 'h' : 'g';
  r.move(room.code, me, { type: 'discard', card: room.game.players[cur].hand[0], player: 99 });
  assert.equal(room.game.current, 1 - cur, '座位由服务器决定，客户端传的 player 被忽略');
});

test('房间：满 4 人不能再进；开局后不能新加入，但掉线的原玩家能重连', () => {
  const r = new Rooms();
  const room = r.create('a', 'A');
  for (const id of ['b', 'c', 'd']) r.join(room.code, id, id);
  assert.throws(() => r.join(room.code, 'e', 'E'), /已满/);
  r.start(room.code, 'a');
  r.disconnect(room.code, 'b');
  assert.equal(room.seats[1].connected, false);
  r.join(room.code, 'b', 'B');
  assert.equal(room.seats[1].connected, true);
  assert.throws(() => r.join(room.code, 'z', 'Z'), /正在游戏中/);
});

test('房间：大厅里刷新页面不会丢座位；掉线超时才移除，房主会移交；都走了房间解散', () => {
  const r = new Rooms();
  const room = r.create('a', 'A');
  r.join(room.code, 'b', 'B');
  r.disconnect(room.code, 'a');
  assert.ok(r.rooms.has(room.code));
  r.join(room.code, 'a', 'A');                  // 刷新后重连
  assert.equal(room.seats.length, 2);
  r.disconnect(room.code, 'a');
  r.expire(room.code, 'a');                     // 超时
  assert.equal(room.seats.length, 1);
  assert.equal(room.hostId, 'b');
  r.quit(room.code, 'b');
  assert.equal(r.rooms.has(room.code), false);
});

test('退出：游戏中退出算弃权，其他人继续；只剩一人时他获胜', () => {
  const r = new Rooms();
  const room = r.create('a', 'A');
  r.join(room.code, 'b', 'B');
  r.join(room.code, 'c', 'C');
  r.start(room.code, 'a');
  r.quit(room.code, 'a');
  assert.equal(room.seats[0].left, true);
  assert.equal(room.hostId, 'b', '房主退出后移交');
  assert.equal(room.game.players[0].left, true);
  assert.notEqual(room.game.phase, 'gameOver');
  assert.equal(r.snapshot(room, 'a').game, null, '退出的人看不到这局');
  assert.throws(() => r.join(room.code, 'a', 'A'), /已经退出了这局/);
  r.disconnect(room.code, 'c');
  r.expire(room.code, 'c');                     // c 掉线太久，也算退出
  assert.equal(room.game.phase, 'gameOver');
  assert.equal(room.game.champion, 1);
  // 结束后 a 可以回来，房主再开一局时已退出的座位被移除
  r.join(room.code, 'a', 'A');
  r.join(room.code, 'n', '新人');
  assert.equal(r.snapshot(room, 'n').game, null, '新来的人先在等待室');
  r.start(room.code, 'b');
  assert.deepEqual(room.seats.map((s) => s.id), ['a', 'b', 'n']);
  assert.equal(room.game.players.length, 3);
  assert.equal(r.snapshot(room, 'n').game.you, 2);
});

test('房间：昵称会去掉尖括号、截到 12 字；锦标赛必须配扩展', () => {
  const r = new Rooms();
  const room = r.create('a', '<b>超长的名字超长的名字超长的名字</b>', { tournament: true });
  assert.ok(!room.seats[0].name.includes('<'));
  assert.ok(room.seats[0].name.length <= 12);
  assert.equal(room.options.tournament, false);
});
