import * as THREE from 'three';
import { settings } from './settings.js';
import { getGroundHeight } from './worldHeight.js';

export const CAMERA_MODES = [
  { id: 'chase', label: 'Chase' },
  { id: 'front', label: 'Front' },
  { id: 'wheel', label: 'Low Wheel' },
];

/**
 * Multi-view camera controller:
 * - Chase: smoothly damped behind & above the SUV with terrain clearance
 * - Front: hood/bumper perspective looking down the trail
 * - Low Wheel: close alongside the front-left wheel to watch steering, spin, and suspension travel
 */
export function createCameraController(camera) {
  let modeIndex = 0;

  const currentPos = new THREE.Vector3();
  const currentLook = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  let initialized = false;

  function cycleMode() {
    modeIndex = (modeIndex + 1) % CAMERA_MODES.length;
    // Snap quickly on manual switch so switching feels crisp
    initialized = false;
    return CAMERA_MODES[modeIndex];
  }

  function getMode() {
    return CAMERA_MODES[modeIndex];
  }

  function update(dt, car) {
    const mode = CAMERA_MODES[modeIndex].id;
    const { x, z, yaw, bodyY, pitch, roll, forwardSpeed, steerAngle } = car.state;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    if (mode === 'chase') {
      const dist = settings.camera.chaseDistance;
      const height = settings.camera.chaseHeight;
      // Gentle dynamic pull-back at speed
      const speedPull = Math.min(Math.abs(forwardSpeed) * 0.09, 1.8);
      desiredPos.set(
        x - fwdX * (dist + speedPull),
        bodyY + height,
        z - fwdZ * (dist + speedPull)
      );
      // Keep camera safely above hills behind the car
      const camGround = getGroundHeight(desiredPos.x, desiredPos.z);
      desiredPos.y = Math.max(desiredPos.y, camGround + 1.45);

      desiredLook.set(
        x + fwdX * 7.5,
        bodyY + 1.35 + Math.sin(pitch) * 1.4,
        z + fwdZ * 7.5
      );
    } else if (mode === 'front') {
      // Mounted at the front hood edge looking forward down the trail
      desiredPos.set(
        x + fwdX * 1.35,
        bodyY + 1.56 + Math.sin(pitch) * 0.8,
        z + fwdZ * 1.35
      );
      desiredLook.set(
        x + fwdX * 24.0 + rightX * Math.sin(steerAngle) * 2.5,
        bodyY + 1.2 + Math.sin(pitch) * 9.0,
        z + fwdZ * 24.0 + rightZ * Math.sin(steerAngle) * 2.5
      );
    } else {
      // Low wheel view beside the front-left wheel so spin, steering & suspension travel shine
      const localRightOffset = -2.25; // outside left side
      const localFwdOffset = -0.05; // slightly aft of front axle looking forward
      desiredPos.set(
        x + rightX * localRightOffset + fwdX * localFwdOffset,
        bodyY + 0.56 - Math.sin(roll) * 0.25,
        z + rightZ * localRightOffset + fwdZ * localFwdOffset
      );
      const camGround = getGroundHeight(desiredPos.x, desiredPos.z);
      desiredPos.y = Math.max(desiredPos.y, camGround + 0.28);

      desiredLook.set(
        x + rightX * -0.78 + fwdX * 2.05,
        bodyY + 0.42,
        z + rightZ * -0.78 + fwdZ * 2.05
      );
    }

    if (!initialized) {
      currentPos.copy(desiredPos);
      currentLook.copy(desiredLook);
      initialized = true;
    } else if (mode === 'chase') {
      const k = 1 - Math.exp(-settings.camera.chaseFollowLag * Math.min(dt, 0.05));
      const kLook = 1 - Math.exp(-(settings.camera.chaseFollowLag + 3.0) * Math.min(dt, 0.05));
      currentPos.lerp(desiredPos, k);
      currentLook.lerp(desiredLook, kLook);
    } else {
      // Rigidly responsive mount for front and low wheel views
      const k = 1 - Math.exp(-26 * Math.min(dt, 0.05));
      currentPos.lerp(desiredPos, k);
      currentLook.lerp(desiredLook, k);
    }

    camera.position.copy(currentPos);
    camera.lookAt(currentLook);
  }

  return {
    cycleMode,
    getMode,
    update,
    snap() {
      initialized = false;
    },
  };
}
