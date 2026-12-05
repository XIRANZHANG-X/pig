import * as THREE from 'three';
import { cloneFarmAsset } from './farm-glb.js';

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
  pig: 0xffb6bd, innerEar: 0xe88097, cheek: 0xef8d9d, nose: 0xf58ea4,
  muddySkin: 0xbc8368, muddyNose: 0xae7562, mud: 0x754933, mudLight: 0xa46746,
  muddyInnerEar: 0xa4645e, hoof: 0x8d5960, nostril: 0x873849,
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

function creek(parent) {
  const course = new THREE.CatmullRomCurve3([
    new THREE.Vector3(15.4, 0, -19.8), new THREE.Vector3(14.25, 0, -13.2),
    new THREE.Vector3(16.15, 0, -7.5), new THREE.Vector3(15.75, 0, -1),
    new THREE.Vector3(16.7, 0, 5.4), new THREE.Vector3(15, 0, 11.5),
    new THREE.Vector3(12.9, 0, 18.9),
  ]);
  const ribbon = (width, color, y) => {
    const vertices = [];
    const indices = [];
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const point = course.getPointAt(t);
      const tangent = course.getTangentAt(t);
      const radius = width * (0.83 + 0.17 * Math.cos(t * 15));
      vertices.push(point.x - radius * tangent.z, y, point.z + radius * tangent.x);
      vertices.push(point.x + radius * tangent.z, y, point.z - radius * tangent.x);
      if (i > 0) {
        const k = 2 * i;
        indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    mesh(parent, geometry, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.72 }), 0, 0, 0, 1, 1, 1, false);
  };
  ribbon(1.88, palette.pathEdge, 0.011);
  ribbon(1.57, palette.waterDark, 0.014);
  ribbon(1.39, palette.water, 0.017);
  const rnd = seededRandom(183);
  for (let i = 0; i < 23; i++) {
    const t = (i + 0.5) / 23;
    const p = course.getPointAt(t);
    const offset = (rnd() - 0.5) * 1.5;
    const mark = disc(parent, palette.waterLight, p.x + offset, 0.020, p.z, 0.07, 0.22 + rnd() * 0.32);
    mark.rotation.z = 0.2 * Math.sin(t * 12);
  }
  const bridge = new THREE.Group();
  bridge.position.set(15.8, 0.065, -0.1);
  bridge.rotation.y = -0.12;
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.34;
    const y = 0.12 + 0.20 * (1 - (x / 1.55) ** 2);
    box(bridge, i % 3 ? palette.wood : palette.endGrain, x, y, 0, 0.33, 0.15, 1.12);
  }
  for (const z of [-0.53, 0.53]) {
    for (const x of [-1.22, 0, 1.22]) box(bridge, palette.woodDark, x, 0.46, z, 0.10, 0.51, 0.10);
    pegsBetween(bridge, palette.endGrain, [-1.26, 0.63, z], [0, 0.79, z], 0.058);
    pegsBetween(bridge, palette.endGrain, [0, 0.79, z], [1.26, 0.63, z], 0.058);
  }
  parent.add(bridge);
}

function oak(parent, x, z, size, turn) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.scale.setScalar(size);
  tree.rotation.y = turn;
  pegsBetween(tree, palette.woodDark, [-0.06, 0, 0.02], [0.04, 1.73, 0.02], 0.18);
  pegsBetween(tree, palette.wood, [0, 0.73, 0], [0.5, 1.63, -0.09], 0.105);
  pegsBetween(tree, palette.wood, [0.02, 0.9, 0], [-0.48, 1.72, 0.15], 0.09);
  const crown = [
    [-0.63, 1.72, -0.05, 0.88, 0.61, 0.79], [0.68, 1.82, 0.06, 0.84, 0.64, 0.75],
    [0, 2.39, -0.17, 1.03, 0.89, 0.94], [-0.44, 2.39, 0.35, 0.75, 0.63, 0.70],
    [0.54, 2.44, 0.33, 0.74, 0.7, 0.59],
  ];
  crown.forEach((leaf, i) => ellipsoid(tree, palette.leaves[i % 4], ...leaf));
  for (const [a, b, c] of [[-0.64, 2.49, 0.87], [0.28, 2.41, 0.89], [0.91, 2.18, 0.62]]) {
    ellipsoid(tree, palette.amber, a, b, c, 0.085, 0.095, 0.082, false);
  }
  parent.add(tree);
}

function hayBale(parent, x, y, z, rotation = 0) {
  const bale = new THREE.Group();
  bale.position.set(x, y, z);
  bale.rotation.y = rotation;
  ellipsoid(bale, palette.amber, 0, 0.34, 0, 0.68, 0.36, 0.44);
  for (const s of [-1, 1]) {
    const binding = mesh(bale, new THREE.TorusGeometry(0.36, 0.025, 5, 16), palette.soil, s * 0.25, 0.34, 0, 1.16, 0.95, 1, false);
    binding.rotation.y = Math.PI / 2;
  }
  parent.add(bale);
}

function tallyShed(parent) {
  const shed = buildBarn();
  shed.group.position.set(-10.2, 0.07, -15.65);
  shed.group.rotation.y = 0.28;
  shed.group.scale.setScalar(1.48);
  const door = box(shed.group, palette.roofDark, 0, 0.71, 0.53, 0.92, 1.42, 0.12);
  const cross = box(shed.group, palette.cream, 0, 0.72, 0.61, 0.92, 0.13, 0.055);
  cross.rotation.z = 0.55;
  door.receiveShadow = true;
  const loft = ellipsoid(shed.group, palette.cream, 0, 2.06, 0.48, 0.20, 0.21, 0.07, false);
  loft.castShadow = false;
  parent.add(shed.group);
  hayBale(parent, -8.61, 0, -15.0, -0.18);
  hayBale(parent, -7.76, 0, -15.41, 0.2);
  hayBale(parent, -8.22, 0.54, -15.2, 0.06);
}

function vegetation(parent) {
  const rnd = seededRandom(127);
  const trees = [[-16.4, -12.8, 1.2], [-13.8, -16.7, 0.9], [-6.3, -18.4, 0.88], [5.1, -17.4, 1.03], [8.3, -15.9, 0.89], [11, -17.0, 1.12], [-17.0, -3.9, 0.78], [-16.9, 6.8, 0.91], [17.4, -4.8, 0.74], [-12.5, 16.8, 0.69]];
  trees.forEach(([x, z, s]) => oak(parent, x, z, s, rnd() * 6.28));
  const blades = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 5), matte(palette.snow), 324);
  blades.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let i = 0;
  for (let tuft = 0; tuft < 108; tuft++) {
    const a = rnd() * Math.PI * 2;
    const r = 13.1 + rnd() * 5.55;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    for (let leaf = 0; leaf < 3; leaf++) {
      const height = 0.12 + rnd() * 0.28;
      dummy.position.set(x + (leaf - 1) * 0.09, height * 0.47, z + (rnd() - 0.5) * 0.14);
      dummy.rotation.set((rnd() - 0.5) * 0.36, rnd() * 6.28, (1 - leaf) * 0.32);
      dummy.scale.set(0.04 + rnd() * 0.035, height, 0.053);
      dummy.updateMatrix();
      blades.setMatrixAt(i, dummy.matrix);
      blades.setColorAt(i, new THREE.Color(palette.leaves[(i + tuft) % 4]));
      i++;
    }
  }
  parent.add(blades);
  for (const [x, z, shade] of [[-13.4, -3.5, palette.cream], [-13.0, 4.9, palette.rosePale], [10, -14.8, palette.cream], [11.5, -10.7, palette.amber], [-12.2, -11.9, palette.rosePale], [9.4, 13, palette.rosePale], [13.4, 3.6, palette.cream]]) {
    for (let j = 0; j < 3; j++) {
      const dx = (rnd() - 0.5) * 0.8;
      const dz = (rnd() - 0.5) * 0.64;
      const h = 0.16 + rnd() * 0.16;
      pegsBetween(parent, palette.moss, [x + dx, 0, z + dz], [x + dx + 0.035, h, z + dz], 0.018);
      ellipsoid(parent, shade, x + dx + 0.033, h + 0.04, z + dz, 0.086, 0.055, 0.079, false);
    }
  }
}

export function buildBarnyard(scene) {
  const terrain = new THREE.Group();
  terrain.name = 'Farm diorama';
  const ground = disc(terrain, palette.field, 0, -1.1, 0, 90, 90);
  ground.receiveShadow = true;
  slab(terrain, 39.4, 39.4, 8.6, 0.55, -1.05, [palette.soil, palette.soilDark], 0.18);
  slab(terrain, 38.1, 38.3, 7.9, 0.40, -0.52, [palette.meadow, palette.soil], 0.12);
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
    const terr = 17.3 + rnd() * 0.52;
    const area = disc(terrain, j % 2 ? palette.grassLight : palette.field, Math.cos(a) * terr, 0.004, Math.sin(a) * terr, 0.65 + rnd() * 0.74, 0.34 + rnd() * 0.35);
    area.rotation.z = a;
  }
  pond(terrain);
  creek(terrain);
  vegetation(terrain);
  tallyShed(terrain);
  hayBale(terrain, 11.8, 0, 8.2, 0.25);
  hayBale(terrain, 12.6, 0, 8.65, -0.35);
  batchRepeatedMeshes(terrain);
  scene.add(terrain);
  return terrain;
}

export function buildPaddock(width, index = 0) {
  const group = new THREE.Group();
  group.name = 'Miniature paddock';
  const accent = palette.accents[index % palette.accents.length];
  slab(group, width, 5.18, 0.62, 0.29, 0.045, [palette.meadow, palette.soil], 0.065);
  slab(group, width - 0.46, 4.69, 0.51, 0.016, 0.382, [palette.field, palette.moss], 0.004);
  slab(group, width - 1.03, 3.1, 0.73, 0.013, 0.401, [palette.sand, palette.sand], 0);
  const fenceX = width / 2 - 0.2;
  const backZ = -2.31;
  const frontZ = 2.3;
  const post = (x, z, height = 0.72) => {
    box(group, palette.woodDark, x, 0.4 + (height / 2), z, 0.153, height, 0.16);
    box(group, palette.endGrain, x, 0.4 + height, z, 0.18, 0.064, 0.18, false);
  };
  const segments = Math.ceil((2 * fenceX) / 1.49);
  for (let i = 0; i <= segments; i++) post(-fenceX + (2 * fenceX * i) / segments, backZ);
  for (const y of [0.64, 0.93]) box(group, palette.wood, 0, y, backZ + 0.042, 2 * fenceX, 0.11, 0.083);
  for (const x of [-fenceX, fenceX]) {
    for (const z of [-0.81, 0.72, frontZ]) post(x, z, 0.64);
    for (const y of [0.64, 0.88]) box(group, palette.wood, x, y, 0, 0.092, 0.11, frontZ - backZ);
    const s = Math.sign(x);
    post(x - s * 0.86, frontZ, 0.55);
    box(group, palette.wood, x - s * 0.43, 0.68, frontZ, 0.86, 0.09, 0.078);
    box(group, accent, x - s * 0.43, 0.88, frontZ, 0.86, 0.1, 0.078);
    scatteredStone(group, x - s * 0.43, 0.44, -1.84, 0.17, s * 0.42, palette.pebbles[1]);
    scatteredStone(group, x - s * 0.61, 0.43, -1.93, 0.1, s, palette.pebbles[2]);
  }
  const rnd = seededRandom(283 + index * 17);
  for (let i = 0; i < Math.ceil(width * 2); i++) {
    const x = (rnd() - 0.5) * (width - 0.94);
    const z = (i % 2 ? 1 : -1) * (1.66 + rnd() * 0.47);
    const blemish = disc(group, i % 3 ? palette.grassLight : palette.meadow, x, 0.406, z, 0.095 + rnd() * 0.16, 0.028 + rnd() * 0.078);
    blemish.rotation.z = rnd() * Math.PI;
  }
  for (const [x, z] of [[-fenceX + 0.52, 1.92], [fenceX - 0.60, -1.87]]) {
    for (const off of [-0.15, 0.09]) {
      pegsBetween(group, palette.field, [x + off, 0.4, z], [x + off + 0.02, 0.56, z], 0.018);
      ellipsoid(group, accent, x + off + 0.02, 0.6, z, 0.067, 0.055, 0.069, false);
    }
  }
  batchRepeatedMeshes(group);
  return group;
}

function curveTube(parent, points, radius, material, segments = 20) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geometry = new THREE.TubeGeometry(curve, segments, radius, 8, false);
  return mesh(parent, geometry, material, 0, 0, 0, 1, 1, 1, false);
}

function earShape() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.30, -0.19);
  shape.bezierCurveTo(-0.39, 0.07, -0.25, 0.41, 0.08, 0.54);
  shape.bezierCurveTo(0.32, 0.52, 0.33, 0.01, 0.19, -0.19);
  shape.quadraticCurveTo(0, -0.28, -0.30, -0.19);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.046, bevelSize: 0.058, bevelThickness: 0.060, bevelSegments: 3, curveSegments: 10 });
}

const earGeometry = earShape();
earGeometry.userData.farmShared = true;
const bodyShape = { center: [0, 0.92, -0.37], radii: [0.81, 0.74, 0.99] };
const headShape = { center: [0, 1.35, 0.59], radii: [0.64, 0.59, 0.62] };

function mudPatch(parent, shape, direction, radius, material, phase) {
  const [cx, cy, cz] = shape.center;
  const [rx, ry, rz] = shape.radii;
  const normal = new THREE.Vector3(...direction).normalize();
  const tangent = new THREE.Vector3(0, 0, 1).cross(normal).normalize();
  const across = normal.clone().cross(tangent).normalize();
  const center = new THREE.Vector3(cx + normal.x * rx * 1.014, cy + normal.y * ry * 1.014, cz + normal.z * rz * 1.014);
  const vertices = [0, 0, 0];
  const indices = [];
  const point = new THREE.Vector3();
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const edge = radius * (1 + 0.14 * Math.sin(a * 3 + phase) + 0.12 * Math.cos(a * 5 + phase * 1.28));
    point.copy(normal).addScaledVector(tangent, edge * Math.cos(a)).addScaledVector(across, edge * Math.sin(a)).normalize();
    vertices.push(cx + point.x * rx * 1.014 - center.x, cy + point.y * ry * 1.014 - center.y, cz + point.z * rz * 1.014 - center.z);
    if (i > 0) indices.push(0, i, i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(parent, geometry, material, center.x, center.y, center.z, 1, 1, 1, false);
}

function tint(material, clean, dirty) {
  return { material, clean: new THREE.Color(clean), dirty: new THREE.Color(dirty) };
}

function buildProceduralPig() {
  const group = new THREE.Group();
  group.name = 'Pig';
  const skin = paint(palette.pig, { roughness: 0.70 });
  const nose = paint(palette.nose, { roughness: 0.63 });
  const innerEar = paint(palette.innerEar);
  const blush = paint(palette.cheek);
  const mud = paint(palette.mud, { transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const lightMud = paint(palette.mudLight, { transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const tints = [tint(skin, palette.pig, palette.muddySkin), tint(nose, palette.nose, palette.muddyNose),
    tint(innerEar, palette.innerEar, palette.muddyInnerEar), tint(blush, palette.cheek, palette.muddySkin)];

  mesh(group, roundSphere, skin, ...bodyShape.center, ...bodyShape.radii);
  mesh(group, roundSphere, skin, ...headShape.center, ...headShape.radii);
  ellipsoid(group, nose, 0, 1.24, 1.139, 0.422, 0.245, 0.255);
  for (const s of [-1, 1]) {
    const nostril = ellipsoid(group, palette.nostril, s * 0.149, 1.272, 1.371, 0.072, 0.096, 0.033, false);
    nostril.rotation.z = -s * 0.27;
    ellipsoid(group, palette.rosePale, s * 0.078, 1.357, 1.376, 0.063, 0.017, 0.014, false);
    ellipsoid(group, blush, s * 0.432, 1.252, 1.05, 0.124, 0.067, 0.06, false);
    const eyeX = s * 0.248;
    const eye = ellipsoid(group, palette.snow, eyeX, 1.541, 1.101, 0.129, 0.161, 0.096, false);
    eye.rotation.z = -s * 0.09;
    ellipsoid(group, palette.ink, eyeX - s * 0.018, 1.527, 1.185, 0.076, 0.098, 0.038, false);
    ellipsoid(group, palette.snow, eyeX - s * 0.018 - 0.018, 1.57, 1.219, 0.025, 0.027, 0.011, false);
    curveTube(group, [[eyeX - 0.084, 1.716, 0.977], [eyeX, 1.755, 1.006], [eyeX + 0.063, 1.745, 1.007]], 0.018, palette.hoof, 8);
    const ear = new THREE.Group();
    ear.position.set(s * 0.42, 1.737, 0.56);
    ear.rotation.set(0.26, s * 0.23, -s * 0.68);
    const front = mesh(ear, earGeometry, skin, 0, 0, 0, 1, 1, 1);
    front.scale.x = s;
    mesh(ear, earGeometry, innerEar, 0, 0.065, 0.105, s * 0.64, 0.66, 0.21, false);
    group.add(ear);
  }
  curveTube(group, [[-0.24, 1.035, 1.077], [-0.13, 0.969, 1.125], [0, 0.951, 1.135], [0.14, 0.974, 1.12], [0.23, 1.034, 1.08]], 0.026, palette.nostril, 18);
  for (const x of [-0.44, 0.44]) for (const z of [-0.79, 0.24]) {
    ellipsoid(group, skin, x, 0.255, z, 0.209, 0.28, 0.20);
    ellipsoid(group, palette.hoof, x, 0.11, z + 0.038, 0.213, 0.124, 0.235);
    ellipsoid(group, palette.ink, x, 0.078, z + 0.26, 0.015, 0.061, 0.018, false);
  }
  const tail = new THREE.Group();
  tail.position.set(0.01, 1.13, -1.29);
  curveTube(tail, [[0, 0, 0.02], [0.10, 0.12, -0.13], [0.27, 0.21, -0.21], [0.38, 0.12, -0.26], [0.34, -0.01, -0.29], [0.20, -0.05, -0.31], [0.15, 0.06, -0.33], [0.23, 0.117, -0.34]], 0.045, innerEar, 26);
  group.add(tail);

  const spots = new THREE.Group();
  const spotDefs = [
    [bodyShape, [-0.76, 0.58, 0.21], 0.57], [bodyShape, [0.72, 0.56, 0.37], 0.58],
    [bodyShape, [0.12, 0.96, -0.62], 0.61], [bodyShape, [-0.88, 0.03, -0.40], 0.37],
    [bodyShape, [0.86, -0.03, -0.38], 0.30], [bodyShape, [-0.35, 0.55, 0.71], 0.33],
    [headShape, [-0.56, 0.79, 0.42], 0.37], [headShape, [0.81, 0.38, 0.51], 0.25],
    [headShape, [-0.80, -0.42, 0.52], 0.23], [headShape, [0.14, 0.98, 0.33], 0.25],
  ];
  const patches = spotDefs.map(([shape, direction, radius], i) => mudPatch(spots, shape, direction, radius, i % 3 ? mud : lightMud, i * 1.8));
  group.add(spots);
  batchRepeatedMeshes(group);

  function setDirty(amount) {
    const coverage = THREE.MathUtils.clamp(Number(amount), 0, 1);
    for (const { material, clean, dirty } of tints) material.color.lerpColors(clean, dirty, coverage);
    spots.visible = coverage > 0.002;
    mud.opacity = THREE.MathUtils.smoothstep(coverage, 0.04, 0.78);
    lightMud.opacity = THREE.MathUtils.smoothstep(coverage, 0.02, 0.62);
    patches.forEach((patch, i) => patch.scale.setScalar(0.46 + 0.54 * Math.pow(coverage, 0.35 + (i % 3) * 0.23)));
  }

  function setWet(amount) {
    const wet = THREE.MathUtils.clamp(amount, 0, 1);
    skin.roughness = 0.7 - 0.41 * wet;
    nose.roughness = 0.63 - 0.31 * wet;
    mud.roughness = 0.88 - 0.52 * wet;
    lightMud.roughness = mud.roughness;
  }

  setDirty(0);
  return { group, tail, setDirty, setWet };
}

function buildProceduralBarn() {
  const group = new THREE.Group();
  group.name = 'Timber shelter';
  const structure = new THREE.Group();
  group.add(structure);
  structure.position.z = -0.53;
  const cornerX = 0.98;
  const cornerZ = 0.92;
  const height = 1.89;
  box(structure, palette.woodDark, 0, 0.9, -cornerZ, 1.91, 1.79, 0.105);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 0.244;
    box(structure, i % 3 ? palette.wood : palette.endGrain, x, 0.88, -cornerZ + 0.068, 0.225, 1.74, 0.054, false);
  }
  for (const s of [-1, 1]) {
    const x = s * cornerX;
    for (const z of [-cornerZ, cornerZ]) {
      box(structure, palette.woodDark, x, 0.92, z, 0.18, 1.84, 0.18);
      box(structure, palette.pebbles[0], x, 0.092, z, 0.24, 0.185, 0.24);
    }
    for (let i = 0; i < 4; i++) {
      const z = -0.76 + i * 0.24;
      box(structure, i % 2 ? palette.wood : palette.endGrain, x, 0.89, z, 0.108, 1.58, 0.22, false);
    }
    box(structure, palette.wood, x, 1.72, 0, 0.145, 0.16, 1.88);
    const lintel = box(structure, palette.endGrain, s * 0.79, 1.65, cornerZ + 0.052, 0.48, 0.145, 0.1);
    lintel.rotation.z = s * Math.PI / 4;
  }
  box(structure, palette.woodDark, 0, 1.83, cornerZ, 2.11, 0.15, 0.194);
  box(structure, palette.wood, 0, 0.06, 0.46, 1.83, 0.10, 0.7);
  const ridgeY = height + 0.61;
  const pitch = Math.atan2(ridgeY - height, 1.21);
  const slopeWidth = Math.hypot(1.21, ridgeY - height);
  for (const s of [-1, 1]) {
    const roof = new THREE.Group();
    roof.position.set(0.605 * s, (ridgeY + height) / 2, 0);
    roof.rotation.z = -s * pitch;
    box(roof, palette.roofDark, 0, -0.055, 0, slopeWidth + 0.09, 0.115, 2.36);
    for (let row = 0; row < 3; row++) {
      for (let j = 0; j < 5; j++) {
        const tint = [palette.roof, palette.roofLight, palette.roof, palette.roofDark][(row * 2 + j + (s > 0 ? 1 : 0)) % 4];
        const x = (row - 1) * (slopeWidth / 3);
        const z = (j - 2) * 0.458;
        box(roof, tint, x, 0.015 + (s * row) * 0.014, z, slopeWidth / 3 + 0.02, 0.09, 0.448, false);
      }
    }
    box(roof, palette.cream, 0, -0.054, 1.182, slopeWidth + 0.125, 0.119, 0.063);
    batchRepeatedMeshes(roof);
    structure.add(roof);
  }
  box(structure, palette.roofCap, 0, ridgeY + 0.055, 0, 0.16, 0.135, 2.42);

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
  planks.position.set(0, 0.87, cornerZ + 0.13);
  planks.visible = false;
  for (const s of [-1, 1]) {
    const plank = box(planks, s > 0 ? palette.wood : palette.woodDark, 0, 0.015, s * 0.058, 2.15, 0.21, 0.12);
    plank.rotation.z = 0.61 * s;
    for (const x of [-0.8, 0.8]) {
      ellipsoid(planks, steel, x, 0.015 + s * x * 0.697, 0.13, 0.056, 0.056, 0.041, false);
    }
  }
  const clasp = mesh(planks, new THREE.TorusGeometry(0.105, 0.035, 7, 16), steel, 0.04, 0.02, 0.22, 1, 1.3, 1, false);
  clasp.castShadow = false;
  box(planks, brass, 0.04, -0.125, 0.21, 0.325, 0.24, 0.135);
  ellipsoid(planks, palette.ink, 0.04, -0.128, 0.281, 0.029, 0.05, 0.02, false);
  batchRepeatedMeshes(planks);
  structure.add(planks);
  batchRepeatedMeshes(structure);
  return { group, rod, planks, roofHit, tip };
}

function parasol(parent) {
  const pole = new THREE.Group();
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

function makePigCoat(model, muddyModel) {
  const skin = model.getObjectByProperty('isMesh', true);
  const muddy = muddyModel.getObjectByProperty('isMesh', true);
  if (!skin?.material.map || !muddy?.material.map) return null;

  const material = skin.material.clone();
  material.userData.farmShared = false;
  skin.geometry.computeBoundingBox();
  const { min, max } = skin.geometry.boundingBox;
  const amount = { value: 0 };
  const uniformHeight = { value: new THREE.Vector2(min.y, max.y - min.y) };
  const muddyMap = { value: muddy.material.map };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.farmMudAmount = amount;
    shader.uniforms.farmCoatHeight = uniformHeight;
    shader.uniforms.farmMuddyMap = muddyMap;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      uniform vec2 farmCoatHeight;
      varying float vFarmCoatY;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vFarmCoatY = (position.y - farmCoatHeight.x) / farmCoatHeight.y;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform float farmMudAmount;
      uniform sampler2D farmMuddyMap;
      varying float vFarmCoatY;
    `).replace('#include <map_fragment>', `
      vec4 pinkCoat = texture2D(map, vMapUv);
      vec4 muddyCoat = texture2D(farmMuddyMap, vMapUv);
      float edge = farmMudAmount * 1.5 - 0.25;
      float coverage = smoothstep(vFarmCoatY - 0.20, vFarmCoatY + 0.20, edge);
      diffuseColor *= mix(pinkCoat, muddyCoat, coverage);
    `);
  };
  material.customProgramCacheKey = () => 'farm-pig-coat';
  skin.material = material;
  const roughness = material.roughness;
  return { amount, setWet(wet) { material.roughness = Math.max(0.19, roughness - wet * 0.28); } };
}

export function buildPig() {
  const group = new THREE.Group();
  const fallback = buildProceduralPig();
  const fallbackCostume = buildPrettyKit();
  fallback.group.add(fallbackCostume);
  group.add(fallback.group);
  const costumes = new Map();
  let base, coat;
  let dirty = 0, wet = 0;

  function setDirty(amount) {
    dirty = THREE.MathUtils.clamp(amount, 0, 1);
    if (coat) coat.amount.value = dirty;
    if (fallback.group.visible) fallback.setDirty(dirty);
  }

  function setWet(amount) {
    wet = amount;
    coat?.setWet(wet);
    if (fallback.group.visible) fallback.setWet(wet);
  }

  function setAppearance(state) {
    let visible;
    if (state.pretty) {
      const key = state.barn ? 'pigPrettyInside' : 'pigPrettyOutside';
      visible = costumes.get(key);
      if (!visible) {
        visible = cloneFarmAsset(key);
        if (visible) { costumes.set(key, visible); group.add(visible); }
      }
    } else {
      if (!base) {
        const clean = cloneFarmAsset('pigClean');
        const muddy = clean && cloneFarmAsset('pigDirty');
        if (muddy) coat = makePigCoat(clean, muddy);
        if (coat) { base = clean; group.add(base); }
      }
      visible = base;
    }
    if (base) base.visible = base === visible;
    for (const costume of costumes.values()) costume.visible = costume === visible;
    fallback.group.visible = !visible;
    fallbackCostume.visible = state.pretty;
    group.userData.farmAsset = visible?.name ?? null;
    setDirty(state.dirty && !state.pretty ? 1 : 0);
    setWet(wet);
  }

  return { group, tail: fallback.tail, setDirty, setWet, setAppearance };
}

export function buildBarn() {
  const group = new THREE.Group();
  const fallback = buildProceduralBarn();
  const imported = new THREE.Group();
  imported.position.z = -0.58;
  group.add(fallback.group, imported);
  const variants = new Map();
  const scorchMaterials = new Set();
  let state = { rod: false, lock: false };
  let active, scorched;

  function variant(key) {
    let model = variants.get(key);
    if (model) return model;
    model = cloneFarmAsset(key);
    if (!model) return null;
    if (key === 'barnBurnt') model.traverse((part) => {
      if (!part.isMesh) return;
      const material = part.material.clone();
      material.userData.farmShared = false;
      part.material = material;
      scorchMaterials.add(material);
    });
    variants.set(key, model);
    imported.add(model);
    return model;
  }

  function sync() {
    const key = state.lock ? (state.rod ? 'barnLockedRod' : 'barnLocked') : (state.rod ? 'barnRod' : 'barnOpen');
    active = scorched || variant(key);
    for (const model of variants.values()) model.visible = model === active;
    fallback.group.visible = !active;
    fallback.rod.visible = state.rod;
    fallback.planks.visible = state.lock;
    group.userData.farmAsset = active?.name ?? null;
  }

  function setScorchOpacity(opacity) {
    for (const material of scorchMaterials) {
      const transparent = opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.depthWrite = !transparent;
        material.needsUpdate = true;
      }
      material.opacity = opacity;
    }
  }

  return {
    group,
    get roofHit() { return active?.getObjectByName('roofHit') || fallback.roofHit; },
    get tip() { return active?.getObjectByName('rodTip') || fallback.tip; },
    get fenceFront() { return active?.getObjectByName('fenceFront') || fallback.planks; },
    setAppearance(appearance) { state = appearance; sync(); },
    setScorched(on) {
      scorched = on ? variant('barnBurnt') : null;
      if (!scorched) setScorchOpacity(1);
      sync();
      return Boolean(scorched);
    },
    setScorchOpacity,
  };
}
