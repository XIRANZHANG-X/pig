// 3D 沙盘：45° 俯视的圆桌，每位玩家一块农场。模型全部用基本几何体拼成（原创，无外部素材）。
import * as THREE from 'three';
import { artUrl, playVariant } from './cardart.js';

// 出牌后多久特效落到目标猪身上（猪的样子也在这一刻才变，和特效对上）
const HIT_AT = 0.9;
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function artTex(url) {
  if (!texCache.has(url)) {
    const t = texLoader.load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(url, t);
  }
  return texCache.get(url);
}
const imgCache = new Map();
function artImg(url, onload) {
  let img = imgCache.get(url);
  if (!img) { img = new Image(); img.src = url; imgCache.set(url, img); }
  if (img.complete && img.naturalWidth) onload(img); else img.addEventListener('load', () => onload(img), { once: true });
}

const C = {
  pink: 0xf6a5c0, pinkDark: 0xe47fa3, mud: 0x6b4226, mudLight: 0x8a5a36,
  grass: 0x7cbf5a, grassDark: 0x5e9e43, wood: 0xa0522d, woodDark: 0x6e3a1f,
  roof: 0xc0392b, metal: 0xb8bcc6, gold: 0xf2b733, bow: 0xe0245e, white: 0xffffff,
  table: 0xd9b98c, ring: 0xffe066, ringMine: 0x66e0ff, turn: 0xff5fa2,
};
const ICON = { mud: '🟤', rain: '🌧️', barn: '🛖', lightning: '⚡', rod: '📍', farmer: '🧽', lock: '🔨', pretty: '🎀', escape: '💨', luckybird: '🐦' };
const NAME = { mud: '泥巴', rain: '下雨', barn: '猪圈', lightning: '闪电', rod: '避雷针', farmer: '农夫刷猪', lock: '钉死圈门', pretty: '美美猪', escape: '溜之大吉', luckybird: '幸运鸟' };

// 弹丸颜色：跟卡面主色走
const CARD_COLOR = {
  mud: 0x8a5a36, rain: 0x5b8fd6, barn: 0xe0803a, lightning: 0xffe066, rod: 0x9fd8ff,
  farmer: 0xffffff, lock: 0xd9a066, pretty: 0xff7eb6, escape: 0xc9a2ff, luckybird: 0x3fbf5f,
};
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

    this.buildBarnyard();

    this.farms = [];
    this.pigObjs = [];
    this.pickables = [];
    this.effects = [];
    this.highlights = new Set();
    this.layoutKey = '';
    this.shake = 0;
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

  // ---------- 谷场：草地 + 土场院 + 围栏 + 大谷仓、粮仓、树、草垛 ----------
  buildBarnyard() {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const add = (m, shadow = true) => { if (shadow) { m.castShadow = true; m.receiveShadow = true; } this.scene.add(m); return m; };

    const grass = add(new THREE.Mesh(new THREE.CircleGeometry(60, 64), mat(C.grassDark)), false);
    grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true;
    // 夯土场院（中间留空，不再放牌堆）
    const yard = add(new THREE.Mesh(new THREE.CylinderGeometry(16, 16.4, 0.12, 64), mat(0xd2b07a, { roughness: 1 })), false);
    yard.position.y = 0.06; yard.receiveShadow = true;
    for (let i = 0; i < 9; i++) {
      const patch = add(new THREE.Mesh(new THREE.CircleGeometry(1 + rnd() * 1.8, 20), mat(rnd() < 0.5 ? 0xc29a62 : 0xdcbd8a, { roughness: 1 })), false);
      patch.rotation.x = -Math.PI / 2;
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * 12;
      patch.position.set(Math.cos(a) * r, 0.13, Math.sin(a) * r);
      patch.receiveShadow = true;
    }
    // 场院正中一小滩泥水
    const puddle = add(new THREE.Mesh(new THREE.CircleGeometry(1.6, 28), mat(C.mud, { roughness: 0.4 })), false);
    puddle.rotation.x = -Math.PI / 2; puddle.scale.set(1.3, 0.8, 1); puddle.position.y = 0.14;

    // 一圈木围栏
    const wood = mat(C.wood), woodDark = mat(C.woodDark);
    const R = 17.2, posts = 56;
    for (let i = 0; i < posts; i++) {
      const a = (i / posts) * Math.PI * 2;
      const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.4, 0.28), woodDark));
      p.position.set(Math.cos(a) * R, 0.7, Math.sin(a) * R);
      const b = ((i + 0.5) / posts) * Math.PI * 2;
      const seg = 2 * R * Math.sin(Math.PI / posts);
      for (const y of [0.55, 1.1]) {
        const rail = add(new THREE.Mesh(new THREE.BoxGeometry(seg + 0.1, 0.14, 0.1), wood));
        rail.position.set(Math.cos(b) * R, y, Math.sin(b) * R);
        rail.rotation.y = -b + Math.PI / 2;
      }
    }

    // 大红谷仓（左后方）
    const barn = new THREE.Group();
    const red = mat(0xb8392e), white = mat(0xf4ead8), roof = mat(0x5a4a42);
    const body = new THREE.Mesh(new THREE.BoxGeometry(9, 6, 7), red); body.position.y = 3; barn.add(body);
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 7.6), roof);
      r.position.set(s * 2.4, 7.4, 0); r.rotation.z = -s * 0.62; barn.add(r);
    }
    const gable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 4.6, 2.6, 4, 1), red);
    gable.rotation.y = Math.PI / 4; gable.scale.set(1, 1, 0.75); gable.position.y = 7.2; barn.add(gable);
    const door = new THREE.Mesh(new THREE.BoxGeometry(3.6, 4, 0.2), white); door.position.set(0, 2, 3.55); barn.add(door);
    const doorIn = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.5, 0.25), red); doorIn.position.set(0, 2, 3.6); barn.add(doorIn);
    for (const s of [-1, 1]) { const x = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.25, 0.3), white); x.position.set(0, 2, 3.75); x.rotation.z = s * 0.86; barn.add(x); }
    const loft = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 0.2), white); loft.position.set(0, 5.6, 3.55); barn.add(loft);
    barn.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    barn.position.set(-15, 0, -25); barn.rotation.y = 0.35;
    this.scene.add(barn);
    // 粮仓（右后方）
    const silo = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 9, 24), mat(0xcfd5db, { metalness: 0.3, roughness: 0.5 })); tube.position.y = 4.5; silo.add(tube);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.05, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xb8392e)); dome.position.y = 9; silo.add(dome);
    for (let y = 1.5; y < 9; y += 1.5) { const ring = new THREE.Mesh(new THREE.TorusGeometry(2.02, 0.06, 6, 32), mat(0x9aa3ab)); ring.rotation.x = Math.PI / 2; ring.position.y = y; silo.add(ring); }
    silo.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    silo.position.set(17, 0, -22); this.scene.add(silo);

    // 树
    const trunkMat = mat(0x7a4a2a), leafMats = [mat(0x4f9a3c), mat(0x5fae47), mat(0x438a34)];
    const tree = (x, z, s) => {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.4, 8), trunkMat); trunk.position.y = 1.2; g.add(trunk);
      for (let k = 0; k < 3; k++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.6 - k * 0.25, 10, 8), leafMats[k]);
        leaf.position.set((rnd() - 0.5) * 1.2, 3 + k * 0.9, (rnd() - 0.5) * 1.2); g.add(leaf);
      }
      g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      g.position.set(x, 0, z); g.scale.setScalar(s); this.scene.add(g);
    };
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI * 0.95 + (i / 15) * Math.PI * 1.9 + (rnd() - 0.5) * 0.15;
      const r = 22 + rnd() * 8;
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      if (Math.abs(x + 15) < 7 && z < -18) continue; // 别挡谷仓
      if (Math.abs(x - 17) < 4 && z < -17) continue;
      tree(x, z, 0.9 + rnd() * 0.6);
    }
    // 草垛：圆捆 + 方捆，摆在围栏边
    const hay = mat(0xe6c35c, { roughness: 1 }), hayDark = mat(0xcfa944, { roughness: 1 });
    const bales = [[-12.5, -9], [-13.6, -7.4], [13, -9.5], [12.8, 8.5], [-13.2, 8], [14.2, 4]];
    bales.forEach(([x, z], i) => {
      const b = i % 2
        ? new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 1.1), hay)
        : new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.4, 18), hay);
      if (!(i % 2)) b.rotation.z = Math.PI / 2;
      b.position.set(x, i % 2 ? 0.6 : 1.0, z); b.rotation.y = rnd() * Math.PI;
      add(b);
      if (!(i % 2)) { const face = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.08, 6, 18), hayDark); face.position.set(x, 1, z); face.rotation.y = b.rotation.y + Math.PI / 2; this.scene.add(face); }
    });
    // 水槽
    const trough = add(new THREE.Mesh(new THREE.BoxGeometry(3, 0.8, 1.1), woodDark));
    trough.position.set(-14.4, 0.5, 1.5); trough.rotation.y = Math.PI / 2 + 0.1;
    const water = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.05, 0.8), mat(0x6fb6e0, { roughness: 0.2 }));
    water.position.set(-14.4, 0.88, 1.5); water.rotation.y = trough.rotation.y; this.scene.add(water);
    // 散落的草丛和小花
    const tuft = mat(0x6fb04f), flowerMats = [mat(0xffffff), mat(0xf6d24a), mat(0xf28cb0)];
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2, r = 18.5 + rnd() * 18;
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 4), tuft);
      t.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r); this.scene.add(t);
      if (i % 3 === 0) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), flowerMats[i % 3 === 0 ? (i / 3) % 3 : 0]);
        f.position.set(Math.cos(a) * r + 0.4, 0.2, Math.sin(a) * r); this.scene.add(f);
      }
    }
  }

  /** 牌堆不再画在场上（数量显示在右上角） */
  setPiles() {}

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
      // 对手的猪顺着各自农场的方向、脸朝桌子中央；自己的猪脸朝镜头
      const faceCenter = rel !== 0;
      this.farms.push(this.buildFarm(p, i, (rel / n) * Math.PI * 2, radius, rel === 0, faceCenter));
    });
    this.placeCamera();
    return true;
  }

  buildFarm(player, index, angle, radius, mine, faceCenter = false) {
    const group = new THREE.Group();
    group.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    group.rotation.y = angle;
    if (mine) group.scale.setScalar(MINE_SCALE); // 自己的猪看起来比别人的大一圈
    const count = Math.max(player.pigs.length, 1);
    const spacing = 2.6;
    const width = count * spacing + 1.2;

    // 轮到这家时地块边缘发光
    const glow = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.3, 5.8), new THREE.MeshBasicMaterial({ color: C.turn, transparent: true, opacity: 0 }));
    glow.position.y = 0.12; group.add(glow);
    const plot = new THREE.Mesh(new THREE.BoxGeometry(width, 0.4, 5.2), mat(C.grass));
    plot.position.y = 0.2; plot.receiveShadow = true; group.add(plot);
    // 四面围栏
    const fenceMat = mat(C.wood);
    const hw = width / 2 - 0.1, hd = 2.5;
    const fenceSide = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.max(1, Math.round(len));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.7, 0.15), fenceMat);
        post.position.set(x0 + (x1 - x0) * t, 0.75, z0 + (z1 - z0) * t); post.castShadow = true; group.add(post);
      }
      for (const y of [0.7, 0.95]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.07), fenceMat);
        rail.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
        rail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
        group.add(rail);
      }
    };
    fenceSide(-hw, -hd, hw, -hd); fenceSide(-hw, hd, hw, hd);
    fenceSide(-hw, -hd, -hw, hd); fenceSide(hw, -hd, hw, hd);

    // 名牌：一律放在朝向中央牌堆的一侧（自己的放前面会被手牌区挡住）
    const label = makeLabel();
    label.position.set(0, 0.6, -3.6);
    group.add(label);

    const pigs = [];
    player.pigs.forEach((_, j) => {
      const slot = new THREE.Group();
      slot.position.set((j - (count - 1) / 2) * spacing, 0.4, 0);
      slot.rotation.y = faceCenter ? Math.PI : 0; // 跟农场同一个朝向：对手朝中央，自己朝镜头
      group.add(slot);
      pigs.push(this.buildPigSlot(slot, index, j));
    });
    this.pigObjs[index] = pigs;
    this.scene.add(group);
    // 牌槽：打出的牌立在农场右手边（从这位玩家的视角），一直留到他出下一张
    const slot = new THREE.Vector3(width / 2 + 1.9, 0, -0.4);
    return { group, label, glow, index, slot };
  }

  slotWorld(farm, y) {
    const p = farm.slot.clone();
    p.y = y;
    farm.group.updateMatrixWorld();
    return farm.group.localToWorld(p);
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
    const hit = new Set();
    for (const e of (live && view.events) || []) {
      if (e.type !== 'play') continue;
      if (e.target) hit.add(`${e.target.player}:${e.target.pig}`);
      for (const t of e.cleaned || []) hit.add(`${t.player}:${t.pig}`);
    }
    const playing = view.phase === 'playing' || view.phase === 'luckybird';
    view.players.forEach((p, i) => {
      const farm = this.farms[i];
      if (!farm) return;
      farm.group.visible = p.active !== false && p.pigs.length > 0;
      const isTurn = playing && i === view.current;
      farm.isTurn = isTurn;
      // 名牌只写名字：几只脏猪、几只美美猪留给玩家自己看场面
      const offline = seats[i] && seats[i].connected === false && !seats[i].left;
      drawLabel(farm.label, { name: p.name + (i === view.you ? '（你）' : ''), stats: offline ? '📴 掉线中…' : '', active: isTurn });

      p.pigs.forEach((s, j) => {
        const o = this.pigObjs[i]?.[j];
        if (!o) return;
        const prev = rebuilt ? null : o.state;
        o.token = (o.token || 0) + 1;
        // 被这次出牌打中的猪：等卡牌特效落下时再变样子
        // 页面在后台时浏览器会暂停动画，直接变样子，免得回来时看到旧画面
        if (live && prev && hit.has(`${i}:${j}`) && !document.hidden) {
          const token = o.token;
          this.later(HIT_AT, () => { if (o.token === token) this.applyPig(o, s, prev, true); });
        } else {
          this.applyPig(o, s, prev, live && prev);
        }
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

  applyPig(o, s, prev, animate) {
    o.pig.setDirty(s.dirty);
    o.barn.group.visible = s.barn;
    o.barn.rod.visible = s.rod;
    o.barn.planks.visible = s.lock;
    o.pretty.visible = s.pretty;
    o.pig.group.position.z = s.barn ? 0.1 : 0.6;
    if (animate && prev) {
      if (!prev.barn && s.barn) { o.anim.barn = 0; this.later(0.45, () => this.puff(o, 0xc9a77a)); }
      if (!prev.rod && s.rod) o.anim.rod = 0;
      if (!prev.lock && s.lock) o.anim.lock = 0;
      if (!prev.pretty && s.pretty) o.anim.pretty = 0;
      if (prev.dirty !== s.dirty || prev.pretty !== s.pretty || prev.barn !== s.barn) o.bounce = 1;
    }
    o.state = { ...s };
  }

  /** 一段时间后执行（跟着渲染循环走） */
  later(sec, fn) { this.addEffect(sec, () => {}, fn); }

  setHighlights(targets) {
    for (const row of this.pigObjs) for (const o of row || []) o.ring.visible = false;
    this.highlights = new Set((targets || []).map((t) => `${t.player}:${t.pig}`));
    for (const t of targets || []) {
      const o = this.pigObjs[t.player]?.[t.pig];
      if (o) { o.ring.visible = true; o.ring.material.color.setHex(t.player === this.you ? C.ringMine : C.ring); }
    }
  }

  // ---------- 出牌：牌在出牌人面前亮相 → 飞到目标猪 → 特效 → 进弃牌堆（场院中央消失） ----------
  playEvent(e) {
    const farm = this.farms[e.player];
    if (e.type === 'play' && farm) {
      const o = e.target ? this.pigObjs[e.target.player]?.[e.target.pig] : null;
      let to;
      if (o) to = this.worldPos(o, 3.4);
      else if (e.card === 'rain') to = new THREE.Vector3(0, 7, -2);  // 飞上天变成乌云
      else to = this.slotWorld(farm, 3.6);                            // 幸运鸟：留在自己头上
      this.flyCard(farm, e.card, playVariant(e), to, false);
      this.later(HIT_AT, () => this.impact(e, o));
    } else if (e.type === 'discard' || e.type === 'swap') {
      if (farm) e.cards.forEach((c, k) => this.later(k * 0.25, () => this.flyCard(farm, c, 0, null, true)));
    }
  }

  cardSprite(card, n = 0) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: artTex(artUrl(card, n)), depthTest: false, transparent: true }));
    s.renderOrder = 12;
    return s;
  }

  /**
   * 一张牌的旅程。打出：出牌人面前弹出 → 飞到目标上方（HIT_AT 时落到猪身上，特效开始）
   * → 停一下 → 飞向场院中央缩小消失（进弃牌堆）。弃牌：直接灰着飞进中央。
   */
  flyCard(farm, card, variant, target, discard) {
    const s = this.cardSprite(card, variant);
    if (discard) s.material.color.setHex(0xaaaaaa);
    const start = this.slotWorld(farm, 2.8);
    const pile = new THREE.Vector3(0, 0.8, 0);
    s.position.copy(start);
    this.scene.add(s);
    const W = 2.4, H = 3.2;
    const arc = (a, b, k, lift) => { const p = a.clone().lerp(b, k); p.y += Math.sin(k * Math.PI) * lift; return p; };
    const T = discard
      ? { pop: 0.25, fly: 0.25, hold: 0.25, out: 0.85 }
      : { pop: 0.3, fly: HIT_AT - 0.35, hold: 0.35 + 0.8, out: 0.6 };
    const t1 = T.pop, t2 = t1 + (discard ? 0 : T.fly), t3 = t2 + T.hold, t4 = t3 + T.out;
    const hitPos = target || start;
    this.addEffect(t4, (dt, t) => {
      let scale = 1;
      if (t < t1) { // 弹出来
        scale = Math.max(0.01, easeOutBack(t / t1));
        s.position.copy(start);
      } else if (t < t2) { // 飞向目标
        const k = (t - t1) / (t2 - t1);
        s.position.copy(arc(start, hitPos, k * k * (3 - 2 * k), 2.5));
      } else if (t < t3) { // 落在目标上方，轻轻一顿
        s.position.copy(hitPos);
        const k = (t - t2) / T.hold;
        scale = 1 + Math.sin(Math.min(1, k * 4) * Math.PI) * 0.12;
      } else { // 进弃牌堆：飞到场院中央，转着缩小、变淡
        const k = (t - t3) / T.out;
        s.position.copy(arc(hitPos, pile, k, 1.5));
        s.material.rotation = k * Math.PI;
        scale = 1 - k * 0.8;
        s.material.opacity = 1 - k * k;
      }
      s.scale.set(W * scale, H * scale, 1);
    }, () => this.scene.remove(s));
  }

  /** 特效落到目标上（和卡面画的内容对应） */
  impact(e, o) {
    if (o) o.flashT = 0;
    switch (e.card) {
      case 'mud': if (o) { this.splash(o); this.splash(o); } break;
      case 'rain':
        this.rain();
        for (const t of e.cleaned || []) { const c = this.pigObjs[t.player]?.[t.pig]; if (c) this.later(0.6, () => this.bubbles(c, 8)); }
        break;
      case 'barn': break; // 猪圈从天而降 + 落地扬尘，在 applyPig 里
      case 'lightning': if (o) { this.lightning(o, 0xfff27a, true); this.tiles(o); this.shake = 0.5; } break;
      case 'rod': if (o) { this.lightning(o, 0x9fd8ff, false, 4.1); this.later(0.3, () => this.sparkles(o, 0x9fd8ff, 4.1)); } break;
      case 'farmer': if (o) { this.brush(o); this.bubbles(o, 18); } break;
      case 'lock': if (o) { this.sparkles(o, 0xd9a066); this.later(0.3, () => this.sparkles(o, 0xf2b733)); } break;
      case 'pretty': if (o) { this.sparkles(o, 0xff7eb6); this.sparkles(o, 0xf2b733); } break;
      case 'escape': if (o) { this.puff(o, 0xe8dcc8); this.clothes(o); o.hop = 1; } break;
      case 'luckybird': this.bird(this.farms[e.player]); break;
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

  sparkles(o, color, y = 2) {
    this.particles(o, 14, () => {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      s.position.set(0, y, 0.3);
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
    // 卡面上的大乌云：一团灰球飘在桌子上空
    const cloud = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0x7d8a96, transparent: true, opacity: 0, roughness: 1 });
    for (let i = 0; i < 14; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(1.6 + Math.random() * 1.4, 12, 10), cloudMat);
      b.position.set((Math.random() - 0.5) * 14, Math.random() * 1.2, (Math.random() - 0.5) * 6);
      cloud.add(b);
    }
    cloud.position.set(0, 9, -4); // 飘在桌子上空偏远处，镜头里看得到又不挡猪
    this.scene.add(pts, cloud);
    const grey = new THREE.Color(0x6b7f8c);
    this.addEffect(2.4, (dt, t) => {
      for (let i = 0; i < n; i++) { pos[i * 3 + 1] -= 22 * dt; if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] += 20; }
      geo.attributes.position.needsUpdate = true;
      const k = Math.sin(Math.min(t / 2.4, 1) * Math.PI);
      this.scene.background.lerpColors(this.skyColor, grey, k);
      cloudMat.opacity = 0.9 * k;
      cloud.position.x = Math.sin(t) * 1.5;
      cloud.position.y = 9 + (1 - k) * 3;
    }, () => { this.scene.remove(pts, cloud); this.scene.background.copy(this.skyColor); });
  }

  /** 闪电：黄色 = 劈猪圈（冒黑烟），蓝色 = 打在避雷针上（无害） */
  lightning(o, color = 0xfff27a, smoke = true, endY = 1.5) {
    const p = this.worldPos(o);
    const pts = [new THREE.Vector3(p.x, 16, p.z)];
    for (let i = 1; i < 7; i++) pts.push(new THREE.Vector3(p.x + (Math.random() - 0.5) * 1.5, 16 - i * 2.2, p.z + (Math.random() - 0.5) * 1.5));
    pts.push(new THREE.Vector3(p.x, endY, p.z - 0.2));
    // 粗一点的闪电：用细长的盒子串起来
    const bolt = new THREE.Group();
    const boltMat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.18, a.distanceTo(b), 0.18), boltMat);
      seg.position.copy(a).lerp(b, 0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      bolt.add(seg);
    }
    const flash = new THREE.PointLight(color, 60, 30);
    flash.position.set(p.x, 6, p.z);
    this.scene.add(bolt, flash);
    this.addEffect(0.7, (dt, t) => { bolt.visible = Math.floor(t * 20) % 2 === 0; flash.intensity = 60 * (1 - t / 0.7); }, () => this.scene.remove(bolt, flash));
    if (!smoke) return;
    // 烧掉的猪圈冒黑烟
    this.particles(o, 10, () => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.4 + Math.random() * 0.3, 8, 8), new THREE.MeshStandardMaterial({ color: 0x444444, transparent: true, opacity: 0.8 }));
      s.position.set((Math.random() - 0.5) * 1.5, 1.5, (Math.random() - 0.5) * 1.5);
      s.userData.v = new THREE.Vector3(0, 1.5 + Math.random(), 0); return s;
    }, 0, 1.6);
  }

  puff(o, color = 0xdddddd) {
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 12), new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.85 }));
      const a = (i / 5) * Math.PI * 2;
      const from = this.worldPos(o, 0.6);
      s.position.copy(from);
      this.scene.add(s);
      this.addEffect(0.9, (dt, t) => {
        s.position.set(from.x + Math.cos(a) * t * 2.2, from.y + t * 0.6, from.z + Math.sin(a) * t * 2.2);
        s.scale.setScalar(1 + t * 1.8); s.material.opacity = 0.85 * (1 - t / 0.9);
      }, () => this.scene.remove(s));
    }
  }

  /** 闪电劈开屋顶：红色瓦片四散 */
  tiles(o) {
    this.particles(o, 12, () => {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 0.25), mat(C.roof));
      t.position.set((Math.random() - 0.5) * 1.2, 2.6, (Math.random() - 0.5) * 1.2);
      t.userData.v = new THREE.Vector3((Math.random() - 0.5) * 6, 4 + Math.random() * 3, (Math.random() - 0.5) * 6);
      t.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      return t;
    }, 14, 1.2);
  }

  /** 农夫的大刷子在猪背上来回刷 */
  brush(o) {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.5), mat(C.wood));
    g.add(handle);
    const bristles = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.25, 0.42), mat(0xe8d39a));
    bristles.position.y = -0.22; g.add(bristles);
    const base = this.worldPos(o, 2.1);
    this.scene.add(g);
    this.addEffect(1.4, (dt, t) => {
      g.position.set(base.x + Math.sin(t * 14) * 0.6, base.y + Math.abs(Math.sin(t * 14)) * 0.15, base.z);
      g.rotation.z = Math.sin(t * 14) * 0.25;
      g.scale.setScalar(t < 0.15 ? t / 0.15 : t > 1.25 ? (1.4 - t) / 0.15 : 1);
    }, () => this.scene.remove(g));
  }

  /** 溜之大吉：裙子、蝴蝶结、珍珠、小伞从猪身上飞走 */
  clothes(o) {
    const make = [
      () => new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.6, 8), mat(0xb48be0)),
      () => new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.35, 4), mat(C.bow)),
      () => new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 16), mat(C.white, { roughness: 0.2 })),
      () => new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.3, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0xd9b8f2, side: THREE.DoubleSide })),
    ];
    this.particles(o, 8, (i) => {
      const m = make[i % make.length]();
      m.position.set(0, 1.8, 0.3);
      const a = Math.random() * Math.PI * 2;
      m.userData.v = new THREE.Vector3(Math.cos(a) * 3.5, 3 + Math.random() * 2, Math.sin(a) * 3.5);
      return m;
    }, 6, 1.3);
  }

  /** 幸运鸟：蓝色小鸟叼着四叶草，从出牌人头上飞过 */
  bird(farm) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), mat(0x2f4fa8));
    body.scale.set(1.4, 1, 1); g.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), mat(0xf3ead8));
    belly.scale.set(1.2, 0.8, 0.9); belly.position.set(0.15, -0.18, 0); g.add(belly);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.4, 6), mat(0xf2a33a));
    beak.rotation.z = -Math.PI / 2; beak.position.set(0.8, 0.1, 0); g.add(beak);
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), mat(0x3fbf5f));
      leaf.scale.set(1, 1, 0.4);
      leaf.position.set(1.15 + Math.cos(i * Math.PI / 2) * 0.17, 0.05 + Math.sin(i * Math.PI / 2) * 0.17, 0);
      g.add(leaf);
    }
    const wings = [-1, 1].map((s) => { const w = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 1.3), mat(0x23407f)); w.position.set(0, 0.2, s * 0.75); g.add(w); return w; });
    g.scale.setScalar(1.3);
    this.scene.add(g);
    const c = farm ? farm.group.position : new THREE.Vector3();
    this.addEffect(2.6, (dt, t) => {
      const k = t / 2.6;
      g.position.set(c.x - 16 + 32 * k, 6 + Math.sin(k * Math.PI) * 2.5, c.z * (1 - Math.sin(k * Math.PI) * 0.4) + Math.sin(k * 6) * 1.2);
      for (const [i, w] of wings.entries()) w.rotation.x = (i ? 1 : -1) * Math.sin(t * 18) * 0.6;
      if (Math.random() < 0.3) {
        const sp = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), new THREE.MeshBasicMaterial({ color: C.gold, transparent: true }));
        sp.position.copy(g.position);
        this.scene.add(sp);
        this.addEffect(0.6, (d2, t2) => { sp.position.y -= d2 * 2; sp.material.opacity = 1 - t2 / 0.6; }, () => this.scene.remove(sp));
      }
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
    const raw = this.clock.getDelta();
    // 标签页在后台时动画会暂停；回到前台时把没放完的特效直接收尾，别补放一堆旧动画
    if (raw > 1 && this.effects.length) {
      const pending = this.effects; this.effects = [];
      for (const fx of pending) fx.done();
    }
    const dt = Math.min(raw, 0.05);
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
/** 卡面上那种圆滚滚的小粉猪：大脑袋、椭圆大鼻子、大白眼睛、腮红、耷拉的耳朵、卷尾巴、深色小蹄子 */
function buildPig() {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  inner.scale.setScalar(0.9);
  group.add(inner);
  const skin = mat(0xf7a9bd, { roughness: 0.65 });
  const dark = mat(0xec8aa5, { roughness: 0.6 });
  const snoutMat = mat(0xf590ab, { roughness: 0.5 });
  const mudMat = mat(C.mud, { roughness: 1 });
  const hoof = mat(0x6b3f2e);
  const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true;
    inner.add(mesh); return mesh;
  };
  // 身体 + 圆肚子
  add(new THREE.SphereGeometry(0.95, 24, 18), skin, 0, 1.0, -0.15, 1.05, 0.92, 1.2);
  // 大脑袋
  add(new THREE.SphereGeometry(0.72, 24, 18), skin, 0, 1.55, 0.85);
  // 椭圆大鼻子 + 两个鼻孔
  const snout = add(new THREE.CylinderGeometry(0.32, 0.34, 0.26, 24), snoutMat, 0, 1.38, 1.55, 1.25, 1, 0.95);
  snout.rotation.x = Math.PI / 2;
  for (const x of [-0.13, 0.13]) {
    const n = add(new THREE.SphereGeometry(0.075, 10, 8), mat(0x7a2e45), x, 1.38, 1.68, 0.8, 1.2, 0.4);
    n.castShadow = false;
  }
  // 笑嘴
  const smile = add(new THREE.TorusGeometry(0.16, 0.035, 6, 16, Math.PI), mat(0x8a2e45), 0, 1.13, 1.43);
  smile.rotation.z = Math.PI;
  // 大眼睛：白眼球 + 黑眼珠 + 高光
  for (const x of [-0.27, 0.27]) {
    add(new THREE.SphereGeometry(0.17, 14, 12), mat(0xffffff, { roughness: 0.3 }), x, 1.8, 1.38, 1, 1.15, 0.7);
    add(new THREE.SphereGeometry(0.085, 10, 8), mat(0x1f1a1a, { roughness: 0.2 }), x * 0.95, 1.8, 1.5);
    add(new THREE.SphereGeometry(0.03, 6, 6), mat(0xffffff), x * 0.95 + 0.03, 1.85, 1.57);
    // 腮红
    const blush = add(new THREE.SphereGeometry(0.13, 10, 8), mat(0xff7f9f, { roughness: 0.9 }), x * 1.75, 1.42, 1.25, 1, 0.6, 0.4);
    blush.castShadow = false;
  }
  // 耷拉的大耳朵（外粉内深）
  for (const s of [-1, 1]) {
    const ear = add(new THREE.ConeGeometry(0.28, 0.6, 12), dark, s * 0.5, 2.1, 0.75);
    ear.rotation.set(0.5, 0, -s * 0.9);
  }
  // 四条小短腿 + 深色蹄子
  for (const [x, z] of [[-0.45, -0.6], [0.45, -0.6], [-0.45, 0.4], [0.45, 0.4]]) {
    add(new THREE.CylinderGeometry(0.2, 0.18, 0.45, 10), skin, x, 0.32, z);
    add(new THREE.CylinderGeometry(0.19, 0.2, 0.14, 10), hoof, x, 0.07, z);
  }
  // 卷尾巴
  const tail = add(new THREE.TorusGeometry(0.15, 0.05, 6, 14, Math.PI * 1.7), dark, 0, 1.25, -1.28);
  tail.rotation.y = Math.PI / 2;

  // 泥点（脏猪时显示）
  const spots = new THREE.Group();
  const spotDefs = [[0.6, 1.25, 0.1, 0.34], [-0.62, 1.05, -0.4, 0.4], [0.15, 1.7, -0.5, 0.32], [-0.35, 1.85, 1.0, 0.2], [0.4, 0.75, -0.85, 0.3], [-0.25, 0.7, 0.45, 0.3], [0.45, 1.6, 0.95, 0.16]];
  for (const [x, y, z, r] of spotDefs) {
    const sp = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mudMat);
    sp.position.set(x, y, z); sp.scale.set(1, 0.55, 1); spots.add(sp);
  }
  spots.visible = false;
  inner.add(spots);

  return {
    group, tail,
    setDirty(dirty) {
      skin.color.setHex(dirty ? 0xc0896a : 0xf7a9bd);
      dark.color.setHex(dirty ? 0x9b6a4e : 0xec8aa5);
      snoutMat.color.setHex(dirty ? 0xa8735a : 0xf590ab);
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
  // 卡面上那把金挂锁
  const lockMat = mat(C.gold, { metalness: 0.8, roughness: 0.3 });
  const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.12), lockMat);
  lockBody.position.set(0, -0.12, 0.14); planks.add(lockBody);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 6, 12, Math.PI), mat(C.metal, { metalness: 0.8, roughness: 0.3 }));
  shackle.position.set(0, 0.03, 0.14); planks.add(shackle);
  planks.visible = false;
  group.add(planks);
  return { group, rod, planks };
}

function buildPrettyKit() {
  const kit = new THREE.Group();
  const bowMat = mat(C.bow);
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 4), bowMat);
    loop.rotation.z = s * Math.PI / 2; loop.position.set(0.42 + s * 0.2, 1.95, 0.62); kit.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), bowMat);
  knot.position.set(0.42, 1.95, 0.62); kit.add(knot);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), mat(C.woodDark));
  stick.position.set(0.7, 1.9, 0); kit.add(stick);
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0xffb3d1, side: THREE.DoubleSide, roughness: 0.6 }));
  canopy.position.set(0.7, 2.85, 0); canopy.castShadow = true; kit.add(canopy);
  const pearl = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 20), mat(C.white, { roughness: 0.2 }));
  pearl.rotation.x = Math.PI / 2; pearl.position.set(0, 0.98, 0.72); kit.add(pearl);
  // 卡面上的小皇冠
  const goldMat = mat(C.gold, { metalness: 0.7, roughness: 0.3 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.12, 12, 1, true), goldMat);
  band.position.set(0, 2.0, 0.72); kit.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 4), goldMat);
    spike.position.set(Math.cos(a) * 0.27, 2.14, 0.72 + Math.sin(a) * 0.27); kit.add(spike);
  }
  // 蓬蓬裙
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.25, 0.5, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0xc9a2ef, side: THREE.DoubleSide, roughness: 0.7 }));
  skirt.position.set(0, 0.6, -0.1); kit.add(skirt);
  return kit;
}

// ---------- 名牌 ----------
const MINE_SCALE = 1.3;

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
  // 没有副标题时名牌收窄成一行
  const top = stats ? 8 : 40, h = stats ? 184 : 120;
  ctx.fillStyle = active ? '#ff5fa2' : 'rgba(255,250,240,0.95)';
  ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 8;
  roundRect(ctx, 8, top, 624, h, 48); ctx.fill(); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#fff' : '#3b2a1e';
  ctx.font = `bold 70px ${LABEL_FONT}`;
  ctx.fillText((active ? '▶ ' : '') + name, 320, stats ? 72 : 100, 590);
  if (stats) {
    ctx.font = `44px ${LABEL_FONT}`;
    ctx.fillStyle = active ? '#ffe3ef' : '#7a6656';
    ctx.fillText(stats, 320, 145, 590);
  }
  u.tex.needsUpdate = true;
}
const LABEL_FONT = '"Microsoft YaHei","微软雅黑","PingFang SC",sans-serif';
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
