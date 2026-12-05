// 对照官方规则书核对卡牌数量（见 docs/RULES.md）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_CARDS, PIG_CARD_COUNT, buildDeck, pigsPerPlayer, CARD_BY_ID, TOURNAMENT,
} from './cards.js';

const count = (deck) => deck.reduce((m, id) => ((m[id] = (m[id] || 0) + 1), m), {});

test('基础版：54 张行动牌 + 12 张猪 = 66 张，各类数量与 2012 规则书一致', () => {
  const deck = buildDeck();
  assert.equal(deck.length, 54);
  assert.equal(deck.length + PIG_CARD_COUNT, 66);
  assert.deepEqual(count(deck), {
    mud: 21, rain: 4, barn: 9, lightning: 4, rod: 4, farmer: 8, lock: 4,
  });
});

test('扩展「小猪选美」：32 张，各类数量与 2016 规则书一致；合计 86 张行动牌', () => {
  const full = count(buildDeck({ expansion: true }));
  assert.equal(full.pretty + full.escape + full.luckybird, 32);
  assert.deepEqual({ pretty: full.pretty, escape: full.escape, luckybird: full.luckybird },
    { pretty: 16, escape: 12, luckybird: 4 });
  assert.equal(buildDeck({ expansion: true }).length, 86);
});

test('猪的数量：基础版 5/4/3，扩展每人 3；12 张猪卡够用', () => {
  assert.equal(pigsPerPlayer(2), 5);
  assert.equal(pigsPerPlayer(3), 4);
  assert.equal(pigsPerPlayer(4), 3);
  for (const n of [2, 3, 4]) {
    assert.equal(pigsPerPlayer(n, { expansion: true }), 3);
    assert.ok(pigsPerPlayer(n) * n <= PIG_CARD_COUNT);
  }
  assert.throws(() => pigsPerPlayer(5));
});

test('每张卡都有中文名、德文原名和效果说明，id 不重复', () => {
  assert.equal(Object.keys(CARD_BY_ID).length, ACTION_CARDS.length);
  for (const c of ACTION_CARDS) {
    assert.ok(c.name_zh && c.name_de && c.text_zh, c.id);
  }
});

test('锦标赛：泥桶和奖杯各 3 个，按 1-2-3 叠放', () => {
  assert.deepEqual([...TOURNAMENT.buckets], [1, 2, 3]);
  assert.deepEqual([...TOURNAMENT.trophies], [1, 2, 3]);
});
