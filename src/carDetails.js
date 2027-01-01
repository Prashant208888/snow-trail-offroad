import * as THREE from 'three';

/**
 * Generates a tileable procedural rubber & packed-snow micro bump texture
 * so off-road tyres look rough and vulcanized up close in the Low Wheel view.
 */
export function createTireBumpTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  let seed = 91827;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const v = Math.round(110 + (rand() - 0.5) * 65);
    img.data[idx] = v;
    img.data[idx + 1] = v;
    img.data[idx + 2] = v;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  return tex;
}

/**
 * Builds a single merged BufferGeometry of aggressive off-road mud-terrain tread blocks
 * + sidewall shoulder lugs centered at (0, 0, 0) spinning around the X axis.
 */
export function createOffroadTreadGeometry(baseRadius = 0.414, tireWidth = 0.283) {
  const pitchCount = 24;
  const lugHeight = 0.024; // deep 24 mm chunky tread blocks
  const halfW = tireWidth * 0.5;

  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];

  // Shared helper to append an oriented box transformed by a Matrix4 into our merged arrays
  const baseBox = new THREE.BoxGeometry(1, 1, 1);
  const nonIdx = baseBox.toNonIndexed();
  const bPos = nonIdx.attributes.position;
  const bNorm = nonIdx.attributes.normal;
  const bUv = nonIdx.attributes.uv;

  const mat = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();
  const tmpV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();

  // Subtle packed snow frosting inside the lower/edge grooves vs deep black rubber block tops
  const rubberColor = new THREE.Color(0x16191d);
  const frostyRubber = new THREE.Color(0x2d3238);

  function addLug(lx, ly, lz, w, h, d, rotX, rotY, rotZ, col) {
    euler.set(rotX, rotY, rotZ, 'YXZ');
    quat.setFromEuler(euler);
    scale.set(w, h, d);
    pos.set(lx, ly, lz);
    mat.compose(pos, quat, scale);
    normalMat.getNormalMatrix(mat);

    for (let i = 0; i < bPos.count; i++) {
      tmpV.fromBufferAttribute(bPos, i).applyMatrix4(mat);
      positions.push(tmpV.x, tmpV.y, tmpV.z);
      tmpN.fromBufferAttribute(bNorm, i).applyMatrix3(normalMat).normalize();
      normals.push(tmpN.x, tmpN.y, tmpN.z);
      uvs.push(bUv.getX(i), bUv.getY(i));
      colors.push(col.r, col.g, col.b);
    }
  }

  for (let i = 0; i < pitchCount; i++) {
    const theta = (i / pitchCount) * Math.PI * 2;
    const alt = i % 2 === 0 ? 1 : -1;

    // Local radial vector in YZ plane (wheel rotates around X)
    const radialY = Math.cos(theta);
    const radialZ = Math.sin(theta);

    // Circumferential tread radius (embed base slightly inside tire carcass so zero gaps)
    const rTread = baseRadius + lugHeight * 0.25;
    const lugThickness = lugHeight * 1.15;

    // Left & right chunky shoulder blocks (staggered V-chevron bite)
    addLug(
      -halfW * 0.68,
      radialY * rTread,
      radialZ * rTread,
      0.088,
      lugThickness,
      0.068,
      -theta,
      alt * 0.14,
      0.0,
      i % 3 === 0 ? frostyRubber : rubberColor
    );
    addLug(
      halfW * 0.68,
      radialY * rTread,
      radialZ * rTread,
      0.088,
      lugThickness,
      0.068,
      -theta,
      -alt * 0.14,
      0.0,
      i % 3 === 1 ? frostyRubber : rubberColor
    );

    // Staggered interlocking center mud blocks (deep self-cleaning notches)
    const cTheta = theta + (Math.PI / pitchCount) * 0.48;
    const cY = Math.cos(cTheta);
    const cZ = Math.sin(cTheta);
    addLug(
      alt * 0.036,
      cY * (rTread + 0.002),
      cZ * (rTread + 0.002),
      0.064,
      lugThickness,
      0.072,
      -cTheta,
      alt * 0.26,
      0.0,
      rubberColor
    );
    addLug(
      -alt * 0.034,
      cY * (rTread + 0.001),
      cZ * (rTread + 0.001),
      0.048,
      lugThickness * 0.94,
      0.056,
      -cTheta + 0.03,
      -alt * 0.2,
      0.0,
      i % 4 === 0 ? frostyRubber : rubberColor
    );

    // Aggressive sidewall shoulder "side-biter" lugs wrapping onto outer & inner edges
    const rSide = baseRadius - 0.022;
    const sTheta = theta + (alt > 0 ? 0 : Math.PI / pitchCount);
    const sY = Math.cos(sTheta);
    const sZ = Math.sin(sTheta);
    const sideLen = i % 2 === 0 ? 0.068 : 0.05;
    addLug(
      -halfW - 0.005,
      sY * rSide,
      sZ * rSide,
      0.026,
      sideLen,
      0.054,
      -sTheta,
      0.0,
      0.0,
      rubberColor
    );
    addLug(
      halfW + 0.005,
      sY * rSide,
      sZ * rSide,
      0.026,
      sideLen,
      0.054,
      -sTheta,
      0.0,
      0.0,
      rubberColor
    );
  }

  baseBox.dispose();
  nonIdx.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * Generates a dedicated CanvasTexture for the "AZAMGARH" license plate
 * with high-contrast lettering, subtle IND band, mounting bolts, and faint winter grime.
 */
export function createAzamgarhPlateTexture(plateText = 'AZAMGARH') {
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Reflective brushed white-silver plate background
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#eef2f6');
  grad.addColorStop(0.55, '#e2e7ed');
  grad.addColorStop(1, '#cfd6de');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Left blue IND strip (authentic Indian plate cue)
  ctx.fillStyle = '#0f3c8c';
  ctx.fillRect(8, 8, 52, height - 16);

  // Tiny hologram square & IND label
  ctx.fillStyle = 'rgba(210, 224, 240, 0.72)';
  ctx.fillRect(22, 24, 24, 24);
  ctx.fillStyle = '#f2f6fb';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IND', 34, 88);

  // Crisp outer black embossed border
  ctx.strokeStyle = '#14171c';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, width - 10, height - 10);

  // Corner mounting bolts
  ctx.fillStyle = '#2d333c';
  for (const [bx, by] of [
    [76, 20],
    [width - 24, 20],
    [76, height - 20],
    [width - 24, height - 20],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#737d8a';
    ctx.beginPath();
    ctx.arc(bx - 1.5, by - 1.5, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2d333c';
  }

  // Bold embossed plate text centered in the main white field
  ctx.fillStyle = '#0f1216';
  ctx.font = '800 54px "Arial Black", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(plateText || 'AZAMGARH').toUpperCase().slice(0, 10), 284, height * 0.52);

  // Subtle light snow/slush speckling along bottom edge
  let seed = 4421;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++) {
    const sx = rand() * width;
    const sy = height - Math.pow(rand(), 1.8) * 38;
    const sr = 0.8 + rand() * 3.0;
    ctx.fillStyle =
      rand() > 0.45
        ? `rgba(74, 62, 50, ${0.08 + rand() * 0.16})`
        : `rgba(218, 228, 238, ${0.14 + rand() * 0.22})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Creates both rear and front AZAMGARH license plate assemblies mounted cleanly
 * to the measured Land Cruiser bumper/tailgate coordinates.
 */
export function createLicensePlates() {
  const group = new THREE.Group();
  group.name = 'licensePlates';

  let plateTex = createAzamgarhPlateTexture('AZAMGARH');
  let currentText = 'AZAMGARH';
  const plateMat = new THREE.MeshStandardMaterial({
    name: 'plateAzamgarh',
    map: plateTex,
    roughness: 0.36,
    metalness: 0.18,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    name: 'plateFrame',
    color: 0x15181d,
    roughness: 0.65,
    metalness: 0.25,
  });

  function buildPlate(w, h) {
    const holder = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.022, h + 0.022, 0.018), frameMat);
    frame.castShadow = true;
    holder.add(frame);

    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), plateMat);
    face.position.z = 0.0105;
    holder.add(face);
    return holder;
  }

  // Rear tailgate plate (measured maxZ at y=0.9..1.1 is +2.506 m, bumper lip sticks out below)
  const rearPlate = buildPlate(0.56, 0.14);
  rearPlate.name = 'plate_rear';
  rearPlate.position.set(0, 0.96, 2.525);
  group.add(rearPlate);

  // Front bumper plate (measured minZ at y=0.5..0.7 is -2.321 m)
  const frontPlate = buildPlate(0.52, 0.13);
  frontPlate.name = 'plate_front';
  frontPlate.position.set(0, 0.62, -2.342);
  frontPlate.rotation.y = Math.PI;
  group.add(frontPlate);

  function setText(nextText = 'AZAMGARH') {
    const normalized = String(nextText || 'AZAMGARH').toUpperCase().slice(0, 10);
    if (normalized === currentText) return;
    const oldTex = plateTex;
    plateTex = createAzamgarhPlateTexture(normalized);
    plateMat.map = plateTex;
    plateMat.needsUpdate = true;
    currentText = normalized;
    oldTex.dispose();
  }

  return { group, get plateTex() { return plateTex; }, plateMat, frameMat, setText };
}

/**
 * Patches a Three.js PBR MeshPhysicalMaterial or MeshStandardMaterial via onBeforeCompile
 * to blend a procedural noise-broken snow and mud layer across the lower doors, bumpers,
 * and wheel arches — fading cleanly out before the windows while keeping full PBR shadows,
 * reflections, and clearcoat on clean upper panels.
 *
 * Returns a live uniform reference `{ value }` so the effect can be toggled instantly.
 */
export function applySnowMudShader(
  material,
  {
    amount = 1.0,
    frontAxleZ = -1.399,
    rearAxleZ = 1.399,
    isTrim = false,
    wetHeight = 0.0,
  } = {}
) {
  const uniforms = {
    uSnowMudAmount: { value: amount },
    uFrontAxleZ: { value: frontAxleZ },
    uRearAxleZ: { value: rearAxleZ },
    uIsTrim: { value: isTrim ? 1.0 : 0.0 },
    uCarWetHeight: { value: wetHeight },
  };

  material.customProgramCacheKey = () => `snowMudWet_${isTrim ? 'trim' : 'paint'}_v2`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vCarLocalPos;
        varying vec3 vCarLocalNorm;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vCarLocalPos = position;
        vCarLocalNorm = normalize(normal);
        #include <project_vertex>
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uSnowMudAmount;
        uniform float uFrontAxleZ;
        uniform float uRearAxleZ;
        uniform float uIsTrim;
        uniform float uCarWetHeight;
        varying vec3 vCarLocalPos;
        varying vec3 vCarLocalNorm;

        float smHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float smNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(smHash(i + vec3(0,0,0)), smHash(i + vec3(1,0,0)), f.x),
              mix(smHash(i + vec3(0,1,0)), smHash(i + vec3(1,1,0)), f.x),
              f.y
            ),
            mix(
              mix(smHash(i + vec3(0,0,1)), smHash(i + vec3(1,0,1)), f.x),
              mix(smHash(i + vec3(0,1,1)), smHash(i + vec3(1,1,1)), f.x),
              f.y
            ),
            f.z
          );
        }

        float smFbm(vec3 p) {
          float v = 0.0;
          float a = 0.52;
          for (int i = 0; i < 4; i++) {
            v += a * smNoise(p);
            p = p * 2.07 + vec3(1.7, 9.2, 3.4);
            a *= 0.48;
          }
          return v;
        }
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float smCoverage = 0.0;
        float smSnowMix = 0.0;
        float smWetBand = 0.0;
        vec3 lpSm = vCarLocalPos;
        float nMacroSm = smFbm(lpSm * vec3(2.8, 3.4, 2.2) + vec3(2.1, 0.4, -1.7));
        float nSpeckSm = smNoise(lpSm * vec3(18.0, 22.0, 14.0));
        float nFineSm = smNoise(lpSm * vec3(42.0, 42.0, 34.0));

        // Wet water-line band up to highest river height reached by the vehicle
        if (uCarWetHeight > 0.02) {
          float edgeJitter = (nMacroSm - 0.5) * 0.12 + (nSpeckSm - 0.5) * 0.04;
          smWetBand = 1.0 - smoothstep(uCarWetHeight - 0.07, uCarWetHeight + 0.06, lpSm.y + edgeJitter);
        }

        if (uSnowMudAmount > 0.001) {
          vec3 ln = normalize(vCarLocalNorm);

          // Lower doors & rocker coverage, fading cleanly out before the windows (y ≈ 1.18 m)
          float heightFade = 1.0 - smoothstep(0.42, 1.08, lpSm.y + (nMacroSm - 0.5) * 0.48);

          // Extra dirty snow & slush buildup on front and rear bumpers
          float bumperRear = smoothstep(1.82, 2.38, lpSm.z) * (1.0 - smoothstep(0.54, 1.02, lpSm.y + (nMacroSm - 0.5) * 0.28));
          float bumperFront = smoothstep(-1.72, -2.18, lpSm.z) * (1.0 - smoothstep(0.48, 0.90, lpSm.y + (nMacroSm - 0.5) * 0.25));

          // Wheel-arch splatter plumes concentrated around and just behind each of the 4 tyres
          float sideFactor = smoothstep(0.58, 0.92, abs(lpSm.x));
          float dFront = length(vec2((lpSm.z - (uFrontAxleZ + 0.26)) * 1.15, (lpSm.y - 0.52) * 1.85));
          float dRear  = length(vec2((lpSm.z - (uRearAxleZ  + 0.28)) * 1.10, (lpSm.y - 0.54) * 1.85));
          float archSpray = sideFactor * max(
            1.0 - smoothstep(0.32, 0.92, dFront),
            1.0 - smoothstep(0.32, 0.96, dRear)
          );

          // Subtle light frost on upward-facing lower body/bumper shelves
          float ledgeDust = smoothstep(0.52, 0.88, ln.y) * (1.0 - smoothstep(0.65, 1.06, lpSm.y)) * 0.38;

          float rawMask = max(max(heightFade * 0.95, archSpray * 0.92), max(bumperRear, bumperFront) * 0.88) + ledgeDust;
          float breakup = smoothstep(0.28, 0.68, rawMask * (0.68 + 0.62 * nMacroSm) + (nSpeckSm - 0.5) * 0.22);
          float windowCutoff = 1.0 - smoothstep(1.06, 1.20, lpSm.y);

          // River water washes dry snow off below the wet line, leaving darker wet mud grime
          smCoverage = clamp(breakup * windowCutoff * uSnowMudAmount * (uIsTrim > 0.5 ? 0.78 : 1.0), 0.0, 0.96);
          smCoverage *= (1.0 - smWetBand * 0.62);

          vec3 mudCol = mix(vec3(0.085, 0.068, 0.052), vec3(0.20, 0.17, 0.14), nFineSm);
          vec3 dirtySnowCol = mix(vec3(0.46, 0.49, 0.53), vec3(0.70, 0.74, 0.80), nMacroSm * 0.7 + nFineSm * 0.3);
          float snowHeightBias = smoothstep(0.32, 0.74, lpSm.y + (nMacroSm - 0.42) * 0.35 + ledgeDust * 0.5);
          smSnowMix = clamp(snowHeightBias * 0.85 + smoothstep(0.55, 0.82, nSpeckSm) * 0.25, 0.0, 1.0);
          vec3 grimeColor = mix(mudCol, dirtySnowCol, smSnowMix);

          diffuseColor.rgb = mix(diffuseColor.rgb, grimeColor, smCoverage);
        }

        // Darken wet band across paint & lower trim where river water splashed up
        if (smWetBand > 0.001) {
          diffuseColor.rgb *= mix(1.0, 0.56, smWetBand);
        }
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        if (smCoverage > 0.001) {
          float targetRough = mix(0.84, 0.95, smSnowMix);
          roughnessFactor = mix(roughnessFactor, targetRough, smCoverage);
        }
        if (smWetBand > 0.001) {
          // Wet areas become sleek and glossy
          roughnessFactor = mix(roughnessFactor, 0.14, smWetBand * 0.88);
        }
        `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `
        #include <metalnessmap_fragment>
        if (smCoverage > 0.001) {
          metalnessFactor = mix(metalnessFactor, 0.02, smCoverage);
        }
        `
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          // Strictly strip clearcoat to 0 on areas covered by snow/mud!
          if (smCoverage > 0.001) {
            material.clearcoat *= clamp(1.0 - smCoverage * 1.15, 0.0, 1.0);
          }
          // Restore slick clear sheen on soaked body paint below the water line
          if (smWetBand > 0.001 && uIsTrim < 0.5) {
            material.clearcoat = max(material.clearcoat, smWetBand * 0.92);
            material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.04, smWetBand);
          }
        #endif
        `
      );
  };
  material.needsUpdate = true;

  return {
    setAmount(val) {
      uniforms.uSnowMudAmount.value = val;
    },
    setWetHeight(h) {
      uniforms.uCarWetHeight.value = h;
    },
  };
}
