import * as THREE from 'three';

/**
 * 1982 Blade Runner Police Spinner Cockpit (Faithful Reference Image #4 Recreation!)
 * - Heavy dark matte-metal curved window frame, angled A-pillars, and chunky asymmetric
 *   overhead instrumentation console (overhead box CRT + hydraulic conduit pipes + toggle switches)
 * - Dual Live Procedural Canvas CRT Monitors:
 *     LEFT:  Deep navy-blue CRT with glowing magenta-pink & cyan vector grid, 3D canyon nav map & horizon
 *     RIGHT: Vertical cyan/amber telemetry monitor (ALT / VEL / PTCH / HDG digital bars)
 * - Vertical illuminated button lamp stack (orange, emerald-green, white backlit square lamps)
 * - Sculpted dual-grip mechanical control yoke silhouette reacting to banking & pitch
 * - Acid-rain droplets & cold teal-blue exterior smog reflections on windshield glass & frame edges
 */
export function createSpinnerCockpit(textures = null) {
  const group = new THREE.Group();
  group.name = 'SpinnerCockpit';

  // =========================================================================
  // 1. LEFT WIDE RETRO-VECTOR CRT MONITOR (Blue BG + Magenta & Cyan Grid!)
  // =========================================================================
  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = 512;
  leftCanvas.height = 256;
  const lCtx = leftCanvas.getContext('2d');
  const leftTex = new THREE.CanvasTexture(leftCanvas);
  leftTex.colorSpace = THREE.SRGBColorSpace;

  // =========================================================================
  // 2. CENTER-RIGHT VERTICAL TELEMETRY CRT (ALT / VEL / PTCH Cyan & Amber!)
  // =========================================================================
  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = 256;
  rightCanvas.height = 320;
  const rCtx = rightCanvas.getContext('2d');
  const rightTex = new THREE.CanvasTexture(rightCanvas);
  rightTex.colorSpace = THREE.SRGBColorSpace;

  // =========================================================================
  // 3. OVERHEAD MINI MONITOR TEXTURE
  // =========================================================================
  const overCanvas = document.createElement('canvas');
  overCanvas.width = 256;
  overCanvas.height = 128;
  const oCtx = overCanvas.getContext('2d');
  const overTex = new THREE.CanvasTexture(overCanvas);
  overTex.colorSpace = THREE.SRGBColorSpace;

  let lastRedraw = -1;

  function redrawInstruments(time, telemetry) {
    if (time - lastRedraw < 0.075 && lastRedraw >= 0) return;
    lastRedraw = time;

    const { altitude = 18, speed = 14, roll = 0, pitchRate = 0, autoMode = true, clashGlow = 0 } = telemetry;

    // -----------------------------------------------------------------------
    // A. LEFT CRT: Deep Cobalt-Blue BG + Magenta/Cyan Retro-SF Vector Map
    // -----------------------------------------------------------------------
    lCtx.fillStyle = '#041032';
    lCtx.fillRect(0, 0, 512, 256);

    // Subtle CRT phosphor vignette glow
    const bgGrad = lCtx.createRadialGradient(256, 128, 12, 256, 128, 250);
    bgGrad.addColorStop(0, 'rgba(24, 96, 210, 0.32)');
    bgGrad.addColorStop(1, 'rgba(2, 8, 26, 0.85)');
    lCtx.fillStyle = bgGrad;
    lCtx.fillRect(0, 0, 512, 256);

    // Magenta-pink perspective navigation floor grid scrolling toward pilot!
    lCtx.save();
    lCtx.strokeStyle = 'rgba(255, 64, 178, 0.72)';
    lCtx.lineWidth = 1.6;
    const horizonY = 104 - pitchRate * 40;
    // Perspective converging rays
    for (let i = -6; i <= 6; i++) {
      lCtx.beginPath();
      lCtx.moveTo(256 + i * 24, horizonY);
      lCtx.lineTo(256 + i * 115, 256);
      lCtx.stroke();
    }
    // Scrolling horizontal perspective depth lines
    const scroll = (time * (0.45 + speed * 0.03)) % 1.0;
    for (let j = 0; j < 7; j++) {
      const f = Math.pow((j + scroll) / 7, 1.85);
      const y = horizonY + f * (256 - horizonY);
      lCtx.beginPath();
      lCtx.moveTo(0, y);
      lCtx.lineTo(512, y);
      lCtx.stroke();
    }
    lCtx.restore();

    // Cyan wireframe skyline & artificial horizon reticle
    lCtx.save();
    lCtx.translate(256, horizonY);
    lCtx.rotate(-roll * 1.35);
    lCtx.strokeStyle = '#38f0ff';
    lCtx.lineWidth = 2.2;
    lCtx.shadowColor = '#28e0ff';
    lCtx.shadowBlur = 8;

    // Artificial horizon wings
    lCtx.beginPath();
    lCtx.moveTo(-175, 0); lCtx.lineTo(-42, 0);
    lCtx.moveTo(42, 0); lCtx.lineTo(175, 0);
    // Center targeting diamond & circle
    lCtx.arc(0, 0, 34, 0, Math.PI * 2);
    lCtx.stroke();

    // Wireframe skyscraper blocks on horizon (classic 1982 Spinner nav aesthetic!)
    lCtx.strokeStyle = 'rgba(64, 240, 255, 0.78)';
    lCtx.lineWidth = 1.4;
    const blocks = [
      [-155, -52, 26, 52], [-120, -76, 30, 76], [-80, -40, 24, 40],
      [60, -44, 24, 44], [94, -82, 32, 82], [134, -56, 26, 56],
    ];
    for (const [bx, by, bw, bh] of blocks) {
      lCtx.strokeRect(bx, by, bw, bh);
    }
    lCtx.restore();

    // Pulsing magenta/cyan kaiju thermal contacts on vector radar
    const pulse = 0.55 + 0.45 * Math.sin(time * 6.5);
    lCtx.fillStyle = `rgba(255, 72, 180, ${pulse})`;
    lCtx.fillRect(198, 54, 10, 10);
    lCtx.fillStyle = `rgba(255, 190, 75, ${pulse})`;
    lCtx.fillRect(300, 48, 10, 10);

    // Header labels
    lCtx.fillStyle = '#5cf2ff';
    lCtx.font = '700 14px "SF Mono", monospace';
    lCtx.fillText('SPINNER NAV // VECTOR-09', 16, 24);
    lCtx.fillStyle = '#ff68c4';
    lCtx.fillText(autoMode ? 'AUTO-TRACK' : 'MANUAL OVR', 385, 24);

    // CRT scanlines
    lCtx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    for (let y = 0; y < 256; y += 4) lCtx.fillRect(0, y, 512, 1.6);
    leftTex.needsUpdate = true;

    // -----------------------------------------------------------------------
    // B. CENTER-RIGHT VERTICAL CRT: ALT / VEL / PTCH Cyan & Amber Bars
    // -----------------------------------------------------------------------
    rCtx.fillStyle = '#04161e';
    rCtx.fillRect(0, 0, 256, 320);

    rCtx.strokeStyle = 'rgba(72, 232, 255, 0.42)';
    rCtx.lineWidth = 2;
    rCtx.strokeRect(8, 8, 240, 304);

    rCtx.fillStyle = '#5cf2ff';
    rCtx.font = '700 15px "SF Mono", monospace';
    rCtx.fillText('FLIGHT TELEMETRY', 22, 34);

    // Digital numeric readout rows (ALT / VEL / PTCH / RAD)
    const rows = [
      { lbl: 'ALT', val: `${String(Math.round(altitude)).padStart(3, '0')} M`, frac: Math.min(1, altitude / 130), col: '#48eaff' },
      { lbl: 'VEL', val: `${String(Math.round(speed * 3.6)).padStart(3, '0')} K`, frac: Math.min(1, speed / 34), col: '#ffae42' },
      { lbl: 'PTCH', val: `${(roll * 57.3).toFixed(1).padStart(5, ' ')}°`, frac: Math.min(1, 0.5 + roll * 1.4), col: '#52e8c8' },
      { lbl: 'RAD', val: clashGlow > 0.15 ? 'SURGE' : 'NOMNL', frac: 0.25 + clashGlow * 0.72, col: clashGlow > 0.15 ? '#ff6438' : '#ffbe55' },
    ];

    rows.forEach((row, idx) => {
      const y = 66 + idx * 54;
      rCtx.fillStyle = '#8ad8e8';
      rCtx.font = '700 14px "SF Mono", monospace';
      rCtx.fillText(row.lbl, 20, y);
      rCtx.fillStyle = row.col;
      rCtx.fillText(row.val, 152, y);

      // Segmented retro LED bar gauge
      const segs = 14;
      const litSegs = Math.round(row.frac * segs);
      for (let s = 0; s < segs; s++) {
        rCtx.fillStyle = s < litSegs ? row.col : 'rgba(36, 78, 92, 0.35)';
        rCtx.fillRect(20 + s * 15, y + 10, 11, 12);
      }
    });

    // Bottom oscilloscope heartbeat strip
    rCtx.strokeStyle = '#38e8ff';
    rCtx.lineWidth = 2;
    rCtx.beginPath();
    for (let x = 0; x <= 212; x += 6) {
      const wy = 286 + Math.sin(x * 0.14 - time * 8.0) * (7 + clashGlow * 10);
      if (x === 0) rCtx.moveTo(22 + x, wy);
      else rCtx.lineTo(22 + x, wy);
    }
    rCtx.stroke();

    rCtx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    for (let y = 0; y < 320; y += 4) rCtx.fillRect(0, y, 256, 1.5);
    rightTex.needsUpdate = true;

    // -----------------------------------------------------------------------
    // C. OVERHEAD CONSOLE MINI MONITOR
    // -----------------------------------------------------------------------
    oCtx.fillStyle = '#05141c';
    oCtx.fillRect(0, 0, 256, 128);
    oCtx.strokeStyle = '#3cc8d8';
    oCtx.lineWidth = 2;
    oCtx.strokeRect(8, 8, 240, 112);
    oCtx.fillStyle = '#62e8ff';
    oCtx.font = '700 16px "SF Mono", monospace';
    oCtx.fillText('PURSUIT // UNIT 995', 22, 36);
    oCtx.fillStyle = '#ffae44';
    oCtx.font = '700 14px "SF Mono", monospace';
    oCtx.fillText(`SECTOR 09 // ${autoMode ? 'AUTO' : 'HOLD'}`, 22, 66);
    oCtx.fillStyle = '#48d4a8';
    oCtx.fillText('ACID PRECIP: HEAVY', 22, 96);
    oCtx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    for (let y = 0; y < 128; y += 4) oCtx.fillRect(0, y, 256, 1.5);
    overTex.needsUpdate = true;
  }

  // =========================================================================
  // 4. RUGGED 1982 POLICE SPINNER COCKPIT FRAME (`spinner_sheet.jpg` SLATE-TEAL RIVETED ARMOR!)
  // =========================================================================
  // Weathered slate-teal Spinner armor with rivets, panel seams & rust relief (bumpMap + roughnessMap, zero blowout!)
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x627c82,
    map: textures?.spinnerHull?.map || null,
    bumpMap: textures?.spinnerHull?.bumpMap || null,
    bumpScale: 0.014,
    roughnessMap: textures?.spinnerHull?.roughnessMap || null,
    roughness: 0.72,
    metalness: 0.56,
    envMapIntensity: 0.68,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x242e34,
    map: textures?.spinnerHull?.map || null,
    bumpMap: textures?.spinnerHull?.bumpMap || null,
    bumpScale: 0.010,
    roughnessMap: textures?.spinnerHull?.roughnessMap || null,
    roughness: 0.80,
    metalness: 0.44,
    envMapIntensity: 0.48,
  });

  // Subtle worn metallic edge sheen ONLY on conduit pipes & structural rivets
  const pipeMat = new THREE.MeshStandardMaterial({
    color: 0x222c34,
    roughness: 0.48,
    metalness: 0.72,
    envMapIntensity: 0.78,
  });

  // --- Lower Curved Dashboard Cowl (cleanly framing bottom above letterbox) ---
  const dashBody = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.24, 0.42), hullMat);
  dashBody.position.set(0, -0.34, -0.68);
  dashBody.rotation.x = 0.14;
  group.add(dashBody);

  const dashBrow = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.024, 0.30), darkTrimMat);
  dashBrow.position.set(0, -0.215, -0.66);
  dashBrow.rotation.x = 0.04;
  group.add(dashBrow);

  // Tactile Photo-Real Spinner Switchboard & Instrument Panel (`public/textures/cockpit_panel.jpg`)
  // Uses pixel-aligned derived bumpMap + roughnessMap + selective emissiveMap for 3D mechanical depth in dark cabin!
  const customPanelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc8ced6),
    map: textures?.cockpitPanel?.texture || null,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures?.cockpitPanel?.emissiveMap || null,
    emissiveIntensity: 0.72,
    bumpMap: textures?.cockpitPanel?.bumpMap || null,
    bumpScale: 0.018,
    roughnessMap: textures?.cockpitPanel?.roughnessMap || null,
    roughness: 0.92,
    metalness: 0.54,
    envMapIntensity: 0.88,
  });

  // --- LEFT WIDE RETRO-VECTOR CRT MONITOR (Live animated nav grid, zero white blowout!) ---
  const leftBezel = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.142, 0.055), darkTrimMat);
  leftBezel.position.set(-0.345, -0.226, -0.594);
  leftBezel.rotation.set(-0.15, 0.11, 0);
  group.add(leftBezel);

  const leftCrt = new THREE.Mesh(
    new THREE.PlaneGeometry(0.262, 0.120),
    new THREE.MeshBasicMaterial({ map: leftTex, color: new THREE.Color(0.56, 0.60, 0.66) })
  );
  leftCrt.position.set(-0.342, -0.226, -0.564);
  leftCrt.rotation.set(-0.15, 0.11, 0);
  group.add(leftCrt);

  // --- CENTER VERTICAL TELEMETRY CRT (Live altitude/speed bars, crisp legible text!) ---
  const rightBezel = new THREE.Mesh(new THREE.BoxGeometry(0.146, 0.158, 0.055), darkTrimMat);
  rightBezel.position.set(-0.072, -0.225, -0.588);
  rightBezel.rotation.set(-0.14, 0.01, 0);
  group.add(rightBezel);

  const rightCrt = new THREE.Mesh(
    new THREE.PlaneGeometry(0.124, 0.136),
    new THREE.MeshBasicMaterial({ map: rightTex, color: new THREE.Color(0.50, 0.56, 0.60) })
  );
  rightCrt.position.set(-0.072, -0.225, -0.558);
  rightCrt.rotation.set(-0.14, 0.01, 0);
  group.add(rightCrt);

  // --- RIGHT-CENTER HERO MECHANICAL SWITCHBOARD PANEL (Exact 16:9 `cockpit_panel.jpg`: 0.344 x 0.1935!) ---
  const panelBezelR = new THREE.Mesh(new THREE.BoxGeometry(0.362, 0.210, 0.056), darkTrimMat);
  panelBezelR.position.set(0.215, -0.208, -0.586);
  panelBezelR.rotation.set(-0.16, -0.09, 0);
  group.add(panelBezelR);

  const customPanelPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.344, 0.1935), customPanelMat);
  customPanelPlane.position.set(0.213, -0.208, -0.556);
  customPanelPlane.rotation.set(-0.16, -0.09, 0);
  group.add(customPanelPlane);

  // --- FAR-LEFT AUXILIARY SWITCHBOARD BAY (Exact 16:9 `cockpit_panel.jpg`: 0.224 x 0.126!) ---
  const panelBezelL = new THREE.Mesh(new THREE.BoxGeometry(0.238, 0.140, 0.052), darkTrimMat);
  panelBezelL.position.set(-0.578, -0.228, -0.598);
  panelBezelL.rotation.set(-0.14, 0.22, 0);
  group.add(panelBezelL);

  const customPanelLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.224, 0.126), customPanelMat);
  customPanelLeft.position.set(-0.572, -0.228, -0.570);
  customPanelLeft.rotation.set(-0.14, 0.22, 0);
  group.add(customPanelLeft);

  // Subtle grazing cabin instrument key light so bumpMap & roughnessMap switches catch crisp 3D highlights in dark flight!
  const dashReliefLight = new THREE.PointLight(0xd4e6f4, 0.34, 1.15, 2.0);
  dashReliefLight.position.set(0.18, -0.07, -0.35);
  group.add(dashReliefLight);

  // --- SCULPTED MECHANICAL CONTROL YOKE / STEERING GRIP SILHOUETTE ---
  const yokeGroup = new THREE.Group();
  yokeGroup.position.set(-0.12, -0.30, -0.51);
  const yokeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.11, 8), darkTrimMat);
  yokeStem.rotation.x = 0.35;
  const yokeCross = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.020, 0.022), hullMat);
  yokeCross.position.set(0, 0.042, -0.014);
  const yokeGripL = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.075, 8), darkTrimMat);
  yokeGripL.position.set(-0.064, 0.072, -0.011);
  yokeGripL.rotation.z = 0.14;
  const yokeGripR = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.075, 8), darkTrimMat);
  yokeGripR.position.set(0.064, 0.072, -0.011);
  yokeGripR.rotation.z = -0.14;
  yokeGroup.add(yokeStem, yokeCross, yokeGripL, yokeGripR);
  group.add(yokeGroup);

  // Right-side tactile throttle stick silhouette shifted neatly outside the right switchboard bay
  const throttleStick = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.14, 8), darkTrimMat);
  throttleStick.position.set(0.435, -0.235, -0.535);
  throttleStick.rotation.z = -0.08;
  const throttleHead = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.036, 0.034), hullMat);
  throttleHead.position.set(0.440, -0.168, -0.535);
  group.add(throttleStick, throttleHead);

  // --- HEAVY CURVED LEFT & RIGHT A-PILLARS (REF IMAGE #4 SILHOUETTE) ---
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.96, 0.11), hullMat);
    pillar.position.set(side * 0.72, 0.07, -0.63);
    pillar.rotation.z = side * 0.28;
    pillar.rotation.y = -side * 0.22;
    group.add(pillar);

    // Mechanical hydraulic conduit pipe running along inner pillar edge
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.86, 8), pipeMat);
    pipe.position.set(side * 0.675, 0.07, -0.58);
    pipe.rotation.z = side * 0.28;
    group.add(pipe);
  }

  // --- TOP CURVED ROOF HEADER + ASYMMETRIC OVERHEAD CONSOLE POD (REF IMAGE #4!) ---
  const roofBar = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.13, 0.30), hullMat);
  roofBar.position.set(0, 0.435, -0.65);
  roofBar.rotation.x = -0.16;
  group.add(roofBar);

  // Iconic hanging overhead mechanical pod right-of-center (just like Reference Image #4!)
  const overPod = new THREE.Group();
  overPod.position.set(0.15, 0.295, -0.58);
  overPod.rotation.set(0.14, -0.18, -0.12);

  const podHousing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.105, 0.15), hullMat);
  const podMountArm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.07), darkTrimMat);
  podMountArm.position.set(0.03, 0.075, -0.02);
  const podScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.15, 0.072),
    new THREE.MeshBasicMaterial({ map: overTex, color: new THREE.Color(0.48, 0.54, 0.58) })
  );
  podScreen.position.set(-0.02, -0.004, 0.077);

  // Overhead conduit tubes & calm sub-bloom amber/teal toggle switches
  const overPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 8), pipeMat);
  overPipe1.rotation.z = Math.PI / 2;
  overPipe1.position.set(-0.16, 0.04, 0.01);
  const overPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8), pipeMat);
  overPipe2.rotation.z = Math.PI / 2;
  overPipe2.position.set(-0.14, 0.015, 0.02);

  overPod.add(podHousing, podMountArm, podScreen, overPipe1, overPipe2);
  for (let k = 0; k < 3; k++) {
    const sw = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.01, 0.01),
      new THREE.MeshBasicMaterial({ color: k === 1 ? new THREE.Color(0.16, 0.64, 0.58) : new THREE.Color(0.72, 0.36, 0.10) })
    );
    sw.position.set(0.085, 0.022 - k * 0.022, 0.078);
    overPod.add(sw);
  }
  group.add(overPod);

  // Subtle exterior teal-blue smog rim bounce light (restrained so matte black dash never blows out!)
  const cabinBounceLight = new THREE.PointLight(0x4ca6b8, 0.14, 1.8, 2.0);
  cabinBounceLight.position.set(0, 0.08, -0.44);
  group.add(cabinBounceLight);

  // =========================================================================
  // 5. CUSTOM GLSL ACID-RAIN-ON-CANOPY WINDSHIELD GLASS SHADER
  // =========================================================================
  const glassUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 14.0 },
    uExteriorGlow: { value: new THREE.Color(0x5cbcc8) },
    uClashGlow: { value: 0.0 },
  };

  const glassMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: glassUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSpeed;
      uniform vec3 uExteriorGlow;
      uniform float uClashGlow;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
      }

      float canopyDrops(vec2 uv, float t, float scale) {
        vec2 st = uv * vec2(scale * 1.75, scale * 0.72);
        float colId = floor(st.x);
        float dropSpd = (0.35 + hash12(vec2(colId, scale)) * 0.35) * (0.75 + uSpeed * 0.025);
        st.y += hash12(vec2(colId, 13.7)) * 18.0 + t * dropSpd;

        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;
        vec2 rnd = hash22(id + scale * 19.3);

        float keep = step(0.55, rnd.x);
        float wx = (rnd.x - 0.5) * 0.62 + sin(st.y * 3.1 + rnd.y * 6.28) * 0.06;
        float wy = -sin(t * (0.8 + rnd.y) + rnd.x * 6.28) * 0.22;

        vec2 dp = (gv - vec2(wx, wy)) * vec2(1.0, 1.45);
        float d = length(dp);
        float head = smoothstep(0.068, 0.015, d) * keep;
        float glint = smoothstep(0.045, 0.01, length(dp - vec2(-0.015, 0.018))) * keep;

        float trailX = smoothstep(0.024, 0.004, abs(gv.x - wx));
        float trailY = smoothstep(wy, wy + 0.44, gv.y) * smoothstep(wy + 0.48, wy + 0.12, gv.y);
        float trail = trailX * trailY * keep * 0.36;

        return clamp(head * 0.55 + glint * 0.88 + trail, 0.0, 1.0);
      }

      void main() {
        vec2 centered = vUv - 0.5;
        float edge = smoothstep(0.18, 0.58, length(centered * vec2(1.12, 1.25)));

        float d1 = canopyDrops(vUv, uTime, 9.0);
        float d2 = canopyDrops(vUv + 0.41, uTime * 0.72, 15.0);
        float drops = (d1 + d2 * 0.55) * (0.34 + 0.82 * edge);

        // Cold teal-blue smog edge sheen + signature warm amber top-canopy edge tint from spinner_sheet.jpg!
        float glassSheen = pow(max(0.0001, edge), 2.3) * (0.055 + uClashGlow * 0.06);
        float topAmberBand = smoothstep(0.66, 0.98, vUv.y);
        vec3 amberCanopyTint = vec3(0.76, 0.46, 0.14) * topAmberBand * 0.085;
        // Subtle blue/magenta CRT dashboard reflection near bottom glass edge
        float leftDashRef = smoothstep(0.24, 0.02, vUv.y) * smoothstep(0.32, 0.08, abs(vUv.x - 0.34)) * 0.045;
        float rightDashRef = smoothstep(0.24, 0.02, vUv.y) * smoothstep(0.22, 0.05, abs(vUv.x - 0.55)) * 0.042;

        vec3 dropCol = mix(vec3(0.45, 0.78, 0.88), uExteriorGlow, 0.6);
        vec3 col = dropCol * drops * (0.30 + uClashGlow * 0.22)
                 + uExteriorGlow * glassSheen
                 + amberCanopyTint
                 + vec3(0.42, 0.35, 0.95) * leftDashRef
                 + vec3(0.28, 0.82, 0.92) * rightDashRef;

        float alpha = clamp(drops * 0.48 + glassSheen + topAmberBand * 0.04 + leftDashRef + rightDashRef, 0.0, 0.58);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.92), glassMat);
  windshield.position.set(0, 0.04, -0.60);
  windshield.renderOrder = 20;
  group.add(windshield);

  function update(time, telemetry, battleState = {}) {
    if (!group.visible) return;

    const { speed = 12, roll = 0, pitchRate = 0 } = telemetry;
    const { godzillaGlow = 0.25, ghidorahGlow = 0.3, clashGlow = 0, chargeProgress = 0 } = battleState;

    redrawInstruments(time, { ...telemetry, clashGlow });

    const tremorX = Math.sin(time * 27.0) * 0.0007;
    const tremorY = Math.cos(time * 33.0) * 0.0008;
    group.position.set(roll * 0.024 + tremorX, -pitchRate * 0.014 + tremorY, 0);
    group.rotation.z = roll * 0.07;

    // Control yoke reacts visibly to flight banking & pitch!
    yokeGroup.rotation.z = -roll * 0.85;
    yokeGroup.rotation.x = THREE.MathUtils.clamp(pitchRate * 0.45, -0.22, 0.22);

    // Cold teal-blue smog rim lighting shifting toward Godzilla cyan / Ghidorah gold on clash
    const cherenkovMix = THREE.MathUtils.clamp((chargeProgress - 0.3) * 1.4, 0, 1);
    const extR = 0.32 + ghidorahGlow * 0.45 + (1 - cherenkovMix) * 0.10;
    const extG = 0.68 + cherenkovMix * godzillaGlow * 0.24 + ghidorahGlow * 0.16;
    const extB = 0.78 + cherenkovMix * godzillaGlow * 0.45 + clashGlow * 0.30;

    glassUniforms.uTime.value = time;
    glassUniforms.uSpeed.value = speed;
    glassUniforms.uExteriorGlow.value.setRGB(extR, extG, extB);
    glassUniforms.uClashGlow.value = clashGlow;

    // Keep both live CRTs and photo-real bump/roughness switchboard panels visible simultaneously!
    const hasCustomPanel = Boolean(textures?.cockpitPanel?.isLoaded?.());
    customPanelPlane.visible = hasCustomPanel;
    customPanelLeft.visible = hasCustomPanel;
    dashReliefLight.intensity = 0.34 + clashGlow * 0.16;

    cabinBounceLight.color.setRGB(extR, extG, extB);
    cabinBounceLight.intensity = 0.12 + clashGlow * 0.18 + Math.max(godzillaGlow, ghidorahGlow) * 0.06;
  }

  return {
    group,
    update,
    setVisible(v) {
      group.visible = !!v;
    },
    isVisible: () => group.visible,
  };
}
