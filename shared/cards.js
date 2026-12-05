// 卡牌定义：引擎和 UI 共用的唯一数据源。
// 数量来自官方规则书，见 docs/RULES.md。
//
// target:   self     只能对自己的猪/猪圈用
//           opponent 只能对对手用
//           any      对任何玩家都能用
//           all      对全场生效，不选目标
//           none     不选目标（幸运鸟）
// attachTo: pig      贴在猪上（猪圈）
//           barn     贴在已有的猪圈上（避雷针、钉死圈门）
//           cover    盖在猪上（美美猪）
//           discard  结算后进弃牌堆

export const SETS = Object.freeze({ BASE: 'base', SAUSCHOEN: 'sauschoen' });

export const ACTION_CARDS = Object.freeze([
  // —— 基础版（54 张）——
  { id: 'mud',       set: 'base', count: 21, name_zh: '泥巴',     name_de: 'Matsch',                 target: 'self',     attachTo: 'discard',
    text_zh: '把自己的一只干净猪变成脏猪。' },
  { id: 'rain',      set: 'base', count: 4,  name_zh: '下雨',     name_de: 'Regen',                  target: 'all',      attachTo: 'discard',
    text_zh: '场上所有没有猪圈的脏猪都变干净，自己的也一样。' },
  { id: 'barn',      set: 'base', count: 9,  name_zh: '猪圈',     name_de: 'Stall',                  target: 'self',     attachTo: 'pig',
    text_zh: '给自己的一只猪盖猪圈，挡雨，但挡不住农夫。' },
  { id: 'lightning', set: 'base', count: 4,  name_zh: '闪电',     name_de: 'Blitz',                  target: 'opponent', attachTo: 'discard',
    text_zh: '烧掉对手一个没有避雷针的猪圈，圈门一起烧掉。' },
  { id: 'rod',       set: 'base', count: 4,  name_zh: '避雷针',   name_de: 'Blitzableiter',          target: 'self',     attachTo: 'barn',
    text_zh: '装在自己的猪圈上，这个猪圈不会再被闪电烧掉。' },
  { id: 'farmer',    set: 'base', count: 8,  name_zh: '农夫刷猪', name_de: 'Bauer-schrubbt-die-Sau', target: 'opponent', attachTo: 'discard',
    text_zh: '把对手的一只脏猪刷干净，圈门钉死的除外。' },
  { id: 'lock',      set: 'base', count: 4,  name_zh: '钉死圈门', name_de: 'Bauer-ärgere-dich',      target: 'self',     attachTo: 'barn',
    text_zh: '钉死自己关着脏猪的猪圈，农夫再也刷不了它。' },

  // —— 扩展「小猪选美」（32 张）——
  { id: 'pretty',    set: 'sauschoen', count: 16, name_zh: '美美猪',   name_de: 'Schönsau',      target: 'any',  attachTo: 'cover',
    text_zh: '盖在任意一只猪上，下雨、泥巴、农夫都去不掉。' },
  { id: 'escape',    set: 'sauschoen', count: 12, name_zh: '溜之大吉', name_de: 'Aus-dem-Staub', target: 'any',  attachTo: 'discard',
    text_zh: '移除场上一张美美猪，露出下面原来的猪。' },
  { id: 'luckybird', set: 'sauschoen', count: 4,  name_zh: '幸运鸟',   name_de: 'Glücksvogel',   target: 'none', attachTo: 'discard',
    text_zh: '再打出另外两张手牌，然后抽三张。' },
]);

// 双面猪卡（干净面 / 脏面），只在基础版里有，共 12 张。
export const PIG_CARD_COUNT = 12;

// 基础版：猪的数量按人数定。扩展：每人固定 3 只。
export const PIGS_PER_PLAYER = Object.freeze({
  base: Object.freeze({ 2: 5, 3: 4, 4: 3 }),
  sauschoen: Object.freeze({ 2: 3, 3: 3, 4: 3 }),
});

export const HAND_SIZE = Object.freeze({ normal: 3, blitz: 4 });

// 锦标赛道具：数组顺序就是叠放顺序，第一个在最上面。
export const TOURNAMENT = Object.freeze({
  buckets: Object.freeze([1, 2, 3]),  // 泥桶上的胡萝卜数，靠脏猪赢时拿
  trophies: Object.freeze([1, 2, 3]), // 奖杯上的星星数，靠美美猪赢时拿
});

export const CARD_BY_ID = Object.freeze(
  Object.fromEntries(ACTION_CARDS.map((c) => [c.id, c]))
);

/** 返回本局要用的行动牌（未洗混）。expansion=true 时加入小猪选美。 */
export function buildDeck({ expansion = false } = {}) {
  const deck = [];
  for (const card of ACTION_CARDS) {
    if (card.set === 'sauschoen' && !expansion) continue;
    for (let i = 0; i < card.count; i++) deck.push(card.id);
  }
  return deck;
}

/** 每位玩家的猪数。 */
export function pigsPerPlayer(playerCount, { expansion = false } = {}) {
  const n = PIGS_PER_PLAYER[expansion ? 'sauschoen' : 'base'][playerCount];
  if (!n) throw new Error(`不支持 ${playerCount} 人，只能 2–4 人`);
  return n;
}
