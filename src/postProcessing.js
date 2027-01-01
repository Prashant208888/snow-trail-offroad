import * as THREE from 'three';
import { settings } from './settings.js';
import { getSunDirection } from './sky.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Custom linear-HDR post-processing pipeline with shared scene depth buffer:
 *  1. Main linear HDR scene render -> sceneRT (+ DepthTexture)
 *  2. Dual-radius SSAO (0.5 m close + 3.0 m wide under-car) at half res + bilateral blur
 *  3. Soft height fog + 32-step jittered volumetric headlight beams at half res + blur
 *  4. Per-object motion blur (player car stays sharp, spinning wheels blur, world streaks, 12 samples)
 *  5. Subtle quarter-res HDR bloom for lamps & sunset speculars
 *  6. ACES Filmic tone mapping + Cinematic sunset color grade (LAST step, to screen)
 */
export function createPostProcessing(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  let pr = renderer.getPixelRatio();
  let fullW = Math.max(2, Math.round(size.x * pr));
  let fullH = Math.max(2, Math.round(size.y * pr));
  const aoScale = settings.postProcessing.aoResolutionScale || 0.42;
  const volScale = settings.postProcessing.volResolutionScale || 0.42;
  let halfW = Math.max(1, Math.round(fullW * aoScale));
  let halfH = Math.max(1, Math.round(fullH * aoScale));
  let volW = Math.max(1, Math.round(fullW * volScale));
  let volH = Math.max(1, Math.round(fullH * volScale));
  let qtrW = Math.max(1, Math.round(fullW * 0.25));
  let qtrH = Math.max(1, Math.round(fullH * 0.25));

  const depthTexture = new THREE.DepthTexture(fullW, fullH);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const rtOptsHalf = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType,
    depthBuffer: false,
  };

  const sceneRT = new THREE.WebGLRenderTarget(fullW, fullH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType,
    depthBuffer: true,
    depthTexture,
  });

  const aoRT = new THREE.WebGLRenderTarget(halfW, halfH, rtOptsHalf);
  const aoBlurTempRT = new THREE.WebGLRenderTarget(halfW, halfH, rtOptsHalf);
  const aoBlurRT = new THREE.WebGLRenderTarget(halfW, halfH, rtOptsHalf);

  const volRT = new THREE.WebGLRenderTarget(volW, volH, rtOptsHalf);
  const volBlurTempRT = new THREE.WebGLRenderTarget(volW, volH, rtOptsHalf);
  const volBlurRT = new THREE.WebGLRenderTarget(volW, volH, rtOptsHalf);

  const compositeRT = new THREE.WebGLRenderTarget(fullW, fullH, rtOptsHalf);
  const bloomRT = new THREE.WebGLRenderTarget(qtrW, qtrH, rtOptsHalf);
  const bloomTempRT = new THREE.WebGLRenderTarget(qtrW, qtrH, rtOptsHalf);

  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, null);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  // Common matrix helpers
  const invProj = new THREE.Matrix4();
  const invViewProj = new THREE.Matrix4();
  const viewProj = new THREE.Matrix4();
  const prevViewProj = new THREE.Matrix4();
  const carMatrix = new THREE.Matrix4();
  const prevCarMatrix = new THREE.Matrix4();
  const carInvMatrix = new THREE.Matrix4();
  const sunDir = new THREE.Vector3();
  let hasPrevMatrices = false;
  let frameCounter = 0;

  // -------------------------------------------------------------------------
  // PASS 2: Dual-radius SSAO (0.5 m close detail + ~3.0 m under-car shadow)
  // -------------------------------------------------------------------------
  const aoMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tDepth: { value: depthTexture },
      tColor: { value: sceneRT.texture },
      uInvProj: { value: invProj },
      uProj: { value: camera.projectionMatrix },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uCloseRadius: { value: settings.postProcessing.ssaoCloseRadius },
      uWideRadius: { value: settings.postProcessing.ssaoWideRadius },
      uResolution: { value: new THREE.Vector2(halfW, halfH) },
      uFrame: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform sampler2D tColor;
      uniform mat4 uInvProj;
      uniform mat4 uProj;
      uniform float uNear;
      uniform float uFar;
      uniform float uCloseRadius;
      uniform float uWideRadius;
      uniform vec2 uResolution;
      uniform float uFrame;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      vec3 getViewPos(vec2 uv) {
        float d = texture2D(tDepth, uv).x;
        vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        vec4 vp = uInvProj * ndc;
        return vp.xyz / vp.w;
      }

      float aoRing(vec3 P, vec3 N, float radius, float baseAngle) {
        float occ = 0.0;
        float bias = 0.04 + radius * 0.025;
        const int SAMPLES = 6;
        for (int i = 0; i < SAMPLES; i++) {
          float fi = float(i);
          float ang = baseAngle + fi * 2.3999632; // golden angle spiral
          float rFrac = (fi + 0.5) / float(SAMPLES);
          vec3 dir = vec3(cos(ang), sin(ang), sin(fi * 1.9 + baseAngle) * 0.65);
          dir = normalize(dir);
          if (dot(dir, N) < 0.0) dir = -dir;
          vec3 samplePos = P + dir * radius * (0.28 + 0.72 * rFrac);
          vec4 proj = uProj * vec4(samplePos, 1.0);
          vec2 suv = (proj.xy / proj.w) * 0.5 + 0.5;
          if (suv.x < 0.002 || suv.x > 0.998 || suv.y < 0.002 || suv.y > 0.998) continue;
          vec3 sView = getViewPos(suv);
          float dist = length(P - sView);
          float rangeCheck = smoothstep(0.0, 1.0, radius / max(dist, 0.001));
          occ += (sView.z >= samplePos.z + bias ? 1.0 : 0.0) * rangeCheck;
        }
        return occ / float(SAMPLES);
      }

      void main() {
        float rawDepth = texture2D(tDepth, vUv).x;
        if (rawDepth >= 0.9999) {
          gl_FragColor = vec4(1.0); // Never darken sky
          return;
        }

        vec3 P = getViewPos(vUv);
        float viewDist = -P.z;
        if (viewDist > 180.0) {
          gl_FragColor = vec4(1.0);
          return;
        }

        // Skip bright emissives (headlights / brake lamps)
        vec3 col = texture2D(tColor, vUv).rgb;
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        if (luma > 1.25) {
          gl_FragColor = vec4(1.0);
          return;
        }

        vec2 texel = 1.0 / uResolution;
        vec3 px = getViewPos(vUv + vec2(texel.x, 0.0));
        vec3 py = getViewPos(vUv + vec2(0.0, texel.y));
        vec3 N = normalize(cross(px - P, py - P));

        float randAng = hash21(gl_FragCoord.xy + uFrame * 0.13) * 6.283185;
        float occClose = aoRing(P, N, uCloseRadius, randAng);
        float occWide = aoRing(P, N, uWideRadius, randAng + 1.1);

        float distFade = 1.0 - smoothstep(55.0, 175.0, viewDist);
        float emissiveProtect = 1.0 - smoothstep(0.65, 1.2, luma);
        float occ = clamp((occClose * 0.62 + occWide * 0.58) * distFade * emissiveProtect, 0.0, 0.85);
        gl_FragColor = vec4(1.0 - occ, viewDist / 180.0, 0.0, 1.0);
      }
    `,
  });

  // Depth-aware bilateral Gaussian blur (kills SSAO grain efficiently)
  const bilateralBlurMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tInput: { value: null },
      uDir: { value: new THREE.Vector2(1 / halfW, 0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uDir;
      varying vec2 vUv;

      void main() {
        vec2 center = texture2D(tInput, vUv).rg;
        float sum = center.r * 0.28;
        float wSum = 0.28;
        float weights[3];
        weights[0] = 0.22;
        weights[1] = 0.11;
        weights[2] = 0.03;
        for (int i = 1; i <= 3; i++) {
          float fi = float(i);
          vec2 s1 = texture2D(tInput, vUv + uDir * fi * 1.6).rg;
          vec2 s2 = texture2D(tInput, vUv - uDir * fi * 1.6).rg;
          float d1 = exp(-abs(s1.g - center.g) * 60.0);
          float d2 = exp(-abs(s2.g - center.g) * 60.0);
          float w1 = weights[i - 1] * d1;
          float w2 = weights[i - 1] * d2;
          sum += s1.r * w1 + s2.r * w2;
          wSum += w1 + w2;
        }
        gl_FragColor = vec4(sum / max(wSum, 0.001), center.g, 0.0, 1.0);
      }
    `,
  });

  // -------------------------------------------------------------------------
  // PASS 3: 0.42x-res 20-step jittered volumetric headlight beams + blur
  // -------------------------------------------------------------------------
  const volMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tDepth: { value: depthTexture },
      uInvViewProj: { value: invViewProj },
      uCameraPos: { value: new THREE.Vector3() },
      uEnabled: { value: 1.0 },
      uStrength: { value: settings.postProcessing.volumetricStrength },
      uPosL: { value: new THREE.Vector3() },
      uDirL: { value: new THREE.Vector3(0, 0, -1) },
      uPosR: { value: new THREE.Vector3() },
      uDirR: { value: new THREE.Vector3(0, 0, -1) },
      uCosOuter: { value: Math.cos(0.32) },
      uCosInner: { value: Math.cos(0.14) },
      uRange: { value: 52.0 },
      uFrame: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform mat4 uInvViewProj;
      uniform vec3 uCameraPos;
      uniform float uEnabled;
      uniform float uStrength;
      uniform vec3 uPosL;
      uniform vec3 uDirL;
      uniform vec3 uPosR;
      uniform vec3 uDirR;
      uniform float uCosOuter;
      uniform float uCosInner;
      uniform float uRange;
      uniform float uFrame;
      varying vec2 vUv;

      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      float coneScatter(vec3 p, vec3 lightPos, vec3 lightDir, vec3 rayDir) {
        vec3 toP = p - lightPos;
        float dist = length(toP);
        if (dist < 0.15 || dist > uRange) return 0.0;
        vec3 Ldir = toP / dist;
        float cosAng = dot(Ldir, lightDir);
        float spot = smoothstep(uCosOuter, uCosInner, cosAng);
        if (spot <= 0.001) return 0.0;
        float atten = 1.0 / (1.0 + dist * dist * 0.012);
        float edgeFade = 1.0 - smoothstep(uRange * 0.65, uRange, dist);
        float heightMist = exp(-max(0.0, p.y - 0.5) * 0.18);
        float g = 0.45;
        float cosT = dot(rayDir, -lightDir);
        float phase = (1.0 - g * g) / pow(max(0.15, 1.0 + g * g - 2.0 * g * cosT), 1.5);
        return spot * atten * edgeFade * (0.55 + 0.65 * heightMist) * (0.35 + 0.35 * phase);
      }

      void main() {
        if (uEnabled < 0.5) {
          gl_FragColor = vec4(0.0);
          return;
        }
        float rawDepth = texture2D(tDepth, vUv).x;
        vec4 farNdc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
        vec4 worldHit = uInvViewProj * farNdc;
        worldHit /= worldHit.w;

        vec3 rayVec = worldHit.xyz - uCameraPos;
        float solidDist = length(rayVec);
        vec3 rayDir = rayVec / max(solidDist, 0.0001);
        float maxMarch = min(solidDist, 68.0);

        const int STEPS = 14;
        float stepLen = maxMarch / float(STEPS);
        float jitter = ign(gl_FragCoord.xy + vec2(uFrame * 1.7, uFrame * 3.1));

        float accum = 0.0;
        for (int i = 0; i < STEPS; i++) {
          float t = (float(i) + jitter) * stepLen;
          if (t >= solidDist) break;
          // Avoid milky haze right behind the SUV / camera
          if (t < 6.0) continue;
          vec3 p = uCameraPos + rayDir * t;
          accum += coneScatter(p, uPosL, uDirL, rayDir);
          accum += coneScatter(p, uPosR, uDirR, rayDir);
        }

        accum = accum * (stepLen * 0.048) * uStrength;
        vec3 beamCol = vec3(1.0, 0.87, 0.65) * clamp(accum, 0.0, 0.55);
        gl_FragColor = vec4(beamCol, 1.0);
      }
    `,
  });

  const simpleBlurMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tInput: { value: null },
      uDir: { value: new THREE.Vector2(1 / halfW, 0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uDir;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 0.227;
        c += texture2D(tInput, vUv + uDir * 1.5).rgb * 0.194;
        c += texture2D(tInput, vUv - uDir * 1.5).rgb * 0.194;
        c += texture2D(tInput, vUv + uDir * 3.2).rgb * 0.121;
        c += texture2D(tInput, vUv - uDir * 3.2).rgb * 0.121;
        c += texture2D(tInput, vUv + uDir * 5.0).rgb * 0.071;
        c += texture2D(tInput, vUv - uDir * 5.0).rgb * 0.071;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });

  // -------------------------------------------------------------------------
  // PASS 4: Composite (Scene * SSAO + Height Fog + Volumetric Beams) -> Per-Object Motion Blur
  // -------------------------------------------------------------------------
  const compositeMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tScene: { value: sceneRT.texture },
      tDepth: { value: depthTexture },
      tAo: { value: aoBlurRT.texture },
      tVol: { value: volBlurRT.texture },
      uInvViewProj: { value: invViewProj },
      uCameraPos: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0.52, 0.2, -0.83) },
      uSsaoEnabled: { value: 1.0 },
      uSsaoIntensity: { value: settings.postProcessing.ssaoIntensity },
      uVolEnabled: { value: 1.0 },
      uHeightFogEnabled: { value: 1.0 },
      uHeightFogDensity: { value: settings.postProcessing.heightFogDensity },
      uHeightFogFalloff: { value: settings.postProcessing.heightFogFalloff },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tDepth;
      uniform sampler2D tAo;
      uniform sampler2D tVol;
      uniform mat4 uInvViewProj;
      uniform vec3 uCameraPos;
      uniform vec3 uSunDir;
      uniform float uSsaoEnabled;
      uniform float uSsaoIntensity;
      uniform float uVolEnabled;
      uniform float uHeightFogEnabled;
      uniform float uHeightFogDensity;
      uniform float uHeightFogFalloff;
      varying vec2 vUv;

      void main() {
        vec3 col = texture2D(tScene, vUv).rgb;
        float rawDepth = texture2D(tDepth, vUv).x;

        // 1. Subtle blurred SSAO (never darkens sky or emissive lights)
        if (uSsaoEnabled > 0.5 && rawDepth < 0.9999) {
          float ao = texture2D(tAo, vUv).r;
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float protect = 1.0 - smoothstep(0.65, 1.35, luma);
          col *= mix(1.0, ao, uSsaoIntensity * protect);
        }

        // 2. Soft low-lying evening height fog (thicker near snow & in the distance)
        if (uHeightFogEnabled > 0.5 && rawDepth < 0.9999) {
          vec4 wPos = uInvViewProj * vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
          wPos /= wPos.w;
          vec3 ray = wPos.xyz - uCameraPos;
          float dist = length(ray);
          vec3 dir = ray / max(dist, 0.001);

          // Analytical integrated exponential height fog
          float camH = max(0.0, uCameraPos.y);
          float targetH = max(0.0, wPos.y);
          float avgH = (camH + targetH) * 0.5;
          float lowMist = exp(-avgH * uHeightFogFalloff);
          float fogAmount = 1.0 - exp(-dist * uHeightFogDensity * (0.28 + 0.95 * lowMist));
          fogAmount = clamp(fogAmount, 0.0, 0.78);

          float sunAlign = pow(max(dot(dir, normalize(uSunDir)), 0.0), 4.0);
          vec3 coolFog = vec3(0.11, 0.17, 0.30);
          vec3 warmFog = vec3(0.56, 0.34, 0.20);
          vec3 fogCol = mix(coolFog, warmFog, sunAlign * 0.72);
          col = mix(col, fogCol, fogAmount);
        }

        // 3. Add blurred volumetric headlight beams
        if (uVolEnabled > 0.5) {
          col += texture2D(tVol, vUv).rgb;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Per-object velocity motion blur (car sharp, spinning wheels blur, trees/snow/rocks streak!)
  const wheelPosArr = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];

  const motionBlurMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tInput: { value: compositeRT.texture },
      tDepth: { value: depthTexture },
      uViewProj: { value: viewProj },
      uPrevViewProj: { value: prevViewProj },
      uInvViewProj: { value: invViewProj },
      uCarMatrix: { value: carMatrix },
      uPrevCarMatrix: { value: prevCarMatrix },
      uCarInvMatrix: { value: carInvMatrix },
      uWheelPos: { value: wheelPosArr },
      uWheelRadius: { value: 0.44 },
      uWheelAxis: { value: new THREE.Vector3(1, 0, 0) },
      uWheelSpinRate: { value: 0.0 },
      uResolution: { value: new THREE.Vector2(fullW, fullH) },
      uEnabled: { value: 1.0 },
      uStrength: { value: settings.postProcessing.motionBlurStrength },
      uMaxPx: { value: settings.postProcessing.motionBlurMaxPx },
      uSpeedScale: { value: 0.0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform sampler2D tDepth;
      uniform mat4 uViewProj;
      uniform mat4 uPrevViewProj;
      uniform mat4 uInvViewProj;
      uniform mat4 uCarMatrix;
      uniform mat4 uPrevCarMatrix;
      uniform mat4 uCarInvMatrix;
      uniform vec3 uWheelPos[4];
      uniform float uWheelRadius;
      uniform vec3 uWheelAxis;
      uniform float uWheelSpinRate;
      uniform vec2 uResolution;
      uniform float uEnabled;
      uniform float uStrength;
      uniform float uMaxPx;
      uniform float uSpeedScale;
      varying vec2 vUv;

      void main() {
        vec3 baseCol = texture2D(tInput, vUv).rgb;
        if (uEnabled < 0.5 || uSpeedScale < 0.01) {
          gl_FragColor = vec4(baseCol, 1.0);
          return;
        }

        float rawDepth = texture2D(tDepth, vUv).x;
        if (rawDepth >= 0.9999) {
          gl_FragColor = vec4(baseCol, 1.0);
          return;
        }

        vec4 worldPos4 = uInvViewProj * vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
        vec3 worldPos = worldPos4.xyz / worldPos4.w;

        // Default: static world point reprojected into previous frame camera
        vec4 prevClip = uPrevViewProj * vec4(worldPos, 1.0);

        // Check if pixel lies near/inside the player car before testing individual wheels
        vec3 carLocal = (uCarInvMatrix * vec4(worldPos, 1.0)).xyz;
        bool nearCar = abs(carLocal.x) < 1.35 && carLocal.y > -0.15 && carLocal.y < 2.05 && abs(carLocal.z) < 2.85;
        bool hitWheel = false;
        vec3 wheelTanVel = vec3(0.0);
        if (nearCar) {
          float wheelR2 = (uWheelRadius + 0.08) * (uWheelRadius + 0.08);
          for (int i = 0; i < 4; i++) {
            vec3 relW = worldPos - uWheelPos[i];
            if (dot(relW, relW) < wheelR2) {
              hitWheel = true;
              wheelTanVel = cross(uWheelAxis * (-uWheelSpinRate), relW) * 0.022;
              break;
            }
          }
        }

        if (hitWheel) {
          vec3 prevWorldW = (uPrevCarMatrix * vec4(carLocal, 1.0)).xyz - wheelTanVel;
          prevClip = uPrevViewProj * vec4(prevWorldW, 1.0);
        } else if (nearCar && abs(carLocal.x) < 1.15 && carLocal.y > 0.04 && carLocal.y < 1.98 && abs(carLocal.z) < 2.65) {
          // Player car body stays sharp as camera moves with it
          vec3 prevCarWorld = (uPrevCarMatrix * vec4(carLocal, 1.0)).xyz;
          prevClip = uPrevViewProj * vec4(prevCarWorld, 1.0);
        }

        vec2 prevUv = (prevClip.xy / max(prevClip.w, 0.0001)) * 0.5 + 0.5;
        vec2 vel = (vUv - prevUv) * uStrength * uSpeedScale;

        // Clamp max pixel blur length
        vec2 maxUv = uMaxPx / uResolution;
        float velPx = length(vel * uResolution);
        if (velPx < 0.75) {
          gl_FragColor = vec4(baseCol, 1.0);
          return;
        }
        if (velPx > uMaxPx) {
          vel *= uMaxPx / velPx;
        }

        // 12 directional samples centered along velocity
        vec3 accum = vec3(0.0);
        const int SAMPLES = 12;
        for (int i = 0; i < SAMPLES; i++) {
          float t = (float(i) / float(SAMPLES - 1)) - 0.5;
          vec2 suv = clamp(vUv + vel * t, vec2(0.001), vec2(0.999));
          accum += texture2D(tInput, suv).rgb;
        }
        gl_FragColor = vec4(accum / float(SAMPLES), 1.0);
      }
    `,
  });

  // -------------------------------------------------------------------------
  // PASS 5: Subtle quarter-res bloom extract
  // -------------------------------------------------------------------------
  const bloomExtractMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tInput: { value: null },
      uThreshold: { value: settings.postProcessing.bloomThreshold },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 col = texture2D(tInput, vUv).rgb;
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = max(0.0, luma - uThreshold) / max(luma, 0.001);
        gl_FragColor = vec4(col * clamp(soft, 0.0, 2.0), 1.0);
      }
    `,
  });

  // -------------------------------------------------------------------------
  // PASS 6: Final ACES Filmic Tone Mapping + Cinematic Sunset Color Grade
  // -------------------------------------------------------------------------
  const gradeMat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tInput: { value: compositeRT.texture },
      tBloom: { value: bloomRT.texture },
      uBloomEnabled: { value: 1.0 },
      uBloomStrength: { value: settings.postProcessing.bloomStrength },
      uUseACES: { value: 1.0 },
      uExposure: { value: settings.renderer.toneMappingExposure },
      uGradeEnabled: { value: 1.0 },
      uSaturation: { value: settings.postProcessing.saturation },
      uContrast: { value: settings.postProcessing.contrast },
      uVignetteEnabled: { value: 1.0 },
      uVignetteIntensity: { value: settings.postProcessing.vignetteIntensity },
      uGrainIntensity: { value: settings.postProcessing.filmGrainIntensity },
      uTime: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform sampler2D tBloom;
      uniform float uBloomEnabled;
      uniform float uBloomStrength;
      uniform float uUseACES;
      uniform float uExposure;
      uniform float uGradeEnabled;
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uVignetteEnabled;
      uniform float uVignetteIntensity;
      uniform float uGrainIntensity;
      uniform float uTime;
      varying vec2 vUv;

      // Narkowicz ACES Filmic tone mapping curve (linear HDR -> linear display [0..1])
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 linearToSrgb(vec3 c) {
        return mix(
          c * 12.92,
          1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
          step(vec3(0.0031308), c)
        );
      }

      float grainHash(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }

      void main() {
        vec3 col = texture2D(tInput, vUv).rgb;
        if (uBloomEnabled > 0.5) {
          col += texture2D(tBloom, vUv).rgb * uBloomStrength;
        }

        // 1. Exposure + ACES Filmic tone mapping
        col *= uExposure;
        if (uUseACES > 0.5) {
          col = acesFilm(col);
        } else {
          col = clamp(col, 0.0, 1.0);
        }

        // 2. Cinematic sunset color grade (STRICTLY AFTER ACES tone mapping!)
        if (uGradeEnabled > 0.5) {
          // Gentle toe lift so black car paint panels & wheel detail are NEVER crushed
          col = max(col, vec3(0.0)) * 0.965 + vec3(0.018, 0.021, 0.028);

          // Split toning: cool blue shadows (snow shade) + warm golden highlights (low sunset)
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float shadowW = 1.0 - smoothstep(0.08, 0.52, luma);
          float highW = smoothstep(0.45, 0.92, luma);
          col += vec3(-0.022, 0.006, 0.048) * shadowW;
          col += vec3(0.052, 0.024, -0.024) * highW;

          // Gentle S-curve contrast without clipping snow
          vec3 sCurve = col * col * (3.0 - 2.0 * col);
          col = mix(col, sCurve, clamp((uContrast - 1.0) * 1.4, 0.0, 0.45));

          // Saturation ~1.15
          float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l2), col, uSaturation);

          // Soft highlight shoulder rolloff so bright snow NEVER clips to pure white
          col = mix(col, vec3(0.955, 0.948, 0.935) * (col / (col + vec3(0.08))), smoothstep(0.72, 1.0, luma) * 0.35);

          // Soft vignette
          if (uVignetteEnabled > 0.5) {
            vec2 cv = vUv - 0.5;
            float vig = 1.0 - dot(cv, cv) * uVignetteIntensity * 2.05;
            col *= clamp(vig, 0.52, 1.0);
          }

          // Very light animated film grain
          float g = (grainHash(vUv * vec2(1280.0, 720.0) + fract(uTime * 13.7) * 100.0) - 0.5) * uGrainIntensity;
          col += g;
        }

        gl_FragColor = vec4(linearToSrgb(clamp(col, 0.0, 1.0)), 1.0);
      }
    `,
  });

  function runPass(mat, target) {
    quadMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  function applySettings() {
    aoMat.uniforms.uCloseRadius.value = settings.postProcessing.ssaoCloseRadius;
    aoMat.uniforms.uWideRadius.value = settings.postProcessing.ssaoWideRadius;

    volMat.uniforms.uEnabled.value = settings.postProcessing.volumetricEnabled ? 1.0 : 0.0;
    volMat.uniforms.uStrength.value = settings.postProcessing.volumetricStrength;

    compositeMat.uniforms.uSsaoEnabled.value = settings.postProcessing.ssaoEnabled ? 1.0 : 0.0;
    compositeMat.uniforms.uSsaoIntensity.value = settings.postProcessing.ssaoIntensity;
    compositeMat.uniforms.uVolEnabled.value = settings.postProcessing.volumetricEnabled ? 1.0 : 0.0;
    compositeMat.uniforms.uHeightFogEnabled.value = settings.postProcessing.heightFogEnabled ? 1.0 : 0.0;
    compositeMat.uniforms.uHeightFogDensity.value = settings.postProcessing.heightFogDensity;
    compositeMat.uniforms.uHeightFogFalloff.value = settings.postProcessing.heightFogFalloff;

    motionBlurMat.uniforms.uEnabled.value = settings.postProcessing.motionBlurEnabled ? 1.0 : 0.0;
    motionBlurMat.uniforms.uStrength.value = settings.postProcessing.motionBlurStrength;
    motionBlurMat.uniforms.uMaxPx.value = settings.postProcessing.motionBlurMaxPx;

    bloomExtractMat.uniforms.uThreshold.value = settings.postProcessing.bloomThreshold;

    gradeMat.uniforms.uBloomEnabled.value = settings.postProcessing.bloomEnabled ? 1.0 : 0.0;
    gradeMat.uniforms.uBloomStrength.value = settings.postProcessing.bloomStrength;
    gradeMat.uniforms.uUseACES.value = settings.renderer.toneMapping ? 1.0 : 0.0;
    gradeMat.uniforms.uExposure.value = settings.renderer.toneMappingExposure;
    gradeMat.uniforms.uGradeEnabled.value = settings.postProcessing.colorGradeEnabled ? 1.0 : 0.0;
    gradeMat.uniforms.uSaturation.value = settings.postProcessing.saturation;
    gradeMat.uniforms.uContrast.value = settings.postProcessing.contrast;
    gradeMat.uniforms.uVignetteEnabled.value = settings.postProcessing.vignetteEnabled ? 1.0 : 0.0;
    gradeMat.uniforms.uVignetteIntensity.value = settings.postProcessing.vignetteIntensity;
    gradeMat.uniforms.uGrainIntensity.value = settings.postProcessing.filmGrainIntensity;
  }

  function resize(width, height) {
    pr = renderer.getPixelRatio();
    fullW = Math.max(2, Math.round(width * pr));
    fullH = Math.max(2, Math.round(height * pr));
    const curAoScale = settings.postProcessing.aoResolutionScale || 0.42;
    const curVolScale = settings.postProcessing.volResolutionScale || 0.42;
    halfW = Math.max(1, Math.round(fullW * curAoScale));
    halfH = Math.max(1, Math.round(fullH * curAoScale));
    volW = Math.max(1, Math.round(fullW * curVolScale));
    volH = Math.max(1, Math.round(fullH * curVolScale));
    qtrW = Math.max(1, Math.round(fullW * 0.25));
    qtrH = Math.max(1, Math.round(fullH * 0.25));

    sceneRT.setSize(fullW, fullH);
    compositeRT.setSize(fullW, fullH);
    aoRT.setSize(halfW, halfH);
    aoBlurTempRT.setSize(halfW, halfH);
    aoBlurRT.setSize(halfW, halfH);
    volRT.setSize(volW, volH);
    volBlurTempRT.setSize(volW, volH);
    volBlurRT.setSize(volW, volH);
    bloomRT.setSize(qtrW, qtrH);
    bloomTempRT.setSize(qtrW, qtrH);

    aoMat.uniforms.uResolution.value.set(halfW, halfH);
    motionBlurMat.uniforms.uResolution.value.set(fullW, fullH);
    hasPrevMatrices = false;
  }

  function render(car, elapsed = 0) {
    if (!settings.postProcessing.enabled) {
      renderer.toneMapping = settings.renderer.toneMapping
        ? THREE.ACESFilmicToneMapping
        : THREE.NoToneMapping;
      renderer.toneMappingExposure = settings.renderer.toneMappingExposure;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    frameCounter++;
    // Disable built-in renderer tone mapping during linear HDR offscreen passes (applied strictly ONCE in final pass!)
    renderer.toneMapping = THREE.NoToneMapping;

    // 1. Render main linear HDR scene + DepthTexture
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    // Update matrices
    camera.updateMatrixWorld();
    invProj.copy(camera.projectionMatrixInverse);
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    invViewProj.copy(viewProj).invert();

    if (car) {
      car.bodyGroup.updateMatrixWorld(true);
      carMatrix.copy(car.bodyGroup.matrixWorld);
      carInvMatrix.copy(carMatrix).invert();

      const cones = car.getHeadlightCones();
      volMat.uniforms.uEnabled.value = settings.postProcessing.volumetricEnabled && cones.enabled ? 1.0 : 0.0;
      volMat.uniforms.uPosL.value.copy(cones.posL);
      volMat.uniforms.uDirL.value.copy(cones.dirL);
      volMat.uniforms.uPosR.value.copy(cones.posR);
      volMat.uniforms.uDirR.value.copy(cones.dirR);
      volMat.uniforms.uCosOuter.value = cones.cosOuter;
      volMat.uniforms.uCosInner.value = cones.cosInner;
      volMat.uniforms.uRange.value = Math.min(cones.range, 56);

      const wheels = car.getWheels();
      for (let i = 0; i < 4; i++) {
        if (wheels[i]) {
          wheels[i].steerPivot.getWorldPosition(wheelPosArr[i]);
        }
      }
      motionBlurMat.uniforms.uWheelAxis.value.set(Math.cos(car.state.yaw), 0, -Math.sin(car.state.yaw));
      motionBlurMat.uniforms.uWheelSpinRate.value = car.state.wheelSpinRate || 0;
      motionBlurMat.uniforms.uSpeedScale.value = Math.min(1.0, Math.abs(car.state.forwardSpeed) / 10.0);
    }

    if (!hasPrevMatrices) {
      prevViewProj.copy(viewProj);
      prevCarMatrix.copy(carMatrix);
      hasPrevMatrices = true;
    }

    // 2. Dual-radius SSAO + bilateral blur (kills grain, preserves edges)
    if (settings.postProcessing.ssaoEnabled) {
      aoMat.uniforms.uNear.value = camera.near;
      aoMat.uniforms.uFar.value = camera.far;
      aoMat.uniforms.uFrame.value = frameCounter % 16;
      runPass(aoMat, aoRT);

      bilateralBlurMat.uniforms.tInput.value = aoRT.texture;
      bilateralBlurMat.uniforms.uDir.value.set(1 / halfW, 0);
      runPass(bilateralBlurMat, aoBlurTempRT);

      bilateralBlurMat.uniforms.tInput.value = aoBlurTempRT.texture;
      bilateralBlurMat.uniforms.uDir.value.set(0, 1 / halfH);
      runPass(bilateralBlurMat, aoBlurRT);
    }

    // 3. Low-res 20-step jittered volumetric headlight beams + blur
    if (settings.postProcessing.volumetricEnabled) {
      volMat.uniforms.uCameraPos.value.copy(camera.position);
      volMat.uniforms.uFrame.value = frameCounter % 64;
      runPass(volMat, volRT);

      simpleBlurMat.uniforms.tInput.value = volRT.texture;
      simpleBlurMat.uniforms.uDir.value.set(1 / volW, 0);
      runPass(simpleBlurMat, volBlurTempRT);

      simpleBlurMat.uniforms.tInput.value = volBlurTempRT.texture;
      simpleBlurMat.uniforms.uDir.value.set(0, 1 / volH);
      runPass(simpleBlurMat, volBlurRT);
    }

    // 4. Composite linear HDR (Scene * SSAO + Height Fog + Volumetric Beams)
    getSunDirection(sunDir);
    compositeMat.uniforms.uCameraPos.value.copy(camera.position);
    compositeMat.uniforms.uSunDir.value.copy(sunDir);
    runPass(compositeMat, compositeRT);

    // 5. Per-object motion blur (ping-pongs into sceneRT color cleanly, depth texture untouched!)
    let finalInputTex = compositeRT.texture;
    if (settings.postProcessing.motionBlurEnabled && motionBlurMat.uniforms.uSpeedScale.value > 0.01) {
      // Reuse bloomRT? No, render into a dedicated blur output when moving — wait! Don't overwrite sceneRT with active depthTexture bound!
      // Instead, swap safely by running motion blur into a lazy-allocated full-res RT:
      runPass(motionBlurMat, getMotionBlurRT());
      finalInputTex = motionBlurOutRT.texture;
    }

    // 6. Subtle quarter-res HDR bloom
    if (settings.postProcessing.bloomEnabled) {
      bloomExtractMat.uniforms.tInput.value = finalInputTex;
      runPass(bloomExtractMat, bloomRT);

      simpleBlurMat.uniforms.tInput.value = bloomRT.texture;
      simpleBlurMat.uniforms.uDir.value.set(1 / qtrW, 0);
      runPass(simpleBlurMat, bloomTempRT);

      simpleBlurMat.uniforms.tInput.value = bloomTempRT.texture;
      simpleBlurMat.uniforms.uDir.value.set(0, 1 / qtrH);
      runPass(simpleBlurMat, bloomRT);
    }

    // 7. ACES Filmic tone mapping + Cinematic sunset color grade -> screen
    gradeMat.uniforms.tInput.value = finalInputTex;
    gradeMat.uniforms.uTime.value = elapsed;
    runPass(gradeMat, null);

    // Save frame matrices for next frame's velocity buffer
    prevViewProj.copy(viewProj);
    prevCarMatrix.copy(carMatrix);
  }

  let motionBlurOutRT = new THREE.WebGLRenderTarget(fullW, fullH, rtOptsHalf);
  function getMotionBlurRT() {
    if (motionBlurOutRT.width !== fullW || motionBlurOutRT.height !== fullH) {
      motionBlurOutRT.setSize(fullW, fullH);
    }
    return motionBlurOutRT;
  }

  applySettings();

  return {
    render,
    resize,
    applySettings,
    resetHistory() {
      hasPrevMatrices = false;
    },
    dispose() {
      sceneRT.dispose();
      depthTexture.dispose();
      aoRT.dispose();
      aoBlurTempRT.dispose();
      aoBlurRT.dispose();
      volRT.dispose();
      volBlurTempRT.dispose();
      volBlurRT.dispose();
      compositeRT.dispose();
      motionBlurOutRT.dispose();
      bloomRT.dispose();
      bloomTempRT.dispose();
      quadGeo.dispose();
      aoMat.dispose();
      bilateralBlurMat.dispose();
      volMat.dispose();
      simpleBlurMat.dispose();
      compositeMat.dispose();
      motionBlurMat.dispose();
      bloomExtractMat.dispose();
      gradeMat.dispose();
    },
  };
}
