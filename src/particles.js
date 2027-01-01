import * as THREE from 'three';
import { settings } from './settings.js';
import { WORLD, getRiverMetrics, getBiomeWeights } from './worldHeight.js';

/**
 * GPU-driven particle systems:
 * 1) Wheel spray (snow clumps + soft powder clouds + brown mud near river + water drops in river)
 *    All kinematics (ballistic arc, gravity, drag, size growth, fade, tail-light red tint) run on the GPU.
 * 2) Light falling snow wrapping continuously around the active camera.
 */
export function createParticles(scene) {
  const group = new THREE.Group();
  group.name = 'particles';
  scene.add(group);

  // =========================================================================
  // 1. GPU WHEEL SPRAY SYSTEM
  // =========================================================================
  const MAX_SPRAY = settings.particles.maxSprayParticles || 2400;
  const sprayOrigins = new Float32Array(MAX_SPRAY * 3);
  const sprayVels = new Float32Array(MAX_SPRAY * 3);
  const sprayBirthLife = new Float32Array(MAX_SPRAY * 2); // birthTime, life (0.8..1.3 s)
  const sprayColors = new Float32Array(MAX_SPRAY * 3);
  const sprayMeta = new Float32Array(MAX_SPRAY * 2); // sizeScale, kind (0=sharp clump, 1=soft cloud, 2=water drop)

  // Park all particles dead in the past initially
  for (let i = 0; i < MAX_SPRAY; i++) {
    sprayBirthLife[i * 2] = -999;
    sprayBirthLife[i * 2 + 1] = 1.0;
  }

  const sprayGeo = new THREE.BufferGeometry();
  // `position` attribute is mirrored from origins so frustum bounding sphere never hides particles
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayOrigins, 3));
  sprayGeo.setAttribute('aVelocity', new THREE.BufferAttribute(sprayVels, 3));
  sprayGeo.setAttribute('aBirthLife', new THREE.BufferAttribute(sprayBirthLife, 2));
  sprayGeo.setAttribute('aColor', new THREE.BufferAttribute(sprayColors, 3));
  sprayGeo.setAttribute('aMeta', new THREE.BufferAttribute(sprayMeta, 2));
  sprayGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);

  const sprayMat = new THREE.ShaderMaterial({
    name: 'gpuWheelSpray',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uTailPosL: { value: new THREE.Vector3() },
      uTailPosR: { value: new THREE.Vector3() },
      uTailIntensity: { value: 1.0 },
      uSunColor: { value: new THREE.Color(settings.lights.sunColor) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aVelocity;
      attribute vec2 aBirthLife;
      attribute vec3 aColor;
      attribute vec2 aMeta; // x = baseSize, y = kind (0=clump, 1=cloud, 2=water drop)

      uniform float uTime;
      uniform float uPixelRatio;

      varying float vAlpha;
      varying float vKind;
      varying vec3 vColor;
      varying vec3 vWorldPos;

      void main() {
        float age = uTime - aBirthLife.x;
        float life = aBirthLife.y;

        if (age < 0.0 || age > life) {
          vAlpha = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        float t = age / life;
        // Dragged ballistic arc + gravity (-9.81 m/s^2) on GPU
        float drag = aMeta.y > 0.5 && aMeta.y < 1.5 ? 1.55 : 0.45;
        float effT = (1.0 - exp(-drag * age)) / drag;
        vec3 p = position + aVelocity * effT + vec3(0.0, -4.905 * age * age * (aMeta.y > 0.5 && aMeta.y < 1.5 ? 0.28 : 0.92), 0.0);

        vWorldPos = p;
        vColor = aColor;
        vKind = aMeta.y;

        // Sharp clumps & drops stay compact; soft powder clouds expand smoothly
        float sizeGrowth = aMeta.y > 0.5 && aMeta.y < 1.5 ? (1.0 + t * 2.4) : (1.0 + t * 0.2);
        float fadeIn = smoothstep(0.0, 0.1, t);
        float fadeOut = 1.0 - smoothstep(0.24, 1.0, t);
        vAlpha = fadeIn * fadeOut * (aMeta.y > 0.5 && aMeta.y < 1.5 ? 0.34 : 0.62);

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(-mvPos.z, 0.5);
        gl_PointSize = clamp((aMeta.x * sizeGrowth * uPixelRatio * 340.0) / dist, 1.5, 68.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTailPosL;
      uniform vec3 uTailPosR;
      uniform float uTailIntensity;
      uniform vec3 uSunColor;

      varying float vAlpha;
      varying float vKind;
      varying vec3 vColor;
      varying vec3 vWorldPos;

      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float r = sqrt(r2);

        float shape;
        if (vKind < 0.5) {
          // Small soft irregular snow/mud clump (no harsh diamond spikes)
          float angle = atan(c.y, c.x);
          float facet = 0.32 + 0.06 * sin(angle * 3.0 + vWorldPos.x * 5.0);
          shape = 1.0 - smoothstep(facet - 0.14, facet + 0.08, r);
        } else if (vKind < 1.5) {
          // Larger soft wispy powder cloud
          shape = pow(1.0 - r * 2.0, 2.1);
        } else {
          // Crisp sparkling water droplet
          shape = 1.0 - smoothstep(0.18, 0.48, r);
        }

        // Subtle deep crimson tail-light scattering (avoids hot-pink ACES desaturation)
        float dL = length(vWorldPos - uTailPosL);
        float dR = length(vWorldPos - uTailPosR);
        float tailInfluence = (exp(-dL * dL * 0.22) + exp(-dR * dR * 0.22)) * uTailIntensity;
        vec3 col = mix(vColor, vColor * vec3(1.15, 0.25, 0.22) + vec3(0.45, 0.02, 0.01), clamp(tailInfluence * (vKind > 0.5 ? 0.58 : 0.28), 0.0, 0.72));
        // Gentle warm sunset backlight sheen
        col += uSunColor * 0.07 * (vKind > 0.5 ? 1.0 : 0.3);

        gl_FragColor = vec4(col, shape * vAlpha);
      }
    `,
  });

  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.name = 'wheelSprayPoints';
  sprayPoints.frustumCulled = false;
  group.add(sprayPoints);

  let writeIdx = 0;
  let spawnAccum = 0;

  function spawnParticle(ox, oy, oz, vx, vy, vz, life, r, g, b, baseSize, kind) {
    const i = writeIdx;
    writeIdx = (writeIdx + 1) % MAX_SPRAY;

    sprayOrigins[i * 3] = ox;
    sprayOrigins[i * 3 + 1] = oy;
    sprayOrigins[i * 3 + 2] = oz;

    sprayVels[i * 3] = vx;
    sprayVels[i * 3 + 1] = vy;
    sprayVels[i * 3 + 2] = vz;

    sprayBirthLife[i * 2] = sprayMat.uniforms.uTime.value;
    sprayBirthLife[i * 2 + 1] = life;

    sprayColors[i * 3] = r;
    sprayColors[i * 3 + 1] = g;
    sprayColors[i * 3 + 2] = b;

    sprayMeta[i * 2] = baseSize;
    sprayMeta[i * 2 + 1] = kind;
  }

  // =========================================================================
  // 2. GPU FALLING SNOW AROUND THE CAMERA
  // =========================================================================
  const SNOW_COUNT = settings.particles.fallingSnowCount || 1600;
  const snowSeeds = new Float32Array(SNOW_COUNT * 3);
  const snowParams = new Float32Array(SNOW_COUNT * 2); // speed, size

  for (let i = 0; i < SNOW_COUNT; i++) {
    snowSeeds[i * 3] = Math.random();
    snowSeeds[i * 3 + 1] = Math.random();
    snowSeeds[i * 3 + 2] = Math.random();
    snowParams[i * 2] = 0.75 + Math.random() * 1.1;
    snowParams[i * 2 + 1] = 0.045 + Math.random() * 0.055;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowSeeds, 3));
  snowGeo.setAttribute('aParam', new THREE.BufferAttribute(snowParams, 2));
  snowGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);

  const snowMat = new THREE.ShaderMaterial({
    name: 'gpuFallingSnow',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uSnowFactor: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aParam;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform float uPixelRatio;
      uniform float uSnowFactor;
      varying float vAlpha;

      void main() {
        vec3 box = vec3(52.0, 28.0, 52.0);
        float fall = uTime * (1.2 + aParam.x * 0.9);
        float driftX = uTime * 0.85 + sin(uTime * 0.9 + position.y * 18.0) * 1.1;
        float driftZ = uTime * 0.45 + cos(uTime * 0.7 + position.x * 16.0) * 1.1;

        vec3 rel = vec3(
          position.x * box.x + driftX - uCamPos.x,
          position.y * box.y - fall - uCamPos.y,
          position.z * box.z + driftZ - uCamPos.z
        );
        rel = mod(rel, box) - box * 0.5;
        vec3 worldPos = uCamPos + rel;

        // Soft fade near outer volume edges so flakes never pop in/out
        float edgeDist = length(rel.xz) / (box.x * 0.5);
        vAlpha = (1.0 - smoothstep(0.65, 1.0, edgeDist)) * 0.72 * uSnowFactor;

        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((aParam.y * uPixelRatio * 420.0) / max(-mvPos.z, 0.8), 1.5, 9.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        if (r > 0.5) discard;
        float a = pow(1.0 - r * 2.0, 1.6) * vAlpha;
        gl_FragColor = vec4(0.84, 0.90, 0.98, a);
      }
    `,
  });

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.name = 'fallingSnowPoints';
  snowPoints.frustumCulled = false;
  group.add(snowPoints);

  function applySettings() {
    group.visible = settings.particles.enabled;
    sprayPoints.visible = settings.particles.wheelSprayEnabled;
    snowPoints.visible = settings.particles.fallingSnowEnabled;
    sprayMat.uniforms.uSunColor.value.setHex(settings.lights.sunColor);
  }

  applySettings();

  return {
    group,
    update(dt, elapsed, car, camera) {
      sprayMat.uniforms.uTime.value = elapsed;
      snowMat.uniforms.uTime.value = elapsed;
      if (camera) {
        snowMat.uniforms.uCamPos.value.copy(camera.position);
      }
      if (car) {
        const bw = getBiomeWeights(car.state.x, car.state.z);
        const targetSnow = THREE.MathUtils.clamp(1.0 - bw.desert * 0.94, 0.06, 1.0);
        snowMat.uniforms.uSnowFactor.value +=
          (targetSnow - snowMat.uniforms.uSnowFactor.value) * Math.min(1, dt * 3.0);
      }

      if (!settings.particles.enabled || !settings.particles.wheelSprayEnabled || !car) return;

      const tail = car.getTailLightWorldPositions();
      sprayMat.uniforms.uTailPosL.value.copy(tail.left);
      sprayMat.uniforms.uTailPosR.value.copy(tail.right);
      sprayMat.uniforms.uTailIntensity.value = tail.intensity;

      // Zero spray when the car is stopped!
      const speed = car.state.forwardSpeed;
      const speedAbs = Math.abs(speed);
      if (speedAbs < 0.6) return;

      const speedFactor = Math.min(speedAbs / 18.0, 1.0);
      // Spawn rate scales strongly with wheel speed
      spawnAccum += dt * (28 + speedFactor * 165);
      const countToSpawn = Math.min(48, Math.floor(spawnAccum));
      spawnAccum -= countToSpawn;
      if (countToSpawn <= 0) return;

      const wheels = car.getWheels();
      const yaw = car.state.yaw;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const dirSign = speed >= 0 ? -1 : 1; // fly backwards relative to motion

      for (let s = 0; s < countToSpawn; s++) {
        const w = wheels[s % wheels.length];
        if (!w || !w.surface) continue;

        const sideSign = w.x >= 0 ? 1 : -1;
        const rMetrics = getRiverMetrics(w.worldPos.x, w.worldPos.z);
        const nearRiverBank = rMetrics.distFromCenter < rMetrics.halfW + 6.5;

        const ox = w.worldPos.x + (Math.random() - 0.5) * 0.24;
        const oy = w.surface.inRiver ? WORLD.riverWaterY + 0.04 : w.worldPos.y + 0.08;
        const oz = w.worldPos.z + (Math.random() - 0.5) * 0.24;

        // Backwards & upward spray velocity scaled by wheel speed
        const backSpeed = (1.6 + speedAbs * (0.38 + Math.random() * 0.32)) * dirSign;
        const upSpeed = 1.4 + speedFactor * (3.4 + Math.random() * 2.8);
        const sideSpeed = sideSign * (0.35 + Math.random() * 1.15) * (0.4 + 0.6 * speedFactor);

        const vx = fwdX * backSpeed + rightX * sideSpeed;
        const vy = upSpeed;
        const vz = fwdZ * backSpeed + rightZ * sideSpeed;

        // Lifetime strictly 0.8 to 1.3 seconds
        const life = 0.8 + Math.random() * 0.5;

        let r, g, b, baseSize, kind;
        if (w.surface.inRiver) {
          // Sparkling translucent water drops & splash spray inside river
          kind = Math.random() < 0.68 ? 2 : 1;
          r = 0.72 + Math.random() * 0.18;
          g = 0.82 + Math.random() * 0.14;
          b = 0.92 + Math.random() * 0.08;
          baseSize = kind === 2 ? 0.09 + Math.random() * 0.1 : 0.28 + Math.random() * 0.22;
        } else if (w.surface.type === 'sand' || (w.surface.biome === 'desert' && !nearRiverBank)) {
          // Warm golden-terracotta desert dust clouds & sand clumps
          kind = Math.random() < 0.36 ? 0 : 1;
          const t = 0.56 + Math.random() * 0.22;
          r = t * 1.18;
          g = t * 0.82;
          b = t * 0.5;
          baseSize = kind === 0 ? 0.07 + Math.random() * 0.09 : 0.36 + Math.random() * 0.36;
        } else if (nearRiverBank || w.surface.type === 'rock' || w.surface.type === 'mud' || w.surface.type === 'dirt') {
          // Muddy brown clumps + darker earth clouds near river banks or forest valley
          kind = Math.random() < 0.55 ? 0 : 1;
          const m = 0.16 + Math.random() * 0.16;
          r = m * 1.35;
          g = m * 0.98;
          b = m * 0.72;
          baseSize = kind === 0 ? 0.09 + Math.random() * 0.11 : 0.28 + Math.random() * 0.26;
        } else {
          // White snow clumps mixed with larger soft powder clouds
          kind = Math.random() < 0.42 ? 0 : 1;
          const wTone = 0.8 + Math.random() * 0.18;
          r = wTone * 0.96;
          g = wTone * 0.99;
          b = wTone * 1.05;
          baseSize = kind === 0 ? 0.08 + Math.random() * 0.1 : 0.34 + Math.random() * 0.34;
        }

        spawnParticle(ox, oy, oz, vx, vy, vz, life, r, g, b, baseSize, kind);
      }

      sprayGeo.attributes.position.needsUpdate = true;
      sprayGeo.attributes.aVelocity.needsUpdate = true;
      sprayGeo.attributes.aBirthLife.needsUpdate = true;
      sprayGeo.attributes.aColor.needsUpdate = true;
      sprayGeo.attributes.aMeta.needsUpdate = true;
    },
    applySettings,
    resize() {
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      sprayMat.uniforms.uPixelRatio.value = pr;
      snowMat.uniforms.uPixelRatio.value = pr;
    },
    dispose() {
      sprayGeo.dispose();
      sprayMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      scene.remove(group);
    },
  };
}
