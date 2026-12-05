import * as THREE from 'three';

const assets = new Map([
  ['pigClean', '小猪01-基础形态-粉色原色-默认角色.glb'],
  ['pigDirty', '小猪02-深棕泥斑-弄脏状态.glb'],
  ['barnOpen', '猪棚/猪棚01-木顶无底-前后敞开-基础版.glb'],
  ['barnLocked', '猪棚/猪棚02-前后有木栏杆-围栏版.glb'],
  ['barnRod', '猪棚/猪棚03-前后敞开-加避雷针版.glb'],
  ['barnLockedRod', '猪棚/猪棚04-前后有木栏杆-加避雷针版.glb'],
  ['barnBurnt', '猪棚/猪棚05-雷击受损后不坍塌-裂纹焦痕静态火焰版.glb'],
  // The parasol is in file 04. Use the actual geometry for each placement.
  ['pigPrettyOutside', '小猪04-紫裙发冠-无伞-棚内版.glb'],
  ['pigPrettyInside', '小猪03-紫裙发冠-肩搭白粉公主伞-棚外版.glb'],
]);

const pigScale = [2.6, 3.1, 2.34];
const barnScale = [1.62, 1.96, 1.7];
const barnAnchors = {
  roofHit: [0, 2.55, 0.12],
  rodTip: [0, 3.90, 0],
  fenceFront: [0, 0.54, 1.10],
};

const templates = new Map();
const requests = new Map();
const outfitMaterials = new Map();
let loader;

function modelLoader() {
  loader ??= import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader());
  return loader;
}

function cacheMaterial(material, sharedOutfits) {
  material.userData.farmShared = true;
  if (!sharedOutfits) return material;
  // The indoor and outdoor costumes embed the same textures and material settings.
  if (!outfitMaterials.has(material.name)) outfitMaterials.set(material.name, material);
  return outfitMaterials.get(material.name);
}

function normalizeAsset(key, model) {
  const barn = key.startsWith('barn');
  const dressed = key.startsWith('pigPretty');
  const bounds = new THREE.Box3().setFromObject(model, true);
  if (bounds.isEmpty()) throw new Error('Empty GLB scene');
  const center = bounds.getCenter(new THREE.Vector3());
  const [sx, sy, sz] = barn ? barnScale : pigScale;

  model.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = true;
    part.receiveShadow = true;
    part.geometry.userData.farmShared = true;
    part.material = Array.isArray(part.material)
      ? part.material.map((material) => cacheMaterial(material, dressed))
      : cacheMaterial(part.material, dressed);
  });

  const fitted = new THREE.Group();
  fitted.add(model);
  fitted.scale.set(sx, sy, sz);
  // Keep every barn variant on the same origin so its rails and rod line up.
  fitted.position.set(barn ? 0 : -center.x * sx, -bounds.min.y * sy, barn ? 0 : -center.z * sz);

  const group = new THREE.Group();
  group.name = key;
  group.add(fitted);
  if (barn) for (const [name, position] of Object.entries(barnAnchors)) {
    const anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.set(...position);
    group.add(anchor);
  }
  return group;
}

export function loadFarmAsset(key) {
  const file = assets.get(key);
  if (!file) return Promise.resolve(null);
  if (!requests.has(key)) {
    const url = new URL(`./assets/models/${file}`, import.meta.url);
    const request = modelLoader()
      .then((gltfLoader) => gltfLoader.loadAsync(url.href))
      .then(({ scene }) => {
        const template = normalizeAsset(key, scene);
        templates.set(key, template);
        return template;
      })
      .catch((error) => {
        console.warn(`Unable to load farm model: ${key}`, error);
        return null;
      });
    requests.set(key, request);
  }
  return requests.get(key);
}

export function cloneFarmAsset(key) {
  return templates.get(key)?.clone(true) ?? null;
}

export function preloadFarmAssets(onReady) {
  return Promise.all([...assets.keys()].map(async (key) => {
    const template = await loadFarmAsset(key);
    if (template) onReady?.(key);
    return template;
  }));
}
