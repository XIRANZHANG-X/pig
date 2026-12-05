// 3D 沙盘：45° 俯视的圆桌，每位玩家一块农场。模型全部用基本几何体拼成（原创，无外部素材）。
import * as THREE from 'three';

const C = {
  pink: 0xf6a5c0, pinkDark: 0xe47fa3, mud: 0x6b4226, mudLight: 0x8a5a36,
  grass: 0x7cbf5a, grassDark: 0x5e9e43, dirt: 0xb88b5e, wood: 0xa0522d, woodDark: 0x6e3a1f,
  roof: 0xc0392b, metal: 0xb8bcc6, gold: 0xf2b733, bow: 0xe0245e, white: 0xffffff,
  table: 0xd9b98c, ring: 0xffe066, ringMine: 0x66e0ff,
};

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

export class FarmScene {
  constructor(canvas, { onPickPig } = {}) {
    this.onPickPig = onPickPig;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fd3e8);
    this.scene.fog = new THREE.Fog(0x9fd3e8, 40, 80);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x88aa66, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(10, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
    this.scene.add(sun);
    this.sun = sun;

    // 桌面（大地）
    const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64), mat(C.grassDark));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.farms = [];       // 每位玩家的农场 group
    this.pigObjs = [];     // [player][pig] → { group, ... }
    this.pickables = [];
    this.center = this.buildCenter();
    this.effects = [];
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.highlights = new Set();
    this.layoutKey = '';

    canvas.addEventListener('pointerdown', (e) => this.handlePick(e));
    canvas.addEventListener('pointermove', (e) => this.handleHover(e));
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
    this.idleSpin = true;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 画面整体上移，给底部手牌让出位置
    const inset = Math.min(h * 0.14, 130);
    this.camera.setViewOffset(w, h, 0, inset, w, h);
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  placeCamera(angle = this.viewAngle ?? 0) {
    // 45° 俯视：相机在自己农场后方上空，看向桌子中心
    // 看点往自己这边挪一点，让自己的农场落在手牌上方
    const narrow = this.camera.aspect < 0.8;
    const dist = narrow ? 32 : 24;
    const y = dist; // 高度 = 水平距离 → 俯角 45°
    const tx = Math.sin(angle) * 1.5, tz = Math.cos(angle) * 1.5;
    this.camera.position.set(tx + Math.sin(angle) * dist, y, tz + Math.cos(angle) * dist);
    this.camera.lookAt(tx, 0, tz);
  }

  // ---------- 中央牌堆 ----------
  buildCenter() {
    const g = new THREE.Group();
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.3, 40), mat(C.table));
    pad.position.y = 0.15; pad.receiveShadow = true; g.add(pad);
    const mkPile = (x, color) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 2), mat(color));
      m.position.set(x, 0.35, 0); m.castShadow = true; g.add(m); return m;
    };
    this.deckPile = mkPile(-1, 0x3b2a1e);
    this.discardPile = mkPile(1, 0xfffaf0);
    this.scene.add(g);
    return g;
  }

  setPiles(deckCount, discardCount) {
    this.deckPile.scale.y = Math.max(0.2, deckCount / 10);
    this.deckPile.position.y = 0.3 + this.deckPile.scale.y * 0.05;
    this.discardPile.visible = discardCount > 0;
    this.discardPile.scale.y = Math.max(0.2, discardCount / 10);
    this.discardPile.position.y = 0.3 + this.discardPile.scale.y * 0.05;
  }

  // ---------- 农场布局 ----------
  /** 按人数重建农场。you 的农场总在镜头正前方。 */
  layout(players, you) {
    const key = players.map((p) => `${p.name}:${p.pigs.length}`).join('|') + `@${you}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    for (const f of this.farms) this.scene.remove(f.group);
    this.farms = []; this.pigObjs = []; this.pickables = [];
    const n = players.length;
    const radius = n === 2 ? 8 : 9.5;
    players.forEach((p, i) => {
      const rel = ((i - Math.max(you, 0)) + n) % n;
      const angle = (rel / n) * Math.PI * 2;
      const farm = this.buildFarm(p, i, angle, radius);
      this.farms.push(farm);
    });
    this.viewAngle = 0;
    this.placeCamera();
  }

  buildFarm(player, index, angle, radius) {
    const group = new THREE.Group();
    group.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    group.rotation.y = angle;
    const count = Math.max(player.pigs.length, 1);
    const spacing = 2.6;
    const width = count * spacing + 1.2;

    const plot = new THREE.Mesh(new THREE.BoxGeometry(width, 0.4, 5.2), mat(C.grass));
    plot.position.y = 0.2; plot.receiveShadow = true; group.add(plot);
    const mudPatch = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.05, 24), mat(C.mud));
    mudPatch.scale.set(width / 2.4, 1, 0.5); mudPatch.position.set(0, 0.42, 1.9); group.add(mudPatch);
    // 篱笆
    const fenceMat = mat(C.wood);
    for (let x = -width / 2; x <= width / 2 + 0.01; x += 1) {
      for (const z of [-2.5]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.7, 0.15), fenceMat);
        post.position.set(x, 0.75, z); post.castShadow = true; group.add(post);
      }
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, 0.08), fenceMat);
    rail.position.set(0, 0.9, -2.5); group.add(rail);

    // 名牌
    const label = makeLabel(player.name);
    label.position.set(0, 0.5, 3.4);
    group.add(label);

    const pigs = [];
    player.pigs.forEach((_, j) => {
      const slot = new THREE.Group();
      slot.position.set((j - (count - 1) / 2) * spacing, 0.4, 0);
      slot.rotation.y = -angle; // 所有猪都朝向镜头，对手的猪也露出脸和敞开的棚门
      group.add(slot);
      const obj = this.buildPigSlot(slot, index, j);
      pigs.push(obj);
    });
    this.pigObjs[index] = pigs;
    this.scene.add(group);
    return { group, label, index };
  }

  buildPigSlot(slot, player, pig) {
    // 选择光圈
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 32), new THREE.MeshBasicMaterial({ color: C.ring, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
    slot.add(ring);

    const pigGroup = buildPig();
    slot.add(pigGroup.group);

    const barn = buildBarn();
    barn.group.visible = false;
    slot.add(barn.group);

    const pretty = buildPrettyKit();
    pretty.visible = false;
    pigGroup.group.add(pretty);

    // 点击用的隐形碰撞体
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 3, 12), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 1.5; hit.userData = { player, pig };
    slot.add(hit);
    this.pickables.push(hit);

    return { slot, ring, pig: pigGroup, barn, pretty, state: null, bounce: 0 };
  }

  /** 把局面画出来。 */
  update(view, { playEvents = true } = {}) {
    this.you = view.you;
    this.layout(view.players, view.you);
    view.players.forEach((p, i) => {
      const farm = this.farms[i];
      if (farm) farm.group.visible = p.active !== false;
      const isTurn = i === view.current && (view.phase === 'playing' || view.phase === 'luckybird');
      if (farm) setLabelActive(farm.label, isTurn, p.name);
      p.pigs.forEach((s, j) => {
        const o = this.pigObjs[i]?.[j];
        if (!o) return;
        const prev = o.state;
        o.pig.setDirty(s.dirty);
        o.pig.group.visible = true;
        o.barn.group.visible = s.barn;
        o.barn.rod.visible = s.rod;
        o.barn.planks.visible = s.lock;
        o.pretty.visible = s.pretty;
        // 有猪圈时猪往后缩一点，露出棚子
        o.pig.group.position.z = s.barn ? 0.1 : 0.6;
        if (prev && (prev.dirty !== s.dirty || prev.pretty !== s.pretty || prev.barn !== s.barn)) o.bounce = 1;
        if (playEvents && prev && !prev.dirty && s.dirty && !s.pretty) this.splash(o.slot);
        o.state = { ...s };
      });
    });
    this.setPiles(view.deckCount, view.discardCount);
    if (playEvents) for (const e of view.events || []) this.playEvent(e, view);
  }

  setHighlights(targets, mine = false) {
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
    if (e.card === 'rain') this.rain();
    if (e.card === 'lightning' && e.target) this.lightning(this.pigObjs[e.target.player]?.[e.target.pig]);
    if (e.card === 'farmer' && e.target) this.bubbles(this.pigObjs[e.target.player]?.[e.target.pig]);
    if (e.card === 'escape' && e.target) this.puff(this.pigObjs[e.target.player]?.[e.target.pig]);
  }

  splash(slot) {
    const group = new THREE.Group();
    const pos = new THREE.Vector3(); slot.getWorldPosition(pos);
    group.position.copy(pos);
    const drops = [];
    for (let i = 0; i < 14; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.12 + Math.random() * 0.1, 6, 6), mat(C.mud));
      d.userData.v = new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4);
      d.position.y = 0.8;
      group.add(d); drops.push(d);
    }
    this.scene.add(group);
    this.effects.push({ t: 0, dur: 1.1, step: (dt) => { for (const d of drops) { d.userData.v.y -= 12 * dt; d.position.addScaledVector(d.userData.v, dt); } }, done: () => this.scene.remove(group) });
  }

  rain() {
    const n = 900;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 40; pos[i * 3 + 1] = Math.random() * 20; pos[i * 3 + 2] = (Math.random() - 0.5) * 40; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x5b8fd6, size: 0.18, transparent: true, opacity: 0.8 }));
    this.scene.add(pts);
    const bg = this.scene.background.clone();
    this.effects.push({
      t: 0, dur: 2.2,
      step: (dt, t) => {
        for (let i = 0; i < n; i++) { pos[i * 3 + 1] -= 22 * dt; if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] += 20; }
        geo.attributes.position.needsUpdate = true;
        this.scene.background.lerpColors(bg, new THREE.Color(0x6b7f8c), Math.sin(Math.min(t / 2.2, 1) * Math.PI));
      },
      done: () => { this.scene.remove(pts); this.scene.background.copy(bg); },
    });
  }

  lightning(o) {
    if (!o) return;
    const p = new THREE.Vector3(); o.slot.getWorldPosition(p);
    const pts = [new THREE.Vector3(p.x, 16, p.z)];
    for (let i = 1; i < 7; i++) pts.push(new THREE.Vector3(p.x + (Math.random() - 0.5) * 1.5, 16 - i * 2.4, p.z + (Math.random() - 0.5) * 1.5));
    pts.push(new THREE.Vector3(p.x, 1.5, p.z));
    const bolt = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xfff27a }));
    const flash = new THREE.PointLight(0xfff7b0, 60, 30);
    flash.position.set(p.x, 6, p.z);
    this.scene.add(bolt, flash);
    this.effects.push({ t: 0, dur: 0.6, step: (dt, t) => { bolt.visible = Math.floor(t * 20) % 2 === 0; flash.intensity = 60 * (1 - t / 0.6); }, done: () => this.scene.remove(bolt, flash) });
  }

  bubbles(o) {
    if (!o) return;
    const group = new THREE.Group();
    o.slot.getWorldPosition(group.position);
    const bs = [];
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.15 + Math.random() * 0.15, 10, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, roughness: 0.1 }));
      b.position.set((Math.random() - 0.5) * 2, 0.5 + Math.random(), (Math.random() - 0.5) * 2);
      group.add(b); bs.push(b);
    }
    this.scene.add(group);
    this.effects.push({ t: 0, dur: 1.4, step: (dt) => { for (const b of bs) b.position.y += dt * 1.5; }, done: () => this.scene.remove(group) });
  }

  puff(o) {
    if (!o) return;
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 12), new THREE.MeshStandardMaterial({ color: 0xdddddd, transparent: true, opacity: 0.8 }));
    o.slot.getWorldPosition(s.position); s.position.y += 1.2;
    this.scene.add(s);
    this.effects.push({ t: 0, dur: 0.9, step: (dt, t) => { s.scale.setScalar(1 + t * 3); s.material.opacity = 0.8 * (1 - t / 0.9); }, done: () => this.scene.remove(s) });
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
    if (this.idleSpin && this.farms.length === 0) {
      this.placeCamera(time * 0.1);
    }
    for (const row of this.pigObjs) for (const o of row || []) {
      // 呼吸 + 状态变化时弹一下
      const breathe = 1 + Math.sin(time * 2 + o.slot.position.x) * 0.02;
      o.bounce = Math.max(0, o.bounce - dt * 2);
      const b = Math.sin(o.bounce * Math.PI) * 0.25;
      o.pig.group.scale.set(breathe, breathe + b, breathe);
      o.pig.tail.rotation.z = Math.sin(time * 6) * 0.5;
      if (o.ring.visible) o.ring.material.opacity = 0.6 + Math.sin(time * 6) * 0.3;
      if (o.pretty.visible) o.pretty.rotation.y = Math.sin(time) * 0.1;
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

  // 泥点：脏的时候显示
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
  const w = 2.3, h = 1.9, d = 2.4;
  // 左右后三面墙，前面敞开
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), wood);
  back.position.set(0, h / 2, -d / 2); back.castShadow = true; group.add(back);
  for (const x of [-w / 2, w / 2]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, d), wood);
    side.position.set(x, h / 2, 0); side.castShadow = true; group.add(side);
  }
  // 屋顶（两片斜板）
  const roofMat = mat(C.roof);
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w / 2 / Math.cos(0.6) + 0.3, 0.12, d + 0.4), roofMat);
    r.position.set(s * w / 4, h + 0.35, 0); r.rotation.z = -s * 0.6; r.castShadow = true; group.add(r);
  }
  // 避雷针
  const rod = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 8), mat(C.metal, { metalness: 0.8, roughness: 0.3 }));
  pole.position.y = 0.7; rod.add(pole);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), mat(C.gold, { metalness: 0.8, roughness: 0.3 }));
  tip.position.y = 1.5; rod.add(tip);
  rod.position.set(0, h + 0.75, 0);
  rod.visible = false;
  group.add(rod);
  // 钉死圈门：前面交叉两块木板
  const planks = new THREE.Group();
  const plankMat = mat(C.woodDark);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 0.1), plankMat);
    p.rotation.z = s * 0.6; p.position.set(0, h / 2, d / 2 + 0.05); p.castShadow = true; planks.add(p);
  }
  for (const [x, y] of [[-0.8, 0.4], [0.8, 0.4], [-0.8, 1.5], [0.8, 1.5]]) {
    const nail = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), mat(C.metal));
    nail.position.set(x, y, d / 2 + 0.12); planks.add(nail);
  }
  planks.visible = false;
  group.add(planks);
  return { group, rod, planks };
}

function buildPrettyKit() {
  // 美美猪：头上蝴蝶结 + 一把伞（原创造型）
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

function makeLabel(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(4, 1, 1);
  sprite.userData = { canvas, tex, text: null, active: null };
  drawLabel(sprite, text, false);
  return sprite;
}
function drawLabel(sprite, text, active) {
  const u = sprite.userData;
  if (u.text === text && u.active === active) return;
  u.text = text; u.active = active;
  const ctx = u.canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = active ? '#e8618c' : 'rgba(255,250,240,0.92)';
  ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 8;
  roundRect(ctx, 8, 8, 496, 112, 40); ctx.fill(); ctx.stroke();
  ctx.fillStyle = active ? '#fff' : '#3b2a1e';
  ctx.font = 'bold 56px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText((active ? '▶ ' : '') + text, 256, 68);
  u.tex.needsUpdate = true;
}
function setLabelActive(sprite, active, text) { drawLabel(sprite, text, active); }
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
