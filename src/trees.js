import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { settings } from './settings.js';
import {
  WORLD,
  GARAGE_SITE,
  PETROL_STATIONS,
  getGroundHeight,
  getGroundNormal,
  getRoadDistance,
  getBiomeWeights,
  getRiverMetrics,
} from './worldHeight.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth 2D grove-density field so trees cluster in organic forest stands & clearings
 * rather than uniform random confetti.
 */
function groveDensity(x, z) {
  const n =
    Math.sin(x * 0.058 + z * 0.041) * 0.45 +
    Math.cos(x * 0.095 - z * 0.072 + 1.2) * 0.35 +
    Math.sin(x * 0.16 + z * 0.13 - 0.8) * 0.2;
  return n * 0.5 + 0.5;
}

function isNearLandmark(x, z, pad = 18) {
  if (Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z) < pad + 4) return true;
  for (let i = 0; i < PETROL_STATIONS.length; i++) {
    const s = PETROL_STATIONS[i];
    if (Math.hypot(x - s.x, z - s.z) < pad) return true;
  }
  return false;
}

/**
 * Generates dense, natural sakura forest groves seated firmly on getGroundHeight(x, z),
 * populating Forest & Snow biomes while leaving the Red Desert open dunes clear.
 */
function generateTreePlacements(maxCount) {
  const rand = mulberry32(2027);
  const placements = [];
  const colliders = [];
  const normal = new THREE.Vector3();

  // Seed 72 organic grove hubs across the 1200×1200 m world (heavily in West forest + Central/North snow)
  const hubs = [];
  let hubAttempts = 0;
  while (hubs.length < 72 && hubAttempts < 500) {
    hubAttempts++;
    const hz = (rand() - 0.5) * (WORLD.length - 90);
    // Bias groves away from east desert dune sea
    const hx = (rand() - 0.58) * (WORLD.width - 100);
    if (Math.abs(hx) > WORLD.width * 0.5 - 24) continue;
    const biomes = getBiomeWeights(hx, hz);
    if (biomes.desert > 0.42) continue;
    const r = getRiverMetrics(hx, hz);
    if (r.distFromCenter < r.halfW + 7) continue;
    if (isNearLandmark(hx, hz, 22)) continue;
    hubs.push({ x: hx, z: hz, radius: 18 + rand() * 34 });
  }

  let attempts = 0;
  while (placements.length < maxCount && attempts < maxCount * 40) {
    attempts++;

    let x;
    let z;
    let inGrove = false;

    if (hubs.length > 0 && rand() < 0.78) {
      const h = hubs[Math.floor(rand() * hubs.length)];
      const angle = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.65) * h.radius;
      x = h.x + Math.cos(angle) * dist;
      z = h.z + Math.sin(angle) * dist;
      inGrove = true;
    } else {
      z = (rand() - 0.5) * (WORLD.length - 50);
      x = (rand() - 0.56) * (WORLD.width - 50);
      if (rand() > groveDensity(x, z) * 1.15 + 0.1) continue;
    }

    if (Math.abs(x) > WORLD.width * 0.5 - 16 || Math.abs(z) > WORLD.length * 0.5 - 16) continue;

    // Keep the Red Desert biome open dunes & canyon clear of sakura trees
    const biomes = getBiomeWeights(x, z);
    if (biomes.desert > 0.48) continue;

    // Keep all open-world loop roads wide open
    const distRoad = getRoadDistance(x, z);
    if (distRoad < WORLD.trailHalfWidth + 3.8) continue;

    // Keep trees out of Garage and Petrol Pump pads
    if (isNearLandmark(x, z, 18)) continue;

    // Keep trees out of the shallow river channel and wet banks
    const river = getRiverMetrics(x, z);
    if (river.distFromCenter < river.halfW + 4.0) continue;

    // Skip sheer rocky cliffs
    getGroundNormal(x, z, normal);
    if (normal.y < 0.66) continue;

    // Natural height hierarchy: tall mature trees at grove cores, younger saplings at edges
    const roll = rand();
    let heightScale;
    if (roll < 0.24) {
      heightScale = 3.9 + rand() * 2.1; // young saplings
    } else if (roll < 0.72) {
      heightScale = 6.2 + rand() * 3.2; // mid canopy
    } else {
      heightScale = 9.4 + rand() * 4.0; // tall hero sakura trees
    }
    const widthScale = heightScale * (0.86 + rand() * 0.28);

    const minSpacing = heightScale < 6.0 ? 3.2 : inGrove ? 4.8 : 5.6;
    let tooClose = false;
    for (let i = 0; i < placements.length; i++) {
      const dx = x - placements[i].x;
      const dz = z - placements[i].z;
      if (dx * dx + dz * dz < minSpacing * minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const y = getGroundHeight(x, z);
    const slopeSink = (1.0 - normal.y) * 1.4;
    const tint = 0.84 + rand() * 0.24;

    placements.push({
      x,
      y: y - 0.26 - slopeSink,
      z,
      rotX: (rand() - 0.5) * 0.08 + normal.z * 0.05,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.08 - normal.x * 0.05,
      sx: widthScale,
      sy: heightScale,
      sz: widthScale,
      tintR: tint * (0.98 + rand() * 0.06),
      tintG: tint * (0.88 + rand() * 0.12),
      tintB: tint * (0.93 + rand() * 0.1),
    });

    if (distRoad < 28) {
      colliders.push({ x, z, radius: 0.36 * (heightScale / 8.5), kind: 'tree' });
    }
  }

  return { placements, colliders };
}

/**
 * Loads public/models/tree/sakura2.fbx (with bark05.png + Sakura_branch_new01.tga.png)
 * and renders the entire forest via InstancedMesh (separate trunk and blossom instanced meshes).
 */
export function createTrees(scene) {
  const group = new THREE.Group();
  group.name = 'trees';
  scene.add(group);

  const { placements, colliders } = generateTreePlacements(settings.trees.count);
  let trunkInstanced = null;
  let blossomInstanced = null;
  let trunkGeo = null;
  let blossomGeo = null;

  // Remap original FBX texture filenames to the actual extracted PNGs so zero 404s occur
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    const lower = url.toLowerCase();
    if (lower.includes('mossybark') || lower.includes('bark05')) {
      return '/models/tree/bark05.png';
    }
    if (lower.includes('sakura_branch')) {
      return '/models/tree/Sakura_branch_new01.tga.png';
    }
    return url;
  });

  const texLoader = new THREE.TextureLoader(manager);
  const barkMap = texLoader.load('/models/tree/bark05.png');
  barkMap.colorSpace = THREE.SRGBColorSpace;
  barkMap.wrapS = THREE.RepeatWrapping;
  barkMap.wrapT = THREE.RepeatWrapping;

  const blossomMap = texLoader.load('/models/tree/Sakura_branch_new01.tga.png');
  blossomMap.colorSpace = THREE.SRGBColorSpace;

  const trunkMat = new THREE.MeshStandardMaterial({
    name: 'sakuraBark',
    map: barkMap,
    color: 0x9b8c82,
    roughness: 0.92,
    metalness: 0.02,
  });

  const blossomMat = new THREE.MeshStandardMaterial({
    name: 'sakuraBlossoms',
    map: blossomMap,
    color: 0xffffff,
    alphaTest: 0.42, // crisp cutout petals with proper shadow casting
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.01,
  });

  const loader = new FBXLoader(manager);
  loader.load(
    '/models/tree/sakura2.fbx',
    (fbx) => {
      fbx.updateMatrixWorld(true);
      const meshes = [];
      fbx.traverse((obj) => {
        if (obj.isMesh) meshes.push(obj);
      });

      // Identify trunk (Object001 / fewer vertices) and blossoms (Object002 / more vertices)
      let rawTrunk = meshes.find((m) => /object001|trunk|bark/i.test(m.name));
      let rawBlossom = meshes.find((m) => /object002|branch|sakura|leaf/i.test(m.name));
      if (!rawTrunk || !rawBlossom) {
        const sorted = [...meshes].sort(
          (a, b) => a.geometry.attributes.position.count - b.geometry.attributes.position.count
        );
        rawTrunk = sorted[0];
        rawBlossom = sorted[sorted.length - 1];
      }

      trunkGeo = rawTrunk.geometry.clone();
      trunkGeo.applyMatrix4(rawTrunk.matrixWorld);
      blossomGeo = rawBlossom.geometry.clone();
      blossomGeo.applyMatrix4(rawBlossom.matrixWorld);

      // Compute full tree bounds and lower-trunk center so every tree sits centered on its roots
      trunkGeo.computeBoundingBox();
      blossomGeo.computeBoundingBox();
      const fullBox = trunkGeo.boundingBox.clone().union(blossomGeo.boundingBox);
      const totalHeight = Math.max(0.001, fullBox.max.y - fullBox.min.y);
      const minY = fullBox.min.y;

      // Center XZ around the base of the trunk (bottom 15% of trunk vertices)
      const baseCutY = minY + totalHeight * 0.15;
      const tPos = trunkGeo.attributes.position;
      let cx = 0;
      let cz = 0;
      let cCount = 0;
      for (let i = 0; i < tPos.count; i++) {
        if (tPos.getY(i) <= baseCutY) {
          cx += tPos.getX(i);
          cz += tPos.getZ(i);
          cCount++;
        }
      }
      if (cCount > 0) {
        cx /= cCount;
        cz /= cCount;
      } else {
        const fullCenter = fullBox.getCenter(new THREE.Vector3());
        cx = fullCenter.x;
        cz = fullCenter.z;
      }

      // Normalize both parts to unit height (1.0 m) with root origin at (0, 0, 0)
      const normScale = 1.0 / totalHeight;
      const normMat = new THREE.Matrix4()
        .makeScale(normScale, normScale, normScale)
        .multiply(new THREE.Matrix4().makeTranslation(-cx, -minY, -cz));

      trunkGeo.applyMatrix4(normMat);
      blossomGeo.applyMatrix4(normMat);
      if (!trunkGeo.attributes.normal) trunkGeo.computeVertexNormals();
      if (!blossomGeo.attributes.normal) blossomGeo.computeVertexNormals();

      trunkInstanced = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
      trunkInstanced.name = 'sakuraTrunks';

      blossomInstanced = new THREE.InstancedMesh(blossomGeo, blossomMat, placements.length);
      blossomInstanced.name = 'sakuraBlossoms';

      const dummy = new THREE.Object3D();
      const tintColor = new THREE.Color();

      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();

        trunkInstanced.setMatrixAt(i, dummy.matrix);
        blossomInstanced.setMatrixAt(i, dummy.matrix);

        // Subtle blush-white to rose-pink sakura variation per tree
        tintColor.setRGB(p.tintR, p.tintG, p.tintB);
        blossomInstanced.setColorAt(i, tintColor);
      }

      trunkInstanced.instanceMatrix.needsUpdate = true;
      blossomInstanced.instanceMatrix.needsUpdate = true;
      if (blossomInstanced.instanceColor) blossomInstanced.instanceColor.needsUpdate = true;

      group.add(trunkInstanced);
      group.add(blossomInstanced);
      applySettings();
    },
    undefined,
    (err) => {
      console.error('Failed to load /models/tree/sakura2.fbx:', err);
    }
  );

  function applySettings() {
    group.visible = settings.trees.enabled;
    const cast = settings.trees.castShadows && settings.shadows.enabled;
    if (trunkInstanced) {
      trunkInstanced.castShadow = cast;
      trunkInstanced.receiveShadow = settings.trees.receiveShadows;
    }
    if (blossomInstanced) {
      blossomInstanced.visible = settings.trees.blossomsEnabled;
      blossomInstanced.castShadow = cast;
      blossomInstanced.receiveShadow = settings.trees.receiveShadows;
    }
  }

  applySettings();

  return {
    group,
    colliders,
    count: placements.length,
    applySettings,
    dispose() {
      if (trunkGeo) trunkGeo.dispose();
      if (blossomGeo) blossomGeo.dispose();
      barkMap.dispose();
      blossomMap.dispose();
      trunkMat.dispose();
      blossomMat.dispose();
      scene.remove(group);
    },
  };
}
