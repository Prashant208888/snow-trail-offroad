# Snow Trail Off-Road

A browser & Android 3D open-world off-road driving game built with **Three.js + Vite**.

## Features
- **1200 × 1200 m Multi-Biome Open World**: Snow Alpine, Red Desert dunes & sandstone outcrops, Sakura Forest valley, interconnected loop roads, and a meandering central river ford (`0.68 m` deep).
- **Real-Time Graphics & Physics**:
  - Normalized Toyota Land Cruiser V8 2022 (`car.glb`) with clearcoat paint, chunky off-road tyres, snow/mud shader, wet water-line band, and dynamic license plates.
  - Persistent 3D snow tyre ruts & drifts, warm winter sunset HDRI (`PMREMGenerator`), planar river reflections, wetness roughness maps, GPU wheel spray particles, and falling snow.
  - Post-processing pipeline: dual-radius SSAO, volumetric headlight beams, height fog, per-object/wheel motion blur, bloom, ACES tone mapping, and sunset color grading (all toggleable in **Quality**).
- **Open-World Gameplay**:
  - 4 off-road vehicles (`Land Cruiser V8`, `Desert Raptor V8`, `Arctic Titan 4x4`, `Apex Trail Monster`) with custom paints, roof light bar, suspension lift, and tyre scaling.
  - Base **Garage & Upgrades** (`Engine`, `Twin Turbo`, `Suspension Lift`, `Off-Road Tyres`, `Fuel Tank`) persisted in `localStorage`.
  - 4 lit **Petrol Pump** stations, fuel consumption with limp mode, credit economy, biome discovery bonuses, and first river-crossing bonus.
  - Compact bottom-left **racing speedometer** (analog RPM dial, digital `km/h`, 6-speed gear `R/N/1–6`, fuel bar, odometer) and live circular **minimap**.
- **Landscape Mobile-First Controls**: Multi-touch steering & pedals (plus silent desktop keyboard fallback: `W/S` or arrows, `A/D`, `C` camera, `G` garage, `F`/`E` refuel, `R` reset).

## Run Locally (Web)
```bash
npm install
npm run dev
```

## Build Android APK
Download the prebuilt APK from the **Releases** tab on GitHub, or rebuild locally (requires Java 11+ and Android SDK `build-tools 35.0.0` + `android-35`):
```bash
./build-apk.sh
```
The signed APK will be written to `dist-apk/SnowTrailOffRoad.apk`.
