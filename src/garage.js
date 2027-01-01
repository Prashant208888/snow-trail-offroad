/**
 * Open-world Garage, Vehicle Catalog, Upgrade Economy & localStorage persistence.
 */
const STORAGE_KEY = 'snow_trail_open_world_save_v1';

export const CAR_CATALOG = [
  {
    id: 'land_cruiser',
    name: 'Land Cruiser V8',
    tag: 'Stock Expedition',
    price: 0,
    color: 0x11161f,
    secondaryColor: 0x141a24,
    caliperColor: 0x2a2f38,
    rimColor: 0x626c78,
    baseHp: 380,
    powerScale: 1.0,
    topSpeedKmh: 118,
    gripScale: 1.0,
    lift: 0.0,
    tyreScale: 1.0,
    tankCapacity: 85,
    fuelBurnRate: 1.0,
    lightBar: false,
    plateText: 'AZAMGARH',
  },
  {
    id: 'desert_raptor',
    name: 'Desert Raptor V8',
    tag: 'Dune Runner',
    price: 0, // Unlocked right away so you can swap immediately!
    color: 0xb85a1c,
    secondaryColor: 0x8f4112,
    caliperColor: 0xd96b1f,
    rimColor: 0x2e3238,
    baseHp: 510,
    powerScale: 1.32,
    topSpeedKmh: 144,
    gripScale: 1.08,
    lift: 0.1,
    tyreScale: 1.07,
    tankCapacity: 98,
    fuelBurnRate: 1.08,
    lightBar: true,
    plateText: 'RAPTOR 01',
  },
  {
    id: 'arctic_titan',
    name: 'Arctic Titan 4x4',
    tag: 'Snow & River Crawler',
    price: 1200,
    color: 0xd5dfe8,
    secondaryColor: 0x20354a,
    caliperColor: 0x38a5e0,
    rimColor: 0x1d242c,
    baseHp: 620,
    powerScale: 1.48,
    topSpeedKmh: 136,
    gripScale: 1.24,
    lift: 0.16,
    tyreScale: 1.15,
    tankCapacity: 130,
    fuelBurnRate: 1.02,
    lightBar: true,
    plateText: 'TITAN V8',
  },
  {
    id: 'apex_monster',
    name: 'Apex Trail Monster',
    tag: 'Supercharged V8',
    price: 1800,
    color: 0x1e222a,
    secondaryColor: 0x8a151c,
    caliperColor: 0xe62028,
    rimColor: 0x9aa4b2,
    baseHp: 820,
    powerScale: 1.85,
    topSpeedKmh: 176,
    gripScale: 1.18,
    lift: 0.08,
    tyreScale: 1.08,
    tankCapacity: 112,
    fuelBurnRate: 1.22,
    lightBar: true,
    plateText: 'APEX 820',
  },
];

export const UPGRADE_DEFS = [
  { key: 'engine', label: 'Engine', desc: '+12% HP & top speed', maxLevel: 5, baseCost: 300 },
  { key: 'turbo', label: 'Twin Turbo', desc: '+14% acceleration punch', maxLevel: 5, baseCost: 350 },
  { key: 'suspension', label: 'Suspension Lift', desc: 'More clearance & softer ride', maxLevel: 5, baseCost: 260 },
  { key: 'tyres', label: 'Off-Road Tyres', desc: '+10% grip on all biomes', maxLevel: 5, baseCost: 280 },
  { key: 'tank', label: 'Fuel Tank', desc: '+20 L capacity & economy', maxLevel: 5, baseCost: 220 },
];

export function getUpgradeCost(def, currentLevel) {
  if (currentLevel >= def.maxLevel) return 0;
  return Math.round(def.baseCost * Math.pow(1.48, currentLevel - 1));
}

function defaultSave() {
  return {
    credits: 3500, // Generous starter balance so player can test buying cars & upgrades right away
    ownedCars: ['land_cruiser', 'desert_raptor'],
    activeCarId: 'land_cruiser',
    odometerKm: 0,
    discoveredBiomes: ['snow'],
    riverCrossed: false,
    upgrades: {
      engine: 1,
      turbo: 1,
      suspension: 1,
      tyres: 1,
      tank: 1,
    },
  };
}

export function createGarageStore() {
  let state = defaultSave();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = {
        ...state,
        ...parsed,
        upgrades: { ...state.upgrades, ...(parsed.upgrades || {}) },
        ownedCars: Array.isArray(parsed.ownedCars) ? parsed.ownedCars : state.ownedCars,
        discoveredBiomes: Array.isArray(parsed.discoveredBiomes) ? parsed.discoveredBiomes : ['snow'],
      };
    }
  } catch {
    // Ignore storage access errors
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }

  function getActiveCar() {
    return CAR_CATALOG.find((c) => c.id === state.activeCarId) || CAR_CATALOG[0];
  }

  function getComputedStats() {
    const car = getActiveCar();
    const u = state.upgrades;
    return {
      car,
      hp: Math.round(car.baseHp * (1 + (u.engine - 1) * 0.14 + (u.turbo - 1) * 0.1)),
      powerScale: car.powerScale * (1 + (u.engine - 1) * 0.12 + (u.turbo - 1) * 0.14),
      topSpeedMs: (car.topSpeedKmh * (1 + (u.engine - 1) * 0.08 + (u.turbo - 1) * 0.04)) / 3.6,
      topSpeedKmh: Math.round(car.topSpeedKmh * (1 + (u.engine - 1) * 0.08 + (u.turbo - 1) * 0.04)),
      gripScale: car.gripScale * (1 + (u.tyres - 1) * 0.1),
      lift: car.lift + (u.suspension - 1) * 0.032,
      tyreScale: car.tyreScale + (u.tyres - 1) * 0.015,
      tankCapacity: Math.round(car.tankCapacity + (u.tank - 1) * 20),
      fuelBurnScale: car.fuelBurnRate * Math.max(0.55, 1 - (u.tank - 1) * 0.1),
      suspensionFreqScale: Math.max(0.76, 1 - (u.suspension - 1) * 0.045),
    };
  }

  return {
    get state() {
      return state;
    },
    getActiveCar,
    getComputedStats,
    selectOrBuyCar(carId) {
      const target = CAR_CATALOG.find((c) => c.id === carId);
      if (!target) return { ok: false };
      if (state.ownedCars.includes(carId)) {
        state.activeCarId = carId;
        save();
        return { ok: true, bought: false };
      }
      if (state.credits < target.price) return { ok: false, reason: 'credits' };
      state.credits -= target.price;
      state.ownedCars.push(carId);
      state.activeCarId = carId;
      save();
      return { ok: true, bought: true };
    },
    buyUpgrade(key) {
      const def = UPGRADE_DEFS.find((d) => d.key === key);
      if (!def) return false;
      const lvl = state.upgrades[key] || 1;
      if (lvl >= def.maxLevel) return false;
      const cost = getUpgradeCost(def, lvl);
      if (state.credits < cost) return false;
      state.credits -= cost;
      state.upgrades[key] = lvl + 1;
      save();
      return true;
    },
    addCredits(amount) {
      if (amount <= 0) return;
      state.credits = Math.round(state.credits + amount);
      save();
    },
    spendCredits(amount) {
      if (amount <= 0) return true;
      if (state.credits < amount) return false;
      state.credits = Math.round(state.credits - amount);
      save();
      return true;
    },
    addDistance(meters) {
      state.odometerKm += meters / 1000;
    },
    discoverBiome(biome) {
      if (!state.discoveredBiomes.includes(biome)) {
        state.discoveredBiomes.push(biome);
        state.credits += 400;
        save();
        return true;
      }
      return false;
    },
    markRiverCrossed() {
      if (!state.riverCrossed) {
        state.riverCrossed = true;
        state.credits += 250;
        save();
        return true;
      }
      return false;
    },
    save,
  };
}
