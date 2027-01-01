/**
 * Central quality and tuning configuration.
 * Automatically picks a mobile-optimized preset targeting 80–90+ FPS on 120 Hz phones
 * while keeping every visual effect individually toggleable in the Quality menu.
 */
export const isMobileDevice =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (typeof window !== 'undefined' && window.location?.hostname === 'snowtrail.local'));

export const settings = {
  qualityPreset: isMobileDevice ? 'balanced' : 'high',

  renderer: {
    antialias: false, // Offscreen HDR targets don't benefit from canvas MSAA; saves huge mobile bandwidth
    pixelRatioCap: isMobileDevice ? 1.2 : 1.5,
    toneMapping: true, // ACESFilmicToneMapping when true, NoToneMapping when false
    toneMappingExposure: 0.94, // Slightly moodier evening sunset so headlight beams stand out
  },

  shadows: {
    enabled: true,
    softShadows: !isMobileDevice, // BasicShadowMap on mobile is significantly faster than PCFSoft
    mapSize: isMobileDevice ? 1024 : 1024,
    followHalfExtent: isMobileDevice ? 32 : 38,
    updateEveryNFrames: isMobileDevice ? 3 : 2, // Refresh shadow map periodically for massive FPS gain
  },

  sky: {
    enabled: true,
    useHdri: true, // Use public/winter_sunset.hdr via PMREMGenerator for scene.background + scene.environment
    hdriUrl: '/winter_sunset.hdr',
    fogEnabled: true,
    fogDensity: 0.0012,
    sunElevationDeg: 11.5,
    sunAzimuthDeg: 32,
  },

  lights: {
    sunEnabled: true,
    sunIntensity: 3.1,
    sunColor: 0xffa658,
    hemisphereEnabled: true,
    hemisphereIntensity: 0.62,
    skyColor: 0x4c73b8,
    groundBounceColor: 0x293b56,
    environmentMap: true,
    environmentIntensity: 0.92,
    headlightsEnabled: true,
    headlightIntensity: 32.0,
  },

  terrain: {
    wireframe: false,
    segmentsX: isMobileDevice ? 140 : 160,
    segmentsZ: isMobileDevice ? 140 : 160,
    microTextures: true,
    rockPatchesOnTrail: true,
    rocksEnabled: true,
    rockCount: isMobileDevice ? 280 : 360,
    distantPeaksEnabled: true,
    peakCount: isMobileDevice ? 16 : 20,
    snowRutsEnabled: true,
    snowDeformationEnabled: true,
    snowDeformFadeSeconds: 150,
    snowDeformSpan: 104,
    rutDepth: 0.175,
    rutTrackOffset: 0.82,
    rutEdgeRaise: 0.095,
    rutTreadDepth: 0.035,
    snowDriftsEnabled: true,
    trailCrossSpacing: 0.1,
    trailAlongSpacing: isMobileDevice ? 0.82 : 0.56,
    castShadows: !isMobileDevice, // Ground receives shadows cleanly; skipping terrain self-shadow boosts mobile FPS
    receiveShadows: true,
  },

  trees: {
    enabled: true,
    count: isMobileDevice ? 360 : 520,
    lodDistance: isMobileDevice ? 95 : 135, // Real FBX near camera, fast opaque proxy canopy beyond
    blossomsEnabled: true,
    snowCapsEnabled: true,
    castShadows: true, // Only nearby trunks cast shadows (no slow alpha-test blossom shadow discard!)
    receiveShadows: false, // Skips per-blossom shadow sampling for huge mobile FPS gain
  },

  river: {
    enabled: true,
    transparent: true,
    animatedRipples: true,
    reflectionsEnabled: true,
    reflectionScale: isMobileDevice ? 0.35 : 0.48,
    reflectionCullDistance: isMobileDevice ? 105 : 145,
    riverbedRocksEnabled: true,
    riverbedRockCount: isMobileDevice ? 200 : 300,
    flowSpeed: 1.55,
    waveStrength: 1.0,
    wetnessEnabled: true,
  },

  car: {
    castShadows: true,
    receiveShadows: true,
    brakeLights: true,
    headlightGlow: true,
    wheelSpinSpeedScale: 1.0,
    offroadTires: true,
    snowMudLayer: true,
    snowMudAmount: 1.0,
    wetBandEnabled: true,
    licensePlate: true,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    basePaintRoughness: 0.5,
  },

  particles: {
    enabled: true,
    wheelSprayEnabled: true,
    fallingSnowEnabled: true,
    maxSprayParticles: isMobileDevice ? 900 : 1400,
    fallingSnowCount: isMobileDevice ? 550 : 900,
  },

  postProcessing: {
    enabled: true,
    ssaoEnabled: !isMobileDevice, // Toggleable in Quality; off by default on mobile for ~90 FPS
    aoResolutionScale: 0.4,
    ssaoIntensity: 0.52,
    ssaoCloseRadius: 0.52,
    ssaoWideRadius: 2.8,
    volumetricEnabled: true, // Focused forward beams without milky halo over the SUV roof
    volResolutionScale: isMobileDevice ? 0.32 : 0.4,
    volumetricStrength: 0.38,
    heightFogEnabled: true,
    heightFogDensity: 0.009,
    heightFogFalloff: 0.22,
    motionBlurEnabled: !isMobileDevice, // Off on mobile (also avoids spiky white spray streaks)
    motionBlurStrength: 0.48,
    motionBlurMaxPx: 18.0,
    bloomEnabled: true,
    bloomStrength: 0.075, // Subtle lamp glow without washing out car rear
    bloomThreshold: 1.42,
    bloomRadius: 0.32,
    colorGradeEnabled: true,
    saturation: 1.15,
    contrast: 1.08,
    vignetteEnabled: true,
    vignetteIntensity: 0.22,
    filmGrainIntensity: isMobileDevice ? 0.01 : 0.02,
    fxaaEnabled: false,
  },

  physics: {
    snowGrip: 0.34,
    packedSnowGrip: 0.56,
    rockGrip: 1.08,
    riverGrip: 0.72,
    suspensionFrequency: 1.48,
    suspensionDamping: 0.5,
    rollStiffness: 1.55,
    pitchStiffness: 1.65,
  },

  camera: {
    fov: 58,
    chaseDistance: 9.8,
    chaseHeight: 3.9,
    chaseFollowLag: 6.5,
  },

  gameplay: {
    fuelEnabled: true,
    refuelCostPerLitre: 1.5,
  },

  ui: {
    showFps: true,
    showMobileControls: true,
    lockLandscapeHint: true,
  },
};

export function applyQualityPreset(preset) {
  settings.qualityPreset = preset;
  if (preset === 'performance') {
    settings.renderer.pixelRatioCap = 1.0;
    settings.shadows.enabled = false;
    settings.river.reflectionsEnabled = false;
    settings.postProcessing.ssaoEnabled = false;
    settings.postProcessing.volumetricEnabled = false;
    settings.postProcessing.motionBlurEnabled = false;
    settings.postProcessing.bloomEnabled = false;
    settings.particles.fallingSnowEnabled = false;
    settings.trees.castShadows = false;
  } else if (preset === 'balanced') {
    settings.renderer.pixelRatioCap = 1.2;
    settings.shadows.enabled = true;
    settings.shadows.softShadows = false;
    settings.shadows.updateEveryNFrames = 3;
    settings.river.reflectionsEnabled = true;
    settings.river.reflectionScale = 0.35;
    settings.river.reflectionCullDistance = 105;
    settings.postProcessing.enabled = true;
    settings.postProcessing.ssaoEnabled = false;
    settings.postProcessing.volumetricEnabled = true;
    settings.postProcessing.volumetricStrength = 0.38;
    settings.postProcessing.motionBlurEnabled = false;
    settings.postProcessing.bloomEnabled = true;
    settings.postProcessing.bloomStrength = 0.075;
    settings.particles.fallingSnowEnabled = true;
    settings.trees.castShadows = true;
  } else {
    settings.renderer.pixelRatioCap = 1.5;
    settings.shadows.enabled = true;
    settings.shadows.softShadows = true;
    settings.shadows.updateEveryNFrames = 2;
    settings.river.reflectionsEnabled = true;
    settings.river.reflectionScale = 0.48;
    settings.river.reflectionCullDistance = 145;
    settings.postProcessing.enabled = true;
    settings.postProcessing.ssaoEnabled = true;
    settings.postProcessing.volumetricEnabled = true;
    settings.postProcessing.volumetricStrength = 0.42;
    settings.postProcessing.motionBlurEnabled = true;
    settings.postProcessing.bloomEnabled = true;
    settings.postProcessing.bloomStrength = 0.085;
    settings.particles.fallingSnowEnabled = true;
    settings.trees.castShadows = true;
  }
}
