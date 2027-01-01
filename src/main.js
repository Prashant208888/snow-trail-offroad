import './style.css';
import * as THREE from 'three';
import { settings } from './settings.js';
import { createSky, getSunDirection } from './sky.js';
import { createLights } from './lights.js';
import { createTerrain } from './terrain.js';
import { createTrees } from './trees.js';
import { createRiver } from './river.js';
import { createCar } from './car.js';
import { createCameraController } from './camera.js';
import { createParticles } from './particles.js';
import { createPostProcessing } from './postProcessing.js';
import { createHud } from './hud.js';
import { createSnowDeform } from './snowDeform.js';
import { createGarageStore } from './garage.js';
import { createLandmarks } from './landmarks.js';

const canvas = document.getElementById('game-canvas');

// Renderer setup
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: settings.renderer.antialias,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.renderer.pixelRatioCap));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = settings.shadows.enabled;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.shadowMap.type = settings.shadows.softShadows
  ? THREE.PCFSoftShadowMap
  : THREE.BasicShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  settings.camera.fov,
  window.innerWidth / window.innerHeight,
  0.15,
  3600
);

// Open-world economy & garage progression
const garageStore = createGarageStore();

// Modular world systems (each in its own file)
const sky = createSky(scene);
const lights = createLights(scene, renderer);
const snowDeform = createSnowDeform();
const terrain = createTerrain(scene, snowDeform);
const trees = createTrees(scene);
const river = createRiver(scene, renderer, getSunDirection);
const landmarks = createLandmarks(scene);
const particles = createParticles(scene);

// Combine nearby rock and sakura trunk colliders for the SUV
const allColliders = [...terrain.colliders, ...trees.colliders];
const car = createCar(scene, allColliders);
car.applyVehicleConfig(garageStore.getComputedStats(), { refill: true });

const cameraController = createCameraController(camera);
const postProcessing = createPostProcessing(renderer, scene, camera);

function applyAllSettings() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.renderer.pixelRatioCap));
  renderer.setSize(window.innerWidth, window.innerHeight);
  sky.applySettings();
  lights.applySettings();
  terrain.applySettings();
  trees.applySettings();
  river.applySettings();
  car.applySettings();
  particles.applySettings();
  postProcessing.applySettings();
  river.resize(window.innerWidth, window.innerHeight);
  postProcessing.resize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.needsUpdate = true;
}

// Mobile touch input state (primary controller)
const touchInput = { throttle: 0, steer: 0 };

async function toggleFullscreenLandscape() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      await screen.orientation?.lock?.('landscape');
    } else {
      await document.exitFullscreen?.();
    }
  } catch {
    // Some browsers/desktops restrict fullscreen or orientation lock
  }
}

let activeZone = null;

function handleRefuel() {
  const missingL = Math.max(0, car.state.tankCapacity - car.state.fuel);
  if (missingL < 2) {
    hud.showToast('TANK ALREADY FULL');
    return;
  }
  const rate = settings.gameplay.refuelCostPerLitre || 1.5;
  const cost = Math.round(missingL * rate);
  if (garageStore.spendCredits(cost)) {
    car.refuel();
    hud.showToast(`REFUELED ${Math.round(missingL)}L (-${cost} CR)`);
  } else {
    // Allow free emergency reserve fill so player is never permanently stuck
    const affordableL = Math.max(20, Math.floor(garageStore.state.credits / rate));
    const paid = Math.min(garageStore.state.credits, Math.round(affordableL * rate));
    garageStore.spendCredits(paid);
    car.refuel(affordableL);
    hud.showToast(`EMERGENCY REFUEL +${affordableL}L`);
  }
}

const hud = createHud({
  garageStore,
  onCycleCamera() {
    const mode = cameraController.cycleMode();
    hud.setCameraLabel(mode.label);
    postProcessing.resetHistory();
  },
  onResetCar() {
    car.reset();
    snowDeform.reset();
    cameraController.snap();
    postProcessing.resetHistory();
    renderer.shadowMap.needsUpdate = true;
  },
  onToggleFullscreen: toggleFullscreenLandscape,
  onInputChange({ throttle, steer }) {
    touchInput.throttle = throttle;
    touchInput.steer = steer;
  },
  onSettingsChanged: applyAllSettings,
  onRefuel: handleRefuel,
  onSelectOrBuyCar(carId) {
    const res = garageStore.selectOrBuyCar(carId);
    if (res.ok) {
      car.applyVehicleConfig(garageStore.getComputedStats(), { refill: true });
      renderer.shadowMap.needsUpdate = true;
    }
    return res;
  },
  onBuyUpgrade(key) {
    const ok = garageStore.buyUpgrade(key);
    if (ok) {
      car.applyVehicleConfig(garageStore.getComputedStats(), { refill: false });
    }
    return ok;
  },
});
hud.setCameraLabel(cameraController.getMode().label);

document.addEventListener('fullscreenchange', () => {
  hud.setFullscreenLabel(Boolean(document.fullscreenElement));
  handleResize();
});

// Best-effort landscape lock on first mobile touch gesture
window.addEventListener(
  'pointerdown',
  () => {
    if (settings.ui.lockLandscapeHint && screen.orientation?.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  },
  { once: true, passive: true }
);

// Keep lightweight keyboard fallback active when no touch button is held
const keys = new Set();
const PREVENT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

window.addEventListener('keydown', (e) => {
  if (PREVENT_KEYS.has(e.code)) e.preventDefault();
  if (e.repeat && (e.code === 'KeyC' || e.code === 'KeyR' || e.code === 'KeyG' || e.code === 'KeyF')) return;

  if (e.code === 'KeyC') {
    const mode = cameraController.cycleMode();
    hud.setCameraLabel(mode.label);
    postProcessing.resetHistory();
    return;
  }
  if (e.code === 'KeyR') {
    car.reset();
    snowDeform.reset();
    cameraController.snap();
    postProcessing.resetHistory();
    renderer.shadowMap.needsUpdate = true;
    return;
  }
  if (e.code === 'KeyG') {
    if (hud.isGarageOpen()) hud.closeGarage();
    else hud.openGarage();
    return;
  }
  if ((e.code === 'KeyF' || e.code === 'KeyE') && activeZone?.type === 'fuel') {
    handleRefuel();
    return;
  }

  keys.add(e.code);
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
});

function readInput() {
  if (hud.isGarageOpen()) {
    return { throttle: 0, steer: 0 };
  }
  const keyForward = keys.has('KeyW') || keys.has('ArrowUp');
  const keyBackward = keys.has('KeyS') || keys.has('ArrowDown');
  const keyLeft = keys.has('KeyA') || keys.has('ArrowLeft');
  const keyRight = keys.has('KeyD') || keys.has('ArrowRight');

  const keyThrottle = (keyForward ? 1 : 0) - (keyBackward ? 1 : 0);
  const keySteer = (keyLeft ? 1 : 0) - (keyRight ? 1 : 0);

  return {
    throttle: touchInput.throttle !== 0 ? touchInput.throttle : keyThrottle,
    steer: touchInput.steer !== 0 ? touchInput.steer : keySteer,
  };
}

// Responsive resize & orientation handling
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.renderer.pixelRatioCap));
  renderer.setSize(w, h);
  river.resize(w, h);
  particles.resize();
  postProcessing.resize(w, h);
}

window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => {
  setTimeout(handleResize, 120);
});

// Expose quick debug hook for inspecting camera modes / state in dev tools
window.__game = {
  settings,
  car,
  trees,
  garageStore,
  landmarks,
  cameraController,
  openGarage: () => hud.openGarage(),
  closeGarage: () => hud.closeGarage(),
  cycleCamera() {
    const mode = cameraController.cycleMode();
    hud.setCameraLabel(mode.label);
    postProcessing.resetHistory();
    return mode;
  },
  applyAllSettings,
};

// Main loop with open-world distance/biome/fuel economy tracking
const clock = new THREE.Clock();
const carPos = new THREE.Vector3();
let prevX = car.state.x;
let prevZ = car.state.z;
let distCreditAccum = 0;
let saveTimer = 0;
let lowFuelWarned = false;
let shadowFrameCounter = 0;

const BIOME_TOAST = {
  desert: 'RED DESERT',
  forest: 'SAKURA FOREST',
  snow: 'SNOW ALPINE',
};

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  const input = readInput();
  car.update(dt, input);
  snowDeform.update(dt, car);

  // Track odometer distance & earn credits passively while exploring
  const stepDist = Math.hypot(car.state.x - prevX, car.state.z - prevZ);
  prevX = car.state.x;
  prevZ = car.state.z;
  if (stepDist > 0.01 && stepDist < 12) {
    garageStore.addDistance(stepDist);
    distCreditAccum += stepDist;
    if (distCreditAccum >= 18) {
      const earned = Math.floor(distCreditAccum / 18) * 2;
      distCreditAccum %= 18;
      garageStore.state.credits += earned;
    }
  }

  saveTimer += dt;
  if (saveTimer > 6.0) {
    saveTimer = 0;
    garageStore.save();
  }

  // Biome discovery & first river-crossing bonuses
  const curBiome = car.state.currentSurface?.biome;
  if (curBiome && garageStore.discoverBiome(curBiome)) {
    hud.showToast(`DISCOVERED ${BIOME_TOAST[curBiome] || curBiome.toUpperCase()} +400 CR`, 3.4);
  }
  if (car.state.inRiver && garageStore.markRiverCrossed()) {
    hud.showToast('RIVER FORD CROSSED +250 CR', 3.4);
  }

  // One-shot low fuel warning
  if (settings.gameplay.fuelEnabled && car.state.fuelRatio < 0.18 && !lowFuelWarned) {
    lowFuelWarned = true;
    hud.showToast('LOW FUEL — VISIT A PETROL PUMP', 3.8);
  } else if (car.state.fuelRatio > 0.3) {
    lowFuelWarned = false;
  }

  activeZone = landmarks.getNearestZone(car.state.x, car.state.z);
  landmarks.update(elapsed, activeZone);

  cameraController.update(dt, car);
  sky.update(camera.position);
  trees.update(camera.position);
  car.getPosition(carPos);
  lights.update(carPos);

  // Refresh sun shadow map every N frames for major FPS boost
  shadowFrameCounter++;
  const shadowEvery = Math.max(1, settings.shadows.updateEveryNFrames || 2);
  if (settings.shadows.enabled && (shadowFrameCounter % shadowEvery === 0 || shadowFrameCounter <= 2)) {
    renderer.shadowMap.needsUpdate = true;
  }

  river.update(dt, elapsed, car, camera);
  particles.update(dt, elapsed, car, camera);

  // Planar mirror reflection (culled far away; uses fast opaque tree canopies instead of alpha-test blossoms)
  river.renderPlanarReflection(camera, trees.setReflectionMode);

  // Multi-pass HDR post-processing (SSAO -> volumetric headlights + height fog -> motion blur -> bloom -> ACES + grade)
  postProcessing.render(car, elapsed);
  hud.update(dt, car, garageStore, activeZone);
}

// Initial snap before first frame
cameraController.update(0.016, car);
sky.update(camera.position);
trees.update(camera.position);
car.getPosition(carPos);
lights.update(carPos);
animate();
