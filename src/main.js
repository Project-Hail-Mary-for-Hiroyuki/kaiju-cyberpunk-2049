import * as THREE from 'three';
import { createTextureLibrary } from './textures.js';
import { createEnvironmentAndGI } from './environment.js';
import { createCyberpunkCity } from './city.js';
import { createGodzilla } from './godzilla.js';
import { createKingGhidorah } from './ghidorah.js';
import { createCombatVFX } from './vfx.js';
import { createPostProcessing } from './postprocessing.js';
import { createSpinnerCockpit } from './cockpit.js';
import { createSpinnerFlight } from './flight.js';
import { createCinematicAudio } from './audio.js';

// =========================================================================
// RENDERER & CAMERA BOOTSTRAP
// =========================================================================
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020305);

// Near plane = 0.08 so the 1982 Spinner cockpit frame & windshield render razor-cleanly!
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 980);
scene.add(camera);

// =========================================================================
// BUILD 1982 BLADE RUNNER WORLD, KAIJU SPECTACLE, SPINNER COCKPIT & AUDIO
// =========================================================================
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const textures = createTextureLibrary(maxAniso);

const envGI = createEnvironmentAndGI(scene, renderer);
const city = createCyberpunkCity(textures);
scene.add(city.group);

const godzilla = createGodzilla(textures);
scene.add(godzilla.group);

const ghidorah = createKingGhidorah(textures);
scene.add(ghidorah.group);

const vfx = createCombatVFX(textures, city.burningSites);
scene.add(vfx.group);

const cockpit = createSpinnerCockpit(textures);
camera.add(cockpit.group);

const flight = createSpinnerFlight(camera, renderer.domElement);
const post = createPostProcessing(renderer, scene, camera);
const audio = createCinematicAudio();

// Optional Spinner Exterior Headlight (F key) for exploring dark building walls up close
const headlight = new THREE.SpotLight(0xffcf88, 0, 110, Math.PI * 0.22, 0.6, 1.5);
const headTarget = new THREE.Object3D();
scene.add(headlight, headTarget);
headlight.target = headTarget;
let headlightOn = false;

// =========================================================================
// MINIMAL UI CONTROLS & AUDIO AUTOPLAY UNLOCK
// =========================================================================
const uiEl = document.getElementById('cinema-ui');
const modeEl = document.getElementById('ui-flight-mode');
const soundBtn = document.getElementById('btn-sound');

function syncSoundButton() {
  if (!soundBtn) return;
  const isOn = audio.isUnlocked() && !audio.isMuted();
  soundBtn.textContent = isOn ? 'SOUND: ON [M]' : 'SOUND: OFF [M]';
  soundBtn.classList.toggle('active', isOn);
}

function unlockAudioOnGesture() {
  if (!audio.isUnlocked()) {
    audio.unlock();
    syncSoundButton();
  }
}

soundBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!audio.isUnlocked()) {
    audio.unlock();
    audio.setMuted(false);
  } else {
    audio.setMuted(!audio.isMuted());
  }
  syncSoundButton();
});

window.addEventListener('mousedown', unlockAudioOnGesture, { passive: true });
window.addEventListener('keydown', (e) => {
  unlockAudioOnGesture();
  const code = e.code;

  if (code === 'KeyC') {
    cockpit.setVisible(!cockpit.isVisible());
    // When cockpit is OFF, allow subtle screen-space rain lens; when ON, canopy glass handles raindrops!
    post.setRainEnabled(!cockpit.isVisible());
  } else if (code === 'KeyH') {
    uiEl?.classList.toggle('hidden');
  } else if (code === 'KeyM') {
    if (!audio.isUnlocked()) {
      audio.unlock();
      audio.setMuted(false);
    } else {
      audio.setMuted(!audio.isMuted());
    }
    syncSoundButton();
  } else if (code === 'KeyF') {
    headlightOn = !headlightOn;
    headlight.intensity = headlightOn ? 240 : 0;
  }
});

// Start with canopy glass raindrops active (no duplicate screen-space raindrops while inside cockpit)
post.setRainEnabled(false);

// =========================================================================
// AUTONOMOUS 22-SECOND KAIJU BATTLE SPECTACLE (BACKGROUND CINEMA LOOP)
// =========================================================================
const SPECTACLE_CYCLE = 22.0;
const CLASH_CENTER = new THREE.Vector3(5.5, 58.0, -90.0);

let lastRoarCycle = -1;
let lastShriekCycle = -1;
let lastClashBoomCycle = -1;

function evaluateKaijuSpectacle(t, spinnerPos) {
  const cycleIdx = Math.floor(t / SPECTACLE_CYCLE);
  const ct = ((t % SPECTACLE_CYCLE) + SPECTACLE_CYCLE) % SPECTACLE_CYCLE;

  let phase = 'roar';
  let chargeProgress = 0;
  let beamPower = 0;
  let roarAmount = 0;
  let godzillaGlow = 0.28;
  let ghidorahGlow = 0.34;
  let clashGlow = 0;

  if (ct < 5.0) {
    // Smoldering obsidian magma fissures & ferocious predatory roars
    phase = 'roar';
    roarAmount = Math.sin(THREE.MathUtils.smoothstep(ct, 0.6, 4.4) * Math.PI);
    godzillaGlow = 0.28 + roarAmount * 0.25;
    ghidorahGlow = 0.32 + roarAmount * 0.24;

    if (ct > 0.9 && lastRoarCycle !== cycleIdx) {
      lastRoarCycle = cycleIdx;
      const gDist = spinnerPos.distanceTo(godzilla.group.position);
      audio.triggerGodzillaRoar(gDist);
    }
  } else if (ct < 10.2) {
    // Sequential Cherenkov sword-fin charge-up & Ghidorah 3-mouth golden charging orbs
    phase = 'charge';
    chargeProgress = THREE.MathUtils.clamp((ct - 5.0) / 5.2, 0, 1);
    godzillaGlow = 0.32 + Math.pow(chargeProgress, 1.35) * 1.15;
    ghidorahGlow = 0.36 + Math.pow(chargeProgress, 1.3) * 1.1;

    if (ct > 6.2 && lastShriekCycle !== cycleIdx) {
      lastShriekCycle = cycleIdx;
      const kDist = spinnerPos.distanceTo(ghidorah.group.position);
      audio.triggerGhidorahShriek(kDist);
    }
  } else if (ct < 17.6) {
    // Colossal mid-air Cherenkov Atomic Breath vs Triple Golden Gravity Beams Clash!
    phase = 'clash';
    chargeProgress = 1.0;
    const rampIn = THREE.MathUtils.smoothstep(ct, 10.2, 10.8);
    const rampOut = 1.0 - THREE.MathUtils.smoothstep(ct, 16.9, 17.6);
    beamPower = rampIn * rampOut;
    clashGlow = beamPower;
    godzillaGlow = 0.45 + beamPower * 1.35;
    ghidorahGlow = 0.48 + beamPower * 1.38;

    if (ct > 10.35 && lastClashBoomCycle !== cycleIdx) {
      lastClashBoomCycle = cycleIdx;
      audio.triggerThunder(1.0);
    }
  } else {
    // Thermal venting & roaring recovery
    phase = 'recovery';
    const rec = (ct - 17.6) / 4.4;
    roarAmount = Math.sin(rec * Math.PI) * 0.82;
    godzillaGlow = THREE.MathUtils.lerp(0.85, 0.28, rec);
    ghidorahGlow = THREE.MathUtils.lerp(0.85, 0.34, rec);
  }

  return {
    phase,
    chargeProgress,
    beamPower,
    roarAmount,
    godzillaGlow,
    ghidorahGlow,
    clashGlow,
    godzillaSurge: beamPower * 0.35,
    ghidorahSurge: beamPower * 0.35,
    targetPos: CLASH_CENTER,
  };
}

// =========================================================================
// URL PARAMS FOR DETERMINISTIC SCENIC LOOK-DEV INSPECTION
// =========================================================================
const urlParams = new URLSearchParams(window.location.search);
let freezeTour = false;
let forcedSpectacleTime = null;

if (urlParams.has('tour')) {
  flight.jumpToTourPoint(urlParams.get('tour'));
  if (urlParams.get('freeze') === '1') freezeTour = true;
}
if (urlParams.has('phase')) {
  forcedSpectacleTime = Number(urlParams.get('phase'));
}
if (urlParams.get('cockpit') === '0') {
  cockpit.setVisible(false);
  post.setRainEnabled(true);
}
if (urlParams.get('hud') === '0') {
  uiEl?.classList.add('hidden');
}

window.__SPINNER__ = {
  jumpTo: (pt, freeze = false) => {
    freezeTour = freeze;
    flight.jumpToTourPoint(pt);
  },
  setCockpit: (on) => {
    cockpit.setVisible(on);
    post.setRainEnabled(!on);
  },
  setSpectacleTime: (sec) => {
    forcedSpectacleTime = sec;
  },
  getState: () => ({
    mode: flight.getMode(),
    cockpit: cockpit.isVisible(),
    audioUnlocked: audio.isUnlocked(),
    muted: audio.isMuted(),
  }),
};

// =========================================================================
// MAIN REAL-TIME RENDER LOOP
// =========================================================================
const _godzillaMouth = new THREE.Vector3();
const _godzillaDorsal = new THREE.Vector3();
const _ghidorahCore = new THREE.Vector3();
const _camDir = new THREE.Vector3();

let simTime = 2.0; // Start slightly into roaring standoff so spectacle feels immediately alive
let lastFrame = performance.now();
let firstFrameRendered = false;

function animate(now) {
  requestAnimationFrame(animate);

  const dt = THREE.MathUtils.clamp((now - lastFrame) / 1000, 0.0005, 0.05);
  lastFrame = now;
  simTime += dt;

  const specTime = forcedSpectacleTime !== null ? forcedSpectacleTime : simTime;

  // 1. Evaluate Autonomous Kaiju Spectacle
  const battleState = evaluateKaijuSpectacle(specTime, camera.position);

  // 2. Update Animated Kaiju & Retrieve World Emitter Positions
  godzilla.update(specTime, battleState);
  ghidorah.update(specTime, battleState);

  godzilla.getMouthWorldPos(_godzillaMouth);
  godzilla.getDorsalCorePos(_godzillaDorsal);
  const ghidorahMouths = ghidorah.getMouthWorldPositions();
  ghidorah.getCoreWorldPos(_ghidorahCore);

  // 3. Update Combat VFX (charge orbs, Cherenkov beam, triple gravity beams, clash vortex, smoke)
  const liveClashPos = vfx.update(specTime, battleState, _godzillaMouth, ghidorahMouths, dt);
  battleState.clashPos = liveClashPos;
  battleState.godzillaEmitPos = _godzillaDorsal;
  battleState.ghidorahEmitPos = _ghidorahCore;

  // 4. Update Spinner Autopilot / Free-Flight Camera
  const flightTelemetry = flight.update(simTime, dt, battleState, freezeTour);

  // 5. Update 1982 Spinner Cockpit Instruments, Chassis Inertia & Rain-on-Canopy Reflections
  cockpit.update(simTime, flightTelemetry, battleState);

  // Optional Exterior Headlight
  if (headlightOn) {
    camera.getWorldDirection(_camDir);
    headlight.position.copy(camera.position).add(new THREE.Vector3(0, -0.4, 0));
    headTarget.position.copy(headlight.position).addScaledVector(_camDir, 45);
  }

  // 6. Update Cyberpunk City, HDR GI Bounce Lights, Storm Clouds, Acid Rain & Searchlights
  city.update(simTime, battleState);
  envGI.update(simTime, battleState);

  // 7. Update Procedural 5-Track Web Audio Surround Soundscape
  const clashDist = camera.position.distanceTo(liveClashPos);
  audio.update(simTime, dt, {
    speed: flightTelemetry.speed,
    accel: flightTelemetry.accel,
    cockpitVisible: cockpit.isVisible(),
    clashGlow: battleState.clashGlow,
    clashDistance: clashDist,
  });

  // 8. 35mm Anamorphic Film Post-Processing
  post.update(simTime, dt, battleState);
  post.composer.render();

  if (!firstFrameRendered) {
    firstFrameRendered = true;
    document.getElementById('loading')?.classList.add('done');
  }

  // Update minimal flight mode badge
  if (modeEl) {
    modeEl.textContent = flightTelemetry.autoMode ? 'AUTO PILOT' : 'MANUAL FLIGHT';
    modeEl.classList.toggle('manual', !flightTelemetry.autoMode);
  }
}

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.resize(w, h);
});

requestAnimationFrame(animate);
