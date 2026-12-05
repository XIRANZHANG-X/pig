// 客户端：大厅、等待室、手牌 HUD，和 3D 场景联动。规则判断以服务器为准，这里负责提示和动画。
import { FarmScene } from './scene.js';
import { artUrl, playVariant } from './cardart.js';
import { CARD_BY_ID } from '/shared/cards.js';
import { legalTargets, explainNoEffect } from '/shared/engine.js';
import { EMOTES } from '/shared/emotes.js';

const $ = (id) => document.getElementById(id);
const ICON = {
  mud: '🟤', rain: '🌧️', barn: '🛖', lightning: '⚡', rod: '📍', farmer: '🧽', lock: '🔨',
  pretty: '🎀', escape: '💨', luckybird: '🐦',
};
const SCOPE = { self: '用在自己的猪', opponent: '用在对手的猪', any: '用在任意一只猪', all: '全场生效', none: '再出两张' };

// ---------- 本地记忆（失败也不影响游戏） ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 无痕模式 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 无痕模式 */ } },
};
let playerId = store.get('pid');
if (!playerId) { playerId = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('pid', playerId); }
$('name').value = store.get('name') || '';
const invite = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);
if (invite) $('code').value = invite;

// ---------- 状态 ----------
let snap = null;          // 服务器最新快照
let selected = null;      // 选中的手牌下标
let lastSeen = { gameId: null, seq: -1 };
let wasMyTurn = false;
let handKey = '';         // 手牌内容没变时不重建 DOM，选中动画才顺滑
const abandoned = new Set();
const rulesShown = new Set(); // 每个房间只在第一局开局时自动弹规则 // 刚退出的房间：路上迟到的快照直接丢掉

const isLive = (g) => g && ['playing', 'luckybird', 'afterPlay'].includes(g.phase);
let intro = false; // 开局掷骰子还没播完：先别亮「轮到你了」，免得剧透谁先手
const isMyTurn = (g) => !intro && isLive(g) && g.current === snap?.you;
const nameOf = (g, i) => (i === snap?.you ? '你' : g.players[i]?.name ?? '?');
const ownerOf = (g, t) => (t.player === snap?.you ? '你' : g.players[t.player]?.name ?? '?');

// ---------- 连接 ----------
const socket = window.io({ auth: { playerId } });
socket.on('connect', () => {
  const code = store.get('room');
  if (code) {
    send('join', { code, name: store.get('name') || '' }).catch((e) => { goLobby(); toast(`没能回到房间 ${code}：${e.message}`, 'warn'); });
  }
});
socket.on('disconnect', () => { if (snap) toast('网络断开了，正在重连…', 'warn'); });
socket.on('state', (s) => {
  if (abandoned.has(s.code)) return;
  snap = s;
  render();
});

function send(event, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) reject(new Error('网络有点慢，请再试一次'));
      else if (res?.ok) resolve(res);
      else reject(new Error(res?.error || '出错了'));
    });
  });
}

// ---------- 3D ----------
const scene = new FarmScene($('scene'), {
  onPickPig: (t) => pickPig(t),
  onIdle: () => { if (snap?.game) renderResult(snap.game); },
});

// ---------- 屏幕中央的展示队列（出牌、回合提示） ----------
const stage = {
  el: $('stage'), q: [], busy: false, timer: null, onIdle: null,
  hold: false, // 开局规则页打开时先不播，点「明白了」再播
  push(node, ms, onShow) { this.q.push({ node, ms, onShow }); if (!this.busy && !this.hold) this.next(); },
  resume() { this.hold = false; if (!this.busy) this.next(); },
  next() {
    clearTimeout(this.timer);
    if (this.hold) { this.busy = false; this.el.innerHTML = ''; return; }
    const item = this.q.shift();
    if (!item) {
      this.busy = false; this.el.innerHTML = '';
      const cb = this.onIdle; this.onIdle = null; cb?.();
      return;
    }
    this.busy = true;
    this.el.innerHTML = '';
    this.el.dataset.kind = item.node.classList.contains('played') ? 'played' : 'banner';
    this.el.appendChild(item.node);
    item.onShow?.(item.node);
    const ms = this.q.length > 2 ? Math.min(item.ms, 600) : item.ms; // 积压时加快
    this.timer = setTimeout(() => { item.node.classList.add('leaving'); this.timer = setTimeout(() => this.next(), 280); }, ms);
  },
  clear() { clearTimeout(this.timer); this.q = []; this.busy = false; this.hold = false; intro = false; this.onIdle = null; this.el.innerHTML = ''; },
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function banner(text, sub, soft = false) {
  const b = el('div', 'banner' + (soft ? ' soft' : ''), text);
  if (sub) b.appendChild(el('small', null, sub));
  return b;
}
/** 卡牌：插画 + 牌名（效果说明在选中后显示在手牌上方） */
function cardNode(id, variant = 0) {
  const c = CARD_BY_ID[id];
  const n = el('div', 'card');
  n.dataset.kind = id;
  const img = el('img', 'art');
  img.src = artUrl(id, variant);
  img.alt = c.name_zh;
  img.draggable = false;
  n.appendChild(img);
  n.appendChild(el('div', 'name', c.name_zh));
  return n;
}
/** 屏幕上方的一条出牌播报（大卡在 3D 里立在出牌人面前） */
function playedNode(id, caption, sub, discard = false, variant = 0) {
  const wrap = el('div', 'played' + (discard ? ' discard' : ''));
  if (id) wrap.appendChild(cardNode(id, variant));
  const cap = el('div', 'caption', caption);
  if (sub) cap.appendChild(el('small', null, sub));
  wrap.appendChild(cap);
  return wrap;
}

function effectText(e, g) {
  const t = e.target;
  switch (e.card) {
    case 'mud': return `${ownerOf(g, t)}的一只猪变成了脏猪！`;
    case 'rain': return e.cleaned?.length ? `${e.cleaned.length} 只没进猪圈的脏猪被冲干净了` : '下了一场雨';
    case 'barn': return `${ownerOf(g, t)}的猪住进了猪圈，不怕下雨了`;
    case 'lightning': return `${ownerOf(g, t)}的猪圈被烧掉了！`;
    case 'rod': return `${ownerOf(g, t)}的猪圈装上了避雷针`;
    case 'farmer': return `${ownerOf(g, t)}的一只脏猪被刷干净了`;
    case 'lock': return `${ownerOf(g, t)}钉死了圈门，农夫进不来了`;
    case 'pretty': return `${ownerOf(g, t)}的一只猪被打扮成了美美猪`;
    case 'escape': return `${ownerOf(g, t)}的美美猪溜走了`;
    case 'luckybird': return '可以再打出剩下的牌！';
    default: return '';
  }
}

function stageEvent(e, g) {
  const me = snap.you;
  switch (e.type) {
    case 'roundStart':
      if (e.round === 1 && g.dice?.length) {
        intro = true;
        g.dice.forEach((r, k) => { const d = diceNode(g, r, k, g.dice.length); stage.push(d.box, d.ms, d.onShow); });
      }
      stage.push(banner(g.tournament ? `第 ${e.round} 局开始` : '游戏开始！', `${nameOf(g, e.current)}先出牌`, true), 1200,
        () => { if (intro) { intro = false; render(); } });
      break;
    case 'play':
      stage.push(playedNode(e.card, `${nameOf(g, e.player)}打出「${CARD_BY_ID[e.card].name_zh}」`, effectText(e, g), false, playVariant(e)), e.player === me ? 1500 : 2100);
      break;
    case 'discard':
      for (const c of e.cards) {
        if (!c) { stage.push(playedNode(null, `${nameOf(g, e.player)}弃掉了一张牌`, '弃的是什么，只有本人知道', true), 1100); continue; }
        stage.push(playedNode(c, `${nameOf(g, e.player)}弃掉了「${CARD_BY_ID[c].name_zh}」`, e.reason === 'luckybird' ? '多余的幸运鸟作废' : null, true), e.player === me ? 700 : 1100);
      }
      break;
    case 'swap':
      stage.push(banner(`${nameOf(g, e.player)}亮牌换新`, e.cards.map((c) => CARD_BY_ID[c].name_zh).join('、') + ' 都用不了', true), 1500);
      break;
    case 'bonus':
      if (e.player === me) stage.push(banner('🐦 幸运鸟！', `把剩下的 ${e.cards} 张牌也打出去`), 1400);
      break;
    case 'quit':
      stage.push(banner(`${g.players[e.player].name} 退出了游戏`, '猪和手牌都已离场', true), 1500);
      break;
    case 'roundWin':
      stage.push(banner(e.kind === 'pretty' ? '🎀 全是美美猪！' : '🐷 全是脏猪！', `${nameOf(g, e.player)}赢下了这一局`), 1800);
      break;
    default:
      break;
  }
}

// ---------- 提示音、标题提醒 ----------
let audioCtx = null;
let soundOn = store.get('sound') !== 'off';
$('sound-btn').textContent = soundOn ? '🔊' : '🔇';
document.addEventListener('pointerdown', () => { try { audioCtx ||= new AudioContext(); audioCtx.resume(); } catch { /* 不支持音频 */ } }, { once: true });
function ding() {
  if (!soundOn) return;
  try {
    audioCtx ||= new AudioContext();
    const t = audioCtx.currentTime;
    [660, 880, 1175].forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const s = t + i * 0.12;
      gain.gain.setValueAtTime(0.0001, s);
      gain.gain.exponentialRampToValueAtTime(0.2, s + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, s + 0.3);
      o.connect(gain).connect(audioCtx.destination);
      o.start(s); o.stop(s + 0.32);
    });
  } catch { /* 不支持音频 */ }
}
$('sound-btn').onclick = () => {
  soundOn = !soundOn;
  store.set('sound', soundOn ? 'on' : 'off');
  $('sound-btn').textContent = soundOn ? '🔊' : '🔇';
  if (soundOn) ding();
};
function updateTitle() { document.title = isMyTurn(snap?.game) && document.hidden ? '🔔 轮到你了！· 泥潭农场' : '泥潭农场'; }
document.addEventListener('visibilitychange', updateTitle);

// ---------- 大厅 ----------
function myName() {
  const n = $('name').value.trim();
  if (!n) { toast('先取个昵称吧', 'warn'); $('name').focus(); return null; }
  store.set('name', n);
  return n;
}
$('opt-expansion').addEventListener('change', () => {
  $('opt-tournament').disabled = !$('opt-expansion').checked;
  if (!$('opt-expansion').checked) $('opt-tournament').checked = false;
});
const lobbyOptions = () => ({
  expansion: $('opt-expansion').checked, blitz: $('opt-blitz').checked,
  tournament: $('opt-tournament').checked, extraDiscard: $('opt-extra').checked,
});
$('create-btn').onclick = () => {
  const name = myName(); if (!name) return;
  const options = lobbyOptions();
  abandoned.clear();
  send('create', { name, options }).then((res) => store.set('room', res.code)).catch((e) => toast(e.message, 'warn'));
};
$('join-btn').onclick = () => {
  const name = myName(); if (!name) return;
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { toast('房间码是 4 位', 'warn'); return; }
  abandoned.delete(code);
  send('join', { code, name }).then((res) => store.set('room', res.code)).catch((e) => toast(e.message, 'warn'));
};
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-btn').click(); });
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') (invite ? $('join-btn') : $('create-btn')).click(); });

// ---------- 等待室 ----------
$('start-btn').onclick = () => send('start').catch((e) => toast(e.message, 'warn'));
$('copy-btn').onclick = async () => {
  const link = $('invite-link').textContent;
  try { await navigator.clipboard.writeText(link); toast('邀请链接已复制，发给朋友吧'); } catch { toast('复制失败，请手动复制下面的链接', 'warn'); }
};

// ---------- 退出 ----------
function doQuit() {
  hide('confirm');
  if (snap?.code) abandoned.add(snap.code);
  send('quit').catch(() => {});
  goLobby();
  toast('已退出房间');
}
function goLobby() {
  store.del('room');
  snap = null; selected = null; wasMyTurn = false; handKey = '';
  lastSeen = { gameId: null, seq: -1 };
  $('log').innerHTML = '';
  stage.clear();
  scene.clear();
  hide('confirm'); hide('result');
  if (location.search) history.replaceState(null, '', location.pathname);
  render();
}
$('quit-btn').onclick = () => {
  if (snap?.game && snap.game.phase !== 'gameOver') showEl('confirm');
  else doQuit();
};
$('confirm-no').onclick = () => hide('confirm');
$('confirm-yes').onclick = doQuit;
$('leave-btn').onclick = doQuit;
$('exit-btn').onclick = doQuit;
$('again-btn').onclick = () => {
  const p = snap?.game?.phase === 'roundOver' ? send('move', { move: { type: 'nextRound' } }) : send('start');
  p.catch((e) => toast(e.message, 'warn'));
};

// ---------- 出牌 ----------
function selectedCard() {
  const hand = snap?.game?.players[snap.you]?.hand;
  return selected != null && hand ? hand[selected] ?? null : null;
}
function setSelected(i) { selected = i; renderHand(); }

function shakeSelected() {
  const n = $('hand').children[selected];
  if (!n) return;
  n.classList.remove('shake'); void n.offsetWidth; n.classList.add('shake');
}

function doPlay(card, target) {
  send('move', { move: { type: 'play', card, target } })
    .then(() => { selected = null; renderHand(); })
    .catch((e) => { toast(e.message, 'warn'); shakeSelected(); });
}

function onPlay() {
  const g = snap?.game;
  const card = selectedCard();
  if (!card) { toast('先选一张牌'); return; }
  const why = explainNoEffect(g, snap.you, card);
  if (why) {
    toast(`「${CARD_BY_ID[card].name_zh}」现在用不了：${why}。可以点「弃牌」把它弃掉。`, 'warn');
    shakeSelected();
    return;
  }
  if (card === 'rain' || card === 'luckybird') { doPlay(card, null); return; }
  const targets = legalTargets(g, snap.you, card);
  if (targets.length === 1) { doPlay(card, targets[0]); return; }
  toast('点一只发光的猪，选择用在谁身上');
}

function pickPig(t) {
  const card = selectedCard();
  if (!card || !isMyTurn(snap?.game)) return;
  doPlay(card, t);
}

$('play-btn').onclick = onPlay;
$('discard-btn').onclick = () => {
  const card = selectedCard(); if (!card) return;
  send('move', { move: { type: 'discard', card } })
    .then(() => { selected = null; renderHand(); })
    .catch((e) => { toast(e.message, 'warn'); shakeSelected(); });
};
$('cancel-btn').onclick = () => setSelected(null);
$('pass-btn').onclick = () => {
  send('move', { move: { type: 'pass' } }).then(() => setSelected(null)).catch((e) => toast(e.message, 'warn'));
};
$('swap-btn').onclick = () => {
  send('move', { move: { type: 'swapHand' } }).then(() => setSelected(null)).catch((e) => toast(e.message, 'warn'));
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected != null) setSelected(null); });

// ---------- 渲染 ----------
function showEl(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function show(id, on) { $(id).classList.toggle('hidden', !on); }

function render() {
  const g = snap?.game;
  show('lobby', !snap);
  show('waiting', !!snap && !g);
  show('hud', !!g);
  $('scene').style.filter = snap ? '' : 'blur(2px)';
  if (!snap) { hide('result'); hide('confirm'); return; }
  if (!g) {
    hide('result');
    if (lastSeen.gameId != null) { scene.clear(); stage.clear(); $('log').innerHTML = ''; lastSeen = { gameId: null, seq: -1 }; }
    renderWaiting();
    return;
  }

  const newGame = g.gameId !== lastSeen.gameId;
  const fresh = newGame || g.seq !== lastSeen.seq;
  const live = fresh && !(newGame && g.seq > 0); // 重连进来时不重播旧动画
  if (newGame) {
    $('log').innerHTML = ''; stage.clear(); hide('result');
    // 刚开局：先弹出这一桌的规则，点「明白了」后再播掷骰子
    if (live && g.seq === 0 && !rulesShown.has(snap.code)) { rulesShown.add(snap.code); stage.hold = true; openRules(g.options, true); }
  }
  if (fresh) selected = null; // 牌局变了，手牌下标可能已经对不上
  scene.update(g, { live, seats: snap.seats });
  if (fresh) for (const e of g.events) { logEvent(e, g); if (live) stageEvent(e, g); }
  lastSeen = { gameId: g.gameId, seq: g.seq };

  const myTurn = isMyTurn(g);
  if (myTurn && !wasMyTurn) {
    if (live) stage.push(banner('轮到你出牌了！', g.phase === 'luckybird' ? null : '选一张牌，出牌或弃牌'), 1300);
    ding();
  }
  wasMyTurn = myTurn;
  if (!myTurn) selected = null;
  updateTitle();

  $('hud-code').textContent = snap.code;
  $('piles').textContent = `牌堆 ${g.deckCount} · 弃牌 ${g.discardCount}` + (g.tournament ? ` · 第 ${g.round} 局` : '');
  renderStatus(g);
  renderHand();
  renderResult(g);
}

function renderStatus(g) {
  const s = $('status');
  s.className = '';
  if (!isLive(g)) { s.textContent = ''; return; }
  if (intro) { s.textContent = '🎲 掷骰子决定谁先出牌…'; return; }
  if (isMyTurn(g)) {
    s.classList.add('mine');
    s.textContent = g.phase === 'luckybird' ? `🐦 幸运鸟：剩下的 ${g.players[snap.you].hand.length} 张也要出`
      : g.phase === 'afterPlay' ? '🗑️ 要不要再弃一张？' : '🐷 轮到你了！';
    return;
  }
  const seat = snap.seats[g.current];
  s.textContent = seat && !seat.connected ? `📴 ${g.players[g.current].name} 掉线了，稍等一下…` : `⏳ 等待 ${g.players[g.current].name} 出牌…`;
}

function renderWaiting() {
  $('room-code').textContent = snap.code;
  $('invite-link').textContent = `${location.origin}/?room=${snap.code}`;
  $('seat-list').innerHTML = '';
  const seats = snap.seats.filter((s) => !s.left);
  snap.seats.forEach((s, i) => {
    if (s.left) return;
    const li = el('li', s.connected ? '' : 'offline');
    li.appendChild(el('span', null, `🐷 ${s.name}`));
    li.appendChild(el('span', 'tag', [s.host ? '房主' : '', i === snap.you ? '你' : '', s.connected ? '' : '离线'].filter(Boolean).join(' · ')));
    $('seat-list').appendChild(li);
  });
  const o = snap.options;
  $('opt-summary').textContent = '规则：' + [o.expansion ? '基础 + 小猪选美' : '基础版', o.blitz ? '闪电变体（4 张手牌）' : '', o.tournament ? '锦标赛' : '', o.extraDiscard ? '出牌后可再弃一张（自创）' : ''].filter(Boolean).join(' · ');
  let note = '';
  if (snap.previousGameOver) note = '上一局刚结束，等房主开新的一局。';
  else if (!snap.isHost) note = '等待房主开始游戏…';
  else if (seats.length < 2) note = '至少 2 人才能开始，把房间码或邀请链接发给朋友吧。';
  $('wait-note').textContent = note;
  show('start-btn', snap.isHost);
  $('start-btn').disabled = seats.length < 2;
  $('start-btn').textContent = seats.length < 2 ? '等朋友加入…' : `开始游戏（${seats.length} 人）`;
}

function renderHand() {
  const g = snap?.game;
  const hand = g?.players[snap.you]?.hand || [];
  const myTurn = isMyTurn(g);
  const box = $('hand');
  box.className = myTurn ? 'active' : 'idle';
  const key = `${g?.gameId}:${g?.seq}:${hand.join(',')}`;
  if (key !== handKey) {
    handKey = key;
    box.innerHTML = '';
    hand.forEach((id, i) => {
      const n = cardNode(id, i);
      n.onclick = () => {
        if (!isMyTurn(snap?.game)) { toast('还没轮到你，先看看大家的农场吧'); return; }
        setSelected(selected === i ? null : i);
      };
      n.ondblclick = () => { if (isMyTurn(snap?.game)) { selected = i; renderHand(); onPlay(); } };
      box.appendChild(n);
    });
  }
  [...box.children].forEach((n, i) => n.classList.toggle('selected', selected === i));

  const card = myTurn ? selectedCard() : null;
  let targets = [];
  let hint = '';
  if (myTurn && !card) {
    hint = g.phase === 'luckybird' ? '能打出的牌必须打出，用不了的才弃掉'
      : g.phase === 'afterPlay' ? '已经出过牌了：可以再选一张弃掉，或者点「结束回合」'
      : g.options.extraDiscard ? '选一张牌出牌（出完还能再弃一张），或者直接弃一张' : '选一张牌，然后点「出牌」或「弃牌」';
  } else if (card && g.phase === 'afterPlay') {
    hint = `「${CARD_BY_ID[card].name_zh}」：出过牌了，这一张只能弃掉`;
  } else if (card) {
    const c = CARD_BY_ID[card];
    targets = legalTargets(g, snap.you, card);
    hint = `「${c.name_zh}」（${SCOPE[c.target]}）：${c.text_zh}` + (targets.length > 1 ? ' · 直接点发光的猪也能出' : '');
  }
  $('hint').textContent = hint;
  scene.setHighlights(targets);
  show('actions', !!card);
  show('swap-row', myTurn && !card && g.phase === 'playing' && !!g.canSwap);
  show('pass-row', myTurn && !card && g.phase === 'afterPlay');
  $('play-btn').classList.toggle('hidden', g?.phase === 'afterPlay');
}

function renderResult(g) {
  const over = g.phase === 'roundOver' || g.phase === 'gameOver';
  if (!over) { hide('result'); return; }
  if (stage.busy) { stage.onIdle = () => render(); return; } // 等最后一张牌的动画放完
  if (scene.busy) return;
  const w = g.roundWinner;
  const champ = g.champion;
  const who = (i) => (i === snap.you ? '你' : g.players[i]?.name ?? '');
  const how = !w ? '' : w.kind === 'pretty' ? `${who(w.player)}的猪全都打扮成了美美猪` : w.kind === 'forfeit' ? '其他玩家都退出了' : `${who(w.player)}的猪全都变成了脏猪`;
  if (g.phase === 'gameOver') {
    $('result-emoji').textContent = champ === snap.you ? '🏆' : '🐷';
    $('result-title').textContent = champ == null ? '游戏结束' : champ === snap.you ? '你赢了！' : `${g.players[champ].name} 赢了！`;
    $('result-sub').textContent = g.tournament && w?.kind !== 'forfeit' ? `锦标赛结束：最后一局${how}，按总分排名` : how;
  } else {
    $('result-emoji').textContent = w.kind === 'pretty' ? '🎀' : '🐷';
    $('result-title').textContent = w.player === snap.you ? `你赢下了第 ${g.round} 局！` : `${g.players[w.player].name} 赢下第 ${g.round} 局`;
    $('result-sub').textContent = how + (g.tiebreak ? '。总分打平，领先的人加赛一局决胜负！' : '');
  }
  $('score-list').innerHTML = '';
  if (g.tournament) {
    g.players.forEach((p, i) => {
      if (p.left) return;
      const li = el('li', i === champ ? 'win' : '');
      li.appendChild(el('span', null, p.name + (i === snap.you ? '（你）' : '')));
      li.appendChild(el('span', null, `🥕 ${p.carrots}  ⭐ ${p.stars}  = ${p.carrots + p.stars} 分`));
      $('score-list').appendChild(li);
    });
  }
  $('again-btn').textContent = g.phase === 'roundOver' ? '开始下一局' : '再来一局';
  show('again-btn', snap.isHost);
  $('again-wait').textContent = snap.isHost ? '' : (g.phase === 'roundOver' ? '等待房主开始下一局…' : '等待房主再开一局…');
  showEl('result');
}

// ---------- 日志与提示 ----------
function logEvent(e, g) {
  const n = (i) => nameOf(g, i);
  let text = '';
  switch (e.type) {
    case 'roundStart': text = `第 ${e.round} 局开始，${n(e.current)}先出牌`; break;
    case 'play': text = `${n(e.player)}打出「${CARD_BY_ID[e.card].name_zh}」：${effectText(e, g)}`; break;
    case 'discard': text = e.hidden ? `${n(e.player)}弃掉了 ${e.cards.length} 张牌` : `${n(e.player)}弃掉了 ${e.cards.map((c) => `「${CARD_BY_ID[c].name_zh}」`).join('')}` + (e.reason === 'luckybird' ? '（多余的幸运鸟）' : ''); break;
    case 'swap': text = `${n(e.player)}亮牌：${e.cards.map((c) => CARD_BY_ID[c].name_zh).join('、')}，全部换新`; break;
    case 'reshuffle': text = '牌堆用完了，弃牌堆洗成新牌堆'; break;
    case 'quit': text = `${g.players[e.player].name} 退出了游戏`; break;
    case 'roundWin': text = `🎉 ${n(e.player)}的猪${e.kind === 'pretty' ? '全是美美猪' : '全脏了'}！`; break;
    case 'award': text = `${n(e.player)}获得${e.kind === 'dirty' ? `泥桶（${e.value} 根胡萝卜）` : `奖杯（${e.value} 颗星）`}`; break;
    case 'tiebreak': text = `总分打平！${e.players.map(n).join('、')} 加赛一局`; break;
    default: return;
  }
  $('log').prepend(el('p', null, text));
  while ($('log').childElementCount > 40) $('log').lastChild.remove();
}

let toastTimer;
function toast(text, kind) {
  const t = $('toast');
  t.textContent = text;
  t.className = kind === 'warn' ? 'warn' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hide('toast'), kind === 'warn' ? 3600 : 2200);
}

// ---------- 快捷文字表情 ----------
EMOTES.forEach((text, id) => {
  const b = el('button', 'small', text);
  b.onclick = () => {
    hide('emote-pad');
    socket.timeout(5000).emit('emote', { id }, (err, res) => { if (!err && res && !res.ok) toast('发得太快了，歇一下'); });
  };
  $('emote-pad').appendChild(b);
});
$('emote-btn').onclick = (e) => { e.stopPropagation(); $('emote-pad').classList.toggle('hidden'); };
document.addEventListener('pointerdown', (e) => {
  if (!$('emote-pad').contains(e.target) && e.target !== $('emote-btn')) hide('emote-pad');
});
socket.on('emote', ({ seat, id }) => {
  const g = snap?.game;
  const text = EMOTES[id];
  if (!g || !text) return;
  const who = seat === snap.you ? '你' : g.players[seat]?.name ?? '';
  const pos = scene.labelScreen(seat);
  if (!pos) { toast(`${who}：${text}`); return; }
  const b = el('div', 'bubble', text);
  b.style.left = `${pos.x}px`;
  b.style.top = `${pos.y - 26}px`;
  $('bubbles').appendChild(b);
  setTimeout(() => { b.classList.add('leaving'); setTimeout(() => b.remove(), 320); }, 2600);
  const line = el('p', null, `💬 ${who}：${text}`);
  $('log').prepend(line);
});

// ---------- 规则说明（按这一桌的模式和扩展显示对应规则） ----------
function rulesHtml(o = {}) {
  const cards = Object.values(CARD_BY_ID).filter((c) => o.expansion || c.set === 'base');
  const pigs = o.expansion ? '每人 <b>3</b> 只猪' : '2 人每人 <b>5</b> 只猪，3 人 <b>4</b> 只，4 人 <b>3</b> 只';
  const hand = o.blitz ? 4 : 3;
  const mode = [o.expansion ? '基础 + 扩展「小猪选美」' : '基础版', o.blitz ? '闪电变体' : '', o.tournament ? '锦标赛' : '', o.extraDiscard ? '自创：出牌后可再弃一张' : ''].filter(Boolean).join(' · ');
  return `
<p class="mode-tag">本桌规则：${mode}</p>
<h3>🎯 怎么赢</h3>
<p>先让自己面前的猪<b>全部变成脏猪</b>的人获胜${o.expansion ? '；或者<b>全部变成美美猪</b>也算赢' : ''}。</p>
<h3>🃏 开局</h3>
<p>${pigs}，开始都是干净的。每人 <b>${hand}</b> 张手牌。大家掷骰子，点数最大的人先出牌，之后按<b>顺时针</b>轮流。</p>
<h3>🔁 每个回合</h3>
<p>选一张牌，点<b>「出牌」</b>或<b>「弃牌」</b>，然后自动摸回 ${hand} 张。需要目标的牌，点一只发光的猪。没有效果的牌不能打出，只能弃掉（点出牌会告诉你原因）。手里的牌<b>全都用不了</b>时，可以亮牌全部换新。弃牌是<b>暗弃</b>：别人只看到你弃了一张，看不到是什么。</p>
${o.extraDiscard ? `<h3>✂️ 自创规则：出牌后可再弃一张</h3><p>出完一张牌后，还可以<b>再弃一张</b>不想要的牌，也可以直接点「结束回合」；不想出牌时也可以只弃一张。回合结束时补满手牌。<br><small>这条不是官方规则，是本作加的。开房时不勾「出牌后可再弃一张」，就按官方规则：每回合出牌或弃牌二选一。</small></p>` : ''}
${o.blitz ? `<h3>⚡ 闪电变体</h3><p>手牌从 3 张变成 <b>4</b> 张，节奏更快。</p>` : ''}
<h3>📖 卡牌</h3>
<dl class="rule-cards">${cards.map((c) => `<div><img src="${artUrl(c.id)}" alt=""><dt>${c.name_zh} <small>×${c.count}</small></dt><dd>${c.text_zh}</dd></div>`).join('')}</dl>
${o.expansion ? `<h3>🎀 小猪选美补充</h3><p>美美猪下面的猪既不算干净也不算脏，泥巴、下雨、农夫都影响不了它；只有「溜之大吉」能把美美猪赶走。圈门钉死的脏猪不能被打扮。幸运鸟打出后，剩下的牌能打的必须打出，然后摸 3 张。</p>` : ''}
${o.tournament ? `<h3>🏆 锦标赛</h3><p>打很多局。靠脏猪赢拿泥桶（1→2→3 根胡萝卜），靠美美猪赢拿奖杯（1→2→3 颗星）。任意一叠拿完就结束，总分最高的人获胜；打平就加赛一局。</p>` : ''}
<p class="sub">规则致敬一款经典德国卡牌游戏；本作的名称、美术和 3D 模型均为原创。</p>`;
}
function openRules(options, start = false) {
  $('rules-title').textContent = start ? '开局前，先看看规则' : '怎么玩';
  $('rules-body').innerHTML = rulesHtml(options);
  $('rules-body').scrollTop = 0;
  $('rules-close').textContent = start ? '明白了，开始！' : '明白了';
  showEl('rules');
}
for (const a of document.querySelectorAll('.rules-link')) {
  a.onclick = (e) => { e.preventDefault(); openRules(snap?.options || lobbyOptions()); };
}
$('rules-close').onclick = () => { hide('rules'); if (stage.hold) stage.resume(); };

// ---------- 掷骰子定先手 ----------
const DIE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function diceNode(g, r, idx, total) {
  const box = el('div', 'dice-box');
  box.appendChild(el('div', 'dice-title', idx === 0 ? '🎲 掷骰子决定谁先出牌' : '🎲 平局，最大的人再掷一次'));
  const row = el('div', 'dice-row');
  const faces = r.players.map((p, k) => {
    const cell = el('div', 'die-cell');
    const face = el('div', 'die', DIE[0]);
    cell.appendChild(face);
    cell.appendChild(el('div', 'die-name', nameOf(g, p)));
    row.appendChild(cell);
    return { face, cell, v: r.rolls[k], win: r.winner === p, tie: r.winner == null && r.rolls[k] === Math.max(...r.rolls) };
  });
  box.appendChild(row);
  const foot = el('div', 'dice-foot', '');
  box.appendChild(foot);
  const onShow = () => {
    let n = 0;
    const spin = setInterval(() => {
      faces.forEach((f) => { f.face.textContent = DIE[Math.floor(Math.random() * 6)]; });
      if (++n >= 12) {
        clearInterval(spin);
        faces.forEach((f) => {
          f.face.textContent = DIE[f.v - 1];
          f.face.classList.add('landed');
          if (f.win) f.cell.classList.add('win');
          if (f.tie) f.cell.classList.add('tie');
        });
        foot.textContent = r.winner != null
          ? `${nameOf(g, r.winner)} 掷出 ${r.rolls[r.players.indexOf(r.winner)]} 点，先出牌！之后顺时针轮流`
          : '点数一样大，再来一次…';
      }
    }, 80);
  };
  return { box, onShow, ms: idx === total - 1 ? 2600 : 2000 };
}
render();
