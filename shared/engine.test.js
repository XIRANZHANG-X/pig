// 规则引擎测试：每张卡、每条裁定（docs/RULES.md 第三节）各至少一个用例。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyMove, legalTargets, hasEffect, canSwapHand, playableCards, explainNoEffect, viewFor, countAllCards, RuleError,
} from './engine.js';

const pig = (o = {}) => ({ dirty: false, barn: false, rod: false, lock: false, pretty: false, ...o });

/** 造一个指定局面：pigs[i] 是第 i 位玩家的猪，hands[i] 是手牌。 */
function setup({ pigs, hands, expansion = true, tournament = false, blitz = false, current = 0 }) {
  const s = createGame({
    players: pigs.map((_, i) => `P${i}`), expansion, tournament, blitz, startPlayer: 0, seed: 1,
  });
  // 把发出去的牌收回牌堆，再按测试要求摆放（保持卡牌守恒）
  for (const p of s.players) { s.deck.push(...p.hand); p.hand = []; }
  pigs.forEach((ps, i) => { s.players[i].pigs = ps.map(pig); });
  hands.forEach((h, i) => {
    for (const c of h) {
      const k = s.deck.indexOf(c);
      assert.ok(k >= 0, `牌堆里没有 ${c}`);
      s.deck.splice(k, 1);
    }
    s.players[i].hand = [...h];
  });
  // 场上附件也从牌堆里扣掉
  for (const p of s.players) for (const g of p.pigs) {
    for (const [flag, id] of [['barn', 'barn'], ['rod', 'rod'], ['lock', 'lock'], ['pretty', 'pretty']]) {
      if (g[flag]) s.deck.splice(s.deck.indexOf(id), 1);
    }
  }
  s.current = current;
  return s;
}
const play = (s, player, card, target) => applyMove(s, { type: 'play', player, card, target });
const T = (player, pig) => ({ player, pig });
const total = (s) => (s.options.expansion ? 86 : 54);

// ---------- 开局 ----------
test('开局：基础版 2/3/4 人分别 5/4/3 只干净猪，每人 3 张手牌', () => {
  for (const [n, pigs] of [[2, 5], [3, 4], [4, 3]]) {
    const s = createGame({ players: Array.from({ length: n }, (_, i) => `P${i}`), seed: 7 });
    for (const p of s.players) {
      assert.equal(p.pigs.length, pigs);
      assert.ok(p.pigs.every((g) => !g.dirty));
      assert.equal(p.hand.length, 3);
    }
    assert.equal(countAllCards(s), 54);
  }
});

test('开局：扩展每人 3 只猪、86 张牌；闪电变体 4 张手牌', () => {
  const s = createGame({ players: ['a', 'b'], expansion: true, blitz: true, seed: 3 });
  assert.equal(s.players[0].pigs.length, 3);
  assert.equal(s.players[0].hand.length, 4);
  assert.equal(countAllCards(s), 86);
});

test('开局：人数不对、或锦标赛没开扩展，都报错', () => {
  assert.throws(() => createGame({ players: ['a'] }), RuleError);
  assert.throws(() => createGame({ players: ['a', 'b', 'c', 'd', 'e'] }), RuleError);
  assert.throws(() => createGame({ players: ['a', 'b'], tournament: true }), RuleError);
});

// ---------- 回合 ----------
test('回合：出 1 张后抽回 3 张，轮到下一位；没轮到的人不能出牌', () => {
  let s = setup({ pigs: [[{}, {}], [{}, {}]], hands: [['mud', 'mud', 'rain'], ['farmer']] });
  assert.throws(() => play(s, 1, 'farmer', T(0, 0)), /还没轮到你/);
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(s.current, 1);
  assert.equal(countAllCards(s), total(s));
});

test('回合：不想出牌可以弃 1 张，然后抽 1 张', () => {
  let s = setup({ pigs: [[{}], [{}]], hands: [['mud', 'rain', 'barn'], []] });
  s = applyMove(s, { type: 'discard', player: 0, card: 'rain' });
  assert.equal(s.discard.at(-1), 'rain');
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(s.current, 1);
});

test('抽牌堆用完时，弃牌堆洗混成新牌堆', () => {
  let s = setup({ pigs: [[{}, {}], [{}]], hands: [['mud'], []] });
  s.discard.push(...s.deck); s.deck = [];
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.players[0].hand.length, 3);
  assert.ok(s.events.some((e) => e.type === 'reshuffle'));
  assert.equal(countAllCards(s), total(s));
});

// ---------- 基础卡 ----------
test('泥巴：只能把自己的干净猪变脏', () => {
  let s = setup({ pigs: [[{}, { dirty: true }], [{}]], hands: [['mud'], []] });
  assert.deepEqual(legalTargets(s, 0, 'mud'), [T(0, 0)]);
  assert.throws(() => play(s, 0, 'mud', T(1, 0)), RuleError);
  assert.throws(() => play(s, 0, 'mud', T(0, 1)), RuleError);
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.players[0].pigs[0].dirty, true);
});

test('下雨：所有没猪圈的脏猪变干净（包括自己的），有猪圈的不受影响', () => {
  let s = setup({
    pigs: [[{ dirty: true }, { dirty: true, barn: true }, {}], [{ dirty: true }]],
    hands: [['rain'], []],
  });
  s = play(s, 0, 'rain');
  assert.equal(s.players[0].pigs[0].dirty, false);
  assert.equal(s.players[0].pigs[1].dirty, true);
  assert.equal(s.players[1].pigs[0].dirty, false);
});

test('猪圈：贴在自己没猪圈的猪上（干净或脏都行），不能贴别人', () => {
  let s = setup({ pigs: [[{ dirty: true }, { barn: true }], [{}]], hands: [['barn'], []] });
  assert.deepEqual(legalTargets(s, 0, 'barn'), [T(0, 0)]);
  s = play(s, 0, 'barn', T(0, 0));
  assert.equal(s.players[0].pigs[0].barn, true);
  assert.equal(countAllCards(s), total(s));
});

test('猪圈挡不住农夫刷猪', () => {
  let s = setup({ pigs: [[{}], [{ dirty: true, barn: true }]], hands: [['farmer'], []] });
  s = play(s, 0, 'farmer', T(1, 0));
  assert.equal(s.players[1].pigs[0].dirty, false);
});

test('闪电：烧对手的猪圈，圈门一起进弃牌堆，猪不变；有避雷针烧不了；不能烧自己', () => {
  let s = setup({
    pigs: [[{ barn: true }], [{ dirty: true, barn: true, lock: true }, { barn: true, rod: true }]],
    hands: [['lightning'], []],
  });
  assert.deepEqual(legalTargets(s, 0, 'lightning'), [T(1, 0)]);
  s = play(s, 0, 'lightning', T(1, 0));
  const g = s.players[1].pigs[0];
  assert.deepEqual([g.barn, g.lock, g.dirty], [false, false, true]);
  assert.deepEqual(s.discard.slice(-3).sort(), ['barn', 'lightning', 'lock']);
  assert.equal(countAllCards(s), total(s));
});

test('避雷针：只能装在自己已有、还没装避雷针的猪圈上', () => {
  const s = setup({ pigs: [[{}, { barn: true }, { barn: true, rod: true }], [{ barn: true }]], hands: [['rod'], []] });
  assert.deepEqual(legalTargets(s, 0, 'rod'), [T(0, 1)]);
});

test('农夫刷猪：刷对手的脏猪；圈门钉死的刷不了；不能刷自己', () => {
  const s = setup({
    pigs: [[{ dirty: true }], [{ dirty: true }, { dirty: true, barn: true, lock: true }, {}]],
    hands: [['farmer'], []],
  });
  assert.deepEqual(legalTargets(s, 0, 'farmer'), [T(1, 0)]);
});

test('钉死圈门：只能钉在自己「有猪圈且圈里是脏猪」的猪上', () => {
  const s = setup({
    pigs: [[{ barn: true }, { dirty: true }, { dirty: true, barn: true }], [{ dirty: true, barn: true }]],
    hands: [['lock'], []],
  });
  assert.deepEqual(legalTargets(s, 0, 'lock'), [T(0, 2)]);
});

test('最幸福的脏猪：下雨、闪电、农夫、美美猪都动不了它', () => {
  const s = setup({
    pigs: [[{}], [{ dirty: true, barn: true, rod: true, lock: true }, { dirty: true }]],
    hands: [['rain'], []],
  });
  for (const c of ['lightning', 'farmer', 'pretty']) {
    assert.ok(!legalTargets(s, 0, c).some((t) => t.player === 1 && t.pig === 0), c);
  }
  const after = play(s, 0, 'rain');
  assert.equal(after.players[1].pigs[0].dirty, true);
});

test('胜利（基础版）：最后一只猪变脏的人立即获胜，局面结束', () => {
  let s = setup({ pigs: [[{ dirty: true }, {}], [{}]], hands: [['mud'], ['mud']], expansion: false });
  s = play(s, 0, 'mud', T(0, 1));
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 0);
  assert.deepEqual(s.roundWinner, { player: 0, kind: 'dirty' });
  assert.throws(() => play(s, 1, 'mud', T(1, 0)), /结束/);
});

// ---------- 裁定 ----------
test('裁定 1：没有效果的牌不能打出，只能弃掉', () => {
  // 自己没有干净猪 → 泥巴没效果；对手没有脏猪 → 农夫没效果；全场没有能冲的脏猪 → 下雨没效果
  const s = setup({ pigs: [[{ dirty: true, barn: true }], [{}]], hands: [['mud', 'farmer', 'rain'], []] });
  for (const c of ['mud', 'farmer', 'rain']) {
    assert.equal(hasEffect(s, 0, c), false, c);
    assert.throws(() => play(s, 0, c, T(0, 0)), /现在没有效果：.+可以把它弃掉/, c);
    assert.ok(explainNoEffect(s, 0, c), c);
  }
  assert.throws(() => play(s, 0, 'mud', T(0, 0)), /「泥巴」现在没有效果：你没有能弄脏的干净猪/);
  assert.deepEqual(playableCards(s, 0), []);
  const after = applyMove(s, { type: 'discard', player: 0, card: 'mud' });
  assert.equal(after.discard.at(-1), 'mud');
  assert.equal(after.current, 1);
  assert.equal(countAllCards(after), total(after));
});

test('裁定 1：有效果的牌必须选一个合法目标；playableCards 列出能打的牌', () => {
  const s = setup({ pigs: [[{}], [{}]], hands: [['mud', 'rod', 'mud'], []] });
  assert.throws(() => play(s, 0, 'mud'), /请选择一个目标/);
  assert.throws(() => play(s, 0, 'mud', T(1, 0)), /这个目标不能用这张牌/);
  assert.deepEqual(playableCards(s, 0), ['mud']);
});

test('回合：一回合只能「打 1 张」或「弃 1 张」二选一，之后摸回 3 张', () => {
  let s = setup({ pigs: [[{}, {}], [{}]], hands: [['mud', 'mud', 'barn'], []] });
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.current, 1, '打完 1 张就轮到下一位，不能再弃');
  assert.equal(s.players[0].hand.length, 3);
});

test('裁定 2：3 张都打不出时才能亮牌换 3 张（不要求 3 张相同）', () => {
  const mixed = setup({ pigs: [[{}], [{}]], hands: [['rod', 'lock', 'escape'], []] });
  assert.equal(canSwapHand(mixed, 0), true);

  let s = setup({ pigs: [[{}], [{}]], hands: [['rod', 'rod', 'lock'], []] });
  assert.equal(canSwapHand(s, 0), true);
  s = applyMove(s, { type: 'swapHand', player: 0 });
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(s.current, 1);

  const s2 = setup({ pigs: [[{}], [{}]], hands: [['rod', 'rod', 'mud'], []] });
  assert.equal(canSwapHand(s2, 0), false);
  assert.throws(() => applyMove(s2, { type: 'swapHand', player: 0 }), RuleError);
});

test('裁定 3：一只猪最多 1 个猪圈、1 根避雷针、1 扇圈门', () => {
  const s = setup({ pigs: [[{ dirty: true, barn: true, rod: true, lock: true }], [{}]], hands: [['barn'], []] });
  for (const c of ['barn', 'rod', 'lock']) assert.deepEqual(legalTargets(s, 0, c), [], c);
});

test('裁定 5：农夫、闪电只能对对手；泥巴、猪圈、避雷针、圈门只能对自己', () => {
  const s = setup({
    pigs: [[{ dirty: true, barn: true }], [{ dirty: true, barn: true }]],
    hands: [['farmer'], []],
  });
  for (const c of ['farmer', 'lightning']) assert.ok(legalTargets(s, 0, c).every((t) => t.player === 1), c);
  for (const c of ['mud', 'barn', 'rod', 'lock']) assert.ok(legalTargets(s, 0, c).every((t) => t.player === 0), c);
});

// ---------- 扩展 ----------
test('美美猪：能盖自己或对手的任意猪；下雨、泥巴、农夫都去不掉', () => {
  let s = setup({ pigs: [[{ dirty: true }, {}], [{ dirty: true }, {}]], hands: [['pretty'], ['rain', 'farmer']] });
  s = play(s, 0, 'pretty', T(1, 0));
  assert.equal(s.players[1].pigs[0].pretty, true);
  assert.ok(!legalTargets(s, 1, 'mud').some((t) => t.pig === 0 && t.player === 1));
  s = play(s, 1, 'rain');
  assert.equal(s.players[1].pigs[0].pretty, true);
  assert.equal(s.players[1].pigs[0].dirty, true, '裁定 6：伞下的脏猪也不被雨冲');
});

test('美美猪：圈里有美美猪不能钉圈门；圈门已钉死的脏猪不能盖美美猪', () => {
  const s = setup({
    pigs: [[{ dirty: true, barn: true, pretty: true }, { dirty: true, barn: true, lock: true }], [{}]],
    hands: [['lock'], []],
  });
  assert.deepEqual(legalTargets(s, 0, 'lock'), []);
  assert.ok(!legalTargets(s, 0, 'pretty').some((t) => t.player === 0 && t.pig === 1));
});

test('裁定 7：一只猪最多盖 1 张美美猪', () => {
  const s = setup({ pigs: [[{ pretty: true }], [{}]], hands: [['pretty'], []] });
  assert.deepEqual(legalTargets(s, 0, 'pretty'), [T(1, 0)]);
});

test('溜之大吉：移除任意一张美美猪，露出下面原来的猪；两张牌都进弃牌堆', () => {
  let s = setup({ pigs: [[{}, {}], [{ dirty: true, pretty: true }, {}]], hands: [['escape'], []] });
  assert.deepEqual(legalTargets(s, 0, 'escape'), [T(1, 0)]);
  s = play(s, 0, 'escape', T(1, 0));
  assert.deepEqual([s.players[1].pigs[0].pretty, s.players[1].pigs[0].dirty], [false, true]);
  assert.deepEqual(s.discard.slice(-2), ['pretty', 'escape']);
  assert.equal(countAllCards(s), total(s));
});

test('扩展胜利：全是美美猪也算赢', () => {
  let s = setup({ pigs: [[{ pretty: true }, { pretty: true }, {}], [{}]], hands: [['pretty'], []] });
  s = play(s, 0, 'pretty', T(0, 2));
  assert.deepEqual(s.roundWinner, { player: 0, kind: 'pretty' });
});

test('扩展：脏猪和美美猪混着不算赢；脏猪上盖着美美猪也不算脏', () => {
  let s = setup({ pigs: [[{ pretty: true }, { dirty: true }, {}], [{}, {}]], hands: [['mud'], []] });
  s = play(s, 0, 'mud', T(0, 2));
  assert.equal(s.roundWinner, null);
  assert.equal(s.phase, 'playing');
});

test('裁定 8：我出的牌让对手凑齐，对手立即获胜', () => {
  let s = setup({ pigs: [[{}, {}], [{ pretty: true }, { pretty: true }, {}]], hands: [['pretty'], []] });
  s = play(s, 0, 'pretty', T(1, 2));
  assert.deepEqual(s.roundWinner, { player: 1, kind: 'pretty' });

  let s2 = setup({ pigs: [[{}, {}], [{ dirty: true }, { dirty: true, pretty: true }]], hands: [['escape'], []] });
  s2 = play(s2, 0, 'escape', T(1, 1));
  assert.deepEqual(s2.roundWinner, { player: 1, kind: 'dirty' });
});

test('幸运鸟：另外 2 张按自选顺序打出，然后抽回 3 张；手里其他幸运鸟作废', () => {
  let s = setup({ pigs: [[{}, {}, {}], [{}]], hands: [['luckybird', 'mud', 'luckybird'], []] });
  s = play(s, 0, 'luckybird');
  assert.equal(s.phase, 'luckybird');
  assert.deepEqual(s.players[0].hand, ['mud']);
  assert.equal(s.discard.filter((c) => c === 'luckybird').length, 2);
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.phase, 'playing');
  assert.equal(s.current, 1);
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(countAllCards(s), total(s));

  // 顺序自选：先猪圈后泥巴
  let s2 = setup({ pigs: [[{}, {}, {}], [{}]], hands: [['luckybird', 'mud', 'barn'], []] });
  s2 = play(s2, 0, 'luckybird');
  s2 = play(s2, 0, 'barn', T(0, 1));
  assert.equal(s2.current, 0, '还剩一张，仍是我的回合');
  s2 = play(s2, 0, 'mud', T(0, 1));
  assert.equal(s2.current, 1);
  assert.throws(() => applyMove(setup({ pigs: [[{}], [{}]], hands: [['luckybird', 'rod', 'rod'], []] }),
    { type: 'swapHand', player: 0 }), RuleError, '幸运鸟有效果，不能换牌');
});

test('裁定 9：幸运鸟回合里，有效果的牌不能弃，必须打出；没效果的只能弃', () => {
  let s = setup({ pigs: [[{ dirty: true }, {}, {}], [{}]], hands: [['luckybird', 'mud', 'farmer'], []] });
  s = play(s, 0, 'luckybird');
  assert.throws(() => applyMove(s, { type: 'discard', player: 0, card: 'mud' }), /必须打出/);
  assert.throws(() => play(s, 0, 'farmer', T(1, 0)), /没有效果/);
  s = applyMove(s, { type: 'discard', player: 0, card: 'farmer' }); // 对手没有脏猪 → 农夫没效果，只能弃
  assert.equal(s.current, 0);
  s = play(s, 0, 'mud', T(0, 1));
  assert.equal(s.current, 1);
  assert.equal(s.players[0].hand.length, 3);
});

test('裁定 9：幸运鸟回合里打出的牌一凑齐就立即获胜', () => {
  let s = setup({ pigs: [[{ dirty: true }, { dirty: true }, {}], [{}]], hands: [['luckybird', 'barn', 'mud'], []] });
  s = play(s, 0, 'luckybird');
  s = play(s, 0, 'mud', T(0, 2));
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 0);
});

// ---------- 锦标赛 ----------
function winRound(s, player, kind) {
  // 直接把局面摆成「差一步」再出牌
  s = structuredClone(s);
  const p = s.players[player];
  for (const q of s.players) { s.deck.push(...q.hand); q.hand = []; }
  p.pigs.forEach((g, i) => Object.assign(g, pig(kind === 'dirty' ? { dirty: i > 0 } : { pretty: i > 0 })));
  const card = kind === 'dirty' ? 'mud' : 'pretty';
  s.deck.splice(s.deck.indexOf(card), 1);
  p.hand = [card];
  s.current = player;
  s.phase = 'playing';
  return applyMove(s, { type: 'play', player, card, target: T(player, 0) });
}

test('锦标赛：脏猪赢拿泥桶、美美猪赢拿奖杯（1→2→3）；一叠拿完比总分', () => {
  let s = createGame({ players: ['a', 'b', 'c'], expansion: true, tournament: true, startPlayer: 0, seed: 5 });
  s = winRound(s, 0, 'dirty');
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.players[0].carrots, 1);
  s = applyMove(s, { type: 'nextRound' });
  assert.equal(s.round, 2);
  assert.equal(s.current, 1, '下一局从上局赢家的下家开始');
  assert.ok(s.players.every((p) => p.pigs.length === 3 && p.pigs.every((g) => !g.dirty && !g.pretty)));
  s = winRound(s, 1, 'pretty');                       // b: 1 星
  s = applyMove(s, { type: 'nextRound' });
  s = winRound(s, 0, 'dirty');                        // a: 1+2 = 3
  s = applyMove(s, { type: 'nextRound' });
  s = winRound(s, 0, 'dirty');                        // a: 3+3 = 6，泥桶拿完
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 0);
});

test('锦标赛：一叠拿完时，分数唯一最高者直接夺冠', () => {
  let s = createGame({ players: ['a', 'b', 'c'], expansion: true, tournament: true, startPlayer: 0, seed: 9 });
  s = winRound(s, 0, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // a 1 胡萝卜
  s = winRound(s, 1, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // b 2 胡萝卜
  s = winRound(s, 1, 'pretty'); s = applyMove(s, { type: 'nextRound' }); // b 2+1 = 3
  s = winRound(s, 0, 'dirty');                                           // a 1+3 = 4，泥桶拿完
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 0);
});

test('锦标赛：平分时只有领先者加赛，落后者不参加，加赛赢家夺冠', () => {
  let s = createGame({ players: ['a', 'b', 'c'], expansion: true, tournament: true, startPlayer: 0, seed: 4 });
  s = winRound(s, 2, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // c 1 胡萝卜
  s = winRound(s, 0, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // a 2 胡萝卜
  s = winRound(s, 1, 'pretty'); s = applyMove(s, { type: 'nextRound' }); // b 1 星
  s = winRound(s, 0, 'pretty'); s = applyMove(s, { type: 'nextRound' }); // a 2+2 = 4
  s = winRound(s, 1, 'dirty');                                           // b 1+3 = 4，泥桶拿完 → a4 b4 c1
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.tiebreak, true);
  assert.deepEqual(s.players.map((p) => p.active), [true, true, false]);

  s = applyMove(s, { type: 'nextRound' });
  assert.equal(s.players[2].pigs.length, 0);
  assert.equal(s.players[2].hand.length, 0);
  assert.notEqual(s.current, 2);

  // 加赛里轮流时跳过 c；c 没有猪，不会被当成「全是脏猪」判赢
  const first = s.current;
  s = structuredClone(s);
  const p = s.players[first];
  s = applyMove(s, { type: 'discard', player: first, card: p.hand[0] });
  assert.equal(s.current, first === 0 ? 1 : 0);
  assert.equal(s.phase, 'playing');

  s = winRound(s, 1, 'dirty');
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 1);
});

test('锦标赛：三人全平时三人都加赛', () => {
  let s = createGame({ players: ['a', 'b', 'c'], expansion: true, tournament: true, startPlayer: 0, seed: 2 });
  s = winRound(s, 0, 'pretty'); s = applyMove(s, { type: 'nextRound' }); // a 1 星
  s = winRound(s, 1, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // b 1 胡萝卜
  s = winRound(s, 0, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // a 1+2 = 3
  s = winRound(s, 1, 'pretty'); s = applyMove(s, { type: 'nextRound' }); // b 1+2 = 3
  s = winRound(s, 2, 'pretty');                                          // c 3 星，奖杯拿完 → 3:3:3
  assert.equal(s.tiebreak, true);
  s = applyMove(s, { type: 'nextRound' });
  assert.ok(s.players.every((p) => p.active && p.pigs.length === 3));
});

// ---------- 中途退出 ----------
test('退出：不是自己回合也能退；手牌和场上的牌进弃牌堆，猪离场，轮流时跳过他', () => {
  let s = setup({
    pigs: [[{}], [{ dirty: true, barn: true, lock: true }, { pretty: true }], [{}]],
    hands: [['mud'], ['rain', 'barn'], ['mud']],
  });
  s = applyMove(s, { type: 'quit', player: 1 });
  const p = s.players[1];
  assert.deepEqual([p.left, p.active, p.pigs.length, p.hand.length], [true, false, 0, 0]);
  assert.ok(s.events.some((e) => e.type === 'quit' && e.player === 1));
  assert.equal(countAllCards(s), total(s));
  assert.equal(s.current, 0, '轮到谁不变');
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.phase, 'gameOver', '0 号只有一只猪，弄脏就赢');

  let t = setup({ pigs: [[{}, {}], [{}, {}], [{}, {}]], hands: [['mud'], ['mud'], ['mud']] });
  t = play(t, 0, 'mud', T(0, 0));
  t = applyMove(t, { type: 'quit', player: 1 });
  assert.equal(t.current, 2, '1 号退出后跳过他');
  assert.throws(() => applyMove(t, { type: 'quit', player: 1 }), /已经退出/);
});

test('退出：轮到自己时退出（包括幸运鸟回合中），轮到下一位', () => {
  let s = setup({ pigs: [[{}, {}, {}], [{}], [{}]], hands: [['luckybird', 'mud', 'barn'], [], []] });
  s = play(s, 0, 'luckybird');
  assert.equal(s.phase, 'luckybird');
  s = applyMove(s, { type: 'quit', player: 0 });
  assert.equal(s.phase, 'playing');
  assert.equal(s.current, 1);
  assert.equal(countAllCards(s), total(s));
});

test('退出：只剩 1 人时，剩下的人直接获胜', () => {
  let s = setup({ pigs: [[{}], [{}]], hands: [['mud'], []] });
  s = applyMove(s, { type: 'quit', player: 0 });
  assert.equal(s.phase, 'gameOver');
  assert.equal(s.champion, 1);
  assert.deepEqual(s.roundWinner, { player: 1, kind: 'forfeit' });
});

test('退出：锦标赛局间退出的人不再参加，也不参与比分', () => {
  let s = createGame({ players: ['a', 'b', 'c'], expansion: true, tournament: true, startPlayer: 0, seed: 3 });
  s = winRound(s, 1, 'dirty');            // b 1 胡萝卜
  s = applyMove(s, { type: 'quit', player: 1 });
  assert.equal(s.phase, 'roundOver');
  s = applyMove(s, { type: 'nextRound' });
  assert.equal(s.players[1].pigs.length, 0);
  assert.notEqual(s.current, 1);
  s = winRound(s, 0, 'dirty');  s = applyMove(s, { type: 'nextRound' }); // a 2
  s = winRound(s, 2, 'dirty');                                           // c 3，泥桶拿完
  assert.equal(s.champion, 2);
});

// ---------- 视图 ----------
test('掷骰子定先手：点数最大的人先手，打平的人重掷', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = createGame({ players: ['甲', '乙', '丙', '丁'], expansion: false, seed });
    const last = s.dice[s.dice.length - 1];
    assert.equal(s.current, last.winner);
    for (const r of s.dice) {
      const best = Math.max(...r.rolls);
      const top = r.players.filter((_, k) => r.rolls[k] === best);
      if (r.winner == null) assert.ok(top.length > 1); else assert.deepEqual(top, [r.winner]);
      assert.ok(r.rolls.every((v) => v >= 1 && v <= 6));
    }
    assert.deepEqual(viewFor(s, 0).dice, s.dice);
  }
  assert.equal(createGame({ players: ['甲', '乙'], expansion: false, startPlayer: 1 }).dice, undefined);
});

test('视图：只看得到自己的手牌，看不到牌堆顺序和随机种子', () => {
  const s = createGame({ players: ['a', 'b'], seed: 11 });
  const v = viewFor(s, 0);
  assert.deepEqual(v.players[0].hand, s.players[0].hand);
  assert.equal(v.players[1].hand, undefined);
  assert.equal(v.players[1].handCount, 3);
  assert.equal(v.deck, undefined);
  assert.equal(v.seed, undefined);
  assert.equal(v.deckCount, s.deck.length);
});

// ---------- 随机对局 ----------
test('随机对局 300 局：不出错、卡牌始终守恒、最终有人获胜', () => {
  for (let g = 0; g < 300; g++) {
    const n = 2 + (g % 3);
    const expansion = g % 2 === 0;
    let s = createGame({ players: Array.from({ length: n }, (_, i) => `P${i}`), expansion, blitz: g % 5 === 0, seed: g });
    let rnd = g * 7919 + 1;
    const pick = (arr) => { rnd = (rnd * 48271) % 2147483647; return arr[rnd % arr.length]; };
    for (let step = 0; step < 5000 && s.phase !== 'gameOver'; step++) {
      const me = s.current;
      const hand = s.players[me].hand;
      assert.ok(hand.length > 0, '轮到的人手里不该没牌');
      const playable = playableCards(s, me);
      if (playable.length === 0) {
        s = applyMove(s, s.phase === 'playing' && canSwapHand(s, me)
          ? { type: 'swapHand', player: me }
          : { type: 'discard', player: me, card: pick(hand) });
      } else if (s.phase === 'playing' && pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) === 0) {
        s = applyMove(s, { type: 'discard', player: me, card: pick(hand) });
      } else {
        const card = pick(playable);
        const targets = legalTargets(s, me, card);
        s = applyMove(s, { type: 'play', player: me, card, target: targets.length ? pick(targets) : undefined });
      }
      assert.equal(countAllCards(s), expansion ? 86 : 54);
    }
    assert.equal(s.phase, 'gameOver', `第 ${g} 局没有结束`);
  }
});

// ---------- 自创规则：出牌后可再弃一张 ----------
test('自创规则：出牌后可以再弃一张，弃完才补牌、轮到下一位', () => {
  let s = setup({ pigs: [[{}, {}], [{}, {}]], hands: [['mud', 'farmer', 'rain'], ['farmer']] });
  s.options.extraDiscard = true;
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.phase, 'afterPlay');
  assert.equal(s.current, 0);
  assert.equal(s.players[0].hand.length, 2);
  assert.throws(() => play(s, 0, 'rain'), /已经出过牌/);
  assert.throws(() => applyMove(s, { type: 'swapHand', player: 0 }), /已经出过牌/);
  s = applyMove(s, { type: 'discard', player: 0, card: 'farmer' });
  assert.equal(s.phase, 'playing');
  assert.equal(s.current, 1);
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(countAllCards(s), total(s));
});

test('自创规则：出牌后也可以不弃，直接结束回合', () => {
  let s = setup({ pigs: [[{}, {}], [{}, {}]], hands: [['mud', 'farmer', 'rain'], ['farmer']] });
  s.options.extraDiscard = true;
  assert.throws(() => applyMove(s, { type: 'pass', player: 0 }), /不能直接结束回合/);
  s = play(s, 0, 'mud', T(0, 0));
  s = applyMove(s, { type: 'pass', player: 0 });
  assert.equal(s.current, 1);
  assert.equal(s.players[0].hand.length, 3);
});

test('自创规则：不开时出牌后直接轮到下一位；出牌就赢时不再等弃牌', () => {
  let s = setup({ pigs: [[{}, {}], [{}, {}]], hands: [['mud', 'farmer', 'rain'], ['farmer']] });
  s = play(s, 0, 'mud', T(0, 0));
  assert.equal(s.current, 1);
  let w = setup({ pigs: [[{ dirty: true }, {}], [{}, {}]], hands: [['mud', 'farmer', 'rain'], ['farmer']] });
  w.options.extraDiscard = true;
  w = play(w, 0, 'mud', T(0, 1));
  assert.notEqual(w.phase, 'afterPlay');
});

test('暗弃：别人只看到弃了一张，看不到是什么；自己看得到，亮牌换新大家都看得到', () => {
  let s = setup({ pigs: [[{}, {}], [{}, {}]], hands: [['mud', 'farmer', 'rain'], ['farmer']] });
  s = applyMove(s, { type: 'discard', player: 0, card: 'farmer' });
  const mine = viewFor(s, 0).events.find((e) => e.type === 'discard');
  const theirs = viewFor(s, 1).events.find((e) => e.type === 'discard');
  assert.deepEqual(mine.cards, ['farmer']);
  assert.deepEqual(theirs.cards, [null]);
  assert.equal(theirs.hidden, true);
  assert.equal(viewFor(s, 1).discardTop, undefined);
});
