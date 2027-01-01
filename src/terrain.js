import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { settings } from './settings.js';
import {
  WORLD,
  GARAGE_SITE,
  PETROL_STATIONS,
  getGroundHeight,
  getGroundNormal,
  getTrailCenterX,
  getRoadDistance,
  getBiomeWeights,
  getRockPatchWeight,
  getRiverMetrics,
  getRutInfo,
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
 * Generates a tileable procedural bump + roughness texture for subtle snow & rock micro-detail.
 */
function createSnowMicroTextures() {
  const size = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');
  const bImg = bCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const rand = mulberry32(4201);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      // Seamless multi-frequency ripple + sparkle grain
      const drift =
        Math.sin(u * 3 + Math.sin(v * 2) * 0.8) * 18 +
        Math.cos(v * 5 + Math.cos(u * 3) * 0.6) * 12;
      const grain = (rand() - 0.5) * 44;
      const val = Math.max(0, Math.min(255, Math.round(128 + drift + grain)));
      bImg.data[idx] = val;
      bImg.data[idx + 1] = val;
      bImg.data[idx + 2] = val;
      bImg.data[idx + 3] = 255;

      // Occasional crisp ice sparkle (lower roughness), mostly powdery matte snow (high roughness)
      const sparkle = rand() > 0.965 ? -85 : 0;
      const rVal = Math.max(95, Math.min(248, Math.round(212 + (rand() - 0.5) * 28 + sparkle)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(36, 36);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(36, 36);

  return { bumpMap, roughnessMap };
}

/**
 * Loads the optimized snow_mountain.glb (plinth stripped, 16.2k tris, vertex colors)
 * and rings the entire 360° horizon of the 1200×1200 m open-world valley with towering alpine massifs.
 */
function createDistantPeaks() {
  const peaksGroup = new THREE.Group();
  peaksGroup.name = 'distantPeaks';

  const rand = mulberry32(9001);
  const peakCount = settings.terrain.peakCount || 16;

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    '/models/mountain/snow_mountain.glb',
    (gltf) => {
      let srcMesh = null;
      gltf.scene.traverse((child) => {
        if (!srcMesh && child.isMesh) srcMesh = child;
      });
      if (!srcMesh) return;

      const geo = srcMesh.geometry.clone();
      if (!geo.attributes.normal) geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        name: 'snowMountainRange',
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.03,
        color: 0xf4f8fc,
      });

      const instanced = new THREE.InstancedMesh(geo, mat, peakCount);
      instanced.name = 'snowMountainRangeInstanced';
      instanced.receiveShadow = false;
      instanced.castShadow = false;

      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();

      for (let i = 0; i < peakCount; i++) {
        const angle = (i / peakCount) * Math.PI * 2 + (rand() - 0.5) * 0.1;
        const radiusX = 720 + rand() * 200;
        const radiusZ = 720 + rand() * 200;

        // Broad dramatic alpine & canyon rim massifs around the 1200 m basin
        const scaleXZ = 48 + rand() * 28;
        const scaleY = 36 + rand() * 26;

        const px = Math.cos(angle) * radiusX;
        const pz = Math.sin(angle) * radiusZ;
        dummy.position.set(px, -22 - rand() * 14, pz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(scaleXZ * (0.9 + rand() * 0.25), scaleY, scaleXZ * (0.9 + rand() * 0.25));
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);

        // Warm ochre desert peaks on East horizon, crisp alpine snow peaks North/West
        const b = 0.88 + rand() * 0.14;
        if (px > 340) {
          tint.setRGB(b * 1.06, b * 0.86, b * 0.72);
        } else {
          tint.setRGB(b * 0.96, b * 0.99, b * 1.04);
        }
        instanced.setColorAt(i, tint);
      }

      instanced.instanceMatrix.needsUpdate = true;
      if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
      peaksGroup.add(instanced);
    },
    undefined,
    (err) => {
      console.error('Failed to load /models/mountain/snow_mountain.glb:', err);
    }
  );

  return peaksGroup;
}

/**
 * Wooden guideposts marking the shallow river ford crossings (open-world landmarks).
 */
function createTrailMarkers() {
  const markers = new THREE.Group();
  markers.name = 'trailMarkers';

  const postGeo = new THREE.BoxGeometry(0.18, 2.2, 0.18);
  const bannerGeo = new THREE.BoxGeometry(0.12, 0.32, 0.65);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2d, roughness: 0.92, metalness: 0.02 });
  const fordMat = new THREE.MeshStandardMaterial({ color: 0x2d8ab8, roughness: 0.62, metalness: 0.05 });

  // Place pairs of guide stakes just before and after the main river ford
  const zPositions = [
    { z: 26, mat: fordMat },
    { z: -26, mat: fordMat },
  ];

  for (const cfg of zPositions) {
    const cx = getTrailCenterX(cfg.z);
    for (const side of [-1, 1]) {
      const px = cx + side * (WORLD.trailHalfWidth + 0.75);
      const py = getGroundHeight(px, cfg.z);
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, py + 0.95, cfg.z);
      post.castShadow = settings.shadows.enabled;
      post.receiveShadow = true;
      markers.add(post);

      const flag = new THREE.Mesh(bannerGeo, cfg.mat);
      flag.position.set(px - side * 0.25, py + 1.85, cfg.z);
      flag.rotation.y = Math.PI / 2;
      flag.castShadow = settings.shadows.enabled;
      markers.add(flag);
    }
  }

  return markers;
}

/**
 * Creates the multi-biome ground mesh, high-res snow trail ribbon, InstancedMesh rocks, and distant mountain ring.
 */
export function createTerrain(scene, snowDeform = null) {
  const group = new THREE.Group();
  group.name = 'terrain';

  const segX = settings.terrain.segmentsX;
  const segZ = settings.terrain.segmentsZ;

  // High-resolution trail ribbon along the main North-South snow road (z: -320 .. +320)
  const ribbonHalfWidth = WORLD.trailHalfWidth + 0.7; // 5.5 m
  const ribbonHalfLength = 320;
  const crossOffsets = [];
  for (let x = -ribbonHalfWidth; x < -2.2 - 0.001; x += 0.32) crossOffsets.push(x);
  for (let x = -2.2; x <= 2.2 + 0.001; x += settings.terrain.trailCrossSpacing) crossOffsets.push(x);
  for (let x = 2.5; x <= ribbonHalfWidth + 0.001; x += 0.32) crossOffsets.push(Math.min(x, ribbonHalfWidth));
  const ribbonCrossSegs = crossOffsets.length - 1;
  const alongStep = Math.max(settings.terrain.trailAlongSpacing, 0.38);
  const ribbonAlongSegs = Math.round((ribbonHalfLength * 2) / alongStep);

  const groundGeo = new THREE.PlaneGeometry(WORLD.width, WORLD.length, segX, segZ);
  groundGeo.rotateX(-Math.PI / 2);
  const groundColors = new Float32Array(groundGeo.attributes.position.count * 3);
  groundGeo.setAttribute('color', new THREE.BufferAttribute(groundColors, 3));

  // Build indexed BufferGeometry for the high-res curved trail ribbon (Uint32 indices for >65k verts)
  const rCols = ribbonCrossSegs + 1;
  const rRows = ribbonAlongSegs + 1;
  const rVertCount = rCols * rRows;
  const rPositions = new Float32Array(rVertCount * 3);
  const rColors = new Float32Array(rVertCount * 3);
  const rUvs = new Float32Array(rVertCount * 2);
  const rIndices = new Uint32Array(ribbonCrossSegs * ribbonAlongSegs * 6);

  let ptr = 0;
  for (let iz = 0; iz < ribbonAlongSegs; iz++) {
    const rowA = iz * rCols;
    const rowB = (iz + 1) * rCols;
    for (let ix = 0; ix < ribbonCrossSegs; ix++) {
      const a = rowA + ix;
      const b = rowA + ix + 1;
      const c = rowB + ix;
      const d = rowB + ix + 1;
      // Right-handed CCW upward (+Y) normal winding
      rIndices[ptr++] = a;
      rIndices[ptr++] = c;
      rIndices[ptr++] = b;
      rIndices[ptr++] = b;
      rIndices[ptr++] = c;
      rIndices[ptr++] = d;
    }
  }

  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(rPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(rColors, 3));
  trailGeo.setAttribute('uv', new THREE.BufferAttribute(rUvs, 2));
  trailGeo.setIndex(new THREE.BufferAttribute(rIndices, 1));

  // Multi-biome palette tuned for golden sunset lighting (no blown-out white)
  const deepSnowCol = new THREE.Color(0xdbe6f2);
  const packedSnowCol = new THREE.Color(0xc5d3e2);
  const desertSandCol = new THREE.Color(0xd19a5e);
  const desertTrackCol = new THREE.Color(0xa67140);
  const forestFloorCol = new THREE.Color(0x3f4e31);
  const forestTrackCol = new THREE.Color(0x6c5742);
  const bermSnowCol = new THREE.Color(0xe5edf7);
  const rutShadeCol = new THREE.Color(0x9fb2c7);
  const darkRockCol = new THREE.Color(0x30363e);
  const desertRockCol = new THREE.Color(0x7c4c30);
  const wetRockCol = new THREE.Color(0x21272e);
  const bankSlushCol = new THREE.Color(0x6d7d8e);
  const tmpColor = new THREE.Color();
  const baseBiomeCol = new THREE.Color();
  const trackBiomeCol = new THREE.Color();
  const normal = new THREE.Vector3();

  function populateTerrainMeshes() {
    // 1. Coarse outer terrain (includes Snow Alpine, Red Desert Dunes, Sakura Forest, all 5 loop roads)
    const gPos = groundGeo.attributes.position;
    const gCol = groundGeo.attributes.color;
    for (let i = 0; i < gPos.count; i++) {
      const x = gPos.getX(i);
      const z = gPos.getZ(i);
      const trailX = getTrailCenterX(z);
      const distTrail = Math.abs(x - trailX);
      const distRoad = getRoadDistance(x, z);
      const biomes = getBiomeWeights(x, z);
      let y = getGroundHeight(x, z);

      // Gently tuck coarse mesh under the high-res spine snow ribbon center (avoids dark bank seam!)
      if (Math.abs(z) < ribbonHalfLength - 0.5 && distTrail < ribbonHalfWidth - 0.35) {
        const tuck = 1.0 - THREE.MathUtils.smoothstep(distTrail, ribbonHalfWidth - 1.8, ribbonHalfWidth - 0.35);
        y -= tuck * 0.045;
      }
      gPos.setY(i, y);

      const trailMask = 1.0 - THREE.MathUtils.smoothstep(distRoad, WORLD.trailHalfWidth - 1.2, WORLD.trailHalfWidth + 1.2);
      const rockPatch = getRockPatchWeight(x, z);
      const river = getRiverMetrics(x, z);
      const wetMask = 1.0 - THREE.MathUtils.smoothstep(y - WORLD.riverWaterY, -0.05, 0.55);
      const riverProximity = 1.0 - THREE.MathUtils.smoothstep(river.distFromCenter, river.halfW * 0.65, river.halfW + 3.4);

      getGroundNormal(x, z, normal);
      const slopeRock = THREE.MathUtils.smoothstep(0.84 - normal.y, 0.04, 0.24) * (1.0 - trailMask);

      const biomeVar = 0.94 + 0.06 * Math.sin(x * 0.14 + z * 0.11) * Math.cos(x * 0.07 - z * 0.09);

      // Smoothly mix Snow / Desert / Forest ground albedo
      baseBiomeCol.setRGB(
        deepSnowCol.r * biomes.snow + desertSandCol.r * biomes.desert + forestFloorCol.r * biomes.forest,
        deepSnowCol.g * biomes.snow + desertSandCol.g * biomes.desert + forestFloorCol.g * biomes.forest,
        deepSnowCol.b * biomes.snow + desertSandCol.b * biomes.desert + forestFloorCol.b * biomes.forest
      );
      trackBiomeCol.setRGB(
        packedSnowCol.r * biomes.snow + desertTrackCol.r * biomes.desert + forestTrackCol.r * biomes.forest,
        packedSnowCol.g * biomes.snow + desertTrackCol.g * biomes.desert + forestTrackCol.g * biomes.forest,
        packedSnowCol.b * biomes.snow + desertTrackCol.b * biomes.desert + forestTrackCol.b * biomes.forest
      );

      tmpColor.copy(baseBiomeCol).multiplyScalar(biomeVar);
      tmpColor.lerp(trackBiomeCol, trailMask * 0.78);

      const rockAmt = Math.max(rockPatch, slopeRock * 0.85);
      const rCol = biomes.desert > 0.45 ? desertRockCol : darkRockCol;
      tmpColor.lerp(rCol, rockAmt);

      // Stop snow/grass slightly before the water line: expose damp gravel/mud banks before entering water
      const shoreNoise = (Math.sin(x * 0.65 + z * 0.45) * 0.5 + Math.cos(x * 0.38 - z * 0.72) * 0.5) * 0.22;
      const bankBareMask =
        riverProximity * (1.0 - THREE.MathUtils.smoothstep(y - WORLD.riverWaterY + shoreNoise, 0.22, 0.88));
      tmpColor.lerp(bankSlushCol, bankBareMask * 0.88);
      tmpColor.lerp(wetRockCol, wetMask * riverProximity * 0.94);

      gCol.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    }
    gPos.needsUpdate = true;
    gCol.needsUpdate = true;
    groundGeo.computeVertexNormals();

    // 2. High-resolution curved snow trail ribbon (real 3D tyre ruts + pushed edges + tread pattern)
    const tPos = trailGeo.attributes.position;
    const tCol = trailGeo.attributes.color;
    const tUv = trailGeo.attributes.uv;
    let vi = 0;

    for (let iz = 0; iz <= ribbonAlongSegs; iz++) {
      const tz = iz / ribbonAlongSegs;
      const z = -ribbonHalfLength + tz * (ribbonHalfLength * 2);
      const trailX = getTrailCenterX(z);
      const riverZ = getRiverMetrics(trailX, z);

      for (let ix = 0; ix <= ribbonCrossSegs; ix++) {
        const localX = crossOffsets[ix];
        const x = trailX + localX;
        const distTrail = Math.abs(localX);
        const rockPatch = getRockPatchWeight(x, z);
        const river = getRiverMetrics(x, z);
        const rut = getRutInfo(x, z, trailX, rockPatch, river);

        let y = getGroundHeight(x, z);
        const edgeSkirt = THREE.MathUtils.smoothstep(distTrail, ribbonHalfWidth - 0.65, ribbonHalfWidth);
        y -= edgeSkirt * 0.012;

        tPos.setXYZ(vi, x, y, z);
        tUv.setXY(vi, x / (WORLD.width / 36), z / (WORLD.length / 36));

        const trailMask = 1.0 - THREE.MathUtils.smoothstep(distTrail, WORLD.trailHalfWidth - 1.2, WORLD.trailHalfWidth + 0.65);
        const wetMask = 1.0 - THREE.MathUtils.smoothstep(y - WORLD.riverWaterY, -0.05, 0.55);
        const riverProximity = 1.0 - THREE.MathUtils.smoothstep(riverZ.distFromCenter, riverZ.halfW * 0.65, riverZ.halfW + 3.4);

        const snowVar = 0.97 + 0.03 * Math.sin(x * 0.25 + z * 0.19);
        tmpColor.copy(deepSnowCol).multiplyScalar(snowVar);
        tmpColor.lerp(packedSnowCol, trailMask * 0.58);

        tmpColor.lerp(bermSnowCol, Math.min(rut.edgeMask * 0.65, 0.65));
        tmpColor.lerp(rutShadeCol, rut.troughMask * 0.26 + rut.treadValue * 0.24);

        tmpColor.lerp(darkRockCol, rockPatch);
        const shoreNoise = (Math.sin(x * 0.65 + z * 0.45) * 0.5 + Math.cos(x * 0.38 - z * 0.72) * 0.5) * 0.22;
        const bankBareMask =
          riverProximity * (1.0 - THREE.MathUtils.smoothstep(y - WORLD.riverWaterY + shoreNoise, 0.22, 0.88));
        tmpColor.lerp(bankSlushCol, bankBareMask * 0.88);
        tmpColor.lerp(wetRockCol, wetMask * riverProximity * 0.94);

        tCol.setXYZ(vi, tmpColor.r, tmpColor.g, tmpColor.b);
        vi++;
      }
    }

    tPos.needsUpdate = true;
    tCol.needsUpdate = true;
    tUv.needsUpdate = true;
    trailGeo.computeVertexNormals();
    trailGeo.computeBoundingBox();
    trailGeo.computeBoundingSphere();
  }

  populateTerrainMeshes();

  const micro = createSnowMicroTextures();
  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
    bumpMap: settings.terrain.microTextures ? micro.bumpMap : null,
    bumpScale: 0.06,
    roughnessMap: settings.terrain.microTextures ? micro.roughnessMap : null,
    wireframe: settings.terrain.wireframe,
  });

  const groundWetUniforms = {
    uWetnessEnabled: { value: settings.river.wetnessEnabled ? 1.0 : 0.0 },
    uRiverWaterY: { value: WORLD.riverWaterY },
  };

  // Live 3D snow deformation + noise-broken river bank wetness darkening & roughness map
  groundMat.customProgramCacheKey = () => 'snowTerrainDeformWet_v3';
  groundMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, groundWetUniforms);
    if (snowDeform) {
      Object.assign(shader.uniforms, snowDeform.uniforms);
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        ${snowDeform ? 'uniform sampler2D uDeformMap;\nuniform vec2 uDeformCenter;\nuniform float uDeformSpan;\nuniform float uDeformEnabled;' : ''}
        varying float vDeformSample;
        varying vec2 vDeformUv;
        varying vec3 vTerrainWorldPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vDeformSample = 0.5;
        vDeformUv = vec2(-1.0);
        vec4 wPosD = modelMatrix * vec4(transformed, 1.0);
        ${
          snowDeform
            ? /* glsl */ `
        if (uDeformEnabled > 0.5 && wPosD.y > 0.12 && wPosD.x < 180.0 && wPosD.x > -180.0) {
          vec2 duv = (wPosD.xz - uDeformCenter) / uDeformSpan + 0.5;
          vDeformUv = duv;
          if (duv.x > 0.02 && duv.x < 0.98 && duv.y > 0.02 && duv.y < 0.98) {
            float dVal = texture2D(uDeformMap, duv).r;
            vDeformSample = dVal;
            float disp = (dVal - 0.5) * 0.36;
            transformed.y += disp;
            wPosD.y += disp;
          }
        }`
            : ''
        }
        vTerrainWorldPos = wPosD.xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWetnessEnabled;
        uniform float uRiverWaterY;
        ${snowDeform ? 'uniform sampler2D uDeformMap;\nuniform float uDeformEnabled;' : ''}
        varying float vDeformSample;
        varying vec2 vDeformUv;
        varying vec3 vTerrainWorldPos;

        float trHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float trNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(trHash(i), trHash(i + vec2(1.0, 0.0)), f.x),
            mix(trHash(i + vec2(0.0, 1.0)), trHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float trWetness = 0.0;
        ${
          snowDeform
            ? /* glsl */ `
        if (uDeformEnabled > 0.5 && vDeformUv.x > 0.02 && vDeformUv.x < 0.98 && vDeformUv.y > 0.02 && vDeformUv.y < 0.98) {
          float snowMaskD = (1.0 - smoothstep(65.0, 165.0, vTerrainWorldPos.x)) * smoothstep(-165.0, -65.0, vTerrainWorldPos.x);
          float d = texture2D(uDeformMap, vDeformUv).r;
          float rutDark = smoothstep(0.49, 0.12, d) * snowMaskD;
          float lipBright = smoothstep(0.51, 0.85, d) * snowMaskD;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.58, 0.70), rutDark * 0.44);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.89, 0.93, 0.98), lipBright * 0.22);
        }`
            : ''
        }
        // Noise-broken wetness band along the meandering river banks (river meanders ±18.2 m + 19.5 m banks)
        if (uWetnessEnabled > 0.5 && abs(vTerrainWorldPos.z) < 48.0) {
          float wn = trNoise(vTerrainWorldPos.xz * 0.36) * 0.55 + trNoise(vTerrainWorldPos.xz * 1.15) * 0.3 + trNoise(vTerrainWorldPos.xz * 3.1) * 0.15;
          float hAboveWater = vTerrainWorldPos.y - uRiverWaterY + (wn - 0.5) * 0.42;
          trWetness = 1.0 - smoothstep(0.02, 0.62, hAboveWater);
          // Darker wet mud, slush & river gravel
          diffuseColor.rgb *= mix(1.0, 0.38, trWetness);
        }
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // Dry snow/rock: 0.80–0.90; wet mud & soaked bank gravel: 0.12–0.30
        roughnessFactor = mix(clamp(roughnessFactor, 0.80, 0.92), 0.19, trWetness);
        `
      );
  };

  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.name = 'groundMesh';
  groundMesh.receiveShadow = settings.terrain.receiveShadows;
  groundMesh.castShadow = settings.terrain.castShadows && settings.shadows.enabled;
  group.add(groundMesh);

  const trailSnowMesh = new THREE.Mesh(trailGeo, groundMat);
  trailSnowMesh.name = 'trailSnowRibbon';
  trailSnowMesh.receiveShadow = settings.terrain.receiveShadows;
  trailSnowMesh.castShadow = settings.terrain.castShadows && settings.shadows.enabled;
  group.add(trailSnowMesh);

  // Track which displacement flags were last baked so applySettings only rebuilds when changed
  let lastRutsFlag = settings.terrain.snowRutsEnabled;
  let lastDriftsFlag = settings.terrain.snowDriftsEnabled;

  // Geological rock outcrops & scree talus across Snow, Desert Canyon & Forest Valley
  const maxRocks = Math.max(1, settings.terrain.rockCount);
  const colliders = [];
  const rockPlacements = [];
  const rand = mulberry32(1337);
  const slopeNormal = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const alignQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const tiltEuler = new THREE.Euler();
  const tiltQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);

  function isNearLandmarkPad(x, z, pad = 18) {
    if (Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z) < pad + 4) return true;
    for (let i = 0; i < PETROL_STATIONS.length; i++) {
      const s = PETROL_STATIONS[i];
      if (Math.hypot(x - s.x, z - s.z) < pad) return true;
    }
    return false;
  }

  function addRock(x, z, sx, sy, sz, sinkFrac, alignStrength, isNearRiver) {
    const distRoad = getRoadDistance(x, z);
    if (distRoad < WORLD.trailHalfWidth + 1.45) return false;
    if (isNearLandmarkPad(x, z, 17)) return false;
    if (Math.abs(x) > WORLD.width * 0.5 - 12 || Math.abs(z) > WORLD.length * 0.5 - 12) return false;

    const y = getGroundHeight(x, z);
    getGroundNormal(x, z, slopeNormal);
    const biomes = getBiomeWeights(x, z);

    const blendedNormal = upVec.clone().lerp(slopeNormal, alignStrength).normalize();
    alignQuat.setFromUnitVectors(upVec, blendedNormal);
    yawQuat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
    tiltEuler.set((rand() - 0.5) * 0.22, 0, (rand() - 0.5) * 0.22);
    tiltQuat.setFromEuler(tiltEuler);
    const quat = alignQuat.clone().multiply(yawQuat).multiply(tiltQuat);

    const extraSlopeSink = (1.0 - slopeNormal.y) * Math.max(sx, sz) * 0.65;
    rockPlacements.push({
      x,
      y: y - sy * sinkFrac - extraSlopeSink,
      z,
      quat,
      sx,
      sy,
      sz,
      shade: 0.62 + rand() * 0.34,
      wetBlue: isNearRiver ? 1.12 : 1.04,
      desertMix: biomes.desert,
    });

    if (distRoad < 28 && Math.max(sx, sz) > 0.65) {
      colliders.push({ x, z, radius: Math.max(sx, sz) * 0.62, kind: 'rock' });
    }
    return true;
  }

  // Build 54 natural geological outcrop anchors across the 1200×1200 m multi-biome world
  const anchors = [];
  let anchorAttempts = 0;
  while (anchors.length < 54 && anchorAttempts < 1200) {
    anchorAttempts++;
    const nearRiver = anchors.length < 14;
    const desertCluster = anchors.length >= 14 && anchors.length < 28;
    const forestCluster = anchors.length >= 28 && anchors.length < 40;
    const z = nearRiver
      ? (rand() - 0.5) * 44
      : (rand() - 0.5) * (WORLD.length - 120);
    let x;
    if (desertCluster) {
      x = 160 + rand() * 340;
    } else if (forestCluster) {
      x = -160 - rand() * 340;
    } else if (nearRiver) {
      x = (rand() - 0.5) * 760;
    } else {
      x = (rand() - 0.5) * (WORLD.width - 120);
    }
    if (getRoadDistance(x, z) < WORLD.trailHalfWidth + 2.2) continue;
    if (isNearLandmarkPad(x, z, 20)) continue;
    const river = getRiverMetrics(x, z);
    if (river.distFromCenter < river.halfW - 1.2 && getRoadDistance(x, z) < 16) continue;
    anchors.push({ x, z, isNearRiver: river.distFromCenter < river.halfW + 4.5 });
  }

  for (const a of anchors) {
    if (rockPlacements.length >= maxRocks) break;

    const bigW = 1.8 + rand() * 2.4;
    const bigH = 0.95 + rand() * 1.15;
    const bigD = 1.65 + rand() * 2.1;
    addRock(a.x, a.z, bigW, bigH, bigD, 0.44, 0.62, a.isNearRiver);

    const companions = 4 + Math.floor(rand() * 4);
    for (let c = 0; c < companions && rockPlacements.length < maxRocks; c++) {
      const ang = rand() * Math.PI * 2;
      const dist = (0.75 + rand() * 2.4) * (bigW * 0.64);
      const cx = a.x + Math.cos(ang) * dist;
      const cz = a.z + Math.sin(ang) * dist;
      const isScree = c >= 2;
      const sx = isScree ? 0.42 + rand() * 0.58 : 0.9 + rand() * 1.05;
      const sy = isScree ? 0.26 + rand() * 0.36 : 0.52 + rand() * 0.64;
      const sz = isScree ? 0.4 + rand() * 0.54 : 0.82 + rand() * 0.96;
      addRock(cx, cz, sx, sy, sz, isScree ? 0.48 : 0.42, 0.72, a.isNearRiver);
    }
  }

  // Load Rock_1.OBJ with optimized 1024px PBR maps (Base Color, Normal, Roughness, AO)
  const texLoader = new THREE.TextureLoader();
  const rockColorMap = texLoader.load('/models/rock/Rock_1_Base_Color.jpg');
  rockColorMap.colorSpace = THREE.SRGBColorSpace;
  const rockNormalMap = texLoader.load('/models/rock/Rock_1_Normal.jpg');
  const rockRoughMap = texLoader.load('/models/rock/Rock_1_Roughness.jpg');
  const rockAoMap = texLoader.load('/models/rock/Rock_1_occlusion.jpg');

  const rockMat = new THREE.MeshStandardMaterial({
    name: 'scannedRock',
    map: rockColorMap,
    normalMap: rockNormalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: rockRoughMap,
    roughness: 0.9,
    aoMap: rockAoMap,
    aoMapIntensity: 0.9,
    metalness: 0.06,
    color: 0xffffff,
  });

  const rockWetUniforms = {
    uWetnessEnabled: { value: settings.river.wetnessEnabled ? 1.0 : 0.0 },
    uRiverWaterY: { value: WORLD.riverWaterY },
  };

  // Procedural snow-cap accumulation on dry upper ledges (skipped in desert!) + wet dark low-roughness river band
  rockMat.customProgramCacheKey = () => 'rockSnowWet_v3';
  rockMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, rockWetUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vRockWorldNorm;
        varying vec3 vRockWorldPos;
        varying float vRockLocalY;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 rLocalPos = vec4(position, 1.0);
        mat4 rWorldMat = modelMatrix;
        #ifdef USE_INSTANCING
          rWorldMat = modelMatrix * instanceMatrix;
        #endif
        vRockWorldPos = (rWorldMat * rLocalPos).xyz;
        vRockWorldNorm = normalize(mat3(rWorldMat) * normal);
        vRockLocalY = position.y;
        #include <project_vertex>
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWetnessEnabled;
        uniform float uRiverWaterY;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockWorldPos;
        varying float vRockLocalY;

        float rkHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float rkNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(rkHash(i), rkHash(i + vec2(1.0, 0.0)), f.x),
            mix(rkHash(i + vec2(0.0, 1.0)), rkHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float rn = rkNoise(vRockWorldPos.xz * 1.45) * 0.65 + rkNoise(vRockWorldPos.xz * 4.3) * 0.35;
        float rkWet = 0.0;
        if (uWetnessEnabled > 0.5 && abs(vRockWorldPos.z) < 48.0) {
          float hWater = vRockWorldPos.y - uRiverWaterY + (rn - 0.5) * 0.38;
          rkWet = 1.0 - smoothstep(0.04, 0.68, hWater);
        }
        float dryMask = 1.0 - smoothstep(0.18, 0.55, rkWet);
        // Disable snow caps inside the Red Desert east biome
        float snowBiomeMask = 1.0 - smoothstep(65.0, 195.0, vRockWorldPos.x);
        float topSnow = smoothstep(0.42, 0.78, vRockWorldNorm.y + (rn - 0.5) * 0.34) * dryMask * snowBiomeMask;
        float baseFrost = (1.0 - smoothstep(0.18, 0.56, vRockLocalY + (rn - 0.5) * 0.22)) * 0.58 * dryMask * snowBiomeMask;
        float rSnow = clamp(max(topSnow * 0.92, baseFrost), 0.0, 0.92);
        vec3 rSnowCol = mix(vec3(0.72, 0.78, 0.85), vec3(0.86, 0.90, 0.95), rn);
        diffuseColor.rgb = mix(diffuseColor.rgb, rSnowCol, rSnow);
        // Wet stones turn noticeably darker
        diffuseColor.rgb *= mix(1.0, 0.42, rkWet);
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(clamp(roughnessFactor, 0.80, 0.90), 0.88, rSnow);
        roughnessFactor = mix(roughnessFactor, 0.16, rkWet);
        `
      );
  };

  let rockGeo = null;
  let rocksInstanced = null;

  const objLoader = new OBJLoader();
  objLoader.load(
    '/models/rock/Rock_1.OBJ',
    (obj) => {
      let srcMesh = null;
      obj.traverse((child) => {
        if (!srcMesh && child.isMesh) srcMesh = child;
      });
      if (!srcMesh) return;

      rockGeo = srcMesh.geometry.clone();
      rockGeo.computeBoundingBox();
      const bb = rockGeo.boundingBox;
      const size = bb.getSize(new THREE.Vector3());
      const center = bb.getCenter(new THREE.Vector3());
      const normScale = 1.55 / Math.max(size.x, size.y, size.z);
      const normMat = new THREE.Matrix4()
        .makeScale(normScale, normScale, normScale)
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bb.min.y, -center.z));
      rockGeo.applyMatrix4(normMat);
      if (size.y > Math.max(size.x, size.z) * 1.15) {
        rockGeo.rotateZ(Math.PI * 0.5);
        rockGeo.computeBoundingBox();
        const rb = rockGeo.boundingBox;
        const rc = rb.getCenter(new THREE.Vector3());
        rockGeo.translate(-rc.x, -rb.min.y, -rc.z);
      }
      if (!rockGeo.attributes.normal) rockGeo.computeVertexNormals();
      if (rockGeo.attributes.uv && !rockGeo.attributes.uv1) {
        rockGeo.setAttribute('uv1', rockGeo.attributes.uv);
      }

      rocksInstanced = new THREE.InstancedMesh(rockGeo, rockMat, rockPlacements.length);
      rocksInstanced.name = 'scannedRocks';
      rocksInstanced.receiveShadow = true;

      const dummy = new THREE.Object3D();
      const rockTone = new THREE.Color();
      const graniteCol = new THREE.Color(0x76808c);
      const sandstoneCol = new THREE.Color(0xb27347);

      for (let i = 0; i < rockPlacements.length; i++) {
        const p = rockPlacements[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.quaternion.copy(p.quat);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();
        rocksInstanced.setMatrixAt(i, dummy.matrix);

        rockTone.copy(graniteCol).lerp(sandstoneCol, p.desertMix || 0);
        rockTone.multiplyScalar(p.shade);
        rocksInstanced.setColorAt(i, rockTone);
      }

      rocksInstanced.instanceMatrix.needsUpdate = true;
      if (rocksInstanced.instanceColor) rocksInstanced.instanceColor.needsUpdate = true;
      group.add(rocksInstanced);
      applySettings();
    },
    undefined,
    (err) => {
      console.error('Failed to load /models/rock/Rock_1.OBJ:', err);
    }
  );

  const peaksGroup = createDistantPeaks();
  group.add(peaksGroup);

  const markersGroup = createTrailMarkers();
  group.add(markersGroup);

  scene.add(group);

  function applySettings() {
    if (
      lastRutsFlag !== settings.terrain.snowRutsEnabled ||
      lastDriftsFlag !== settings.terrain.snowDriftsEnabled
    ) {
      lastRutsFlag = settings.terrain.snowRutsEnabled;
      lastDriftsFlag = settings.terrain.snowDriftsEnabled;
      populateTerrainMeshes();
    }

    groundWetUniforms.uWetnessEnabled.value = settings.river.wetnessEnabled ? 1.0 : 0.0;
    rockWetUniforms.uWetnessEnabled.value = settings.river.wetnessEnabled ? 1.0 : 0.0;

    groundMat.wireframe = settings.terrain.wireframe;
    groundMat.bumpMap = settings.terrain.microTextures ? micro.bumpMap : null;
    groundMat.roughnessMap = settings.terrain.microTextures ? micro.roughnessMap : null;
    groundMat.needsUpdate = true;

    const snowCast = settings.terrain.castShadows && settings.shadows.enabled;
    groundMesh.receiveShadow = settings.terrain.receiveShadows;
    groundMesh.castShadow = snowCast;
    trailSnowMesh.receiveShadow = settings.terrain.receiveShadows;
    trailSnowMesh.castShadow = snowCast;

    if (rocksInstanced) {
      rocksInstanced.visible = settings.terrain.rocksEnabled;
      rocksInstanced.castShadow = settings.shadows.enabled;
    }
    peaksGroup.visible = settings.terrain.distantPeaksEnabled;
  }

  applySettings();

  return {
    group,
    groundMesh,
    trailSnowMesh,
    get rocksInstanced() {
      return rocksInstanced;
    },
    peaksGroup,
    colliders,
    applySettings,
    rebuildTerrain: populateTerrainMeshes,
    dispose() {
      groundGeo.dispose();
      trailGeo.dispose();
      groundMat.dispose();
      micro.bumpMap.dispose();
      micro.roughnessMap.dispose();
      if (rockGeo) rockGeo.dispose();
      rockColorMap.dispose();
      rockNormalMap.dispose();
      rockRoughMap.dispose();
      rockAoMap.dispose();
      rockMat.dispose();
      scene.remove(group);
    },
  };
}
