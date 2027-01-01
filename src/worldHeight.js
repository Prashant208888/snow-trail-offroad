import * as THREE from 'three';
import { settings } from './settings.js';

/**
 * Large 1200 × 1200 m multi-biome open-world map (1 unit = 1 metre).
 * - Snow Alpine (North & Central)
 * - Red Desert / Canyon Dunes (East)
 * - Sakura Forest & Dirt Valley (West)
 * - Central Winding River crossing East-West (0.68 m deep, ~23 m wide ford)
 */
export const WORLD = {
  width: 1200, // X span (-600 .. +600)
  length: 1200, // Z span (-600 .. +600)
  trailHalfWidth: 4.8,
  trailStartZ: 112,
  trailEndZ: -420,
  riverWaterY: 0.0,
  riverHalfWidth: 11.5, // ~23 m wide water surface
  riverBankWidth: 19.5,
  riverMaxDepth: 0.68, // 0.5–0.8 m deep rocky mountain ford
};

export const GARAGE_SITE = {
  id: 'garage',
  name: 'Azamgarh Base Garage',
  x: 10,
  z: 112,
  yaw: Math.PI / 2, // Open bay faces +X directly onto main road
  radius: 9.0,
};

export const PETROL_STATIONS = [
  { id: 'pump_alpine', name: 'Alpine Base Fuel', biome: 'snow', x: 13, z: 76, yaw: Math.PI / 2, radius: 8.0 },
  { id: 'pump_north', name: 'Snow Pass Fuel', biome: 'snow', x: 26, z: -264, yaw: 0, radius: 8.0 },
  { id: 'pump_desert', name: 'Desert Oasis Fuel', biome: 'desert', x: 250, z: 164, yaw: 0, radius: 8.0 },
  { id: 'pump_forest', name: 'Sakura Valley Fuel', biome: 'forest', x: -234, z: 122, yaw: -Math.PI / 2, radius: 8.0 },
];

export const TRAIL_ROCK_PATCHES = [
  { z: 68, offsetX: -1.1, rx: 3.6, rz: 7.8, angle: 0.14 },
  { z: 34, offsetX: 0.8, rx: 3.8, rz: 7.4, angle: -0.18 },
  { z: -38, offsetX: 0.7, rx: 3.7, rz: 7.2, angle: -0.15 },
  { z: -92, offsetX: -1.2, rx: 3.5, rz: 7.0, angle: 0.22 },
  { z: -158, offsetX: 0.6, rx: 4.0, rz: 8.2, angle: -0.1 },
  { z: -214, offsetX: -0.9, rx: 3.6, rz: 7.8, angle: 0.16 },
].map((p) => ({
  ...p,
  x: getTrailCenterX(p.z) + p.offsetX,
  cos: Math.cos(-p.angle),
  sin: Math.sin(-p.angle),
}));

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Main North-South scenic road centerline X(z).
 */
export function getTrailCenterX(z) {
  return 24.0 * Math.sin(z * 0.0115) + 9.0 * Math.sin(z * 0.026);
}

export function getTrailDerivativeX(z) {
  return 24.0 * 0.0115 * Math.cos(z * 0.0115) + 9.0 * 0.026 * Math.cos(z * 0.026);
}

export function getTrailTangent(z) {
  const dx = getTrailDerivativeX(z);
  return new THREE.Vector2(-dx, -1.0).normalize();
}

export function getTrailYaw(z) {
  const t = getTrailTangent(z);
  return Math.atan2(-t.x, -t.y);
}

/**
 * Central winding East-West river centerline Z(x).
 */
export function getRiverCenterZ(x) {
  return Math.sin(x * 0.011) * 14.0 + Math.sin(x * 0.029 + 0.5) * 4.2;
}

/**
 * Cross-world open-world loop road distances:
 * - Main North-South Spine: x ≈ getTrailCenterX(z)
 * - South Cross-Biome Highway: z ≈ 168 + sin(x * 0.008) * 26  (links Forest -> Garage -> Desert)
 * - North Highland Loop: z ≈ -268 + cos(x * 0.009) * 22       (links Forest -> Snow Pass -> Desert)
 * - East Desert Dunes Track: x ≈ 265 + sin(z * 0.01) * 28     (links South Hwy <-> North Loop)
 * - West Sakura Valley Track: x ≈ -255 + cos(z * 0.011) * 28  (links South Hwy <-> North Loop)
 */
export function getSouthRoadZ(x) {
  return 168 + Math.sin(x * 0.0085) * 24;
}

export function getNorthRoadZ(x) {
  return -268 + Math.cos(x * 0.009) * 20;
}

export function getEastRoadX(z) {
  return 265 + Math.sin(z * 0.01) * 24;
}

export function getWestRoadX(z) {
  return -255 + Math.cos(z * 0.0105) * 24;
}

export function getRoadDistance(x, z) {
  let d = Infinity;
  // Main North-South road (runs z: -380 .. +360)
  if (z > -380 && z < 360) {
    d = Math.min(d, Math.abs(x - getTrailCenterX(z)));
  }
  // South cross-biome loop highway (runs x: -320 .. +340)
  if (x > -320 && x < 340) {
    d = Math.min(d, Math.abs(z - getSouthRoadZ(x)));
  }
  // North highland loop (runs x: -310 .. +330)
  if (x > -310 && x < 330) {
    d = Math.min(d, Math.abs(z - getNorthRoadZ(x)));
  }
  // East desert loop track (runs z: -290 .. +195)
  if (z > -290 && z < 195) {
    d = Math.min(d, Math.abs(x - getEastRoadX(z)));
  }
  // West forest valley loop track (runs z: -290 .. +195)
  if (z > -290 && z < 195) {
    d = Math.min(d, Math.abs(x - getWestRoadX(z)));
  }
  return d;
}

/**
 * Smooth multi-biome blend weights at world (x, z):
 *  - desert: warm golden/terracotta dunes in the East (+X)
 *  - forest: mossy earth & sakura dirt valley in the West (-X)
 *  - snow:   alpine snow peaks & plains across Center/North
 */
export function getBiomeWeights(x, z) {
  const warp = Math.sin(x * 0.008 + z * 0.006) * 42 + Math.cos(x * 0.015 - z * 0.013) * 18;
  const wx = x + warp;

  const desert = smoothstep(75, 220, wx);
  const forest = 1.0 - smoothstep(-210, -70, wx);
  const snow = clamp(1.0 - Math.max(desert, forest) * 0.92, 0.0, 1.0);

  const sum = desert + forest + snow || 1;
  return {
    desert: desert / sum,
    forest: forest / sum,
    snow: snow / sum,
  };
}

export function getDominantBiome(x, z) {
  const b = getBiomeWeights(x, z);
  if (b.desert >= b.forest && b.desert >= b.snow) return 'desert';
  if (b.forest >= b.snow && b.forest >= b.desert) return 'forest';
  return 'snow';
}

function fbmWave(x, z) {
  return (
    Math.sin(x * 0.029 + z * 0.021) * 0.52 +
    Math.cos(x * 0.058 - z * 0.047 + 1.3) * 0.28 +
    Math.sin(x * 0.11 + z * 0.092 - 0.7) * 0.13 +
    Math.cos(x * 0.22 - z * 0.19 + 2.1) * 0.07
  );
}

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function getRockPatchWeight(x, z) {
  if (!settings.terrain.rockPatchesOnTrail) return 0;
  let maxW = 0;
  for (let i = 0; i < TRAIL_ROCK_PATCHES.length; i++) {
    const p = TRAIL_ROCK_PATCHES[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const lx = dx * p.cos - dz * p.sin;
    const lz = dx * p.sin + dz * p.cos;
    const d = Math.hypot(lx / p.rx, lz / p.rz);
    if (d < 1.15) {
      const warp = 0.12 * Math.sin(x * 0.9 + z * 0.7) + 0.07 * Math.cos(x * 1.7 - z * 1.3);
      const w = 1.0 - smoothstep(0.55, 1.05, d + warp);
      if (w > maxW) maxW = w;
    }
  }
  return maxW;
}

export function getRiverMetrics(x, z) {
  const riverZ = getRiverCenterZ(x);
  const distFromCenter = Math.abs(z - riverZ);
  const halfW = WORLD.riverHalfWidth + Math.sin(x * 0.045) * 2.1;
  return {
    riverZ,
    distFromCenter,
    halfW,
    channelT: clamp(distFromCenter / halfW, 0, 1),
    bankT: clamp(distFromCenter / WORLD.riverBankWidth, 0, 1),
  };
}

/**
 * Layered wind-carved 3D drifts across snow & subtle rolling dunes in desert.
 */
export function getSnowDriftHeight(x, z, distTrail) {
  if (!settings.terrain.snowDriftsEnabled) return 0;
  const biomes = getBiomeWeights(x, z);

  const wx = x * 0.055 + z * 0.024;
  const wz = z * 0.044 - x * 0.019;
  let n = 0;
  n += valueNoise2(wx, wz) * 0.56;
  n += valueNoise2(wx * 2.13 + 7.4, wz * 2.13 + 3.1) * 0.27;
  n += valueNoise2(wx * 4.27 + 19.2, wz * 4.27 + 11.7) * 0.12;
  n += valueNoise2(wx * 8.4 + 31.1, wz * 8.4 + 27.3) * 0.05;

  const ripple = (valueNoise2(x * 0.36 + z * 0.12, z * 0.22 - x * 0.08) - 0.5) * 0.12;
  const outsideMask = smoothstep(WORLD.trailHalfWidth - 1.2, WORLD.trailHalfWidth + 6.5, distTrail);

  // Sweeping desert dunes in East biome
  const duneWave = Math.sin(x * 0.048 + z * 0.019 + n * 2.2) * 0.5 + 0.5;
  const desertH = (Math.pow(duneWave, 1.35) * 4.2 - 0.6) * outsideMask * biomes.desert;

  // Crisp alpine snow drifts in Snow/Forest
  const snowBillow = Math.pow(Math.max(0, n), 1.32) * 1.8 - 0.26;
  const snowH = ((n - 0.48) * 0.16 * (1 - outsideMask) + (snowBillow + ripple) * outsideMask) * (1 - biomes.desert * 0.75);

  return desertH + snowH;
}

/**
 * Twin 3D tyre ruts along the main North-South snow trail.
 */
export function getRutInfo(x, z, trailX = getTrailCenterX(z), rockPatch = -1, river = null) {
  if (!settings.terrain.snowRutsEnabled) {
    return { displacement: 0, troughMask: 0, edgeMask: 0, treadValue: 0, activeMask: 0 };
  }

  const rawDx = x - trailX;
  const maxCheck = settings.terrain.rutTrackOffset + 1.5;
  if (Math.abs(rawDx) > maxCheck + 1.4 || Math.abs(z) > 375) {
    return { displacement: 0, troughMask: 0, edgeMask: 0, treadValue: 0, activeMask: 0 };
  }

  const slope = getTrailDerivativeX(z);
  const invLen = 1 / Math.sqrt(1 + slope * slope);
  const perpX = rawDx * invLen;
  const trackOffset = settings.terrain.rutTrackOffset;
  const absPerp = Math.abs(perpX);
  const u = absPerp - trackOffset;
  const absU = Math.abs(u);
  if (absU > 0.92) {
    return { displacement: 0, troughMask: 0, edgeMask: 0, treadValue: 0, activeMask: 0 };
  }

  const rMetrics = river || getRiverMetrics(x, z);
  const riverFade = smoothstep(rMetrics.halfW + 0.8, rMetrics.halfW + 5.2, rMetrics.distFromCenter);
  const rp = rockPatch >= 0 ? rockPatch : getRockPatchWeight(x, z);
  const rockFade = 1.0 - smoothstep(0.18, 0.58, rp);
  const endFade = 1.0 - smoothstep(350, 375, Math.abs(z));
  // Keep garage entrance smooth
  const gFade = smoothstep(10, 22, Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z));
  const activeMask = riverFade * rockFade * endFade * gFade;

  if (activeMask <= 0.001) {
    return { displacement: 0, troughMask: 0, edgeMask: 0, treadValue: 0, activeMask: 0 };
  }

  const troughMask = 1.0 - smoothstep(0.18, 0.39, absU);
  const edgeOuter = Math.exp(-Math.pow((absU - 0.5) / 0.14, 2));
  const edgeNoise = 0.82 + 0.36 * valueNoise2(x * 1.9, z * 0.85);
  const edgeMask = edgeOuter * edgeNoise * (1.0 - troughMask * 0.85);
  const centerCrown = Math.exp(-Math.pow(absPerp / 0.38, 2)) * 0.04;

  const phase = z * (Math.PI * 2 / 0.56) + Math.abs(u) * 8.5 + (perpX >= 0 ? 0.0 : 1.1);
  const treadBlock = clamp(Math.cos(phase) * 1.35, -1, 1) * 0.5 + 0.5;
  const treadFloorMask = 1.0 - smoothstep(0.14, 0.28, absU);
  const treadValue = treadBlock * treadFloorMask;

  const displacement = (
    -settings.terrain.rutDepth * troughMask +
    settings.terrain.rutEdgeRaise * edgeMask +
    centerCrown -
    settings.terrain.rutTreadDepth * treadValue
  ) * activeMask;

  return {
    displacement,
    troughMask: troughMask * activeMask,
    edgeMask: edgeMask * activeMask,
    treadValue: treadValue * activeMask,
    activeMask,
  };
}

/**
 * Returns flat pad height blend for garage & petrol pump stations so concrete slabs sit flush.
 */
function getPadFlattenMask(x, z) {
  let mask = 0;
  const gDist = Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z);
  if (gDist < 24) mask = Math.max(mask, 1.0 - smoothstep(10, 24, gDist));
  for (let i = 0; i < PETROL_STATIONS.length; i++) {
    const s = PETROL_STATIONS[i];
    const sd = Math.hypot(x - s.x, z - s.z);
    if (sd < 20) mask = Math.max(mask, 1.0 - smoothstep(8.5, 20, sd));
  }
  return mask;
}

/**
 * THE SINGLE SHARED GROUND HEIGHT FUNCTION across the entire 1200 × 1200 m open world.
 */
export function getGroundHeight(x, z) {
  const trailX = getTrailCenterX(z);
  const distRoad = getRoadDistance(x, z);
  const river = getRiverMetrics(x, z);
  const biomes = getBiomeWeights(x, z);

  // Broad rolling valley away from central river
  const valleyDist = Math.abs(river.riverZ - z);
  const valleyRise = smoothstep(8, 72, valleyDist) * 3.8 + smoothstep(85, 360, valleyDist) * 4.2;

  // Natural open-world hills (much gentler inside the driveable bowl, rising near outer perimeter)
  const edgeDist = Math.max(Math.abs(x) / 600, Math.abs(z) / 600);
  const rimBowl = smoothstep(0.68, 1.0, edgeDist) * 34.0;

  const roadClear = smoothstep(WORLD.trailHalfWidth + 0.5, WORLD.trailHalfWidth + 30, distRoad);
  const hillNoise = fbmWave(x, z) * 0.5 + 0.5;
  const openHills = roadClear * (1.2 + hillNoise * (biomes.desert * 6.5 + biomes.forest * 8.2 + biomes.snow * 10.5));

  const snowDrifts = getSnowDriftHeight(x, z, distRoad);

  const bumps =
    (Math.sin(z * 0.11) * 0.18 + Math.cos(z * 0.24 + x * 0.15) * 0.09) *
    smoothstep(WORLD.riverHalfWidth, WORLD.riverBankWidth + 10, valleyDist);

  // Flatten slightly around Garage and Petrol Stations
  const padMask = getPadFlattenMask(x, z);

  let h = 1.05 + valleyRise + rimBowl + openHills * (1 - padMask * 0.88) + snowDrifts * (1 - padMask * 0.92) + bumps * (1 - padMask);

  // Exposed dark rock patches along main road
  const rockPatch = getRockPatchWeight(x, z);
  if (rockPatch > 0.01) {
    h += rockPatch * (0.09 + 0.04 * Math.sin(x * 1.1 + z * 0.9));
  }

  // Real 3D displaced twin tyre ruts along the snow spine road
  const rut = getRutInfo(x, z, trailX, rockPatch, river);
  h += rut.displacement;

  // Natural river bed carved to -0.68 m across the entire world
  const carveMask = 1.0 - smoothstep(river.halfW * 0.48, WORLD.riverBankWidth + 5.5, river.distFromCenter);
  const bedShape = -WORLD.riverMaxDepth * (1.0 - Math.pow(smoothstep(0, river.halfW * 0.95, river.distFromCenter), 2));
  const pebbleRipple = 0.035 * Math.sin(x * 0.72 + z * 0.58) * Math.cos(x * 0.35 - z * 0.85);
  h = h * (1.0 - carveMask) + (bedShape + pebbleRipple) * carveMask;

  return h;
}

export function getGroundNormal(x, z, target = new THREE.Vector3()) {
  const eps = 0.4;
  const hL = getGroundHeight(x - eps, z);
  const hR = getGroundHeight(x + eps, z);
  const hD = getGroundHeight(x, z - eps);
  const hU = getGroundHeight(x, z + eps);
  target.set(hL - hR, 2 * eps, hD - hU).normalize();
  return target;
}

/**
 * Classifies ground surface at (x, z) across ALL biomes for physics grip, drag & particles.
 */
export function getSurfaceInfo(x, z) {
  const distRoad = getRoadDistance(x, z);
  const height = getGroundHeight(x, z);
  const river = getRiverMetrics(x, z);
  const biome = getDominantBiome(x, z);

  const waterDepth =
    settings.river.enabled && river.distFromCenter < river.halfW + 2.2
      ? Math.max(0, WORLD.riverWaterY - height)
      : 0;
  const inRiver = waterDepth > 0.03;

  const trailBlend = 1.0 - smoothstep(WORLD.trailHalfWidth - 1.2, WORLD.trailHalfWidth + 1.0, distRoad);
  const rockPatch = getRockPatchWeight(x, z);
  const normal = getGroundNormal(x, z);
  const slopeRock = smoothstep(0.75, 0.56, normal.y) * (1.0 - trailBlend);

  if (inRiver) {
    return {
      type: 'river',
      biome,
      label: 'River Crossing',
      grip: settings.physics.riverGrip,
      drag: 0.72 + waterDepth * 2.45,
      waterDepth,
      trailBlend,
      rockBlend: 0.9,
      inRiver: true,
    };
  }

  if (rockPatch > 0.42 || slopeRock > 0.5) {
    return {
      type: 'rock',
      biome,
      label: 'Dark Rock',
      grip: settings.physics.rockGrip,
      drag: 0.06,
      waterDepth: 0,
      trailBlend,
      rockBlend: Math.max(rockPatch, slopeRock),
      inRiver: false,
    };
  }

  if (biome === 'desert') {
    return {
      type: trailBlend > 0.45 ? 'dirt' : 'sand',
      biome: 'desert',
      label: trailBlend > 0.45 ? 'Desert Track' : 'Red Dunes',
      grip: trailBlend > 0.45 ? 0.84 : 0.52,
      drag: trailBlend > 0.45 ? 0.09 : 0.24,
      waterDepth: 0,
      trailBlend,
      rockBlend: slopeRock,
      inRiver: false,
    };
  }

  if (biome === 'forest') {
    return {
      type: trailBlend > 0.45 ? 'dirt' : 'mud',
      biome: 'forest',
      label: trailBlend > 0.45 ? 'Forest Dirt Road' : 'Forest Floor',
      grip: trailBlend > 0.45 ? 0.88 : 0.62,
      drag: trailBlend > 0.45 ? 0.08 : 0.2,
      waterDepth: 0,
      trailBlend,
      rockBlend: slopeRock,
      inRiver: false,
    };
  }

  if (trailBlend > 0.45) {
    return {
      type: 'packed',
      biome: 'snow',
      label: 'Packed Snow Trail',
      grip: settings.physics.packedSnowGrip,
      drag: 0.12,
      waterDepth: 0,
      trailBlend,
      rockBlend: Math.max(rockPatch, slopeRock),
      inRiver: false,
    };
  }

  return {
    type: 'snow',
    biome: 'snow',
    label: 'Deep Snow',
    grip: settings.physics.snowGrip,
    drag: 0.26,
    waterDepth: 0,
    trailBlend,
    rockBlend: Math.max(rockPatch, slopeRock),
    inRiver: false,
  };
}
