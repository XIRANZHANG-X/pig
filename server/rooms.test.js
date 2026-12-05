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
  assert.deepEqual(room.options, { expansion: true, blitz: false, tournament: true });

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

test('房间：满 4 人不能再进；开局后不能新加入，但原玩家能重连', () => {
  const r = new Rooms();
  const room = r.create('a', 'A');
  for (const id of ['b', 'c', 'd']) r.join(room.code, id, id);
  assert.throws(() => r.join(room.code, 'e', 'E'), /已满/);
  r.start(room.code, 'a');
  r.leave(room.code, 'b');
  assert.equal(room.seats[1].connected, false);
  r.join(room.code, 'b', 'B');
  assert.equal(room.seats[1].connected, true);
  assert.throws(() => r.join(room.code, 'z', 'Z'), /已经开局/);
});

test('房间：大厅里房主离开会移交房主；没人了房间删除', () => {
  const r = new Rooms();
  const room = r.create('a', 'A');
  r.join(room.code, 'b', 'B');
  r.leave(room.code, 'a');
  assert.equal(room.hostId, 'b');
  r.leave(room.code, 'b');
  assert.equal(r.rooms.has(room.code), false);
});

test('房间：昵称会去掉尖括号、截到 12 字；锦标赛必须配扩展', () => {
  const r = new Rooms();
  const room = r.create('a', '<b>超长的名字超长的名字超长的名字</b>', { tournament: true });
  assert.ok(!room.seats[0].name.includes('<'));
  assert.ok(room.seats[0].name.length <= 12);
  assert.equal(room.options.tournament, false);
});
