import * as THREE from 'three';
import { settings } from './settings.js';

/**
 * Persistent dynamic world-anchored snow deformation field (512×512 over 104 m × 104 m).
 * Tracks persist for ~2.5 minutes (settings.terrain.snowDeformFadeSeconds = 150 s) using a
 * discrete-step fade accumulator so 8-bit canvas rounding never erases tracks prematurely.
 */
export function createSnowDeform() {
  const size = 512;
  const worldSpan = settings.terrain.snowDeformSpan || 104;
  const metersPerPx = worldSpan / size;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });

  // Mid-gray (128) = undeformed snow surface
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  const scratch = document.createElement('canvas');
  scratch.width = size;
  scratch.height = size;
  const sCtx = scratch.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const centerWorld = new THREE.Vector2(0, 0);
  const uniforms = {
    uDeformMap: { value: texture },
    uDeformCenter: { value: centerWorld },
    uDeformSpan: { value: worldSpan },
    uDeformEnabled: { value: settings.terrain.snowDeformationEnabled ? 1.0 : 0.0 },
  };

  let initialized = false;
  let treadPhase = 0;
  let fadeAccum = 0;
  let lastStampX = Infinity;
  let lastStampZ = Infinity;

  function recenterIfNeeded(targetX, targetZ) {
    if (!initialized) {
      centerWorld.set(
        Math.round(targetX / metersPerPx) * metersPerPx,
        Math.round(targetZ / metersPerPx) * metersPerPx
      );
      initialized = true;
      return;
    }

    const dx = targetX - centerWorld.x;
    const dz = targetZ - centerWorld.y;
    // Wait until SUV moves 14 m from patch center so long track trails stay visible behind it
    if (Math.abs(dx) < 14 && Math.abs(dz) < 14) return;

    const shiftPxX = Math.round(dx / metersPerPx);
    const shiftPxZ = Math.round(dz / metersPerPx);
    if (shiftPxX === 0 && shiftPxZ === 0) return;

    sCtx.fillStyle = 'rgb(128, 128, 128)';
    sCtx.fillRect(0, 0, size, size);
    sCtx.drawImage(canvas, -shiftPxX, -shiftPxZ);

    ctx.fillStyle = 'rgb(128, 128, 128)';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(scratch, 0, 0);

    centerWorld.x += shiftPxX * metersPerPx;
    centerWorld.y += shiftPxZ * metersPerPx;
    texture.needsUpdate = true;
  }

  function worldToPx(wx, wz) {
    return {
      px: ((wx - centerWorld.x) / worldSpan + 0.5) * size,
      py: ((wz - centerWorld.y) / worldSpan + 0.5) * size,
    };
  }

  /**
   * Stamps depressed tyre tracks + raised outer snow lips underneath each wheel on snow.
   */
  function stampWheel(wx, wz, yaw, surfaceType, speedAbs, dt) {
    if (!settings.terrain.snowDeformationEnabled) return;
    if (surfaceType !== 'snow' && surfaceType !== 'packed') return;

    const { px, py } = worldToPx(wx, wz);
    if (px < -16 || px > size + 16 || py < -16 || py > size + 16) return;

    const depthStrength = surfaceType === 'snow' ? 0.62 : 0.34;
    const rimStrength = surfaceType === 'snow' ? 0.45 : 0.24;
    const treadMod = 0.72 + 0.28 * Math.sin(treadPhase + speedAbs * dt * 2.5);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw);

    const wPx = 0.38 / metersPerPx;
    const lipGrad = ctx.createLinearGradient(-wPx * 1.45, 0, wPx * 1.45, 0);
    lipGrad.addColorStop(0.0, 'rgba(128,128,128,0)');
    lipGrad.addColorStop(0.18, `rgba(226,226,226,${rimStrength})`);
    lipGrad.addColorStop(0.36, `rgba(14,14,14,${depthStrength * treadMod})`);
    lipGrad.addColorStop(0.5, `rgba(8,8,8,${depthStrength * treadMod})`);
    lipGrad.addColorStop(0.64, `rgba(14,14,14,${depthStrength * treadMod})`);
    lipGrad.addColorStop(0.82, `rgba(226,226,226,${rimStrength})`);
    lipGrad.addColorStop(1.0, 'rgba(128,128,128,0)');

    ctx.fillStyle = lipGrad;
    ctx.fillRect(-wPx * 1.45, -wPx * 0.65, wPx * 2.9, wPx * 1.3);
    ctx.restore();
    texture.needsUpdate = true;
  }

  /**
   * Very slow drift-fill healing (~2.5 minutes full fade) in discrete alpha steps
   * so 8-bit quantization never erases tracks early.
   */
  function healSlowly(dt) {
    const fadeSec = Math.max(30, settings.terrain.snowDeformFadeSeconds || 150);
    // Step size: alpha = 0.045 (~11 levels of 255) once every ~6.9 seconds for 150s e-folding fade
    const stepAlpha = 0.045;
    const stepInterval = fadeSec * stepAlpha * 0.65; // ~95% healed by ~150 s
    fadeAccum += dt;
    if (fadeAccum >= stepInterval) {
      fadeAccum -= stepInterval;
      ctx.save();
      ctx.fillStyle = `rgba(128, 128, 128, ${stepAlpha})`;
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
      texture.needsUpdate = true;
    }
  }

  function update(dt, car) {
    uniforms.uDeformEnabled.value = settings.terrain.snowDeformationEnabled ? 1.0 : 0.0;
    if (!settings.terrain.snowDeformationEnabled || !car) return;

    recenterIfNeeded(car.state.x, car.state.z);
    healSlowly(dt);

    const speedAbs = Math.abs(car.state.forwardSpeed);
    if (speedAbs < 0.08) return;

    // Throttle expensive 512×512 canvas draws & GPU uploads to >=0.24 m moved
    const moved = Math.hypot(car.state.x - lastStampX, car.state.z - lastStampZ);
    if (moved < 0.24) return;
    lastStampX = car.state.x;
    lastStampZ = car.state.z;

    treadPhase += speedAbs * dt * 9.5;
    const wheels = car.getWheels ? car.getWheels() : [];
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (!w.surface) continue;
      stampWheel(w.worldPos.x, w.worldPos.z, car.state.yaw, w.surface.type, speedAbs, dt);
    }
  }

  return {
    texture,
    uniforms,
    update,
    reset() {
      ctx.fillStyle = 'rgb(128, 128, 128)';
      ctx.fillRect(0, 0, size, size);
      initialized = false;
      fadeAccum = 0;
      lastStampX = Infinity;
      lastStampZ = Infinity;
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}
