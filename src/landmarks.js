import * as THREE from 'three';
import { GARAGE_SITE, PETROL_STATIONS, getGroundHeight } from './worldHeight.js';

function createSignTexture(title, subtitle, accentColor = '#ffaa33', bgColor = '#141a24') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 54);
  ctx.fillStyle = accentColor;
  ctx.font = '700 22px ui-monospace, Menlo, monospace';
  ctx.fillText(subtitle, 256, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds realistic 3D Petrol Pump Stations & the Base Garage Service Bay across the open world.
 * Each structure is seated squarely on getGroundHeight(x, z) with warm overhead lighting
 * that reflects cleanly on clearcoat car paint at sunset.
 */
export function createLandmarks(scene) {
  const group = new THREE.Group();
  group.name = 'openWorldLandmarks';
  scene.add(group);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x4b515a, roughness: 0.9, metalness: 0.04 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.48, metalness: 0.65 });
  const pumpBodyMat = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.35, metalness: 0.2 });
  const pumpAccentMat = new THREE.MeshStandardMaterial({ color: 0xd6362e, roughness: 0.35, metalness: 0.15 });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x102820,
    emissive: 0x2ee08c,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const warmLightBarMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d2,
    emissive: 0xffd592,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const fuelZoneRings = [];

  const fuelSignTex = createSignTexture('PETROL PUMP', '24H • DIESEL / 98 OCT', '#ff9d2e', '#161b26');
  const fuelSignMat = new THREE.MeshStandardMaterial({
    map: fuelSignTex,
    emissiveMap: fuelSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.72,
    roughness: 0.35,
  });

  for (const st of PETROL_STATIONS) {
    const sg = new THREE.Group();
    sg.name = st.id;
    const baseY = getGroundHeight(st.x, st.z);
    sg.position.set(st.x, baseY, st.z);
    sg.rotation.y = st.yaw;

    // Concrete apron pad (deep foundation skirt so edges never reveal gaps)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(11.5, 2.6, 13.5), concreteMat);
    pad.position.y = -1.2;
    pad.receiveShadow = true;
    sg.add(pad);

    // Glowing fuel zone ring on the pad
    const ringGeo = new THREE.RingGeometry(4.3, 4.75, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0.16, 0);
    sg.add(ring);
    fuelZoneRings.push(ring);

    // Canopy columns
    for (const sx of [-4.2, 4.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.8, 12), steelMat);
      col.position.set(sx, 2.5, -2.6);
      col.castShadow = true;
      col.receiveShadow = true;
      sg.add(col);
    }

    // Raised fuel island + twin dispensers
    const island = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.32, 1.8), concreteMat);
    island.position.set(0, 0.24, -2.6);
    island.receiveShadow = true;
    sg.add(island);

    for (const px of [-2.0, 2.0]) {
      const pump = new THREE.Group();
      pump.position.set(px, 0.4, -2.6);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.2, 0.72), pumpBodyMat);
      lower.position.y = 0.6;
      lower.castShadow = true;
      pump.add(lower);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.45, 0.78), pumpAccentMat);
      cap.position.y = 1.42;
      cap.castShadow = true;
      pump.add(cap);

      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.3), screenMat);
      screen.position.set(0, 0.96, 0.37);
      pump.add(screen);
      const screenBack = screen.clone();
      screenBack.position.z = -0.37;
      screenBack.rotation.y = Math.PI;
      pump.add(screenBack);

      sg.add(pump);
    }

    // Illuminated canopy roof with signage on front & back
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.85, 7.4), steelMat);
    canopy.position.set(0, 5.2, -1.0);
    canopy.castShadow = true;
    sg.add(canopy);

    const signF = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 0.75), fuelSignMat);
    signF.position.set(0, 5.22, 2.72);
    sg.add(signF);
    const signB = signF.clone();
    signB.position.z = -4.72;
    signB.rotation.y = Math.PI;
    sg.add(signB);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.12, 0.4), warmLightBarMat);
    strip.position.set(0, 4.74, -1.0);
    sg.add(strip);

    const stationLight = new THREE.PointLight(0xffcb7a, 14, 24, 1.5);
    stationLight.position.set(0, 4.3, 0.2);
    sg.add(stationLight);

    group.add(sg);
  }

  // ---- Base Garage & Upgrade Service Bay ----
  const garageSignTex = createSignTexture('GARAGE • UPGRADE', 'CARS • ENGINE • TURBO • TYRES', '#38bdf8', '#121824');
  const garageSignMat = new THREE.MeshStandardMaterial({
    map: garageSignTex,
    emissiveMap: garageSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.8,
    roughness: 0.3,
  });

  const gg = new THREE.Group();
  gg.name = 'baseGarage';
  const gY = getGroundHeight(GARAGE_SITE.x, GARAGE_SITE.z);
  gg.position.set(GARAGE_SITE.x, gY, GARAGE_SITE.z);
  gg.rotation.y = GARAGE_SITE.yaw;

  const gPad = new THREE.Mesh(new THREE.BoxGeometry(13.5, 2.8, 14.5), concreteMat);
  gPad.position.y = -1.26;
  gPad.receiveShadow = true;
  gg.add(gPad);

  const gRingGeo = new THREE.RingGeometry(4.5, 5.0, 40);
  gRingGeo.rotateX(-Math.PI / 2);
  const gRing = new THREE.Mesh(
    gRingGeo,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
  );
  gRing.position.set(0, 0.16, 1.2);
  gg.add(gRing);

  // Open-front garage workshop shell
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x262e3a, roughness: 0.82, metalness: 0.28 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 5.4, 0.45), wallMat);
  backWall.position.set(0, 2.8, -5.6);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  gg.add(backWall);

  for (const sx of [-6.0, 6.0]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 9.6), wallMat);
    sideWall.position.set(sx, 2.8, -1.0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    gg.add(sideWall);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.65, 11.4), steelMat);
  roof.position.set(0, 5.7, -0.4);
  roof.castShadow = true;
  gg.add(roof);

  const gSign = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 0.9), garageSignMat);
  gSign.position.set(0, 5.72, 5.33);
  gg.add(gSign);

  // Tool chest & spare off-road tyre stack inside the bay
  const toolChest = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.72), pumpAccentMat);
  toolChest.position.set(-4.3, 0.72, -4.6);
  gg.add(toolChest);

  const tyreGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.34, 16);
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.92 });
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(tyreGeo, tyreMat);
    sp.position.set(4.4, 0.32 + i * 0.35, -4.3);
    gg.add(sp);
  }

  const gLight = new THREE.PointLight(0xdaf0ff, 18, 28, 1.4);
  gLight.position.set(0, 4.8, 0.8);
  gg.add(gLight);

  group.add(gg);

  return {
    group,
    update(elapsed, activeZone) {
      const pulse = 0.52 + 0.25 * Math.sin(elapsed * 3.8);
      for (let i = 0; i < fuelZoneRings.length; i++) {
        const ring = fuelZoneRings[i];
        const isHere = activeZone?.type === 'fuel' && activeZone.station.id === PETROL_STATIONS[i].id;
        ring.material.opacity = isHere ? 0.95 : pulse * 0.78;
        ring.material.color.setHex(isHere ? 0x34d399 : 0xffb347);
      }
      gRing.material.opacity = activeZone?.type === 'garage' ? 0.98 : pulse;
    },
    getNearestZone(x, z) {
      const gd = Math.hypot(x - GARAGE_SITE.x, z - GARAGE_SITE.z);
      if (gd < GARAGE_SITE.radius) {
        return { type: 'garage', site: GARAGE_SITE, dist: gd };
      }
      for (const st of PETROL_STATIONS) {
        const d = Math.hypot(x - st.x, z - st.z);
        if (d < st.radius) {
          return { type: 'fuel', station: st, dist: d };
        }
      }
      return null;
    },
    dispose() {
      fuelSignTex.dispose();
      garageSignTex.dispose();
      scene.remove(group);
    },
  };
}
