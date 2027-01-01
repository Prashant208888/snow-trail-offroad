import { settings, applyQualityPreset } from './settings.js';
import {
  WORLD,
  GARAGE_SITE,
  PETROL_STATIONS,
  getTrailCenterX,
  getRiverCenterZ,
  getSouthRoadZ,
  getNorthRoadZ,
  getEastRoadX,
  getWestRoadX,
} from './worldHeight.js';
import { CAR_CATALOG, UPGRADE_DEFS, getUpgradeCost } from './garage.js';

/**
 * Generates SVG tick marks & numbers (0..8 x1000 RPM) around a 264-degree racing dial.
 */
function buildTachoTicksSvg() {
  const cx = 80;
  const cy = 80;
  const startDeg = -222; // bottom-left
  const spanDeg = 264; // sweeps across top to bottom-right
  let out = '';

  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const deg = startDeg + t * spanDeg;
    const rad = (deg * Math.PI) / 180;
    const isMajor = i % 4 === 0;
    const isRed = i >= 26;
    const rOuter = 67;
    const rInner = isMajor ? 56 : 61;
    const x1 = cx + Math.cos(rad) * rOuter;
    const y1 = cy + Math.sin(rad) * rOuter;
    const x2 = cx + Math.cos(rad) * rInner;
    const y2 = cy + Math.sin(rad) * rInner;
    const stroke = isRed ? '#ff4444' : isMajor ? '#f1f5f9' : 'rgba(226,232,240,0.45)';
    const width = isMajor ? 2.2 : 1.1;
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;

    if (isMajor) {
      const rTxt = 46;
      const tx = cx + Math.cos(rad) * rTxt;
      const ty = cy + Math.sin(rad) * rTxt + 3.5;
      const num = i / 4;
      const tColor = num >= 7 ? '#ff6161' : '#dbeafe';
      out += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="${tColor}" font-size="9.5" font-weight="700" text-anchor="middle" font-family="ui-monospace, Menlo, monospace">${num}</text>`;
    }
  }
  return out;
}

/**
 * Pre-renders the static 1200×1200 m open-world minimap terrain/biomes/roads/river base layer
 * onto an offscreen canvas so each frame only stamps markers + rotating player arrow cleanly.
 */
function createMinimapBaseCanvas(size = 184) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const toMapX = (wx) => ((wx / WORLD.width) + 0.5) * size;
  const toMapY = (wz) => ((wz / WORLD.length) + 0.5) * size;

  // Background biomes: Forest (west), Snow (center/north), Desert (east)
  const bg = ctx.createLinearGradient(0, 0, size, 0);
  bg.addColorStop(0.0, '#2c3d28');
  bg.addColorStop(0.32, '#3a4f34');
  bg.addColorStop(0.46, '#b7c7d8');
  bg.addColorStop(0.62, '#c8d6e4');
  bg.addColorStop(0.76, '#be8c5a');
  bg.addColorStop(1.0, '#a6703f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Winding East-West central river
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  for (let wx = -600; wx <= 600; wx += 20) {
    const px = toMapX(wx);
    const py = toMapY(getRiverCenterZ(wx));
    if (wx === -600) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Loop road network
  ctx.strokeStyle = 'rgba(20, 26, 36, 0.72)';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  const strokeRoad = (pts) => {
    ctx.beginPath();
    pts.forEach(([wx, wz], idx) => {
      const px = toMapX(wx);
      const py = toMapY(wz);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  };

  const spinePts = [];
  for (let wz = -380; wz <= 360; wz += 18) spinePts.push([getTrailCenterX(wz), wz]);
  strokeRoad(spinePts);

  const southPts = [];
  for (let wx = -320; wx <= 340; wx += 18) southPts.push([wx, getSouthRoadZ(wx)]);
  strokeRoad(southPts);

  const northPts = [];
  for (let wx = -310; wx <= 330; wx += 18) northPts.push([wx, getNorthRoadZ(wx)]);
  strokeRoad(northPts);

  const eastPts = [];
  for (let wz = -290; wz <= 195; wz += 18) eastPts.push([getEastRoadX(wz), wz]);
  strokeRoad(eastPts);

  const westPts = [];
  for (let wz = -290; wz <= 195; wz += 18) westPts.push([getWestRoadX(wz), wz]);
  strokeRoad(westPts);

  // Subtle road centerline highlights
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.55)';
  ctx.lineWidth = 1.0;
  [spinePts, southPts, northPts, eastPts, westPts].forEach((pts) => {
    ctx.beginPath();
    pts.forEach(([wx, wz], idx) => {
      const px = toMapX(wx);
      const py = toMapY(wz);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  });

  // Petrol pump icons (amber F — sized clearly for mobile minimap)
  ctx.font = '900 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const st of PETROL_STATIONS) {
    const px = toMapX(st.x);
    const py = toMapY(st.z);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(px, py, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(px, py, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillText('F', px, py + 0.5);
  }

  // Garage icon (cyan G)
  const gx = toMapX(GARAGE_SITE.x);
  const gy = toMapY(GARAGE_SITE.z);
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(gx, gy, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(gx, gy, 8.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.fillText('G', gx, gy + 0.5);

  return c;
}

const BIOME_LABELS = {
  snow: 'Snow Alpine',
  desert: 'Red Desert',
  forest: 'Sakura Forest',
};

const IS_ANDROID_APK =
  typeof window !== 'undefined' && window.location?.hostname === 'snowtrail.local';

/**
 * Open-world landscape HUD:
 * - Single responsive flex top bar (minimap + FPS/CAM | biome/surface + action + toast | CR + Garage + Reset + Quality)
 * - Compact bottom-left racing speedometer dial with clean side fuel/odometer capsule
 * - Multi-touch steering & pedal pads (bottom-left / bottom-right)
 */
export function createHud({
  onCycleCamera,
  onResetCar,
  onToggleFullscreen,
  onInputChange,
  onSettingsChanged,
  onRefuel,
  onSelectOrBuyCar,
  onBuyUpgrade,
  garageStore,
}) {
  const root = document.getElementById('hud-root');

  root.innerHTML = `
    <div class="hud-top-bar">
      <div class="hud-top-left">
        <div class="hud-minimap-wrap" title="Open-world map — G Garage • F Petrol Pump">
          <canvas id="minimap-canvas" width="184" height="184"></canvas>
          <span class="minimap-north">N</span>
        </div>
        <div class="hud-left-stack">
          <div class="hud-chip hud-fps" id="hud-fps" style="display: ${settings.ui.showFps ? 'inline-flex' : 'none'}">
            <span class="hud-fps-label">FPS</span>
            <span id="fps-value">--</span>
          </div>
          <button type="button" class="hud-btn" id="camera-btn" aria-label="Change camera">
            CAM: <span id="camera-label">Chase</span>
          </button>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="hud-surface" id="surface-badge" data-surface="packed">
          <span class="surface-dot"></span>
          <span id="biome-label">Snow Alpine</span>
          <span class="surface-sep">•</span>
          <span id="surface-label">Packed Snow</span>
          <span id="grip-value" class="grip-readout">μ 0.56</span>
        </div>
        <div class="hud-zone-actions">
          <button type="button" class="hud-zone-btn fuel-btn" id="action-refuel-btn" hidden>⛽ REFUEL</button>
          <button type="button" class="hud-zone-btn garage-zone-btn" id="action-garage-btn" hidden>OPEN GARAGE</button>
        </div>
        <div class="hud-toast" id="hud-toast" aria-live="polite"></div>
      </div>

      <div class="hud-top-right">
        <div class="hud-top-actions">
          <div class="hud-chip hud-credits" title="Credits">
            <span class="credits-tag">CR</span>
            <span id="credits-value">0</span>
          </div>
          <button type="button" class="hud-btn hud-btn-garage" id="garage-btn" aria-label="Open garage">Garage</button>
          <button type="button" class="hud-btn" id="fullscreen-btn" aria-label="Toggle fullscreen landscape" ${IS_ANDROID_APK ? 'hidden' : ''}>FS</button>
          <button type="button" class="hud-btn" id="reset-btn" aria-label="Reset vehicle">Reset</button>
          <button type="button" class="hud-btn" id="settings-toggle-btn" aria-expanded="false">Quality</button>
        </div>
        <div class="settings-panel" id="settings-panel" aria-label="Quality settings"></div>
      </div>
    </div>

    <div class="hud-speedo-corner" id="hud-speedo-corner">
      <div class="hud-speedo" id="hud-speedo" aria-label="Speedometer">
        <svg class="speedo-svg" viewBox="0 0 160 160" aria-hidden="true">
          <defs>
            <radialGradient id="dialBg" cx="50%" cy="46%" r="54%">
              <stop offset="0%" stop-color="#1b2636" stop-opacity="0.92"/>
              <stop offset="82%" stop-color="#0b111c" stop-opacity="0.95"/>
              <stop offset="100%" stop-color="#070c14" stop-opacity="0.98"/>
            </radialGradient>
            <linearGradient id="rpmArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#38bdf8"/>
              <stop offset="68%" stop-color="#facc15"/>
              <stop offset="100%" stop-color="#ef4444"/>
            </linearGradient>
          </defs>
          <circle cx="80" cy="80" r="76" fill="url(#dialBg)" stroke="rgba(255,255,255,0.22)" stroke-width="2.5"/>
          <path d="M 30 125 A 67 67 0 1 1 130 125" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="6" stroke-linecap="round"/>
          <path id="rpm-arc" d="M 30 125 A 67 67 0 1 1 130 125" fill="none" stroke="url(#rpmArcGrad)" stroke-width="6" stroke-linecap="round" stroke-dasharray="312" stroke-dashoffset="312"/>
          ${buildTachoTicksSvg()}
          <g id="speedo-needle" transform="rotate(-132 80 80)">
            <polygon points="77.2,84 82.8,84 80.9,19 79.1,19" fill="#ff3b3b"/>
            <circle cx="80" cy="80" r="8" fill="#1e293b" stroke="#ff5e5e" stroke-width="2.2"/>
          </g>
        </svg>

        <div class="speedo-center">
          <div class="speedo-gear" id="gear-value">N</div>
          <div class="speedo-speed" id="speed-value">0</div>
          <div class="speedo-unit">KM/H</div>
        </div>
      </div>

      <div class="speedo-side-info" aria-label="Fuel and odometer">
        <div class="fuel-row" id="fuel-row">
          <span class="fuel-end">E</span>
          <div class="fuel-track">
            <div class="fuel-fill" id="fuel-fill" style="width:100%"></div>
          </div>
          <span class="fuel-end fuel-f">F</span>
        </div>
        <div class="odo-row">
          <span id="fuel-litres">85L</span>
          <span id="odo-value">0.0 km</span>
        </div>
      </div>
    </div>

    <div class="touch-steer-pad" id="touch-steer-pad" aria-label="Steering controls">
      <button type="button" class="touch-btn touch-steer-btn" id="btn-left" data-control="left" aria-label="Steer left">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>
      <button type="button" class="touch-btn touch-steer-btn" id="btn-right" data-control="right" aria-label="Steer right">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
    </div>

    <div class="touch-pedal-pad" id="touch-pedal-pad" aria-label="Throttle and brake controls">
      <button type="button" class="touch-btn touch-pedal-btn touch-brake-btn" id="btn-brake" data-control="brake" aria-label="Brake or reverse">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span>BRK</span>
      </button>
      <button type="button" class="touch-btn touch-pedal-btn touch-gas-btn" id="btn-gas" data-control="gas" aria-label="Accelerate">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="18 15 12 9 6 15" />
        </svg>
        <span>GAS</span>
      </button>
    </div>

    <div class="garage-modal" id="garage-modal" hidden aria-modal="true" role="dialog" aria-label="Garage and Upgrades">
      <div class="garage-card">
        <div class="garage-header">
          <div>
            <h2>GARAGE &amp; UPGRADES</h2>
            <div class="garage-subtitle" id="garage-active-summary">Land Cruiser V8 • 380 HP</div>
          </div>
          <div class="garage-header-right">
            <div class="hud-chip hud-credits"><span class="credits-tag">CR</span><span id="garage-credits-value">0</span></div>
            <button type="button" class="garage-close-btn" id="garage-close-btn">DRIVE</button>
          </div>
        </div>
        <div class="garage-body">
          <div class="garage-col">
            <div class="garage-col-title">OFF-ROAD VEHICLES</div>
            <div class="garage-cars" id="garage-cars-list"></div>
          </div>
          <div class="garage-col">
            <div class="garage-col-title">PERFORMANCE UPGRADES</div>
            <div class="garage-upgrades" id="garage-upgrades-list"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const fpsEl = root.querySelector('#fps-value');
  const fpsChip = root.querySelector('#hud-fps');
  const camLabelEl = root.querySelector('#camera-label');
  const speedEl = root.querySelector('#speed-value');
  const gearEl = root.querySelector('#gear-value');
  const needleEl = root.querySelector('#speedo-needle');
  const rpmArcEl = root.querySelector('#rpm-arc');
  const fuelRowEl = root.querySelector('#fuel-row');
  const fuelFillEl = root.querySelector('#fuel-fill');
  const fuelLitresEl = root.querySelector('#fuel-litres');
  const odoEl = root.querySelector('#odo-value');
  const surfaceBadge = root.querySelector('#surface-badge');
  const biomeLabel = root.querySelector('#biome-label');
  const surfaceLabel = root.querySelector('#surface-label');
  const gripEl = root.querySelector('#grip-value');
  const toastEl = root.querySelector('#hud-toast');
  const creditsEl = root.querySelector('#credits-value');
  const garageCreditsEl = root.querySelector('#garage-credits-value');
  const garageActiveSummary = root.querySelector('#garage-active-summary');
  const garageCarsList = root.querySelector('#garage-cars-list');
  const garageUpgradesList = root.querySelector('#garage-upgrades-list');
  const garageModal = root.querySelector('#garage-modal');
  const garageBtn = root.querySelector('#garage-btn');
  const garageCloseBtn = root.querySelector('#garage-close-btn');
  const actionRefuelBtn = root.querySelector('#action-refuel-btn');
  const actionGarageBtn = root.querySelector('#action-garage-btn');
  const fsBtn = root.querySelector('#fullscreen-btn');
  const settingsBtn = root.querySelector('#settings-toggle-btn');
  const settingsPanel = root.querySelector('#settings-panel');
  const steerPad = root.querySelector('#touch-steer-pad');
  const pedalPad = root.querySelector('#touch-pedal-pad');
  const speedoCorner = root.querySelector('#hud-speedo-corner');
  const minimapCanvas = root.querySelector('#minimap-canvas');
  const minimapCtx = minimapCanvas.getContext('2d');
  const minimapBase = createMinimapBaseCanvas(minimapCanvas.width);

  const controlButtons = {
    left: root.querySelector('#btn-left'),
    right: root.querySelector('#btn-right'),
    gas: root.querySelector('#btn-gas'),
    brake: root.querySelector('#btn-brake'),
  };

  let toastTimer = 0;
  function showToast(msg, duration = 2.6) {
    toastEl.textContent = msg;
    toastEl.classList.add('visible');
    toastTimer = duration;
  }

  function renderGarage() {
    if (!garageStore) return;
    const gs = garageStore.state;
    const comp = garageStore.getComputedStats();
    garageCreditsEl.textContent = gs.credits.toLocaleString();
    creditsEl.textContent = gs.credits.toLocaleString();
    garageActiveSummary.textContent = `${comp.car.name} • ${comp.hp} HP • ${comp.topSpeedKmh} km/h • ${comp.tankCapacity} L`;

    // Vehicle cards
    garageCarsList.innerHTML = '';
    for (const c of CAR_CATALOG) {
      const owned = gs.ownedCars.includes(c.id);
      const active = gs.activeCarId === c.id;
      const hexColor = `#${c.color.toString(16).padStart(6, '0')}`;
      const accentHex = `#${c.caliperColor.toString(16).padStart(6, '0')}`;
      const card = document.createElement('div');
      card.className = `car-card${active ? ' active' : ''}`;
      card.innerHTML = `
        <div class="car-swatch" style="background:${hexColor}; border-color:${accentHex};"></div>
        <div class="car-info">
          <div class="car-name">${c.name}</div>
          <div class="car-tag">${c.tag}</div>
          <div class="car-specs">${c.baseHp} HP • ${c.topSpeedKmh} km/h • ${c.tankCapacity}L</div>
        </div>
        <button type="button" class="car-action-btn${active ? ' equipped' : ''}" data-car-id="${c.id}">
          ${active ? 'ACTIVE' : owned ? 'DRIVE' : `${c.price} CR`}
        </button>
      `;
      const btn = card.querySelector('.car-action-btn');
      btn.addEventListener('click', () => {
        if (onSelectOrBuyCar) {
          const res = onSelectOrBuyCar(c.id);
          if (res?.ok) {
            showToast(res.bought ? `PURCHASED ${c.name.toUpperCase()}` : `EQUIPPED ${c.name.toUpperCase()}`);
            renderGarage();
          } else if (res?.reason === 'credits') {
            showToast(`NEED ${c.price} CR — EXPLORE TO EARN!`);
          }
        }
      });
      garageCarsList.appendChild(card);
    }

    // Upgrade rows
    garageUpgradesList.innerHTML = '';
    for (const def of UPGRADE_DEFS) {
      const lvl = gs.upgrades[def.key] || 1;
      const maxed = lvl >= def.maxLevel;
      const cost = getUpgradeCost(def, lvl);
      const row = document.createElement('div');
      row.className = 'upgrade-row';
      let pips = '';
      for (let p = 1; p <= def.maxLevel; p++) {
        pips += `<span class="upg-pip${p <= lvl ? ' on' : ''}"></span>`;
      }
      row.innerHTML = `
        <div class="upg-meta">
          <div class="upg-title">${def.label} <span class="upg-lvl">LV ${lvl}/${def.maxLevel}</span></div>
          <div class="upg-desc">${def.desc}</div>
          <div class="upg-pips">${pips}</div>
        </div>
        <button type="button" class="upg-buy-btn"${maxed ? ' disabled' : ''}>
          ${maxed ? 'MAX' : `${cost} CR`}
        </button>
      `;
      const buyBtn = row.querySelector('.upg-buy-btn');
      if (!maxed) {
        buyBtn.addEventListener('click', () => {
          if (onBuyUpgrade) {
            const ok = onBuyUpgrade(def.key);
            if (ok) {
              showToast(`${def.label.toUpperCase()} → LV ${lvl + 1}`);
              renderGarage();
            } else {
              showToast(`NEED ${cost} CR FOR ${def.label.toUpperCase()}`);
            }
          }
        });
      }
      garageUpgradesList.appendChild(row);
    }
  }

  function openGarage() {
    clearTouches();
    renderGarage();
    garageModal.hidden = false;
  }

  function closeGarage() {
    garageModal.hidden = true;
  }

  root.querySelector('#camera-btn').addEventListener('click', () => onCycleCamera());
  root.querySelector('#reset-btn').addEventListener('click', () => onResetCar());
  garageBtn.addEventListener('click', openGarage);
  actionGarageBtn.addEventListener('click', openGarage);
  garageCloseBtn.addEventListener('click', closeGarage);
  actionRefuelBtn.addEventListener('click', () => {
    if (onRefuel) onRefuel();
  });
  fsBtn.addEventListener('click', () => {
    if (onToggleFullscreen) onToggleFullscreen();
  });

  settingsBtn.addEventListener('click', () => {
    const isOpen = settingsPanel.classList.toggle('open');
    settingsBtn.setAttribute('aria-expanded', String(isOpen));
  });

  // ---- Multi-touch pointer controller ----
  const activePointers = new Map();
  const touchState = { left: false, right: false, gas: false, brake: false };

  function emitTouchInput() {
    touchState.left = false;
    touchState.right = false;
    touchState.gas = false;
    touchState.brake = false;

    for (const ctrl of activePointers.values()) {
      if (ctrl in touchState) touchState[ctrl] = true;
    }

    for (const [name, btn] of Object.entries(controlButtons)) {
      btn.classList.toggle('active', touchState[name]);
    }

    const throttle = (touchState.gas ? 1 : 0) - (touchState.brake ? 1 : 0);
    const steer = (touchState.left ? 1 : 0) - (touchState.right ? 1 : 0);
    if (onInputChange) onInputChange({ throttle, steer });
  }

  function clearTouches() {
    if (activePointers.size === 0) return;
    activePointers.clear();
    emitTouchInput();
  }

  function resolveControlAtPoint(clientX, clientY, allowedSet) {
    const el = document.elementFromPoint(clientX, clientY);
    const btn = el?.closest?.('[data-control]');
    const ctrl = btn?.dataset?.control;
    return ctrl && allowedSet.has(ctrl) ? ctrl : null;
  }

  function bindPad(padEl, allowedControls) {
    const allowedSet = new Set(allowedControls);
    padEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const ctrl = resolveControlAtPoint(e.clientX, e.clientY, allowedSet);
      if (ctrl) {
        activePointers.set(e.pointerId, ctrl);
        try {
          padEl.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture errors
        }
        emitTouchInput();
      }
    });
    padEl.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      e.preventDefault();
      const ctrl = resolveControlAtPoint(e.clientX, e.clientY, allowedSet);
      if (ctrl) {
        if (activePointers.get(e.pointerId) !== ctrl) {
          activePointers.set(e.pointerId, ctrl);
          emitTouchInput();
        }
      } else {
        activePointers.delete(e.pointerId);
        emitTouchInput();
      }
    });
    const release = (e) => {
      if (activePointers.delete(e.pointerId)) {
        emitTouchInput();
      }
    };
    padEl.addEventListener('pointerup', release);
    padEl.addEventListener('pointercancel', release);
    padEl.addEventListener('lostpointercapture', release);
  }

  bindPad(steerPad, ['left', 'right']);
  bindPad(pedalPad, ['gas', 'brake']);

  window.addEventListener('blur', clearTouches);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTouches();
  });

  function syncMobileControlsVisibility() {
    const show = settings.ui.showMobileControls;
    steerPad.classList.toggle('controls-hidden', !show);
    pedalPad.classList.toggle('controls-hidden', !show);
    speedoCorner?.classList.toggle('controls-hidden-shift', !show);
    if (!show) clearTouches();
  }
  syncMobileControlsVisibility();

  // Quality toggles directly bound to src/settings.js
  const toggleGroups = [
    {
      title: 'Controls & Gameplay',
      items: [
        {
          label: 'Mobile Touch Controls',
          get: () => settings.ui.showMobileControls,
          set: (v) => {
            settings.ui.showMobileControls = v;
            syncMobileControlsVisibility();
          },
        },
        { label: 'Fuel Consumption', get: () => settings.gameplay.fuelEnabled, set: (v) => (settings.gameplay.fuelEnabled = v) },
      ],
    },
    {
      title: 'Lighting & Sky',
      items: [
        { label: 'Sun Light', get: () => settings.lights.sunEnabled, set: (v) => (settings.lights.sunEnabled = v) },
        { label: 'Headlights', get: () => settings.lights.headlightsEnabled, set: (v) => (settings.lights.headlightsEnabled = v) },
        { label: 'Shadows', get: () => settings.shadows.enabled, set: (v) => (settings.shadows.enabled = v) },
        { label: 'Soft Shadows', get: () => settings.shadows.softShadows, set: (v) => (settings.shadows.softShadows = v) },
        { label: 'HDRI Sunset', get: () => settings.sky.useHdri, set: (v) => (settings.sky.useHdri = v) },
        { label: 'IBL Reflections', get: () => settings.lights.environmentMap, set: (v) => (settings.lights.environmentMap = v) },
        { label: 'Distance Fog', get: () => settings.sky.fogEnabled, set: (v) => (settings.sky.fogEnabled = v) },
      ],
    },
    {
      title: 'World & Particles',
      items: [
        { label: 'Sakura Trees', get: () => settings.trees.enabled, set: (v) => (settings.trees.enabled = v) },
        { label: 'Blossom Canopy', get: () => settings.trees.blossomsEnabled, set: (v) => (settings.trees.blossomsEnabled = v) },
        { label: 'Rocks', get: () => settings.terrain.rocksEnabled, set: (v) => (settings.terrain.rocksEnabled = v) },
        { label: 'Mountains', get: () => settings.terrain.distantPeaksEnabled, set: (v) => (settings.terrain.distantPeaksEnabled = v) },
        { label: 'River Water', get: () => settings.river.enabled, set: (v) => (settings.river.enabled = v) },
        { label: 'Planar Reflections', get: () => settings.river.reflectionsEnabled, set: (v) => (settings.river.reflectionsEnabled = v) },
        { label: 'River Ripples', get: () => settings.river.animatedRipples, set: (v) => (settings.river.animatedRipples = v) },
        { label: 'Wet Banks/Rocks', get: () => settings.river.wetnessEnabled, set: (v) => (settings.river.wetnessEnabled = v) },
        { label: 'Snow Ruts (3D)', get: () => settings.terrain.snowRutsEnabled, set: (v) => (settings.terrain.snowRutsEnabled = v) },
        { label: 'Live Snow Tracks', get: () => settings.terrain.snowDeformationEnabled, set: (v) => (settings.terrain.snowDeformationEnabled = v) },
        { label: 'Snow Drifts', get: () => settings.terrain.snowDriftsEnabled, set: (v) => (settings.terrain.snowDriftsEnabled = v) },
        { label: 'Wheel Spray', get: () => settings.particles.wheelSprayEnabled, set: (v) => (settings.particles.wheelSprayEnabled = v) },
        { label: 'Falling Snow', get: () => settings.particles.fallingSnowEnabled, set: (v) => (settings.particles.fallingSnowEnabled = v) },
        { label: 'Wireframe', get: () => settings.terrain.wireframe, set: (v) => (settings.terrain.wireframe = v) },
      ],
    },
    {
      title: 'Vehicle',
      items: [
        { label: 'Off-Road Tyres', get: () => settings.car.offroadTires, set: (v) => (settings.car.offroadTires = v) },
        { label: 'Snow & Mud Layer', get: () => settings.car.snowMudLayer, set: (v) => (settings.car.snowMudLayer = v) },
        { label: 'Wet Water Band', get: () => settings.car.wetBandEnabled, set: (v) => (settings.car.wetBandEnabled = v) },
        { label: 'Number Plate', get: () => settings.car.licensePlate, set: (v) => (settings.car.licensePlate = v) },
      ],
    },
    {
      title: 'Post-Processing',
      items: [
        { label: 'Enabled', get: () => settings.postProcessing.enabled, set: (v) => (settings.postProcessing.enabled = v) },
        { label: 'SSAO', get: () => settings.postProcessing.ssaoEnabled, set: (v) => (settings.postProcessing.ssaoEnabled = v) },
        { label: 'Volumetric Beams', get: () => settings.postProcessing.volumetricEnabled, set: (v) => (settings.postProcessing.volumetricEnabled = v) },
        { label: 'Height Fog', get: () => settings.postProcessing.heightFogEnabled, set: (v) => (settings.postProcessing.heightFogEnabled = v) },
        { label: 'Motion Blur', get: () => settings.postProcessing.motionBlurEnabled, set: (v) => (settings.postProcessing.motionBlurEnabled = v) },
        { label: 'Bloom', get: () => settings.postProcessing.bloomEnabled, set: (v) => (settings.postProcessing.bloomEnabled = v) },
        { label: 'Color Grade', get: () => settings.postProcessing.colorGradeEnabled, set: (v) => (settings.postProcessing.colorGradeEnabled = v) },
        { label: 'Vignette', get: () => settings.postProcessing.vignetteEnabled, set: (v) => (settings.postProcessing.vignetteEnabled = v) },
        { label: 'ACES Tone Map', get: () => settings.renderer.toneMapping, set: (v) => (settings.renderer.toneMapping = v) },
      ],
    },
  ];

  const checkboxRefs = [];
  const presetBar = document.createElement('div');
  presetBar.className = 'settings-group';
  const presetTitle = document.createElement('div');
  presetTitle.className = 'settings-group-title';
  presetTitle.textContent = 'Quality Preset (90 FPS Target)';
  presetBar.appendChild(presetTitle);
  const presetRow = document.createElement('div');
  presetRow.className = 'preset-row';
  const presetBtns = [];
  for (const [id, label] of [
    ['performance', 'Max FPS'],
    ['balanced', 'Balanced'],
    ['high', 'High'],
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `preset-btn${settings.qualityPreset === id ? ' active' : ''}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      applyQualityPreset(id);
      for (const pb of presetBtns) pb.btn.classList.toggle('active', pb.id === id);
      for (const ref of checkboxRefs) ref.checkbox.checked = ref.item.get();
      onSettingsChanged();
    });
    presetRow.appendChild(b);
    presetBtns.push({ id, btn: b });
  }
  presetBar.appendChild(presetRow);
  settingsPanel.appendChild(presetBar);

  for (const grp of toggleGroups) {
    const groupEl = document.createElement('div');
    groupEl.className = 'settings-group';
    const titleEl = document.createElement('div');
    titleEl.className = 'settings-group-title';
    titleEl.textContent = grp.title;
    groupEl.appendChild(titleEl);

    for (const item of grp.items) {
      const label = document.createElement('label');
      label.className = 'settings-row';
      const span = document.createElement('span');
      span.textContent = item.label;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.get();
      checkbox.addEventListener('change', () => {
        item.set(checkbox.checked);
        onSettingsChanged();
      });
      checkboxRefs.push({ item, checkbox });
      label.appendChild(span);
      label.appendChild(checkbox);
      groupEl.appendChild(label);
    }
    settingsPanel.appendChild(groupEl);
  }

  let frameCount = 0;
  let fpsAccum = 0;
  let minimapTimer = 1.0; // draw immediately on frame 1

  return {
    setCameraLabel(label) {
      camLabelEl.textContent = label;
    },
    setFullscreenLabel(isFs) {
      fsBtn.textContent = isFs ? 'EXIT' : 'FS';
    },
    syncControlsVisibility: syncMobileControlsVisibility,
    clearTouches,
    showToast,
    openGarage,
    closeGarage,
    isGarageOpen() {
      return !garageModal.hidden;
    },
    update(dt, car, activeStore, activeZone) {
      if (settings.ui.showFps) {
        fpsChip.style.display = 'inline-flex';
        frameCount++;
        fpsAccum += dt;
        if (fpsAccum >= 0.25) {
          fpsEl.textContent = String(Math.round(frameCount / fpsAccum));
          frameCount = 0;
          fpsAccum = 0;
        }
      } else {
        fpsChip.style.display = 'none';
      }

      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0) {
          toastEl.classList.remove('visible');
        }
      }

      // Analog Racing Speedometer / Tachometer needle (-132° to +132°)
      const rpm = car.state.rpm || 820;
      const rpmNorm = Math.max(0, Math.min(1, rpm / 8000));
      const needleDeg = -132 + rpmNorm * 264;
      needleEl.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 80 80)`);
      rpmArcEl.setAttribute('stroke-dashoffset', String((312 * (1 - rpmNorm)).toFixed(1)));

      speedEl.textContent = String(Math.round(car.state.speedKmh));
      gearEl.textContent = String(car.state.gear);
      gearEl.dataset.gear = String(car.state.gear);

      // Fuel Gauge
      const ratio = Math.max(0, Math.min(1, car.state.fuelRatio ?? 1));
      fuelFillEl.style.width = `${(ratio * 100).toFixed(1)}%`;
      fuelRowEl.classList.toggle('low', ratio < 0.2);
      fuelLitresEl.textContent = car.state.fuelEmpty ? 'EMPTY' : `${Math.round(car.state.fuel)}L`;

      const store = activeStore || garageStore;
      if (store) {
        creditsEl.textContent = store.state.credits.toLocaleString();
        odoEl.textContent = `${store.state.odometerKm.toFixed(1)} km`;
      }

      // Biome & surface pill
      const surf = car.state.currentSurface;
      surfaceBadge.dataset.surface = surf.type;
      biomeLabel.textContent = BIOME_LABELS[surf.biome] || 'Alpine';
      surfaceLabel.textContent = surf.label;
      gripEl.textContent = `μ ${car.state.avgGrip.toFixed(2)}`;

      // Contextual landmark zone buttons
      if (activeZone?.type === 'fuel') {
        const missingL = Math.max(0, car.state.tankCapacity - car.state.fuel);
        const cost = Math.round(missingL * (settings.gameplay.refuelCostPerLitre || 1.5));
        actionRefuelBtn.hidden = false;
        actionRefuelBtn.textContent = missingL < 2 ? '⛽ TANK FULL' : `⛽ REFUEL (${cost} CR)`;
        actionGarageBtn.hidden = true;
      } else if (activeZone?.type === 'garage') {
        actionRefuelBtn.hidden = true;
        actionGarageBtn.hidden = false;
      } else {
        actionRefuelBtn.hidden = true;
        actionGarageBtn.hidden = true;
      }

      // Live circular minimap redraw (~15 Hz for smooth motion with low CPU cost)
      minimapTimer += dt;
      if (minimapTimer >= 0.066) {
        minimapTimer = 0;
        const mw = minimapCanvas.width;
        const mh = minimapCanvas.height;
        minimapCtx.clearRect(0, 0, mw, mh);
        minimapCtx.drawImage(minimapBase, 0, 0);

        const px = ((car.state.x / WORLD.width) + 0.5) * mw;
        const py = ((car.state.z / WORLD.length) + 0.5) * mh;
        minimapCtx.save();
        minimapCtx.translate(px, py);
        minimapCtx.rotate(-car.state.yaw);
        minimapCtx.fillStyle = '#0f172a';
        minimapCtx.beginPath();
        minimapCtx.moveTo(0, -10.5);
        minimapCtx.lineTo(7.5, 8);
        minimapCtx.lineTo(0, 4);
        minimapCtx.lineTo(-7.5, 8);
        minimapCtx.closePath();
        minimapCtx.fill();
        minimapCtx.fillStyle = '#f97316';
        minimapCtx.beginPath();
        minimapCtx.moveTo(0, -8);
        minimapCtx.lineTo(5, 5.5);
        minimapCtx.lineTo(0, 2.5);
        minimapCtx.lineTo(-5, 5.5);
        minimapCtx.closePath();
        minimapCtx.fill();
        minimapCtx.restore();
      }
    },
  };
}
