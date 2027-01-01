/**
 * Central quality and tuning configuration.
 * Toggle any visual or simulation effect on/off here.
 */
export const settings = {
  renderer: {
    antialias: true,
    pixelRatioCap: 1.5, // Caps 2x–3x displays to 1.5x for ~44% fewer shaded pixels with crisp clarity
    toneMapping: true, // ACESFilmicToneMapping when true, NoToneMapping when false
    toneMappingExposure: 0.94, // Slightly moodier evening sunset so headlight beams stand out
  },

  shadows: {
    enabled: true,
    softShadows: true, // PCFSoftShadowMap vs BasicShadowMap
    mapSize: 1024, // 7.4 cm texel over 38 m half-extent (sharp & 4× cheaper than 2048)
    followHalfExtent: 38, // metres around the SUV covered by the sun shadow frustum
    updateEveryNFrames: 2, // Refresh shadow map every 2nd frame for major FPS boost
  },

  sky: {
    enabled: true,
    useHdri: true, // Use public/winter_sunset.hdr via PMREMGenerator for scene.background + scene.environment
    hdriUrl: '/winter_sunset.hdr',
    fogEnabled: true,
    fogDensity: 0.0012, // Lighter so multi-biome horizons & distant snow peaks stay crisp across 1200 m
    sunElevationDeg: 11.5, // Low golden winter sunset matching winter_sunset.hdr
    sunAzimuthDeg: 32,
  },

  lights: {
    sunEnabled: true,
    sunIntensity: 3.1,
    sunColor: 0xffa658, // Warm sunset key light matching HDRI sun disc
    hemisphereEnabled: true,
    hemisphereIntensity: 0.62, // Cool blue sky shade + gentle dusk snow bounce
    skyColor: 0x4c73b8,
    groundBounceColor: 0x293b56,
    environmentMap: true,
    environmentIntensity: 0.92,
    headlightsEnabled: true,
    headlightIntensity: 38.0, // Strong warm evening beams
  },

  terrain: {
    wireframe: false,
    segmentsX: 160,
    segmentsZ: 160,
    microTextures: true,
    rockPatchesOnTrail: true,
    rocksEnabled: true,
    rockCount: 380,
    distantPeaksEnabled: true,
    snowRutsEnabled: true,
    snowDeformationEnabled: true,
    snowDeformFadeSeconds: 150, // ~2.5 min persistence (within 2–3 min target)
    snowDeformSpan: 104, // metres covered around the SUV
    rutDepth: 0.175,
    rutTrackOffset: 0.82,
    rutEdgeRaise: 0.095,
    rutTreadDepth: 0.035,
    snowDriftsEnabled: true,
    trailCrossSpacing: 0.1,
    trailAlongSpacing: 0.56, // Halves trail vertex/shadow cost while keeping 10 cm cross-rut detail
    castShadows: true,
    receiveShadows: true,
  },

  trees: {
    enabled: true,
    count: 640,
    blossomsEnabled: true,
    snowCapsEnabled: true,
    castShadows: true,
    receiveShadows: true,
  },

  river: {
    enabled: true,
    transparent: true,
    animatedRipples: true,
    reflectionsEnabled: true, // Planar mirror reflection culled when far from river
    reflectionScale: 0.48,
    reflectionCullDistance: 155, // Skip extra full-scene render when >155 m from river
    riverbedRocksEnabled: true,
    riverbedRockCount: 320, // Rich rocks & gravel across both banks and river bed
    flowSpeed: 1.55,
    waveStrength: 1.0,
    wetnessEnabled: true, // Wet dark low-roughness rock & bank band near water line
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
    wetBandEnabled: true, // Wet darker glossy band up to highest water level reached
    licensePlate: true,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    basePaintRoughness: 0.5,
  },

  particles: {
    enabled: true,
    wheelSprayEnabled: true,
    fallingSnowEnabled: true,
    maxSprayParticles: 1400,
    fallingSnowCount: 900,
  },

  postProcessing: {
    enabled: true,
    ssaoEnabled: true, // Dual-radius blurred SSAO at 0.42x res
    aoResolutionScale: 0.42,
    ssaoIntensity: 0.62,
    ssaoCloseRadius: 0.52,
    ssaoWideRadius: 2.9,
    volumetricEnabled: true, // 20-step jittered volumetric headlight beams + blur at 0.42x res
    volResolutionScale: 0.42,
    volumetricStrength: 0.92,
    heightFogEnabled: true, // Soft low-lying snow/river evening height fog
    heightFogDensity: 0.011,
    heightFogFalloff: 0.2,
    motionBlurEnabled: true, // Per-object + wheel spin + camera velocity blur (12 samples)
    motionBlurStrength: 0.65,
    motionBlurMaxPx: 26.0,
    bloomEnabled: true,
    bloomStrength: 0.16,
    bloomThreshold: 1.08,
    bloomRadius: 0.4,
    colorGradeEnabled: true, // Final cinematic sunset grade after ACES tone mapping
    saturation: 1.15,
    contrast: 1.08,
    vignetteEnabled: true,
    vignetteIntensity: 0.24,
    filmGrainIntensity: 0.024,
    fxaaEnabled: false,
  },

  physics: {
    snowGrip: 0.34,
    packedSnowGrip: 0.56,
    rockGrip: 1.08,
    riverGrip: 0.72, // Wet cobbles & deep water slow and pull gently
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
