import * as THREE from 'three';

/**
 * Combat VFX & Kaiju Destruction System:
 * - Godzilla's High-Output Cherenkov Atomic Heat Ray (white-hot core + cyan volumetric outer plasma + helical shock rings)
 * - King Ghidorah's Triple Golden Gravity Beams (3 jagged rapidly-regenerated lightning beams + branching arcs)
 * - Mid-Air Beam Clash Core (blinding plasma vortex sphere + expanding translucent shockwave rings)
 * - Skyscraper Destruction Fireballs, Billowing Black Smoke Plumes, Embers, Sparks & Ash Debris
 */
export function createCombatVFX(textures, burningSites = []) {
  const group = new THREE.Group();

  // =========================================================================
  // 1. GODZILLA CHERENKOV ATOMIC HEAT RAY
  // =========================================================================
  const atomicBeamGroup = new THREE.Group();
  atomicBeamGroup.visible = false;
  group.add(atomicBeamGroup);

  // Unit-length cylinder along +Z (0..1) so we can orient via lookAt and scale Z to exact distance!
  const coreGeo = new THREE.CylinderGeometry(0.55, 1.05, 1.0, 16, 1, true);
  coreGeo.rotateX(Math.PI / 2);
  coreGeo.translate(0, 0, 0.5);

  const outerGeo = new THREE.CylinderGeometry(1.35, 3.0, 1.0, 20, 12, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, 0.5);

  const atomicCoreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec2 vUv;
      void main() {
        float pulse = 0.85 + 0.15 * sin(vUv.y * 42.0 - uTime * 38.0);
        float mach = pow(max(0.0001, 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 26.0)), 3.0);
        vec3 col = mix(vec3(0.08, 0.72, 1.0), vec3(0.78, 0.96, 1.0), 0.45 + mach * 0.4);
        // Sculpted deep-cyan Cherenkov HDR core (crisp electric blue-white beam!)
        gl_FragColor = vec4(col * 1.95 * pulse * uPower, uPower);
      }
    `,
  });

  const atomicOuterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Roaring plasma turbulence ripples along the beam
        float wave = sin(uv.y * 26.0 - uTime * 30.0 + uv.x * 12.56) * 0.22;
        p.xy *= 1.0 + wave;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float fresnel = pow(max(0.0001, abs(dot(vNormalV, vViewDir))), 1.35);
        float helix = 0.5 + 0.5 * sin(vUv.x * 18.85 + vUv.y * 34.0 - uTime * 34.0);
        float streaks = 0.6 + 0.4 * sin(vUv.y * 55.0 - uTime * 48.0);
        vec3 col = mix(vec3(0.02, 0.38, 1.25), vec3(0.18, 0.78, 1.45), helix * 0.7 + 0.3);
        float alpha = fresnel * (0.42 + 0.52 * helix) * streaks * uPower * 0.72;
        gl_FragColor = vec4(col * 1.25, alpha);
      }
    `,
  });

  const atomicCoreMesh = new THREE.Mesh(coreGeo, atomicCoreMat);
  const atomicOuterMesh = new THREE.Mesh(outerGeo, atomicOuterMat);
  atomicBeamGroup.add(atomicOuterMesh, atomicCoreMesh);

  // Expanding swirling Mach shockwave rings sliding along Godzilla's atomic beam
  const shockRings = [];
  const ringGeo = new THREE.TorusGeometry(2.8, 0.24, 8, 28);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.28, 1.35, 2.2),
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 7; i++) {
    const ring = new THREE.Mesh(ringGeo, ringMat.clone());
    atomicBeamGroup.add(ring);
    shockRings.push({ mesh: ring, offset: i / 7 });
  }

  // Mouth muzzle flare for Godzilla (compact & vibrant electric cyan)
  const godzillaFlare = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.sparkSprite,
      color: new THREE.Color(0.10, 0.95, 1.95),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  godzillaFlare.scale.set(6.5, 6.5, 1);
  group.add(godzillaFlare);

  // =========================================================================
  // 2. KING GHIDORAH TRIPLE GOLDEN GRAVITY BEAMS (PROCEDURAL LIGHTNING)
  // =========================================================================
  const gravityGroup = new THREE.Group();
  gravityGroup.visible = false;
  group.add(gravityGroup);

  const LIGHTNING_SEGS = 28;
  const gravityBeams = [];

  function createLightningRibbon(width, hdrColor) {
    // Strip of quads forming a volumetric lightning bolt ribbon (2 crossed ribbons per bolt so it looks 3D from every camera!)
    const segs = LIGHTNING_SEGS;
    const vertCount = (segs + 1) * 4;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      uvs[(i * 4 + 0) * 2] = 0; uvs[(i * 4 + 0) * 2 + 1] = t;
      uvs[(i * 4 + 1) * 2] = 1; uvs[(i * 4 + 1) * 2 + 1] = t;
      uvs[(i * 4 + 2) * 2] = 0; uvs[(i * 4 + 2) * 2 + 1] = t;
      uvs[(i * 4 + 3) * 2] = 1; uvs[(i * 4 + 3) * 2 + 1] = t;
      if (i < segs) {
        const a = i * 4;
        const b = (i + 1) * 4;
        // Ribbon A (horizontal cross)
        indices.push(a, a + 1, b, a + 1, b + 1, b);
        // Ribbon B (vertical cross)
        indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: hdrColor.clone() },
        uPower: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uPower;
        varying vec2 vUv;
        void main() {
          float center = 1.0 - abs(vUv.x - 0.5) * 2.0;
          float core = pow(max(0.0001, center), 2.2);
          vec3 col = mix(uColor, vec3(2.2, 1.75, 0.55), pow(max(0.0001, center), 4.5));
          gl_FragColor = vec4(col * uPower, core * uPower);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return { mesh, geo, mat, width, segs };
  }

  for (let b = 0; b < 3; b++) {
    const coreBolt = createLightningRibbon(0.75, new THREE.Color(2.15, 1.18, 0.08));
    const auraBolt = createLightningRibbon(1.85, new THREE.Color(1.05, 0.45, 0.03));
    const branchBolt = createLightningRibbon(0.38, new THREE.Color(1.85, 1.05, 0.08));
    gravityGroup.add(auraBolt.mesh, coreBolt.mesh, branchBolt.mesh);

    const flare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.sparkSprite,
        color: new THREE.Color(1.75, 0.95, 0.12),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      })
    );
    flare.scale.set(5.5, 5.5, 1);
    group.add(flare);

    gravityBeams.push({ coreBolt, auraBolt, branchBolt, flare, seed: b * 19.7 });
  }

  const _tmpDir = new THREE.Vector3();
  const _tmpSide1 = new THREE.Vector3();
  const _tmpSide2 = new THREE.Vector3();
  const _tmpUp = new THREE.Vector3(0, 1, 0);
  const _tmpP = new THREE.Vector3();

  function updateLightningGeometry(ribbon, start, end, time, seed, jitterAmp, isBranch = false) {
    const posAttr = ribbon.geo.attributes.position;
    const arr = posAttr.array;
    const segs = ribbon.segs;

    _tmpDir.subVectors(end, start);
    const len = _tmpDir.length();
    if (len < 0.01) return;
    _tmpDir.divideScalar(len);

    _tmpSide1.crossVectors(_tmpDir, _tmpUp);
    if (_tmpSide1.lengthSq() < 0.001) _tmpSide1.set(1, 0, 0);
    _tmpSide1.normalize();
    _tmpSide2.crossVectors(_tmpDir, _tmpSide1).normalize();

    // High-frequency quantized strobe time so lightning crackles like authentic Tokusatsu film frames!
    const snapT = Math.floor(time * 24.0) * 1.37 + seed;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      _tmpP.lerpVectors(start, end, t);

      // Zero jitter at mouth & clash point, wild jagged lightning zigzags along middle
      const env = Math.sin(t * Math.PI);
      const j1 = (Math.sin(i * 3.7 + snapT * 5.3) * 0.6 + Math.cos(i * 8.1 - snapT * 11.7) * 0.4) * jitterAmp * env;
      const j2 = (Math.cos(i * 4.3 + snapT * 6.9) * 0.6 + Math.sin(i * 9.7 + snapT * 9.1) * 0.4) * jitterAmp * env;

      if (isBranch) {
        // Branch spirals & forks slightly outward from the main bolt
        _tmpP.addScaledVector(_tmpSide1, j1 * 1.85 + Math.sin(t * 9.0 + snapT) * 2.8 * env);
        _tmpP.addScaledVector(_tmpSide2, j2 * 1.85 + Math.cos(t * 7.5 - snapT) * 2.8 * env);
      } else {
        _tmpP.addScaledVector(_tmpSide1, j1);
        _tmpP.addScaledVector(_tmpSide2, j2);
      }

      const w = ribbon.width * (0.65 + 0.5 * env);
      const base = i * 12;

      // Cross ribbon 1
      arr[base + 0] = _tmpP.x - _tmpSide1.x * w;
      arr[base + 1] = _tmpP.y - _tmpSide1.y * w;
      arr[base + 2] = _tmpP.z - _tmpSide1.z * w;

      arr[base + 3] = _tmpP.x + _tmpSide1.x * w;
      arr[base + 4] = _tmpP.y + _tmpSide1.y * w;
      arr[base + 5] = _tmpP.z + _tmpSide1.z * w;

      // Cross ribbon 2
      arr[base + 6] = _tmpP.x - _tmpSide2.x * w;
      arr[base + 7] = _tmpP.y - _tmpSide2.y * w;
      arr[base + 8] = _tmpP.z - _tmpSide2.z * w;

      arr[base + 9] = _tmpP.x + _tmpSide2.x * w;
      arr[base + 10] = _tmpP.y + _tmpSide2.y * w;
      arr[base + 11] = _tmpP.z + _tmpSide2.z * w;
    }

    posAttr.needsUpdate = true;
  }

  // =========================================================================
  // 3. MID-AIR BEAM CLASH PLASMA VORTEX & SHOCKWAVE
  // =========================================================================
  const clashGroup = new THREE.Group();
  clashGroup.visible = false;
  group.add(clashGroup);

  const clashCoreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        float disp = 1.0 + 0.16 * sin(position.x * 2.1 + uTime * 22.0) * cos(position.y * 2.3 - uTime * 19.0);
        vec4 mv = modelViewMatrix * vec4(position * disp, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float ndv = abs(dot(vNormalV, vViewDir));
        float swirl = 0.5 + 0.5 * sin(vPos.y * 1.4 + uTime * 18.0 + vPos.x * 1.2);
        vec3 blueSide = vec3(0.08, 0.95, 2.05);
        vec3 goldSide = vec3(2.05, 1.08, 0.12);
        vec3 col = mix(blueSide, goldSide, smoothstep(-2.4, 2.4, vPos.x) * 0.78 + swirl * 0.22);
        col = mix(col, vec3(1.95, 2.05, 2.2), pow(max(0.0001, ndv), 2.8));
        gl_FragColor = vec4(col * uPower, pow(max(0.0001, ndv), 0.95) * uPower);
      }
    `,
  });

  const clashSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 3), clashCoreMat);
  clashGroup.add(clashSphere);

  // Expanding concentric clash shockwave rings
  const clashRings = [];
  for (let i = 0; i < 3; i++) {
    const rMesh = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.5, 36),
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? new THREE.Color(0.22, 1.25, 2.2) : new THREE.Color(2.0, 1.15, 0.18),
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    clashGroup.add(rMesh);
    clashRings.push({ mesh: rMesh, phase: i / 3 });
  }

  // Sculpted clash radial bloom sprite (compact & vivid so both beams & kaiju faces stay crystal clear!)
  const clashHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.sparkSprite,
      color: new THREE.Color(0.75, 1.05, 1.45),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  clashHalo.scale.set(12, 12, 1);
  clashGroup.add(clashHalo);

  // =========================================================================
  // 4. DESTROYED SKYSCRAPER BLACK SMOKE & FIRE PLUMES
  // =========================================================================
  const sites = burningSites.length > 0 ? burningSites : [
    new THREE.Vector3(-44, 24, -78),
    new THREE.Vector3(-48, 38, -104),
    new THREE.Vector3(46, 30, -82),
    new THREE.Vector3(34, 34, -104),
    new THREE.Vector3(-12, 10, -72),
    new THREE.Vector3(16, 12, -88),
  ];

  const smokeCount = 150;
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const smokeInst = new THREE.InstancedBufferGeometry();
  smokeInst.index = smokeGeo.index;
  smokeInst.attributes.position = smokeGeo.attributes.position;
  smokeInst.attributes.uv = smokeGeo.attributes.uv;

  const sOrigin = new Float32Array(smokeCount * 3);
  const sSeed = new Float32Array(smokeCount * 3); // x: phase, y: speed, z: scale

  for (let i = 0; i < smokeCount; i++) {
    const site = sites[i % sites.length];
    sOrigin[i * 3 + 0] = site.x + (Math.random() - 0.5) * 9.0;
    sOrigin[i * 3 + 1] = site.y + (Math.random() - 0.5) * 4.0;
    sOrigin[i * 3 + 2] = site.z + (Math.random() - 0.5) * 9.0;
    sSeed[i * 3 + 0] = Math.random();
    sSeed[i * 3 + 1] = 0.08 + Math.random() * 0.09;
    sSeed[i * 3 + 2] = 9.0 + Math.random() * 14.0;
  }

  smokeInst.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(sOrigin, 3));
  smokeInst.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sSeed, 3));

  const smokeUniforms = {
    uTime: { value: 0 },
    uMap: { value: textures.smokeSprite },
    uGodzillaGlow: { value: 0.25 },
    uGhidorahGlow: { value: 0.3 },
    uClashGlow: { value: 0.0 },
  };

  const smokeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: smokeUniforms,
    vertexShader: `
      attribute vec3 aOrigin;
      attribute vec3 aSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        float life = fract(aSeed.x + uTime * aSeed.y);
        vLife = life;

        // Rising billowing smoke plume blown slightly by storm wind
        vec3 center = aOrigin + vec3(
          life * -16.0 + sin(uTime * 0.6 + aSeed.x * 12.0) * 3.5 * life,
          life * 52.0,
          life * 5.0 + cos(uTime * 0.5 + aSeed.x * 9.0) * 2.5 * life
        );
        vWorldPos = center;

        float size = aSeed.z * (0.55 + life * 2.35);
        // Camera-facing billboard
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float ang = aSeed.x * 6.28 + life * 1.4;
        float c = cos(ang), s = sin(ang);
        vec2 rot = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * size;
        vec3 wp = center + right * rot.x + up * rot.y;

        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uGodzillaGlow;
      uniform float uGhidorahGlow;
      uniform float uClashGlow;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float alpha = tex.a * smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.32, vLife);
        if (alpha < 0.01) discard;

        // Fiery orange-amber explosion core at base -> dense sooty black skyscraper smoke above!
        float fireMask = smoothstep(0.26, 0.02, vLife);
        vec3 fireCol = vec3(2.8, 0.95, 0.18);
        vec3 smokeCol = vec3(0.035, 0.048, 0.062);

        // Under-lit by kaiju battle glow!
        float leftBias = smoothstep(35.0, -35.0, vWorldPos.x);
        smokeCol += vec3(0.06, 0.32, 0.62) * uGodzillaGlow * leftBias * 0.6;
        smokeCol += vec3(0.65, 0.38, 0.06) * uGhidorahGlow * (1.0 - leftBias) * 0.6;
        smokeCol += vec3(0.32, 0.42, 0.52) * uClashGlow * 0.45;

        vec3 col = mix(smokeCol, fireCol, fireMask * tex.r);
        gl_FragColor = vec4(col, alpha * mix(0.62, 0.92, fireMask));
      }
    `,
  });

  const smokeMesh = new THREE.Mesh(smokeInst, smokeMat);
  smokeMesh.frustumCulled = false;
  group.add(smokeMesh);

  // =========================================================================
  // 5. FLYING EMBERS, ELECTRICAL SPARKS & CLASH SHOWER PARTICLES
  // =========================================================================
  const sparkCount = 900;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkSeeds = new Float32Array(sparkCount * 3);
  const sparkTypes = new Float32Array(sparkCount); // 0 = building ember, 1 = clash plasma spark

  for (let i = 0; i < sparkCount; i++) {
    const isClash = i >= 520;
    sparkTypes[i] = isClash ? 1.0 : 0.0;
    if (!isClash) {
      const site = sites[i % sites.length];
      sparkPositions[i * 3 + 0] = site.x + (Math.random() - 0.5) * 26;
      sparkPositions[i * 3 + 1] = site.y + Math.random() * 24;
      sparkPositions[i * 3 + 2] = site.z + (Math.random() - 0.5) * 26;
    } else {
      sparkPositions[i * 3 + 0] = (Math.random() - 0.5) * 2.0;
      sparkPositions[i * 3 + 1] = (Math.random() - 0.5) * 2.0;
      sparkPositions[i * 3 + 2] = (Math.random() - 0.5) * 2.0;
    }
    sparkSeeds[i * 3 + 0] = Math.random();
    sparkSeeds[i * 3 + 1] = 0.35 + Math.random() * 0.95;
    sparkSeeds[i * 3 + 2] = Math.random() * Math.PI * 2;
  }

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeeds, 3));
  sparkGeo.setAttribute('aType', new THREE.BufferAttribute(sparkTypes, 1));

  const sparkUniforms = {
    uTime: { value: 0 },
    uMap: { value: textures.sparkSprite },
    uClashPos: { value: new THREE.Vector3(2, 58, -94) },
    uClashPower: { value: 0 },
  };

  const sparkMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sparkUniforms,
    vertexShader: `
      attribute vec3 aSeed;
      attribute float aType;
      uniform float uTime;
      uniform vec3 uClashPos;
      uniform float uClashPower;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec3 wp = position;
        if (aType < 0.5) {
          // Wind-blown fiery embers & ash rising from burning skyscrapers & foreground street
          float t = fract(aSeed.x + uTime * 0.12 * aSeed.y);
          wp.x += -t * 28.0 + sin(uTime * 1.8 + aSeed.z) * 4.0;
          wp.y += t * 38.0;
          wp.z += t * 14.0 + cos(uTime * 1.4 + aSeed.z) * 3.0;
          vColor = mix(vec3(3.2, 1.35, 0.2), vec3(2.4, 0.45, 0.08), t);
          vAlpha = sin(t * 3.14159) * 0.85;
        } else {
          // Explosive radial spark shower bursting from mid-air beam clash!
          float t = fract(aSeed.x + uTime * 0.72 * aSeed.y);
          vec3 dir = normalize(vec3(
            cos(aSeed.z) * cos(aSeed.x * 6.28),
            sin(aSeed.x * 6.28) * 0.85 + 0.15,
            sin(aSeed.z) * cos(aSeed.x * 6.28)
          ));
          wp = uClashPos + dir * (t * 42.0) + vec3(0.0, -18.0 * t * t, 0.0);
          vColor = mix(vec3(0.55, 2.6, 4.2), vec3(4.0, 2.5, 0.45), step(0.5, aSeed.x));
          vAlpha = (1.0 - t) * uClashPower;
        }

        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aType < 0.5 ? 240.0 : 340.0) / max(8.0, -mv.z), 1.5, 14.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float a = tex.a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * tex.rgb, a);
      }
    `,
  });

  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  group.add(sparkPoints);

  // =========================================================================
  // 6. KING GHIDORAH 3-MOUTH GOLDEN CHARGE ORBS + GROUND SWEEP RAY
  // =========================================================================
  const chargeOrbMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        float spike = 1.0 + 0.22 * sin(position.x * 5.0 + uTime * 26.0) * cos(position.y * 5.5 - uTime * 22.0);
        vec4 mv = modelViewMatrix * vec4(position * spike, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float crackle = 0.5 + 0.5 * sin(vPos.x * 7.0 + vPos.y * 9.0 + uTime * 34.0);
        vec3 col = mix(vec3(2.2, 1.05, 0.08), vec3(2.8, 2.45, 1.1), pow(max(0.0001, ndv), 2.2) * 0.75 + crackle * 0.25);
        gl_FragColor = vec4(col * uPower, pow(max(0.0001, ndv), 0.75) * uPower);
      }
    `,
  });

  const chargeOrbGeo = new THREE.IcosahedronGeometry(1.55, 2);
  const chargeOrbs = [0, 1, 2].map(() => {
    const orb = new THREE.Mesh(chargeOrbGeo, chargeOrbMat);
    orb.visible = false;
    group.add(orb);
    return orb;
  });

  // Ground-sweeping golden gravity beam (when Ghidorah sweeps the street danger zone!)
  const sweepGroup = new THREE.Group();
  sweepGroup.visible = false;
  group.add(sweepGroup);
  const sweepCoreBolt = createLightningRibbon(0.95, new THREE.Color(2.4, 1.25, 0.10));
  const sweepAuraBolt = createLightningRibbon(2.35, new THREE.Color(1.4, 0.52, 0.04));
  const sweepImpactFlare = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.sparkSprite,
      color: new THREE.Color(2.4, 1.15, 0.15),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  sweepImpactFlare.scale.set(12, 12, 1);
  sweepGroup.add(sweepAuraBolt.mesh, sweepCoreBolt.mesh, sweepImpactFlare);

  // =========================================================================
  // 7. POOLED EXPLOSION SHOCKWAVE DOMES (BUILDING BLASTS & VICTORY FINISHER)
  // =========================================================================
  const explosionPool = [];
  const expSphereGeo = new THREE.SphereGeometry(1, 20, 16);
  const expRingGeo = new THREE.RingGeometry(0.75, 1.0, 36);
  expRingGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < 4; i++) {
    const container = new THREE.Group();
    container.visible = false;
    const sphereMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.15, 0.25),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 1.8, 2.6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sphere = new THREE.Mesh(expSphereGeo, sphereMat);
    const ring = new THREE.Mesh(expRingGeo, ringMat);
    container.add(sphere, ring);
    group.add(container);
    explosionPool.push({
      container,
      sphere,
      ring,
      sphereMat,
      ringMat,
      active: false,
      age: 0,
      duration: 1.2,
      maxRadius: 24,
    });
  }

  function triggerExplosion(pos, maxRadius = 26, mode = 'building') {
    const slot = explosionPool.find((e) => !e.active) || explosionPool[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = mode === 'finisher' ? 2.4 : 1.15;
    slot.maxRadius = maxRadius;
    slot.container.position.copy(pos);
    slot.container.visible = true;

    if (mode === 'finisher') {
      slot.sphereMat.color.setRGB(0.65, 1.75, 2.65);
      slot.ringMat.color.setRGB(2.4, 1.55, 0.35);
    } else if (mode === 'pushback') {
      slot.sphereMat.color.setRGB(2.4, 1.05, 0.16);
      slot.ringMat.color.setRGB(2.2, 0.55, 0.12);
    } else {
      slot.sphereMat.color.setRGB(2.3, 0.95, 0.18);
      slot.ringMat.color.setRGB(2.0, 1.25, 0.28);
    }
  }

  // =========================================================================
  // UPDATE LOOP
  // =========================================================================
  const _gStart = new THREE.Vector3();
  const _clashPt = new THREE.Vector3();

  function update(time, battleState, godzillaMouthPos, ghidorahMouthPositions, dt = 0.016) {
    const {
      phase = 'idle',
      beamPower = 0,
      chargeProgress = 0,
      godzillaGlow = 0.25,
      ghidorahGlow = 0.3,
      clashGlow = 0,
      godzillaSurge = 0,
      ghidorahSurge = 0,
      sweepBeamActive = false,
      sweepBeamTarget = null,
      targetPos,
    } = battleState;

    if (targetPos) _clashPt.copy(targetPos);
    else _clashPt.set(5.5, 58, -90);

    // Subtle organic struggle oscillation at the mid-air clash point!
    const oscScale = phase === 'clash' ? 1.8 : 2.6;
    _clashPt.x += Math.sin(time * 4.8) * oscScale;
    _clashPt.y += Math.cos(time * 3.5) * (oscScale * 0.6);

    // --- 1. Godzilla Cherenkov Atomic Breath ---
    if (beamPower > 0.02 && godzillaMouthPos) {
      atomicBeamGroup.visible = true;
      _gStart.copy(godzillaMouthPos);
      const dist = _gStart.distanceTo(_clashPt);
      atomicBeamGroup.position.copy(_gStart);
      atomicBeamGroup.lookAt(_clashPt);

      const widthScale = (0.48 + beamPower * 0.82) * (1.0 + godzillaSurge * 0.55);
      atomicCoreMesh.scale.set(widthScale, widthScale, dist);
      atomicOuterMesh.scale.set(widthScale, widthScale, dist);
      atomicCoreMat.uniforms.uTime.value = time;
      atomicCoreMat.uniforms.uPower.value = beamPower * (1.0 + godzillaSurge * 0.35);
      atomicOuterMat.uniforms.uTime.value = time;
      atomicOuterMat.uniforms.uPower.value = beamPower * (1.0 + godzillaSurge * 0.35);

      for (const r of shockRings) {
        const prog = (r.offset + time * (1.65 + godzillaSurge * 1.1)) % 1.0;
        r.mesh.position.set(0, 0, prog * dist);
        const s = (0.55 + prog * 1.35) * widthScale;
        r.mesh.scale.set(s, s, 1);
        r.mesh.material.opacity = Math.sin(prog * Math.PI) * beamPower * 0.72;
      }
    } else {
      atomicBeamGroup.visible = false;
    }

    // Godzilla mouth glow flare (compact & vivid electric cyan)
    const gFlareStr = Math.max(chargeProgress * 0.65, beamPower * (0.9 + godzillaSurge * 0.3));
    if (godzillaMouthPos && gFlareStr > 0.04) {
      godzillaFlare.visible = true;
      godzillaFlare.position.copy(godzillaMouthPos);
      const sz = 3.2 + gFlareStr * 5.2 + Math.sin(time * 36) * 0.5;
      godzillaFlare.scale.set(sz, sz, 1);
      godzillaFlare.material.opacity = Math.min(0.84, gFlareStr);
    } else {
      godzillaFlare.visible = false;
    }

    // --- 2. King Ghidorah 3-Mouth Golden Charge Orbs & Triple Gravity Beams ---
    chargeOrbMat.uniforms.uTime.value = time;
    const orbPower = phase === 'charge' ? THREE.MathUtils.smoothstep(chargeProgress, 0.08, 0.95) : (beamPower > 0.02 ? 0.55 : 0);
    chargeOrbMat.uniforms.uPower.value = orbPower;

    if (ghidorahMouthPositions && ghidorahMouthPositions.length === 3) {
      for (let i = 0; i < 3; i++) {
        const orb = chargeOrbs[i];
        if (orbPower > 0.03) {
          orb.visible = true;
          orb.position.copy(ghidorahMouthPositions[i]);
          const sc = (0.45 + orbPower * 1.45) * (0.9 + 0.15 * Math.sin(time * 28 + i * 2.1));
          orb.scale.setScalar(sc);
          orb.rotation.set(time * 3.1 + i, time * 4.2, time * 2.2);
        } else {
          orb.visible = false;
        }
      }
    }

    const ghidorahFire = beamPower > 0.02 || (phase === 'charge' && chargeProgress > 0.78);
    const kPower = beamPower > 0.02
      ? beamPower * (1.0 + ghidorahSurge * 0.42)
      : THREE.MathUtils.smoothstep(chargeProgress, 0.78, 1.0) * 0.6;

    if (ghidorahFire && ghidorahMouthPositions && ghidorahMouthPositions.length === 3) {
      gravityGroup.visible = true;
      for (let i = 0; i < 3; i++) {
        const b = gravityBeams[i];
        const mPos = ghidorahMouthPositions[i];
        const endPt = _clashPt.clone();
        if (beamPower < 0.05) {
          endPt.lerp(mPos, 0.45);
          endPt.y -= 5.0;
        }
        const jitter = 2.6 + ghidorahSurge * 1.4;
        updateLightningGeometry(b.coreBolt, mPos, endPt, time, b.seed, jitter, false);
        updateLightningGeometry(b.auraBolt, mPos, endPt, time, b.seed + 0.5, jitter * 1.2, false);
        updateLightningGeometry(b.branchBolt, mPos, endPt, time, b.seed + 7.1, jitter * 1.55, true);

        const strobe = 0.82 + 0.18 * Math.sin(time * 52.0 + i * 2.1);
        b.coreBolt.mat.uniforms.uPower.value = kPower * strobe;
        b.auraBolt.mat.uniforms.uPower.value = kPower * 0.78 * strobe;
        b.branchBolt.mat.uniforms.uPower.value = kPower * 0.62 * strobe;

        b.flare.visible = true;
        b.flare.position.copy(mPos);
        const fs = 5.5 + kPower * 9.5;
        b.flare.scale.set(fs, fs, 1);
        b.flare.material.opacity = Math.min(0.95, kPower);
      }
    } else {
      gravityGroup.visible = false;
      for (let i = 0; i < 3; i++) {
        const b = gravityBeams[i];
        if (chargeProgress > 0.12 && ghidorahMouthPositions && ghidorahMouthPositions[i]) {
          b.flare.visible = true;
          b.flare.position.copy(ghidorahMouthPositions[i]);
          const fs = 3.5 + chargeProgress * 7.5;
          b.flare.scale.set(fs, fs, 1);
          b.flare.material.opacity = chargeProgress * 0.85;
        } else {
          b.flare.visible = false;
        }
      }
    }

    // --- 2B. Ground-Sweeping Golden Gravity Ray (Hazard Attack!) ---
    if (sweepBeamActive && sweepBeamTarget && ghidorahMouthPositions && ghidorahMouthPositions[1]) {
      sweepGroup.visible = true;
      const src = ghidorahMouthPositions[1]; // Center alpha head fires street sweep!
      updateLightningGeometry(sweepCoreBolt, src, sweepBeamTarget, time, 91.3, 2.2, false);
      updateLightningGeometry(sweepAuraBolt, src, sweepBeamTarget, time, 93.7, 2.8, false);
      const st = 0.85 + 0.15 * Math.sin(time * 60.0);
      sweepCoreBolt.mat.uniforms.uPower.value = 1.15 * st;
      sweepAuraBolt.mat.uniforms.uPower.value = 0.85 * st;
      sweepImpactFlare.position.copy(sweepBeamTarget).add(new THREE.Vector3(0, 1.4, 0));
      const impSz = 9 + Math.sin(time * 42) * 2.5;
      sweepImpactFlare.scale.set(impSz, impSz, 1);
    } else {
      sweepGroup.visible = false;
    }

    // --- 3. Mid-Air Clash Plasma Vortex ---
    if (clashGlow > 0.03) {
      clashGroup.visible = true;
      clashGroup.position.copy(_clashPt);
      const surge = Math.max(godzillaSurge, ghidorahSurge);
      const s = 0.65 + clashGlow * 0.9 + surge * 0.45 + Math.sin(time * 40.0) * 0.08;
      clashSphere.scale.setScalar(s);
      clashSphere.rotation.set(time * 2.5, time * 3.8, time * 1.7);
      clashCoreMat.uniforms.uTime.value = time;
      clashCoreMat.uniforms.uPower.value = clashGlow * (1.0 + surge * 0.25);

      const haloSz = 8.5 + clashGlow * 7.5 + surge * 4.0 + Math.sin(time * 48) * 1.2;
      clashHalo.scale.set(haloSz, haloSz, 1);
      clashHalo.material.opacity = Math.min(0.75, clashGlow * 0.58 + surge * 0.15);

      for (const cr of clashRings) {
        const prog = (cr.phase + time * (1.1 + surge * 0.8)) % 1.0;
        const rs = 0.6 + prog * (4.5 + surge * 2.0);
        cr.mesh.scale.setScalar(rs);
        cr.mesh.rotation.set(time * 1.4 + cr.phase * 4, time * 2.1, cr.phase * 3);
        cr.mesh.material.opacity = (1.0 - prog) * clashGlow * 0.72;
      }
    } else {
      clashGroup.visible = false;
    }

    // --- 4. Pooled Explosion Shockwave Domes ---
    for (const exp of explosionPool) {
      if (!exp.active) continue;
      exp.age += dt;
      const t = exp.age / exp.duration;
      if (t >= 1.0) {
        exp.active = false;
        exp.container.visible = false;
      } else {
        const easeOut = 1.0 - Math.pow(1.0 - t, 3.0);
        const rad = 1.5 + easeOut * exp.maxRadius;
        exp.sphere.scale.setScalar(rad * 0.68);
        exp.ring.scale.setScalar(rad * 1.28);
        exp.sphereMat.opacity = Math.pow(1.0 - t, 1.5) * 0.72;
        exp.ringMat.opacity = Math.pow(1.0 - t, 1.2) * 0.85;
      }
    }

    // --- 5. Smoke, Fire & Sparks ---
    smokeUniforms.uTime.value = time;
    smokeUniforms.uGodzillaGlow.value = 0.25 + godzillaGlow * 1.4;
    smokeUniforms.uGhidorahGlow.value = 0.3 + ghidorahGlow * 1.4;
    smokeUniforms.uClashGlow.value = clashGlow * 1.6;

    sparkUniforms.uTime.value = time;
    sparkUniforms.uClashPos.value.copy(_clashPt);
    sparkUniforms.uClashPower.value = clashGlow;

    return _clashPt;
  }

  return {
    group,
    update,
    triggerExplosion,
  };
}
