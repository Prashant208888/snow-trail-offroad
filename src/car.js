import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { settings } from './settings.js';
import {
  WORLD,
  getGroundHeight,
  getSurfaceInfo,
  getTrailCenterX,
  getTrailYaw,
} from './worldHeight.js';
import {
  createTireBumpTexture,
  createOffroadTreadGeometry,
  createLicensePlates,
  applySnowMudShader,
} from './carDetails.js';

/**
 * Exact real-world Toyota Land Cruiser 2022 dimensions measured from public/car.glb
 * after normalizing to 4.90 m length (1 unit = 1 metre).
 */
export const CAR_SPEC = {
  length: 4.9,
  width: 2.17,
  height: 1.83,
  wheelbase: 2.797, // front z = -1.3985, rear z = +1.3985
  trackWidth: 1.642, // left x = -0.821, right x = +0.821
  wheelRadius: 0.414,
  wheelWidth: 0.283,
  maxSteerAngle: 0.48, // ~27.5 deg
  maxSuspensionTravel: 0.14,
  chassisRadius: 1.08,
};

/**
 * Splits a merged BufferGeometry (indexed or non-indexed) into FL, FR, RL, RR
 * sub-geometries based on each triangle's centroid in normalized car space
 * (after scaling, centering wheelbase, and rotating 180° to face -Z).
 */
function splitGeometryByQuadrant(geometry) {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.attributes.position;
  const norm = nonIndexed.attributes.normal;
  const uv = nonIndexed.attributes.uv;

  const buckets = {
    FL: { pos: [], norm: [], uv: [] },
    FR: { pos: [], norm: [], uv: [] },
    RL: { pos: [], norm: [], uv: [] },
    RR: { pos: [], norm: [], uv: [] },
  };

  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    // Normalized car space: -Z is front, -X is left
    const key = (cz < 0 ? 'F' : 'R') + (cx < 0 ? 'L' : 'R');
    const b = buckets[key];
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      b.pos.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      if (norm) b.norm.push(norm.getX(vi), norm.getY(vi), norm.getZ(vi));
      if (uv) b.uv.push(uv.getX(vi), uv.getY(vi));
    }
  }

  const result = {};
  for (const [key, b] of Object.entries(buckets)) {
    if (!b.pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    if (b.norm.length) {
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    } else {
      geo.computeVertexNormals();
    }
    if (b.uv.length) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    }
    result[key] = geo;
  }

  if (geometry.index) nonIndexed.dispose();
  return result;
}

/**
 * Splits a rear lamp/reflector mesh into upper high-mount brake lamp (y > splitY)
 * and lower bumper reflectors (y <= splitY) so only actual brake lamps glow bright.
 */
function splitGeometryByY(geometry, splitY) {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.attributes.position;
  const norm = nonIndexed.attributes.normal;

  const upper = { pos: [], norm: [] };
  const lower = { pos: [], norm: [] };

  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const target = cy > splitY ? upper : lower;
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      target.pos.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      if (norm) target.norm.push(norm.getX(vi), norm.getY(vi), norm.getZ(vi));
    }
  }

  const makeGeo = (b) => {
    if (!b.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    if (b.norm.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    else g.computeVertexNormals();
    return g;
  };

  if (geometry.index) nonIndexed.dispose();
  return { upper: makeGeo(upper), lower: makeGeo(lower) };
}

/**
 * Creates the full PBR material palette matched to the Land Cruiser GLB meshes.
 */
function createCarMaterials() {
  return {
    bodyPaint: new THREE.MeshPhysicalMaterial({
      name: 'bodyPaint',
      color: 0x11161f, // rich obsidian black preserving shadow/panel detail
      metalness: 0.34,
      roughness: settings.car.basePaintRoughness, // 0.5 base coat under clearcoat
      clearcoat: settings.car.clearcoat, // 1.0
      clearcoatRoughness: settings.car.clearcoatRoughness, // 0.03
      envMapIntensity: 1.45,
      side: THREE.DoubleSide,
    }),
    bodyPaintSecondary: new THREE.MeshPhysicalMaterial({
      name: 'bodyPaintSecondary',
      color: 0x141a24,
      metalness: 0.32,
      roughness: settings.car.basePaintRoughness, // 0.5 base coat under clearcoat
      clearcoat: settings.car.clearcoat, // 1.0
      clearcoatRoughness: settings.car.clearcoatRoughness, // 0.03
      envMapIntensity: 1.38,
      side: THREE.DoubleSide,
    }),
    // MeshStandardMaterial ensures ZERO clearcoat on black plastic trim
    blackTrim: new THREE.MeshStandardMaterial({
      name: 'blackTrim',
      color: 0x181c22,
      metalness: 0.08,
      roughness: 0.82,
      side: THREE.DoubleSide,
    }),
    glossBlackTrim: new THREE.MeshStandardMaterial({
      name: 'glossBlackTrim',
      color: 0x141820,
      metalness: 0.38,
      roughness: 0.36,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
    }),
    interiorMatte: new THREE.MeshStandardMaterial({
      name: 'interiorMatte',
      color: 0x181b20,
      metalness: 0.04,
      roughness: 0.92,
      side: THREE.DoubleSide,
    }),
    interiorHeadliner: new THREE.MeshStandardMaterial({
      name: 'interiorHeadliner',
      color: 0x2b3038,
      metalness: 0.02,
      roughness: 0.95,
      side: THREE.DoubleSide,
    }),
    darkGlass: new THREE.MeshPhysicalMaterial({
      name: 'darkGlass',
      color: 0x0b121b,
      metalness: 0.16,
      roughness: 0.1,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
    }),
    lampClearGlass: new THREE.MeshPhysicalMaterial({
      name: 'lampClearGlass',
      color: 0xdce6f0,
      metalness: 0.05,
      roughness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      envMapIntensity: 0.9,
    }),
    tailClearGlass: new THREE.MeshPhysicalMaterial({
      name: 'tailClearGlass',
      color: 0x2b1214,
      metalness: 0.08,
      roughness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
    tailRedGlass: new THREE.MeshPhysicalMaterial({
      name: 'tailRedGlass',
      color: 0x7a1014,
      metalness: 0.08,
      roughness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
    rubber: new THREE.MeshStandardMaterial({
      name: 'rubber',
      color: 0x14161a,
      metalness: 0.04,
      roughness: 0.92,
    }),
    metalRim: new THREE.MeshStandardMaterial({
      name: 'metalRim',
      color: 0x5c6470,
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 0.9,
    }),
    chrome: new THREE.MeshStandardMaterial({
      name: 'chrome',
      color: 0xc8d2dc,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 0.95,
    }),
    brakeRotor: new THREE.MeshStandardMaterial({
      name: 'brakeRotor',
      color: 0x6c737c,
      metalness: 0.85,
      roughness: 0.36,
    }),
    brakeCaliper: new THREE.MeshStandardMaterial({
      name: 'brakeCaliper',
      color: 0x2a2f38,
      metalness: 0.55,
      roughness: 0.42,
    }),
    // Only the inner lamp bulbs / DRL strips / red LED bars glow — never outer glass covers!
    headlightLamp: new THREE.MeshStandardMaterial({
      name: 'headlightLamp',
      color: 0xfff8ea,
      emissive: 0xfff1cf,
      emissiveIntensity: settings.car.headlightGlow ? 2.6 : 0.0,
      roughness: 0.18,
      metalness: 0.1,
    }),
    headlightReflector: new THREE.MeshStandardMaterial({
      name: 'headlightReflector',
      color: 0xd0d8e0,
      metalness: 0.92,
      roughness: 0.14,
      emissive: 0xffe8ba,
      emissiveIntensity: settings.car.headlightGlow ? 0.35 : 0.0,
    }),
    mirrorBlinker: new THREE.MeshStandardMaterial({
      name: 'mirrorBlinker',
      color: 0x4b3518,
      metalness: 0.2,
      roughness: 0.3,
    }),
    tailLightLamp: new THREE.MeshStandardMaterial({
      name: 'tailLightLamp',
      color: 0x8f1116,
      emissive: 0xe61b1f,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.05,
    }),
    tailReflector: new THREE.MeshStandardMaterial({
      name: 'tailReflector',
      color: 0x5c1115,
      metalness: 0.18,
      roughness: 0.28,
    }),
  };
}

/**
 * Loads public/car.glb, normalizes scale/origin/facing direction, splits all 4 wheel
 * assemblies (tire, rim, center cap, rotor spin; caliper steers with knuckle only),
 * and assigns physically based materials by mesh & material name.
 */
export function createCar(scene, colliders = []) {
  const root = new THREE.Group();
  root.name = 'suvRoot';
  scene.add(root);

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'suvBody';
  root.add(bodyGroup);

  const mats = createCarMaterials();
  const bodyMeshes = [];
  const wheelMeshes = [];
  const treadMeshes = [];

  // Gritty rubber bump texture for close-up sidewall/tread realism
  const tireBumpTex = createTireBumpTexture();
  mats.rubber.bumpMap = tireBumpTex;
  mats.rubber.bumpScale = 0.012;
  mats.rubber.needsUpdate = true;

  const treadMat = new THREE.MeshStandardMaterial({
    name: 'offroadTread',
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.04,
    bumpMap: tireBumpTex,
    bumpScale: 0.014,
  });

  // Procedural noise-broken snow & mud layer in the paint & lower trim shaders
  const initialMud = settings.car.snowMudLayer ? settings.car.snowMudAmount : 0;
  const snowMudControllers = [
    applySnowMudShader(mats.bodyPaint, { amount: initialMud, isTrim: false }),
    applySnowMudShader(mats.bodyPaintSecondary, { amount: initialMud, isTrim: false }),
    applySnowMudShader(mats.blackTrim, { amount: initialMud, isTrim: true }),
    applySnowMudShader(mats.glossBlackTrim, { amount: initialMud, isTrim: true }),
  ];

  // Separate CanvasTexture number plates reading "AZAMGARH" (rear & front)
  const plates = createLicensePlates();
  plates.group.visible = settings.car.licensePlate;
  bodyGroup.add(plates.group);

  // Pre-create the 4 wheel pivot rigs so physics & cameras work from frame 1
  const wheelDefs = [
    { name: 'FL', x: -CAR_SPEC.trackWidth * 0.5, z: -CAR_SPEC.wheelbase * 0.5, front: true },
    { name: 'FR', x: CAR_SPEC.trackWidth * 0.5, z: -CAR_SPEC.wheelbase * 0.5, front: true },
    { name: 'RL', x: -CAR_SPEC.trackWidth * 0.5, z: CAR_SPEC.wheelbase * 0.5, front: false },
    { name: 'RR', x: CAR_SPEC.trackWidth * 0.5, z: CAR_SPEC.wheelbase * 0.5, front: false },
  ];

  const wheels = wheelDefs.map((wd) => {
    const steerPivot = new THREE.Group();
    steerPivot.name = `wheelSteer_${wd.name}`;
    steerPivot.position.set(wd.x, CAR_SPEC.wheelRadius, wd.z);

    const spinPivot = new THREE.Group();
    spinPivot.name = `wheelSpin_${wd.name}`;
    steerPivot.add(spinPivot);

    root.add(steerPivot);
    return {
      ...wd,
      steerPivot,
      spinPivot,
      worldPos: new THREE.Vector3(),
      groundY: 0,
      surface: null,
    };
  });
  const wheelMap = Object.fromEntries(wheels.map((w) => [w.name, w]));

  // Dual headlight SpotLights for crisp evening beam illumination on the snow
  const leftHeadlight = new THREE.SpotLight(0xffe9c2, settings.lights.headlightIntensity, 68, Math.PI * 0.19, 0.48, 1.25);
  leftHeadlight.position.set(-0.76, 0.98, -2.06);
  leftHeadlight.target.position.set(-0.55, 0.05, -24);
  bodyGroup.add(leftHeadlight);
  bodyGroup.add(leftHeadlight.target);

  const rightHeadlight = new THREE.SpotLight(0xffe9c2, settings.lights.headlightIntensity, 68, Math.PI * 0.19, 0.48, 1.25);
  rightHeadlight.position.set(0.76, 0.98, -2.06);
  rightHeadlight.target.position.set(0.55, 0.05, -24);
  bodyGroup.add(rightHeadlight);
  bodyGroup.add(rightHeadlight.target);

  // Subtle rear crimson tail-light glow PointLight so nearby snow catches natural red (never hot pink)
  const rearTailLight = new THREE.PointLight(0xd91016, 1.0, 5.5, 2.0);
  rearTailLight.position.set(0, 1.0, 2.75);
  bodyGroup.add(rearTailLight);

  // Roof LED off-road light bar (enabled on upgraded/custom garage vehicles)
  const lightBarGroup = new THREE.Group();
  lightBarGroup.name = 'roofLightBar';
  lightBarGroup.position.set(0, 1.9, -0.58);
  const barHousing = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 0.085, 0.11),
    mats.blackTrim
  );
  barHousing.castShadow = true;
  lightBarGroup.add(barHousing);
  const barLedMat = new THREE.MeshStandardMaterial({
    name: 'roofBarLed',
    color: 0xffffff,
    emissive: 0xffeacc,
    emissiveIntensity: 3.6,
    roughness: 0.16,
  });
  const barStrip = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.045, 0.02), barLedMat);
  barStrip.position.set(0, 0, -0.056);
  lightBarGroup.add(barStrip);
  for (const sx of [-0.62, 0.62]) {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.14), mats.blackTrim);
    bracket.position.set(sx, -0.075, 0.01);
    lightBarGroup.add(bracket);
  }
  lightBarGroup.visible = false;
  bodyGroup.add(lightBarGroup);

  const modelStatus = { loaded: false, error: null };

  // Dynamic vehicle performance/visual profile overridden by garageStore
  let baseWheelRadius = CAR_SPEC.wheelRadius;
  const vehConfig = {
    id: 'land_cruiser',
    name: 'Land Cruiser V8',
    hp: 380,
    powerScale: 1.0,
    topSpeedMs: 118 / 3.6,
    topSpeedKmh: 118,
    gripScale: 1.0,
    lift: 0.0,
    tyreScale: 1.0,
    tankCapacity: 85,
    fuelBurnScale: 1.0,
    suspensionFreqScale: 1.0,
    lightBar: false,
    plateText: 'AZAMGARH',
  };

  // Load and process public/car.glb
  const loader = new GLTFLoader();
  loader.load(
    '/car.glb',
    (gltf) => {
      // Collect every mesh from the GLB in source order
      const rawMeshes = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((obj) => {
        if (obj.isMesh) rawMeshes.push(obj);
      });

      // Compute raw overall bounds across all GLB meshes in world space
      const rawBox = new THREE.Box3().setFromObject(gltf.scene);
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const scaleFactor = CAR_SPEC.length / rawSize.z;

      // Rotate 180° around Y so raw front (+Z) faces driving direction (-Z), then scale to 4.90 m
      const normMatrix = new THREE.Matrix4()
        .makeRotationY(Math.PI)
        .multiply(new THREE.Matrix4().makeScale(scaleFactor, scaleFactor, scaleFactor));

      // Map GLB root nodes to their original glTF mesh index (node 22 has 2 primitives)
      const nodeMeshIndex = new Map();
      gltf.scene.children.forEach((child, idx) => {
        if (child.isMesh) {
          nodeMeshIndex.set(child, idx);
        } else {
          child.traverse((sub) => {
            if (sub.isMesh) nodeMeshIndex.set(sub, idx);
          });
        }
      });

      // Compute exact wheelbase center from tire mesh (index 19, mat "Regular", 1664 verts)
      const tireRaw = rawMeshes.find(
        (m) => nodeMeshIndex.get(m) === 19 || (m.material?.name === 'Regular' && m.geometry.attributes.position.count === 1664)
      );
      let shiftZ = 0;
      let shiftY = 0;
      let tireSplit = null;

      if (tireRaw) {
        const tmpTire = tireRaw.geometry.clone();
        tmpTire.applyMatrix4(tireRaw.matrixWorld);
        tmpTire.applyMatrix4(normMatrix);
        tireSplit = splitGeometryByQuadrant(tmpTire);
        tmpTire.dispose();

        const tireCenters = {};
        let minY = Infinity;
        for (const [k, geo] of Object.entries(tireSplit)) {
          geo.computeBoundingBox();
          const bb = geo.boundingBox;
          minY = Math.min(minY, bb.min.y);
          tireCenters[k] = bb.getCenter(new THREE.Vector3());
        }
        const frontZ = (tireCenters.FL.z + tireCenters.FR.z) * 0.5;
        const rearZ = (tireCenters.RL.z + tireCenters.RR.z) * 0.5;
        shiftZ = -((frontZ + rearZ) * 0.5);
        shiftY = -minY;

        CAR_SPEC.wheelbase = Math.abs(rearZ - frontZ);
        CAR_SPEC.trackWidth = Math.abs(tireCenters.FR.x - tireCenters.FL.x);
        tireSplit.FL.computeBoundingBox();
        CAR_SPEC.wheelRadius = (tireSplit.FL.boundingBox.max.y - tireSplit.FL.boundingBox.min.y) * 0.5;

        for (const [k, center] of Object.entries(tireCenters)) {
          const w = wheelMap[k];
          if (!w) continue;
          w.x = center.x;
          w.z = center.z + shiftZ;
          w.steerPivot.position.set(w.x, CAR_SPEC.wheelRadius, w.z);
        }
      }

      const finalMatrix = new THREE.Matrix4()
        .makeTranslation(0, shiftY, shiftZ)
        .multiply(normMatrix);

      const ensureNormals = (geo) => {
        if (!geo.attributes.normal) {
          geo.computeVertexNormals();
        }
        return geo;
      };

      const addWheelPart = (geo, mat, partName, spinsWithWheel) => {
        const split = splitGeometryByQuadrant(geo);
        for (const [k, subGeo] of Object.entries(split)) {
          const w = wheelMap[k];
          if (!w) continue;
          // Shift geometry into the wheel's own center origin so spin & steer have zero wobble
          subGeo.translate(-w.x, -CAR_SPEC.wheelRadius, -w.z);
          ensureNormals(subGeo);
          const mesh = new THREE.Mesh(subGeo, mat);
          mesh.name = `${partName}_${k}`;
          mesh.castShadow = settings.car.castShadows && settings.shadows.enabled;
          mesh.receiveShadow = settings.car.receiveShadows;
          (spinsWithWheel ? w.spinPivot : w.steerPivot).add(mesh);
          wheelMeshes.push(mesh);
        }
      };

      const addBodyPart = (geo, mat, name) => {
        ensureNormals(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = name;
        mesh.castShadow = settings.car.castShadows && settings.shadows.enabled;
        mesh.receiveShadow = settings.car.receiveShadows;
        bodyGroup.add(mesh);
        bodyMeshes.push(mesh);
        return mesh;
      };

      for (const m of rawMeshes) {
        const idx = nodeMeshIndex.get(m);
        const matName = m.material?.name || '';
        const geo = m.geometry.clone();
        geo.applyMatrix4(m.matrixWorld);
        geo.applyMatrix4(finalMatrix);

        // 4-wheel parts (split around each wheel's own center!)
        if (idx === 19) {
          addWheelPart(geo, mats.rubber, 'tire', true);
          geo.dispose();
          continue;
        }
        if (idx === 20) {
          addWheelPart(geo, mats.chrome, 'hubCap', true);
          geo.dispose();
          continue;
        }
        if (idx === 21) {
          addWheelPart(geo, mats.metalRim, 'rim', true);
          geo.dispose();
          continue;
        }
        if (idx === 23) {
          // Brake calipers steer with the wheel knuckle, do NOT spin!
          addWheelPart(geo, mats.brakeCaliper, 'caliper', false);
          geo.dispose();
          continue;
        }
        if (idx === 24) {
          addWheelPart(geo, mats.brakeRotor, 'rotor', true);
          geo.dispose();
          continue;
        }

        // Body paint, glass, trim, and lamp-only emissive assignment by mesh index & material name
        if (idx === 0) {
          addBodyPart(geo, mats.bodyPaint, 'body_shell');
        } else if (idx === 1) {
          addBodyPart(geo, mats.bodyPaintSecondary, 'body_panels');
        } else if (idx === 2) {
          addBodyPart(geo, mats.blackTrim, 'mirror_housing');
        } else if (idx === 3) {
          // Actual headlight projector & fog lamp bulbs (glows!)
          addBodyPart(geo, mats.headlightLamp, 'headlight_bulbs');
        } else if (idx === 4) {
          addBodyPart(geo, mats.blackTrim, 'headlight_housing');
        } else if (idx === 5) {
          addBodyPart(geo, mats.blackTrim, 'taillight_housing');
        } else if (idx === 6) {
          // Actual rear red LED taillight strip (glows brighter on brake!)
          addBodyPart(geo, mats.tailLightLamp, 'taillight_led_bar');
        } else if (idx === 7) {
          // Split upper high-mount center stop lamp (glows!) from lower bumper reflectors (non-glowing)
          const { upper, lower } = splitGeometryByY(geo, 1.25);
          if (upper) addBodyPart(upper, mats.tailLightLamp, 'center_brake_lamp');
          if (lower) addBodyPart(lower, mats.tailReflector, 'rear_bumper_reflectors');
          geo.dispose();
        } else if (idx === 8) {
          addBodyPart(geo, mats.mirrorBlinker, 'mirror_blinker_strip');
        } else if (idx === 9) {
          // Inner headlight/fog chrome reflector bowls
          addBodyPart(geo, mats.headlightReflector, 'headlight_reflectors');
        } else if (idx === 10) {
          // Actual front LED DRL lamp strip (glows!)
          addBodyPart(geo, mats.headlightLamp, 'headlight_drl');
        } else if (idx === 11) {
          // Rear taillight inner red LED cluster (uses same red Metallic material #6 in GLB!)
          addBodyPart(geo, mats.tailLightLamp, 'taillight_led_inner');
        } else if (idx === 12) {
          addBodyPart(geo, mats.glossBlackTrim, 'grille_and_exterior_trim');
        } else if (idx === 13) {
          // Outer rear brake-light & reflector glass covers (NOT glowing)
          addBodyPart(geo, mats.tailRedGlass, 'rear_lamp_covers');
        } else if (idx === 14) {
          // Rear taillight lower glass cover (NOT glowing!)
          addBodyPart(geo, mats.tailClearGlass, 'taillight_lower_glass');
        } else if (idx === 15) {
          // Rear taillight upper red-tinted glass cover (NOT glowing!)
          addBodyPart(geo, mats.tailRedGlass, 'taillight_upper_glass');
        } else if (idx === 16) {
          // Cabin windshield, side & rear windows
          addBodyPart(geo, mats.darkGlass, 'cabin_windows');
        } else if (idx === 17) {
          // Front headlight, fog lamp & mirror blinker outer glass covers (NOT glowing!)
          addBodyPart(geo, mats.lampClearGlass, 'headlight_glass_cover');
        } else if (idx === 18) {
          addBodyPart(geo, mats.blackTrim, 'headlight_bezel');
        } else if (idx === 22 && matName === 'White') {
          addBodyPart(geo, mats.interiorHeadliner, 'interior_headliner');
        } else if (idx === 22) {
          addBodyPart(geo, mats.interiorMatte, 'interior_and_chassis');
        } else if (idx === 25) {
          addBodyPart(geo, mats.blackTrim, 'window_pillars_trim');
        } else {
          addBodyPart(geo, mats.blackTrim, `part_${idx}_${matName}`);
        }
      }

      if (tireSplit) {
        Object.values(tireSplit).forEach((g) => g.dispose());
      }

      // Add chunky off-road mud-terrain tread blocks + sidewall shoulder lugs around every wheel
      const baseCarcassRadius = CAR_SPEC.wheelRadius;
      const treadGeo = createOffroadTreadGeometry(baseCarcassRadius, CAR_SPEC.wheelWidth);
      for (const w of wheels) {
        const treadMesh = new THREE.Mesh(treadGeo, treadMat);
        treadMesh.name = `offroadTread_${w.name}`;
        treadMesh.castShadow = settings.car.castShadows && settings.shadows.enabled;
        treadMesh.receiveShadow = settings.car.receiveShadows;
        treadMesh.visible = settings.car.offroadTires;
        w.spinPivot.add(treadMesh);
        wheelMeshes.push(treadMesh);
        treadMeshes.push(treadMesh);
      }
      // Match effective outer wheel radius so chunky lugs sit right on the snow
      if (settings.car.offroadTires) {
        CAR_SPEC.wheelRadius = baseCarcassRadius + 0.016;
      }
      baseWheelRadius = CAR_SPEC.wheelRadius;
      CAR_SPEC.wheelRadius = baseWheelRadius * vehConfig.tyreScale;

      // Compute final normalized dimensions for verification
      const bodyBox = new THREE.Box3();
      for (const bm of bodyMeshes) {
        bm.geometry.computeBoundingBox();
        bodyBox.union(bm.geometry.boundingBox);
      }
      const bodySize = bodyBox.getSize(new THREE.Vector3());
      modelStatus.debug = {
        rawSize: rawSize.toArray().map((v) => +v.toFixed(4)),
        scaleFactor: +scaleFactor.toFixed(4),
        shiftY: +shiftY.toFixed(4),
        shiftZ: +shiftZ.toFixed(4),
        bodySize: bodySize.toArray().map((v) => +v.toFixed(3)),
        bodyMin: bodyBox.min.toArray().map((v) => +v.toFixed(3)),
        bodyMax: bodyBox.max.toArray().map((v) => +v.toFixed(3)),
        wheelbase: +CAR_SPEC.wheelbase.toFixed(3),
        trackWidth: +CAR_SPEC.trackWidth.toFixed(3),
        wheelRadius: +CAR_SPEC.wheelRadius.toFixed(3),
        bodyMeshCount: bodyMeshes.length,
        wheelMeshCount: wheelMeshes.length,
      };
      console.info('[car.glb loaded]', modelStatus.debug);

      // Apply shadows & settings once loaded
      applySettings();
      syncTransforms();
      modelStatus.loaded = true;
    },
    undefined,
    (err) => {
      console.error('Failed to load /car.glb:', err);
      modelStatus.error = err;
    }
  );

  const state = {
    x: 0,
    z: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    yawRate: 0,
    steerAngle: 0,
    wheelSpinAngle: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    braking: false,

    // Soft suspension spring-damper dynamic states
    bodyY: 0,
    bodyYVel: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,

    prevForwardSpeed: 0,

    // Telemetry for HUD & effects
    speedKmh: 0,
    gear: 'N',
    rpm: 820,
    fuel: vehConfig.tankCapacity,
    tankCapacity: vehConfig.tankCapacity,
    fuelRatio: 1.0,
    fuelEmpty: false,
    vehicleName: vehConfig.name,
    hp: vehConfig.hp,
    currentSurface: getSurfaceInfo(0, WORLD.trailStartZ - 8),
    inRiver: false,
    avgGrip: settings.physics.packedSnowGrip,
    currentWaterDepth: 0,
    maxWaterHeightReached: 0,
    wheelSpinRate: 0,
  };

  function reset(spawnZ = WORLD.trailStartZ - 8) {
    state.x = getTrailCenterX(spawnZ);
    state.z = spawnZ;
    state.yaw = getTrailYaw(spawnZ);
    state.vx = 0;
    state.vz = 0;
    state.yawRate = 0;
    state.steerAngle = 0;
    state.forwardSpeed = 0;
    state.lateralSpeed = 0;
    state.prevForwardSpeed = 0;
    state.braking = false;
    state.currentWaterDepth = 0;
    state.maxWaterHeightReached = 0;
    state.wheelSpinRate = 0;
    state.gear = 'N';
    state.rpm = 820;

    // Top up tank to at least 60% on emergency reset so player never gets stranded
    if (state.fuel < state.tankCapacity * 0.6) {
      state.fuel = state.tankCapacity * 0.6;
      state.fuelRatio = state.fuel / state.tankCapacity;
      state.fuelEmpty = false;
    }

    const gy = getGroundHeight(state.x, state.z);
    state.bodyY = gy;
    state.bodyYVel = 0;
    state.pitch = 0;
    state.pitchVel = 0;
    state.roll = 0;
    state.rollVel = 0;

    syncTransforms();
  }

  function syncTransforms() {
    root.position.set(state.x, 0, state.z);
    root.rotation.set(0, state.yaw, 0);

    const effectiveR = baseWheelRadius * vehConfig.tyreScale;
    CAR_SPEC.wheelRadius = effectiveR;
    // Raise body slightly with suspension lift AND larger tyre clearance
    const liftOffset = vehConfig.lift + Math.max(0, effectiveR - baseWheelRadius) * 0.85;

    bodyGroup.position.set(0, state.bodyY + liftOffset, 0);
    bodyGroup.rotation.order = 'YXZ';
    bodyGroup.rotation.set(state.pitch, 0, state.roll);

    // Keep each wheel resting directly on its sampled ground height, clamped to suspension travel
    const maxTravel = CAR_SPEC.maxSuspensionTravel + vehConfig.lift * 0.35;
    for (const w of wheels) {
      const targetWheelY = w.groundY + effectiveR;
      const bodyLocalAtWheel =
        state.bodyY +
        liftOffset * 0.35 +
        Math.sin(state.pitch) * (-w.z) +
        Math.sin(state.roll) * w.x;
      const minWheelY = bodyLocalAtWheel + effectiveR - maxTravel;
      const maxWheelY = bodyLocalAtWheel + effectiveR + maxTravel;
      w.steerPivot.position.set(
        w.x,
        THREE.MathUtils.clamp(targetWheelY, minWheelY, maxWheelY),
        w.z
      );

      w.steerPivot.rotation.y = w.front ? state.steerAngle : 0;
      w.spinPivot.rotation.x = state.wheelSpinAngle;
      w.spinPivot.scale.setScalar(vehConfig.tyreScale);
    }

    // Only the inner lamp parts glow (brighter red when braking!)
    if (settings.car.brakeLights) {
      mats.tailLightLamp.emissiveIntensity = state.braking ? 3.8 : 0.95;
    } else {
      mats.tailLightLamp.emissiveIntensity = 0.0;
    }
  }

  function update(dt, input) {
    const step = Math.min(dt, 0.05);

    const fwdX = -Math.sin(state.yaw);
    const fwdZ = -Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);

    // Sample all 4 wheels against the SINGLE shared ground height & surface type
    let sumY = 0;
    let frontSumY = 0;
    let rearSumY = 0;
    let leftSumY = 0;
    let rightSumY = 0;
    let gripSum = 0;
    let dragSum = 0;
    let riverWheels = 0;

    for (const w of wheels) {
      const wx = state.x + rightX * w.x + fwdX * (-w.z);
      const wz = state.z + rightZ * w.x + fwdZ * (-w.z);
      const wy = getGroundHeight(wx, wz);
      const surf = getSurfaceInfo(wx, wz);

      w.worldPos.set(wx, wy, wz);
      w.groundY = wy;
      w.surface = surf;

      sumY += wy;
      if (w.front) frontSumY += wy;
      else rearSumY += wy;
      if (w.x < 0) leftSumY += wy;
      else rightSumY += wy;

      gripSum += surf.grip;
      dragSum += surf.drag;
      if (surf.inRiver) riverWheels++;
    }

    const avgGroundY = sumY * 0.25;
    const avgGrip = gripSum * 0.25 * vehConfig.gripScale;
    const avgDrag = dragSum * 0.25;
    const frontY = frontSumY * 0.5;
    const rearY = rearSumY * 0.5;
    const leftY = leftSumY * 0.5;
    const rightY = rightSumY * 0.5;

    const groundPitch = Math.atan2(frontY - rearY, CAR_SPEC.wheelbase);
    const groundRoll = Math.atan2(rightY - leftY, CAR_SPEC.trackWidth);

    state.currentSurface = getSurfaceInfo(state.x, state.z);
    state.inRiver = riverWheels >= 2;
    state.avgGrip = avgGrip;

    let vForward = state.vx * fwdX + state.vz * fwdZ;
    let vLateral = state.vx * rightX + state.vz * rightZ;

    const targetSteer =
      input.steer *
      CAR_SPEC.maxSteerAngle *
      THREE.MathUtils.lerp(1.0, 0.72, Math.min(Math.abs(vForward) / 26, 1));
    const steerResponse = input.steer !== 0 ? 7.5 : 10.5;
    state.steerAngle += (targetSteer - state.steerAngle) * (1 - Math.exp(-steerResponse * step));

    const fuelActive = settings.gameplay?.fuelEnabled !== false;
    state.fuelEmpty = fuelActive && state.fuel <= 0.01;
    const throttle = input.throttle;
    let driveAccel = 0;
    state.braking = false;

    const maxSpeedMs = state.fuelEmpty ? 3.8 : vehConfig.topSpeedMs;
    const powerScale = state.fuelEmpty ? 0.24 : vehConfig.powerScale;

    if (throttle > 0) {
      if (vForward < -0.6) {
        driveAccel = 17.5 * Math.min(avgGrip, 1.45);
        state.braking = true;
      } else {
        const speedNorm = Math.min(Math.abs(vForward) / maxSpeedMs, 1.0);
        const rawPower = 11.4 * powerScale * (1.0 - speedNorm * 0.72);
        driveAccel = rawPower * (0.48 + 0.52 * Math.min(avgGrip, 1.35));
      }
    } else if (throttle < 0) {
      if (vForward > 0.6) {
        driveAccel = -17.5 * Math.min(avgGrip, 1.45);
        state.braking = true;
      } else {
        const revMax = state.fuelEmpty ? 3.0 : 10.5;
        const revNorm = Math.min(Math.abs(vForward) / revMax, 1.0);
        driveAccel = -7.2 * Math.min(powerScale, 1.55) * (1.0 - revNorm * 0.72) * (0.5 + 0.5 * Math.min(avgGrip, 1.3));
      }
    }

    const gravitySlope = -9.81 * Math.sin(groundPitch);
    const rollingDrag = -vForward * (0.28 + avgDrag * 1.9);
    const aeroDrag = -vForward * Math.abs(vForward) * 0.012;

    vForward += (driveAccel + gravitySlope + rollingDrag + aeroDrag) * step;

    if (throttle === 0 && Math.abs(vForward) < 0.14 && Math.abs(groundPitch) < 0.12) {
      vForward = 0;
    }

    // Clamp reverse & top forward speed cleanly
    vForward = THREE.MathUtils.clamp(vForward, -13.0, vehConfig.topSpeedMs * 1.08);

    const speedSign = vForward >= -0.05 ? 1 : -1;
    const lowSpeedFactor = THREE.MathUtils.clamp(Math.abs(vForward) / 3.2, 0, 1);
    const desiredYawRate =
      (Math.tan(state.steerAngle) / CAR_SPEC.wheelbase) *
      vForward *
      (0.58 + 0.42 * Math.min(avgGrip, 1.25));

    const yawGripRate = 2.8 + Math.min(avgGrip, 1.5) * 7.2;
    state.yawRate += (desiredYawRate - state.yawRate) * (1 - Math.exp(-yawGripRate * step));
    if (lowSpeedFactor < 0.15) {
      state.yawRate *= 0.85;
    }
    state.yaw += state.yawRate * step;

    const lateralStiffness = Math.min(avgGrip, 1.6) * 8.6;
    const maxLatAccel = Math.min(avgGrip, 1.6) * 11.2;
    let latRestore = -vLateral * lateralStiffness;
    latRestore = THREE.MathUtils.clamp(latRestore, -maxLatAccel, maxLatAccel);
    vLateral += latRestore * step;
    if (Math.abs(vForward) < 0.25) {
      vLateral *= Math.exp(-6.0 * step);
    }

    const nFwdX = -Math.sin(state.yaw);
    const nFwdZ = -Math.cos(state.yaw);
    const nRightX = Math.cos(state.yaw);
    const nRightZ = -Math.sin(state.yaw);

    const cornerDrift =
      (1.0 - Math.min(avgGrip, 1.0)) *
      state.steerAngle *
      Math.abs(vForward) *
      speedSign *
      0.28;
    state.vx = nFwdX * vForward + nRightX * (vLateral + cornerDrift * step);
    state.vz = nFwdZ * vForward + nRightZ * (vLateral + cornerDrift * step);

    state.x += state.vx * step;
    state.z += state.vz * step;

    const maxX = WORLD.width * 0.5 - 16;
    const maxZ = WORLD.length * 0.5 - 16;
    if (state.x < -maxX || state.x > maxX) {
      state.x = THREE.MathUtils.clamp(state.x, -maxX, maxX);
      state.vx *= -0.35;
    }
    if (state.z < -maxZ || state.z > maxZ) {
      state.z = THREE.MathUtils.clamp(state.z, -maxZ, maxZ);
      state.vz *= -0.35;
    }

    // 3-circle capsule collision along the 4.9 m SUV length
    const bodyOffsets = [-1.38, 0, 1.38];
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      for (let b = 0; b < bodyOffsets.length; b++) {
        const px = state.x + nFwdX * bodyOffsets[b];
        const pz = state.z + nFwdZ * bodyOffsets[b];
        const dx = px - c.x;
        const dz = pz - c.z;
        const minDist = CAR_SPEC.chassisRadius + c.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          state.x += nx * overlap;
          state.z += nz * overlap;
          const vn = state.vx * nx + state.vz * nz;
          if (vn < 0) {
            state.vx -= nx * vn * 1.32;
            state.vz -= nz * vn * 1.32;
            state.bodyYVel += Math.min(Math.abs(vn) * 0.14, 0.85);
          }
        }
      }
    }

    // Soft spring-damper SUV suspension (heave, pitch, roll)
    const longAccel = THREE.MathUtils.clamp(
      (vForward - state.prevForwardSpeed) / Math.max(step, 0.001),
      -16,
      16
    );
    const latAccel = THREE.MathUtils.clamp(vForward * state.yawRate, -16, 16);
    state.prevForwardSpeed = vForward;

    const squatDivePitch = THREE.MathUtils.clamp(longAccel * 0.0095, -0.095, 0.075);
    const cornerRoll = THREE.MathUtils.clamp(-latAccel * 0.014, -0.115, 0.115);

    const omegaY = settings.physics.suspensionFrequency * vehConfig.suspensionFreqScale * Math.PI * 2;
    const zetaY = settings.physics.suspensionDamping;
    const ay = omegaY * omegaY * (avgGroundY - state.bodyY) - 2 * zetaY * omegaY * state.bodyYVel;
    state.bodyYVel += ay * step;
    state.bodyY += state.bodyYVel * step;
    state.bodyY = THREE.MathUtils.clamp(state.bodyY, avgGroundY - 0.16, avgGroundY + 0.34);

    const omegaP = settings.physics.pitchStiffness * vehConfig.suspensionFreqScale * Math.PI * 2;
    const targetPitch = groundPitch + squatDivePitch;
    const ap = omegaP * omegaP * (targetPitch - state.pitch) - 2 * 0.56 * omegaP * state.pitchVel;
    state.pitchVel += ap * step;
    state.pitch += state.pitchVel * step;

    const omegaR = settings.physics.rollStiffness * vehConfig.suspensionFreqScale * Math.PI * 2;
    const targetRoll = groundRoll + cornerRoll;
    const ar = omegaR * omegaR * (targetRoll - state.roll) - 2 * 0.52 * omegaR * state.rollVel;
    state.rollVel += ar * step;
    state.roll += state.rollVel * step;

    state.forwardSpeed = vForward;
    state.lateralSpeed = vLateral;
    state.speedKmh = Math.abs(vForward) * 3.6;

    // 6-speed automatic gearbox + realistic engine RPM curve
    const topKmh = vehConfig.topSpeedKmh;
    let targetRpm = 840;
    if (vForward < -0.35) {
      state.gear = 'R';
      targetRpm = 1100 + Math.min(state.speedKmh / 38, 1) * 5200;
    } else if (state.speedKmh < 1.2 && Math.abs(throttle) < 0.05) {
      state.gear = 'N';
      targetRpm = 820;
    } else {
      const ratios = [0, 0.16, 0.31, 0.48, 0.66, 0.84, 1.08];
      const norm = state.speedKmh / Math.max(topKmh, 80);
      let g = 1;
      for (let gi = 1; gi <= 6; gi++) {
        if (norm >= ratios[gi - 1]) g = gi;
      }
      state.gear = g;
      const gLow = ratios[g - 1];
      const gHigh = ratios[g];
      const gProg = THREE.MathUtils.clamp((norm - gLow) / Math.max(gHigh - gLow, 0.05), 0, 1);
      targetRpm = (g === 1 ? 1050 : 2300) + gProg * (g === 1 ? 5800 : 4950);
      if (throttle > 0) targetRpm += 420;
    }
    if (state.fuelEmpty) {
      targetRpm = Math.min(targetRpm, 1950);
    }
    state.rpm += (THREE.MathUtils.clamp(targetRpm, 780, 7800) - state.rpm) * (1 - Math.exp(-9.5 * step));

    // Fuel consumption (smooth visible gauge drop while exploring across biomes)
    if (fuelActive && state.fuel > 0) {
      const rpmFactor = (state.rpm - 700) / 7000;
      const loadFactor = Math.abs(throttle) > 0.05 ? 0.55 + 0.85 * Math.abs(throttle) : 0.08;
      const burnLps = (0.04 + rpmFactor * 0.42) * loadFactor * vehConfig.fuelBurnScale;
      state.fuel = Math.max(0, state.fuel - burnLps * step);
      state.fuelRatio = state.fuel / Math.max(state.tankCapacity, 1);
      state.fuelEmpty = state.fuel <= 0.01;
    }

    const effectiveR = baseWheelRadius * vehConfig.tyreScale;
    state.wheelSpinRate = (vForward / Math.max(effectiveR, 0.1)) * settings.car.wheelSpinSpeedScale;
    state.wheelSpinAngle -= state.wheelSpinRate * step;

    // Update persistent car wet band up to the highest river water line reached (including bow splash)
    let maxWheelWater = 0;
    for (let i = 0; i < wheels.length; i++) {
      const wd = wheels[i].surface?.waterDepth || 0;
      if (wd > maxWheelWater) maxWheelWater = wd;
    }
    state.currentWaterDepth = maxWheelWater;
    if (maxWheelWater > 0.02) {
      const splashBoost = Math.min(Math.abs(vForward) * 0.022, 0.24);
      const reachedH = Math.min(1.02, maxWheelWater + splashBoost);
      if (reachedH > state.maxWaterHeightReached) {
        state.maxWaterHeightReached = reachedH;
      }
    } else if (state.maxWaterHeightReached > 0) {
      // Very slow evaporation outside water (~3 min dry time)
      state.maxWaterHeightReached = Math.max(0, state.maxWaterHeightReached - step * 0.004);
    }

    const wetVal = settings.car.wetBandEnabled ? state.maxWaterHeightReached : 0;
    for (let i = 0; i < snowMudControllers.length; i++) {
      snowMudControllers[i].setWetHeight(wetVal);
    }

    rearTailLight.intensity = settings.car.brakeLights ? (state.braking ? 2.6 : 1.0) : 0.0;

    syncTransforms();
  }

  function applySettings() {
    const cast = settings.car.castShadows && settings.shadows.enabled;
    for (const m of bodyMeshes) {
      m.castShadow = cast;
      m.receiveShadow = settings.car.receiveShadows;
    }
    for (const m of wheelMeshes) {
      m.castShadow = cast;
      m.receiveShadow = settings.car.receiveShadows;
    }
    mats.bodyPaint.clearcoat = settings.car.clearcoat;
    mats.bodyPaint.clearcoatRoughness = settings.car.clearcoatRoughness;
    mats.bodyPaint.roughness = settings.car.basePaintRoughness;
    mats.bodyPaintSecondary.clearcoat = settings.car.clearcoat;
    mats.bodyPaintSecondary.clearcoatRoughness = settings.car.clearcoatRoughness;
    mats.bodyPaintSecondary.roughness = settings.car.basePaintRoughness;

    mats.headlightLamp.emissiveIntensity = settings.car.headlightGlow ? 4.2 : 0.0;
    mats.headlightReflector.emissiveIntensity = settings.car.headlightGlow ? 0.55 : 0.0;
    barLedMat.emissiveIntensity = settings.car.headlightGlow && settings.lights.headlightsEnabled ? 3.8 : 0.0;
    leftHeadlight.visible = settings.lights.headlightsEnabled;
    rightHeadlight.visible = settings.lights.headlightsEnabled;
    leftHeadlight.intensity = settings.lights.headlightIntensity;
    rightHeadlight.intensity = settings.lights.headlightIntensity;

    for (const tm of treadMeshes) {
      tm.visible = settings.car.offroadTires;
    }
    const mudAmount = settings.car.snowMudLayer ? settings.car.snowMudAmount : 0;
    for (const ctrl of snowMudControllers) {
      ctrl.setAmount(mudAmount);
    }
    plates.group.visible = settings.car.licensePlate;
  }

  function applyVehicleConfig(computed, { refill = true } = {}) {
    if (!computed?.car) return;
    const c = computed.car;
    vehConfig.id = c.id;
    vehConfig.name = c.name;
    vehConfig.hp = computed.hp;
    vehConfig.powerScale = computed.powerScale;
    vehConfig.topSpeedMs = computed.topSpeedMs;
    vehConfig.topSpeedKmh = computed.topSpeedKmh;
    vehConfig.gripScale = computed.gripScale;
    vehConfig.lift = computed.lift;
    vehConfig.tyreScale = computed.tyreScale;
    vehConfig.tankCapacity = computed.tankCapacity;
    vehConfig.fuelBurnScale = computed.fuelBurnScale;
    vehConfig.suspensionFreqScale = computed.suspensionFreqScale;
    vehConfig.lightBar = Boolean(c.lightBar);
    vehConfig.plateText = c.plateText || 'AZAMGARH';

    mats.bodyPaint.color.setHex(c.color);
    mats.bodyPaintSecondary.color.setHex(c.secondaryColor);
    mats.brakeCaliper.color.setHex(c.caliperColor);
    mats.metalRim.color.setHex(c.rimColor);
    lightBarGroup.visible = vehConfig.lightBar;
    plates.setText(vehConfig.plateText);

    const prevRatio = state.fuelRatio;
    state.tankCapacity = vehConfig.tankCapacity;
    state.fuel = refill ? state.tankCapacity : Math.min(state.tankCapacity, prevRatio * state.tankCapacity);
    state.fuelRatio = state.fuel / Math.max(state.tankCapacity, 1);
    state.fuelEmpty = state.fuel <= 0.01;
    state.vehicleName = vehConfig.name;
    state.hp = vehConfig.hp;

    syncTransforms();
  }

  function refuel(litres = Infinity) {
    state.fuel = Math.min(state.tankCapacity, state.fuel + litres);
    state.fuelRatio = state.fuel / Math.max(state.tankCapacity, 1);
    state.fuelEmpty = false;
  }

  function setFuelRatio(r) {
    const cr = THREE.MathUtils.clamp(r, 0, 1);
    state.fuel = state.tankCapacity * cr;
    state.fuelRatio = cr;
    state.fuelEmpty = state.fuel <= 0.01;
  }

  reset(WORLD.trailStartZ - 8);
  applySettings();

  const tempPos = new THREE.Vector3();
  const hlPosL = new THREE.Vector3();
  const hlPosR = new THREE.Vector3();
  const hlTgtL = new THREE.Vector3();
  const hlTgtR = new THREE.Vector3();
  const hlDirL = new THREE.Vector3();
  const hlDirR = new THREE.Vector3();
  const tlL = new THREE.Vector3();
  const tlR = new THREE.Vector3();
  const localTailL = new THREE.Vector3(-0.74, 1.04, 2.5);
  const localTailR = new THREE.Vector3(0.74, 1.04, 2.5);

  return {
    group: root,
    bodyGroup,
    state,
    modelStatus,
    update,
    reset,
    applySettings,
    applyVehicleConfig,
    refuel,
    setFuelRatio,
    getPosition(target = tempPos) {
      return target.set(state.x, state.bodyY + 0.9, state.z);
    },
    getWheels() {
      return wheels;
    },
    getGroundY() {
      return state.bodyY;
    },
    getHeadlightCones() {
      bodyGroup.updateMatrixWorld(true);
      leftHeadlight.getWorldPosition(hlPosL);
      rightHeadlight.getWorldPosition(hlPosR);
      leftHeadlight.target.getWorldPosition(hlTgtL);
      rightHeadlight.target.getWorldPosition(hlTgtR);
      hlDirL.subVectors(hlTgtL, hlPosL).normalize();
      hlDirR.subVectors(hlTgtR, hlPosR).normalize();
      return {
        enabled: settings.lights.headlightsEnabled && settings.car.headlightGlow,
        posL: hlPosL,
        dirL: hlDirL,
        posR: hlPosR,
        dirR: hlDirR,
        cosOuter: Math.cos(leftHeadlight.angle),
        cosInner: Math.cos(leftHeadlight.angle * 0.42),
        range: leftHeadlight.distance,
      };
    },
    getTailLightWorldPositions() {
      bodyGroup.updateMatrixWorld(true);
      tlL.copy(localTailL).applyMatrix4(bodyGroup.matrixWorld);
      tlR.copy(localTailR).applyMatrix4(bodyGroup.matrixWorld);
      return {
        left: tlL,
        right: tlR,
        intensity: state.braking ? 1.85 : 1.0,
      };
    },
    getProgress() {
      const total = WORLD.trailStartZ - WORLD.trailEndZ;
      return THREE.MathUtils.clamp((WORLD.trailStartZ - state.z) / total, 0, 1);
    },
  };
}
