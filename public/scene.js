// 3D 沙盘：45° 俯视的圆桌，每位玩家一块农场。模型全部用基本几何体拼成（原创，无外部素材）。
import * as THREE from 'three';

const C = {
  pink: 0xf6a5c0, pinkDark: 0xe47fa3, mud: 0x6b4226, mudLight: 0x8a5a36,
  grass: 0x7cbf5a, grassDark: 0x5e9e43, wood: 0xa0522d, woodDark: 0x6e3a1f,
  roof: 0xc0392b, metal: 0xb8bcc6, gold: 0xf2b733, bow: 0xe0245e, white: 0xffffff,
  table: 0xd9b98c, ring: 0xffe066, ringMine: 0x66e0ff, turn: 0xff5fa2,
};
const ICON = { mud: '🟤', rain: '🌧️', barn: '🛖', lightning: '⚡', rod: '📍', farmer: '🧽', lock: '🔨', pretty: '🎀', escape: '💨', luckybird: '🐦' };
const NAME = { mud: '泥巴', rain: '下雨', barn: '猪圈', lightning: '闪电', rod: '避雷针', farmer: '农夫刷猪', lock: '钉死圈门', pretty: '美美猪', escape: '溜之大吉', luckybird: '幸运鸟' };

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };

export class FarmScene {
  constructor(canvas, { onPickPig } = {}) {
    this.onPickPig = onPickPig;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.skyColor = new THREE.Color(0x9fd3e8);
    this.scene.background = this.skyColor.clone();
    this.scene.fog = new THREE.Fog(0x9fd3e8, 40, 80);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x88aa66, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(10, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
    this.scene.add(sun);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64), mat(C.grassDark));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.farms = [];
    this.pigObjs = [];
    this.pickables = [];
    this.effects = [];
    this.highlights = new Set();
    this.layoutKey = '';
    this.shake = 0;
    this.buildCenter();
    this.buildTurnMarker();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    canvas.addEventListener('pointerdown', (e) => this.handlePick(e));
    canvas.addEventListener('pointermove', (e) => this.handleHover(e));
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const inset = Math.min(h * 0.16, 140); // 画面整体上移，给底部手牌让出位置
    this.camera.setViewOffset(w, h, 0, inset, w, h);
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  placeCamera(angle = 0) {
    const narrow = this.camera.aspect < 0.8;
    const many = this.farms.length > 2;
    const dist = (narrow ? 32 : 24) + (many ? 3 : 0);
    const tx = Math.sin(angle) * 1.5, tz = Math.cos(angle) * 1.5;
    this.camera.position.set(tx + Math.sin(angle) * dist, dist, tz + Math.cos(angle) * dist); // 高度 = 水平距离 → 俯角 45°
    this.camera.lookAt(tx, 0, tz);
  }

  // ---------- 中央牌堆 ----------
  buildCenter() {
    const g = new THREE.Group();
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.3, 40), mat(C.table));
    pad.position.y = 0.15; pad.receiveShadow = true; g.add(pad);
    this.deckPile = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 2), mat(0x3b2a1e));
    this.deckPile.position.set(-1, 0.35, 0); this.deckPile.castShadow = true; g.add(this.deckPile);
    this.discardCanvas = document.createElement('canvas');
    this.discardCanvas.width = 140; this.discardCanvas.height = 200;
    this.discardTex = new THREE.CanvasTexture(this.discardCanvas);
    this.discardTex.colorSpace = THREE.SRGBColorSpace;
    const side = mat(0xfffaf0);
    this.discardPile = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 2), [side, side, new THREE.MeshStandardMaterial({ map: this.discardTex, roughness: 0.9 }), side, side, side]);
    this.discardPile.position.set(1, 0.35, 0); this.discardPile.castShadow = true; g.add(this.discardPile);
    this.discardTop = undefined;
    this.scene.add(g);
  }

  setPiles(deckCount, discardCount, top) {
    this.deckPile.visible = deckCount > 0;
    this.deckPile.scale.y = Math.max(0.2, deckCount / 10);
    this.deckPile.position.y = 0.3 + this.deckPile.scale.y * 0.05;
    this.discardPile.visible = discardCount > 0;
    this.discardPile.scale.y = Math.max(0.2, discardCount / 10);
    this.discardPile.position.y = 0.3 + this.discardPile.scale.y * 0.05;
    if (top !== this.discardTop) {
      this.discardTop = top;
      const ctx = this.discardCanvas.getContext('2d');
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, 0, 140, 200);
      ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 132, 192);
      if (top) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '64px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
        ctx.fillText(ICON[top] || '?', 70, 84);
        ctx.fillStyle = '#3b2a1e';
        ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(NAME[top] || '', 70, 160);
      }
      this.discardTex.needsUpdate = true;
    }
  }

  // ---------- 当前回合标记 ----------
  buildTurnMarker() {
    const g = new THREE.Group();
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.2, 4), mat(C.turn, { emissive: C.turn, emissiveIntensity: 0.5 }));
    arrow.rotation.x = Math.PI; // 尖朝下
    g.add(arrow);
    g.visible = false;
    this.turnMarker = g;
    this.scene.add(g);
  }

  // ---------- 农场布局 ----------
  clear() {
    for (const f of this.farms) this.scene.remove(f.group);
    this.farms = []; this.pigObjs = []; this.pickables = []; this.layoutKey = '';
    this.highlights = new Set();
    this.turnMarker.visible = false;
    this.setPiles(0, 0, null);
  }

  /** 按人数重建农场。you 的农场总在镜头正前方。 */
  layout(players, you) {
    const key = players.map((p) => `${p.name}:${p.pigs.length}:${p.active}`).join('|') + `@${you}`;
    if (key === this.layoutKey) return false;
    this.layoutKey = key;
    for (const f of this.farms) this.scene.remove(f.group);
    this.farms = []; this.pigObjs = []; this.pickables = [];
    const n = players.length;
    const radius = n === 2 ? 8 : 9.5;
    players.forEach((p, i) => {
      const rel = ((i - Math.max(you, 0)) + n) % n;
      this.farms.push(this.buildFarm(p, i, (rel / n) * Math.PI * 2, radius, rel === 0));
    });
    this.placeCamera();
    return true;
  }

  buildFarm(player, index, angle, radius, mine) {
    const group = new THREE.Group();
    group.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    group.rotation.y = angle;
    const count = Math.max(player.pigs.length, 1);
    const spacing = 2.6;
    const width = count * spacing + 1.2;

    // 轮到这家时地块边缘发光
    const glow = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.3, 5.8), new THREE.MeshBasicMaterial({ color: C.turn, transparent: true, opacity: 0 }));
    glow.position.y = 0.12; group.add(glow);
    const plot = new THREE.Mesh(new THREE.BoxGeometry(width, 0.4, 5.2), mat(C.grass));
    plot.position.y = 0.2; plot.receiveShadow = true; group.add(plot);
    const mudPatch = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.05, 24), mat(C.mud));
    mudPatch.scale.set(width / 2.4, 1, 0.5); mudPatch.position.set(0, 0.42, 1.9); group.add(mudPatch);
    const fenceMat = mat(C.wood);
    for (let x = -width / 2; x <= width / 2 + 0.01; x += 1) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.7, 0.15), fenceMat);
      post.position.set(x, 0.75, -2.5); post.castShadow = true; group.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, 0.08), fenceMat);
    rail.position.set(0, 0.9, -2.5); group.add(rail);

    // 名牌：一律放在朝向中央牌堆的一侧（自己的放前面会被手牌区挡住）
    const label = makeLabel();
    label.position.set(0, 0.6, -3.6);
    group.add(label);

    const pigs = [];
    player.pigs.forEach((_, j) => {
      const slot = new THREE.Group();
      slot.position.set((j - (count - 1) / 2) * spacing, 0.4, 0);
      slot.rotation.y = -angle; // 所有猪都朝向镜头
      group.add(slot);
      pigs.push(this.buildPigSlot(slot, index, j));
    });
    this.pigObjs[index] = pigs;
    this.scene.add(group);
    return { group, label, glow, index };
  }

  buildPigSlot(slot, player, pig) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 32), new THREE.MeshBasicMaterial({ color: C.ring, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
    slot.add(ring);
    const flash = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    flash.rotation.x = -Math.PI / 2; flash.position.y = 0.05;
    slot.add(flash);

    const pigModel = buildPig();
    slot.add(pigModel.group);
    const barn = buildBarn();
    barn.group.visible = false;
    slot.add(barn.group);
    const pretty = buildPrettyKit();
    pretty.visible = false;
    pigModel.group.add(pretty);

    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 3, 12), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 1.5; hit.userData = { player, pig };
    slot.add(hit);
    this.pickables.push(hit);

    return { slot, ring, flash, pig: pigModel, barn, pretty, state: null, bounce: 0, hop: 0, anim: {} };
  }

  /**
   * 把局面画出来。
   * extra.seats: 座位在线状态；extra.live: 这是新动作（播放动画），否则只是同步画面
   */
  update(view, { live = true, seats = [] } = {}) {
    this.you = view.you;
    const rebuilt = this.layout(view.players, view.you);
    const playing = view.phase === 'playing' || view.phase === 'luckybird';
    view.players.forEach((p, i) => {
      const farm = this.farms[i];
      if (!farm) return;
      farm.group.visible = p.active !== false && p.pigs.length > 0;
      const isTurn = playing && i === view.current;
      farm.isTurn = isTurn;
      const dirty = p.pigs.filter((g) => g.dirty && !g.pretty).length;
      const pretty = p.pigs.filter((g) => g.pretty).length;
      const stats = `脏猪 ${dirty}/${p.pigs.length}` + (view.options?.expansion ? ` · 美美猪 ${pretty}/${p.pigs.length}` : '');
      const offline = seats[i] && seats[i].connected === false && !seats[i].left;
      drawLabel(farm.label, { name: p.name + (i === view.you ? '（你）' : ''), stats: offline ? '📴 掉线中…' : stats, active: isTurn });

      p.pigs.forEach((s, j) => {
        const o = this.pigObjs[i]?.[j];
        if (!o) return;
        const prev = rebuilt ? null : o.state;
        const animate = live && prev;
        o.pig.setDirty(s.dirty);
        o.barn.group.visible = s.barn;
        o.barn.rod.visible = s.rod;
        o.barn.planks.visible = s.lock;
        o.pretty.visible = s.pretty;
        o.pig.group.position.z = s.barn ? 0.1 : 0.6;
        if (animate) {
          if (!prev.barn && s.barn) o.anim.barn = 0;
          if (!prev.rod && s.rod) o.anim.rod = 0;
          if (!prev.lock && s.lock) o.anim.lock = 0;
          if (!prev.pretty && s.pretty) o.anim.pretty = 0;
          if (prev.dirty !== s.dirty || prev.pretty !== s.pretty || prev.barn !== s.barn) o.bounce = 1;
        }
        o.state = { ...s };
      });
    });
    // 当前回合标记
    const cur = this.farms[view.current];
    // 轮到自己时由 HUD 提示（大字 + 手牌发光），3D 箭头只标对手，免得挡住自己的名牌
    this.turnMarker.visible = playing && !!cur && view.current !== view.you;
    if (cur) {
      this.turnFarm = cur;
    }
    this.setPiles(view.deckCount, view.discardCount, view.discardTop);
    if (live) for (const e of view.events || []) this.playEvent(e);
  }

  setHighlights(targets) {
    for (const row of this.pigObjs) for (const o of row || []) o.ring.visible = false;
    this.highlights = new Set((targets || []).map((t) => `${t.player}:${t.pig}`));
    for (const t of targets || []) {
      const o = this.pigObjs[t.player]?.[t.pig];
      if (o) { o.ring.visible = true; o.ring.material.color.setHex(t.player === this.you ? C.ringMine : C.ring); }
    }
  }

  // ---------- 特效 ----------
  playEvent(e) {
    if (e.type !== 'play') return;
    const o = e.target ? this.pigObjs[e.target.player]?.[e.target.pig] : null;
    if (o) o.flashT = 0;
    switch (e.card) {
      case 'mud': if (o) this.splash(o); break;
      case 'rain':
        this.rain();
        for (const t of e.cleaned || []) { const c = this.pigObjs[t.player]?.[t.pig]; if (c) setTimeout(() => this.bubbles(c, 6), 900); }
        break;
      case 'lightning': if (o) { this.lightning(o); this.shake = 0.5; } break;
      case 'farmer': if (o) this.bubbles(o, 14); break;
      case 'escape': if (o) { this.puff(o); o.hop = 1; } break;
      case 'pretty': if (o) this.sparkles(o, 0xff7eb6); break;
      case 'rod': if (o) this.sparkles(o, 0xfff27a); break;
      case 'lock': if (o) this.sparkles(o, 0xd9a066); break;
      case 'luckybird': this.bird(); break;
      default: break;
    }
  }

  addEffect(dur, step, done) { this.effects.push({ t: 0, dur, step, done }); }
  worldPos(o, y = 0) { const p = new THREE.Vector3(); o.slot.getWorldPosition(p); p.y += y; return p; }

  particles(o, n, make, gravity, dur) {
    const group = new THREE.Group();
    group.position.copy(this.worldPos(o));
    const ps = [];
    for (let i = 0; i < n; i++) { const m = make(i); group.add(m); ps.push(m); }
    this.scene.add(group);
    this.addEffect(dur, (dt, t) => {
      for (const m of ps) { m.userData.v.y -= gravity * dt; m.position.addScaledVector(m.userData.v, dt); if (m.material.transparent) m.material.opacity = Math.max(0, 1 - t / dur); }
    }, () => this.scene.remove(group));
  }

  splash(o) {
    this.particles(o, 16, () => {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.12 + Math.random() * 0.12, 6, 6), mat(C.mud));
      d.userData.v = new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4);
      d.position.y = 0.8; return d;
    }, 12, 1.1);
  }

  bubbles(o, n) {
    this.particles(o, n, () => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12 + Math.random() * 0.15, 10, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, roughness: 0.1 }));
      b.position.set((Math.random() - 0.5) * 2, 0.5 + Math.random(), (Math.random() - 0.5) * 2);
      b.userData.v = new THREE.Vector3(0, 1.2 + Math.random(), 0); return b;
    }, 0, 1.4);
  }

  sparkles(o, color) {
    this.particles(o, 14, () => {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      s.position.set(0, 2, 0.3);
      const a = Math.random() * Math.PI * 2;
      s.userData.v = new THREE.Vector3(Math.cos(a) * 2, 2 + Math.random() * 2, Math.sin(a) * 2); return s;
    }, 5, 1.2);
  }

  rain() {
    const n = 900;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 40; pos[i * 3 + 1] = Math.random() * 20; pos[i * 3 + 2] = (Math.random() - 0.5) * 40; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x5b8fd6, size: 0.18, transparent: true, opacity: 0.8 }));
    this.scene.add(pts);
    const grey = new THREE.Color(0x6b7f8c);
    this.addEffect(2.2, (dt, t) => {
      for (let i = 0; i < n; i++) { pos[i * 3 + 1] -= 22 * dt; if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] += 20; }
      geo.attributes.position.needsUpdate = true;
      this.scene.background.lerpColors(this.skyColor, grey, Math.sin(Math.min(t / 2.2, 1) * Math.PI));
    }, () => { this.scene.remove(pts); this.scene.background.copy(this.skyColor); });
  }

  lightning(o) {
    const p = this.worldPos(o);
    const pts = [new THREE.Vector3(p.x, 16, p.z)];
    for (let i = 1; i < 7; i++) pts.push(new THREE.Vector3(p.x + (Math.random() - 0.5) * 1.5, 16 - i * 2.4, p.z + (Math.random() - 0.5) * 1.5));
    pts.push(new THREE.Vector3(p.x, 1.5, p.z));
    const bolt = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xfff27a }));
    const flash = new THREE.PointLight(0xfff7b0, 60, 30);
    flash.position.set(p.x, 6, p.z);
    this.scene.add(bolt, flash);
    this.addEffect(0.7, (dt, t) => { bolt.visible = Math.floor(t * 20) % 2 === 0; flash.intensity = 60 * (1 - t / 0.7); }, () => this.scene.remove(bolt, flash));
    // 烧掉的猪圈冒黑烟
    this.particles(o, 10, () => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.4 + Math.random() * 0.3, 8, 8), new THREE.MeshStandardMaterial({ color: 0x444444, transparent: true, opacity: 0.8 }));
      s.position.set((Math.random() - 0.5) * 1.5, 1.5, (Math.random() - 0.5) * 1.5);
      s.userData.v = new THREE.Vector3(0, 1.5 + Math.random(), 0); return s;
    }, 0, 1.6);
  }

  puff(o) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 12), new THREE.MeshStandardMaterial({ color: 0xdddddd, transparent: true, opacity: 0.8 }));
    s.position.copy(this.worldPos(o, 1.2));
    this.scene.add(s);
    this.addEffect(0.9, (dt, t) => { s.scale.setScalar(1 + t * 3); s.material.opacity = 0.8 * (1 - t / 0.9); }, () => this.scene.remove(s));
  }

  bird() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), mat(0x2b2b38));
    body.scale.set(1.4, 1, 1); g.add(body);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.4, 6), mat(0xf2a33a));
    beak.rotation.z = -Math.PI / 2; beak.position.set(0.8, 0.1, 0); g.add(beak);
    const clover = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), mat(0x3fbf5f));
    clover.position.set(1.05, 0, 0); g.add(clover);
    const wings = [-1, 1].map((s) => { const w = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 1.2), mat(0x3a3a4a)); w.position.set(0, 0.2, s * 0.7); g.add(w); return w; });
    this.scene.add(g);
    this.addEffect(2.4, (dt, t) => {
      const k = t / 2.4;
      g.position.set(-18 + 36 * k, 7 + Math.sin(k * Math.PI) * 3, -2 + Math.sin(k * 6) * 1.5);
      for (const [i, w] of wings.entries()) w.rotation.x = (i ? 1 : -1) * Math.sin(t * 18) * 0.6;
    }, () => this.scene.remove(g));
  }

  // ---------- 交互 ----------
  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return hit ? hit.object.userData : null;
  }
  handlePick(e) {
    const t = this.pick(e);
    if (t && this.highlights.has(`${t.player}:${t.pig}`)) this.onPickPig?.(t);
  }
  handleHover(e) {
    const t = this.pick(e);
    this.renderer.domElement.style.cursor = t && this.highlights.has(`${t.player}:${t.pig}`) ? 'pointer' : 'default';
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const time = this.clock.elapsedTime;
    if (this.farms.length === 0) this.placeCamera(time * 0.1);
    else if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.placeCamera();
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 1.5;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 1.5;
      if (this.shake === 0) this.placeCamera();
    }
    for (const f of this.farms) f.glow.material.opacity = f.isTurn ? 0.45 + Math.sin(time * 4) * 0.25 : 0;
    if (this.turnMarker.visible && this.turnFarm) {
      const p = this.turnFarm.group.position;
      this.turnMarker.position.set(p.x, 4.6 + Math.sin(time * 3) * 0.35, p.z);
      this.turnMarker.rotation.y = time * 1.5;
    }
    for (const row of this.pigObjs) for (const o of row || []) {
      const breathe = 1 + Math.sin(time * 2 + o.slot.position.x) * 0.02;
      o.bounce = Math.max(0, o.bounce - dt * 2);
      o.hop = Math.max(0, o.hop - dt * 1.5);
      const b = Math.sin(o.bounce * Math.PI) * 0.25;
      o.pig.group.scale.set(breathe, breathe + b, breathe);
      o.pig.group.position.y = Math.abs(Math.sin(o.hop * Math.PI * 3)) * o.hop * 1.2;
      o.pig.tail.rotation.z = Math.sin(time * 6) * 0.5;
      if (o.ring.visible) o.ring.material.opacity = 0.6 + Math.sin(time * 6) * 0.3;
      if (o.flashT != null) {
        o.flashT += dt;
        const k = o.flashT / 1.2;
        o.flash.scale.setScalar(1 + k * 1.5);
        o.flash.material.opacity = Math.max(0, 0.9 * (1 - k));
        if (k >= 1) o.flashT = null;
      }
      // 出现动画：猪圈从天而降，其余弹出来
      const a = o.anim;
      if (a.barn != null) { a.barn = Math.min(1, a.barn + dt * 1.8); o.barn.group.position.y = (1 - easeOutBack(a.barn)) * 6; if (a.barn >= 1) { a.barn = null; o.barn.group.position.y = 0; } }
      if (a.rod != null) { a.rod = Math.min(1, a.rod + dt * 2); o.barn.rod.scale.set(1, Math.max(0.01, easeOutBack(a.rod)), 1); if (a.rod >= 1) { a.rod = null; o.barn.rod.scale.set(1, 1, 1); } }
      if (a.lock != null) { a.lock = Math.min(1, a.lock + dt * 2.5); o.barn.planks.scale.setScalar(Math.max(0.01, easeOutBack(a.lock))); if (a.lock >= 1) { a.lock = null; o.barn.planks.scale.setScalar(1); } }
      if (a.pretty != null) { a.pretty = Math.min(1, a.pretty + dt * 2); o.pretty.scale.setScalar(Math.max(0.01, easeOutBack(a.pretty))); if (a.pretty >= 1) { a.pretty = null; o.pretty.scale.setScalar(1); } }
      if (o.pretty.visible && a.pretty == null) o.pretty.rotation.y = Math.sin(time) * 0.1;
    }
    this.effects = this.effects.filter((fx) => {
      fx.t += dt; fx.step(dt, fx.t);
      if (fx.t >= fx.dur) { fx.done(); return false; }
      return true;
    });
    this.renderer.render(this.scene, this.camera);
  }
}

// ---------- 模型 ----------
function buildPig() {
  const group = new THREE.Group();
  const skin = mat(C.pink);
  const dark = mat(C.pinkDark);
  const mudMat = mat(C.mud, { roughness: 1 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 16), skin);
  body.scale.set(1, 0.85, 1.25); body.position.y = 0.95; body.castShadow = true; group.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 16), skin);
  head.position.set(0, 1.3, 1.05); head.castShadow = true; group.add(head);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.22, 16), dark);
  snout.rotation.x = Math.PI / 2; snout.position.set(0, 1.2, 1.6); group.add(snout);
  for (const x of [-0.08, 0.08]) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), mat(0x5a2a3a));
    nostril.position.set(x, 1.2, 1.71); group.add(nostril);
  }
  for (const x of [-0.2, 0.2]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), mat(0x222222));
    eye.position.set(x, 1.45, 1.5); group.add(eye);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.35, 4), dark);
    ear.position.set(x * 1.7, 1.8, 0.95); ear.rotation.z = x > 0 ? -0.4 : 0.4; group.add(ear);
  }
  for (const [x, z] of [[-0.4, -0.5], [0.4, -0.5], [-0.4, 0.5], [0.4, 0.5]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.45, 8), dark);
    leg.position.set(x, 0.25, z); leg.castShadow = true; group.add(leg);
  }
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 12, Math.PI * 1.6), dark);
  tail.position.set(0, 1.1, -1.0); group.add(tail);

  const spots = new THREE.Group();
  const spotDefs = [[0.5, 1.2, 0.3, 0.32], [-0.55, 1.0, -0.3, 0.38], [0.1, 1.55, -0.4, 0.3], [-0.3, 1.5, 1.2, 0.2], [0.35, 0.75, -0.7, 0.3], [-0.2, 0.7, 0.6, 0.28]];
  for (const [x, y, z, r] of spotDefs) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mudMat);
    s.position.set(x, y, z); s.scale.set(1, 0.6, 1); spots.add(s);
  }
  spots.visible = false;
  group.add(spots);

  return {
    group, tail,
    setDirty(dirty) {
      skin.color.setHex(dirty ? C.mudLight : C.pink);
      dark.color.setHex(dirty ? C.mud : C.pinkDark);
      spots.visible = dirty;
    },
  };
}

function buildBarn() {
  const group = new THREE.Group();
  group.position.z = -0.2;
  const wood = mat(C.wood);
  const w = 2.1, h = 1.9, d = 2.4;
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), wood);
  back.position.set(0, h / 2, -d / 2); back.castShadow = true; group.add(back);
  for (const x of [-w / 2, w / 2]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, d), wood);
    side.position.set(x, h / 2, 0); side.castShadow = true; group.add(side);
  }
  // 屋顶：两片斜板在屋脊相接
  const roofMat = mat(C.roof);
  const slope = 0.55;
  const half = w / 2 + 0.12;
  const len = half / Math.cos(slope);
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, d + 0.3), roofMat);
    r.position.set(s * half / 2, h + Math.tan(slope) * half / 2, 0);
    r.rotation.z = -s * slope; r.castShadow = true; group.add(r);
  }
  const ridgeY = h + Math.tan(slope) * half;
  const rod = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 8), mat(C.metal, { metalness: 0.8, roughness: 0.3 }));
  pole.position.y = 0.7; rod.add(pole);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), mat(C.gold, { metalness: 0.8, roughness: 0.3 }));
  tip.position.y = 1.5; rod.add(tip);
  rod.position.set(0, ridgeY, 0);
  rod.visible = false;
  group.add(rod);
  const planks = new THREE.Group();
  planks.position.set(0, h / 2, d / 2 + 0.05);
  const plankMat = mat(C.woodDark);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.25, 0.1), plankMat);
    p.rotation.z = s * 0.6; p.castShadow = true; planks.add(p);
  }
  for (const [x, y] of [[-0.75, -0.55], [0.75, -0.55], [-0.75, 0.55], [0.75, 0.55]]) {
    const nail = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), mat(C.metal));
    nail.position.set(x, y, 0.07); planks.add(nail);
  }
  planks.visible = false;
  group.add(planks);
  return { group, rod, planks };
}

function buildPrettyKit() {
  const kit = new THREE.Group();
  const bowMat = mat(C.bow);
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 4), bowMat);
    loop.rotation.z = s * Math.PI / 2; loop.position.set(s * 0.22, 1.9, 0.9); kit.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), bowMat);
  knot.position.set(0, 1.9, 0.9); kit.add(knot);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), mat(C.woodDark));
  stick.position.set(0.7, 1.9, 0); kit.add(stick);
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0xffb3d1, side: THREE.DoubleSide, roughness: 0.6 }));
  canopy.position.set(0.7, 2.85, 0); canopy.castShadow = true; kit.add(canopy);
  const pearl = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 20), mat(C.white, { roughness: 0.2 }));
  pearl.rotation.x = Math.PI / 2; pearl.position.set(0, 1.05, 0.75); kit.add(pearl);
  return kit;
}

// ---------- 名牌 ----------
function makeLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 200;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(4.8, 1.5, 1);
  sprite.renderOrder = 10;
  sprite.userData = { canvas, tex, key: null };
  return sprite;
}
function drawLabel(sprite, { name, stats, active }) {
  const u = sprite.userData;
  const key = `${name}|${stats}|${active}`;
  if (u.key === key) return;
  u.key = key;
  const ctx = u.canvas.getContext('2d');
  ctx.clearRect(0, 0, 640, 200);
  ctx.fillStyle = active ? '#ff5fa2' : 'rgba(255,250,240,0.95)';
  ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 8;
  roundRect(ctx, 8, 8, 624, 184, 48); ctx.fill(); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#fff' : '#3b2a1e';
  ctx.font = 'bold 62px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText((active ? '▶ ' : '') + name, 320, 72, 590);
  ctx.font = '40px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillStyle = active ? '#ffe3ef' : '#7a6656';
  ctx.fillText(stats, 320, 145, 590);
  u.tex.needsUpdate = true;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
