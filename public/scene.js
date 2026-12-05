// 桌面沙盘负责呈现服务器快照。卡牌规则和文字由原有界面处理。
import * as THREE from 'three';
import { artUrl, playVariant } from './cardart.js';
import { buildBarnyard, buildPaddock, buildPig, buildBarn } from './farm-models.js';
import { ACTION_TIMING, playFarmAction } from './farm-effects.js';
import { preloadFarmAssets } from './farm-glb.js';

const HIT_AT = 0.9;
const SPACING = 2.55;
const TURN = 0xf7cf81;
const RING = 0xffdf88;
const RING_MINE = 0x9ff0e6;
const SKY = 0xc0d9cf;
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

// 暗弃的牌：只给别人看牌背
let backTexture = null;
function cardBackTex() {
  if (backTexture) return backTexture;
  const c = document.createElement('canvas');
  c.width = 240; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#7a4a2a'; g.fillRect(0, 0, 240, 320);
  g.strokeStyle = '#f4d9b0'; g.lineWidth = 10; g.strokeRect(14, 14, 212, 292);
  g.fillStyle = '#f7a8c0';
  g.beginPath(); g.ellipse(120, 160, 62, 52, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e07a98';
  g.beginPath(); g.ellipse(120, 172, 26, 18, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#7a4a2a';
  for (const x of [110, 130]) { g.beginPath(); g.ellipse(x, 172, 5, 7, 0, 0, Math.PI * 2); g.fill(); }
  backTexture = new THREE.CanvasTexture(c);
  backTexture.colorSpace = THREE.SRGBColorSpace;
  return backTexture;
}

function disposeFarms(farms) {
  const geometries = new Set();
  const materials = new Set();
  for (const { group, label } of farms) {
    group.removeFromParent();
    label.material.map.dispose();
    group.traverse((part) => {
      if (part.isInstancedMesh) part.dispose();
      if (part.geometry && !part.geometry.userData.farmShared) geometries.add(part.geometry);
      for (const material of [].concat(part.material || [])) {
        if (!material.userData.farmShared) materials.add(material);
      }
    });
  }
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}

const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export class FarmScene {
  constructor(canvas, { onPickPig, onIdle } = {}) {
    this.onPickPig = onPickPig;
    this.onIdle = onIdle;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.17;

    this.scene = new THREE.Scene();
    this.skyColor = new THREE.Color(SKY);
    this.scene.background = this.skyColor.clone();
    this.scene.fog = new THREE.Fog(SKY, 43, 103);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 135);
    this.hemisphere = new THREE.HemisphereLight(0xfff7e5, 0xb09267, 1.7);
    this.sun = new THREE.DirectionalLight(0xffe1b3, 2.3);
    this.sun.position.set(-12, 23, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1536, 1536);
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.radius = 3;
    Object.assign(this.sun.shadow.camera, { left: -22, right: 22, top: 23, bottom: -23, far: 70 });
    this.scene.add(this.hemisphere, this.sun);
    buildBarnyard(this.scene);

    this.farms = [];
    this.pigObjs = [];
    this.pickables = [];
    this.effects = [];
    this.frames = [];
    this.presenting = false;
    this.highlights = new Set();
    this.layoutKey = '';
    this.cameraLayout = '';
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = motion.matches;
    motion.addEventListener('change', () => {
      this.reducedMotion = motion.matches;
      if (motion.matches) this.snapToLatest();
    });

    this.turnMarker = new THREE.Mesh(
      new THREE.ConeGeometry(0.27, 0.62, 4),
      new THREE.MeshBasicMaterial({ color: TURN }),
    );
    this.turnMarker.visible = false;
    this.scene.add(this.turnMarker);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pickCenter = new THREE.Vector3();
    this.hand = document.getElementById('hand-area');
    canvas.addEventListener('pointerdown', (e) => this.handlePick(e));
    canvas.addEventListener('pointermove', (e) => this.handleHover(e));
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.snapToLatest();
    });
    if (this.hand) new ResizeObserver(() => this.placeCamera()).observe(this.hand);

    this.resize();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
    preloadFarmAssets(() => {
      this.modelsPending = true;
      if (!this.busy) this.refreshModels();
    });
  }

  get busy() { return this.presenting || this.frames.length > 0; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.width = w;
    this.height = h;
    const stacked = w < 690 && h > w;
    if (stacked !== this.stacked) {
      this.stacked = stacked;
      this.snapToLatest();
      this.arrangeFarms();
    }
    this.placeCamera();
  }

  placeCamera(angle = 0) {
    const w = this.width, h = this.height;
    const camera = this.camera;
    camera.position.set(Math.sin(angle) * 34, this.stacked ? 39 : 31, Math.cos(angle) * 34);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    if (!this.farms.length) {
      const scale = Math.min(w / 39, h / 25);
      Object.assign(camera, { left: -w / scale / 2, right: w / scale / 2, top: h / scale / 2, bottom: -h / scale / 2 });
      camera.updateProjectionMatrix();
      return;
    }

    // Fit the playing pieces and nameplates into the space above the existing hand.
    let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
    const corner = new THREE.Vector3();
    for (const farm of this.farms) {
      if (!farm.group.visible) continue;
      farm.group.updateMatrixWorld(true);
      for (const x of [-farm.width / 2 - 0.2, farm.width / 2 + 0.2]) {
        for (const y of [0, 4.5]) for (const z of [-3.15, 2.75]) {
          corner.set(x, y, z).applyMatrix4(farm.group.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
          left = Math.min(left, corner.x);
          right = Math.max(right, corner.x);
          top = Math.max(top, corner.y);
          bottom = Math.min(bottom, corner.y);
        }
      }
    }
    if (!Number.isFinite(left)) return;
    const leftInset = w < 550 ? 12 : 32;
    const rightInset = w >= 1180 ? 135 : leftInset;
    const topInset = h < 620 ? 49 : Math.min(84, h * 0.115);
    const handHeight = this.hand?.offsetHeight || Math.min(215, h * 0.32);
    const bottomInset = Math.min(handHeight + 6, h * 0.54);
    const scale = Math.min((w - leftInset - rightInset) / (right - left), (h - topInset - bottomInset) / (top - bottom));
    const cx = (left + right) / 2 + (rightInset - leftInset) / (2 * scale);
    const cy = (top + bottom) / 2 + (topInset - bottomInset) / (2 * scale);
    Object.assign(camera, { left: cx - w / (2 * scale), right: cx + w / (2 * scale), top: cy + h / (2 * scale), bottom: cy - h / (2 * scale) });
    camera.updateProjectionMatrix();
  }

  clear() {
    this.latestView = null;
    this.displayedView = null;
    this.resetPresentation();
    disposeFarms(this.farms);
    this.farms = []; this.pigObjs = []; this.pickables = []; this.layoutKey = '';
    this.cameraLayout = '';
    this.highlights.clear();
    this.turnMarker.visible = false;
    this.placeCamera();
  }

  layout(players, you) {
    const key = players.map((p) => p.pigs.length).join('|') + `@${you}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    disposeFarms(this.farms);
    this.pigObjs = []; this.pickables = [];
    this.farms = players.map((p, index) => this.buildFarm(p, index, index === you));
    this.arrangeFarms();
  }

  arrangeFarms() {
    const n = this.farms.length;
    const coordinates = {
      2: [[0, 6.8, 0], [0, -7.1, 0]],
      3: [[0, 7.7, 0], [6.35, -4.9, -0.14], [-6.35, -4.9, 0.14]],
      // 4 人：东西两家整块农场转 90°，猪侧身朝桌子中央，和我的猪正好垂直
      4: [[0, 8.7, 0], [8.9, -0.6, -Math.PI / 2], [0, -8.3, 0], [-8.9, -0.6, Math.PI / 2]],
    }[n];
    this.farms.forEach((farm, index) => {
      const seat = (index - Math.max(this.you, 0) + n) % n;
      const [x, z, yaw] = coordinates?.[seat] || [0, 0, 0];
      const row = seat === 0 ? n - 1 : n - 1 - seat;
      farm.group.position.set(this.stacked ? (row % 2 ? 0.8 : -0.8) : x, 0, this.stacked ? (row - (n - 1) / 2) * 6.5 : z);
      farm.group.rotation.y = this.stacked ? 0 : yaw;
    });
  }

  buildFarm(player, index, mine) {
    const count = Math.max(player.pigs.length, 1);
    const width = count * SPACING + 1.35;
    const group = buildPaddock(width, index);
    if (mine) group.scale.setScalar(1.07);

    const edge = new THREE.MeshBasicMaterial({ color: TURN, transparent: true, opacity: 0, depthWrite: false });
    const glow = new THREE.Group();
    for (const z of [-2.44, 2.44]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width - 0.48, 0.045, 0.075), edge);
      strip.position.set(0, 0.42, z);
      glow.add(strip);
    }
    for (const x of [-width / 2 + 0.24, width / 2 - 0.24]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, 4.88), edge);
      strip.position.set(x, 0.42, 0);
      glow.add(strip);
    }
    group.add(glow);
    const label = makeLabel();
    label.position.set(0, 0.72, -3.0);
    group.add(label);

    this.pigObjs[index] = player.pigs.map((_, j) => {
      const slot = new THREE.Group();
      slot.position.set((j - (count - 1) / 2) * SPACING, 0.4, 0);
      group.add(slot);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.2, 48), new THREE.MeshBasicMaterial({
        color: mine ? RING_MINE : RING, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false,
      }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.035, 0.55);
      ring.visible = this.highlights.has(`${index}:${j}`);
      slot.add(ring);

      const pig = buildPig();
      const barn = buildBarn();
      slot.add(pig.group, barn.group);
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 3, 16), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(0, 1.25, 0.74);
      hit.userData = { player: index, pig: j };
      slot.add(hit);
      this.pickables.push(hit);
      return { slot, ring, pig, barn, state: null, bounce: 0, hop: 0 };
    });

    this.scene.add(group);
    const slot = new THREE.Vector3(width / 2 + 1.9, 0, -0.4);
    return { group, label, edge, index, width, slot };
  }

  update(view, { live = true, seats = [] } = {}) {
    const previous = this.latestView;
    this.latestView = view;
    this.seats = seats;
    this.you = view.you;
    const reset = !previous || previous.gameId !== view.gameId || previous.round !== view.round || previous.you !== view.you;
    const sameSequence = previous?.seq === view.seq;
    if (reset || document.hidden || this.reducedMotion || (!sameSequence && (!live || view.seq !== previous.seq + 1))) {
      this.snapToLatest();
      return;
    }
    if (sameSequence) {
      // Seat and HUD updates may repeat an action snapshot while its animation is running.
      this.updateFarmLabels(this.displayedView);
      return;
    }
    this.frames.push(view);
    this.playNextFrame();
  }

  resetPresentation() {
    const wasBusy = this.busy;
    this.presenting = false;
    this.frames.length = 0;
    const effects = this.effects;
    this.effects = [];
    for (const effect of effects) effect.cancel?.();
    return wasBusy;
  }

  snapToLatest() {
    const wasBusy = this.resetPresentation();
    if (!this.latestView) return;
    this.applyView(this.latestView);
    for (const row of this.pigObjs) for (const o of row) {
      o.hop = 0;
      o.bounce = 0;
      o.pig.group.position.y = 0;
      o.pig.group.scale.setScalar(1);
      o.pig.tail.rotation.z = 0;
    }
    if (wasBusy) this.notifyIdle();
  }

  notifyIdle() {
    queueMicrotask(() => { if (!this.busy && this.latestView) this.onIdle?.(); });
  }

  playNextFrame() {
    if (this.presenting) return;
    this.refreshModels();
    while (this.frames.length) {
      const view = this.frames.shift();
      const event = view.events?.find((e) => e.type === 'play');
      const farm = event && this.farms[event.player];
      if (!farm) {
        this.applyView(view);
        this.flyDiscards(view.events);
        continue;
      }

      this.presenting = true;
      const pigAt = (ref) => this.pigObjs[ref?.player]?.[ref?.pig];
      const target = pigAt(event.target);
      const cleaned = (event.cleaned || []).map(pigAt).filter(Boolean);
      const refs = event.target ? [event.target] : (event.cleaned || []);
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        for (const { player, pig } of refs) {
          const o = this.pigObjs[player]?.[pig];
          if (o) this.applyPig(o, view.players[player].pigs[pig]);
        }
      };

      let destination = this.slotWorld(farm, 3.6);
      if (target) destination = this.worldPos(target, 5.1);
      else if (event.card === 'rain') destination.set(0, 6.5, -2);
      this.flyCard(farm, event.card, playVariant(event), destination, false);
      this.later(HIT_AT, () => {
        playFarmAction(this, event, { target, cleaned, farm, settle });
        this.later(ACTION_TIMING[event.card] ?? 1, () => {
          settle();
          this.applyView(view);
          this.flyDiscards(view.events);
          this.presenting = false;
          this.playNextFrame();
        });
      });
      return;
    }
    this.notifyIdle();
  }

  applyView(view) {
    this.displayedView = view;
    this.layout(view.players, view.you);
    this.updateFarmLabels(view);
    let fitChanged = false;
    view.players.forEach((player, index) => {
      const farm = this.farms[index];
      const visible = player.active !== false && player.pigs.length > 0;
      fitChanged ||= farm.group.visible !== visible;
      farm.group.visible = visible;
      player.pigs.forEach((state, j) => this.applyPig(this.pigObjs[index][j], state));
    });
    if (fitChanged || this.cameraLayout !== this.layoutKey) {
      this.cameraLayout = this.layoutKey;
      this.placeCamera();
    }
  }

  updateFarmLabels(view) {
    if (!view) return;
    const playing = ['playing', 'luckybird', 'afterPlay'].includes(view.phase);
    view.players.forEach((player, index) => {
      const farm = this.farms[index];
      if (!farm) return;
      farm.isTurn = playing && index === view.current;
      const seat = this.seats[index];
      const offline = seat && seat.connected === false && !seat.left;
      drawLabel(farm.label, {
        name: player.name + (index === view.you ? '（你）' : ''),
        stats: offline ? '📴 掉线中…' : '',
        active: farm.isTurn,
      });
    });
    this.turnFarm = this.farms[view.current];
    this.turnMarker.visible = playing && !!this.turnFarm && view.current !== view.you;
  }

  applyPig(o, state) {
    o.pig.setAppearance(state);
    o.barn.setAppearance(state);
    o.barn.group.visible = state.barn;
    o.pig.group.position.z = state.barn ? 0.63 : 0.78;
    o.state = state;
  }

  refreshModels() {
    if (!this.modelsPending) return;
    this.modelsPending = false;
    for (const row of this.pigObjs) for (const o of row) if (o.state) this.applyPig(o, o.state);
  }

  setHighlights(targets) {
    this.highlights = new Set((targets || []).map((t) => `${t.player}:${t.pig}`));
    this.pigObjs.forEach((row, index) => row.forEach((o, j) => { o.ring.visible = this.highlights.has(`${index}:${j}`); }));
  }

  addEffect(dur, step, done, cancel) { this.effects.push({ t: 0, dur, step, done, cancel }); }
  later(sec, fn) { this.addEffect(sec, () => {}, fn); }

  worldPos(o, y = 0) {
    const p = o.slot.getWorldPosition(new THREE.Vector3());
    p.y += y;
    return p;
  }

  slotWorld(farm, y) {
    const p = farm.slot.clone();
    p.y = y;
    return farm.group.localToWorld(p);
  }

  flyDiscards(events = []) {
    for (const e of events) {
      if (e.type !== 'discard' && e.type !== 'swap') continue;
      const farm = this.farms[e.player];
      if (farm) e.cards.forEach((c, k) => this.later(k * 0.25, () => this.flyCard(farm, c, 0, null, true)));
    }
  }

  /** 某位玩家名牌在屏幕上的位置（给文字表情气泡用）。 */
  labelScreen(index) {
    const farm = this.farms[index];
    if (!farm || !farm.group.visible) return null;
    const v = new THREE.Vector3();
    farm.label.getWorldPosition(v);
    v.project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) / 2 * this.width, y: (1 - v.y) / 2 * this.height };
  }

  cardSprite(card, n = 0) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: card ? artTex(artUrl(card, n)) : cardBackTex(), depthTest: false, transparent: true, toneMapped: false }));
    s.renderOrder = 12;
    return s;
  }

  flyCard(farm, card, variant, target, discard) {
    const s = this.cardSprite(card, variant);
    if (discard) s.material.color.setHex(0xaaaaaa);
    const start = this.slotWorld(farm, 2.8);
    const pile = new THREE.Vector3(0, 0.8, 0);
    s.position.copy(start);
    this.scene.add(s);
    const W = 2.4, H = 3.2;
    const arc = (a, b, k, lift) => {
      s.position.copy(a).lerp(b, k);
      s.position.y += Math.sin(k * Math.PI) * lift;
    };
    const t1 = discard ? 0.25 : 0.3;
    const t2 = discard ? t1 : HIT_AT - 0.05;
    // Clear the area above the target as its physical effect starts.
    const t3 = t2 + 0.25;
    const out = discard ? 0.85 : 0.6;
    const hitPos = target || start;
    const remove = () => { s.removeFromParent(); s.material.dispose(); };
    this.addEffect(t3 + out, (dt, t) => {
      let scale = 1;
      if (t < t1) {
        scale = Math.max(0.01, easeOutBack(t / t1));
        s.position.copy(start);
      } else if (t < t2) {
        const k = (t - t1) / (t2 - t1);
        arc(start, hitPos, k * k * (3 - 2 * k), 2.5);
      } else if (t < t3) {
        s.position.copy(hitPos);
        const k = (t - t2) / (t3 - t2);
        scale = 1 + Math.sin(Math.min(1, k * 4) * Math.PI) * 0.12;
      } else {
        const k = (t - t3) / out;
        arc(hitPos, pile, k, 1.5);
        s.material.rotation = k * Math.PI;
        scale = 1 - k * 0.8;
        s.material.opacity = 1 - k * k;
      }
      s.scale.set(W * scale, H * scale, 1);
    }, remove, remove);
  }

  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    let target = null;
    let distance = Infinity;
    // On the side farms, the projected hit areas of front and rear pigs overlap.
    for (const { object } of hits) {
      if (!this.farms[object.userData.player].group.visible) continue;
      const center = this.pickCenter.setFromMatrixPosition(object.matrixWorld).project(this.camera);
      const d = ((center.x - this.pointer.x) * r.width) ** 2 + ((center.y - this.pointer.y) * r.height) ** 2;
      if (d >= distance) continue;
      distance = d;
      target = object.userData;
    }
    return target;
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
    const dt = Math.min(this.clock.getDelta(), 0.2);
    const time = this.clock.elapsedTime;
    if (!this.farms.length && !this.reducedMotion) this.placeCamera(Math.sin(time * 0.16) * 0.13);
    for (const farm of this.farms) farm.edge.opacity = farm.isTurn ? 0.9 : 0;
    if (this.turnMarker.visible && this.turnFarm) {
      const p = this.turnFarm.group.position;
      this.turnMarker.position.set(p.x, 4.4 + (this.reducedMotion ? 0 : Math.sin(time * 3) * 0.16), p.z - 1.15);
      this.turnMarker.rotation.set(Math.PI, time * 1.1, 0);
    }
    if (!this.reducedMotion) for (const row of this.pigObjs) for (const o of row) {
      const breathe = 1 + Math.sin(time * 2 + o.slot.position.x) * 0.016;
      o.bounce = Math.max(0, o.bounce - dt * 2);
      o.hop = Math.max(0, o.hop - dt * 1.5);
      const stretch = Math.sin(o.bounce * Math.PI) * 0.18;
      o.pig.group.scale.set(breathe, breathe + stretch, breathe);
      o.pig.group.position.y = Math.abs(Math.sin(o.hop * Math.PI * 3)) * o.hop * 0.9;
      o.pig.tail.rotation.z = Math.sin(time * 5 + o.slot.position.x) * 0.26;
      if (o.ring.visible) o.ring.material.opacity = 0.76 + Math.sin(time * 5) * 0.2;
    }

    // Callbacks can start new effects. Keep their queue separate from the frame being advanced.
    const running = this.effects;
    this.effects = [];
    for (const effect of running) {
      const step = Math.min(dt, effect.dur - effect.t);
      effect.t += step;
      effect.step(step, effect.t);
      if (effect.t >= effect.dur) effect.done?.();
      else this.effects.push(effect);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

// ---------- 名牌 ----------
function makeLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 200;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }));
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
