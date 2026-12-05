// 规则引擎：纯函数，服务器权威。规则与裁定见 docs/RULES.md。
//
// 用法：
//   let s = createGame({ players: ['小明', '小红'], expansion: true, seed: 42 });
//   s = applyMove(s, { type: 'play', player: 0, card: 'mud', target: { player: 0, pig: 1 } });
//   legalTargets(s, 0, 'farmer')  → [{ player: 1, pig: 0 }, ...]
//   viewFor(s, 0)                 → 发给 0 号玩家的视图（隐藏别人手牌和牌堆顺序）
//
// 非法操作抛出 RuleError（message 为中文，可以直接显示给玩家）。

import { CARD_BY_ID, HAND_SIZE, TOURNAMENT, buildDeck, pigsPerPlayer } from './cards.js';

export class RuleError extends Error {
  constructor(message) { super(message); this.name = 'RuleError'; }
}

// ---------- 随机数（可复现） ----------
function mulberry32(seed) {
  return function next() {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function nextRandom(state) {
  // 种子存在 state 里，保证 applyMove 是纯函数、可回放。
  const rng = mulberry32(state.seed);
  const r = rng();
  state.seed = (state.seed + 0x6d2b79f5) | 0;
  return r;
}
function shuffle(state, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- 创建 ----------
const newPig = () => ({ dirty: false, barn: false, rod: false, lock: false, pretty: false });

/**
 * @param {object} o
 * @param {string[]} o.players   昵称，2–4 人
 * @param {boolean} [o.expansion] 加入「小猪选美」
 * @param {boolean} [o.blitz]     闪电脏猪变体：4 张手牌
 * @param {boolean} [o.tournament] 锦标赛（需要 expansion）
 * @param {number}  [o.startPlayer] 先手；默认随机
 * @param {number}  [o.seed]
 */
export function createGame(o) {
  const names = o.players;
  if (!Array.isArray(names) || names.length < 2 || names.length > 4) {
    throw new RuleError('需要 2–4 名玩家');
  }
  if (o.tournament && !o.expansion) throw new RuleError('锦标赛模式需要开启「小猪选美」扩展');
  const state = {
    options: { expansion: !!o.expansion, blitz: !!o.blitz, tournament: !!o.tournament, extraDiscard: !!o.extraDiscard },
    seed: (o.seed ?? Math.floor(Math.random() * 2 ** 31)) | 0,
    players: names.map((name) => ({ name, active: true, pigs: [], hand: [], carrots: 0, stars: 0, awards: [] })),
    deck: [],
    discard: [],
    current: 0,
    phase: 'playing', // playing | luckybird | afterPlay（自创规则：出牌后可再弃一张）| roundOver | gameOver
    round: 0,
    tiebreak: false,
    roundWinner: null, // { player, kind: 'dirty' | 'pretty' }
    champion: null,    // 整场（锦标赛）或本局的最终胜者
    tournament: o.tournament ? { buckets: [...TOURNAMENT.buckets], trophies: [...TOURNAMENT.trophies] } : null,
    events: [],
  };
  state.gameId = state.seed;
  let start = o.startPlayer;
  if (start == null) {
    state.dice = rollForStart(state, names.length);
    start = state.dice[state.dice.length - 1].winner;
  }
  startRound(state, start);
  return state;
}

/** 掷骰子定先手：每人掷一颗，最大的先手；最大点数打平的人再掷，直到分出胜负。 */
function rollForStart(state, n) {
  const rounds = [];
  let contenders = [...Array(n).keys()];
  for (;;) {
    const rolls = contenders.map(() => 1 + Math.floor(nextRandom(state) * 6));
    const best = Math.max(...rolls);
    const top = contenders.filter((_, k) => rolls[k] === best);
    rounds.push({ players: contenders, rolls, winner: top.length === 1 ? top[0] : null });
    if (top.length === 1) return rounds;
    contenders = top;
  }
}

function handSize(state) { return state.options.blitz ? HAND_SIZE.blitz : HAND_SIZE.normal; }

function startRound(state, startPlayer) {
  state.round += 1;
  state.deck = shuffle(state, buildDeck({ expansion: state.options.expansion }));
  state.discard = [];
  state.roundWinner = null;
  state.phase = 'playing';
  const active = state.players.filter((p) => p.active).length;
  const nPigs = pigsPerPlayer(state.options.expansion ? active : state.players.length, state.options);
  for (const p of state.players) {
    p.pigs = p.active ? Array.from({ length: nPigs }, newPig) : [];
    p.hand = [];
  }
  for (const p of state.players) if (p.active) refill(state, p);
  state.current = state.players[startPlayer].active ? startPlayer : nextActive(state, startPlayer);
  state.events = [{ type: 'roundStart', round: state.round, current: state.current }];
}

// ---------- 抽牌 ----------
function drawOne(state) {
  if (state.deck.length === 0) {
    if (state.discard.length === 0) return null;
    state.deck = shuffle(state, state.discard);
    state.discard = [];
    state.events.push({ type: 'reshuffle' });
  }
  return state.deck.pop();
}
function refill(state, player) {
  while (player.hand.length < handSize(state)) {
    const c = drawOne(state);
    if (c == null) break;
    player.hand.push(c);
  }
}

function nextActive(state, from) {
  const n = state.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (state.players[i].active) return i;
  }
  return from;
}

// ---------- 合法目标 ----------
const isOpp = (state, me, i) => i !== me && state.players[i].active;

/** 某张卡对某只猪是否合法（不检查手牌）。 */
function canTarget(state, me, cardId, t) {
  const p = state.players[t.player];
  const pig = p && p.pigs[t.pig];
  if (!pig) return false;
  const self = t.player === me;
  switch (cardId) {
    case 'mud':       return self && !pig.dirty && !pig.pretty;
    case 'barn':      return self && !pig.barn;
    case 'rod':       return self && pig.barn && !pig.rod;
    case 'lock':      return self && pig.barn && pig.dirty && !pig.pretty && !pig.lock;
    case 'lightning': return isOpp(state, me, t.player) && pig.barn && !pig.rod;
    case 'farmer':    return isOpp(state, me, t.player) && pig.dirty && !pig.pretty && !pig.lock;
    case 'pretty':    return !pig.pretty && !(pig.barn && pig.lock);
    case 'escape':    return pig.pretty;
    default:          return false;
  }
}

const NO_TARGET = new Set(['rain', 'luckybird']);

/** 一张卡的所有合法目标。不需要目标的卡（下雨、幸运鸟）返回 []。 */
export function legalTargets(state, me, cardId) {
  if (NO_TARGET.has(cardId)) return [];
  const out = [];
  state.players.forEach((p, pi) => p.pigs.forEach((_, gi) => {
    const t = { player: pi, pig: gi };
    if (canTarget(state, me, cardId, t)) out.push(t);
  }));
  return out;
}

/** 这张卡现在能不能打出（有没有效果）。裁定 1：没效果只能弃；裁定 2：全都没效果才能换牌。 */
export function hasEffect(state, me, cardId) {
  if (cardId === 'luckybird') return true;
  if (cardId === 'rain') {
    return state.players.some((p) => p.pigs.some((g) => g.dirty && !g.barn && !g.pretty));
  }
  return legalTargets(state, me, cardId).length > 0;
}

/** 裁定 2：只有手里每张牌都打不出（都没有效果）时，才能「亮牌、全弃、重抽」。 */
export function canSwapHand(state, me) {
  const p = state.players[me];
  return state.phase === 'playing' && state.current === me && p.hand.length > 0
    && p.hand.every((c) => !hasEffect(state, me, c));
}

/** 手里哪些牌现在能打出（给 UI 用：其余的牌只能弃）。 */
export function playableCards(state, me) {
  return [...new Set(state.players[me].hand)].filter((c) => hasEffect(state, me, c));
}

/** 这张牌为什么现在没有效果（给玩家看的一句话）。有效果时返回 null。 */
export function explainNoEffect(state, me, cardId) {
  if (hasEffect(state, me, cardId)) return null;
  const mine = state.players[me]?.pigs || [];
  switch (cardId) {
    case 'mud':       return '你没有能弄脏的干净猪了（盖着美美猪的也不行）';
    case 'rain':      return '场上没有能被雨冲干净的脏猪（有猪圈或美美猪的不受影响）';
    case 'barn':      return '你的猪都已经有猪圈了';
    case 'rod':       return mine.some((g) => g.barn) ? '你的猪圈都已经装好避雷针了' : '你还没有猪圈，避雷针要装在猪圈上';
    case 'lock':      return '要先有猪圈、而且圈里是脏猪（不能是美美猪）才能钉死圈门';
    case 'lightning': return '对手没有能烧的猪圈（装了避雷针的烧不掉）';
    case 'farmer':    return '对手没有能刷的脏猪（圈门钉死的、美美猪都刷不了）';
    case 'pretty':    return '没有能打扮的猪（已经是美美猪的、圈门钉死的脏猪都不行）';
    case 'escape':    return '场上没有美美猪可以赶走';
    default:          return '现在用不了';
  }
}

const cardName = (id) => CARD_BY_ID[id]?.name_zh ?? id;

// ---------- 执行 ----------
function resolve(state, me, cardId, target) {
  const ev = { type: 'play', player: me, card: cardId, target: target ?? null };
  const pigAt = (t) => state.players[t.player].pigs[t.pig];
  switch (cardId) {
    case 'mud':
      pigAt(target).dirty = true;
      state.discard.push('mud');
      break;
    case 'rain': {
      const cleaned = [];
      state.players.forEach((p, pi) => p.pigs.forEach((g, gi) => {
        if (g.dirty && !g.barn && !g.pretty) { g.dirty = false; cleaned.push({ player: pi, pig: gi }); }
      }));
      ev.cleaned = cleaned;
      state.discard.push('rain');
      break;
    }
    case 'barn':
      pigAt(target).barn = true;
      break;
    case 'rod':
      pigAt(target).rod = true;
      break;
    case 'lock':
      pigAt(target).lock = true;
      break;
    case 'lightning': {
      const g = pigAt(target);
      g.barn = false;
      state.discard.push('barn');
      if (g.lock) { g.lock = false; state.discard.push('lock'); }
      state.discard.push('lightning');
      break;
    }
    case 'farmer':
      pigAt(target).dirty = false;
      state.discard.push('farmer');
      break;
    case 'pretty':
      pigAt(target).pretty = true;
      break;
    case 'escape':
      pigAt(target).pretty = false;
      state.discard.push('pretty', 'escape');
      break;
    case 'luckybird':
      state.discard.push('luckybird');
      break;
    default:
      throw new RuleError(`未知的卡：${cardId}`);
  }
  state.events.push(ev);
}

function winKind(state, p) {
  if (!p.active || p.pigs.length === 0) return null;
  if (p.pigs.every((g) => g.dirty && !g.pretty)) return 'dirty';
  if (state.options.expansion && p.pigs.every((g) => g.pretty)) return 'pretty';
  return null;
}

/** 裁定 8：每张牌结算后检查所有玩家（出牌者优先）。 */
function checkWin(state, me) {
  const order = [me, ...state.players.map((_, i) => i).filter((i) => i !== me)];
  for (const i of order) {
    const kind = winKind(state, state.players[i]);
    if (kind) { endRound(state, i, kind); return true; }
  }
  return false;
}

function endRound(state, winner, kind) {
  state.roundWinner = { player: winner, kind };
  state.events.push({ type: 'roundWin', player: winner, kind });
  const t = state.tournament;
  if (!t) { finish(state, winner); return; }
  if (state.tiebreak) { finish(state, winner); return; }
  const stack = kind === 'dirty' ? t.buckets : t.trophies;
  const value = stack.shift();
  const p = state.players[winner];
  if (kind === 'dirty') p.carrots += value; else p.stars += value;
  p.awards.push({ kind: kind === 'dirty' ? 'bucket' : 'trophy', value });
  state.events.push({ type: 'award', player: winner, kind, value });
  if (t.buckets.length > 0 && t.trophies.length > 0) { state.phase = 'roundOver'; return; }
  // 任意一叠拿完：比总分（中途退出的人不参与）
  const score = (q) => q.carrots + q.stars;
  const eligible = state.players.map((_, i) => i).filter((i) => !state.players[i].left);
  const best = Math.max(...eligible.map((i) => score(state.players[i])));
  const leaders = eligible.filter((i) => score(state.players[i]) === best);
  if (leaders.length === 1) { finish(state, leaders[0]); return; }
  state.tiebreak = true;
  state.players.forEach((q, i) => { q.active = leaders.includes(i); });
  state.phase = 'roundOver';
  state.events.push({ type: 'tiebreak', players: leaders });
}

function finish(state, winner) {
  state.champion = winner;
  state.phase = 'gameOver';
  state.events.push({ type: 'gameOver', player: winner });
}

function endTurn(state) {
  const p = state.players[state.current];
  refill(state, p);
  state.current = nextActive(state, state.current);
  state.phase = 'playing';
  state.events.push({ type: 'turn', current: state.current });
}

/** 玩家中途退出：手牌和场上的牌进弃牌堆，猪离场；剩不到 2 人时剩下的人获胜。 */
function quit(state, me) {
  const p = state.players[me];
  if (!p || p.left) throw new RuleError('你已经退出了');
  if (state.phase === 'gameOver') { p.left = true; return; }
  const wasCurrent = state.current === me && p.active;
  state.discard.push(...p.hand);
  for (const g of p.pigs) {
    if (g.barn) state.discard.push('barn');
    if (g.rod) state.discard.push('rod');
    if (g.lock) state.discard.push('lock');
    if (g.pretty) state.discard.push('pretty');
  }
  p.hand = [];
  p.pigs = [];
  p.left = true;
  p.active = false;
  state.events.push({ type: 'quit', player: me });

  // 还能继续玩的人：进行中的局看 active；局间休息时看没退出的（加赛时只看加赛的人）
  const remaining = state.players.map((_, i) => i).filter((i) => {
    const q = state.players[i];
    if (q.left) return false;
    return state.phase === 'roundOver' && !state.tiebreak ? true : q.active;
  });
  if (remaining.length < 2) {
    const w = remaining[0] ?? null;
    if (w != null) state.roundWinner = { player: w, kind: 'forfeit' };
    finish(state, w);
    return;
  }
  if (wasCurrent && (state.phase === 'playing' || state.phase === 'luckybird' || state.phase === 'afterPlay')) {
    state.current = nextActive(state, me);
    state.phase = 'playing';
    state.events.push({ type: 'turn', current: state.current });
  }
}

function takeFromHand(p, cardId) {
  const i = p.hand.indexOf(cardId);
  if (i < 0) throw new RuleError('你手里没有这张牌');
  p.hand.splice(i, 1);
}

/**
 * 执行一步操作，返回新的 state（不修改传入的 state）。
 * move:
 *   { type: 'play',     player, card, target? }  打出一张牌
 *   { type: 'discard',  player, card }           不出牌，弃掉一张
 *   { type: 'swapHand', player }                 3 张都没效果：亮牌、全弃、重抽
 *   { type: 'pass',     player }                 自创规则：出牌后不再弃牌，直接结束回合
 *   { type: 'nextRound' }                        锦标赛：开始下一局
 *   { type: 'quit',     player }                 中途退出（任何时候都可以）
 */
export function applyMove(prev, move) {
  const state = structuredClone(prev);
  state.events = [];
  state.seq = (prev.seq || 0) + 1; // 客户端据此判断事件是否已播放过

  if (move.type === 'nextRound') {
    if (state.phase !== 'roundOver') throw new RuleError('现在不能开始下一局');
    startRound(state, nextActive(state, state.roundWinner.player));
    return state;
  }
  if (move.type === 'quit') { quit(state, move.player); return state; }

  if (!['playing', 'luckybird', 'afterPlay'].includes(state.phase)) throw new RuleError('这一局已经结束了');
  const me = move.player;
  if (me !== state.current) throw new RuleError('还没轮到你');
  const p = state.players[me];
  const bonus = state.phase === 'luckybird';
  // 自创规则「出牌后可再弃一张」：出过牌后只能再弃一张，或者结束回合
  if (state.phase === 'afterPlay' && move.type !== 'discard' && move.type !== 'pass') {
    throw new RuleError('这回合已经出过牌了：可以再弃一张，或者结束回合');
  }

  switch (move.type) {
    case 'play': {
      const cardId = move.card;
      if (!CARD_BY_ID[cardId]) throw new RuleError(`未知的卡：${cardId}`);
      if (!p.hand.includes(cardId)) throw new RuleError('你手里没有这张牌');
      // 裁定 1：没有效果的牌不能打出，只能弃掉
      if (!hasEffect(state, me, cardId)) {
        throw new RuleError(`「${cardName(cardId)}」现在没有效果：${explainNoEffect(state, me, cardId)}。可以把它弃掉。`);
      }
      let target = null;
      if (!NO_TARGET.has(cardId)) {
        if (!move.target) throw new RuleError('请选择一个目标');
        if (!canTarget(state, me, cardId, move.target)) throw new RuleError('这个目标不能用这张牌');
        target = { player: move.target.player, pig: move.target.pig };
      }
      takeFromHand(p, cardId);
      resolve(state, me, cardId, target);
      if (checkWin(state, me)) return state;

      if (cardId === 'luckybird') {
        // 其他幸运鸟作废
        const extra = p.hand.filter((c) => c === 'luckybird');
        p.hand = p.hand.filter((c) => c !== 'luckybird');
        for (const c of extra) state.discard.push(c);
        if (extra.length) state.events.push({ type: 'discard', player: me, cards: extra, reason: 'luckybird' });
        if (p.hand.length === 0) { endTurn(state); return state; }
        state.phase = 'luckybird';
        state.events.push({ type: 'bonus', player: me, cards: p.hand.length });
        return state;
      }
      if (bonus && p.hand.length > 0) return state;
      if (!bonus && state.options.extraDiscard && p.hand.length > 0) {
        state.phase = 'afterPlay';
        return state;
      }
      endTurn(state);
      return state;
    }
    case 'pass': {
      if (state.phase !== 'afterPlay') throw new RuleError('现在不能直接结束回合，先出一张牌或弃一张牌');
      endTurn(state);
      return state;
    }
    case 'discard': {
      // 裁定 9：幸运鸟回合里，有效果的牌必须打出，只有没效果的才能弃
      if (bonus && p.hand.includes(move.card) && hasEffect(state, me, move.card)) {
        throw new RuleError(`幸运鸟回合：「${cardName(move.card)}」能打出，必须打出`);
      }
      takeFromHand(p, move.card);
      state.discard.push(move.card);
      state.events.push({ type: 'discard', player: me, cards: [move.card] });
      if (bonus && p.hand.length > 0) return state;
      endTurn(state);
      return state;
    }
    case 'swapHand': {
      if (bonus) throw new RuleError('幸运鸟回合不能换牌');
      if (!canSwapHand(state, me)) throw new RuleError('手里还有能起作用的牌，不能换 3 张');
      const cards = p.hand;
      state.discard.push(...cards);
      p.hand = [];
      state.events.push({ type: 'swap', player: me, cards });
      endTurn(state);
      return state;
    }
    default:
      throw new RuleError(`未知操作：${move.type}`);
  }
}

/** 给某位玩家看的视图：别人的手牌只给张数，牌堆只给张数，不含随机种子。 */
export function viewFor(state, me) {
  return {
    options: state.options,
    you: me,
    players: state.players.map((p, i) => ({
      name: p.name, active: p.active, left: !!p.left, pigs: p.pigs, carrots: p.carrots, stars: p.stars, awards: p.awards,
      handCount: p.hand.length,
      hand: i === me ? p.hand : undefined,
    })),
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    current: state.current,
    phase: state.phase,
    round: state.round,
    tiebreak: state.tiebreak,
    roundWinner: state.roundWinner,
    champion: state.champion,
    tournament: state.tournament,
    events: state.events.map((e) => hideDiscard(e, me)),
    seq: state.seq || 0,
    gameId: state.gameId,
    dice: state.dice || null,
    canSwap: canSwapHand(state, me),
    playable: me >= 0 && state.players[me] ? playableCards(state, me) : [],
  };
}

/** 弃牌是暗弃：别人只知道弃了几张，不知道是什么（幸运鸟强制作废的除外）。 */
function hideDiscard(e, me) {
  if (e.type !== 'discard' || e.player === me || e.reason) return e;
  return { ...e, cards: e.cards.map(() => null), hidden: true };
}

/** 卡牌守恒：牌堆 + 弃牌 + 手牌 + 场上附件 = 整副牌。测试和调试用。 */
export function countAllCards(state) {
  const n = state.deck.length + state.discard.length
    + state.players.reduce((s, p) => s + p.hand.length
      + p.pigs.reduce((t, g) => t + g.barn + g.rod + g.lock + g.pretty, 0), 0);
  return n;
}
