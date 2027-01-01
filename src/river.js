import * as THREE from 'three';
import { settings } from './settings.js';
import { WORLD, getGroundHeight, getRiverCenterZ, getRoadDistance } from './worldHeight.js';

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
 * Generates a tileable procedural normal map for animated flowing waves.
 */
function createWaterNormalTexture(seed = 1) {
  const size = 256;
  const hData = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 4 + v * 2 + seed) * 0.34 +
        Math.cos(u * 7 - v * 5 + 0.8 + seed * 1.7) * 0.25 +
        Math.sin(u * 11 + v * 8 - 1.2) * 0.16 +
        Math.cos(u * 3 - v * 12 + seed * 0.5) * 0.17 +
        Math.sin(u * 15 + v * 13) * 0.08;
      hData[y * size + x] = wave;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  const strength = 2.0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xL = (x - 1 + size) % size;
      const xR = (x + 1) % size;
      const yD = (y - 1 + size) % size;
      const yU = (y + 1) % size;
      const dx = (hData[y * size + xR] - hData[y * size + xL]) * strength;
      const dy = (hData[yU * size + x] - hData[yD * size + x]) * strength;
      const nz = 1.0;
      const len = Math.hypot(dx, dy, nz);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Deeper mountain river (0.5–0.8 m deep, ~23 m wide) crossing the open world east-west:
 * - True planar mirror reflection at 60% resolution (mirror camera + clip plane below water line)
 * - Fresnel mix: mirror reflection of car, headlights, trees & sky at low angles; transparent river bed straight down
 * - Dual scrolling wave normal maps + expanding concentric ripples pushed away from all 4 wheels
 * - Scattered wet rocks & gravel on both banks AND submerged in the river bed
 */
export function createRiver(scene, renderer, getSunDirectionFn) {
  const group = new THREE.Group();
  group.name = 'river';

  // Curved ribbon following getRiverCenterZ(x) across the full 1200 m valley width
  const spanX = WORLD.width + 160;
  const widthZ = WORLD.riverHalfWidth * 2.35;
  const waterGeo = new THREE.PlaneGeometry(spanX, widthZ, 160, 18);
  waterGeo.rotateX(-Math.PI / 2);

  const pos = waterGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const localZ = pos.getZ(i);
    const centerZ = getRiverCenterZ(x);
    pos.setZ(i, localZ + centerZ);
    pos.setY(i, WORLD.riverWaterY);
  }
  waterGeo.computeVertexNormals();

  // Planar reflection render target at 60% of current viewport resolution
  const initSize = new THREE.Vector2();
  renderer.getSize(initSize);
  const reflectScale = settings.river.reflectionScale || 0.6;
  const reflectRT = new THREE.WebGLRenderTarget(
    Math.max(64, Math.round(initSize.x * reflectScale)),
    Math.max(64, Math.round(initSize.y * reflectScale)),
    {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    }
  );

  const mirrorCam = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const waterClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WORLD.riverWaterY);

  const normalMapA = createWaterNormalTexture(0.0);
  const normalMapB = createWaterNormalTexture(2.3);

  const wheelRippleData = [
    new THREE.Vector4(0, 0, 0, 0), // x, z, speedFactor, inWater
    new THREE.Vector4(0, 0, 0, 0),
    new THREE.Vector4(0, 0, 0, 0),
    new THREE.Vector4(0, 0, 0, 0),
  ];

  const sunDirVec = getSunDirectionFn ? getSunDirectionFn() : new THREE.Vector3(0.52, 0.2, -0.83);

  const waterMat = new THREE.ShaderMaterial({
    name: 'planarReflectiveRiver',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uReflectTex: { value: reflectRT.texture },
      uTextureMatrix: { value: textureMatrix },
      uNormalMapA: { value: normalMapA },
      uNormalMapB: { value: normalMapB },
      uTime: { value: 0 },
      uFlowSpeed: { value: settings.river.flowSpeed },
      uWaveStrength: { value: settings.river.waveStrength },
      uUseReflection: { value: settings.river.reflectionsEnabled ? 1.0 : 0.0 },
      uSunDir: { value: sunDirVec.clone() },
      uSunColor: { value: new THREE.Color(settings.lights.sunColor) },
      uShallowColor: { value: new THREE.Color(0x1f4552) },
      uDeepColor: { value: new THREE.Color(0x0a1c28) },
      uWheelRipples: { value: wheelRippleData },
      uFogColor: { value: new THREE.Color(0x28354d) },
      uFogDensity: { value: settings.sky.fogDensity },
      uCameraPos: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uTextureMatrix;
      uniform float uTime;
      uniform float uWaveStrength;
      varying vec4 vReflectUv;
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        // Subtle live wave swell on vertices
        float swell = (sin(worldPos.x * 0.55 + uTime * 2.1) * 0.018 + cos(worldPos.z * 0.72 - uTime * 1.7) * 0.015) * uWaveStrength;
        worldPos.y += swell;
        vWorldPos = worldPos.xyz;
        vReflectUv = uTextureMatrix * worldPos;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uReflectTex;
      uniform sampler2D uNormalMapA;
      uniform sampler2D uNormalMapB;
      uniform float uTime;
      uniform float uFlowSpeed;
      uniform float uWaveStrength;
      uniform float uUseReflection;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec4 uWheelRipples[4];
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uCameraPos;

      varying vec4 vReflectUv;
      varying vec3 vWorldPos;

      void main() {
        // Dual scrolling animated wave normal maps flowing along +X
        vec2 uvA = vWorldPos.xz * vec2(0.085, 0.115) + vec2(-uTime * 0.065 * uFlowSpeed, uTime * 0.015);
        vec2 uvB = vWorldPos.xz * vec2(0.16, 0.19) + vec2(-uTime * 0.092 * uFlowSpeed, -uTime * 0.022);
        vec3 nA = texture2D(uNormalMapA, uvA).rgb * 2.0 - 1.0;
        vec3 nB = texture2D(uNormalMapB, uvB).rgb * 2.0 - 1.0;
        vec2 waveSlope = (nA.xy * 0.62 + nB.xy * 0.38) * 0.34 * uWaveStrength;

        // Interactive expanding concentric ripples pushed away from each wheel inside the river
        float wheelFoam = 0.0;
        for (int i = 0; i < 4; i++) {
          vec4 wr = uWheelRipples[i];
          if (wr.w > 0.01) {
            vec2 delta = vWorldPos.xz - wr.xy;
            float dist = length(delta);
            if (dist > 0.05 && dist < 6.5) {
              float env = (1.0 - smoothstep(0.4, 6.2, dist)) * wr.z * wr.w;
              float ring = sin(dist * 7.8 - uTime * 11.5);
              vec2 dir = delta / max(dist, 0.001);
              waveSlope += dir * ring * env * 0.42;
              wheelFoam += smoothstep(0.35, 0.95, abs(ring)) * env * (1.0 - smoothstep(0.5, 3.0, dist)) * 0.55;
            }
          }
        }

        vec3 N = normalize(vec3(-waveSlope.x, 1.0, -waveSlope.y));
        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Schlick Fresnel: strong mirror reflection at low grazing angles, see riverbed straight down!
        float NoV = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.05 + 0.95 * pow(1.0 - NoV, 4.0);

        // Sample planar mirror reflection distorted by animated wave + wheel normals
        vec2 projUv = vReflectUv.xy / max(vReflectUv.w, 0.0001);
        vec2 distUv = clamp(projUv + waveSlope * (0.045 + 0.03 * (1.0 - NoV)), 0.002, 0.998);
        vec3 reflectCol = uUseReflection > 0.5
          ? texture2D(uReflectTex, distUv).rgb
          : mix(vec3(0.08, 0.14, 0.25), uSunColor * 0.55, pow(max(dot(reflect(-V, N), L), 0.0), 8.0));

        // Warm low-sun specular glint dancing across wave crests
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), 260.0) * 3.8;
        float specBroad = pow(max(dot(N, H), 0.0), 32.0) * 0.24;
        vec3 sunSpec = uSunColor * (specTight + specBroad);

        // Subtle water body absorption + wheel-churn foam
        vec3 waterTint = mix(uShallowColor, uDeepColor, clamp(1.0 - NoV * 0.5, 0.0, 1.0));
        vec3 col = mix(waterTint, reflectCol, clamp(fresnel * 1.15, 0.08, 0.96)) + sunSpec;
        col = mix(col, vec3(0.68, 0.78, 0.88), clamp(wheelFoam, 0.0, 0.72));

        // Gentle atmospheric distance fog matching evening sky
        float camDist = length(uCameraPos - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Low-angle views are nearly opaque mirror; top-down views reveal the submerged rocky bed!
        float alpha = clamp(0.32 + fresnel * 0.66 + wheelFoam * 0.35, 0.28, 0.97);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'riverWater';
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // Rich river stones & gravel scattered across BOTH banks AND submerged in the river bed
  const stoneGeo = new THREE.IcosahedronGeometry(0.45, 1);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.2, // wet sheen on river stones (0.12–0.30 range)
    metalness: 0.08,
    flatShading: true,
  });

  // Break wetness roughness by height relative to water line so dry bank stones stay matte (0.85)
  stoneMat.customProgramCacheKey = () => 'riverStoneWet_v1';
  stoneMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vStoneWorldY;\nvarying vec2 vStoneXZ;`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 swp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vStoneWorldY = swp.y;
        vStoneXZ = swp.xz;
        #include <project_vertex>
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying float vStoneWorldY;
        varying vec2 vStoneXZ;
        float stNoise(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float sEdge = (stNoise(floor(vStoneXZ * 1.4)) - 0.5) * 0.16;
        float stWet = 1.0 - smoothstep(0.08, 0.42, vStoneWorldY + sEdge);
        diffuseColor.rgb *= mix(1.0, 0.46, stWet);
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(0.84, 0.18, stWet);
        `
      );
  };

  const maxStones = settings.river.riverbedRockCount;
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, maxStones);
  stones.name = 'riverStones';
  stones.receiveShadow = true;
  stones.castShadow = true;

  const rand = mulberry32(7711);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  let attempts = 0;

  while (placed < maxStones && attempts < maxStones * 18) {
    attempts++;
    const x = (rand() - 0.5) * (WORLD.width - 28);
    const centerZ = getRiverCenterZ(x);
    // Cover both submerged bed AND sloping gravelly banks
    const offsetZ = (rand() - 0.5) * (WORLD.riverBankWidth * 1.9);
    const z = centerZ + offsetZ;
    const y = getGroundHeight(x, z);

    // Keep stones inside the river corridor (below bank snow line)
    if (y > WORLD.riverWaterY + 1.05) continue;

    const distFromRoad = getRoadDistance(x, z);
    const inCrossing = distFromRoad < WORLD.trailHalfWidth + 2.4;
    const isGravel = rand() < 0.52;
    const sx = inCrossing
      ? 0.25 + rand() * 0.42
      : isGravel
        ? 0.22 + rand() * 0.36
        : 0.6 + rand() * 1.25;
    const sy = inCrossing
      ? 0.11 + rand() * 0.16
      : isGravel
        ? 0.12 + rand() * 0.18
        : 0.28 + rand() * 0.58;
    const sz = sx * (0.78 + rand() * 0.44);

    // Embed tightly so gravel & boulders sit naturally in the mud/cobble bed
    dummy.position.set(x, y - sy * 0.22, z);
    dummy.rotation.set(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    stones.setMatrixAt(placed, dummy.matrix);

    const tone = 0.11 + rand() * 0.14;
    col.setRGB(tone * 0.96, tone * 0.98, tone * 1.08);
    stones.setColorAt(placed, col);
    placed++;
  }

  stones.count = placed;
  stones.instanceMatrix.needsUpdate = true;
  if (stones.instanceColor) stones.instanceColor.needsUpdate = true;
  group.add(stones);

  scene.add(group);

  // Reusable math temporaries for zero-GC planar mirror update
  const mirrorPos = new THREE.Vector3();
  const mirrorTarget = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const mirrorUp = new THREE.Vector3();
  const mirrorClipPlanes = [waterClipPlane];

  let reflectFrame = 0;

  function renderPlanarReflection(camera, hook = null) {
    if (!settings.river.enabled || !settings.river.reflectionsEnabled) return;
    // Skip planar mirror pass if camera is beneath water
    if (camera.position.y <= WORLD.riverWaterY + 0.08) return;

    // Distance-cull full extra scene pass when far from the central river!
    const distToRiver = Math.abs(camera.position.z - getRiverCenterZ(camera.position.x));
    const cullDist = settings.river.reflectionCullDistance || 145;
    if (distToRiver > cullDist) return;
    reflectFrame++;
    if (distToRiver > 35 && reflectFrame % 2 === 1) return;

    mirrorCam.fov = camera.fov;
    mirrorCam.aspect = camera.aspect;
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.updateProjectionMatrix();

    // Mirror camera position, look direction, and up vector across horizontal plane y = riverWaterY
    mirrorPos.copy(camera.position);
    mirrorPos.y = 2 * WORLD.riverWaterY - mirrorPos.y;

    camera.getWorldDirection(camDir);
    camDir.y = -camDir.y;
    mirrorTarget.copy(mirrorPos).add(camDir);

    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirrorUp.set(camUp.x, -camUp.y, camUp.z);

    mirrorCam.position.copy(mirrorPos);
    mirrorCam.up.copy(mirrorUp);
    mirrorCam.lookAt(mirrorTarget);
    mirrorCam.updateMatrixWorld(true);

    // Update projective texture matrix mapping world position -> mirrored UV [0..1]
    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(mirrorCam.projectionMatrix);
    textureMatrix.multiply(mirrorCam.matrixWorldInverse);

    // Save renderer state, hide water mesh, swap heavy alpha-test blossoms to opaque proxies, clip below water
    const prevTarget = renderer.getRenderTarget();
    const prevClipPlanes = renderer.clippingPlanes;
    const prevLocalClip = renderer.localClippingEnabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;

    waterMesh.visible = false;
    if (hook) hook(true);
    renderer.clippingPlanes = mirrorClipPlanes;
    renderer.localClippingEnabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflectRT);
    renderer.clear();
    renderer.render(scene, mirrorCam);

    if (hook) hook(false);
    waterMesh.visible = true;
    renderer.setRenderTarget(prevTarget);
    renderer.clippingPlanes = prevClipPlanes;
    renderer.localClippingEnabled = prevLocalClip;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
  }

  function applySettings() {
    group.visible = settings.river.enabled;
    waterMat.uniforms.uUseReflection.value = settings.river.reflectionsEnabled ? 1.0 : 0.0;
    waterMat.uniforms.uFlowSpeed.value = settings.river.flowSpeed;
    waterMat.uniforms.uWaveStrength.value = settings.river.animatedRipples
      ? settings.river.waveStrength
      : 0.15;
    waterMat.uniforms.uSunColor.value.setHex(settings.lights.sunColor);
    waterMat.uniforms.uFogDensity.value = settings.sky.fogEnabled ? settings.sky.fogDensity : 0.0;
    stones.visible = settings.river.riverbedRocksEnabled;
  }

  function resize(width, height) {
    const scale = settings.river.reflectionScale || 0.6;
    reflectRT.setSize(
      Math.max(64, Math.round(width * scale)),
      Math.max(64, Math.round(height * scale))
    );
  }

  applySettings();

  return {
    group,
    waterMesh,
    renderPlanarReflection,
    resize,
    update(dt, elapsed, car, camera) {
      if (!settings.river.enabled) return;
      waterMat.uniforms.uTime.value = elapsed;
      if (getSunDirectionFn) {
        getSunDirectionFn(waterMat.uniforms.uSunDir.value);
      }
      if (camera) {
        waterMat.uniforms.uCameraPos.value.copy(camera.position);
      }
      if (car && car.getWheels) {
        const wheels = car.getWheels();
        const speedNorm = Math.min(1.0, Math.abs(car.state.forwardSpeed) / 7.5 + 0.18);
        for (let i = 0; i < 4; i++) {
          const w = wheels[i];
          if (w && w.surface && w.surface.inRiver) {
            wheelRippleData[i].set(w.worldPos.x, w.worldPos.z, speedNorm, 1.0);
          } else {
            wheelRippleData[i].w = Math.max(0.0, wheelRippleData[i].w - dt * 1.4);
          }
        }
      }
    },
    applySettings,
    dispose() {
      waterGeo.dispose();
      waterMat.dispose();
      reflectRT.dispose();
      normalMapA.dispose();
      normalMapB.dispose();
      stoneGeo.dispose();
      stoneMat.dispose();
      scene.remove(group);
    },
  };
}
