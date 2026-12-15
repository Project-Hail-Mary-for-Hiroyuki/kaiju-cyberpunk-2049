import * as THREE from 'three';

/**
 * 1982 Blade Runner Final Cut HDR PMREM Environment:
 * Deep obsidian/charcoal night sky with strictly two muted film color temperatures:
 *  - Warm incandescent tungsten/amber industrial glow (#ffbe6b..#ff8c2b)
 *  - Cold steel-blue volumetric searchlight sky scatter (#7aa8cc)
 * ZERO bright cyan/magenta neon washes so shadows stay pitch-deep!
 */
function buildProceduralHDREnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x020305);

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 zenith = vec3(0.014, 0.022, 0.034);
          vec3 horizon = vec3(0.055, 0.072, 0.095);
          vec3 ground = vec3(0.008, 0.010, 0.014);
          vec3 col = y >= 0.0
            ? mix(horizon, zenith, pow(max(y, 0.0001), 0.58))
            : mix(horizon * 0.45, ground, pow(max(-y, 0.0001), 0.5));

          // Muted 1982 industrial tungsten amber horizon & steel-blue smog break
          float band = exp(-abs(y - 0.03) * 16.0);
          float amberSide = smoothstep(-0.3, 0.9, vDir.x);
          float steelSide = smoothstep(-0.3, 0.9, -vDir.x);
          col += vec3(1.15, 0.62, 0.22) * band * amberSide * 0.58;
          col += vec3(0.45, 0.66, 0.85) * band * steelSide * 0.48;

          // Subtle cold rim sky glow behind skyscrapers (-Z) for miniature silhouette separation
          float stormBack = smoothstep(0.25, 0.95, -vDir.z) * smoothstep(-0.04, 0.42, y) * smoothstep(0.82, 0.24, y);
          col += vec3(0.32, 0.48, 0.64) * stormBack * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(skyDome);

  // Subtle warm tungsten & cold steel specular highlight cards for wet asphalt & antique-bronze scales
  const cardData = [
    { pos: [-22, 7, -14], col: new THREE.Color(1.8, 1.05, 0.42), scale: [3.2, 12, 1] },
    { pos: [22, 8, -12], col: new THREE.Color(1.9, 1.15, 0.46), scale: [3.4, 12, 1] },
    { pos: [-16, 18, 16], col: new THREE.Color(0.65, 0.92, 1.18), scale: [5, 10, 1] },
    { pos: [18, 16, 18], col: new THREE.Color(1.5, 0.88, 0.34), scale: [4.5, 9, 1] },
    { pos: [0, 34, -26], col: new THREE.Color(0.75, 0.96, 1.2), scale: [24, 8, 1] },
  ];
  for (const c of cardData) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(c.scale[0], c.scale[1]),
      new THREE.MeshBasicMaterial({ color: c.col, side: THREE.DoubleSide })
    );
    m.position.set(...c.pos);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/**
 * Heavy 1982 Acid-Rain Smog Sky Dome:
 * Pitch-charcoal storm deck with cold steel-blue cloud linings and dynamic internal scattering
 * from Godzilla's magma/Cherenkov glow and King Ghidorah's antique-gold lightning.
 */
function createIlluminatedStormSky() {
  const uniforms = {
    uTime: { value: 0 },
    uGodzillaPos: { value: new THREE.Vector3(-24, 52, -88) },
    uGodzillaGlow: { value: 0.25 },
    uGodzillaMagma: { value: 0.6 },
    uGhidorahPos: { value: new THREE.Vector3(26, 66, -102) },
    uGhidorahGlow: { value: 0.3 },
    uClashPos: { value: new THREE.Vector3(5, 58, -90) },
    uClashGlow: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uGodzillaPos;
      uniform float uGodzillaGlow;
      uniform float uGodzillaMagma;
      uniform vec3 uGhidorahPos;
      uniform float uGhidorahGlow;
      uniform vec3 uClashPos;
      uniform float uClashGlow;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);

        // Deep 1982 Blade Runner teal-slate stormy night gradient (matching Reference Images #1 & #3!)
        vec3 horizonCol = vec3(0.032, 0.072, 0.088);
        vec3 midSkyCol = vec3(0.012, 0.032, 0.044);
        vec3 zenithCol = vec3(0.003, 0.008, 0.014);
        vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, h));
        sky = mix(sky, zenithCol, smoothstep(0.22, 0.80, h));

        vec2 cloudUV = dir.xz / (h + 0.18) * 1.45;
        float t = uTime * 0.026;
        float c1 = fbm(cloudUV + vec2(t, t * 0.65));
        float c2 = fbm(cloudUV * 2.1 - vec2(t * 1.3, -t * 0.5) + c1 * 0.7);
        float cloudDensity = smoothstep(0.26, 0.86, c1 * 0.6 + c2 * 0.5);

        // Distant oil-refinery amber haze + cold steel searchlight horizon bounce
        float horizonGlow = exp(-h * 8.5);
        vec3 urbanSmog = mix(vec3(0.04, 0.07, 0.10), vec3(0.14, 0.065, 0.022), smoothstep(-0.5, 0.7, dir.x));
        sky += urbanSmog * horizonGlow * (0.45 + 0.55 * cloudDensity);

        vec3 gDir = normalize(uGodzillaPos);
        vec3 kDir = normalize(uGhidorahPos);
        vec3 cDir = normalize(uClashPos);

        float gScatter = pow(max(0.0001, dot(dir, gDir)), 7.5);
        float kScatter = pow(max(0.0001, dot(dir, kDir)), 6.5);
        float clashScatter = pow(max(0.0001, dot(dir, cDir)), 9.5);

        float ridge = smoothstep(0.36, 0.86, c2) * (0.35 + 0.75 * (1.0 - c1 * 0.5));
        float stormMask = smoothstep(-0.04, 0.14, dir.y);

        // Godzilla shifts from volcanic magma-amber smoke to cold Cherenkov blue during beam charge/clash
        vec3 gTint = mix(vec3(0.45, 0.14, 0.03), vec3(0.06, 0.42, 0.88), clamp(uGodzillaGlow * 0.85, 0.0, 1.0));
        vec3 cherenkov = gTint * gScatter * (0.28 + uGodzillaGlow * 0.75) * (0.32 + 0.78 * ridge);
        vec3 ghidorahGold = vec3(0.85, 0.50, 0.12) * kScatter * uGhidorahGlow * (0.32 + 0.82 * ridge);
        vec3 clashCore = vec3(0.35, 0.56, 0.75) * clashScatter * uClashGlow * (0.28 + 0.58 * ridge);

        float ambientFlash = pow(max(0.0001, sin(uTime * 3.1) * sin(uTime * 9.7)), 12.0) * 0.30;
        ghidorahGold += vec3(0.85, 0.55, 0.18) * kScatter * ambientFlash * ridge;

        sky = mix(sky * 0.42, sky * 1.05, cloudDensity * 0.62);
        sky += min((cherenkov + ghidorahGold + clashCore) * stormMask, vec3(0.72));

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 20), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/**
 * 1982 Acid Rain Streaks: slender backlit silver-steel rain catching warm amber street lamps
 * & cold searchlights (no neon-pink/cyan clutter!).
 */
function createAcidRainSystem(count = 13500) {
  const baseGeo = new THREE.PlaneGeometry(0.02, 1.72);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseGeo.index;
  geo.attributes.position = baseGeo.attributes.position;
  geo.attributes.uv = baseGeo.attributes.uv;

  const offsets = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const seeds = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const isNear = i < count * 0.55;
    const spreadX = isNear ? 84 : 240;
    const spreadZ = isNear ? 170 : 340;
    const zOffset = isNear ? 0 : -15;

    offsets[i * 3 + 0] = (Math.random() - 0.5) * spreadX;
    offsets[i * 3 + 1] = Math.random() * 125;
    offsets[i * 3 + 2] = (Math.random() - 0.5) * spreadZ + zOffset;
    speeds[i] = 30 + Math.random() * 22;
    seeds[i] = Math.random();
  }

  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
  geo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));

  const uniforms = {
    uTime: { value: 0 },
    uGodzillaPos: { value: new THREE.Vector3(-24, 52, -88) },
    uGodzillaGlow: { value: 0.25 },
    uGhidorahPos: { value: new THREE.Vector3(26, 66, -102) },
    uGhidorahGlow: { value: 0.3 },
    uClashPos: { value: new THREE.Vector3(5, 58, -90) },
    uClashGlow: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: `
      attribute vec3 aOffset;
      attribute float aSpeed;
      attribute float aSeed;

      uniform float uTime;
      uniform vec3 uGodzillaPos;
      uniform float uGodzillaGlow;
      uniform vec3 uGhidorahPos;
      uniform float uGhidorahGlow;
      uniform vec3 uClashPos;
      uniform float uClashGlow;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vUv = uv;

        float fallH = 125.0;
        float y = mod(aOffset.y - uTime * aSpeed, fallH);
        float windX = sin(uTime * 0.4 + aSeed * 6.28) * 1.4 - 4.4;
        vec3 worldCenter = vec3(
          aOffset.x + (fallH - y) * 0.05 + windX,
          y,
          aOffset.z
        );

        vec3 toCam = normalize(cameraPosition - worldCenter + vec3(0.0001));
        vec3 upDir = normalize(vec3(-0.07, 1.0, 0.015));
        vec3 rightDir = normalize(cross(upDir, toCam) + vec3(0.0001, 0.0, 0.0));

        float scaleLen = 0.72 + aSeed * 0.85;
        vec3 worldPos = worldCenter
          + rightDir * position.x
          + upDir * (position.y * scaleLen);

        // Cold steel-blue backlit rain base
        vec3 col = vec3(0.32, 0.44, 0.56);

        // Warm incandescent tungsten amber street-level catchlight
        float lowStreet = smoothstep(24.0, 0.0, worldCenter.y) * smoothstep(55.0, 5.0, abs(worldCenter.z - 4.0));
        vec3 streetTint = mix(vec3(0.88, 0.54, 0.20), vec3(0.42, 0.62, 0.78), step(0.62, aSeed));
        col += streetTint * lowStreet * 0.52;

        // Dynamic GI catchlight from Godzilla & Ghidorah
        float dG = length(worldCenter - uGodzillaPos);
        float dK = length(worldCenter - uGhidorahPos);
        float dC = length(worldCenter - uClashPos);
        col += vec3(0.18, 0.65, 1.25) * (uGodzillaGlow * 1.2) * exp(-dG * 0.012);
        col += vec3(1.25, 0.78, 0.24) * (uGhidorahGlow * 1.1) * exp(-dK * 0.011);
        col += vec3(0.95, 1.1, 1.25) * (uClashGlow * 1.35) * exp(-dC * 0.013);

        vColor = col;

        float distCam = length(cameraPosition - worldCenter);
        float nearFade = smoothstep(1.2, 5.0, distCam);
        float farFade = smoothstep(210.0, 35.0, distCam);
        vAlpha = nearFade * farFade * (0.12 + aSeed * 0.20);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float xFade = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float yFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        float a = xFade * yFade * vAlpha;
        if (a < 0.005) discard;
        gl_FragColor = vec4(vColor, a);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/**
 * 1982 Blade Runner Volumetric Searchlights (God Rays):
 * Sharp, dramatic cold steel-blue (#7aa8cc) & warm tungsten (#ffbe6b) shafts
 * slicing diagonally through dense canyon smog like Douglas Trumbull's miniature stages!
 */
function createSearchlightGodRays() {
  const group = new THREE.Group();
  const beams = [];

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x7aa8cc) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float fresnel = pow(max(0.0001, abs(dot(vNormalView, vViewDir))), 1.9);
        float along = smoothstep(0.0, 0.78, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        float smog = 0.70 + 0.30 * sin(vUv.y * 22.0 - uTime * 1.8 + vUv.x * 10.0);
        float alpha = fresnel * along * smog * 0.165;
        vec3 col = mix(uColor, vec3(0.98, 0.96, 0.92), pow(max(0.0001, vUv.y), 2.4) * 0.42);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const coneLen = 230;
  const coneGeo = new THREE.CylinderGeometry(14.5, 0.48, coneLen, 20, 1, true);
  coneGeo.translate(0, coneLen * 0.5, 0);

  const configs = [
    { pos: [-34, 46, -30], baseRot: [0.34, 0.14, -0.38], speed: 0.20, amp: 0.16, color: 0x62c4d4 },
    { pos: [36, 54, -40], baseRot: [0.30, -0.18, 0.40], speed: 0.17, amp: 0.20, color: 0x72d0dc },
    { pos: [-50, 74, -120], baseRot: [-0.24, 0.10, -0.32], speed: 0.22, amp: 0.15, color: 0x68c4d4 },
    { pos: [54, 70, -126], baseRot: [-0.26, -0.10, 0.34], speed: 0.18, amp: 0.18, color: 0xffbe6b },
    { pos: [-26, 3, -18], baseRot: [0.46, 0.0, -0.30], speed: 0.24, amp: 0.14, color: 0x66cedc },
    { pos: [26, 3, -16], baseRot: [0.42, 0.0, 0.32], speed: 0.21, amp: 0.15, color: 0x78d4e0 },
    { pos: [-58, 12, -74], baseRot: [0.18, 0.12, -0.44], speed: 0.15, amp: 0.12, color: 0x62c4d4 },
    { pos: [60, 14, -84], baseRot: [0.20, -0.12, 0.42], speed: 0.16, amp: 0.14, color: 0x62c4d4 },
    { pos: [-44, 52, 96], baseRot: [-0.24, 0.14, -0.34], speed: 0.18, amp: 0.15, color: 0x68c4d4 },
    { pos: [48, 48, 118], baseRot: [-0.28, -0.16, 0.36], speed: 0.15, amp: 0.16, color: 0xffbe6b },
  ];

  configs.forEach((cfg, idx) => {
    const beamMat = mat.clone();
    beamMat.uniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(cfg.color) },
    };
    const mesh = new THREE.Mesh(coneGeo, beamMat);
    mesh.position.set(...cfg.pos);
    mesh.rotation.set(...cfg.baseRot);
    group.add(mesh);

    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 8, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.color).multiplyScalar(1.9) })
    );
    bulb.position.set(...cfg.pos);
    group.add(bulb);

    beams.push({ mesh, mat: beamMat, cfg, phase: idx * 1.37 });
  });

  return { group, beams };
}

/**
 * Heavy Industrial Smog Layers drifting through the skyscraper canyon
 */
function createCanyonSmogSheets() {
  const group = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
    uGodzillaPos: { value: new THREE.Vector3(-24, 52, -88) },
    uGodzillaGlow: { value: 0.25 },
    uGhidorahPos: { value: new THREE.Vector3(26, 66, -102) },
    uGhidorahGlow: { value: 0.3 },
    uClashPos: { value: new THREE.Vector3(5, 58, -90) },
    uClashGlow: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms,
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
      uniform vec3 uGodzillaPos;
      uniform float uGodzillaGlow;
      uniform vec3 uGhidorahPos;
      uniform float uGhidorahGlow;
      uniform vec3 uClashPos;
      uniform float uClashGlow;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv;
        float n = fbm(uv * vec2(4.2, 2.2) + vec2(uTime * 0.038, -uTime * 0.015));
        float edgeX = smoothstep(0.0, 0.25, uv.x) * smoothstep(1.0, 0.75, uv.x);
        float edgeY = smoothstep(0.0, 0.28, uv.y) * smoothstep(1.0, 0.42, uv.y);
        float density = smoothstep(0.30, 0.84, n) * edgeX * edgeY;

        vec3 baseSmog = vec3(0.025, 0.038, 0.052);
        float dG = length(vWorldPos - uGodzillaPos);
        float dK = length(vWorldPos - uGhidorahPos);
        float dC = length(vWorldPos - uClashPos);

        vec3 col = baseSmog;
        col += vec3(0.05, 0.34, 0.72) * uGodzillaGlow * exp(-dG * 0.016) * 0.55;
        col += vec3(0.72, 0.42, 0.10) * uGhidorahGlow * exp(-dK * 0.015) * 0.55;
        col += vec3(0.30, 0.44, 0.58) * uClashGlow * exp(-dC * 0.020) * 0.48;

        // Warm low-street amber exhaust mist
        float low = smoothstep(22.0, 1.5, vWorldPos.y);
        col += vec3(0.14, 0.08, 0.03) * low * 0.38;

        float alpha = density * 0.125;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const layerConfigs = [
    { pos: [0, 26, -54], size: [155, 58] },
    { pos: [0, 38, -82], size: [185, 78] },
    { pos: [0, 52, -126], size: [230, 108] },
    { pos: [0, 12, -14], size: [66, 24] },
  ];

  for (const l of layerConfigs) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(l.size[0], l.size[1]), mat);
    plane.position.set(...l.pos);
    group.add(plane);
  }

  return { group, uniforms };
}

export function createEnvironmentAndGI(scene, renderer) {
  const envMap = buildProceduralHDREnvironment(renderer);
  scene.environment = envMap;
  scene.environmentIntensity = 0.42;

  // Deep Blade Runner teal-slate 1982 fog (matching Reference Images #1 & #3!)
  scene.fog = new THREE.FogExp2(0x040d12, 0.0028);

  // 1. Deep Chiaroscuro Hemisphere GI (cold teal-blue misty sky + pitch-dark wet street floor)
  const hemiLight = new THREE.HemisphereLight(0x285664, 0x070808, 0.46);
  scene.add(hemiLight);

  // 2. Crisp Cold Teal-Blue Back/Rim Key Light
  const keyLight = new THREE.DirectionalLight(0x6ec0d0, 1.05);
  keyLight.position.set(-62, 165, -45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 15;
  keyLight.shadow.camera.far = 350;
  keyLight.shadow.camera.left = -95;
  keyLight.shadow.camera.right = 95;
  keyLight.shadow.camera.top = 125;
  keyLight.shadow.camera.bottom = -45;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  // Warm tungsten-amber rim light from burning refineries & Tyrell horizon
  const backRimLight = new THREE.DirectionalLight(0xff9c3c, 0.68);
  backRimLight.position.set(78, 62, -155);
  scene.add(backRimLight);

  // 3. Strictly Two-Tone 1982 Street Indirect Bounce Lights (Warm Amber Tungsten + Cold Steel Blue)
  const neonBounceLights = [
    { pos: [-16, 8, 12], color: 0xffa042, intensity: 28, dist: 38 },   // Warm incandescent amber left
    { pos: [-14, 4.5, 6], color: 0xff8c2b, intensity: 24, dist: 30 },  // Yatai amber lantern spill
    { pos: [16, 9, 10], color: 0xffbe6b, intensity: 30, dist: 40 },    // Warm tungsten right signage
    { pos: [14, 7, -14], color: 0x7aa8cc, intensity: 26, dist: 40 },   // Cold steel searchlight bounce
    { pos: [-16, 11, -24], color: 0xff9436, intensity: 26, dist: 42 }, // Smoggy amber billboard spill
  ].map((cfg) => {
    const l = new THREE.PointLight(cfg.color, cfg.intensity, cfg.dist, 2.0);
    l.position.set(...cfg.pos);
    scene.add(l);
    return { light: l, baseIntensity: cfg.intensity, phase: Math.random() * 10 };
  });

  // 4. Dynamic Kaiju Global Illumination / Indirect Bounce Rig (physical decay = 2.0)
  // Godzilla GI shifts from molten volcanic orange-red at rest to Cherenkov blue during charge/clash!
  const godzillaCoreGI = new THREE.PointLight(0xff4a18, 95, 175, 2.0);
  godzillaCoreGI.position.set(-22, 52, -84);
  scene.add(godzillaCoreGI);

  const godzillaWallBounceGI = new THREE.PointLight(0x18a8ff, 55, 160, 2.0);
  godzillaWallBounceGI.position.set(-44, 44, -66);
  scene.add(godzillaWallBounceGI);

  const godzillaStreetBounceGI = new THREE.PointLight(0x1cbcff, 16, 115, 2.0);
  godzillaStreetBounceGI.position.set(-10, 16, -24);
  scene.add(godzillaStreetBounceGI);

  // King Ghidorah Smoked-Bronze / Molten-Gold Electric Bounce Cluster
  const ghidorahCoreGI = new THREE.PointLight(0xffaa28, 125, 185, 2.0);
  ghidorahCoreGI.position.set(24, 68, -96);
  scene.add(ghidorahCoreGI);

  const ghidorahWallBounceGI = new THREE.PointLight(0xe89022, 75, 165, 2.0);
  ghidorahWallBounceGI.position.set(50, 56, -72);
  scene.add(ghidorahWallBounceGI);

  const ghidorahStreetBounceGI = new THREE.PointLight(0xff9e2c, 18, 120, 2.0);
  ghidorahStreetBounceGI.position.set(12, 18, -26);
  scene.add(ghidorahStreetBounceGI);

  // Beam Clash Mid-Air Plasma GI
  const clashCoreGI = new THREE.PointLight(0xb8e2ff, 0, 200, 2.0);
  clashCoreGI.position.set(5, 58, -90);
  scene.add(clashCoreGI);

  const stormSky = createIlluminatedStormSky();
  scene.add(stormSky.mesh);

  const acidRain = createAcidRainSystem(13500);
  scene.add(acidRain.mesh);

  const canyonSmog = createCanyonSmogSheets();
  scene.add(canyonSmog.group);

  const searchlights = createSearchlightGodRays();
  scene.add(searchlights.group);

  const _magmaCol = new THREE.Color(0xff4410);
  const _cherenkovCol = new THREE.Color(0x18beff);

  function update(time, battleState) {
    const {
      godzillaGlow = 0.25,
      ghidorahGlow = 0.35,
      clashGlow = 0.0,
      chargeProgress = 0.0,
      beamPower = 0.0,
      godzillaEmitPos,
      ghidorahEmitPos,
      clashPos,
    } = battleState;

    for (let i = 0; i < neonBounceLights.length; i++) {
      const nb = neonBounceLights[i];
      const hum = 0.92 + 0.08 * Math.sin(time * 8.5 + nb.phase) + (Math.sin(time * 31.0 + nb.phase * 3.0) > 0.965 ? -0.3 : 0);
      nb.light.intensity = nb.baseIntensity * hum;
    }

    if (godzillaEmitPos) godzillaCoreGI.position.copy(godzillaEmitPos);
    if (ghidorahEmitPos) ghidorahCoreGI.position.copy(ghidorahEmitPos);
    if (clashPos) clashCoreGI.position.copy(clashPos);

    // Blend Godzilla GI smoothly from volcanic magma-red (normal/early charge) to Cherenkov cyan (full charge/beam)!
    const cherenkovMix = THREE.MathUtils.clamp(Math.max((chargeProgress - 0.25) * 1.35, beamPower), 0, 1);
    godzillaCoreGI.color.copy(_magmaCol).lerp(_cherenkovCol, cherenkovMix);
    godzillaWallBounceGI.color.copy(_magmaCol).lerp(_cherenkovCol, cherenkovMix);

    const gFlicker = 0.94 + 0.06 * Math.sin(time * 28.0);
    const kFlicker = 0.88 + 0.12 * Math.sin(time * 43.0 + 1.4);

    godzillaCoreGI.intensity = (120 + godzillaGlow * 680) * gFlicker;
    godzillaWallBounceGI.intensity = (75 + godzillaGlow * 480) * gFlicker;
    godzillaStreetBounceGI.intensity = (14 + godzillaGlow * 90) * gFlicker;

    ghidorahCoreGI.intensity = (145 + ghidorahGlow * 740) * kFlicker;
    ghidorahWallBounceGI.intensity = (85 + ghidorahGlow * 510) * kFlicker;
    ghidorahStreetBounceGI.intensity = (16 + ghidorahGlow * 95) * kFlicker;

    clashCoreGI.intensity = clashGlow * 1050 * (0.9 + 0.1 * Math.sin(time * 55.0));

    // Keep atmospheric fog deep 1982 Blade Runner teal-slate (Ref Images #1 & #3)
    const fogR = 0.011 + ghidorahGlow * 0.010 + (1 - cherenkovMix) * 0.004;
    const fogG = 0.032 + godzillaGlow * 0.010 + ghidorahGlow * 0.007 + clashGlow * 0.008;
    const fogB = 0.042 + cherenkovMix * godzillaGlow * 0.018 + clashGlow * 0.014;
    scene.fog.color.setRGB(fogR, fogG, fogB);

    for (const u of [stormSky.uniforms, acidRain.uniforms, canyonSmog.uniforms]) {
      u.uTime.value = time;
      u.uGodzillaGlow.value = 0.18 + godzillaGlow * 0.82;
      u.uGhidorahGlow.value = 0.22 + ghidorahGlow * 0.85;
      u.uClashGlow.value = clashGlow * 0.85;
      if (godzillaEmitPos) u.uGodzillaPos.value.copy(godzillaEmitPos);
      if (ghidorahEmitPos) u.uGhidorahPos.value.copy(ghidorahEmitPos);
      if (clashPos) u.uClashPos.value.copy(clashPos);
    }

    for (const b of searchlights.beams) {
      b.mat.uniforms.uTime.value = time;
      b.mesh.rotation.z = b.cfg.baseRot[2] + Math.sin(time * b.cfg.speed + b.phase) * b.cfg.amp;
      b.mesh.rotation.x = b.cfg.baseRot[0] + Math.cos(time * b.cfg.speed * 0.72 + b.phase) * (b.cfg.amp * 0.6);
    }
  }

  return {
    update,
    hemiLight,
    keyLight,
  };
}
