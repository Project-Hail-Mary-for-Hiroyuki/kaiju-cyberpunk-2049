import * as THREE from 'three';

/**
 * Interactive Kaiju Beam-Clash & Ground-Survival Game Engine
 * - Battle State Machine: charge -> clash <-> sweep -> victory / defeat
 * - Timing Ring Beam-Clash mechanics (Space / Left-Click just-timing push!)
 * - 3D Wet-Street Red Warning Laser & Holographic Danger Zone + Safe Cover Markers
 * - Score, Combo, Shield Integrity, Clear Time, Building Blasts & Victory Finisher
 */
export function createBattleGameplay(scene, audio, vfx, burningSites = []) {
  const hazardGroup = new THREE.Group();
  hazardGroup.visible = false;
  scene.add(hazardGroup);

  // =========================================================================
  // 1. 3D RED DANGER ZONE & WARNING LASER BEAMS ON WET STREET
  // =========================================================================
  // Central exposed boulevard zone: x in [-12.5, +12.5], z in [-52, +32] (length 84m, width 25m)
  const dangerUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
    uSweepZ: { value: -55 },
    uIsFiring: { value: 0 },
  };

  const dangerPlaneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: dangerUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSweepZ;
      uniform float uIsFiring;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        // Scrolling cyberpunk red hazard chevrons + pulsing scanlines
        float xNorm = abs(vUv.x - 0.5) * 2.0; // 0 center -> 1 edge
        float chev = sin((vWorldPos.z * 0.55 - abs(vWorldPos.x) * 0.45) - uTime * 8.5);
        float stripes = smoothstep(0.25, 0.72, chev);
        float border = smoothstep(0.84, 0.98, xNorm);
        float grid = smoothstep(0.92, 0.99, sin(vWorldPos.x * 1.6)) + smoothstep(0.92, 0.99, sin(vWorldPos.z * 0.8));

        float pulse = 0.68 + 0.32 * sin(uTime * 14.0);
        // Bright sweep front line as the golden ray approaches
        float sweepFront = exp(-pow(max(0.0001, abs(vWorldPos.z - uSweepZ) * 0.16), 1.5)) * uIsFiring;

        vec3 warnRed = vec3(1.65, 0.10, 0.08);
        vec3 hotGold = vec3(2.4, 1.15, 0.18);
        vec3 col = mix(warnRed, hotGold, clamp(sweepFront, 0.0, 1.0));

        float pattern = (0.14 + stripes * 0.24 + border * 0.72 + grid * 0.18 + sweepFront * 1.1) * pulse;
        float zFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        float alpha = clamp(pattern * uIntensity * zFade, 0.0, 0.92);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const dangerPlane = new THREE.Mesh(new THREE.PlaneGeometry(25.0, 84.0), dangerPlaneMat);
  dangerPlane.rotation.x = -Math.PI / 2;
  dangerPlane.position.set(0, 0.09, -10.0);
  hazardGroup.add(dangerPlane);

  // Two razor-sharp elevated red warning laser beams flanking the danger corridor (x = ±12.5)
  const laserMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 0.14, 0.12),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const laserGeo = new THREE.CylinderGeometry(0.06, 0.06, 84.0, 8);
  laserGeo.rotateX(Math.PI / 2);

  const leftLaser = new THREE.Mesh(laserGeo, laserMat);
  leftLaser.position.set(-12.5, 1.25, -10.0);
  const rightLaser = new THREE.Mesh(laserGeo, laserMat);
  rightLaser.position.set(12.5, 1.25, -10.0);
  const leftLaserLow = new THREE.Mesh(laserGeo, laserMat);
  leftLaserLow.position.set(-12.5, 0.22, -10.0);
  const rightLaserLow = new THREE.Mesh(laserGeo, laserMat);
  rightLaserLow.position.set(12.5, 0.22, -10.0);
  hazardGroup.add(leftLaser, rightLaser, leftLaserLow, rightLaserLow);

  // Safe Cover Zone Indicators (Right Under-Skyway & Left Building Alcove) in translucent cyan-green
  const safeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.12, 1.35, 0.85),
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const safeRight = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 44.0), safeMat);
  safeRight.rotation.x = -Math.PI / 2;
  safeRight.position.set(16.6, 0.1, 8.0);
  const safeLeft = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 44.0), safeMat);
  safeLeft.rotation.x = -Math.PI / 2;
  safeLeft.position.set(-16.2, 0.1, 8.0);
  hazardGroup.add(safeRight, safeLeft);

  // =========================================================================
  // 2. GAMEPLAY STATE
  // =========================================================================
  const TARGET_RING = 0.78;
  const PERFECT_WIN = 0.072;
  const GOOD_WIN = 0.155;

  const state = {
    phase: 'charge',         // 'charge' | 'clash' | 'sweep' | 'victory' | 'defeat'
    phaseTimer: 0,
    matchTime: 0,
    clashBalance: 0.46,      // 0 = Godzilla defeated, 0.5 = center, 1.0 = King Ghidorah defeated!
    shield: 100,
    maxShield: 100,
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfects: 0,
    goods: 0,
    misses: 0,
    hazardsEvaded: 0,
    wavesCompleted: 0,

    // Timing ring state
    ringActive: false,
    ringProgress: 0,         // 0 -> 1.0 (target at 0.78)
    ringDuration: 1.65,
    ringCooldown: 0.55,
    ringJudged: false,

    // Visual punch feedback timers
    godzillaSurge: 0,
    ghidorahSurge: 0,
    damageFlash: 0,
    perfectFlash: 0,
    extraShake: 0,

    // Ground Sweep Hazard state
    sweepStage: 'none',      // 'telegraph' | 'firing' | 'none'
    sweepTimer: 0,
    sweepZ: -55,
    sweepHitApplied: false,
    playerInSafeCover: false,
    playerInDangerZone: false,

    // Victory / Defeat timer
    endTimer: 0,
    ghidorahRetreat: 0,      // 0..1 ascending retreat animation on victory
    resultShown: false,

    // Last feedback popup message
    feedbackText: '',
    feedbackGrade: '',       // 'perfect' | 'good' | 'miss' | 'evade' | 'hit'
    feedbackTimer: 0,
  };

  const _clashPos = new THREE.Vector3(5.5, 58.0, -90.0);
  const _godzillaSide = new THREE.Vector3(-12.0, 56.0, -78.0);
  const _ghidorahSide = new THREE.Vector3(24.0, 62.0, -98.0);
  const _sweepTarget = new THREE.Vector3(0, 0.35, -52);

  function setFeedback(text, grade, dur = 1.15) {
    state.feedbackText = text;
    state.feedbackGrade = grade;
    state.feedbackTimer = dur;
  }

  function resetBattle() {
    state.phase = 'charge';
    state.phaseTimer = 0;
    state.matchTime = 0;
    state.clashBalance = 0.46;
    state.shield = 100;
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.perfects = 0;
    state.goods = 0;
    state.misses = 0;
    state.hazardsEvaded = 0;
    state.wavesCompleted = 0;

    state.ringActive = false;
    state.ringProgress = 0;
    state.ringDuration = 1.65;
    state.ringCooldown = 0.65;
    state.ringJudged = false;

    state.godzillaSurge = 0;
    state.ghidorahSurge = 0;
    state.damageFlash = 0;
    state.perfectFlash = 0;
    state.extraShake = 0;

    state.sweepStage = 'none';
    state.sweepTimer = 0;
    state.sweepZ = -55;
    state.sweepHitApplied = false;
    state.playerInSafeCover = false;
    state.playerInDangerZone = false;

    state.endTimer = 0;
    state.ghidorahRetreat = 0;
    state.resultShown = false;
    state.feedbackText = '';
    state.feedbackTimer = 0;
    hazardGroup.visible = false;
  }

  function triggerBuildingExplosion() {
    if (burningSites.length > 0) {
      const site = burningSites[Math.floor(Math.random() * burningSites.length)];
      vfx.triggerExplosion(site, 28, 'pushback');
    } else {
      vfx.triggerExplosion(new THREE.Vector3(-28, 22, -62), 28, 'pushback');
    }
    audio.playExplosion(0.95);
  }

  function triggerVictory() {
    if (state.phase === 'victory') return;
    state.phase = 'victory';
    state.phaseTimer = 0;
    state.endTimer = 0;
    state.clashBalance = 1.0;
    state.ringActive = false;
    hazardGroup.visible = false;
    state.score += 5000 + Math.round(state.shield * 30);
    state.godzillaSurge = 1.4;
    state.extraShake = 1.8;

    // Massive Finisher Explosion right on King Ghidorah!
    vfx.triggerExplosion(new THREE.Vector3(26, 60, -98), 58, 'finisher');
    setTimeout(() => {
      if (state.phase === 'victory') {
        vfx.triggerExplosion(new THREE.Vector3(18, 72, -96), 44, 'finisher');
      }
    }, 450);
    audio.playVictoryRoar();
    setFeedback('TITAN FINISHER // GHIDORAH REPELLED!', 'perfect', 2.4);
  }

  function triggerDefeat() {
    if (state.phase === 'defeat') return;
    state.phase = 'defeat';
    state.phaseTimer = 0;
    state.endTimer = 0;
    state.ringActive = false;
    hazardGroup.visible = false;
    state.extraShake = 1.5;
    state.damageFlash = 1.0;
    triggerBuildingExplosion();
    setFeedback('SECTOR BREACHED // SHIELD CRITICAL', 'miss', 2.4);
  }

  function applyMiss(reason = 'MISS') {
    state.misses++;
    state.combo = 0;
    state.clashBalance = Math.max(0.0, state.clashBalance - 0.115);
    state.ghidorahSurge = 1.0;
    state.shield = Math.max(0, state.shield - 16);
    state.damageFlash = 0.85;
    state.extraShake = 1.0;
    audio.playTimingHit('miss');
    triggerBuildingExplosion();
    setFeedback(`${reason} // SHIELD -16%`, 'miss', 1.2);

    if (state.shield <= 0 || state.clashBalance <= 0.01) {
      triggerDefeat();
    }
  }

  function startSweepHazard() {
    state.phase = 'sweep';
    state.phaseTimer = 0;
    state.ringActive = false;
    state.sweepStage = 'telegraph';
    state.sweepTimer = 0;
    state.sweepZ = -55;
    state.sweepHitApplied = false;
    hazardGroup.visible = true;
    audio.playWarningKlaxon();
  }

  /**
   * Player Timing Input Handler (Spacebar or Left-Click during CLASH!)
   */
  function handleTimingInput() {
    audio.unlock();
    if (state.phase === 'charge') {
      // Allow impatient players to fast-forward charge slightly or keep tension
      if (state.phaseTimer > 1.2) {
        state.phaseTimer = Math.max(state.phaseTimer, 3.2);
      }
      return null;
    }
    if (state.phase !== 'clash' || !state.ringActive || state.ringJudged) {
      return null;
    }

    state.ringJudged = true;
    state.ringActive = false;
    state.wavesCompleted++;
    const diff = Math.abs(state.ringProgress - TARGET_RING);

    let grade = 'miss';
    if (diff <= PERFECT_WIN) {
      grade = 'perfect';
      state.perfects++;
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      const comboBonus = Math.min(0.045, (state.combo - 1) * 0.008);
      state.clashBalance = Math.min(1.0, state.clashBalance + 0.14 + comboBonus);
      const pts = 1000 * Math.min(5, state.combo);
      state.score += pts;
      state.godzillaSurge = 1.15;
      state.perfectFlash = 0.78;
      state.extraShake = 0.75;
      audio.playTimingHit('perfect');
      setFeedback(`PERFECT SYNCHRO! +${pts}`, 'perfect', 1.15);
    } else if (diff <= GOOD_WIN) {
      grade = 'good';
      state.goods++;
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.clashBalance = Math.min(1.0, state.clashBalance + 0.08);
      const pts = 500 * Math.min(4, state.combo);
      state.score += pts;
      state.godzillaSurge = 0.72;
      state.perfectFlash = 0.35;
      state.extraShake = 0.45;
      audio.playTimingHit('good');
      setFeedback(`GOOD PUSH! +${pts}`, 'good', 1.0);
    } else {
      grade = 'miss';
      applyMiss(state.ringProgress < TARGET_RING ? 'TOO EARLY' : 'TOO LATE');
    }

    // Victory check!
    if (state.clashBalance >= 0.99 && state.phase === 'clash') {
      triggerVictory();
      return grade;
    }

    // Trigger street-sweeping ground hazard every 3 timing waves (while match is active)
    if (state.phase === 'clash' && state.wavesCompleted > 0 && state.wavesCompleted % 3 === 0) {
      state.ringCooldown = 0.85;
      setTimeout(() => {
        if (state.phase === 'clash') startSweepHazard();
      }, 650);
    } else {
      // Slightly faster cadence at higher combos for exhilarating escalation!
      state.ringDuration = Math.max(1.25, 1.65 - state.combo * 0.045);
      state.ringCooldown = 0.55;
    }

    return grade;
  }

  /**
   * Main per-frame Gameplay Update
   * Returns a full `battleState` object compatible with godzilla, ghidorah, vfx, city, envGI, postprocessing.
   */
  function update(simTime, dt, playerWorldPos, isFpsMode) {
    state.phaseTimer += dt;
    if (state.phase === 'charge' || state.phase === 'clash' || state.phase === 'sweep') {
      state.matchTime += dt;
    }

    // Decay transient visual punch meters
    state.godzillaSurge = Math.max(0, state.godzillaSurge - dt * 1.45);
    state.ghidorahSurge = Math.max(0, state.ghidorahSurge - dt * 1.45);
    state.damageFlash = Math.max(0, state.damageFlash - dt * 1.85);
    state.perfectFlash = Math.max(0, state.perfectFlash - dt * 2.1);
    state.extraShake = Math.max(0, state.extraShake - dt * 1.9);
    if (state.feedbackTimer > 0) state.feedbackTimer = Math.max(0, state.feedbackTimer - dt);

    // Check player cover status on the street
    // Safe cover: Right under-skyway (x >= 12.6) OR Left building arcade (x <= -12.6)
    const px = playerWorldPos ? playerWorldPos.x : 0;
    const py = playerWorldPos ? playerWorldPos.y : 1.75;
    const pz = playerWorldPos ? playerWorldPos.z : 22;
    const inStreetDanger = Math.abs(px) < 12.5 && pz > -52 && pz < 32 && py < 12;
    state.playerInDangerZone = state.phase === 'sweep' && inStreetDanger;
    state.playerInSafeCover = state.phase === 'sweep' && !inStreetDanger;

    let chargeProgress = 0;
    let beamPower = 0;
    let roarAmount = 0;
    let godzillaGlow = 0.3;
    let ghidorahGlow = 0.35;
    let clashGlow = 0;
    let sweepBeamActive = false;

    // -----------------------------------------------------------------------
    // PHASE LOGIC
    // -----------------------------------------------------------------------
    if (state.phase === 'charge') {
      const CHARGE_DUR = 3.8;
      chargeProgress = THREE.MathUtils.clamp(state.phaseTimer / CHARGE_DUR, 0, 1);
      godzillaGlow = 0.32 + Math.pow(chargeProgress, 1.35) * 1.15;
      ghidorahGlow = 0.36 + Math.pow(chargeProgress, 1.3) * 1.1;

      if (state.phaseTimer >= CHARGE_DUR) {
        state.phase = 'clash';
        state.phaseTimer = 0;
        state.ringCooldown = 0.5;
        state.ringActive = false;
        state.extraShake = 0.85;
        audio.playExplosion(0.75);
        setFeedback('BEAM CLASH! PRESS [SPACE] ON RING!', 'perfect', 1.8);
      }
    } else if (state.phase === 'clash') {
      chargeProgress = 1.0;
      const rampIn = THREE.MathUtils.smoothstep(state.phaseTimer, 0.0, 0.45);
      beamPower = rampIn;
      clashGlow = rampIn;
      godzillaGlow = 0.55 + beamPower * (1.25 + state.godzillaSurge * 0.45);
      ghidorahGlow = 0.55 + beamPower * (1.30 + state.ghidorahSurge * 0.45);

      // Gentle Ghidorah pushback pressure during beam struggle
      state.clashBalance = Math.max(0.0, state.clashBalance - dt * 0.022);
      if (state.clashBalance <= 0.01) {
        triggerDefeat();
      }

      // Timing Ring Spawner & Contraction
      if (!state.ringActive) {
        state.ringCooldown -= dt;
        if (state.ringCooldown <= 0) {
          state.ringActive = true;
          state.ringProgress = 0;
          state.ringJudged = false;
        }
      } else {
        state.ringProgress += dt / state.ringDuration;
        // Expired past target window without input -> auto MISS!
        if (state.ringProgress >= 0.96 && !state.ringJudged) {
          state.ringJudged = true;
          state.ringActive = false;
          state.wavesCompleted++;
          applyMiss('TIMING MISSED');
          state.ringCooldown = 0.65;
        }
      }
    } else if (state.phase === 'sweep') {
      chargeProgress = 0.9;
      beamPower = 0.28; // Reduced mid-air clash while Ghidorah sweeps the street!
      clashGlow = 0.0;
      godzillaGlow = 0.72;
      ghidorahGlow = 1.45;
      hazardGroup.visible = true;
      state.sweepTimer += dt;

      const TELEGRAPH_DUR = 2.6;
      const FIRE_DUR = 1.65;

      if (state.sweepStage === 'telegraph') {
        const t = Math.min(1, state.sweepTimer / TELEGRAPH_DUR);
        dangerUniforms.uTime.value = simTime;
        dangerUniforms.uIntensity.value = 0.55 + t * 0.45;
        dangerUniforms.uIsFiring.value = 0.0;
        dangerUniforms.uSweepZ.value = -55;
        laserMat.opacity = 0.55 + 0.4 * Math.sin(simTime * 22.0);
        safeMat.opacity = 0.22 + 0.14 * Math.sin(simTime * 8.0);

        if (state.sweepTimer >= TELEGRAPH_DUR) {
          state.sweepStage = 'firing';
          state.sweepTimer = 0;
          audio.playExplosion(1.1);
          state.extraShake = 1.1;
        }
      } else if (state.sweepStage === 'firing') {
        const f = Math.min(1, state.sweepTimer / FIRE_DUR);
        sweepBeamActive = true;
        state.sweepZ = THREE.MathUtils.lerp(-52, 30, f);
        // Sweeping slightly across the central lanes as it rockets forward down the wet street!
        const sweepX = Math.sin(f * Math.PI * 2.5) * 6.5;
        _sweepTarget.set(sweepX, 0.35, state.sweepZ);

        dangerUniforms.uTime.value = simTime;
        dangerUniforms.uIntensity.value = 1.0 - f * 0.35;
        dangerUniforms.uIsFiring.value = 1.0;
        dangerUniforms.uSweepZ.value = state.sweepZ;
        state.extraShake = Math.max(state.extraShake, 0.72);

        // Hit / Evade evaluation right as the golden beam sweeps past player Z!
        if (!state.sweepHitApplied && state.sweepZ >= Math.min(26, pz - 1.0)) {
          state.sweepHitApplied = true;
          if (inStreetDanger) {
            state.shield = Math.max(0, state.shield - 24);
            state.combo = 0;
            state.damageFlash = 1.0;
            state.extraShake = 1.4;
            vfx.triggerExplosion(new THREE.Vector3(px * 0.5, 2.5, pz - 4), 22, 'pushback');
            audio.playExplosion(1.3);
            setFeedback('DIRECT HIT! SHIELD -24%', 'miss', 1.6);
            if (state.shield <= 0) {
              triggerDefeat();
            }
          } else {
            state.hazardsEvaded++;
            state.score += 750;
            state.perfectFlash = 0.55;
            audio.playTimingHit('good');
            setFeedback('COVER EVADED! +750', 'evade', 1.5);
          }
        }

        if (state.sweepTimer >= FIRE_DUR && state.phase === 'sweep') {
          hazardGroup.visible = false;
          state.sweepStage = 'none';
          state.phase = 'clash';
          state.phaseTimer = 0.5;
          state.ringCooldown = 0.65;
          state.ringActive = false;
        }
      }
    } else if (state.phase === 'victory') {
      state.endTimer += dt;
      // Finisher beam blasts straight through Ghidorah for first 1.1s, then triumphant roar!
      const blastFade = 1.0 - THREE.MathUtils.smoothstep(state.endTimer, 0.4, 1.35);
      beamPower = blastFade;
      clashGlow = blastFade * 0.9;
      roarAmount = THREE.MathUtils.smoothstep(state.endTimer, 0.8, 1.8);
      godzillaGlow = 0.75 + roarAmount * 0.95;
      ghidorahGlow = Math.max(0.05, 1.1 * blastFade);
      state.ghidorahRetreat = THREE.MathUtils.smoothstep(state.endTimer, 0.5, 4.2);
      if (state.endTimer >= 1.2) state.resultShown = true;
    } else if (state.phase === 'defeat') {
      state.endTimer += dt;
      beamPower = 0.25;
      clashGlow = 0.2;
      godzillaGlow = 0.2;
      ghidorahGlow = 1.4;
      roarAmount = 0.5;
      if (state.endTimer >= 0.9) state.resultShown = true;
    }

    // Dynamic Mid-Air Clash Position moves physically between Godzilla and King Ghidorah based on clashBalance!
    _clashPos.lerpVectors(_godzillaSide, _ghidorahSide, THREE.MathUtils.clamp(state.clashBalance, 0.05, 0.98));

    // Update continuous Web Audio synths
    audio.updateContinuous(state.phase, chargeProgress, beamPower, state.clashBalance);

    return {
      phase: state.phase === 'sweep' ? 'clash' : state.phase,
      gamePhase: state.phase,
      chargeProgress,
      beamPower,
      roarAmount,
      godzillaGlow,
      ghidorahGlow,
      clashGlow,
      godzillaSurge: state.godzillaSurge,
      ghidorahSurge: state.ghidorahSurge,
      clashBalance: state.clashBalance,
      ghidorahRetreat: state.ghidorahRetreat,
      sweepBeamActive,
      sweepBeamTarget: sweepBeamActive ? _sweepTarget : null,
      targetPos: _clashPos,
      extraShake: state.extraShake,
    };
  }

  // Debug / Automated verification helpers
  function forceMode(mode) {
    resetBattle();
    if (mode === 'charge') {
      state.phase = 'charge';
      state.phaseTimer = 2.6;
    } else if (mode === 'clash') {
      state.phase = 'clash';
      state.phaseTimer = 1.2;
      state.clashBalance = 0.52;
      state.ringActive = true;
      state.ringProgress = 0.64; // Ring visible approaching target!
      state.ringJudged = false;
    } else if (mode === 'sweep') {
      startSweepHazard();
      state.sweepStage = 'firing';
      state.sweepTimer = 0.65;
      state.sweepZ = -18;
    } else if (mode === 'sweep-warn') {
      startSweepHazard();
      state.sweepStage = 'telegraph';
      state.sweepTimer = 1.2;
    } else if (mode === 'victory') {
      state.score = 9750;
      state.maxCombo = 7;
      state.perfects = 6;
      state.goods = 2;
      state.hazardsEvaded = 2;
      state.matchTime = 28.4;
      triggerVictory();
      state.endTimer = 1.6;
      state.resultShown = true;
    }
  }

  return {
    state,
    update,
    handleTimingInput,
    resetBattle,
    startSweepHazard,
    triggerVictory,
    forceMode,
  };
}
