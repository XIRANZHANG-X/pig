import * as THREE from 'three';
import { buildFarmAccents } from './farm-effects.js';

const palette = {
  field: 0x749356, meadow: 0x91ad60, grassLight: 0xa7bb70, moss: 0x617a4c,
  clay: 0xca9665, soil: 0x9c684b, soilDark: 0x784e3c, sand: 0xdcb986,
  path: 0xe6c89c, pathEdge: 0xb89d6b, cream: 0xffe4b7, snow: 0xfff5e7,
  wood: 0xbd8052, endGrain: 0xd9a475, woodDark: 0x835238, ink: 0x48323b,
  amber: 0xe6b75c, brass: 0xe9b554, steel: 0xbad6cf, rust: 0x9b4d40,
  roof: 0xbf6652, roofLight: 0xd9886b, roofDark: 0x9f4f44, roofCap: 0xe9a77f,
  water: 0x719f92, waterDark: 0x537d75, waterLight: 0xb6d2a7,
  pebbles: [0xc6b496, 0xa8a28a, 0xdac6a4],
  leaves: [0x62834a, 0x7b9651, 0x93aa58, 0xabb965],
  accents: [0x387976, 0xaa6952, 0x947b9b, 0x819b5c],
  pig: 0xf9a488, innerEar: 0xe47b67, nose: 0xe88773,
  mud: 0x815133, mudLight: 0xa66f4c, hoof: 0x905643, nostril: 0x70352d,
  berry: 0xaa467d, rose: 0xd96296, rosePale: 0xf5b5ce, violet: 0x9874a7,
};

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitSphere = new THREE.SphereGeometry(1, 18, 12);
const roundSphere = new THREE.SphereGeometry(1, 26, 16);
const unitPeg = new THREE.CylinderGeometry(1, 1, 1, 12);
const unitDisc = new THREE.CircleGeometry(1, 32);
const up = new THREE.Vector3(0, 1, 0);
const staticMaterials = new Map();
for (const geometry of [unitBox, unitSphere, roundSphere, unitPeg, unitDisc]) {
  geometry.userData.farmShared = true;
}

function paint(color, properties = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88, ...properties });
}

function matte(color) {
  if (!staticMaterials.has(color)) {
    const material = paint(color);
    material.userData.farmShared = true;
    staticMaterials.set(color, material);
  }
  return staticMaterials.get(color);
}

function mesh(parent, geometry, material, x, y, z, sx = 1, sy = 1, sz = 1, shadow = true) {
  const object = new THREE.Mesh(geometry, typeof material === 'number' ? matte(material) : material);
  object.position.set(x, y, z);
  object.scale.set(sx, sy, sz);
  object.castShadow = shadow;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

function box(parent, material, x, y, z, sx, sy, sz, shadow) {
  return mesh(parent, unitBox, material, x, y, z, sx, sy, sz, shadow);
}

function ellipsoid(parent, material, x, y, z, sx, sy, sz, shadow) {
  return mesh(parent, unitSphere, material, x, y, z, sx, sy, sz, shadow);
}

function pegsBetween(parent, material, from, to, radius) {
  const start = new THREE.Vector3(...from);
  const direction = new THREE.Vector3(...to).sub(start);
  const middle = start.addScaledVector(direction, 0.5);
  const object = mesh(parent, unitPeg, material, middle.x, middle.y, middle.z, radius, direction.length(), radius);
  object.quaternion.setFromUnitVectors(up, direction.normalize());
  return object;
}

function disc(parent, material, x, y, z, rx, rz) {
  const object = mesh(parent, unitDisc, material, x, y, z, rx, rz, 1, false);
  object.rotation.x = -Math.PI / 2;
  return object;
}

function batchRepeatedMeshes(parent) {
  const byAppearance = new Map();
  for (const child of parent.children) {
    if (!child.isMesh || child.isInstancedMesh || Array.isArray(child.material) || !child.visible) continue;
    if (child.scale.x < 0 || child.scale.y < 0 || child.scale.z < 0) continue;
    const key = `${child.geometry.id}:${child.material.id}:${child.castShadow}:${child.receiveShadow}`;
    if (!byAppearance.has(key)) byAppearance.set(key, []);
    byAppearance.get(key).push(child);
  }
  for (const meshes of byAppearance.values()) {
    if (meshes.length < 3) continue;
    const first = meshes[0];
    const batch = new THREE.InstancedMesh(first.geometry, first.material, meshes.length);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    for (const [i, child] of meshes.entries()) {
      child.updateMatrix();
      batch.setMatrixAt(i, child.matrix);
      parent.remove(child);
    }
    parent.add(batch);
  }
}

function slab(parent, width, depth, round, height, bottom, materials, bevel = 0.05) {
  const a = width / 2 - round;
  const b = depth / 2 - round;
  const shape = new THREE.Shape();
  shape.moveTo(-a, -b - round);
  shape.lineTo(a, -b - round);
  shape.quadraticCurveTo(a + round, -b - round, a + round, -b);
  shape.lineTo(a + round, b);
  shape.quadraticCurveTo(a + round, b + round, a, b + round);
  shape.lineTo(-a, b + round);
  shape.quadraticCurveTo(-a - round, b + round, -a - round, b);
  shape.lineTo(-a - round, -b);
  shape.quadraticCurveTo(-a - round, -b - round, -a, -b - round);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height, bevelEnabled: bevel > 0, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 2, curveSegments: 8,
  });
  const object = mesh(parent, geometry, materials.map((color) => matte(color)), 0, bottom, 0);
  object.rotation.x = -Math.PI / 2;
  return object;
}

function seededRandom(seed) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

function scatteredStone(parent, x, y, z, scale, angle, shade) {
  const stone = ellipsoid(parent, shade, x, y, z, scale, scale * 0.34, scale * 0.69, false);
  stone.rotation.y = angle;
  return stone;
}

function pond(parent) {
  disc(parent, palette.pathEdge, 0.1, 0.012, 0.2, 2.57, 1.67);
  disc(parent, palette.waterDark, 0.06, 0.014, 0.16, 2.4, 1.54);
  disc(parent, palette.water, 0.02, 0.016, 0.08, 2.27, 1.43);
  const ripples = [[0.52, 0.28, 0.68], [-0.86, -0.3, 0.43], [0.02, -0.61, 0.24]];
  for (const [x, z, radius] of ripples) {
    const ripple = mesh(parent, new THREE.RingGeometry(radius * 0.92, radius, 24, 1, 0.12, Math.PI * 1.3), palette.waterLight, x, 0.021, z, 1, 0.47, 1, false);
    ripple.rotation.x = -Math.PI / 2;
  }
  for (let i = 0; i < 9; i++) {
    const a = (i * 1.96) % (Math.PI * 2);
    scatteredStone(parent, Math.cos(a) * 2.52, 0.055, 0.17 + Math.sin(a) * 1.57, 0.14 + (i % 3) * 0.07, a, palette.pebbles[i % 3]);
  }
  disc(parent, palette.leaves[1], -1.42, 0.025, 0.56, 0.21, 0.17);
  disc(parent, palette.leaves[2], -1.15, 0.025, 0.72, 0.15, 0.12);
  ellipsoid(parent, palette.rosePale, -1.41, 0.07, 0.56, 0.09, 0.075, 0.09, false);
}

function rimFlowers(parent) {
  const clusters = [[-8.1, -12.4], [6.8, -12.3], [13.5, -6.8], [14.2, 3.8],
    [8.4, 12.6], [-7.1, 12.7], [-13.3, 6.2], [-13.6, -3.4]];
  for (const [i, [x, z]] of clusters.entries()) {
    for (const offset of [-0.3, 0, 0.25]) {
      ellipsoid(parent, palette.leaves[(i + 1) % 4], x + offset, 0.11, z, 0.26, 0.24, 0.29);
      const flowerX = x + offset * 2.4;
      for (let j = 0; j < 5; j++) {
        const angle = j * Math.PI * 0.4;
        ellipsoid(parent, palette.snow, flowerX + 0.085 * Math.cos(angle), 0.086,
          z + 0.46 + 0.085 * Math.sin(angle), 0.067, 0.033, 0.067, false);
      }
      ellipsoid(parent, palette.amber, flowerX, 0.105, z + 0.46, 0.05, 0.035, 0.05, false);
    }
  }
}

export function buildBarnyard(scene) {
  const terrain = new THREE.Group();
  terrain.name = 'Farm diorama';
  const ground = disc(terrain, 0xb48560, 0, -1.1, 0, 90, 90);
  ground.receiveShadow = true;
  slab(terrain, 37, 37, 16.2, 0.55, -0.85, [palette.soil, palette.soilDark], 0.18);
  slab(terrain, 36.4, 36.4, 16, 0.24, -0.36, [palette.meadow, palette.soil], 0.12);
  disc(terrain, palette.pathEdge, 0, 0.005, -0.18, 14.55, 13.8);
  disc(terrain, palette.sand, 0, 0.007, -0.18, 14.1, 13.37);
  const rnd = seededRandom(412);
  for (let i = 0; i < 26; i++) {
    const angle = rnd() * Math.PI * 2;
    const r = 4.05 + rnd() * 9.2;
    const patch = disc(terrain, i % 2 ? palette.clay : palette.path, Math.cos(angle) * r, 0.009, Math.sin(angle) * r, 0.17 + rnd() * 0.29, 0.055 + rnd() * 0.12);
    patch.rotation.z = angle;
    if (i % 5 === 0) scatteredStone(terrain, patch.position.x + 0.09, 0.024, patch.position.z, 0.095, angle, palette.pebbles[i % 3]);
  }
  for (let j = 0; j < 13; j++) {
    const a = j * 0.52;
    const terr = 14.8 + rnd() * 0.75;
    const area = disc(terrain, j % 2 ? palette.grassLight : palette.field, Math.cos(a) * terr, 0.004, Math.sin(a) * terr, 0.65 + rnd() * 0.74, 0.34 + rnd() * 0.35);
    area.rotation.z = a;
  }
  pond(terrain);
  rimFlowers(terrain);
  const placeAccents = buildFarmAccents(terrain);
  batchRepeatedMeshes(terrain);
  scene.add(terrain);
  return { placeAccents };
}

export function buildPigTile(group, index) {
  slab(group, 3.05, 4.18, 0.53, 0.29, -0.37, [palette.soil, palette.soilDark], 0.06);
  slab(group, 2.98, 4.1, 0.5, 0.13, -0.20, [palette.meadow, palette.moss], 0.047);
  slab(group, 2.72, 3.82, 0.43, 0.026, -0.03, [palette.sand, palette.clay], 0);
  const mud = new THREE.Group();
  mud.name = 'Muddy tile';
  slab(mud, 2.65, 3.61, 0.53, 0.019, -0.004, [palette.mudLight, palette.mud], 0.006);
  const random = seededRandom(620 + index);
  for (let i = 0; i < 6; i++) {
    const x = (random() - 0.5) * 2.3;
    const z = (i % 2 ? -1 : 1) * (0.92 + random() * 0.63);
    ellipsoid(mud, i % 2 ? palette.mud : palette.mudLight, x, 0.016, z, 0.14 + random() * 0.16, 0.06, 0.11);
  }
  mud.visible = false;
  group.add(mud);
  const side = index % 2 ? -1 : 1;
  scatteredStone(group, side * 1.12, 0.03, 1.65, 0.10, index, palette.pebbles[index % 3]);
  for (const x of [side * 1.08, side * 1.21]) {
    ellipsoid(group, palette.grassLight, x, 0.08, -1.58, 0.062, 0.17, 0.078).rotation.z = x * 0.24;
  }
  return mud;
}

function curveTube(parent, points, radius, material, segments = 20) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geometry = new THREE.TubeGeometry(curve, segments, radius, 8, false);
  return mesh(parent, geometry, material, 0, 0, 0, 1, 1, 1, false);
}

const bodyShape = { center: [0, 1, -0.39], radii: [0.85, 0.83, 0.99] };
const headShape = { center: [0, 1.28, 0.49], radii: [0.72, 0.68, 0.72] };

function buildEar(parent, skin, floppy) {
  const ear = new THREE.Group();
  ear.position.set(floppy ? 0.49 : -0.43, 1.63, 0.48);
  ear.rotation.z = floppy ? -0.12 : 0.39;
  const centers = floppy
    ? [[0, 0, 0], [0.14, 0.38, 0.08], [0.30, 0.34, 0.31], [0.45, 0.04, 0.45], [0.45, -0.18, 0.49]]
    : [[0, 0, 0], [-0.01, 0.30, 0.01], [-0.05, 0.58, 0.08], [-0.02, 0.79, 0.15], [0.02, 0.86, 0.23]];
  const axis = new THREE.CatmullRomCurve3(centers.map((p) => new THREE.Vector3(...p)));
  const across = new THREE.Vector3(1, 0, 0);
  const sample = (t, angle, lift = 0) => {
    const center = axis.getPoint(t);
    const tangent = axis.getTangent(t);
    const normal = across.clone().cross(tangent).normalize();
    const side = tangent.cross(normal).normalize();
    const taper = Math.max(0.001, Math.sqrt(1 - t * t));
    return center.addScaledVector(side, Math.cos(angle) * (0.26 * taper + lift))
      .addScaledVector(normal, Math.sin(angle) * (0.115 * taper + lift));
  };
  const positions = [], indices = [], colors = [];
  const inner = new THREE.Color(palette.innerEar), outer = new THREE.Color(palette.pig);
  const rows = 24, sections = 24;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    for (let col = 0; col <= sections; col++) {
      const angle = col / sections * Math.PI * 2;
      positions.push(...sample(t, angle));
      const blend = Math.max(0, Math.sin(angle)) ** 3 * Math.sin(t * Math.PI) * 0.9;
      const color = outer.clone().lerp(inner, blend);
      colors.push(color.r, color.g, color.b);
      if (row && col) {
        const k = row * (sections + 1) + col;
        indices.push(k - sections - 2, k - 1, k, k - sections - 2, k, k - sections - 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  mesh(ear, geometry, skin, 0, 0, 0);
  parent.add(ear);
  return { ear, sample };
}

function patchGeometry(parent, material, point) {
  const steps = 24, rings = 6;
  const vertices = [];
  const indices = [];
  for (let r = 0; r <= rings; r++) {
    for (let i = 0; i <= steps; i++) {
      const angle = i / steps * Math.PI * 2;
      const edge = 1 + 0.16 * Math.sin(angle * 3) + 0.11 * Math.cos(angle * 5);
      vertices.push(...point(angle, Math.max(0.001, r / rings) * edge));
      if (r && i) {
        const k = r * (steps + 1) + i;
        indices.push(k - steps - 2, k - 1, k, k - steps - 2, k, k - steps - 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(parent, geometry, material, 0, 0, 0, 1, 1, 1, false);
}

function mudPatch(parent, shape, direction, radius, material) {
  const center = new THREE.Vector3(...shape.center);
  const radii = new THREE.Vector3(...shape.radii);
  const normal = new THREE.Vector3(...direction).normalize();
  const tangent = new THREE.Vector3(0, 0, 1).cross(normal).normalize();
  const across = normal.clone().cross(tangent).normalize();
  patchGeometry(parent, material, (angle, distance) => normal.clone()
    .addScaledVector(tangent, radius * distance * Math.cos(angle))
    .addScaledVector(across, radius * distance * Math.sin(angle)).normalize()
    .multiplyScalar(1.01).multiply(radii).add(center));
}

export function buildPig() {
  const group = new THREE.Group();
  group.name = 'Pig';
  const skin = paint(palette.pig, { roughness: 0.72 });
  const earSkin = paint(0xffffff, { vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  const nose = paint(palette.nose, { roughness: 0.66 });
  const mud = paint(palette.mud, { transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const lightMud = paint(palette.mudLight, { transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const spots = new THREE.Group();
  const legs = [];
  mesh(group, roundSphere, skin, ...bodyShape.center, ...bodyShape.radii);
  mesh(group, roundSphere, skin, ...headShape.center, ...headShape.radii);
  ellipsoid(group, nose, 0, 1.22, 1.16, 0.443, 0.307, 0.263);
  for (const s of [-1, 1]) {
    const nostril = ellipsoid(group, palette.nostril, s * 0.152, 1.248, 1.401, 0.064, 0.092, 0.025, false);
    nostril.rotation.z = -s * 0.22;
    const eyeX = s * 0.282;
    const eye = ellipsoid(group, 0x4b2d27, eyeX, 1.529, 1.117, 0.082, 0.111, 0.047, false);
    eye.rotation.y = s * 0.31;
    ellipsoid(group, palette.snow, eyeX - 0.02, 1.564, 1.157, 0.019, 0.023, 0.013, false);
  }
  buildEar(group, earSkin, false);
  const { ear, sample } = buildEar(group, earSkin, true);
  const earMud = patchGeometry(ear, lightMud, (angle, distance) => sample(
    0.69 + distance * 0.074 * Math.cos(angle), 1.49 + distance * 0.43 * Math.sin(angle), 0.004));
  for (const x of [-0.44, 0.44]) for (const z of [-0.81, 0.29]) {
    const leg = { center: [x, 0.33, z], radii: [0.221, 0.36, 0.223] };
    mesh(group, roundSphere, skin, ...leg.center, ...leg.radii);
    legs.push(leg);
    ellipsoid(group, palette.hoof, x, 0.105, z + 0.025, 0.222, 0.111, 0.232);
    ellipsoid(group, 0x663f32, x, 0.071, z + 0.251, 0.016, 0.06, 0.016, false);
  }

  const tail = new THREE.Group();
  tail.position.set(0.02, 1.24, -1.29);
  curveTube(tail, [[0, 0, 0.06], [0.10, 0.12, -0.13], [0.27, 0.21, -0.21],
    [0.38, 0.12, -0.26], [0.34, -0.01, -0.29], [0.20, -0.05, -0.31],
    [0.15, 0.06, -0.33], [0.23, 0.117, -0.34]], 0.055, skin, 26);
  group.add(tail);

  const patches = [
    [bodyShape, [-0.83, 0.12, 0.48], 0.53], [bodyShape, [0.90, 0.05, 0.34], 0.59],
    [bodyShape, [0.12, 0.51, -0.88], 0.39], [bodyShape, [-0.78, 0.67, 0.17], 0.10],
    [bodyShape, [0.73, 0.67, 0.27], 0.09], [bodyShape, [0.93, 0.37, -0.41], 0.12],
    [headShape, [-0.80, -0.42, 0.45], 0.12], [headShape, [0.83, -0.44, 0.39], 0.15],
    [headShape, [0.74, -0.51, 0.60], 0.063], [legs[0], [-0.38, 0.12, 0.85], 0.56],
    [legs[3], [0.45, 0.12, 0.85], 0.51],
  ];
  patches.forEach(([shape, direction, radius], index) => mudPatch(spots, shape, direction, radius, index % 3 ? mud : lightMud));
  group.add(spots);
  batchRepeatedMeshes(group);
  const costume = buildPrettyKit();
  const umbrella = costume.getObjectByName('Parasol');
  costume.visible = false;
  group.add(costume);

  function setDirty(amount) {
    spots.visible = earMud.visible = amount > 0.002;
    mud.opacity = THREE.MathUtils.smoothstep(amount, 0.04, 0.78);
    lightMud.opacity = THREE.MathUtils.smoothstep(amount, 0.02, 0.68);
  }

  function setWet(wet) {
    skin.roughness = 0.72 - 0.41 * wet;
    earSkin.roughness = skin.roughness;
    nose.roughness = 0.66 - 0.31 * wet;
    mud.roughness = lightMud.roughness = 0.88 - 0.52 * wet;
  }

  setDirty(0);
  return {
    group, tail, setDirty, setWet,
    setAppearance(state) {
      costume.visible = Boolean(state.pretty);
      umbrella.visible = !state.barn;
      setDirty(state.dirty && !state.pretty ? 1 : 0);
    },
  };
}

export function buildBarn() {
  const group = new THREE.Group();
  group.name = 'Timber shelter';
  const structure = new THREE.Group();
  group.add(structure);
  structure.position.z = -0.14;
  const cornerX = 1.19;
  const halfDepth = 1.64;
  const cornerZ = 1.45;
  const height = 2.48;
  box(structure, palette.woodDark, 0, 1.22, -halfDepth, 2.38, 2.43, 0.13);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 0.294;
    box(structure, i % 3 ? palette.wood : palette.endGrain, x, 1.21, -halfDepth + 0.078, 0.273, 2.39, 0.054, false);
  }
  for (const s of [-1, 1]) {
    const x = s * cornerX;
    for (const z of [-cornerZ, cornerZ]) {
      box(structure, palette.woodDark, x, 1.235, z, 0.18, 2.47, 0.18);
      box(structure, palette.pebbles[0], x, 0.092, z, 0.24, 0.185, 0.24);
    }
    for (let i = 0; i < 7; i++) {
      const z = -1.43 + i * 0.23;
      box(structure, i % 2 ? palette.wood : palette.endGrain, x, 1.20, z, 0.108, 2.32, 0.22, false);
    }
    box(structure, palette.wood, x, 2.39, 0, 0.145, 0.16, 3.02);
    const brace = box(structure, palette.endGrain, s * 1.015, 2.24, cornerZ + 0.05, 0.46, 0.11, 0.14);
    brace.rotation.z = s * Math.PI / 4;
  }
  box(structure, palette.wood, 0, 0.025, 0, 2.23, 0.052, 3.23);
  const ridgeY = height + 0.61;
  const pitch = Math.atan2(ridgeY - height, 1.39);
  const slopeWidth = Math.hypot(1.39, ridgeY - height);
  for (const s of [-1, 1]) {
    const roof = new THREE.Group();
    roof.position.set(0.695 * s, (ridgeY + height) / 2, 0);
    roof.rotation.z = -s * pitch;
    box(roof, palette.roofDark, 0, -0.055, 0, slopeWidth + 0.09, 0.115, 3.64);
    for (let row = 0; row < 3; row++) {
      for (let j = 0; j < 5; j++) {
        const tint = [palette.roof, palette.roofLight, palette.roof, palette.roofDark][(row * 2 + j + (s > 0 ? 1 : 0)) % 4];
        const x = (row - 1) * (slopeWidth / 3);
        const z = (j - 2) * 0.72;
        box(roof, tint, x, 0.015 + (s * row) * 0.014, z, slopeWidth / 3 + 0.02, 0.09, 0.706, false);
      }
    }
    box(roof, palette.cream, 0, -0.054, 1.811, slopeWidth + 0.125, 0.119, 0.063);
    batchRepeatedMeshes(roof);
    structure.add(roof);
  }
  box(structure, palette.roofCap, 0, ridgeY + 0.055, 0, 0.16, 0.135, 3.72);

  const roofHit = new THREE.Object3D();
  roofHit.position.set(0, ridgeY + 0.11, 0.08);
  structure.add(roofHit);

  const rod = new THREE.Group();
  rod.position.set(0, ridgeY + 0.07, 0);
  rod.visible = false;
  structure.add(rod);
  const steel = paint(palette.steel, { metalness: 0.50, roughness: 0.34 });
  const brass = paint(palette.brass, { metalness: 0.45, roughness: 0.36 });
  mesh(rod, unitPeg, brass, 0, 0.064, 0, 0.165, 0.15, 0.165);
  pegsBetween(rod, steel, [0, 0.14, 0], [0, 1.235, 0], 0.056);
  mesh(rod, new THREE.ConeGeometry(0.115, 0.34, 8), brass, 0, 1.33, 0);
  ellipsoid(rod, brass, 0, 1.12, 0, 0.116, 0.078, 0.116);
  for (const s of [-1, 1]) pegsBetween(rod, brass, [0.29 * s, 0.05, 0.014], [0, 0.54, 0], 0.023);
  const tip = new THREE.Object3D();
  tip.position.y = 1.50;
  rod.add(tip);

  const planks = new THREE.Group();
  planks.position.set(0, 0.71, cornerZ + 0.13);
  planks.visible = false;
  for (const s of [-1, 1]) {
    box(planks, s > 0 ? palette.wood : palette.woodDark, 0, s * 0.16, 0, 2.34, 0.17, 0.12);
    for (const x of [-0.8, 0.8]) {
      ellipsoid(planks, steel, x, s * 0.16, 0.075, 0.056, 0.056, 0.041, false);
    }
  }
  const clasp = mesh(planks, new THREE.TorusGeometry(0.105, 0.035, 7, 16), steel, 0.04, 0.02, 0.22, 1, 1.3, 1, false);
  clasp.castShadow = false;
  box(planks, brass, 0.04, -0.125, 0.21, 0.325, 0.24, 0.135);
  ellipsoid(planks, palette.ink, 0.04, -0.128, 0.281, 0.029, 0.05, 0.02, false);
  batchRepeatedMeshes(planks);
  structure.add(planks);
  batchRepeatedMeshes(structure);
  let scorchedMaterials;
  function setScorchOpacity(opacity) {
    for (const { material } of scorchedMaterials || []) {
      material.transparent = opacity < 1;
      material.opacity = opacity;
      material.depthWrite = opacity === 1;
    }
  }
  return {
    group, roofHit, tip, fenceFront: planks, setScorchOpacity,
    setAppearance(state) {
      rod.visible = Boolean(state.rod);
      planks.visible = Boolean(state.lock);
    },
    setScorched(on) {
      if (on && !scorchedMaterials) {
        const originals = new Map();
        const copy = (original) => {
          if (!originals.has(original)) {
            const material = original.clone();
            material.userData.farmShared = false;
            originals.set(original, { material, color: original.color.clone() });
          }
          return originals.get(original).material;
        };
        structure.traverse((part) => {
          if (!part.isMesh) return;
          part.material = Array.isArray(part.material) ? part.material.map(copy) : copy(part.material);
        });
        scorchedMaterials = [...originals.values()];
      }
      setScorchOpacity(1);
      const soot = new THREE.Color(0x332622);
      for (const { material, color } of scorchedMaterials || []) {
        material.color.copy(color).lerp(soot, on ? 0.69 : 0);
      }
      return on;
    },
  };
}

function parasol(parent) {
  const pole = new THREE.Group();
  pole.name = 'Parasol';
  pole.position.set(0.73, 1.74, -0.14);
  pole.rotation.z = -0.14;
  pegsBetween(pole, palette.woodDark, [0, -0.54, 0], [0, 1.17, 0], 0.032);
  const top = 1.17;
  const blooms = [palette.rosePale, palette.rose, palette.rosePale, palette.violet];
  const span = Math.PI / 4;
  const layers = [[0.035, 1.14], [0.24, 1.08], [0.57, 0.94], [0.86, 0.71]];
  for (let i = 0; i < 8; i++) {
    const vertices = [];
    const indices = [];
    for (const [r, h] of layers) {
      for (let j = 0; j <= 6; j++) {
        const a = i * span + (j / 6) * span;
        const bow = Math.sin((j / 6) * Math.PI);
        vertices.push(Math.cos(a) * r * (1 + 0.053 * bow), h - (r ** 2) * 0.08 * bow, Math.sin(a) * r * (1 + 0.053 * bow));
      }
    }
    for (let j = 0; j < 21; j++) {
      if (j % 7 === 6) continue;
      indices.push(j, j + 7, j + 1, j + 1, j + 7, j + 8);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh(pole, geo, paint(blooms[i % blooms.length], { side: THREE.DoubleSide }), 0, 0, 0);
    const seam = layers.map(([r, h]) => [Math.cos(i * span) * r, h + 0.008, Math.sin(i * span) * r]);
    curveTube(pole, seam, 0.017, palette.snow, 8);
  }
  ellipsoid(pole, palette.brass, 0, top + 0.007, 0, 0.071, 0.065, 0.071, false);
  parent.add(pole);
}

function buildPrettyKit() {
  const group = new THREE.Group();
  group.name = 'Pageant costume';
  const bow = new THREE.Group();
  bow.position.set(-0.42, 1.83, 0.94);
  bow.rotation.z = 0.22;
  for (const s of [-1, 1]) {
    const loop = ellipsoid(bow, palette.rose, s * 0.18, 0.016, 0, 0.19, 0.112, 0.079);
    loop.rotation.z = s * 0.27;
    const ribbon = ellipsoid(bow, palette.berry, s * 0.089, -0.113, 0, 0.061, 0.125, 0.045, false);
    ribbon.rotation.z = -s * 0.45;
  }
  ellipsoid(bow, palette.rosePale, 0, 0.012, 0.062, 0.083, 0.075, 0.057);
  group.add(bow);
  const crown = new THREE.Group();
  crown.position.set(0.19, 1.945, 0.67);
  crown.rotation.z = -0.17;
  const brass = paint(palette.brass, { metalness: 0.38, roughness: 0.39 });
  mesh(crown, new THREE.CylinderGeometry(0.233, 0.191, 0.12, 20, 1, true), brass, 0, 0.045, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const x = Math.sin(a) * 0.195;
    const z = Math.cos(a) * 0.195;
    mesh(crown, new THREE.ConeGeometry(0.074, 0.187, 5), brass, x, 0.15, z);
    ellipsoid(crown, i % 2 ? palette.rose : palette.snow, x, 0.251, z, 0.034, 0.035, 0.034, false);
  }
  group.add(crown);
  for (let i = 0; i < 9; i++) {
    const a = -1.03 + i * 0.26;
    ellipsoid(group, palette.snow, Math.sin(a) * 0.56, 0.788 + 0.13 * Math.abs(a), 0.29 + Math.cos(a) * 0.58, 0.061, 0.058, 0.057, false);
  }
  ellipsoid(group, palette.brass, 0, 0.726, 0.868, 0.099, 0.115, 0.052, false);
  ellipsoid(group, palette.rose, 0, 0.733, 0.899, 0.064, 0.074, 0.032, false);
  const skirt = new THREE.Group();
  skirt.position.set(0, 0.63, -0.40);
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2;
    const frill = ellipsoid(skirt, i % 2 ? palette.rosePale : palette.violet, Math.cos(a) * 0.75, 0.022 - 0.052 * Math.sin(a), Math.sin(a) * 0.84, 0.27, 0.125, 0.26);
    frill.rotation.z = 0.2 * Math.cos(a);
  }
  const sash = mesh(skirt, new THREE.TorusGeometry(0.75, 0.053, 8, 28), palette.rose, 0, 0.11, 0, 1, 1.13, 1, false);
  sash.rotation.x = -Math.PI / 2;
  batchRepeatedMeshes(skirt);
  group.add(skirt);
  parasol(group);
  batchRepeatedMeshes(group);
  return group;
}
