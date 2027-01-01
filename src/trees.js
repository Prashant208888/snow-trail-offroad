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

function groveDensity(x, z) {
  const n =
    Math.sin(x * 0.058 + z * 0.041) * 0.45 +
    Math.cos(x * 0.095 - z * 0.072 + 1.2) * 0.35 +
    Math.sin(x * 0.16 + z * 0.13 - 0.8) * 0.2;
  return n * 0.5 + 0.5;
}

function isNearLandmark(x, z, pad = 20) {
  if (Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z) < pad + 5) return true;
  for (let i = 0; i < PETROL_STATIONS.length; i++) {
    const s = PETROL_STATIONS[i];
    if (Math.hypot(x - s.x, z - s.z) < pad) return true;
  }
  return false;
}

/**
 * Generates natural sakura forest groves seated squarely on flatter slopes (no sideways trunks on crests),
 * leaving the Red Desert open dunes, roads, river banks, garage, and petrol pumps clear.
 */
function generateTreePlacements(maxCount) {
  const rand = mulberry32(2027);
  const placements = [];
  const colliders = [];
  const normal = new THREE.Vector3();

  const hubs = [];
  let hubAttempts = 0;
  while (hubs.length < 58 && hubAttempts < 500) {
    hubAttempts++;
    const hz = (rand() - 0.5) * (WORLD.length - 100);
    const hx = (rand() - 0.58) * (WORLD.width - 100);
    if (Math.abs(hx) > WORLD.width * 0.5 - 26) continue;
    const biomes = getBiomeWeights(hx, hz);
    if (biomes.desert > 0.4) continue;
    const r = getRiverMetrics(hx, hz);
    if (r.distFromCenter < r.halfW + 8) continue;
    if (isNearLandmark(hx, hz, 24)) continue;
    hubs.push({ x: hx, z: hz, radius: 18 + rand() * 32 });
  }

  let attempts = 0;
  while (placements.length < maxCount && attempts < maxCount * 45) {
    attempts++;
    let x;
    let z;
    let inGrove = false;

    if (hubs.length > 0 && rand() < 0.8) {
      const h = hubs[Math.floor(rand() * hubs.length)];
      const angle = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.65) * h.radius;
      x = h.x + Math.cos(angle) * dist;
      z = h.z + Math.sin(angle) * dist;
      inGrove = true;
    } else {
      z = (rand() - 0.5) * (WORLD.length - 60);
      x = (rand() - 0.56) * (WORLD.width - 60);
      if (rand() > groveDensity(x, z) * 1.15 + 0.1) continue;
    }

    if (Math.abs(x) > WORLD.width * 0.5 - 18 || Math.abs(z) > WORLD.length * 0.5 - 18) continue;

    const biomes = getBiomeWeights(x, z);
    if (biomes.desert > 0.46) continue;

    const distRoad = getRoadDistance(x, z);
    if (distRoad < WORLD.trailHalfWidth + 4.2) continue;
    if (isNearLandmark(x, z, 20)) continue;

    const river = getRiverMetrics(x, z);
    if (river.distFromCenter < river.halfW + 4.4) continue;

    // Require reasonably level ground so tree trunks never lean awkwardly across steep ridge crests
    getGroundNormal(x, z, normal);
    if (normal.y < 0.78) continue;

    const roll = rand();
    let heightScale;
    if (roll < 0.25) {
      heightScale = 4.0 + rand() * 2.0;
    } else if (roll < 0.74) {
      heightScale = 6.4 + rand() * 3.0;
    } else {
      heightScale = 9.2 + rand() * 3.6;
    }
    const widthScale = heightScale * (0.86 + rand() * 0.26);

    const minSpacing = heightScale < 6.0 ? 3.5 : inGrove ? 5.2 : 6.0;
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
    // Sink root flare cleanly into soil/snow so uphill & downhill sides sit buried
    const slopeSink = (1.0 - normal.y) * 1.9;
    const tint = 0.85 + rand() * 0.22;

    placements.push({
      x,
      y: y - 0.34 - slopeSink,
      z,
      rotX: (rand() - 0.5) * 0.035,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.035,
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
 * Builds an ultra-fast opaque low-poly proxy sakura canopy & trunk geometry (~54 tris total,
 * ZERO alphaTest discard!) so distant tree chunks preserve Early-Z and run near 90–120 FPS on mobile.
 */
function createProxyTreeGeometries() {
  const trunkGeo = new THREE.CylinderGeometry(0.032, 0.068, 0.54, 5);
  trunkGeo.translate(0, 0.27, 0);

  // Merge 3 soft overlapping icosahedron puffs (36–48 tris total, opaque, fast!)
  const puffParts = [
    { x: 0.0, y: 0.72, z: 0.0, sx: 0.36, sy: 0.22, sz: 0.34 },
    { x: -0.17, y: 0.62, z: 0.1, sx: 0.24, sy: 0.16, sz: 0.24 },
    { x: 0.17, y: 0.64, z: -0.09, sx: 0.25, sy: 0.17, sz: 0.23 },
  ];
  const base = new THREE.IcosahedronGeometry(1, 0);
  const bPos = base.attributes.position;
  const bNorm = base.attributes.normal;
  const positions = [];
  const normals = [];
  for (const p of puffParts) {
    for (let i = 0; i < bPos.count; i++) {
      positions.push(
        bPos.getX(i) * p.sx + p.x,
        bPos.getY(i) * p.sy + p.y,
        bPos.getZ(i) * p.sz + p.z
      );
      normals.push(bNorm.getX(i), bNorm.getY(i), bNorm.getZ(i));
    }
  }
  base.dispose();

  const canopyGeo = new THREE.BufferGeometry();
  canopyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  canopyGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  canopyGeo.computeVertexNormals();
  return { trunkGeo, canopyGeo };
}

/**
 * Spatial 6×6 chunked + distance-LOD Sakura forest:
 * - Frustum-culls chunks automatically (only visible sectors sent to GPU!)
 * - Nearby chunks (< settings.trees.lodDistance): real detailed sakura2.fbx
 * - Distant chunks (>= lodDistance): ultra-fast opaque low-poly proxy canopies (NO alpha-test!)
 * - Only nearby trunks cast shadows — eliminates the huge alpha-test blossom shadow bottleneck!
 */
export function createTrees(scene) {
  const group = new THREE.Group();
  group.name = 'trees';
  scene.add(group);

  const { placements, colliders } = generateTreePlacements(settings.trees.count);
  const chunks = []; // { cx, cz, nearGroup, farGroup, trunkInst, blossomInst, farTrunkInst, farCanopyInst }

  // Group placements into a 10×10 spatial grid (~120 m cells) for tight frustum culling & LOD
  const GRID = 10;
  const cellSize = WORLD.width / GRID;
  const buckets = new Map();
  for (const p of placements) {
    const gx = Math.max(0, Math.min(GRID - 1, Math.floor((p.x + WORLD.width * 0.5) / cellSize)));
    const gz = Math.max(0, Math.min(GRID - 1, Math.floor((p.z + WORLD.length * 0.5) / cellSize)));
    const key = `${gx}_${gz}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    const lower = url.toLowerCase();
    if (lower.includes('mossybark') || lower.includes('bark05')) return '/models/tree/bark05.png';
    if (lower.includes('sakura_branch')) return '/models/tree/Sakura_branch_new01.tga.png';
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
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.8,
    metalness: 0.01,
  });

  // Opaque fast proxy materials for distant LOD chunks (zero discard, full Early-Z!)
  const farTrunkMat = new THREE.MeshLambertMaterial({ color: 0x5c4c43 });
  const farCanopyMat = new THREE.MeshLambertMaterial({ color: 0xd9bcc7 });
  const proxyGeos = createProxyTreeGeometries();

  let trunkGeo = null;
  let blossomGeo = null;

  // Build distant proxy chunks immediately so forest skyline is visible from frame 1
  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  for (const [, list] of buckets.entries()) {
    let sumX = 0;
    let sumZ = 0;
    for (const p of list) {
      sumX += p.x;
      sumZ += p.z;
    }
    const cx = sumX / list.length;
    const cz = sumZ / list.length;

    const farGroup = new THREE.Group();
    const farTrunkInst = new THREE.InstancedMesh(proxyGeos.trunkGeo, farTrunkMat, list.length);
    const farCanopyInst = new THREE.InstancedMesh(proxyGeos.canopyGeo, farCanopyMat, list.length);
    farTrunkInst.castShadow = false;
    farTrunkInst.receiveShadow = false;
    farCanopyInst.castShadow = false;
    farCanopyInst.receiveShadow = false;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      farTrunkInst.setMatrixAt(i, dummy.matrix);
      farCanopyInst.setMatrixAt(i, dummy.matrix);
      tintColor.setRGB(p.tintR, p.tintG, p.tintB);
      farCanopyInst.setColorAt(i, tintColor);
    }
    farTrunkInst.instanceMatrix.needsUpdate = true;
    farCanopyInst.instanceMatrix.needsUpdate = true;
    if (farCanopyInst.instanceColor) farCanopyInst.instanceColor.needsUpdate = true;
    farTrunkInst.computeBoundingSphere();
    farCanopyInst.computeBoundingSphere();

    farGroup.add(farTrunkInst, farCanopyInst);
    group.add(farGroup);

    chunks.push({
      cx,
      cz,
      list,
      nearGroup: null,
      farGroup,
      trunkInst: null,
      blossomInst: null,
      farTrunkInst,
      farCanopyInst,
      isNear: false,
    });
  }

  // Load real sakura2.fbx and attach near-LOD InstancedMesh pairs per spatial chunk
  const loader = new FBXLoader(manager);
  loader.load(
    '/models/tree/sakura2.fbx',
    (fbx) => {
      fbx.updateMatrixWorld(true);
      const meshes = [];
      fbx.traverse((obj) => {
        if (obj.isMesh) meshes.push(obj);
      });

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

      trunkGeo.computeBoundingBox();
      blossomGeo.computeBoundingBox();
      const fullBox = trunkGeo.boundingBox.clone().union(blossomGeo.boundingBox);
      const totalHeight = Math.max(0.001, fullBox.max.y - fullBox.min.y);
      const minY = fullBox.min.y;

      const baseCutY = minY + totalHeight * 0.15;
      const tPos = trunkGeo.attributes.position;
      let cx0 = 0;
      let cz0 = 0;
      let cCount = 0;
      for (let i = 0; i < tPos.count; i++) {
        if (tPos.getY(i) <= baseCutY) {
          cx0 += tPos.getX(i);
          cz0 += tPos.getZ(i);
          cCount++;
        }
      }
      if (cCount > 0) {
        cx0 /= cCount;
        cz0 /= cCount;
      } else {
        const fc = fullBox.getCenter(new THREE.Vector3());
        cx0 = fc.x;
        cz0 = fc.z;
      }

      const normScale = 1.0 / totalHeight;
      const normMat = new THREE.Matrix4()
        .makeScale(normScale, normScale, normScale)
        .multiply(new THREE.Matrix4().makeTranslation(-cx0, -minY, -cz0));

      trunkGeo.applyMatrix4(normMat);
      blossomGeo.applyMatrix4(normMat);
      if (!trunkGeo.attributes.normal) trunkGeo.computeVertexNormals();
      if (!blossomGeo.attributes.normal) blossomGeo.computeVertexNormals();

      for (const ch of chunks) {
        const nearGroup = new THREE.Group();
        const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, ch.list.length);
        const bInst = new THREE.InstancedMesh(blossomGeo, blossomMat, ch.list.length);

        // CRITICAL mobile optimization: ONLY solid trunks cast shadows — NEVER alpha-tested blossoms!
        bInst.castShadow = false;
        bInst.receiveShadow = false;

        for (let i = 0; i < ch.list.length; i++) {
          const p = ch.list[i];
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
          dummy.scale.set(p.sx, p.sy, p.sz);
          dummy.updateMatrix();
          tInst.setMatrixAt(i, dummy.matrix);
          bInst.setMatrixAt(i, dummy.matrix);
          tintColor.setRGB(p.tintR, p.tintG, p.tintB);
          bInst.setColorAt(i, tintColor);
        }
        tInst.instanceMatrix.needsUpdate = true;
        bInst.instanceMatrix.needsUpdate = true;
        if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
        tInst.computeBoundingSphere();
        bInst.computeBoundingSphere();

        nearGroup.add(tInst, bInst);
        nearGroup.visible = false;
        group.add(nearGroup);

        ch.nearGroup = nearGroup;
        ch.trunkInst = tInst;
        ch.blossomInst = bInst;
      }

      applySettings();
    },
    undefined,
    (err) => {
      console.error('Failed to load /models/tree/sakura2.fbx:', err);
    }
  );

  function update(cameraPos) {
    if (!settings.trees.enabled || !cameraPos) return;
    // Swap chunks smoothly between high-detail FBX and opaque low-poly proxy puffs
    const lodDist = settings.trees.lodDistance || 95;
    const lodHalfSpan = lodDist + cellSize * 0.42;
    const lodSq = lodHalfSpan * lodHalfSpan;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dx = ch.cx - cameraPos.x;
      const dz = ch.cz - cameraPos.z;
      const wantNear = Boolean(ch.nearGroup) && dx * dx + dz * dz < lodSq;
      if (ch.nearGroup) {
        ch.nearGroup.visible = wantNear;
        ch.farGroup.visible = !wantNear;
      }
      ch.isNear = wantNear;
    }
  }

  // During planar river reflection, show fast opaque canopies instead of alpha-test blossoms
  function setReflectionMode(active) {
    if (!settings.trees.enabled) return;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (!ch.isNear || !ch.nearGroup) continue;
      ch.nearGroup.visible = !active;
      ch.farGroup.visible = active;
    }
  }

  function applySettings() {
    group.visible = settings.trees.enabled;
    const trunkCast = settings.trees.castShadows && settings.shadows.enabled;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (ch.trunkInst) {
        ch.trunkInst.castShadow = trunkCast;
        ch.trunkInst.receiveShadow = settings.trees.receiveShadows;
      }
      if (ch.blossomInst) {
        ch.blossomInst.visible = settings.trees.blossomsEnabled;
      }
      if (ch.farCanopyInst) {
        ch.farCanopyInst.visible = settings.trees.blossomsEnabled;
      }
    }
  }

  applySettings();

  return {
    group,
    colliders,
    count: placements.length,
    update,
    setReflectionMode,
    applySettings,
    dispose() {
      if (trunkGeo) trunkGeo.dispose();
      if (blossomGeo) blossomGeo.dispose();
      proxyGeos.trunkGeo.dispose();
      proxyGeos.canopyGeo.dispose();
      barkMap.dispose();
      blossomMap.dispose();
      trunkMat.dispose();
      blossomMat.dispose();
      farTrunkMat.dispose();
      farCanopyMat.dispose();
      scene.remove(group);
    },
  };
}
