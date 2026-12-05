// 客户端：大厅、等待室、手牌 HUD，和 3D 场景联动。规则判断以服务器为准，这里只做提示。
import { FarmScene } from './scene.js';
import { CARD_BY_ID } from '/shared/cards.js';
import { legalTargets } from '/shared/engine.js';

const $ = (id) => document.getElementById(id);
const ICON = {
  mud: '🟤', rain: '🌧️', barn: '🛖', lightning: '⚡', rod: '📍', farmer: '🧽', lock: '🔨',
  pretty: '🎀', escape: '💨', luckybird: '🐦',
};

// ---------- 本地记忆（失败也不影响游戏） ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 无痕模式 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 无痕模式 */ } },
};
let playerId = store.get('pid');
if (!playerId) { playerId = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('pid', playerId); }
$('name').value = store.get('name') || '';

// ---------- 连接 ----------
const socket = window.io({ auth: { playerId } });
let snap = null;          // 服务器最新快照
let selected = null;      // 选中的手牌下标
let lastSeen = { gameId: null, seq: -1 };

socket.on('connect', () => {
  const code = store.get('room');
  if (code) send('join', { code, name: store.get('name') || '' }).catch(() => store.del('room'));
});
socket.on('state', (s) => { snap = s; render(); });

function send(event, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (res) => {
      if (res?.ok) resolve(res);
      else { toast(res?.error || '出错了'); reject(new Error(res?.error)); }
    });
  });
}

// ---------- 3D ----------
const scene = new FarmScene($('scene'), { onPickPig: (t) => playSelected(t) });

// ---------- 大厅 ----------
function myName() {
  const n = $('name').value.trim();
  if (!n) { toast('先取个昵称吧'); $('name').focus(); return null; }
  store.set('name', n);
  return n;
}
$('opt-expansion').addEventListener('change', () => {
  $('opt-tournament').disabled = !$('opt-expansion').checked;
  if (!$('opt-expansion').checked) $('opt-tournament').checked = false;
});
$('create-btn').onclick = async () => {
  const name = myName(); if (!name) return;
  const options = { expansion: $('opt-expansion').checked, blitz: $('opt-blitz').checked, tournament: $('opt-tournament').checked };
  const res = await send('create', { name, options });
  store.set('room', res.code);
};
$('join-btn').onclick = async () => {
  const name = myName(); if (!name) return;
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { toast('房间码是 4 位'); return; }
  const res = await send('join', { code, name });
  store.set('room', res.code);
};
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-btn').click(); });
$('start-btn').onclick = () => send('start');
$('leave-btn').onclick = $('exit-btn').onclick = async () => {
  await send('leave').catch(() => {});
  store.del('room'); snap = null; render();
};
$('again-btn').onclick = () => {
  if (snap?.game?.phase === 'roundOver') send('move', { move: { type: 'nextRound' } });
  else send('start');
};
$('rules-link').onclick = (e) => { e.preventDefault(); $('rules').classList.remove('hidden'); };
$('rules-close').onclick = () => $('rules').classList.add('hidden');

// ---------- 出牌 ----------
$('play-btn').onclick = () => playSelected(null);
$('discard-btn').onclick = () => {
  const card = selectedCard(); if (!card) return;
  send('move', { move: { type: 'discard', card } });
  clearSelection();
};
$('swap-btn').onclick = () => { send('move', { move: { type: 'swapHand' } }); clearSelection(); };
$('cancel-btn').onclick = () => clearSelection();

function selectedCard() {
  const hand = snap?.game?.players[snap.you]?.hand;
  return selected != null && hand ? hand[selected] : null;
}
function clearSelection() { selected = null; renderHand(); }

function playSelected(target) {
  const card = selectedCard(); if (!card) return;
  send('move', { move: { type: 'play', card, target } }).catch(() => {});
  clearSelection();
}

// ---------- 渲染 ----------
function show(id, on) { $(id).classList.toggle('hidden', !on); }

function render() {
  const g = snap?.game;
  show('lobby', !snap);
  show('waiting', !!snap && !g);
  show('hud', !!g);
  if (!snap) { $('scene').style.filter = 'blur(2px)'; return; }
  $('scene').style.filter = '';
  if (!g) return renderWaiting();

  const fresh = g.gameId !== lastSeen.gameId || g.seq > lastSeen.seq;
  const replay = g.gameId !== lastSeen.gameId && g.seq > 0; // 重连时不重播旧特效
  scene.update(g, { playEvents: fresh && !replay });
  if (fresh) { for (const e of g.events) logEvent(e, g); }
  lastSeen = { gameId: g.gameId, seq: g.seq };

  const me = g.players[snap.you];
  const myTurn = g.current === snap.you && (g.phase === 'playing' || g.phase === 'luckybird');
  $('hud-code').textContent = snap.code;
  $('turn').textContent = g.phase === 'gameOver' || g.phase === 'roundOver' ? '本局结束'
    : myTurn ? (g.phase === 'luckybird' ? '幸运鸟！继续出剩下的牌' : '轮到你了') : `等待 ${g.players[g.current].name} 出牌…`;
  $('turn').classList.toggle('mine', myTurn);
  const t = g.tournament ? ` · 第 ${g.round} 局` : '';
  $('piles').textContent = `牌堆 ${g.deckCount} · 弃牌 ${g.discardCount}${t}`;
  if (!myTurn) selected = null;
  renderHand();
  renderResult(g, me);
}

function renderWaiting() {
  $('room-code').textContent = snap.code;
  $('seat-list').innerHTML = '';
  snap.seats.forEach((s, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span></span><span class="tag"></span>`;
    li.firstChild.textContent = `🐷 ${s.name}`;
    li.lastChild.textContent = [s.host ? '房主' : '', i === snap.you ? '你' : ''].filter(Boolean).join(' · ');
    $('seat-list').appendChild(li);
  });
  const o = snap.options;
  $('opt-summary').textContent = [o.expansion ? '含「小猪选美」' : '基础版', o.blitz ? '闪电变体（4 张手牌）' : '', o.tournament ? '锦标赛' : ''].filter(Boolean).join(' · ');
  show('start-btn', snap.isHost);
  $('start-btn').disabled = snap.seats.length < 2;
  $('start-btn').textContent = snap.seats.length < 2 ? '至少 2 人才能开始' : `开始游戏（${snap.seats.length} 人）`;
  show('wait-host', !snap.isHost);
}

function renderHand() {
  const g = snap?.game;
  const hand = g?.players[snap.you]?.hand || [];
  const myTurn = g && g.current === snap.you && (g.phase === 'playing' || g.phase === 'luckybird');
  const playable = new Set(g?.playable || []);
  $('hand').innerHTML = '';
  hand.forEach((id, i) => {
    const c = CARD_BY_ID[id];
    const el = document.createElement('div');
    el.className = 'card' + (selected === i ? ' selected' : '') + (myTurn && !playable.has(id) ? ' dead' : '');
    el.dataset.kind = id;
    el.innerHTML = `<div class="icon"></div><div class="name"></div><div class="text"></div>`;
    el.querySelector('.icon').textContent = ICON[id];
    el.querySelector('.name').textContent = c.name_zh;
    el.querySelector('.text').textContent = c.text_zh;
    if (c.set === 'sauschoen') { const b = document.createElement('span'); b.className = 'badge'; b.textContent = '选美'; el.appendChild(b); }
    el.onclick = () => { if (!myTurn) { toast('还没轮到你'); return; } selected = selected === i ? null : i; renderHand(); };
    $('hand').appendChild(el);
  });

  // 操作按钮与提示
  const card = selectedCard();
  let hint = '';
  let targets = [];
  const canPlay = card && playable.has(card);
  if (!g || g.phase === 'roundOver' || g.phase === 'gameOver') hint = '';
  else if (!myTurn) hint = '看看大家的农场吧～';
  else if (!card) hint = g.canSwap ? '手里的牌都打不出：可以亮牌换手牌，或弃掉一张' : (g.phase === 'luckybird' ? '幸运鸟：剩下的牌按你想要的顺序全部打出（没效果的只能弃）' : '选一张牌：打出，或者弃掉');
  else if (!canPlay) hint = `「${CARD_BY_ID[card].name_zh}」现在没有效果，只能弃掉`;
  else if (card === 'rain' || card === 'luckybird') hint = CARD_BY_ID[card].text_zh;
  else { targets = legalTargets(g, snap.you, card); hint = `点一只发光的猪：${CARD_BY_ID[card].text_zh}`; }
  $('hint').textContent = hint;
  scene.setHighlights(targets);
  show('play-btn', !!canPlay && (card === 'rain' || card === 'luckybird'));
  show('discard-btn', !!card && !(g.phase === 'luckybird' && canPlay)); // 幸运鸟回合：能打的必须打
  show('cancel-btn', !!card);
  show('swap-btn', !!myTurn && !card && !!g.canSwap);
}

function renderResult(g) {
  const over = g.phase === 'roundOver' || g.phase === 'gameOver';
  show('result', over);
  if (!over) return;
  const w = g.roundWinner;
  const champ = g.champion;
  const name = (i) => g.players[i]?.name ?? '';
  const kindText = w?.kind === 'pretty' ? '全是美美猪！' : '全是脏猪！';
  if (g.phase === 'gameOver') {
    $('result-title').textContent = champ === snap.you ? '🏆 你赢了！' : `🏆 ${name(champ)} 赢了！`;
    $('result-sub').textContent = g.tournament ? '锦标赛结束' : `${name(w.player)} 的农场${kindText}`;
  } else {
    $('result-title').textContent = `${name(w.player)} 赢下第 ${g.round} 局`;
    $('result-sub').textContent = g.tiebreak ? `${kindText} 总分打平，领先者加赛决胜！` : kindText;
  }
  $('score-list').innerHTML = '';
  if (g.tournament) {
    g.players.forEach((p) => {
      const li = document.createElement('li');
      li.innerHTML = '<span></span><span></span>';
      li.firstChild.textContent = p.name;
      li.lastChild.textContent = `🥕 ${p.carrots}  ⭐ ${p.stars}  = ${p.carrots + p.stars}`;
      $('score-list').appendChild(li);
    });
  }
  $('again-btn').textContent = g.phase === 'roundOver' ? '开始下一局' : '再来一场';
  show('again-btn', snap.isHost);
}

// ---------- 日志与提示 ----------
function logEvent(e, g) {
  const n = (i) => g.players[i]?.name ?? '?';
  const pigOf = (t) => (t ? `${n(t.player)} 的 ${t.pig + 1} 号猪` : '');
  let text = '';
  switch (e.type) {
    case 'roundStart': text = `第 ${e.round} 局开始，${n(e.current)} 先出牌`; break;
    case 'play': {
      const c = CARD_BY_ID[e.card];
      text = `${n(e.player)} 打出「${c.name_zh}」` + (e.target ? ` → ${pigOf(e.target)}` : '');
      if (e.card === 'rain') text += `，冲干净了 ${e.cleaned.length} 只猪`;
      if (e.card === 'mud' && e.player === snap.you) toast('脏小猪！🐽');
      break;
    }
    case 'discard': text = `${n(e.player)} 弃掉了 ${e.cards.length} 张牌` + (e.reason === 'luckybird' ? '（多余的幸运鸟）' : ''); break;
    case 'swap': text = `${n(e.player)} 亮牌：${e.cards.map((c) => CARD_BY_ID[c].name_zh).join('、')}，全部换掉`; break;
    case 'reshuffle': text = '牌堆用完了，弃牌堆洗成新牌堆'; break;
    case 'roundWin': text = `🎉 ${n(e.player)} 的猪${e.kind === 'pretty' ? '全是美美猪' : '全脏了'}！`; break;
    case 'award': text = `${n(e.player)} 获得${e.kind === 'dirty' ? `泥桶（${e.value} 根胡萝卜）` : `奖杯（${e.value} 颗星）`}`; break;
    default: return;
  }
  const p = document.createElement('p');
  p.textContent = text;
  $('log').prepend(p);
  while ($('log').childElementCount > 40) $('log').lastChild.remove();
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  show('toast', true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show('toast', false), 2200);
}

// ---------- 规则说明 ----------
$('rules-body').innerHTML = `
<p>目标：先让自己面前的猪<b>全部变脏</b>的人获胜（开了「小猪选美」时，<b>全是美美猪</b>也算赢）。</p>
<p>每回合二选一：<b>打出 1 张有效果的牌</b>，或者<b>弃掉 1 张</b>，然后摸回满手。手牌全都打不出时，可以亮牌全部换掉。</p>
<dl>${Object.values(CARD_BY_ID).map((c) => `<dt>${ICON[c.id]} ${c.name_zh} ×${c.count}${c.set === 'sauschoen' ? '（选美扩展）' : ''}</dt><dd>${c.text_zh}</dd>`).join('')}</dl>
<p class="sub">规则致敬一款经典德国卡牌游戏；本作的名称、美术和 3D 模型均为原创。</p>`;

render();
