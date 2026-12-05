import * as THREE from 'three';

export const ACTION_TIMING = Object.freeze({
  mud: 1.26, rain: 2.10, barn: 1.44, lightning: 2.35, rod: 1.32,
  farmer: 1.60, lock: 1.34, pretty: 1.96, escape: 1.30, luckybird: 1.74,
});

const paint = {
  soil: 0x794229, runoff: 0x855136, wetEdge: 0xbd8e63, water: 0xa9e9f6,
  rain: 0xa8d9f4, storm: 0x738994, thunder: 0x515470, white: 0xfff7e9,
  timber: 0xc58450, oak: 0x814832, roof: 0xc4563e, iron: 0x5f7185,
  gold: 0xffcf70, poppy: 0xed765b, lilac: 0xab82d9, plum: 0x744b92, teal: 0x4a9a90,
  ember: 0xff963e, flame: 0xffdf8c, smoke: 0x65525b,
};

const clamp = (k) => THREE.MathUtils.clamp(k, 0, 1);
const phase = (t, from, to) => clamp((t - from) / (to - from));
const ramp = (t, from, to) => THREE.MathUtils.smoothstep(t, from, to);
const mix = THREE.MathUtils.lerp;
const rand = (n) => { const f = Math.sin(n * 127.1 + 0.83) * 43758.5453; return f - Math.floor(f); };
const color = (value) => new THREE.Color(value);
const clay = (value, options = {}) => new THREE.MeshStandardMaterial({ color: value, roughness: 0.72, ...options });
const halo = (value, opacity = 0) => new THREE.MeshBasicMaterial({ color: value, opacity, transparent: true, depthWrite: false });

function mesh(group, geometry, material, x, y, z) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  group.add(result);
  return result;
}

const box = (group, mat, x, y, z, w, h, d) => mesh(group, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
const tube = (group, mat, x, y, z, top, bottom, h, sides = 12) =>
  mesh(group, new THREE.CylinderGeometry(top, bottom, h, sides), mat, x, y, z);

function oval(group, mat, x, y, z, w, h, d) {
  const result = mesh(group, new THREE.SphereGeometry(1, 12, 8), mat, x, y, z);
  result.scale.set(w, h, d);
  return result;
}

function clearObject(root) {
  const geometry = new Set();
  const materials = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometry.add(obj.geometry);
    if (obj.material) {
      const items = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const item of items) materials.add(item);
    }
  });
  root.removeFromParent();
  for (const item of geometry) item.dispose();
  for (const item of materials) item.dispose();
}

function run(scene, parent, group, duration, step, restore = () => {}) {
  const cleanup = () => { restore(); clearObject(group); };
  parent.add(group);
  step(0);
  scene.addEffect(duration, (_dt, t) => step(Math.min(t, duration)), cleanup, cleanup);
}

function under(group, obj, fallback) {
  if (!obj) return fallback;
  return group.worldToLocal(obj.getWorldPosition(new THREE.Vector3()));
}

function pool(group, value, edge, z = 0.48, trail = false) {
  const shape = new THREE.Group();
  group.add(shape);
  shape.position.z = z;
  const fill = halo(value), rim = halo(edge);
  const lobes = trail
    ? [[0, -0.14, 0.90, 0.53], [-0.57, 0.16, 0.47, 0.31], [0.60, 0.15, 0.43, 0.33], [0.39, 0.39, 0.48, 0.28], [-0.29, 0.39, 0.50, 0.28], [-0.43, 0.59, 0.34, 0.23]]
    : [[0, 0, 0.90, 0.68], [-0.60, 0.51, 0.51, 0.32], [0.39, 0.69, 0.53, 0.34], [0.69, 0.21, 0.34, 0.45]];
  for (const [i, [x, dz, rx, rz]] of lobes.entries()) {
    const puddle = mesh(shape, new THREE.CircleGeometry(1, 24), fill, x, 0.027 + i * 0.001, dz);
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(rx, rz, 1);
  }
  const rings = Array.from({ length: 3 }, (_, i) => {
    const ring = mesh(shape, new THREE.RingGeometry(0.87, 1, 24), rim, 0.18 - i * 0.36, 0.037, (trail ? 0.18 : 0.42) + i * 0.11);
    ring.rotation.x = -Math.PI / 2;
    return ring;
  });
  return (growth, opacity, t) => {
    shape.visible = opacity > 0.008;
    shape.scale.set(0.23 + 0.79 * growth, 1, 0.23 + 0.79 * growth);
    fill.opacity = opacity * (trail ? 0.87 : 0.77);
    rim.opacity = opacity * 0.45;
    for (const [i, ring] of rings.entries()) {
      const wave = ((t * 1.65 + i / rings.length) % 1 + 1) % 1;
      ring.scale.setScalar(0.03 + 0.30 * wave);
      ring.visible = wave < 0.87;
    }
  };
}

function particleArc(group, count, mat, size, base, seed = 0, stars = false) {
  const geometry = stars ? new THREE.OctahedronGeometry(size) : new THREE.SphereGeometry(size, 8, 6);
  const particles = Array.from({ length: count }, (_, i) => {
    const particle = mesh(group, geometry, mat, 0, 0, 0);
    const angle = Math.PI * 2 * rand(seed + i * 6 + 1);
    const speed = 0.75 + 1.45 * rand(seed + i * 6 + 2);
    return {
      particle, vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed,
      vy: 1.65 + 2.1 * rand(seed + i * 6 + 3), delay: rand(seed + i * 6 + 4) * 0.24,
      scale: 0.62 + rand(seed + i * 6 + 5) * 0.9,
    };
  });
  return (t, gravity = 7) => {
    for (const data of particles) {
      const a = t - data.delay;
      const y = base.y + data.vy * a - gravity * a * a;
      data.particle.visible = a >= 0 && a < 1.05 && y > 0.06;
      data.particle.position.set(base.x + data.vx * a, y, base.z + data.vz * a);
      data.particle.scale.setScalar(Math.max(0.01, data.scale * (1 - Math.max(0, a - 0.55) * 1.9)));
      data.particle.rotation.set(a * 3, a * 7, 0);
    }
  };
}

function cloud(group, value, x, y, z, spread, count = 9) {
  const mass = new THREE.Group();
  mass.position.set(x, y, z);
  group.add(mass);
  const mat = clay(value, { transparent: true, opacity: 0, depthWrite: false });
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1) - 0.5;
    const size = 0.68 + rand(i + 12) * 0.50;
    oval(mass, mat, spread * u, rand(i + 23) * 0.45, (rand(i + 34) - 0.5) * spread * 0.3, size * 1.2, size * 0.69, size);
  }
  return { mass, mat };
}

function rain(scene, cleaned, settle) {
  const root = new THREE.Group();
  const overhead = cloud(root, paint.storm, 0, 7.8, -9, 15, 13);
  const count = 980;
  const line = new THREE.BufferGeometry();
  const xyz = new Float32Array(count * 6);
  const coords = Array.from({ length: count }, (_, i) => ({
    x: (rand(i * 4 + 131) - 0.5) * 57,
    y: rand(i * 4 + 132) * 23,
    z: (rand(i * 4 + 133) - 0.5) * 58,
    length: 0.3 + rand(i * 4 + 134) * 0.61,
  }));
  line.setAttribute('position', new THREE.BufferAttribute(xyz, 3).setUsage(THREE.DynamicDrawUsage));
  const rainMat = new THREE.LineBasicMaterial({ color: paint.rain, transparent: true, opacity: 0, depthWrite: false });
  const streaks = new THREE.LineSegments(line, rainMat);
  streaks.frustumCulled = false;
  root.add(streaks);

  const washEffects = cleaned.map((o) => {
    const group = new THREE.Group();
    o.slot.add(group);
    const puddle = pool(group, paint.runoff, paint.wetEdge, 1.38, true);
    const dropsMat = clay(paint.runoff, { metalness: 0.06, roughness: 0.22, transparent: true, opacity: 0, depthWrite: false });
    const drops = Array.from({ length: 14 }, (_, i) => {
      const angle = rand(i + 101) * Math.PI * 2;
      const m = oval(group, dropsMat, 0, 0, 0, 0.046, 0.16, 0.046);
      return { m, x: Math.cos(angle), z: Math.sin(angle), start: rand(i + 301) };
    });
    return { o, group, puddle, drops, dropsMat };
  });

  const initialSky = scene.scene.background.clone();
  const dimSky = color(paint.storm);
  const startSun = scene.sun.intensity;
  const startFill = scene.hemisphere.intensity;
  const restore = () => {
    scene.scene.background.copy(initialSky);
    scene.sun.intensity = startSun;
    scene.hemisphere.intensity = startFill;
    for (const fx of washEffects) {
      fx.o.pig.setWet?.(0);
      clearObject(fx.group);
    }
  };
  let committed = false;
  run(scene, scene.scene, root, ACTION_TIMING.rain, (t) => {
    const weather = ramp(t, 0, 0.26) * (1 - ramp(t, 1.38, 1.93));
    scene.scene.background.lerpColors(initialSky, dimSky, weather * 0.68);
    scene.sun.intensity = startSun * (1 - 0.47 * weather);
    scene.hemisphere.intensity = startFill * (1 - 0.15 * weather);
    overhead.mat.opacity = weather * 0.86;
    overhead.mass.position.x = mix(-1.9, 2.6, t / ACTION_TIMING.rain);
    rainMat.opacity = weather * 0.85;
    coords.forEach(({ x, y, z, length }, i) => {
      const height = (y - t * 23 + 69) % 23;
      xyz.set([x + height * 0.14, height, z - height * 0.06, x + (height + length) * 0.14, height + length, z - (height + length) * 0.06], i * 6);
    });
    line.attributes.position.needsUpdate = true;
    const washed = ramp(t, 0.18, 1.25);
    for (const fx of washEffects) {
      fx.o.pig.setDirty(1 - washed);
      fx.o.pig.setWet?.(ramp(t, 0.16, 0.5) * (1 - ramp(t, 1.33, 2.08)));
      fx.puddle(ramp(t, 0.24, 1.25), ramp(t, 0.23, 0.5) * (1 - ramp(t, 1.75, 2.08)), t);
      fx.dropsMat.opacity = ramp(t, 0.23, 0.43) * (1 - ramp(t, 1.05, 1.27));
      for (const { m, x, z, start } of fx.drops) {
        const f = (start + t * 3.2) % 1;
        m.position.set(x * mix(0.50, 1.04, f), 1.90 * (1 - f * f), z * mix(0.65, 1.09, f) + fx.o.pig.group.position.z);
        m.rotation.z = -x * 0.36;
      }
    }
    if (!committed && t >= 1.25) { committed = true; settle(); }
  }, restore);
}

function mud(scene, target, settle) {
  const root = new THREE.Group();
  const wood = clay(paint.timber), iron = clay(paint.iron, { metalness: 0.45 }), brown = clay(paint.soil, { roughness: 0.40 });
  const bucket = new THREE.Group();
  root.add(bucket);
  tube(bucket, wood, 0, 0.16, 0, 0.39, 0.26, 0.50);
  tube(bucket, iron, 0, 0.38, 0, 0.412, 0.412, 0.09);
  tube(bucket, iron, 0, 0.02, 0, 0.301, 0.29, 0.055);
  tube(bucket, brown, 0, 0.43, 0, 0.35, 0.35, 0.03);
  const handle = mesh(bucket, new THREE.TorusGeometry(0.37, 0.043, 6, 14, Math.PI), iron, 0, 0.38, 0);
  handle.rotation.y = Math.PI / 2;
  const scatter = particleArc(root, 24, brown, 0.15, new THREE.Vector3(0.12, 1.12, 0.64), 8);
  const puddle = pool(root, paint.soil, paint.wetEdge);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.mud, (t) => {
    const up = ramp(t, 0, 0.25), tip = ramp(t, 0.16, 0.49), leave = ramp(t, 0.54, 0.90);
    bucket.position.set(mix(-1.55, -0.49, up) - leave * 1.0, mix(0.4, 2.4, up) - leave * 0.99, 1.19 + leave * 0.43);
    bucket.rotation.z = -tip * 1.77;
    bucket.scale.setScalar(Math.max(0.01, ramp(t, 0, 0.13) * (1 - leave)));
    scatter(t - 0.26, 6);
    puddle(ramp(t, 0.36, 0.71), ramp(t, 0.33, 0.6) * (1 - ramp(t, 0.85, 1.25)), t);
    target.pig.setDirty(ramp(t, 0.29, 0.63));
    if (!committed && t >= 0.63) { committed = true; settle(); target.bounce = 0.9; }
  });
}

function barn(scene, target, settle) {
  const root = new THREE.Group();
  const model = target.barn.group;
  const y = model.position.y, scale = model.scale.clone();
  const initialVisibility = model.visible;
  const beams = [];
  const wood = clay(paint.timber), red = clay(paint.roof);
  for (const [i, x] of [-1.25, 1.25, -0.88, 0.88].entries()) {
    const piece = box(root, i < 2 ? wood : red, x, 0, -0.85, 0.21, 1.62, 0.22);
    beams.push({ piece, x, wait: i * 0.085 });
  }
  const dustMat = halo(paint.wetEdge);
  const dust = particleArc(root, 14, dustMat, 0.145, new THREE.Vector3(0, 0.10, 0.52), 10);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.barn, (t) => {
    for (const { piece, x, wait } of beams) {
      const slide = ramp(t, wait, 0.51 + wait);
      piece.position.set(x * (1.5 - 0.48 * slide), 0.16 + 0.67 * slide + Math.sin(slide * Math.PI) * 0.5, -0.86);
      piece.rotation.z = Math.sign(x) * (1.44 - slide * 1.44);
      piece.scale.setScalar(Math.max(0.01, ramp(t, wait, wait + 0.13) * (1 - ramp(t, 0.68, 0.91))));
    }
    if (t >= 0.48 && !committed) {
      const drop = phase(t, 0.48, 0.94);
      model.visible = true;
      model.position.y = y + (1 - drop * drop) * 1.40;
      model.scale.set(scale.x, scale.y * mix(0.68, 1, drop), scale.z);
    }
    if (!committed && t >= 0.94) {
      committed = true;
      model.position.y = y;
      model.scale.copy(scale);
      settle();
      target.bounce = 0.74;
    }
    dustMat.opacity = 0.75 * (1 - ramp(t, 0.99, 1.42));
    dust(t - 0.88, 5.8);
  }, () => {
    model.position.y = y;
    model.scale.copy(scale);
    if (!committed) model.visible = initialVisibility;
  });
}

function boltSegment(group, mat, a, b, thickness) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const item = mesh(group, new THREE.CylinderGeometry(thickness * 0.25, thickness, direction.length(), 6), mat, 0, 0, 0);
  item.position.copy(a).lerp(b, 0.5);
  item.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  item.renderOrder = 11;
}

function lightning(scene, target, settle) {
  const root = new THREE.Group();
  const point = under(target.slot, target.barn.roofHit, new THREE.Vector3(0, 2.62, -0.28));
  const storm = cloud(root, paint.thunder, point.x, point.y + 3.45, point.z - 0.2, 2.32, 7);
  const bolt = new THREE.Group();
  root.add(bolt);
  const core = halo(0xfff8d1), corona = halo(0xb3c7ff);
  core.depthTest = false;
  corona.depthTest = false;
  const points = [point.clone().add(new THREE.Vector3(0.30, 3.12, 0.1))];
  for (let i = 1; i < 6; i++) {
    const p = points[0].clone().lerp(point, i / 6);
    p.x += (rand(i + 1) - 0.5) * 0.82;
    p.z += (rand(i + 22) - 0.5) * 0.50;
    points.push(p);
  }
  points.push(point);
  for (let i = 1; i < points.length; i++) {
    boltSegment(bolt, corona, points[i], points[i - 1], 0.13);
    boltSegment(bolt, core, points[i], points[i - 1], 0.055);
  }
  boltSegment(bolt, corona, points[2], points[2].clone().add(new THREE.Vector3(-0.4, -0.59, -0.11)), 0.032);
  boltSegment(bolt, core, points[4], points[4].clone().add(new THREE.Vector3(0.55, -0.46, -0.16)), 0.026);

  const burnLight = new THREE.PointLight(paint.ember, 0, 6, 2);
  burnLight.position.copy(point).add(new THREE.Vector3(0, 0.82, 0.27));
  root.add(burnLight);
  const emberMat = halo(paint.gold);
  const embers = particleArc(root, 22, emberMat, 0.095, point, 715, true);
  const ashMat = halo(0x583633);
  const ash = particleArc(root, 16, ashMat, 0.115, point.clone().multiplyScalar(0.62), 111);
  const flames = [];
  const outer = halo(0xce5039), middle = halo(paint.ember), inner = halo(paint.flame);
  const soot = clay(paint.smoke, { transparent: true, opacity: 0, depthWrite: false });
  const smoke = Array.from({ length: 12 }, (_, i) => oval(root, soot, 0, 0, 0, 0.30, 0.30, 0.30));
  const eaves = [[-0.92, -0.70], [0.95, -0.62], [-1.11, 0.02], [1.11, 0.07], [-0.94, 0.83], [0.97, 0.94], [-0.68, 1.12], [0.62, 1.16]];
  for (const [x, z] of eaves) {
    const plume = new THREE.Group();
    root.add(plume);
    oval(plume, outer, 0, 0.19, 0, 0.37, 0.66, 0.29);
    const tongue = mesh(plume, new THREE.ConeGeometry(0.30, 1.26, 9), middle, 0.03, 0.68, 0.015);
    tongue.rotation.z = -0.13;
    oval(plume, inner, 0, 0.22, 0.07, 0.19, 0.49, 0.16);
    flames.push({ plume, x, z });
  }
  const scar = mesh(root, new THREE.CircleGeometry(1, 32), ashMat, 0, 0.032, -0.3);
  scar.rotation.x = -Math.PI / 2;
  scar.scale.set(1.4, 1.32, 1);

  const model = target.barn.group;
  const position = model.position.clone(), scale = model.scale.clone(), rotation = model.rotation.clone();
  let committed = false, flinched = false;
  let checkedScorch = false, hasScorch = false;
  const resetModel = () => {
    if (hasScorch) target.barn.setScorched(false);
    model.position.copy(position);
    model.scale.copy(scale);
    model.rotation.copy(rotation);
  };
  run(scene, target.slot, root, ACTION_TIMING.lightning, (t) => {
    const stormAmount = ramp(t, 0, 0.36) * (1 - ramp(t, 1.5, 2.24));
    storm.mat.opacity = stormAmount * 0.98;
    storm.mass.position.y = point.y + 3.42 + (1 - stormAmount) * 0.6;
    const struck = ramp(t, 0.38, 0.43) * (1 - ramp(t, 0.56, 0.77));
    bolt.visible = struck > 0.01;
    core.opacity = struck;
    corona.opacity = struck * 0.66;
    const burn = ramp(t, 0.45, 0.74) * (1 - ramp(t, 1.75, 2.22));
    outer.opacity = burn * 0.86;
    middle.opacity = burn * 0.96;
    inner.opacity = burn * 0.92;
    burnLight.intensity = struck * 32 + burn * (12 + 1.2 * Math.sin(t * 19));
    emberMat.opacity = ramp(t, 0.44, 0.52) * (1 - ramp(t, 0.76, 1.36));
    embers(t - 0.45, 4.8);
    ash(t - 1.44, 6.2);
    ashMat.opacity = ramp(t, 1.42, 1.70) * (1 - ramp(t, 2.00, 2.33)) * 0.73;
    soot.opacity = 0.84 * ramp(t, 0.54, 0.91) * (1 - ramp(t, 1.87, 2.32));
    for (const [i, puff] of smoke.entries()) {
      const age = phase(t, 0.50 + i * 0.067, 1.65 + i * 0.067);
      puff.visible = age > 0;
      puff.position.set((rand(i + 51) - 0.5) * 1.52 + age * 0.55, point.y - 0.40 + age * 2.65, point.z + (rand(i + 57) - 0.5) * 1.46 - age * 0.41);
      puff.scale.setScalar(0.19 + age * 0.57);
    }
    if (!checkedScorch && t >= 0.55) {
      checkedScorch = true;
      hasScorch = target.barn.setScorched(true);
    }
    // The damaged branch asset stays standing. Smoke covers its removal when the play resolves.
    const collapse = ramp(t, 1.38, 1.92);
    for (const [i, { plume, x, z }] of flames.entries()) {
      plume.visible = burn > 0.02;
      plume.position.set(x, mix(point.y - 0.63, 0.09, collapse) + (i % 3) * 0.27, point.z + z);
      plume.scale.set(0.78 + burn * 0.40, (0.53 + 0.28 * Math.sin(t * 18 + i * 5)) * (0.50 + burn), 0.91);
      plume.rotation.z = Math.sin(t * 10 + i) * 0.20;
    }
    if (!flinched && t >= 0.43) { flinched = true; target.bounce = 1; }
    if (!committed) {
      if (hasScorch) {
        target.barn.setScorchOpacity(1 - ramp(t, 1.65, 1.93));
      } else {
        model.rotation.z = rotation.z + collapse * -0.27 + struck * 0.035;
        model.position.y = position.y - collapse * 0.29;
        model.scale.set(scale.x * mix(1, 0.82, collapse), scale.y * (1 - 0.88 * collapse), scale.z);
      }
      if (t >= 1.93) { committed = true; resetModel(); settle(); }
    }
  }, resetModel);
}

function rod(scene, target, settle) {
  const root = new THREE.Group();
  const tip = under(target.slot, target.barn.tip, new THREE.Vector3(0, 4.08, -0.23));
  const pole = new THREE.Group();
  root.add(pole);
  const iron = clay(paint.iron, { metalness: 0.51, roughness: 0.32 });
  const gold = clay(paint.gold, { metalness: 0.31, roughness: 0.33 });
  tube(pole, iron, 0, -0.64, 0, 0.052, 0.069, 1.25);
  tube(pole, gold, 0, -1.18, 0, 0.19, 0.22, 0.16);
  tube(pole, gold, 0, -0.10, 0, 0.009, 0.1, 0.2);
  const electric = halo(0xa7efff);
  const arcs = particleArc(root, 12, electric, 0.076, tip, 457, true);
  const wave = mesh(root, new THREE.TorusGeometry(0.36, 0.034, 8, 24), electric, tip.x, tip.y + 0.03, tip.z);
  wave.rotation.x = Math.PI / 2;
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.rod, (t) => {
    const insert = ramp(t, 0.17, 0.77);
    pole.position.copy(tip);
    pole.position.y += (1 - insert) * 1.92;
    pole.position.x += (insert - 1) * 1.06;
    pole.rotation.z = (1 - insert) * -1.22;
    pole.scale.setScalar(Math.max(0.01, ramp(t, 0.04, 0.24)));
    if (!committed && t >= 0.77) { committed = true; settle(); pole.visible = false; }
    const pulse = ramp(t, 0.74, 0.81) * (1 - ramp(t, 0.91, 1.28));
    electric.opacity = 0.96 * pulse;
    wave.scale.setScalar(0.24 + 1.52 * phase(t, 0.78, 1.29));
    arcs(t - 0.72, 7.2);
  });
}

function makeWorker(group, stylist = false) {
  const person = new THREE.Group();
  group.add(person);
  const shirt = clay(stylist ? paint.lilac : paint.teal);
  const apron = clay(stylist ? paint.white : 0x49586a);
  const shoe = clay(0x594036), skin = clay(0xf1be90), hair = clay(0x754632);
  const collar = clay(stylist ? paint.plum : paint.gold);
  const buttons = clay(stylist ? paint.gold : 0x516c90);
  oval(person, shirt, 0, 0.85, 0, 0.31, 0.38, 0.21);
  oval(person, apron, 0, 0.74, 0.14, 0.23, 0.31, 0.09);
  oval(person, collar, 0, 1.08, 0.073, 0.256, 0.085, 0.166);
  oval(person, skin, 0, 1.39, 0, 0.30, 0.30, 0.27);
  oval(person, skin, 0, 1.37, 0.26, 0.065, 0.064, 0.055);
  for (const side of [-1, 1]) {
    oval(person, hair, side * 0.108, 1.43, 0.243, 0.032, 0.041, 0.028);
    oval(person, buttons, side * 0.109, 0.91, 0.214, 0.03, 0.03, 0.03);
  }
  if (stylist) {
    oval(person, hair, 0, 1.52, -0.04, 0.32, 0.19, 0.27);
    oval(person, hair, 0.17, 1.67, -0.10, 0.18, 0.16, 0.19);
    const band = oval(person, collar, -0.03, 1.58, 0.104, 0.282, 0.047, 0.195);
    band.rotation.z = -0.28;
  } else {
    tube(person, collar, 0, 1.62, 0, 0.44, 0.45, 0.065);
    tube(person, collar, 0, 1.75, -0.022, 0.217, 0.25, 0.24);
    tube(person, hair, 0, 1.67, -0.022, 0.256, 0.264, 0.057);
  }
  const feet = [], arms = [];
  for (const side of [-1, 1]) {
    const foot = new THREE.Group();
    foot.position.set(side * 0.14, 0.42, 0);
    person.add(foot);
    oval(foot, apron, 0, -0.13, 0, 0.1, 0.23, 0.115);
    oval(foot, shoe, 0, -0.33, 0.069, 0.113, 0.110, 0.19);
    feet.push(foot);
    const arm = new THREE.Group();
    arm.position.set(side * 0.26, 0.99, 0);
    person.add(arm);
    oval(arm, shirt, side * 0.08, -0.13, 0.02, 0.108, 0.225, 0.105);
    oval(arm, skin, side * 0.12, -0.30, 0.05, 0.084, 0.09, 0.084);
    arms.push(arm);
  }
  return { person, arms, feet };
}

function stride(worker, t, effort) {
  const stride = Math.sin(t * 22) * 0.68 * effort;
  worker.feet[0].rotation.x = stride;
  worker.feet[1].rotation.x = -stride;
  worker.arms[0].rotation.x = -stride * 0.72;
  worker.arms[1].rotation.x = stride * 0.72;
  worker.person.position.y = Math.abs(Math.sin(t * 22)) * effort * 0.11;
}

function farmer(scene, target, settle) {
  const root = new THREE.Group();
  const worker = makeWorker(root);
  const brush = new THREE.Group();
  root.add(brush);
  const wood = clay(paint.oak), bristles = clay(0xf0c680);
  tube(brush, wood, 0.35, 0.04, 0, 0.048, 0.048, 0.57).rotation.z = Math.PI / 2;
  box(brush, wood, -0.12, 0, 0, 0.55, 0.12, 0.35);
  for (let i = 0; i < 6; i++) box(brush, bristles, -0.34 + i * 0.089, -0.12, 0, 0.075, 0.19, 0.31);
  const latherMat = halo(0xfff9ee);
  const bubbles = particleArc(root, 24, latherMat, 0.098, new THREE.Vector3(0.28, 1.27, 1.54), 61);
  const puddle = pool(root, paint.water, paint.white, 0.84);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.farmer, (t) => {
    const enter = ramp(t, 0, 0.31), leave = ramp(t, 1.12, 1.57);
    const movement = 1 - enter + leave;
    const scrub = Math.sin((t - 0.32) * 29);
    const scrubbing = ramp(t, 0.26, 0.38) * (1 - ramp(t, 1.02, 1.16));
    worker.person.position.set(1.35 + movement * 1.05, 0, 1.36 + movement * 0.19);
    worker.person.rotation.y = mix(-1.05, 1.14, leave);
    worker.person.scale.setScalar(Math.max(0.01, ramp(t, 0, 0.18) * (1 - ramp(t, 1.41, 1.60))));
    stride(worker, t, movement);
    worker.arms[0].rotation.z = -scrubbing * (1.25 + scrub * 0.34);
    brush.position.set(0.79 + movement * 1.12 + scrub * scrubbing * 0.29, 1.07 + scrubbing * 0.35, 1.30 + movement * 0.19);
    brush.rotation.set(0.04, -0.29, scrubbing * scrub * 0.36);
    brush.scale.copy(worker.person.scale);
    target.pig.setDirty(1 - ramp(t, 0.35, 1.12));
    target.pig.setWet?.(scrubbing * 0.83);
    puddle(ramp(t, 0.35, 1.07), 0.58 * ramp(t, 0.35, 0.5) * (1 - ramp(t, 1.22, 1.60)), t);
    bubbles(t - 0.28, 3.4);
    latherMat.opacity = 0.96 * ramp(t, 0.28, 0.41) * (1 - ramp(t, 0.90, 1.49));
    if (!committed && t >= 1.12) { committed = true; settle(); target.bounce = 0.64; }
  }, () => target.pig.setWet?.(0));
}

function lock(scene, target, settle) {
  const root = new THREE.Group();
  const point = under(target.slot, target.barn.fenceFront, new THREE.Vector3(0, 0.94, 1.08));
  const timber = clay(paint.timber), metal = clay(paint.iron, { metalness: 0.58 });
  const planks = [-1, 1].map((side) => {
    const plank = box(root, timber, 0, 0, 0, 2.34, 0.17, 0.12);
    for (const x of [-0.80, 0.81]) tube(plank, metal, x, 0, 0.063, 0.031, 0.031, 0.023).rotation.x = Math.PI / 2;
    return { plank, side };
  });
  const hammer = new THREE.Group();
  root.add(hammer);
  const handle = tube(hammer, clay(paint.oak), 0, -0.27, 0, 0.054, 0.065, 0.68);
  handle.rotation.z = -0.08;
  box(hammer, metal, 0, 0.09, 0, 0.52, 0.25, 0.28);
  box(hammer, metal, -0.26, 0.09, 0, 0.13, 0.30, 0.31);
  const flecksMat = halo(paint.gold);
  const flecks = particleArc(root, 15, flecksMat, 0.071, point.clone().add(new THREE.Vector3(0.67, 0.32, 0.29)), 918, true);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.lock, (t) => {
    const enter = ramp(t, 0.03, 0.43);
    for (const { plank, side } of planks) {
      plank.position.copy(point);
      plank.position.x += side * (1 - enter) * 1.48;
      plank.position.z += (1 - enter) * 0.54;
      plank.position.y += side * 0.16;
      plank.rotation.z = side * (1 - enter) * 0.96;
      plank.scale.setScalar(Math.max(0.01, ramp(t, 0.02, 0.25)));
    }
    const strikeA = Math.exp(-((t - 0.49) ** 2) / 0.0028);
    const strikeB = Math.exp(-((t - 0.76) ** 2) / 0.0028);
    const strike = Math.max(strikeA, strikeB);
    hammer.position.set(point.x + mix(0.79, -0.72, ramp(t, 0.54, 0.69)), point.y + 0.88 - strike * 0.49, point.z + 0.20 + (1 - strike) * 0.41);
    hammer.rotation.x = -0.98 + strike * 0.97;
    hammer.rotation.z = -0.27 - strike * 0.30;
    hammer.scale.setScalar(Math.max(0.01, ramp(t, 0.10, 0.31) * (1 - ramp(t, 0.87, 1.17))));
    flecks(t - 0.42, 7);
    flecksMat.opacity = 0.95 * ramp(t, 0.43, 0.50) * (1 - ramp(t, 0.84, 1.24));
    if (!committed && t >= 0.84) {
      committed = true;
      settle();
      for (const { plank } of planks) plank.visible = false;
    }
  });
}

function setupCart(group) {
  const cart = new THREE.Group();
  group.add(cart);
  const wood = clay(paint.oak), pink = clay(paint.lilac), gilt = clay(paint.gold);
  const mirror = clay(0xc8eff5, { metalness: 0.38, roughness: 0.25 });
  const bottle = clay(paint.poppy), cream = clay(paint.white);
  box(cart, pink, 0, 0.33, 0, 0.78, 0.42, 0.49);
  box(cart, gilt, 0, 0.58, 0, 0.87, 0.075, 0.56);
  box(cart, gilt, 0, 0.33, 0.26, 0.19, 0.047, 0.04);
  const wheels = [-0.29, 0.29].map((x) => {
    const wheel = new THREE.Group();
    cart.add(wheel);
    wheel.position.set(x, 0.14, 0.24);
    tube(wheel, wood, 0, 0, 0, 0.155, 0.155, 0.09).rotation.x = Math.PI / 2;
    tube(wheel, gilt, 0, 0, 0.053, 0.069, 0.069, 0.021).rotation.x = Math.PI / 2;
    return wheel;
  });
  oval(cart, gilt, 0, 0.95, 0.082, 0.23, 0.28, 0.047).rotation.z = -0.21;
  oval(cart, mirror, 0, 0.95, 0.117, 0.177, 0.225, 0.020).rotation.z = -0.21;
  tube(cart, bottle, 0.30, 0.70, 0.12, 0.056, 0.074, 0.21);
  tube(cart, gilt, 0.30, 0.817, 0.12, 0.052, 0.053, 0.045);
  tube(cart, cream, -0.28, 0.67, 0.12, 0.08, 0.081, 0.13);
  return { cart, wheels };
}

function pretty(scene, target, settle) {
  const root = new THREE.Group();
  const stylist = makeWorker(root, true);
  const { cart, wheels } = setupCart(root);
  const veil = clay(paint.white, { transparent: true, opacity: 0, depthWrite: false });
  const mist = Array.from({ length: 18 }, (_, i) => oval(root, veil, 0, 0, 0, 0.4, 0.4, 0.4));
  const starMat = halo(paint.gold);
  const starGeometry = new THREE.OctahedronGeometry(0.14);
  const stars = Array.from({ length: 14 }, () => mesh(root, starGeometry, starMat, 0, 0, 0));
  const brush = new THREE.Group();
  root.add(brush);
  tube(brush, clay(paint.plum), 0, 0.04, 0, 0.048, 0.048, 0.43).rotation.z = Math.PI / 2;
  oval(brush, clay(paint.poppy), 0.29, 0.04, 0, 0.16, 0.1, 0.14);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.pretty, (t) => {
    const enter = ramp(t, 0.06, 0.58), leave = ramp(t, 1.33, 1.95), travel = 1 - enter + leave;
    stylist.person.position.set(-1.26 - travel * 1.04, 0, 1.52 + travel * 0.24);
    stylist.person.rotation.y = mix(0.98, -1.54, leave);
    const characterScale = Math.max(0.01, ramp(t, 0, 0.21) * (1 - ramp(t, 1.74, 1.95)));
    stylist.person.scale.setScalar(characterScale);
    stride(stylist, t, travel);
    const handling = ramp(t, 0.54, 0.64) * (1 - ramp(t, 1.28, 1.46));
    stylist.arms[1].rotation.z = handling * (1.20 + Math.sin(t * 21) * 0.35);
    brush.scale.setScalar(characterScale);
    brush.position.set(-0.87 - travel * 0.94 + handling * 0.44, 0.97 + handling * 0.74, 1.57 + travel * 0.24);
    brush.rotation.z = Math.sin(t * 24) * handling * 0.42;
    cart.position.set(-1.83 - travel * 1.11, 0, 1.69 + travel * 0.54);
    cart.rotation.y = -0.31;
    cart.scale.setScalar(characterScale);
    for (const wheel of wheels) wheel.rotation.z = travel * 9.6;
    const z = target.pig.group.position.z + 0.25;
    const fog = ramp(t, 0.60, 0.96) * (1 - ramp(t, 1.10, 1.48));
    veil.opacity = fog * 0.97;
    for (const [i, puff] of mist.entries()) {
      const a = i * 2.39996 + t * 2.05;
      const r = 0.49 + rand(i + 2) * 0.49 + (1 - fog) * 0.41;
      const h = 0.54 + (i % 5) * 0.44;
      puff.position.set(Math.cos(a) * r, h + (1 - fog) * 0.24, z + Math.sin(a) * r);
      puff.scale.setScalar((0.44 + rand(i + 90) * 0.33) * (fog * 0.85 + 0.39));
      puff.visible = fog > 0.006;
    }
    starMat.opacity = ramp(t, 0.91, 1.24) * (1 - ramp(t, 1.53, 1.92));
    for (const [i, star] of stars.entries()) {
      const a = i * 2.39996 - t * 2.4;
      const wave = phase(t, 0.86 + rand(i + 52) * 0.18, 1.92);
      const orbit = 0.66 + wave * 1.01;
      star.position.set(Math.sin(a) * orbit, 0.66 + (i % 3) * 0.52 + wave * 0.94, z + Math.cos(a) * orbit);
      star.rotation.set(a, t * 5, a);
      star.scale.setScalar(Math.max(0.01, Math.sin(wave * Math.PI) * (0.55 + rand(i) * 0.93)));
    }
    if (!committed && t >= 1.03) { committed = true; settle(); target.bounce = 1; }
  });
}

function escape(scene, target, settle) {
  const root = new THREE.Group();
  const costume = new THREE.Group();
  root.add(costume);
  const rim = clay(paint.gold, { metalness: 0.32 }), ribbon = clay(paint.lilac);
  tube(costume, rim, 0, 0, 0, 0.26, 0.25, 0.15);
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4;
    tube(costume, rim, Math.cos(a) * 0.21, 0.17, Math.sin(a) * 0.21, 0.013, 0.08, 0.23, 6);
  }
  const skirt = tube(costume, ribbon, 0, -0.56, 0, 0.38, 0.61, 0.48, 12);
  skirt.rotation.z = 0.28;
  const streamMat = halo(paint.lilac);
  const stream = particleArc(root, 16, streamMat, 0.083, new THREE.Vector3(0.18, 1.19, 0.91), 467, true);
  const dust = cloud(root, paint.white, 0, 0.53, 0.79, 1.34, 5);
  let committed = false;
  run(scene, target.slot, root, ACTION_TIMING.escape, (t) => {
    const dash = phase(t, 0.33, 1.22);
    costume.position.set(dash * 3.08, 1.88 + Math.sin(dash * Math.PI * 1.85) * 0.38 + dash * 0.48, 0.88 + dash * 0.76);
    costume.rotation.set(dash * 7, dash * 5.7, -dash * 1.31);
    costume.scale.setScalar(Math.max(0.01, ramp(t, 0.29, 0.45) * (1 - ramp(t, 0.86, 1.22))));
    stream(t - 0.29, 5.8);
    streamMat.opacity = ramp(t, 0.30, 0.53) * (1 - ramp(t, 0.72, 1.22));
    const puff = ramp(t, 0.30, 0.46) * (1 - ramp(t, 0.52, 1.12));
    dust.mat.opacity = puff * 0.76;
    dust.mass.scale.setScalar(0.34 + t * 0.64);
    dust.mass.position.x = dash * 1.03;
    if (!committed && t >= 0.42) {
      committed = true;
      settle();
      target.hop = 0.96;
    }
  });
}

function buildLuckyBird(parent, perched = false) {
  const air = new THREE.Group();
  air.name = 'Lucky bird';
  parent.add(air);
  const feathers = clay(0x46578a), wing = clay(0x343d70), belly = clay(0xffe9c7);
  const beak = clay(0xeb902f), leaf = clay(0x75a731), stem = clay(0x496d2c), dark = clay(0x34262c);
  oval(air, feathers, 0, 0, 0, 0.52, 0.37, 0.33);
  oval(air, belly, 0.15, -0.11, 0, 0.39, 0.27, 0.31);
  oval(air, feathers, 0.36, 0.24, 0, 0.32, 0.31, 0.29);
  tube(air, beak, 0.68, 0.17, 0, 0.012, 0.105, 0.29, 12).rotation.z = -Math.PI / 2;
  for (const side of [-1, 1]) {
    oval(air, belly, 0.48, 0.28, side * 0.219, 0.12, 0.136, 0.074);
    oval(air, dark, 0.525, 0.283, side * 0.273, 0.052, 0.075, 0.035);
    oval(air, belly, 0.538, 0.32, side * 0.296, 0.014, 0.017, 0.010);
    oval(air, beak, 0.08, -0.329, side * 0.149, 0.13, 0.07, 0.062);
    for (let i = 0; i < 3; i++) {
      const plume = oval(air, wing, -0.53 - i * 0.036, 0.027 + i * 0.024, side * (0.04 + i * 0.052), 0.31, 0.06, 0.062);
      plume.rotation.y = side * (0.19 + i * 0.09);
    }
  }
  for (let i = 0; i < 3; i++) {
    oval(air, wing, 0.21 + i * 0.034, 0.49, (i - 1) * 0.072, 0.124, 0.042, 0.033).rotation.z = 0.36 + i * 0.16;
  }
  const clover = new THREE.Group();
  clover.position.set(0.806, 0.137, 0.01);
  clover.rotation.set(-0.1, -0.21, -0.24);
  air.add(clover);
  tube(clover, stem, 0.108, -0.037, 0, 0.019, 0.021, 0.232).rotation.z = -Math.PI * 0.60;
  const leaves = new THREE.Group();
  leaves.position.set(0.21, -0.072, 0);
  clover.add(leaves);
  for (let i = 0; i < 4; i++) {
    const petal = new THREE.Group();
    petal.rotation.z = Math.PI * (0.18 + i * 0.5);
    leaves.add(petal);
    oval(petal, leaf, 0.093, -0.032, 0, 0.101, 0.057, 0.035).rotation.z = -0.3;
    oval(petal, leaf, 0.093, 0.032, 0, 0.101, 0.057, 0.035).rotation.z = 0.3;
  }
  const wings = [-1, 1].map((side) => {
    const panel = new THREE.Group();
    air.add(panel);
    panel.position.z = side * 0.23;
    if (perched) panel.rotation.x = side * 1.13;
    oval(panel, wing, -0.13, 0.015, side * 0.29, 0.35, 0.105, 0.44).rotation.y = side * 0.22;
    for (let i = 0; i < 3; i++) oval(panel, feathers, -0.29 - i * 0.047, -0.02, side * (0.29 + i * 0.09), 0.23, 0.06, 0.115);
    return { panel, side };
  });
  return { air, wings };
}

export function buildFarmAccents(board) {
  const wood = clay(0xb5804f), edge = clay(0x925837);
  const addFence = (x, z) => {
    const fence = new THREE.Group();
    fence.position.set(x, 0.02, z);
    board.add(fence);
    for (const offset of [-0.78, 0.78]) box(fence, edge, offset, 0.52, 0, 0.17, 1.04, 0.18);
    for (const y of [0.39, 0.75]) box(fence, wood, 0, y, 0.02, 1.59, 0.134, 0.12);
    return fence;
  };
  const lumber = addFence(-10.7, -9.8);
  lumber.rotation.y = -0.38;
  for (let i = 0; i < 3; i++) {
    box(lumber, i === 1 ? edge : wood, -0.42 + i * 0.06, 0.08 + i * 0.13, 0.57, 1.56, 0.126, 0.36).rotation.y = i * 0.10;
  }

  const perch = addFence(10.5, -10.1);
  perch.rotation.y = 0.32;
  const { air: bird } = buildLuckyBird(perch, true);
  bird.scale.setScalar(0.76);
  bird.position.set(-0.67, 1.33, 0.08);
  bird.rotation.y = -0.38;

  const washStation = new THREE.Group();
  const dressingStation = new THREE.Group();
  board.add(washStation, dressingStation);
  const { person: cleaner } = makeWorker(washStation);
  cleaner.position.y = 0.03;
  cleaner.rotation.y = 0.44;
  cleaner.scale.setScalar(0.92);
  const bucket = new THREE.Group();
  bucket.position.set(0.91, 0.03, 0.35);
  washStation.add(bucket);
  tube(bucket, wood, 0, 0.22, 0, 0.28, 0.21, 0.41);
  tube(bucket, edge, 0, 0.396, 0, 0.289, 0.283, 0.053);
  tube(bucket, clay(0x6b9d9d), 0, 0.423, 0, 0.237, 0.237, 0.011);
  box(bucket, clay(0xddbc80), 0.42, 0.048, 0.12, 0.31, 0.09, 0.20);
  box(bucket, wood, 0.42, 0.113, 0.12, 0.33, 0.069, 0.22);

  const { person: stylist } = makeWorker(dressingStation, true);
  stylist.position.y = 0.03;
  stylist.rotation.y = -0.57;
  stylist.scale.copy(cleaner.scale);
  const caseGroup = new THREE.Group();
  caseGroup.position.set(-0.94, 0.03, 0.34);
  caseGroup.rotation.y = -0.45;
  dressingStation.add(caseGroup);
  box(caseGroup, wood, 0, 0.16, 0, 0.76, 0.32, 0.49);
  box(caseGroup, edge, 0, 0.51, -0.23, 0.76, 0.48, 0.094).rotation.x = -0.2;
  box(caseGroup, clay(0xb29ac9), 0, 0.52, -0.16, 0.65, 0.37, 0.049).rotation.x = -0.2;
  box(caseGroup, clay(0xe0a850), 0, 0.23, 0.253, 0.105, 0.073, 0.031);
  const fabric = clay(0xb28cca);
  oval(caseGroup, fabric, 0.135, 0.321, 0.046, 0.177, 0.067, 0.13);
  box(caseGroup, clay(0xffd8dc), -0.17, 0.341, 0.028, 0.095, 0.052, 0.29).rotation.y = -0.36;
  for (const x of [-0.061, 0.061]) {
    oval(caseGroup, clay(0xd291ae), x, 0.544, -0.119, 0.067, 0.038, 0.024).rotation.z = x * 8;
  }
  return (stacked) => {
    lumber.position.set(stacked ? -6.4 : -10.7, 0.02, stacked ? -12.3 : -9.8);
    perch.position.set(stacked ? 6.25 : 10.5, 0.02, stacked ? -12.3 : -10.1);
    washStation.position.set(stacked ? -6.65 : -10.35, 0, stacked ? 8.9 : 8.45);
    dressingStation.position.set(stacked ? 6.65 : 10.22, 0, stacked ? 8.9 : 8.45);
    for (const accent of [lumber, perch, washStation, dressingStation]) accent.scale.setScalar(stacked ? 0.82 : 1);
  };
}

function luckybird(scene, farm) {
  const root = new THREE.Group();
  const { air, wings } = buildLuckyBird(root);
  const sparkleMat = halo(paint.gold);
  const sparkleGeo = new THREE.OctahedronGeometry(0.11);
  const glints = Array.from({ length: 21 }, () => mesh(root, sparkleGeo, sparkleMat, 0, 0, 0));
  const flight = (k) => new THREE.Vector3(mix(-6, 6, k), 3.56 + Math.sin(k * Math.PI) * 0.87, -0.35 + Math.sin(k * Math.PI) * 1.37);
  const parent = farm?.group || scene.scene;
  run(scene, parent, root, ACTION_TIMING.luckybird, (t) => {
    const k = phase(t, 0, ACTION_TIMING.luckybird);
    air.position.copy(flight(k));
    air.rotation.set(0.13 * Math.sin(k * 7), -0.25 * Math.sin(k * Math.PI * 2), Math.cos(k * Math.PI) * 0.23);
    air.scale.setScalar(Math.max(0.01, 1.28 * ramp(t, 0, 0.22) * (1 - ramp(t, 1.43, 1.74))));
    for (const { panel, side } of wings) panel.rotation.x = side * Math.sin(t * 25) * 0.88;
    sparkleMat.opacity = 0.91 * ramp(t, 0.19, 0.30) * (1 - ramp(t, 1.46, 1.73));
    for (const [i, glint] of glints.entries()) {
      const born = i * 0.06 + 0.19, elapsed = t - born;
      glint.visible = elapsed >= 0 && elapsed <= 0.49;
      glint.position.copy(flight(phase(born, 0, ACTION_TIMING.luckybird)));
      glint.position.y -= 0.33 + elapsed * 2.1;
      glint.position.z += (rand(i + 112) - 0.5) * 1.02;
      glint.rotation.set(elapsed * 5, elapsed * 8, elapsed * 7);
      glint.scale.setScalar(Math.max(0.01, 1 - elapsed / 0.49));
    }
  });
}

const focusedEffects = Object.freeze({ mud, barn, lightning, rod, farmer, lock, pretty, escape });

export function playFarmAction(scene, event, { target, cleaned = [], farm, settle }) {
  if (event.card === 'rain') rain(scene, cleaned, settle);
  else if (event.card === 'luckybird') luckybird(scene, farm);
  else if (target && focusedEffects[event.card]) focusedEffects[event.card](scene, target, settle);
  else settle();
}
