import * as THREE from 'three';
import { settings } from './settings.js';

/**
 * Returns the normalized direction vector pointing toward the sun,
 * driven by settings.sky elevation and azimuth (matched to public/winter_sunset.hdr).
 */
export function getSunDirection(target = new THREE.Vector3()) {
  const elev = THREE.MathUtils.degToRad(settings.sky.sunElevationDeg);
  const azim = THREE.MathUtils.degToRad(settings.sky.sunAzimuthDeg);
  target.set(
    Math.cos(elev) * Math.sin(azim),
    Math.sin(elev),
    -Math.cos(elev) * Math.cos(azim)
  );
  return target.normalize();
}

/**
 * Fallback procedural sunset sky dome (shown only if HDRI background is turned off)
 * plus matching evening atmospheric fog.
 */
export function createSky(scene) {
  const group = new THREE.Group();
  group.name = 'sky';

  const sunDir = getSunDirection();
  const fogColor = new THREE.Color(0x3b4d70); // Cool dusk blue-slate horizon fog

  const skyGeo = new THREE.SphereGeometry(2400, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    name: 'skyShader',
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uZenithColor: { value: new THREE.Color(0x0b1533) },
      uMidSkyColor: { value: new THREE.Color(0x23386b) },
      uHorizonColor: { value: new THREE.Color(0x6e5a72) },
      uGroundColor: { value: new THREE.Color(0x1b263d) },
      uSunColor: { value: new THREE.Color(0xff9d4a) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;
        vec3 col;
        if (y >= 0.0) {
          float tLow = smoothstep(0.0, 0.25, y);
          float tHigh = smoothstep(0.18, 0.8, y);
          col = mix(uHorizonColor, uMidSkyColor, tLow);
          col = mix(col, uZenithColor, tHigh);
        } else {
          col = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.28, y));
        }

        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunCos, 8.0) * 0.42;
        col += uSunColor * pow(sunCos, 64.0) * 1.1;
        col += uSunColor * smoothstep(0.9985, 0.9995, sunCos) * 4.5;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  group.add(skyDome);
  scene.add(group);

  const fog = new THREE.FogExp2(fogColor, settings.sky.fogDensity);

  function applySettings() {
    const showFallback = settings.sky.enabled && !settings.sky.useHdri;
    group.visible = showFallback;
    const nextSunDir = getSunDirection();
    skyMat.uniforms.uSunDir.value.copy(nextSunDir);
    fog.density = settings.sky.fogDensity;
    scene.fog = settings.sky.fogEnabled ? fog : null;
    if (showFallback || !scene.background) {
      scene.background = fogColor;
    }
  }

  applySettings();

  return {
    group,
    sunDir,
    update(cameraPos) {
      if (!group.visible) return;
      group.position.copy(cameraPos);
    },
    applySettings,
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      scene.remove(group);
    },
  };
}
