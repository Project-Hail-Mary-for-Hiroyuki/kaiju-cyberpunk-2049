import * as THREE from 'three';

/**
 * Spinner Aerial Tour & Seamless Free-Flight Controller
 * - Default: Smooth 64s closed CatmullRomCurve3 cinematic tour weaving through:
 *     1) Wet neon-amber canyon boulevard (low street skim looking up at titans)
 *     2) Giant smog-veiled video billboard ("強力わかもと" / Tyrell wall projection) close flyby
 *     3) Dramatic close pass between Obsidian Godzilla -0.0 & Antique-Bronze King Ghidorah
 *     4) High-altitude Tyrell Pyramid & megastructure overlook
 * - Seamless Manual Flight: WASD (thrust/strafe), Space (ascend), Shift (descend),
 *   Mouse Drag / PointerLock (free look), with inertial damping, banking roll, and soft
 *   building / ground / kaiju collision avoidance!
 * - Press R or wait 18s idle to glide smoothly back onto Autopilot!
 */
export function createSpinnerFlight(camera, domElement) {
  // Art-directed closed 3D cinematic flight spline (every waypoint verified clear of towers & kaiju!)
  // Key landmarks:
  //   - Street canyon corridor: x in [-14, +14], z in [+34, -36]
  //   - Giant Wall Projection Billboard ("強力わかもと"): (-22.6, 26.5, -22) facing +X
  //   - Godzilla (-0.0): (-25, 0..74, -86)
  //   - King Ghidorah: (27, 46..105, -98)
  //   - Arch Gantry: z = +13, y = 12.8..14.4 (we glide cleanly underneath at y = 6.2 or above at y = 26!)
  // Art-directed closed 68s cinematic tour weaving through ALL 4 Blade Runner reference compositions:
  //   Stage 1 (yatai):     Low street skim right past the steaming White Dragon Udon/Soba Noodle Bar & umbrella patrons!
  //   Stage 2 (cables):    Pulling up through the criss-crossing overhead cable web past the giant YUKON vertical bulb sign & teal searchlights!
  //   Stage 3 (billboard): Banking smoothly between the blue PAN AM tower & massive Geisha Video Billboard alongside flying Spinners!
  //   Stage 4 (clash/over):Soaring into Obsidian Godzilla -0.0 vs Antique-Bronze King Ghidorah's beam clash & high Tyrell Pyramid overlook!
  const pathPoints = [
    new THREE.Vector3(-4.2, 4.2, 23.0),    // 0: Low street skim approaching the steaming White Dragon Noodle Bar
    new THREE.Vector3(-4.8, 4.0, 11.5),    // 1: Hovering right alongside noodle bar counter, bottles, steam & umbrellas!
    new THREE.Vector3(-2.0, 6.2, 0.5),     // 2: Gliding out beneath the overhead web of cables looking up at YUKON & searchlights
    new THREE.Vector3(-4.0, 22.0, -14.0),  // 3: Climbing smoothly through misty teal cables past YUKON marquee
    new THREE.Vector3(-6.0, 38.0, -24.0),  // 4: Banking right between PAN AM blue neon & colossal Geisha Video Billboard!
    new THREE.Vector3(-2.5, 48.0, -48.0),  // 5: Entering titan battle plaza — Godzilla & Ghidorah clashing dead ahead!
    new THREE.Vector3(10.0, 56.0, -54.0),  // 6: Sweeping close past the Cherenkov vs Golden Gravity Beam Clash!
    new THREE.Vector3(16.0, 74.0, -34.0),  // 7: Climbing past Ghidorah's smoked-bronze wings & searchlights
    new THREE.Vector3(-6.0, 118.0, 16.0),  // 8: High-altitude Tyrell Pyramid & megastructure overlook
    new THREE.Vector3(-10.0, 68.0, 34.0),  // 9: Sweeping descent down the misty teal canyon
    new THREE.Vector3(-6.5, 18.0, 34.0),   // 10: Descending smoothly back toward the steaming noodle bar street
  ];

  // Paired scenic look-at targets crafting each iconic Blade Runner film frame!
  const lookPoints = [
    new THREE.Vector3(-12.2, 2.5, 11.5),   // 0: Glancing directly into the steaming White Dragon Noodle Bar!
    new THREE.Vector3(-12.5, 2.4, 9.5),    // 1: Intimate street view of noodle bar counter, bottles, lanterns & umbrellas
    new THREE.Vector3(12.0, 30.0, -14.0),  // 2: Looking up through criss-crossing cables at YUKON bulb sign & teal sky!
    new THREE.Vector3(18.0, 38.0, -28.0),  // 3: Sweeping across the canyon toward the giant Geisha Billboard & PAN AM
    new THREE.Vector3(18.0, 42.0, -32.0),  // 4: Iconic Image #1 composition — Geisha Billboard, flying Spinner & dark skyline!
    new THREE.Vector3(1.0, 54.0, -92.0),   // 5: Framing Godzilla -0.0 & King Ghidorah's colossal clash!
    new THREE.Vector3(-10.0, 54.0, -88.0), // 6: Close dramatic pass of Godzilla's obsidian magma armor & dorsal fins
    new THREE.Vector3(18.0, 62.0, -96.0),  // 7: Framing Antique-Bronze Ghidorah & Tyrell Pyramid
    new THREE.Vector3(1.0, 36.0, -92.0),   // 8: Sweeping high-altitude aerial overview of the megalopolis
    new THREE.Vector3(0.0, 28.0, -78.0),   // 9: Descending overview down the glowing canyon
    new THREE.Vector3(-8.0, 10.0, 8.0),    // 10: Re-aligning with the glowing noodle bar alley
  ];

  const posCurve = new THREE.CatmullRomCurve3(pathPoints, true, 'catmullrom', 0.5);
  const lookCurve = new THREE.CatmullRomCurve3(lookPoints, true, 'catmullrom', 0.5);

  const TOUR_DURATION = 68.0; // seconds per full scenic loop
  let tourT = 0.015;          // Start gliding smoothly past the steaming White Dragon Noodle Bar!
  let mode = 'auto';          // 'auto' | 'manual'
  let idleTimer = 0;

  // Manual flight physics state
  const position = posCurve.getPointAt(tourT).clone();
  const velocity = new THREE.Vector3();
  const prevPos = position.clone();
  let yaw = 0;
  let pitch = 0.25;
  let roll = 0;
  let prevPitch = pitch;
  let currentSpeed = 12;
  let prevSpeed = 12;
  let currentAccel = 0;

  const keys = {};
  let isDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  const _autoPos = new THREE.Vector3();
  const _autoNext = new THREE.Vector3();
  const _autoLook = new THREE.Vector3();
  const _velDir = new THREE.Vector3();
  const _nextDir = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _targetQuat = new THREE.Quaternion();
  const _lookMat = new THREE.Matrix4();
  const _smoothQuat = new THREE.Quaternion();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Initialize smooth camera quaternion cleanly
  posCurve.getPointAt(tourT, _autoPos);
  lookCurve.getPointAt(tourT, _autoLook);
  _lookMat.lookAt(_autoPos, _autoLook, _up);
  _smoothQuat.setFromRotationMatrix(_lookMat);

  function enterManual() {
    if (mode === 'manual') return;
    mode = 'manual';
    idleTimer = 0;
    // Extract exact current yaw & pitch from live camera quaternion so transition has ZERO snap!
    _euler.setFromQuaternion(camera.quaternion, 'YXZ');
    yaw = _euler.y;
    pitch = THREE.MathUtils.clamp(_euler.x, -1.15, 1.15);
  }

  function returnToAuto() {
    if (mode === 'auto') return;
    mode = 'auto';
    idleTimer = 0;
    // Find nearest point on spline so autopilot resumes smoothly from nearby!
    let bestT = tourT;
    let bestDist = Infinity;
    const samples = 64;
    for (let i = 0; i < samples; i++) {
      const t = i / samples;
      posCurve.getPointAt(t, _autoPos);
      const d = _autoPos.distanceToSquared(position);
      if (d < bestDist) {
        bestDist = d;
        bestT = t;
      }
    }
    tourT = bestT;
    velocity.set(0, 0, 0);
  }

  // Named scenic tour bookmarks (for instant URL inspection & testing)
  const TOUR_BOOKMARKS = {
    yatai: 0.075,
    street: 0.03,
    cables: 0.185,
    billboard: 0.355,
    clash: 0.465,
    ghidorah: 0.62,
    overview: 0.74,
    rear: 'rear',
  };

  function jumpToTourPoint(nameOrT) {
    if (nameOrT === 'rear') {
      // Stationary hover looking directly backward (+Z) to inspect the southern skyline!
      mode = 'manual';
      idleTimer = 0;
      position.set(0.0, 22.0, 24.0);
      velocity.set(0, 0, 0);
      yaw = Math.PI; // Facing directly +Z (opposite to Godzilla!)
      pitch = 0.08;
      roll = 0;
      _euler.set(pitch, yaw, roll, 'YXZ');
      _smoothQuat.setFromEuler(_euler);
      camera.position.copy(position);
      camera.quaternion.copy(_smoothQuat);
      prevPos.copy(position);
      return;
    }
    if (nameOrT === 'spinner' || nameOrT === 'shanghai') {
      mode = 'manual';
      idleTimer = 0;
      velocity.set(0, 0, 0);
      const target = nameOrT === 'spinner'
        ? new THREE.Vector3(5.2, 0.95, 9.5)
        : new THREE.Vector3(-4.0, 16.5, -26.0);
      if (nameOrT === 'spinner') {
        // Front-left 3/4 hero close-up showing Spinner nose air ducts, stacked headlights, slate-teal riveted hull & amber canopy!
        position.set(1.4, 2.1, 4.2);
      } else {
        position.set(2.5, 9.5, 29.0);
      }
      _lookMat.lookAt(position, target, _up);
      _smoothQuat.setFromRotationMatrix(_lookMat);
      _euler.setFromQuaternion(_smoothQuat, 'YXZ');
      yaw = _euler.y;
      pitch = _euler.x;
      roll = 0;
      camera.position.copy(position);
      camera.quaternion.copy(_smoothQuat);
      prevPos.copy(position);
      return;
    }
    mode = 'auto';
    idleTimer = 0;
    tourT = typeof nameOrT === 'string' && nameOrT in TOUR_BOOKMARKS
      ? TOUR_BOOKMARKS[nameOrT]
      : THREE.MathUtils.clamp(Number(nameOrT) || 0, 0, 0.999);
    posCurve.getPointAt(tourT, position);
    lookCurve.getPointAt(tourT, _autoLook);
    _lookMat.lookAt(position, _autoLook, _up);
    _smoothQuat.setFromRotationMatrix(_lookMat);
    camera.position.copy(position);
    camera.quaternion.copy(_smoothQuat);
    prevPos.copy(position);
    roll = 0;
  }

  // Event listeners for seamless manual flight takeover
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (
      e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' ||
      e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
      e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight'
    ) {
      if (e.code === 'Space') e.preventDefault();
      enterManual();
      idleTimer = 0;
    } else if (e.code === 'KeyP') {
      // Hover-in-place toggle so user can stop camera movement & pan 360° freely!
      if (mode === 'auto') {
        enterManual();
        velocity.set(0, 0, 0);
      } else {
        returnToAuto();
      }
    } else if (e.code === 'KeyR') {
      returnToAuto();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  domElement.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  domElement.addEventListener('dblclick', () => {
    enterManual();
    domElement.requestPointerLock?.();
  });

  window.addEventListener('mouseup', () => {
    isDragging = false;
  });

  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === domElement) {
      enterManual();
      idleTimer = 0;
      yaw -= e.movementX * 0.0022;
      pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.12, 1.12);
    } else if (isDragging) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 1) {
        enterManual();
        idleTimer = 0;
        yaw -= dx * 0.0036;
        pitch = THREE.MathUtils.clamp(pitch - dy * 0.0036, -1.12, 1.12);
      }
    }
  });

  /**
   * Soft Collision & World Boundary Avoidance (keeps Spinner safely out of buildings, street, & kaiju!)
   */
  function applyCollisionAvoidance(pos) {
    // 1. World boundaries & minimum safe street altitude (expanded into +Z southern skyline!)
    pos.y = THREE.MathUtils.clamp(pos.y, 2.4, 158.0);
    pos.x = THREE.MathUtils.clamp(pos.x, -76.0, 76.0);
    pos.z = THREE.MathUtils.clamp(pos.z, -138.0, 128.0);

    // 2. Skyscraper canyon walls (z > -36 & y < 118 -> stay within x = [-17.2, +17.2])
    if (pos.z > -36.0 && pos.y < 118.0) {
      if (pos.x < -17.2) pos.x = THREE.MathUtils.lerp(pos.x, -17.2, 0.45);
      if (pos.x > 17.2) pos.x = THREE.MathUtils.lerp(pos.x, 17.2, 0.45);
    }

    // 3. Soft radial push-out from Godzilla's body cylinder (-25, 0..76, -86)
    if (pos.y < 78.0) {
      const gdx = pos.x - (-25.0);
      const gdz = pos.z - (-86.0);
      const gDist = Math.hypot(gdx, gdz);
      const gMinR = 20.0;
      if (gDist < gMinR && gDist > 0.01) {
        const push = (gMinR - gDist) / gDist;
        pos.x += gdx * push;
        pos.z += gdz * push;
      }
    }

    // 4. Soft radial push-out from King Ghidorah's body/neck core (27, 36..108, -98)
    if (pos.y > 30.0 && pos.y < 112.0) {
      const kdx = pos.x - 27.0;
      const kdz = pos.z - (-98.0);
      const kDist = Math.hypot(kdx, kdz);
      const kMinR = 26.0;
      if (kDist < kMinR && kDist > 0.01) {
        const push = (kMinR - kDist) / kDist;
        pos.x += kdx * push;
        pos.z += kdz * push;
      }
    }
  }

  function update(simTime, dt, battleState = {}, freezeTour = false) {
    prevPos.copy(position);
    prevPitch = pitch;

    let targetRoll = 0;

    if (mode === 'auto') {
      if (!freezeTour) {
        tourT = (tourT + dt / TOUR_DURATION) % 1.0;
      }
      posCurve.getPointAt(tourT, _autoPos);
      posCurve.getPointAt((tourT + 0.018) % 1.0, _autoNext);
      lookCurve.getPointAt(tourT, _autoLook);

      // Smoothly glide Spinner position onto spline (silky handoff when returning from manual!)
      const posSmooth = freezeTour ? 1.0 : Math.min(1, dt * 2.8);
      position.lerp(_autoPos, posSmooth);

      // Compute natural banking/roll angle from spline curvature!
      posCurve.getTangentAt(tourT, _velDir).normalize();
      posCurve.getTangentAt((tourT + 0.03) % 1.0, _nextDir).normalize();
      const crossY = _velDir.x * _nextDir.z - _velDir.z * _nextDir.x;
      targetRoll = THREE.MathUtils.clamp(crossY * 1.85 + Math.sin(simTime * 0.45) * 0.03, -0.26, 0.26);

      _lookMat.lookAt(position, _autoLook, _up);
      _targetQuat.setFromRotationMatrix(_lookMat);
      _smoothQuat.slerp(_targetQuat, freezeTour ? 1.0 : Math.min(1, dt * 2.4));

      roll = THREE.MathUtils.lerp(roll, targetRoll, Math.min(1, dt * 2.5));
    } else {
      // Manual Spinner Free-Flight Physics
      let inputF = 0;
      let inputR = 0;
      let inputU = 0;
      if (keys['KeyW'] || keys['ArrowUp']) inputF += 1;
      if (keys['KeyS'] || keys['ArrowDown']) inputF -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) inputR += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) inputR -= 1;
      if (keys['Space']) inputU += 1;
      if (keys['ShiftLeft'] || keys['ShiftRight']) inputU -= 1;

      const hasInput = inputF !== 0 || inputR !== 0 || inputU !== 0 || isDragging;
      if (hasInput) {
        idleTimer = 0;
      } else {
        idleTimer += dt;
      }

      // Camera-oriented forward & right vectors
      const cosP = Math.cos(pitch);
      _forward.set(-Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP).normalize();
      _right.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

      const thrustAccel = 46.0;
      velocity.addScaledVector(_forward, inputF * thrustAccel * dt);
      velocity.addScaledVector(_right, inputR * thrustAccel * 0.85 * dt);
      velocity.y += inputU * thrustAccel * 0.75 * dt;

      // Smooth heavy anti-gravity air damping
      const damping = Math.exp(-2.1 * dt);
      velocity.multiplyScalar(damping);
      if (velocity.length() > 38.0) velocity.setLength(38.0);

      position.addScaledVector(velocity, dt);
      applyCollisionAvoidance(position);

      // Bank naturally into strafing turns!
      targetRoll = THREE.MathUtils.clamp(-inputR * 0.22, -0.28, 0.28);
      roll = THREE.MathUtils.lerp(roll, targetRoll, Math.min(1, dt * 4.5));

      _euler.set(pitch, yaw, roll, 'YXZ');
      _smoothQuat.setFromEuler(_euler);
    }

    // Subtle heavy Spinner hover-engine vibration + visceral shockwave shake during kaiju roar / beam clash
    const hoverVibX = Math.sin(simTime * 11.4) * 0.025 + Math.cos(simTime * 23.1) * 0.01;
    const hoverVibY = Math.cos(simTime * 9.7) * 0.032 + Math.sin(simTime * 19.3) * 0.012;

    const clashDist = position.distanceTo(battleState.clashPos || new THREE.Vector3(5, 58, -90));
    const proxFactor = THREE.MathUtils.clamp(1.35 - clashDist / 135.0, 0.25, 1.25);
    const battleShake =
      ((battleState.roarAmount || 0) * 0.14 +
        (battleState.beamPower || 0) * 0.18 +
        (battleState.clashGlow || 0) * 0.30) *
      proxFactor;

    const shakeX = (Math.sin(simTime * 34.3) * 0.6 + Math.cos(simTime * 59.1) * 0.4) * battleShake;
    const shakeY = (Math.cos(simTime * 39.7) * 0.6 + Math.sin(simTime * 67.3) * 0.4) * battleShake;
    const shakeRoll = Math.sin(simTime * 25.0) * battleShake * 0.02;

    camera.position.set(
      position.x + hoverVibX + shakeX,
      position.y + hoverVibY + shakeY,
      position.z
    );

    if (mode === 'auto') {
      const qBank = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll + shakeRoll);
      camera.quaternion.copy(_smoothQuat).multiply(qBank);
    } else {
      const qShake = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), shakeRoll);
      camera.quaternion.copy(_smoothQuat).multiply(qShake);
    }

    // Compute live speed & acceleration for Web Audio Spinner engine modulation!
    const rawSpeed = dt > 0.0005 ? position.distanceTo(prevPos) / dt : 12.0;
    prevSpeed = currentSpeed;
    currentSpeed = THREE.MathUtils.lerp(currentSpeed, rawSpeed, Math.min(1, dt * 5.0));
    currentAccel = dt > 0.0005 ? (currentSpeed - prevSpeed) / dt : 0;

    return {
      position,
      altitude: position.y,
      speed: currentSpeed,
      accel: currentAccel,
      roll,
      pitchRate: dt > 0.0005 ? (pitch - prevPitch) / dt : 0,
      autoMode: mode === 'auto',
      tourT,
    };
  }

  return {
    update,
    returnToAuto,
    jumpToTourPoint,
    getMode: () => mode,
  };
}
