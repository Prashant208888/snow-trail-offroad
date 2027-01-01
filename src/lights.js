import * as THREE from 'three';
// Note: Three.js 0.174 exports the Radiance .hdr loader as RGBELoader (renamed HDRLoader in r180+).
import { RGBELoader as HDRLoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { settings } from './settings.js';
import { getSunDirection } from './sky.js';

/**
 * Sets up warm winter sunset lighting:
 * - Loads public/winter_sunset.hdr via HDRLoader (RGBELoader), processes with PMREMGenerator,
 *   and uses it for BOTH scene.background and scene.environment so snow, paint, and glass
 *   all receive coherent sky lighting and razor-sharp moving reflections.
 * - Matches DirectionalLight sun direction & warm sunset colour to the HDRI sun disc.
 * - Cool twilight blue HemisphereLight sky bounce so shadowed snow reads cold blue against warm sun.
 */
export function createLights(scene, renderer) {
  const sunDir = getSunDirection();

  const sunLight = new THREE.DirectionalLight(
    settings.lights.sunColor,
    settings.lights.sunIntensity
  );
  sunLight.name = 'sunLight';
  sunLight.castShadow = settings.shadows.enabled;
  sunLight.shadow.mapSize.set(settings.shadows.mapSize, settings.shadows.mapSize);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 240;
  sunLight.shadow.bias = -0.00032;
  sunLight.shadow.normalBias = 0.025;

  const half = settings.shadows.followHalfExtent;
  sunLight.shadow.camera.left = -half;
  sunLight.shadow.camera.right = half;
  sunLight.shadow.camera.top = half;
  sunLight.shadow.camera.bottom = -half;

  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(
    settings.lights.skyColor,
    settings.lights.groundBounceColor,
    settings.lights.hemisphereIntensity
  );
  hemiLight.name = 'hemiLight';
  scene.add(hemiLight);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  let hdriEnvRT = null;
  let hdriRawTex = null;
  let hdriLoaded = false;

  const hdrLoader = new HDRLoader();
  hdrLoader.setDataType(THREE.HalfFloatType);
  hdrLoader.load(
    settings.sky.hdriUrl,
    (hdrTexture) => {
      hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
      hdriRawTex = hdrTexture;
      hdriEnvRT = pmrem.fromEquirectangular(hdrTexture);
      hdriLoaded = true;
      applySettings();
    },
    undefined,
    (err) => {
      console.error('Failed to load HDRI environment:', settings.sky.hdriUrl, err);
    }
  );

  function applySettings() {
    const dir = getSunDirection(sunDir);
    sunLight.visible = settings.lights.sunEnabled;
    sunLight.intensity = settings.lights.sunIntensity;
    sunLight.color.setHex(settings.lights.sunColor);

    sunLight.castShadow = settings.shadows.enabled && settings.lights.sunEnabled;
    renderer.shadowMap.enabled = settings.shadows.enabled;
    renderer.shadowMap.type = settings.shadows.softShadows
      ? THREE.PCFSoftShadowMap
      : THREE.BasicShadowMap;

    const ext = settings.shadows.followHalfExtent;
    sunLight.shadow.camera.left = -ext;
    sunLight.shadow.camera.right = ext;
    sunLight.shadow.camera.top = ext;
    sunLight.shadow.camera.bottom = -ext;
    sunLight.shadow.camera.updateProjectionMatrix();

    hemiLight.visible = settings.lights.hemisphereEnabled;
    hemiLight.intensity = settings.lights.hemisphereIntensity;
    hemiLight.color.setHex(settings.lights.skyColor);
    hemiLight.groundColor.setHex(settings.lights.groundBounceColor);

    if (hdriLoaded && hdriEnvRT) {
      if (settings.lights.environmentMap) {
        scene.environment = hdriEnvRT.texture;
        scene.environmentIntensity = settings.lights.environmentIntensity;
      } else {
        scene.environment = null;
      }
      if (settings.sky.useHdri && settings.sky.enabled) {
        scene.background = hdriEnvRT.texture;
        scene.backgroundIntensity = 0.78; // slightly darker evening dome so headlight beams pop
        scene.backgroundBlurriness = 0.0;
      }
    }

    sunLight.position.copy(dir).multiplyScalar(110);
  }

  applySettings();

  const tempOffset = new THREE.Vector3();

  return {
    sunLight,
    hemiLight,
    isHdriLoaded: () => hdriLoaded,
    /**
     * Moves the directional light shadow frustum to follow the SUV,
     * snapped to shadow texels to eliminate shadow shimmering while driving.
     */
    update(targetPos) {
      const dir = getSunDirection(sunDir);
      const ext = settings.shadows.followHalfExtent;
      const worldUnitsPerTexel = (ext * 2) / settings.shadows.mapSize;

      const snappedX = Math.round(targetPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
      const snappedZ = Math.round(targetPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;
      const snappedY = targetPos.y;

      sunLight.target.position.set(snappedX, snappedY, snappedZ);
      tempOffset.copy(dir).multiplyScalar(110);
      sunLight.position.set(
        snappedX + tempOffset.x,
        snappedY + tempOffset.y,
        snappedZ + tempOffset.z
      );
      sunLight.target.updateMatrixWorld();
    },
    applySettings,
    dispose() {
      scene.remove(sunLight);
      scene.remove(sunLight.target);
      scene.remove(hemiLight);
      if (hdriEnvRT) hdriEnvRT.dispose();
      if (hdriRawTex) hdriRawTex.dispose();
      pmrem.dispose();
    },
  };
}
