import * as THREE from 'three';

// ============================================================================
// DETERMINISTIC 3D NOISE & MINUS-ZERO (-0.0) PROCEDURAL SCULPTING ENGINE
// ============================================================================

function hash3(ix, iy, iz) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3(x, y, z, octaves = 3) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += noise3(x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return val / norm;
}

// Sharp volcanic basalt / scarred osteoderm ridge noise
function ridged3(x, y, z, octaves = 3) {
  let val = 0;
  let amp = 0.55;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(noise3(x * freq, y * freq, z * freq) * 2.0 - 1.0);
    val += n * n * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.13;
  }
  return val / norm;
}

/**
 * Sculpts any base BufferGeometry with anatomical shaping + multi-frequency
 * 3D ridged volcanic osteoderm displacement + baked vertex-color cavity AO.
 */
function sculptGeometry(
  geometry,
  {
    scale = [1, 1, 1],
    ridgeAmp = 0.16,
    ridgeFreq = 0.45,
    fbmAmp = 0.08,
    fbmFreq = 0.9,
    seed = 0,
    shapeFn = null,
    aoMin = 0.54,
    aoMax = 1.14,
    sharpness = 1.0,
  } = {}
) {
  geometry.computeVertexNormals();
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  const sx = scale[0];
  const sy = scale[1];
  const sz = scale[2];
  const ox = seed * 17.31;
  const oy = seed * 29.73;
  const oz = seed * 43.19;

  for (let i = 0; i < count; i++) {
    let x = pos.getX(i) * sx;
    let y = pos.getY(i) * sy;
    let z = pos.getZ(i) * sz;

    if (shapeFn) {
      const res = shapeFn(x, y, z);
      if (res) {
        x = res[0];
        y = res[1];
        z = res[2];
      }
    }

    // Approximate outward normal after scaling
    let nx = norm.getX(i) / (sx || 1);
    let ny = norm.getY(i) / (sy || 1);
    let nz = norm.getZ(i) / (sz || 1);
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    const rRaw = ridged3(x * ridgeFreq + ox, y * ridgeFreq + oy, z * ridgeFreq + oz, 3);
    const r = sharpness !== 1.0 ? Math.pow(Math.max(0.0001, rRaw), sharpness) : rRaw;
    const f = fbm3(x * fbmFreq - oz, y * fbmFreq + ox, z * fbmFreq - oy, 2);

    // Asymmetric jagged volcanic obsidian osteoderm plates & deep magma crevices
    const ridgeDelta = (r - 0.40) * ridgeAmp + (f - 0.5) * fbmAmp;

    x += nx * ridgeDelta;
    y += ny * ridgeDelta;
    z += nz * ridgeDelta;

    pos.setXYZ(i, x, y, z);

    // Bake deep cavity darkening & sharp obsidian basalt ridge highlights
    const ao = THREE.MathUtils.clamp(aoMin + r * (aoMax - aoMin), 0.46, 1.18);
    colors[i * 3] = ao * 0.97;
    colors[i * 3 + 1] = ao * 0.98;
    colors[i * 3 + 2] = ao * 1.02;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Lightweight self-contained non-indexed BufferGeometry merger ensuring
 * uniform position, normal, uv, and vertex color attributes.
 */
function mergeGeometries(geos) {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.attributes.position.count;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const c = g.attributes.color;
    const cnt = p.count;

    for (let i = 0; i < cnt; i++) {
      const v3 = (offset + i) * 3;
      const v2 = (offset + i) * 2;
      positions[v3] = p.getX(i);
      positions[v3 + 1] = p.getY(i);
      positions[v3 + 2] = p.getZ(i);

      normals[v3] = n.getX(i);
      normals[v3 + 1] = n.getY(i);
      normals[v3 + 2] = n.getZ(i);

      if (u) {
        uvs[v2] = u.getX(i);
        uvs[v2 + 1] = u.getY(i);
      }
      if (c) {
        colors[v3] = c.getX(i);
        colors[v3 + 1] = c.getY(i);
        colors[v3 + 2] = c.getZ(i);
      } else {
        colors[v3] = 0.92;
        colors[v3 + 1] = 0.95;
        colors[v3 + 2] = 1.0;
      }
    }
    offset += cnt;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingSphere();
  return out;
}

// ============================================================================
// PROCEDURAL MINUS-ZERO OBSIDIAN SWORD-CRYSTAL DORSAL FIN GEOMETRY & TEXTURES
// ============================================================================

/**
 * Builds a lightweight curved 3D volcanic fissure ribbon hugging a surface path
 * with subtle jagged volcanic kinks and UVs (0..1 across width, 0..1 along length).
 */
function createFissureCrackGeometry(pathPoints, halfWidths, normalDirs, seed = 1) {
  const n = pathPoints.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  const pPrev = new THREE.Vector3();
  const pCur = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const outNorm = new THREE.Vector3();
  const sideVec = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pCur.set(pathPoints[i][0], pathPoints[i][1], pathPoints[i][2]);
    if (i === 0) {
      pNext.set(pathPoints[1][0], pathPoints[1][1], pathPoints[1][2]);
      tangent.subVectors(pNext, pCur).normalize();
    } else if (i === n - 1) {
      pPrev.set(pathPoints[n - 2][0], pathPoints[n - 2][1], pathPoints[n - 2][2]);
      tangent.subVectors(pCur, pPrev).normalize();
    } else {
      pPrev.set(pathPoints[i - 1][0], pathPoints[i - 1][1], pathPoints[i - 1][2]);
      pNext.set(pathPoints[i + 1][0], pathPoints[i + 1][1], pathPoints[i + 1][2]);
      tangent.subVectors(pNext, pPrev).normalize();
    }

    const nd = normalDirs[Math.min(i, normalDirs.length - 1)];
    outNorm.set(nd[0], nd[1], nd[2]).normalize();
    sideVec.crossVectors(tangent, outNorm);
    if (sideVec.lengthSq() < 0.0001) {
      sideVec.set(1, 0, 0);
    } else {
      sideVec.normalize();
    }

    const hw = halfWidths[Math.min(i, halfWidths.length - 1)];
    // Jagged volcanic fissure offset along ribbon
    const kink = (i > 0 && i < n - 1 ? (hash3(seed * 17 + i, i * 11, seed) - 0.5) * 0.55 * hw : 0);

    const lx = pCur.x + sideVec.x * (-hw + kink);
    const ly = pCur.y + sideVec.y * (-hw + kink);
    const lz = pCur.z + sideVec.z * (-hw + kink);

    const rx = pCur.x + sideVec.x * (hw + kink);
    const ry = pCur.y + sideVec.y * (hw + kink);
    const rz = pCur.z + sideVec.z * (hw + kink);

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, t, 1, t);

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates dedicated procedural textures for Godzilla's razor-sharp obsidian sword dorsal fins.
 * UV.y maps 0.0 (molten magma basalt root) -> 1.0 (razor-sharp crystal sword tips).
 * emissiveMap is a LINEAR 3-channel dual-state mask:
 *   R = smoldering molten lava root & deep volcanic crack mask (glows #ff3800-#ff7800 at rest)
 *   G = electric Cherenkov internal crystal vein network (ignites during charge/clash)
 *   B = razor sword edge & crystal apex blaze mask (blinding #0ec8ff-#6ef2ff at peak charge)
 */
function createCoralFinTextures() {
  const size = 256;
  const mapC = document.createElement('canvas');
  const emC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  mapC.width = emC.width = bumpC.width = size;
  mapC.height = emC.height = bumpC.height = size;

  const mCtx = mapC.getContext('2d');
  const eCtx = emC.getContext('2d');
  const bCtx = bumpC.getContext('2d');

  const mImg = mCtx.createImageData(size, size);
  const eImg = eCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    // Canvas y=0 corresponds to UV v=1 (crystal tips) in WebGL (flipY=true)
    const v = 1.0 - y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const idx = (y * size + x) * 4;

      // Sharp vertical crystal sword flutes + fractured volcanic obsidian strata
      const flute = Math.pow(0.5 + 0.5 * Math.sin(u * Math.PI * 18.0 + noise3(u * 9, v * 6, 1.3) * 2.1), 1.85);
      const strata = ridged3(u * 7.2, v * 11.5, 2.7, 3);
      const veins = Math.pow(Math.max(0.0001, ridged3(u * 13.0, v * 8.0, 5.1, 2)), 2.2);
      const lavaCracks = Math.pow(Math.max(0.0001, ridged3(u * 9.5, v * 6.5, 8.9, 3)), 2.6);

      // Albedo: dark volcanic obsidian charcoal rock -> sharp frosted volcanic-quartz edges
      const tipEdge = THREE.MathUtils.smoothstep(v, 0.35, 0.96);
      const rootChar = THREE.MathUtils.smoothstep(0.32, 0.0, v);
      const lum = 15 + tipEdge * 44 + flute * 26 + strata * 22;
      mImg.data[idx] = Math.min(255, Math.floor(lum * 0.88 + rootChar * lavaCracks * 42));
      mImg.data[idx + 1] = Math.min(255, Math.floor(lum * 0.92 + rootChar * lavaCracks * 12));
      mImg.data[idx + 2] = Math.min(255, Math.floor(lum * 1.04));
      mImg.data[idx + 3] = 255;

      // Bump: deep carved crystalline sword facets & jagged basalt ridges
      const bVal = Math.min(255, Math.max(0, Math.floor((flute * 0.56 + strata * 0.44) * 255)));
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // Channel R: Molten Magma Root Glow Mask (intense at root v=0..0.38, volcanic veins up to 0.68)
      const rootBase = THREE.MathUtils.smoothstep(0.46, 0.03, v);
      const rootVeinReach = THREE.MathUtils.smoothstep(0.72, 0.14, v) * lavaCracks;
      const magmaMask = THREE.MathUtils.clamp(rootBase * (0.68 + 0.52 * strata) + rootVeinReach * 0.92, 0, 1);

      // Channel G: Electric Cherenkov Vein Network (sweeps from root through mid-blade)
      const chRoot = THREE.MathUtils.smoothstep(v, 0.06, 0.38);
      const veinMask = THREE.MathUtils.clamp(chRoot * (0.24 + veins * 0.88 + flute * 0.32), 0, 1);

      // Channel B: Crystal Sword Razor Tip & Bevel Blaze
      const tipMask = THREE.MathUtils.clamp(
        THREE.MathUtils.smoothstep(v, 0.52, 0.96) * (0.72 + flute * 0.38) + THREE.MathUtils.smoothstep(v, 0.80, 0.99) * 0.45,
        0,
        1
      );

      eImg.data[idx] = Math.floor(magmaMask * 255);
      eImg.data[idx + 1] = Math.floor(veinMask * 255);
      eImg.data[idx + 2] = Math.floor(tipMask * 255);
      eImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(mapC);
  map.colorSpace = THREE.SRGBColorSpace;
  // Keep emissiveMap in linear NoColorSpace so RGB channels act as exact shader masks!
  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.colorSpace = THREE.NoColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpC);

  for (const t of [map, emissiveMap, bumpMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
  }

  return { map, emissiveMap, bumpMap };
}

/**
 * Creates a PBR obsidian dorsal fin material with dual-state onBeforeCompile shader:
 * - Idle/Roar: Dark razor obsidian rock with smoldering molten red-orange (#ff3800-#ff7800) roots
 * - Charge/Clash/Victory: Seamless transition into blinding Cherenkov electric cyan-blue (#0ec8ff-#6ef2ff)
 */
function createDualStateFinMaterial(finTextures) {
  const uniforms = {
    uMagmaIntensity: { value: 1.55 },
    uCherenkov: { value: 0.0 },
    uCherenkovIntensity: { value: 0.0 },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x161920),
    map: finTextures.map,
    bumpMap: finTextures.bumpMap,
    bumpScale: 1.55,
    emissiveMap: finTextures.emissiveMap,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0.0,
    roughness: 0.26,
    metalness: 0.42,
    envMapIntensity: 1.45,
  });

  mat.customProgramCacheKey = () => 'godzilla-obsidian-dual-fin-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMagmaIntensity = uniforms.uMagmaIntensity;
    shader.uniforms.uCherenkov = uniforms.uCherenkov;
    shader.uniforms.uCherenkovIntensity = uniforms.uCherenkovIntensity;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <emissivemap_pars_fragment>',
        `#include <emissivemap_pars_fragment>
        uniform float uMagmaIntensity;
        uniform float uCherenkov;
        uniform float uCherenkovIntensity;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          vec4 finMask = texture2D( emissiveMap, vEmissiveMapUv );
          float magmaMask = finMask.r;
          float veinMask = finMask.g;
          float tipMask = finMask.b;
          float chMix = clamp(uCherenkov, 0.0, 1.0);
          vec3 magmaCol = mix(vec3(0.95, 0.08, 0.0), vec3(1.15, 0.26, 0.02), clamp(magmaMask, 0.0, 1.0));
          vec3 cherenkovCol = mix(vec3(0.02, 0.48, 1.0), vec3(0.24, 0.85, 1.0), clamp(tipMask * 0.72 + chMix * 0.28, 0.0, 1.0));
          float rootMagmaAmt = pow(max(0.0001, magmaMask), 2.2) * uMagmaIntensity * 0.58 * (1.0 - chMix * 0.88);
          float cherenkovAmt = (veinMask * 0.72 + tipMask * 0.92 + magmaMask * 0.35) * uCherenkovIntensity * 0.46;
          totalEmissiveRadiance = magmaCol * rootMagmaAmt + cherenkovCol * cherenkovAmt;
        #endif`
      );
  };

  return { mat, uniforms };
}

/**
 * Builds a true 3D multi-pronged, razor-sharp beveled sword-crystal dorsal spire.
 * Local space: +Y = outward height from spine (0..1.24), +Z = forward, -Z = swept backward.
 * Watertight 4-ring sculpted blade with zero foldovers and UV.y = 0 (root) -> 1 (razor tips).
 */
function createCoralFinGeometry(seed = 1, variant = 'main') {
  const j = (k, amp = 0.07) => (hash3(seed * 13 + k, k * 7, seed * 3) - 0.5) * 2 * amp;

  // Aggressive skyward-sweeping serrated obsidian sword/crystal spire contours
  let contour;
  if (variant === 'main') {
    contour = [
      [0.44, -0.08],
      [0.41 + j(1, 0.03), 0.14],
      [0.37 + j(2, 0.04), 0.30 + j(3, 0.04)], // lower front razor barb
      [0.21, 0.22],
      [0.30 + j(4, 0.05), 0.56 + j(5, 0.05)], // mid front crystal fang
      [0.13, 0.45],
      [0.18 + j(6, 0.05), 0.84 + j(7, 0.05)], // upper front sword spire
      [0.02, 0.70],
      [0.01 + j(8, 0.04), 1.04 + j(9, 0.04)], // towering sub-apex crystal blade
      [-0.08, 0.88],
      [-0.22 + j(10, 0.04), 1.24 + j(11, 0.04)], // COLOSSAL RAZOR OBSIDIAN SWORD APEX!
      [-0.18, 0.86],
      [-0.48 + j(12, 0.06), 0.96 + j(13, 0.05)], // upper rear sweeping sword prong
      [-0.27, 0.64],
      [-0.60 + j(14, 0.06), 0.68 + j(15, 0.05)], // mid rear serrated crystal blade
      [-0.33, 0.40],
      [-0.58 + j(16, 0.05), 0.38 + j(17, 0.04)], // lower rear obsidian spur
      [-0.35, 0.18],
      [-0.50 + j(18, 0.04), 0.12],
      [-0.48, -0.08],
    ];
  } else if (variant === 'flank') {
    contour = [
      [0.34, -0.06],
      [0.30 + j(1, 0.04), 0.28],
      [0.16, 0.21],
      [0.21 + j(2, 0.05), 0.64 + j(3, 0.05)],
      [0.05, 0.52],
      [-0.17 + j(4, 0.05), 1.16 + j(5, 0.05)], // razor crystal dagger peak
      [-0.16, 0.76],
      [-0.46 + j(6, 0.06), 0.82 + j(7, 0.05)],
      [-0.26, 0.48],
      [-0.50 + j(8, 0.05), 0.44 + j(9, 0.04)],
      [-0.29, 0.20],
      [-0.40, -0.06],
    ];
  } else {
    // Sleek swept-back razor tail sword spine
    contour = [
      [0.30, -0.06],
      [0.21 + j(1, 0.04), 0.38],
      [0.07, 0.30],
      [-0.25 + j(2, 0.05), 1.14 + j(3, 0.04)],
      [-0.22, 0.68],
      [-0.54 + j(4, 0.05), 0.70 + j(5, 0.04)],
      [-0.30, 0.36],
      [-0.48 + j(6, 0.04), 0.24],
      [-0.38, -0.06],
    ];
  }

  // Curved interior skeletal axis inside the fin
  const axisPt = (t) => {
    const tc = THREE.MathUtils.clamp(t, 0, 1);
    return [
      THREE.MathUtils.lerp(0.02, -0.17, tc * tc),
      THREE.MathUtils.lerp(0.02, 0.62, tc),
    ];
  };

  const ringCount = 4; // 0: thick volcanic root spine, 1: fluted mid-rib, 2: razor crystal bevel, 3: sword edge
  const ringFrac = [0.0, 0.46, 0.84, 1.0];
  const ringThick = [0.155, 0.088, 0.022, 0.0];
  const ringV = [0.02, 0.36, 0.80, 1.0];

  const n = contour.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Build both +X (side = +1) and -X (side = -1) sculpted faces
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side = sideIdx === 0 ? 1 : -1;
    const baseVert = positions.length / 3;

    for (let r = 0; r < ringCount; r++) {
      const frac = ringFrac[r];
      const baseT = ringThick[r];
      const vCoord = ringV[r];

      for (let i = 0; i < n; i++) {
        const [pz, py] = contour[i];
        const tAxis = THREE.MathUtils.clamp((py + 0.08) / 1.32, 0, 1);
        const [az, ay] = axisPt(tAxis);

        const z = THREE.MathUtils.lerp(az, pz, frac);
        const y = THREE.MathUtils.lerp(ay, py, frac);

        // Rugged volcanic bone at root -> sharp faceted crystal flutes -> razor sword edge
        const rootScale = THREE.MathUtils.lerp(1.38, 0.34, tAxis);
        const fluteWave =
          r === 1 || r === 2
            ? 1.0 + 0.38 * Math.sin(i * 2.1 + seed) + (ridged3(z * 5.5 + seed, y * 5.5, side, 2) - 0.5) * 0.48
            : 1.0 + (ridged3(z * 4 + seed, y * 4, side, 2) - 0.5) * 0.25;
        const x = side * baseT * rootScale * fluteWave;

        // Slight jagged crystal facet warp
        const jitterZ = r > 0 && r < 3 ? (noise3(z * 6.5, y * 6.5, seed) - 0.5) * 0.024 : 0;

        positions.push(x, y, z + jitterZ);
        // Map UV.y strictly from 0 (molten root) to 1 (razor crystal tips)
        const vFinal = THREE.MathUtils.clamp(tAxis * 0.78 + vCoord * 0.24, 0, 1);
        uvs.push(i / (n - 1), vFinal);
      }
    }

    // Triangulate quads between adjacent rings
    for (let r = 0; r < ringCount - 1; r++) {
      for (let i = 0; i < n - 1; i++) {
        const a = baseVert + r * n + i;
        const b = baseVert + r * n + i + 1;
        const c = baseVert + (r + 1) * n + i + 1;
        const d = baseVert + (r + 1) * n + i;
        if (side > 0) {
          indices.push(a, d, c, a, c, b);
        } else {
          indices.push(a, c, d, a, b, c);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  // Add razor flanking crystalline obsidian sub-shards fused to the lower flanks of 'main' fins
  if (variant === 'main') {
    const parts = [geo];
    for (let s = -1; s <= 1; s += 2) {
      const spur = new THREE.ConeGeometry(0.105, 0.54, 5, 2, true);
      sculptGeometry(spur, { ridgeAmp: 0.026, ridgeFreq: 6.5, seed: seed + s * 7 });
      spur.translate(0, 0.25, 0);
      spur.rotateZ(-s * 0.38);
      spur.rotateX(-0.34);
      spur.translate(s * 0.085, 0.05, -0.09 + j(20 + s, 0.05));
      parts.push(spur);
    }
    return mergeGeometries(parts);
  }

  return geo;
}

/**
 * Builds a merged lightweight cluster of jagged faceted obsidian spikes
 * with UV.y = 0 at base (molten root) -> UV.y = 1 at razor apex tip.
 */
function buildObsidianSpikeCluster(specs, seedBase = 2000) {
  const geos = [];
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const r = sp.r ?? 0.7;
    const h = sp.h ?? 3.0;
    const cone = new THREE.ConeGeometry(r, h, 5, 2, true);
    sculptGeometry(cone, {
      ridgeAmp: r * 0.22,
      ridgeFreq: 1.8 / Math.max(0.4, r),
      fbmAmp: r * 0.08,
      seed: seedBase + i * 13,
      sharpness: 1.3,
      shapeFn: (x, y, z) => {
        // Subtle backward sword curve toward tip (u: 0 base -> 1 tip)
        const u = (y + h * 0.5) / h;
        const sweep = -u * u * h * 0.18;
        return [x * (1.0 - u * 0.16), y, z * 1.18 + sweep];
      },
    });
    cone.translate(0, h * 0.45, 0);
    if (sp.rot) {
      if (sp.rot[0]) cone.rotateX(sp.rot[0]);
      if (sp.rot[2]) cone.rotateZ(sp.rot[2]);
      if (sp.rot[1]) cone.rotateY(sp.rot[1]);
    }
    cone.translate(sp.pos[0], sp.pos[1], sp.pos[2]);
    geos.push(cone);
  }
  return mergeGeometries(geos);
}

// ============================================================================
// CUSTOM GLSL SHADERS (CHERENKOV PLASMA CORE, THROAT FISSURES, PREDATOR EYES)
// ============================================================================

function createCherenkovPlasmaMaterial(isOuterHalo = false) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: isOuterHalo ? THREE.FrontSide : THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec3 p = position;
        float wobble = sin(position.x * 3.8 + uTime * 14.0) * cos(position.y * 4.2 - uTime * 11.0);
        p += normal * wobble * (0.08 + 0.14 * uPower);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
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
      varying vec3 vLocalPos;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float swirl = noise(vLocalPos * 2.4 + vec3(0.0, uTime * 6.0, -uTime * 9.0));
        float swirl2 = noise(vLocalPos * 5.2 - vec3(uTime * 8.0, 0.0, uTime * 11.0));
        float plasma = 0.55 * swirl + 0.45 * swirl2;

        ${
          isOuterHalo
            ? `
          float rim = pow(max(ndv, 0.0001), 1.8) * (0.45 + 0.85 * plasma);
          vec3 col = mix(vec3(0.04, 0.58, 1.25), vec3(0.42, 0.92, 1.0), plasma * 0.75);
          float alpha = rim * uPower * 0.78;
          gl_FragColor = vec4(col * (1.2 + uPower * 1.45), alpha);
        `
            : `
          float core = pow(max(ndv, 0.0001), 0.65) * (0.7 + 0.45 * plasma);
          vec3 col = mix(vec3(0.14, 0.82, 1.0), vec3(0.95, 1.0, 1.0), smoothstep(0.35, 0.9, core + uPower * 0.25));
          float alpha = clamp(core * (0.2 + uPower * 0.95), 0.0, 1.0);
          gl_FragColor = vec4(col * (1.5 + uPower * 2.1), alpha);
        `
        }
      }
    `,
  });
}

function createMagmaFissureMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uBlueShift: { value: 0.0 },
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
      uniform float uIntensity;
      uniform float uBlueShift;
      varying vec2 vUv;

      void main() {
        float jag = sin(vUv.y * 26.0) * 0.14 + sin(vUv.y * 53.0 + 1.3) * 0.07;
        float cx = clamp(vUv.x + jag * sin(vUv.y * 3.14159), 0.0, 1.0);
        float across = sin(cx * 3.14159);
        float along = sin(vUv.y * 3.14159);
        float core = pow(max(0.0001, across), 2.2) * pow(max(0.0001, along), 0.72);
        float halo = pow(max(0.0001, across), 0.9) * pow(max(0.0001, along), 0.62);

        float magmaFlow = 0.70 + 0.30 * sin(vUv.y * 13.0 - uTime * 4.8 + sin(vUv.x * 8.0) * 1.1);
        float chSurge = 0.72 + 0.28 * sin(vUv.y * 20.0 - uTime * 15.0 + sin(vUv.x * 9.0) * 1.4);
        float shift = clamp(uBlueShift, 0.0, 1.0);
        float pulse = mix(magmaFlow, chSurge, shift);

        // Incandescent molten lava red-orange (#ff3300 -> #ff8800 -> #ffcc55 core)
        vec3 lavaDeep = vec3(1.0, 0.16, 0.0);
        vec3 lavaMid = vec3(1.0, 0.52, 0.02);
        vec3 lavaCore = vec3(1.0, 0.84, 0.34);
        vec3 magmaCol = mix(lavaDeep, lavaMid, clamp(halo * 1.15, 0.0, 1.0));
        magmaCol = mix(magmaCol, lavaCore, clamp(core * 1.12, 0.0, 1.0));

        // Blinding Cherenkov electric cyan-blue -> hot white (#0ec8ff -> #d6fcff)
        vec3 cherDeep = vec3(0.055, 0.75, 1.25);
        vec3 cherCore = vec3(0.84, 0.99, 1.0);
        vec3 cherenkovCol = mix(cherDeep, cherCore, clamp(core * 1.15 + uIntensity * 0.25, 0.0, 1.0));

        vec3 col = mix(magmaCol, cherenkovCol, shift);
        float energy = (core * 1.45 + halo * 0.55) * pulse;
        float alpha = clamp(energy * clamp(uIntensity, 0.0, 1.45), 0.0, 1.0);
        gl_FragColor = vec4(col * (1.05 + uIntensity * 1.55), alpha);
      }
    `,
  });
}

function createGodzillaEyeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCharge: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vPos;
      void main() {
        vNormal = normalize(normal);
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uCharge;
      varying vec3 vNormal;
      varying vec3 vPos;

      void main() {
        // Iris faces local +Z of eye sphere
        float front = clamp(vPos.z, 0.0, 1.0);
        float r = length(vPos.xy);
        // Fierce vertical reptilian slit pupil
        float slit = smoothstep(0.11, 0.22, abs(vPos.x) * 1.85 + pow(max(0.0001, abs(vPos.y)), 2.2) * 0.45);
        float irisRing = smoothstep(0.88, 0.35, r) * smoothstep(0.0, 0.35, front);

        vec3 amberIris = mix(vec3(1.8, 0.65, 0.08), vec3(2.8, 2.2, 0.75), smoothstep(0.55, 0.18, r));
        vec3 atomicIris = mix(vec3(0.25, 1.65, 2.6), vec3(2.4, 3.2, 3.6), smoothstep(0.55, 0.18, r));
        vec3 iris = mix(amberIris, atomicIris, clamp(uCharge * 0.85, 0.0, 1.0));

        float flicker = 0.9 + 0.1 * sin(uTime * 18.0);
        vec3 sclera = vec3(0.05, 0.03, 0.02);
        vec3 col = mix(sclera, iris * slit * flicker, irisRing);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// ============================================================================
// MAIN GODZILLA (-0.0 / MINUS ZERO) BUILDER
// ============================================================================

export function createGodzilla(textures) {
  const group = new THREE.Group();
  group.name = 'GodzillaMinusZero';
  // World Placement: iconic 3/4 silhouette angled diagonally right toward Ghidorah (27, 46, -98)
  group.position.set(-25, 0, -86);
  group.rotation.y = 0.84;

  const skin = textures.godzillaSkin;

  // Primary volcanic obsidian hide (`godzilla_skin.jpg`: craggy black rock + deep smoldering molten fissures)
  const skinMat = new THREE.MeshStandardMaterial({
    map: skin.map,
    bumpMap: skin.bumpMap,
    bumpScale: 2.05,
    roughnessMap: skin.roughnessMap,
    roughness: 0.64,
    metalness: 0.28,
    color: new THREE.Color(0xb8c2ce),
    envMapIntensity: 1.48,
    emissiveMap: skin.magmaMap || null,
    emissive: new THREE.Color(0xff420a),
    emissiveIntensity: 0.48,
    vertexColors: true,
  });

  // Heavy volcanic obsidian hide for limbs, pelvis, head, and tail (`godzilla_skin.jpg` with restrained deep ember cracks)
  const obsidianLimbMat = new THREE.MeshStandardMaterial({
    map: skin.map,
    bumpMap: skin.bumpMap,
    bumpScale: 2.1,
    roughnessMap: skin.roughnessMap,
    roughness: 0.66,
    metalness: 0.26,
    color: new THREE.Color(0xa6b0bc),
    envMapIntensity: 1.38,
    emissiveMap: skin.magmaMap || null,
    emissive: new THREE.Color(0xe83606),
    emissiveIntensity: 0.26,
    vertexColors: true,
  });

  // Heavy dark-basalt armored ventral belly & rib plate material
  const bellyMat = new THREE.MeshStandardMaterial({
    map: skin.map,
    bumpMap: skin.bumpMap,
    bumpScale: 1.65,
    roughnessMap: skin.roughnessMap,
    roughness: 0.68,
    metalness: 0.24,
    color: new THREE.Color(0x6c747e),
    envMapIntensity: 1.05,
    vertexColors: true,
  });

  // Dark wet obsidian claws & talon material
  const clawMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x111318),
    roughness: 0.22,
    metalness: 0.45,
    envMapIntensity: 1.55,
    vertexColors: true,
  });

  // Jagged bone-ivory predator teeth material
  const toothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd2cab8),
    roughness: 0.30,
    metalness: 0.08,
    envMapIntensity: 1.15,
    vertexColors: true,
  });

  // Wet crimson-red inner mouth flesh, gums, palate, cheek lining & tongue
  const mouthFleshMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x5c0c0e),
    roughness: 0.22,
    metalness: 0.12,
    emissive: new THREE.Color(0x2b0507),
    emissiveIntensity: 0.28,
    envMapIntensity: 1.4,
    vertexColors: true,
  });

  // Custom GLSL energy, dual-mode magma/Cherenkov fissure & predator eye materials
  const plasmaCoreMat = createCherenkovPlasmaMaterial(false);
  const plasmaHaloMat = createCherenkovPlasmaMaterial(true);
  // Outer body fissures (chest flanks, shoulders, massive thighs): vivid molten lava red-orange
  const bodyFissureMat = createMagmaFissureMaterial();
  // Throat, sternum & dorsal spine-root fissures: molten lava red-orange -> Cherenkov blue-white on charge/clash
  const throatSpineFissureMat = createMagmaFissureMaterial();
  const eyeMat = createGodzillaEyeMaterial();

  // Obsidian sword-crystal dorsal fin shared textures & prototype geometries
  const finTextures = createCoralFinTextures();
  const finGeoCache = {
    main: [
      createCoralFinGeometry(11, 'main'),
      createCoralFinGeometry(23, 'main'),
      createCoralFinGeometry(37, 'main'),
      createCoralFinGeometry(53, 'main'),
    ],
    flank: [
      createCoralFinGeometry(71, 'flank'),
      createCoralFinGeometry(89, 'flank'),
      createCoralFinGeometry(103, 'flank'),
    ],
    tail: [
      createCoralFinGeometry(131, 'tail'),
      createCoralFinGeometry(149, 'tail'),
    ],
  };

  // Shared dual-state materials for merged auxiliary obsidian spike clusters (torso, pelvis, tail)
  const auxFinEntries = [];
  function createAuxFinMat(orderT) {
    const { mat, uniforms } = createDualStateFinMaterial(finTextures);
    auxFinEntries.push({ mat, uniforms, orderT });
    return mat;
  }

  // Track all individually animated dorsal fins (3 rows + tail)
  const dorsalFins = [];

  function addDorsalFin(parent, { pos, rot, scale, popDir, orderT, variant = 'main', geoIdx = 0, popDist = 1.4 }) {
    const geos = finGeoCache[variant];
    const geo = geos[geoIdx % geos.length];
    const { mat, uniforms } = createDualStateFinMaterial(finTextures);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    const dir = new THREE.Vector3(popDir[0], popDir[1], popDir[2]).normalize();
    dorsalFins.push({
      mesh,
      mat,
      uniforms,
      basePos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      popDir: dir,
      popDist,
      orderT,
      phaseJitter: hash3(geoIdx * 17, Math.round(orderT * 100), variant.length) * Math.PI * 2,
    });
  }

  function enableShadow(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // ==========================================================================
  // 1. PELVIS GROUP (Massive low-slung hips around y = 26.5)
  // ==========================================================================
  const pelvisGroup = new THREE.Group();
  pelvisGroup.name = 'pelvisGroup';
  const PELVIS_BASE_Y = 28.2;
  const PELVIS_BASE_Z = -1.6;
  pelvisGroup.position.set(0, PELVIS_BASE_Y, PELVIS_BASE_Z);
  group.add(pelvisGroup);

  const pelvisGeo = sculptGeometry(new THREE.SphereGeometry(1, 30, 22), {
    scale: [10.6, 8.6, 9.8],
    ridgeAmp: 0.95,
    ridgeFreq: 0.22,
    fbmAmp: 0.45,
    fbmFreq: 0.45,
    seed: 101,
    shapeFn: (x, y, z) => {
      // Wide muscular lower hips tapering slightly upward into waist, sweeping back into tail root
      const hipFlare = y < 0 ? 1.0 + Math.min(0.24, -y * 0.032) : 1.0 - y * 0.018;
      const tailSweep = z < -2 ? 1.0 + (-z - 2) * 0.03 : 1.0;
      const bellyFlat = z > 4.5 ? z * 0.92 : z;
      return [x * hipFlare, y * tailSweep, bellyFlat];
    },
  });
  const pelvisMesh = enableShadow(new THREE.Mesh(pelvisGeo, obsidianLimbMat));
  pelvisGroup.add(pelvisMesh);

  // Sculpted lower abdominal armored plates on pelvis front
  const lowerBellyGeos = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const plate = sculptGeometry(new THREE.CylinderGeometry(1, 1.06, 1, 18, 4), {
      scale: [5.4 - t * 0.6, 2.35, 2.8],
      ridgeAmp: 0.22,
      ridgeFreq: 0.55,
      seed: 120 + i,
      shapeFn: (x, y, z) => {
        const chevron = -Math.abs(x) * 0.22;
        return [x, y + chevron, z > 0 ? z * 1.1 : z * 0.55];
      },
    });
    plate.rotateX(-0.18);
    plate.translate(0, -3.4 + i * 2.15, 7.6 - Math.abs(i - 1.5) * 0.35);
    lowerBellyGeos.push(plate);
  }
  pelvisGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(lowerBellyGeos), bellyMat)));

  // Pelvis dorsal sword fins (3 center + 4 flanking) + dense auxiliary obsidian spikes + magma spine-root cracks
  const pelvisMainFinSpecs = [
    { pos: [0, 6.2, -5.8], rot: [-0.88, 0, 0], scale: [4.6, 11.4, 5.9], orderT: 0.59, popDist: 1.4 },
    { pos: [0, 3.5, -8.3], rot: [-1.14, 0, 0], scale: [4.1, 10.0, 5.3], orderT: 0.54, popDist: 1.25 },
    { pos: [0, 0.8, -9.8], rot: [-1.32, 0, 0], scale: [3.6, 8.6, 4.7], orderT: 0.49, popDist: 1.1 },
  ];
  pelvisMainFinSpecs.forEach((f, idx) => {
    addDorsalFin(pelvisGroup, {
      ...f,
      popDir: [0, 0.58, -0.82],
      variant: 'main',
      geoIdx: idx + 1,
    });
  });

  for (let side = -1; side <= 1; side += 2) {
    addDorsalFin(pelvisGroup, {
      pos: [side * 3.9, 5.0, -6.3],
      rot: [-0.96, side * 0.14, -side * 0.56],
      scale: [3.0, 7.2, 3.8],
      popDir: [side * 0.52, 0.52, -0.68],
      orderT: 0.56,
      variant: 'flank',
      geoIdx: side > 0 ? 0 : 1,
      popDist: 1.05,
    });
    addDorsalFin(pelvisGroup, {
      pos: [side * 3.2, 2.0, -8.6],
      rot: [-1.22, side * 0.12, -side * 0.52],
      scale: [2.7, 6.2, 3.3],
      popDir: [side * 0.48, 0.44, -0.76],
      orderT: 0.51,
      variant: 'flank',
      geoIdx: side > 0 ? 2 : 0,
      popDist: 0.95,
    });
  }

  // Dense auxiliary obsidian spike cluster along pelvis spine flanks & hip crests
  const pelvisAuxSpecs = [];
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k < 7; k++) {
      const t = k / 6;
      const jx = (hash3(k * 7, side + 2, 155) - 0.5) * 1.1;
      const jy = (hash3(k * 13, side + 4, 155) - 0.5) * 0.8;
      pelvisAuxSpecs.push({
        pos: [side * (2.4 + (k % 2) * 3.1 + jx * 0.6), 5.6 - t * 5.2 + jy, -5.8 - t * 4.2 + (k % 2) * 0.7],
        rot: [-0.88 - t * 0.45, side * 0.18, -side * (0.42 + (k % 2) * 0.34)],
        r: 0.68 + (1 - t) * 0.42,
        h: 2.8 + (1 - t) * 2.1 + (k % 2) * 0.8,
      });
    }
  }
  const pelvisAuxMat = createAuxFinMat(0.54);
  pelvisGroup.add(enableShadow(new THREE.Mesh(buildObsidianSpikeCluster(pelvisAuxSpecs, 2100), pelvisAuxMat)));

  // Molten spine-root fissures hugging the pelvis dorsal ridge
  const pelvisRootFissures = [];
  for (let side = -1; side <= 1; side += 2) {
    pelvisRootFissures.push(
      createFissureCrackGeometry(
        [
          [side * 1.5, 6.8, -5.6],
          [side * 1.7, 4.4, -7.8],
          [side * 1.5, 1.8, -9.6],
          [side * 1.2, -0.6, -10.5],
        ],
        [0.42, 0.52, 0.46, 0.34],
        [
          [side * 0.35, 0.55, -0.75],
          [side * 0.35, 0.35, -0.86],
          [side * 0.30, 0.22, -0.92],
          [side * 0.25, 0.10, -0.96],
        ],
        170 + side
      )
    );
  }
  pelvisGroup.add(new THREE.Mesh(mergeGeometries(pelvisRootFissures), throatSpineFissureMat));

  // ==========================================================================
  // 2. MASSIVE THEROPOD LEGS (Minus-Zero Thunder Thighs + 4 Splayed Clawed Toes)
  // ==========================================================================
  const legs = [];

  function buildLeg(side) {
    const legRoot = new THREE.Group();
    legRoot.name = side > 0 ? 'leftLeg' : 'rightLeg';
    const footX = side * 9.6;
    const footZ = side > 0 ? 1.8 : -0.8; // Staggered dynamic predator combat stance!
    legRoot.position.set(footX, 0, footZ);
    legRoot.rotation.y = side * 0.16;
    group.add(legRoot);

    // --- Foot Base & 4 Splayed Clawed Toes planted SOLIDLY on y = 0 ---
    const footGroup = new THREE.Group();
    footGroup.position.y = 0.42;
    legRoot.add(footGroup);

    const footPadGeo = sculptGeometry(new THREE.CylinderGeometry(3.6, 5.1, 3.8, 22, 6), {
      scale: [1.06, 1.0, 1.24],
      ridgeAmp: 0.35,
      ridgeFreq: 0.5,
      seed: 200 + side * 13,
      shapeFn: (x, y, z) => {
        // Flat sole resting firmly at y = 0
        const flatY = y < -1.55 ? -1.9 : y;
        const heelExt = z < 0 ? z * 1.15 : z;
        return [x, flatY + 1.9, heelExt];
      },
    });
    footGroup.add(enableShadow(new THREE.Mesh(footPadGeo, obsidianLimbMat)));

    // 4 splayed thick muscular toes + dark obsidian claws touching y = 0
    const toeAngles = [-0.52 * side, -0.14 * side, 0.24 * side, 0.62 * side];
    const toeLengths = [5.1, 6.2, 5.8, 4.4];
    const toeGeos = [];
    const clawGeos = [];

    for (let t = 0; t < 4; t++) {
      const ang = toeAngles[t];
      const len = toeLengths[t];
      const toeGeo = sculptGeometry(new THREE.CylinderGeometry(1.05, 1.68, len, 14, 8), {
        ridgeAmp: 0.22,
        ridgeFreq: 0.85,
        seed: 220 + side * 19 + t * 7,
        shapeFn: (x, y, z) => {
          // Taper & slightly arch downward so knuckle touches asphalt
          const arch = Math.sin(((y / len) + 0.5) * Math.PI) * 0.35;
          return [x, y, z + arch];
        },
      });
      toeGeo.rotateX(Math.PI / 2);
      toeGeo.translate(0, 1.45, len * 0.5 + 2.8);
      toeGeo.rotateY(ang);
      toeGeos.push(toeGeo);

      // Curved obsidian talon claw
      const clawGeo = sculptGeometry(new THREE.ConeGeometry(0.92, 3.2, 10, 6), {
        ridgeAmp: 0.08,
        ridgeFreq: 1.5,
        seed: 250 + side * 11 + t * 5,
        shapeFn: (x, y, z) => {
          const u = (y + 1.6) / 3.2; // 0 base -> 1 tip
          const curveDown = -u * u * 1.15;
          return [x * 0.78, y, z + curveDown];
        },
      });
      clawGeo.rotateX(Math.PI / 2 + 0.14);
      clawGeo.translate(0, 1.15, len + 3.9);
      clawGeo.rotateY(ang);
      clawGeos.push(clawGeo);
    }

    // Rear stabilizing heel spur
    const heelSpur = sculptGeometry(new THREE.ConeGeometry(1.15, 3.1, 10, 5), {
      ridgeAmp: 0.12,
      ridgeFreq: 1.1,
      seed: 280 + side,
    });
    heelSpur.rotateX(-Math.PI / 2 - 0.18);
    heelSpur.translate(0, 1.35, -5.2);
    clawGeos.push(heelSpur);

    footGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(toeGeos), obsidianLimbMat)));
    footGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(clawGeos), clawMat)));

    // --- Articulated Ankle -> Thick Calf/Shin -> Gnarled Knee -> Colossal Thunder Thigh ---
    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, 3.8, -0.6);
    legRoot.add(anklePivot);

    // Massive sculpted lower leg (calf + shin + gnarled ankle osteoderms)
    const shinLen = 14.2;
    const shinGeo = sculptGeometry(new THREE.CylinderGeometry(4.45, 3.85, shinLen, 24, 14), {
      ridgeAmp: 0.65,
      ridgeFreq: 0.34,
      fbmAmp: 0.28,
      seed: 310 + side * 23,
      shapeFn: (x, y, z) => {
        const yn = (y + shinLen * 0.5) / shinLen; // 0 ankle -> 1 knee
        // Heavy gastrocnemius calf muscle bulge on back & outer shin
        const calfBulge = Math.sin(yn * Math.PI) * 1.55;
        const bx = x * (1.0 + Math.sin(yn * Math.PI) * 0.24);
        const bz = z < 0 ? z - calfBulge * 0.85 : z + Math.sin(yn * Math.PI) * 0.45;
        return [bx, y, bz];
      },
    });
    shinGeo.translate(0, shinLen * 0.5, 0);
    anklePivot.add(enableShadow(new THREE.Mesh(shinGeo, obsidianLimbMat)));

    // Knee pivot at top of shin
    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, shinLen - 0.4, 0.2);
    anklePivot.add(kneePivot);

    // Gnarled armored knee cap & jagged volcanic patellar ridge
    const kneeGeo = sculptGeometry(new THREE.SphereGeometry(4.5, 22, 16), {
      scale: [1.06, 1.10, 1.24],
      ridgeAmp: 0.86,
      ridgeFreq: 0.48,
      sharpness: 1.35,
      seed: 340 + side * 17,
      shapeFn: (x, y, z) => {
        const crest = z > 1.8 ? (z - 1.8) * 0.44 : 0;
        return [x, y, z + crest];
      },
    });
    kneeGeo.translate(0, 0.4, 1.3);
    kneePivot.add(enableShadow(new THREE.Mesh(kneeGeo, obsidianLimbMat)));

    // COLOSSAL MINUS-ZERO THUNDER THIGH (craggy volcanic rock-armor silhouette!)
    const thighLen = 14.8;
    const thighGeo = sculptGeometry(new THREE.CylinderGeometry(6.9, 4.9, thighLen, 28, 16), {
      ridgeAmp: 1.18,
      ridgeFreq: 0.28,
      fbmAmp: 0.48,
      sharpness: 1.4,
      seed: 370 + side * 31,
      shapeFn: (x, y, z) => {
        const yn = (y + thighLen * 0.5) / thighLen; // 0 knee -> 1 hip
        // Signature Minus-One/Minus-Zero massive triangular thunder-thigh mass!
        const quadBulge = Math.sin(yn * Math.PI * 0.92) * 2.65;
        const outerFlare = x * side > 0 ? 1.0 + Math.sin(yn * Math.PI) * 0.34 : 1.0 + Math.sin(yn * Math.PI) * 0.14;
        const frontQuad = z > 0 ? z + quadBulge * 0.92 : z - quadBulge * 0.55;
        return [x * outerFlare, y, frontQuad];
      },
    });
    thighGeo.translate(0, thighLen * 0.5, 0);
    const thighMesh = enableShadow(new THREE.Mesh(thighGeo, obsidianLimbMat));
    kneePivot.add(thighMesh);

    // 3D Molten Lava Magma Fissure Cracks splitting open the massive thunder thigh armor!
    const thighFissures = [
      // Outer lateral volcanic fissure seam
      createFissureCrackGeometry(
        [
          [side * 6.2, 2.4, 2.2],
          [side * 8.1, 6.2, 1.6],
          [side * 8.6, 9.8, 0.4],
          [side * 7.8, 13.0, -0.8],
        ],
        [0.42, 0.62, 0.56, 0.38],
        [
          [side * 0.92, 0.0, 0.38],
          [side * 0.96, 0.0, 0.26],
          [side * 0.98, 0.0, 0.14],
          [side * 0.96, 0.1, -0.15],
        ],
        381 + side * 7
      ),
      // Front quadriceps diagonal magma crack
      createFissureCrackGeometry(
        [
          [side * 1.4, 3.2, 6.8],
          [side * 3.4, 6.8, 8.2],
          [side * 5.0, 10.4, 7.6],
          [side * 5.8, 13.2, 5.8],
        ],
        [0.36, 0.54, 0.48, 0.32],
        [
          [side * 0.25, 0.0, 0.96],
          [side * 0.42, 0.0, 0.90],
          [side * 0.58, 0.05, 0.81],
          [side * 0.68, 0.12, 0.72],
        ],
        393 + side * 11
      ),
      // Secondary outer-rear jagged lava branch
      createFissureCrackGeometry(
        [
          [side * 5.8, 4.8, -2.6],
          [side * 7.4, 8.0, -3.4],
          [side * 7.2, 11.6, -2.8],
        ],
        [0.32, 0.48, 0.32],
        [
          [side * 0.85, 0.0, -0.52],
          [side * 0.88, 0.0, -0.47],
          [side * 0.90, 0.08, -0.42],
        ],
        407 + side * 5
      ),
    ];
    // Keep thighs pure heavy dark volcanic obsidian armor (magma fissures localized strictly to chest/shoulders/neck)
    void thighFissures;

    // Base theropod stance angles: shin tilts forward (+0.34 rad), thigh tilts back (-0.64 rad)
    const baseAnkleX = 0.34;
    const baseKneeX = -0.66;
    anklePivot.rotation.x = baseAnkleX;
    kneePivot.rotation.x = baseKneeX;

    legs.push({
      legRoot,
      anklePivot,
      kneePivot,
      baseAnkleX,
      baseKneeX,
      side,
    });
  }

  buildLeg(1);
  buildLeg(-1);

  // ==========================================================================
  // 3. HUNCHED PREDATORY TORSO & ARMORED VENTRAL CHEST PLATES
  // ==========================================================================
  const torsoGroup = new THREE.Group();
  torsoGroup.name = 'torsoGroup';
  torsoGroup.position.set(0, 6.2, 2.0); // World y ≈ 32.6
  pelvisGroup.add(torsoGroup);

  // Lower ribcage / muscular waist bridging pelvis to massive chest
  const lowerTorsoGeo = sculptGeometry(new THREE.CylinderGeometry(7.9, 8.6, 11.5, 28, 14), {
    ridgeAmp: 1.02,
    ridgeFreq: 0.28,
    fbmAmp: 0.42,
    sharpness: 1.35,
    seed: 401,
    shapeFn: (x, y, z) => {
      const yn = (y + 5.75) / 11.5;
      // Forward predatory lean + tapered waist
      const waist = 1.0 - Math.sin(yn * Math.PI) * 0.08;
      const forwardLean = yn * 2.55;
      const backRidge = z < -3 ? -Math.pow(Math.max(0, -z - 3), 1.15) * 0.24 : 0;
      return [x * waist * 1.08, y, z * 0.96 + forwardLean + backRidge];
    },
  });
  lowerTorsoGeo.translate(0, 4.8, 0.2);
  torsoGroup.add(enableShadow(new THREE.Mesh(lowerTorsoGeo, skinMat)));

  // Colossal hunched upper chest, broad volcanic trapezius & jagged scarred shoulders
  const upperChestGeo = sculptGeometry(new THREE.SphereGeometry(1, 32, 24), {
    scale: [10.6, 9.8, 9.3],
    ridgeAmp: 1.22,
    ridgeFreq: 0.26,
    fbmAmp: 0.48,
    sharpness: 1.42,
    seed: 423,
    shapeFn: (x, y, z) => {
      // Broad muscular volcanic pectorals in front, high craggy hunched back behind neck
      const shoulderBroad = y > 0 ? 1.0 + Math.sin((y / 9.8) * Math.PI) * 0.20 : 1.0;
      const pecBulge = z > 2.5 && y > -2 ? Math.cos((Math.abs(x) - 4.2) * 0.32) * 1.48 : 0;
      const hunchBack = z < -2 && y > 0 ? y * 0.40 : 0;
      return [x * shoulderBroad, y + hunchBack * 0.36, z + pecBulge - hunchBack * 0.22];
    },
  });
  upperChestGeo.translate(0, 14.2, 3.0);
  torsoGroup.add(enableShadow(new THREE.Mesh(upperChestGeo, skinMat)));

  // 8 Overlapping Segmented Armored Ventral Chest/Belly Plates (craggy volcanic osteoderm ribs)
  const chestPlateGeos = [];
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const width = 5.2 + Math.sin(t * Math.PI * 0.88) * 3.1 - t * 1.4;
    const yPos = 1.2 + i * 2.45;
    const zPos = 7.2 + Math.sin(t * Math.PI * 0.8) * 3.9 + t * 0.6;
    const tilt = -0.14 + t * 0.46;

    const plate = sculptGeometry(new THREE.CylinderGeometry(1, 1.08, 1, 20, 4), {
      scale: [width, 2.15, 2.3],
      ridgeAmp: 0.32,
      ridgeFreq: 0.62,
      sharpness: 1.3,
      seed: 450 + i * 5,
      shapeFn: (x, y, z) => {
        // Distinct chevron V-ridge armored belly segments
        const vDip = -Math.abs(x) * 0.22;
        const ribCrest = Math.cos((y / 2.15) * Math.PI) * 0.52;
        return [x, y + vDip, z > 0 ? z * 1.08 + ribCrest : z * 0.45];
      },
    });
    plate.rotateX(tilt);
    plate.translate(0, yPos, zPos);
    chestPlateGeos.push(plate);
  }
  torsoGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(chestPlateGeos), bellyMat)));

  // 3D Molten Lava Chest & Ribcage Fissure Cracks (glow vividly molten red-orange!)
  const chestBodyFissureGeos = [];
  for (let side = -1; side <= 1; side += 2) {
    // Upper pectoral magma crack sweeping from sternum out toward shoulder
    chestBodyFissureGeos.push(
      createFissureCrackGeometry(
        [
          [side * 3.4, 17.8, 11.4],
          [side * 6.4, 16.4, 10.6],
          [side * 8.9, 14.5, 8.6],
          [side * 10.5, 13.0, 5.8],
        ],
        [0.38, 0.58, 0.52, 0.34],
        [
          [side * 0.32, 0.28, 0.90],
          [side * 0.55, 0.20, 0.81],
          [side * 0.76, 0.12, 0.64],
          [side * 0.90, 0.05, 0.42],
        ],
        471 + side * 7
      )
    );
    // Mid-chest oblique volcanic scar fissure
    chestBodyFissureGeos.push(
      createFissureCrackGeometry(
        [
          [side * 4.2, 13.8, 11.7],
          [side * 7.2, 11.8, 10.2],
          [side * 9.4, 9.8, 7.6],
        ],
        [0.36, 0.54, 0.34],
        [
          [side * 0.38, 0.05, 0.92],
          [side * 0.64, 0.0, 0.76],
          [side * 0.84, -0.05, 0.54],
        ],
        485 + side * 11
      )
    );
    // Lower rib flank lava fissure
    chestBodyFissureGeos.push(
      createFissureCrackGeometry(
        [
          [side * 5.4, 9.2, 10.2],
          [side * 7.8, 7.0, 7.8],
          [side * 8.8, 4.6, 4.8],
        ],
        [0.32, 0.48, 0.30],
        [
          [side * 0.52, 0.0, 0.85],
          [side * 0.78, 0.0, 0.62],
          [side * 0.92, 0.0, 0.38],
        ],
        499 + side * 5
      )
    );
  }
  torsoGroup.add(new THREE.Mesh(mergeGeometries(chestBodyFissureGeos), bodyFissureMat));

  // Central Sternum & Dorsal Spine-Root Fissure Beds (molten red-orange at rest -> Cherenkov blue-white in charge/clash!)
  const torsoSpineFissureGeos = [];
  for (let side = -1; side <= 1; side += 2) {
    // Upper sternum / collar heat vein feeding into neck throat
    torsoSpineFissureGeos.push(
      createFissureCrackGeometry(
        [
          [side * 1.4, 14.4, 12.1],
          [side * 2.1, 17.4, 11.4],
          [side * 2.2, 20.0, 9.6],
        ],
        [0.34, 0.50, 0.38],
        [
          [side * 0.16, 0.14, 0.97],
          [side * 0.24, 0.34, 0.91],
          [side * 0.28, 0.54, 0.79],
        ],
        509 + side * 3
      )
    );
    // Long glowing magma-root channel hugging both sides of the colossal dorsal spine roots!
    torsoSpineFissureGeos.push(
      createFissureCrackGeometry(
        [
          [side * 1.8, 22.0, -0.8],
          [side * 2.2, 18.6, -4.1],
          [side * 2.4, 14.6, -6.1],
          [side * 2.3, 10.2, -7.0],
          [side * 2.0, 5.8, -7.2],
          [side * 1.7, 1.8, -6.9],
        ],
        [0.44, 0.62, 0.72, 0.68, 0.58, 0.44],
        [
          [side * 0.28, 0.72, -0.64],
          [side * 0.30, 0.54, -0.78],
          [side * 0.30, 0.36, -0.88],
          [side * 0.30, 0.26, -0.92],
          [side * 0.28, 0.18, -0.94],
          [side * 0.26, 0.12, -0.96],
        ],
        519 + side * 9
      )
    );
  }
  torsoGroup.add(new THREE.Mesh(mergeGeometries(torsoSpineFissureGeos), throatSpineFissureMat));

  // Mid-dorsal anchor node for Cherenkov GI light tracking (getDorsalCorePos)
  const dorsalCoreNode = new THREE.Object3D();
  dorsalCoreNode.name = 'dorsalCoreNode';
  dorsalCoreNode.position.set(0, 15.0, -10.5);
  torsoGroup.add(dorsalCoreNode);

  // --- COLOSSAL RAZOR-SHARP SWORD-LIKE DORSAL FINS (TALLEST REACHING 16-19 METERS!) ---
  const torsoMainFins = [
    { pos: [0, 21.8, -1.2], rot: [-0.24, 0, 0], scale: [3.8, 9.6, 4.9], orderT: 0.91, popDist: 1.35 },
    { pos: [0, 18.8, -4.4], rot: [-0.42, 0, 0], scale: [5.0, 13.4, 6.7], orderT: 0.85, popDist: 1.65 }, // ~16.6m shoulder sword!
    { pos: [0, 14.9, -6.2], rot: [-0.55, 0, 0], scale: [5.6, 15.2, 7.6], orderT: 0.79, popDist: 1.85 }, // ~18.9m COLOSSAL APEX SWORD!
    { pos: [0, 10.5, -7.0], rot: [-0.65, 0, 0], scale: [5.3, 14.2, 7.2], orderT: 0.73, popDist: 1.75 }, // ~17.6m mid-back sword!
    { pos: [0, 6.1, -7.2], rot: [-0.74, 0, 0], scale: [4.9, 12.6, 6.5], orderT: 0.68, popDist: 1.55 }, // ~15.6m lower-back sword!
    { pos: [0, 2.0, -6.9], rot: [-0.82, 0, 0], scale: [4.4, 11.0, 5.8], orderT: 0.63, popDist: 1.40 },
  ];
  torsoMainFins.forEach((f, idx) => {
    addDorsalFin(torsoGroup, {
      ...f,
      popDir: [0, 0.72 - idx * 0.04, -0.68 - idx * 0.04],
      variant: 'main',
      geoIdx: idx,
    });
  });

  // Left & Right Flanking Razor Sword Rows on Torso (5 per side = 10 flanking blades)
  const torsoFlankRows = [
    { y: 19.6, z: -2.4, x: 3.5, rx: -0.34, rz: 0.54, sc: [2.7, 7.0, 3.6], orderT: 0.88, popDist: 1.15 },
    { y: 16.4, z: -4.8, x: 4.5, rx: -0.48, rz: 0.60, sc: [3.4, 9.6, 4.7], orderT: 0.82, popDist: 1.38 },
    { y: 12.6, z: -6.0, x: 4.9, rx: -0.60, rz: 0.62, sc: [3.7, 10.8, 5.2], orderT: 0.76, popDist: 1.45 },
    { y: 8.4, z: -6.4, x: 4.7, rx: -0.70, rz: 0.60, sc: [3.5, 9.6, 4.8], orderT: 0.70, popDist: 1.32 },
    { y: 4.2, z: -6.5, x: 4.3, rx: -0.78, rz: 0.56, sc: [3.1, 8.2, 4.2], orderT: 0.65, popDist: 1.18 },
  ];
  for (let side = -1; side <= 1; side += 2) {
    torsoFlankRows.forEach((f, idx) => {
      addDorsalFin(torsoGroup, {
        pos: [side * f.x, f.y, f.z],
        rot: [f.rx, side * 0.16, -side * f.rz],
        scale: f.sc,
        popDir: [side * 0.56, 0.58, -0.58],
        orderT: f.orderT,
        variant: 'flank',
        geoIdx: idx + (side > 0 ? 0 : 1),
        popDist: f.popDist,
      });
    });
  }

  // Dense Clusters of Smaller Jagged Auxiliary Obsidian Spikes across Upper Back, Shoulder Blades & Spine Flanks!
  const torsoAuxSpecs = [];
  for (let side = -1; side <= 1; side += 2) {
    // 1. Dense spine-flank crystal shards nestled between main & flank dorsal rows (9 per side)
    for (let k = 0; k < 9; k++) {
      const t = k / 8;
      const y = THREE.MathUtils.lerp(21.4, 2.6, t);
      const z = THREE.MathUtils.lerp(-1.4, -6.8, Math.pow(t, 0.62));
      const rowOffset = k % 2 === 0 ? 2.4 : 6.4;
      const jitter = (hash3(k * 11, side + 5, 222) - 0.5) * 0.9;
      torsoAuxSpecs.push({
        pos: [side * (rowOffset + jitter * 0.5), y + jitter * 0.4, z + (k % 2 === 0 ? -0.4 : 0.9)],
        rot: [-0.28 - t * 0.58, side * 0.22, -side * (k % 2 === 0 ? 0.34 : 0.82)],
        r: 0.72 + Math.sin(t * Math.PI) * 0.48,
        h: 3.0 + Math.sin(t * Math.PI) * 2.8 + (k % 2 === 0 ? 0.9 : 0),
      });
    }
    // 2. Jagged obsidian shoulder-blade & upper-back armor spike clusters (11 per side)
    const shoulderSpikes = [
      { pos: [6.2, 20.6, 0.4], rot: [-0.22, 0.25, -0.68], r: 0.95, h: 4.4 },
      { pos: [7.8, 19.8, 1.5], rot: [-0.18, 0.32, -0.84], r: 0.88, h: 3.9 },
      { pos: [9.1, 18.6, 2.6], rot: [-0.12, 0.38, -0.98], r: 0.80, h: 3.4 },
      { pos: [5.4, 22.0, 1.2], rot: [-0.14, 0.18, -0.48], r: 0.82, h: 3.6 },
      { pos: [7.4, 17.6, -2.0], rot: [-0.46, 0.28, -0.88], r: 0.92, h: 4.5 },
      { pos: [8.8, 16.4, -0.8], rot: [-0.38, 0.35, -1.04], r: 0.78, h: 3.5 },
      { pos: [6.8, 14.8, -4.0], rot: [-0.56, 0.24, -0.86], r: 0.96, h: 4.6 },
      { pos: [8.2, 13.4, -2.6], rot: [-0.52, 0.30, -1.02], r: 0.76, h: 3.4 },
      { pos: [7.2, 11.0, -4.6], rot: [-0.66, 0.22, -0.92], r: 0.88, h: 4.0 },
      { pos: [6.4, 7.8, -5.2], rot: [-0.74, 0.18, -0.86], r: 0.82, h: 3.6 },
      { pos: [5.8, 4.8, -5.4], rot: [-0.82, 0.16, -0.82], r: 0.74, h: 3.1 },
    ];
    for (const sp of shoulderSpikes) {
      torsoAuxSpecs.push({
        pos: [side * sp.pos[0], sp.pos[1], sp.pos[2]],
        rot: [sp.rot[0], side * sp.rot[1], side * sp.rot[2]],
        r: sp.r,
        h: sp.h,
      });
    }
  }
  const torsoAuxMat = createAuxFinMat(0.78);
  torsoGroup.add(enableShadow(new THREE.Mesh(buildObsidianSpikeCluster(torsoAuxSpecs, 2400), torsoAuxMat)));

  // ==========================================================================
  // 4. MUSCULAR PREDATORY FORELIMBS (4 Curved Claws per Hand)
  // ==========================================================================
  const arms = [];

  function buildArm(side) {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.name = side > 0 ? 'leftArm' : 'rightArm';
    shoulderPivot.position.set(side * 10.1, 16.0, 5.0);
    torsoGroup.add(shoulderPivot);

    // Massive craggy volcanic deltoid shoulder armor cap
    const deltoidGeo = sculptGeometry(new THREE.SphereGeometry(4.1, 20, 16), {
      scale: [1.08, 1.18, 1.22],
      ridgeAmp: 0.68,
      ridgeFreq: 0.52,
      sharpness: 1.38,
      seed: 500 + side * 19,
    });
    shoulderPivot.add(enableShadow(new THREE.Mesh(deltoidGeo, skinMat)));

    // 3D Molten Lava Shoulder Armor Fissure Cracks wrapping the deltoid & upper arm
    const shoulderFissures = [
      createFissureCrackGeometry(
        [
          [side * 1.6, 3.8, 2.2],
          [side * 3.8, 2.0, 2.0],
          [side * 4.5, -0.6, 1.0],
          [side * 3.6, -3.4, 0.4],
        ],
        [0.34, 0.52, 0.46, 0.30],
        [
          [side * 0.45, 0.78, 0.42],
          [side * 0.82, 0.42, 0.38],
          [side * 0.96, 0.0, 0.24],
          [side * 0.98, -0.1, 0.12],
        ],
        511 + side * 7
      ),
      createFissureCrackGeometry(
        [
          [side * 2.2, 3.2, -1.8],
          [side * 4.2, 0.8, -2.2],
          [side * 3.5, -2.4, -1.8],
        ],
        [0.30, 0.46, 0.28],
        [
          [side * 0.58, 0.65, -0.48],
          [side * 0.88, 0.18, -0.44],
          [side * 0.88, -0.05, -0.46],
        ],
        527 + side * 9
      ),
    ];
    shoulderPivot.add(new THREE.Mesh(mergeGeometries(shoulderFissures), bodyFissureMat));

    // Thick muscular upper arm
    const upperLen = 9.8;
    const upperArmGeo = sculptGeometry(new THREE.CylinderGeometry(3.05, 2.55, upperLen, 18, 10), {
      ridgeAmp: 0.46,
      ridgeFreq: 0.54,
      sharpness: 1.3,
      seed: 520 + side * 13,
      shapeFn: (x, y, z) => {
        const yn = (y + upperLen * 0.5) / upperLen;
        const bicep = Math.sin(yn * Math.PI) * 0.72;
        return [x * (1 + bicep * 0.14), y, z + bicep * 0.48];
      },
    });
    upperArmGeo.translate(0, -upperLen * 0.5, 0);
    shoulderPivot.add(enableShadow(new THREE.Mesh(upperArmGeo, obsidianLimbMat)));

    // Elbow pivot bent aggressively outward & forward
    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -upperLen + 0.5, 0.3);
    shoulderPivot.add(elbowPivot);

    // Gnarled jagged volcanic elbow spur
    const elbowSpur = sculptGeometry(new THREE.SphereGeometry(2.55, 16, 12), {
      scale: [1.05, 1.05, 1.42],
      ridgeAmp: 0.44,
      ridgeFreq: 0.68,
      sharpness: 1.32,
      seed: 540 + side,
    });
    elbowSpur.translate(0, 0.2, -0.8);
    elbowPivot.add(enableShadow(new THREE.Mesh(elbowSpur, obsidianLimbMat)));

    // Thick muscular armored forearm with jagged obsidian osteoderm ridges
    const foreLen = 9.4;
    const foreGeo = sculptGeometry(new THREE.CylinderGeometry(2.55, 1.92, foreLen, 18, 10), {
      ridgeAmp: 0.44,
      ridgeFreq: 0.64,
      sharpness: 1.32,
      seed: 560 + side * 17,
      shapeFn: (x, y, z) => {
        const ridge = z < -1.0 ? -0.58 * Math.abs(Math.sin(y * 1.45)) : 0;
        return [x * 1.05, y, z + ridge];
      },
    });
    foreGeo.translate(0, -foreLen * 0.5, 0);
    elbowPivot.add(enableShadow(new THREE.Mesh(foreGeo, obsidianLimbMat)));

    // Sculpted palm & 4 longer articulated curved razor claws
    const handPivot = new THREE.Group();
    handPivot.position.set(0, -foreLen + 0.3, 0.2);
    elbowPivot.add(handPivot);

    const palmGeo = sculptGeometry(new THREE.SphereGeometry(2.05, 14, 12), {
      scale: [1.12, 1.18, 0.82],
      ridgeAmp: 0.28,
      ridgeFreq: 0.85,
      seed: 580 + side,
    });
    palmGeo.translate(0, -1.15, 0.38);
    handPivot.add(enableShadow(new THREE.Mesh(palmGeo, obsidianLimbMat)));

    const clawPivots = [];
    const fingerOffsets = [
      { x: -side * 1.48, y: -1.45, z: 0.92, ry: -side * 0.58, rz: -side * 0.28, len: 3.15 }, // long inner dewclaw/thumb
      { x: -side * 0.72, y: -2.2, z: 0.78, ry: -side * 0.16, rz: -side * 0.10, len: 4.35 },
      { x: side * 0.26, y: -2.3, z: 0.72, ry: side * 0.08, rz: side * 0.08, len: 4.65 }, // massive center razor talon
      { x: side * 1.18, y: -2.1, z: 0.56, ry: side * 0.34, rz: side * 0.24, len: 3.85 },
    ];

    fingerOffsets.forEach((f, idx) => {
      const fPivot = new THREE.Group();
      fPivot.position.set(f.x, f.y, f.z);
      fPivot.rotation.set(0.28, f.ry, f.rz);
      handPivot.add(fPivot);

      // Knuckle segment
      const knuckle = sculptGeometry(new THREE.CylinderGeometry(0.48, 0.62, 1.55, 10, 4), {
        ridgeAmp: 0.10,
        ridgeFreq: 1.5,
        seed: 590 + idx * 7 + side,
      });
      knuckle.translate(0, -0.76, 0);
      fPivot.add(enableShadow(new THREE.Mesh(knuckle, obsidianLimbMat)));

      // Long deeply-curved obsidian razor claw
      const claw = sculptGeometry(new THREE.ConeGeometry(0.46, f.len, 9, 6), {
        ridgeAmp: 0.045,
        ridgeFreq: 2.2,
        seed: 610 + idx * 9 + side,
        shapeFn: (x, y, z) => {
          const u = (y + f.len * 0.5) / f.len;
          // Deep predatory inward razor hook toward palm
          const hook = u * u * 1.45;
          return [x * 0.70, y, z + hook];
        },
      });
      claw.rotateX(Math.PI + 0.30);
      claw.translate(0, -1.35 - f.len * 0.42, 0.28);
      fPivot.add(enableShadow(new THREE.Mesh(claw, clawMat)));

      clawPivots.push(fPivot);
    });

    // Wider-splayed menacing outward kaiju battle posture (forearms thrust aggressively outward!)
    const baseShoulder = new THREE.Euler(-0.56, side * 0.44, side * 0.56);
    const baseElbow = new THREE.Euler(-1.02, -side * 0.30, -side * 0.34);
    shoulderPivot.rotation.copy(baseShoulder);
    elbowPivot.rotation.copy(baseElbow);

    arms.push({
      shoulderPivot,
      elbowPivot,
      handPivot,
      clawPivots,
      baseShoulder,
      baseElbow,
      side,
    });
  }

  buildArm(1);
  buildArm(-1);

  // ==========================================================================
  // 5. THICK MUSCLED NECK (3 Articulated Segments + Gill Scars + Throat Glow)
  // ==========================================================================
  const neckGroup = new THREE.Group();
  neckGroup.name = 'neckGroup';
  neckGroup.position.set(0, 19.8, 5.2); // World y ≈ 52.4
  torsoGroup.add(neckGroup);

  const neckSpecs = [
    { rTop: 5.2, rBot: 6.4, len: 5.8, offset: [0, 0, 0], basePitch: 0.30, finScale: [3.4, 7.6, 4.2], orderT: 0.94 },
    { rTop: 4.4, rBot: 5.3, len: 5.3, offset: [0, 4.7, 1.3], basePitch: 0.18, finScale: [2.8, 5.9, 3.5], orderT: 0.97 },
    { rTop: 3.7, rBot: 4.5, len: 4.9, offset: [0, 4.3, 1.0], basePitch: -0.08, finScale: [2.2, 4.3, 2.8], orderT: 1.0 },
  ];

  const neckSegs = [];
  let neckParent = neckGroup;

  neckSpecs.forEach((spec, idx) => {
    const seg = new THREE.Group();
    seg.name = `neckSeg${idx}`;
    seg.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
    seg.rotation.x = spec.basePitch;
    neckParent.add(seg);

    const colGeo = sculptGeometry(new THREE.CylinderGeometry(spec.rTop, spec.rBot, spec.len, 24, 12), {
      ridgeAmp: 0.68,
      ridgeFreq: 0.44,
      fbmAmp: 0.28,
      sharpness: 1.35,
      seed: 650 + idx * 17,
      shapeFn: (x, y, z) => {
        // Thick muscular sternocleidomastoid tendons on front-sides, ridged back
        const tendon = z > 1.0 ? Math.abs(Math.sin(x * 0.75)) * 0.62 : 0;
        return [x * 1.04, y, z * 1.08 + tendon];
      },
    });
    colGeo.translate(0, spec.len * 0.46, 0);
    seg.add(enableShadow(new THREE.Mesh(colGeo, skinMat)));

    // Prominent ventral armored throat ring
    const throatPlate = sculptGeometry(new THREE.CylinderGeometry(spec.rTop * 0.62, spec.rBot * 0.66, 1.9, 14, 4), {
      ridgeAmp: 0.20,
      ridgeFreq: 0.75,
      sharpness: 1.28,
      seed: 680 + idx * 9,
      shapeFn: (x, y, z) => [x * 0.95, y - Math.abs(x) * 0.16, z > 0 ? z * 0.75 : z * 0.25],
    });
    throatPlate.translate(0, spec.len * 0.48, spec.rBot * 0.55);
    seg.add(enableShadow(new THREE.Mesh(throatPlate, bellyMat)));

    // Prominent gill-like side scars & internal molten -> Cherenkov glowing gill/throat fissures
    const gillGeos = [];
    const gillGlowGeos = [];
    for (let side = -1; side <= 1; side += 2) {
      for (let g = 0; g < 2; g++) {
        const gy = spec.len * (0.28 + g * 0.42);
        const flap = sculptGeometry(new THREE.BoxGeometry(1.1, 1.55, 3.6, 4, 6, 8), {
          ridgeAmp: 0.20,
          ridgeFreq: 0.95,
          sharpness: 1.3,
          seed: 700 + idx * 13 + g * 5 + side,
          shapeFn: (x, y, z) => [x + (z < 0 ? side * 0.28 : 0), y, z],
        });
        flap.rotateY(side * 0.28);
        flap.rotateZ(side * -0.18);
        flap.translate(side * (spec.rTop * 0.88), gy, 0.35);
        gillGeos.push(flap);

        // Curved glowing fissure nestled right inside the gill scar
        const rx = spec.rTop * 0.98;
        gillGlowGeos.push(
          createFissureCrackGeometry(
            [
              [side * rx * 0.95, gy - 0.15, -1.2],
              [side * rx * 1.04, gy - 0.05, 0.45],
              [side * rx * 0.92, gy + 0.12, 1.95],
            ],
            [0.24, 0.44, 0.26],
            [
              [side * 0.92, 0, -0.38],
              [side * 0.98, 0, 0.18],
              [side * 0.82, 0, 0.56],
            ],
            720 + idx * 17 + g * 5 + side
          )
        );
      }

      // Ventral-lateral throat lava crack running vertically along neck tendon
      const rMid = (spec.rTop + spec.rBot) * 0.5;
      gillGlowGeos.push(
        createFissureCrackGeometry(
          [
            [side * rMid * 0.58, spec.len * 0.08, rMid * 0.92],
            [side * rMid * 0.52, spec.len * 0.52, rMid * 0.96],
            [side * rMid * 0.46, spec.len * 0.94, rMid * 0.88],
          ],
          [0.24, 0.38, 0.24],
          [
            [side * 0.54, 0, 0.84],
            [side * 0.50, 0, 0.86],
            [side * 0.46, 0, 0.88],
          ],
          760 + idx * 13 + side
        )
      );
    }
    seg.add(enableShadow(new THREE.Mesh(mergeGeometries(gillGeos), obsidianLimbMat)));
    seg.add(new THREE.Mesh(mergeGeometries(gillGlowGeos), throatSpineFissureMat));

    // Internal volumetric Cherenkov throat glow core visible through front/gill gaps
    const innerThroatGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.rTop * 0.62, spec.rBot * 0.66, spec.len * 0.9, 14, 4, true),
      plasmaHaloMat
    );
    innerThroatGlow.position.set(0, spec.len * 0.48, spec.rTop * 0.38);
    seg.add(innerThroatGlow);

    // Neck dorsal sword fin
    addDorsalFin(seg, {
      pos: [0, spec.len * 0.52, -spec.rTop * 0.85],
      rot: [-0.36 - idx * 0.06, 0, 0],
      scale: spec.finScale,
      popDir: [0, 0.62, -0.78],
      orderT: spec.orderT,
      variant: idx === 2 ? 'flank' : 'main',
      geoIdx: idx,
      popDist: 1.0 - idx * 0.16,
    });

    neckSegs.push({ group: seg, basePitch: spec.basePitch });
    neckParent = seg;
  });

  // ==========================================================================
  // 6. FIERCE SCULPTED MINUS-ZERO HEAD, ARTICULATED JAW, TEETH & PLASMA CORE
  // ==========================================================================
  const headGroup = new THREE.Group();
  headGroup.name = 'headGroup';
  headGroup.position.set(0, 4.5, 1.3); // World y ≈ 66.2, top crests ≈ 70–73m!
  neckParent.add(headGroup);

  // Sculpted rugged volcanic cranium & occiput
  const craniumGeo = sculptGeometry(new THREE.SphereGeometry(1, 28, 20), {
    scale: [3.85, 3.15, 4.4],
    ridgeAmp: 0.64,
    ridgeFreq: 0.68,
    fbmAmp: 0.24,
    sharpness: 1.4,
    seed: 801,
    shapeFn: (x, y, z) => {
      // Flattened apex predator skull roof, heavy parietal ridges, fierce rear occiput spikes
      const flatTop = y > 1.85 ? 1.85 + (y - 1.85) * 0.45 : y;
      const rearSpikes = z < -2.2 ? (z + 2.2) * 0.48 : 0;
      const narrowFront = z > 1.5 ? 1.0 - (z - 1.5) * 0.08 : 1.0;
      return [x * narrowFront, flatTop + Math.abs(x) * 0.14, z + rearSpikes];
    },
  });
  craniumGeo.translate(0, 1.25, 1.0);
  headGroup.add(enableShadow(new THREE.Mesh(craniumGeo, obsidianLimbMat)));

  // Angular crocodilian snout / upper maxilla with notched lip & sculpted nostrils
  const snoutGeo = sculptGeometry(new THREE.CylinderGeometry(1.72, 3.25, 6.8, 26, 16), {
    ridgeAmp: 0.44,
    ridgeFreq: 0.88,
    fbmAmp: 0.16,
    sharpness: 1.35,
    seed: 817,
    shapeFn: (x, y, z) => {
      // Before rotation, Y is along snout length (-3.4 back -> +3.4 tip), Z is up/down
      const u = (y + 3.4) / 6.8; // 0 rear -> 1 snout tip
      // Angular trapezoidal crocodilian muzzle cross-section
      const boxW = x * (1.08 - u * 0.12);
      // Flatten underside (z < -0.65) to create sharp menacing upper jaw lip line!
      let heightZ = z * (0.86 - u * 0.16);
      if (heightZ < -0.52) heightZ = -0.52 + (heightZ + 0.52) * 0.18;
      // Raised scarred nasal crest along top center
      const nasalRidge = heightZ > 0.5 ? Math.exp(-x * x * 0.85) * (0.76 - u * 0.15) : 0;
      // Sculpted nostril indentations near tip (u ~ 0.82)
      const nostrilDist = Math.hypot(Math.abs(x) - 0.92, (u - 0.84) * 5.2);
      const nostrilDip = heightZ > 0.25 && nostrilDist < 0.72 ? -0.42 * (1.0 - nostrilDist / 0.72) : 0;
      // Slight flared muzzle lip at tip
      const lipNotch = Math.sin(u * Math.PI * 3.0) * 0.16;
      return [boxW, y, heightZ + nasalRidge + nostrilDip + lipNotch];
    },
  });
  snoutGeo.rotateX(Math.PI / 2);
  snoutGeo.translate(0, 0.72, 5.2);
  headGroup.add(enableShadow(new THREE.Mesh(snoutGeo, obsidianLimbMat)));

  // Heavy jagged overhanging angular volcanic brow crests & fierce cheekbones (signature Minus-Zero scowl!)
  const facialCrestGeos = [];
  for (let side = -1; side <= 1; side += 2) {
    // Sweeping V-angled jagged supraorbital brow crest -> temporal horn
    const brow = sculptGeometry(new THREE.CylinderGeometry(0.48, 1.24, 5.6, 12, 8), {
      ridgeAmp: 0.34,
      ridgeFreq: 1.15,
      sharpness: 1.4,
      seed: 830 + side * 7,
      shapeFn: (x, y, z) => {
        const u = (y + 2.8) / 5.6;
        return [x * 0.88, y, z * 1.22 + u * u * 0.74];
      },
    });
    brow.rotateX(-Math.PI * 0.46);
    brow.rotateY(side * 0.36);
    brow.rotateZ(-side * 0.22);
    brow.translate(side * 2.48, 2.38, 2.88);
    facialCrestGeos.push(brow);

    // Sharp rocky obsidian temporal ear-crest flaring backward
    const earCrest = sculptGeometry(new THREE.ConeGeometry(0.98, 3.5, 8, 5), {
      ridgeAmp: 0.24,
      ridgeFreq: 1.25,
      sharpness: 1.38,
      seed: 842 + side * 5,
    });
    earCrest.rotateX(-1.18);
    earCrest.rotateY(side * 0.34);
    earCrest.translate(side * 3.58, 2.58, -0.45);
    facialCrestGeos.push(earCrest);

    // Jagged cheekbone / zygomatic volcanic armor flare
    const cheek = sculptGeometry(new THREE.CylinderGeometry(0.58, 1.18, 4.3, 10, 6), {
      ridgeAmp: 0.30,
      ridgeFreq: 1.18,
      sharpness: 1.35,
      seed: 855 + side * 11,
    });
    cheek.rotateX(Math.PI * 0.52);
    cheek.rotateY(side * 0.28);
    cheek.translate(side * 3.18, 0.35, 2.5);
    facialCrestGeos.push(cheek);
  }
  headGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(facialCrestGeos), obsidianLimbMat)));

  // Deep-set glowing predator eyes tucked fiercely under the brow crests
  const eyeSocketMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.9 });
  for (let side = -1; side <= 1; side += 2) {
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.76, 12, 10), eyeSocketMat);
    socket.scale.set(0.85, 0.72, 1.05);
    socket.position.set(side * 2.22, 1.62, 3.85);
    headGroup.add(socket);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 14), eyeMat);
    eye.position.set(side * 2.38, 1.58, 4.02);
    eye.rotation.y = side * 0.56;
    eye.rotation.x = 0.08;
    headGroup.add(eye);
  }

  // Wet crimson-red upper palate, gums & deep inner throat lining (vividly visible when roaring!)
  const upperMouthGeos = [];
  const upperPalate = sculptGeometry(new THREE.CylinderGeometry(1.42, 2.6, 6.0, 16, 4), {
    scale: [1.0, 1.0, 0.38],
    ridgeAmp: 0.09,
    ridgeFreq: 1.2,
    seed: 867,
  });
  upperPalate.rotateX(Math.PI / 2);
  upperPalate.translate(0, 0.02, 4.75);
  upperMouthGeos.push(upperPalate);

  // Deep glistening crimson inner throat funnel cavity (prevents hollow dark gap inside roaring jaws!)
  const throatLining = sculptGeometry(new THREE.CylinderGeometry(1.65, 2.35, 3.6, 14, 4, true), {
    ridgeAmp: 0.08,
    ridgeFreq: 1.4,
    seed: 871,
  });
  throatLining.rotateX(Math.PI / 2);
  throatLining.translate(0, -0.58, 1.75);
  upperMouthGeos.push(throatLining);

  // Wet crimson jaw-hinge cheek muscle curtains visible at the rear corners of the wide-open mouth
  for (let side = -1; side <= 1; side += 2) {
    const cheekMuscle = sculptGeometry(new THREE.CylinderGeometry(0.55, 0.82, 2.8, 8, 4), {
      ridgeAmp: 0.08,
      ridgeFreq: 1.6,
      seed: 874 + side * 3,
    });
    cheekMuscle.rotateX(0.42);
    cheekMuscle.rotateZ(side * 0.16);
    cheekMuscle.translate(side * 2.05, -0.82, 2.35);
    upperMouthGeos.push(cheekMuscle);
  }
  const upperMouthMesh = new THREE.Mesh(mergeGeometries(upperMouthGeos), mouthFleshMat);
  mouthFleshMat.side = THREE.DoubleSide;
  headGroup.add(upperMouthMesh);

  // 24 IRREGULAR RAZOR-SHARP UPPER TEETH!
  const upperTeethGeos = [];
  const upperCountSide = 12;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < upperCountSide; i++) {
      const t = i / (upperCountSide - 1); // 0 rear -> 1 front snout tip
      const z = 1.9 + t * 6.35;
      // U-shaped crocodilian tooth arcade
      const xMag = t < 0.78 ? THREE.MathUtils.lerp(2.45, 1.48, t / 0.78) : THREE.MathUtils.lerp(1.48, 0.28, (t - 0.78) / 0.22);
      const x = side * xMag;
      // Irregular predatory fang lengths (huge interlocking canines mid-jaw!)
      const jitter = hash3(i * 11, side + 3, 91);
      const canineBoost = Math.exp(-Math.pow((t - 0.62) * 5.0, 2)) * 0.55 + (t > 0.85 ? 0.25 : 0);
      const len = 0.62 + jitter * 0.42 + canineBoost;
      const rad = 0.16 + len * 0.11;

      const tooth = new THREE.ConeGeometry(rad, len, 6, 2);
      tooth.rotateX(Math.PI + 0.12 - t * 0.22);
      tooth.rotateZ(side * 0.08);
      tooth.translate(x, -0.05 - len * 0.42, z);
      upperTeethGeos.push(tooth);
    }
  }
  headGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(upperTeethGeos), toothMat)));

  // --- ARTICULATED LOWER JAW (`jawGroup`) ---
  const jawGroup = new THREE.Group();
  jawGroup.name = 'jawGroup';
  jawGroup.position.set(0, -0.55, 1.0);
  headGroup.add(jawGroup);

  // Heavy scarred lower mandible with jagged chin osteoderms
  const jawGeo = sculptGeometry(new THREE.CylinderGeometry(1.52, 2.9, 6.9, 24, 14), {
    ridgeAmp: 0.34,
    ridgeFreq: 0.88,
    fbmAmp: 0.14,
    seed: 889,
    shapeFn: (x, y, z) => {
      const u = (y + 3.45) / 6.9; // 0 rear hinge -> 1 chin tip
      // Flatten top of mandible (z > 0.4) to hollow out mouth floor
      let hz = z * (0.72 - u * 0.12);
      if (hz > 0.32 && Math.abs(x) < 1.8 - u * 0.7) {
        hz = 0.12;
      }
      // Jagged rocky chin keel underneath
      const uClamped = THREE.MathUtils.clamp(u, 0, 1);
      const chinSpikes = hz < -0.4 ? -0.35 * Math.pow(Math.max(0, Math.sin(uClamped * Math.PI)), 0.7) : 0;
      return [x * (1.02 - u * 0.14), y, hz + chinSpikes];
    },
  });
  jawGeo.rotateX(Math.PI / 2);
  jawGeo.translate(0, -0.65, 3.6);
  jawGroup.add(enableShadow(new THREE.Mesh(jawGeo, obsidianLimbMat)));

  // Dark fleshy tongue inside lower jaw
  const tongueGeo = sculptGeometry(new THREE.SphereGeometry(1, 16, 12), {
    scale: [1.35, 0.55, 3.1],
    ridgeAmp: 0.08,
    ridgeFreq: 1.4,
    seed: 903,
    shapeFn: (x, y, z) => [x * (1 - Math.max(0, z) * 0.14), y + Math.max(0, z) * 0.12, z],
  });
  tongueGeo.translate(0, -0.1, 3.2);
  jawGroup.add(new THREE.Mesh(tongueGeo, mouthFleshMat));

  // 20 IRREGULAR RAZOR-SHARP LOWER TEETH!
  const lowerTeethGeos = [];
  const lowerCountSide = 10;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < lowerCountSide; i++) {
      const t = i / (lowerCountSide - 1);
      const z = 1.0 + t * 5.75;
      const xMag = t < 0.75 ? THREE.MathUtils.lerp(2.12, 1.24, t / 0.75) : THREE.MathUtils.lerp(1.24, 0.25, (t - 0.75) / 0.25);
      const x = side * xMag;
      const jitter = hash3(i * 19, side + 7, 137);
      const fangBoost = Math.exp(-Math.pow((t - 0.74) * 5.2, 2)) * 0.48;
      const len = 0.56 + jitter * 0.36 + fangBoost;
      const rad = 0.15 + len * 0.1;

      const tooth = new THREE.ConeGeometry(rad, len, 6, 2);
      tooth.rotateX(-0.14 + t * 0.24);
      tooth.rotateZ(-side * 0.08);
      tooth.translate(x, -0.2 + len * 0.45, z);
      lowerTeethGeos.push(tooth);
    }
  }
  jawGroup.add(enableShadow(new THREE.Mesh(mergeGeometries(lowerTeethGeos), toothMat)));

  // --- BLINDING INNER MOUTH PLASMA CORE & BEAM EMITTER NODE ---
  const mouthEmitter = new THREE.Object3D();
  mouthEmitter.name = 'mouthEmitter';
  mouthEmitter.position.set(0, -0.65, 5.4);
  headGroup.add(mouthEmitter);

  const mouthCoreMesh = new THREE.Mesh(new THREE.SphereGeometry(1.42, 20, 16), plasmaCoreMat);
  mouthCoreMesh.position.set(0, -0.58, 4.3);
  mouthCoreMesh.visible = false;
  headGroup.add(mouthCoreMesh);

  const mouthHaloMesh = new THREE.Mesh(new THREE.SphereGeometry(2.35, 20, 16), plasmaHaloMat);
  mouthHaloMesh.position.set(0, -0.58, 4.5);
  mouthHaloMesh.visible = false;
  headGroup.add(mouthHaloMesh);

  // Inner throat plasma funnel pouring Cherenkov fire out of the esophagus into the jaws
  const mouthFunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 2.2, 4.8, 16, 4, true), plasmaHaloMat);
  mouthFunnel.rotation.x = Math.PI / 2;
  mouthFunnel.position.set(0, -0.52, 2.2);
  mouthFunnel.visible = false;
  headGroup.add(mouthFunnel);

  // ==========================================================================
  // 7. ULTRA-THICK LONG SPIKED S-CURVE TAIL (18 Segments, +28% Girth, ~82m Reach!)
  // ==========================================================================
  const tailRoot = new THREE.Group();
  tailRoot.name = 'tailRoot';
  tailRoot.position.set(0, -1.8, -7.2); // World y ≈ 26.4 for massive thick tail clearance
  pelvisGroup.add(tailRoot);

  const TAIL_SEGMENTS = 18;
  const tailSegs = [];
  let tailParent = tailRoot;
  const tailLateralMat = createAuxFinMat(0.24);

  for (let i = 0; i < TAIL_SEGMENTS; i++) {
    const t0 = i / TAIL_SEGMENTS;
    const t1 = (i + 1) / TAIL_SEGMENTS;
    // ~82m total articulated reach!
    const segLen = THREE.MathUtils.lerp(5.35, 4.15, t0);

    // +28% thicker muscular base & heavy mid-tail girth
    const rFront = THREE.MathUtils.lerp(9.1, 0.95, Math.pow(t0, 0.72));
    const rBack = THREE.MathUtils.lerp(9.1, 0.55, Math.pow(t1, 0.72));

    const segGroup = new THREE.Group();
    segGroup.name = `tailSeg${i}`;
    if (i > 0) {
      const prevLen = THREE.MathUtils.lerp(5.35, 4.15, (i - 1) / TAIL_SEGMENTS);
      segGroup.position.set(0, 0, -prevLen * 0.92);
    }
    tailParent.add(segGroup);

    // Sculpted jagged volcanic tail segment (heavy laterally-compressed muscular reptilian tail)
    const segGeo = sculptGeometry(
      new THREE.CylinderGeometry(rBack, rFront, segLen * 1.12, i < 8 ? 18 : 12, 5),
      {
        ridgeAmp: THREE.MathUtils.lerp(0.92, 0.18, t0),
        ridgeFreq: THREE.MathUtils.lerp(0.30, 0.85, t0),
        fbmAmp: THREE.MathUtils.lerp(0.36, 0.08, t0),
        sharpness: 1.32,
        seed: 1000 + i * 29,
        shapeFn: (x, y, z) => {
          // Before rotation: Y runs from base to tip, Z becomes vertical
          const vertZ = z * 1.12;
          const lateralScutes = Math.abs(x) > rBack * 0.62 ? (Math.sin(y * 2.2) * 0.24 * (1 - t0 * 0.45)) : 0;
          return [x * 0.96 + Math.sign(x) * lateralScutes, y, vertZ];
        },
      }
    );
    segGeo.rotateX(-Math.PI / 2); // Align along -Z
    segGeo.translate(0, 0, -segLen * 0.48);
    segGroup.add(enableShadow(new THREE.Mesh(segGeo, obsidianLimbMat)));

    // Armored ventral underside plates along the first 12 heavy tail segments
    if (i < 12) {
      const underPlate = sculptGeometry(new THREE.CylinderGeometry(rBack * 0.55, rFront * 0.58, segLen * 0.82, 10, 3), {
        ridgeAmp: 0.18 * (1 - t0 * 0.6),
        ridgeFreq: 0.8,
        seed: 1200 + i * 11,
        shapeFn: (x, y, z) => [x * 0.85, y, z * 0.42],
      });
      underPlate.rotateX(-Math.PI / 2);
      underPlate.translate(0, -rFront * 0.78, -segLen * 0.48);
      segGroup.add(enableShadow(new THREE.Mesh(underPlate, bellyMat)));
    }

    // Razor-sharp obsidian sword dorsal fins along the tail's top ridge (segments 0..13)
    if (i < 14) {
      const finT = 1.0 - i / 14; // 1.0 near pelvis -> 0.07 toward tail tip
      const orderT = THREE.MathUtils.lerp(0.46, 0.02, i / 13);
      const h = THREE.MathUtils.lerp(1.9, 8.2, Math.pow(finT, 1.12));
      const w = h * 0.45;
      const d = h * 0.64;

      addDorsalFin(segGroup, {
        pos: [0, rFront * 0.84, -segLen * 0.46],
        rot: [-0.42 - t0 * 0.26, 0, 0],
        scale: [w, h, d],
        popDir: [0, 0.86, -0.5],
        orderT,
        variant: i < 4 ? 'main' : 'tail',
        geoIdx: i,
        popDist: THREE.MathUtils.lerp(1.15, 0.42, i / 13),
      });

      // Flanking sword dorsal fins on ultra-thick upper tail (first 4 segments = 8 flanking blades!)
      if (i < 4) {
        for (let side = -1; side <= 1; side += 2) {
          addDorsalFin(segGroup, {
            pos: [side * rFront * 0.44, rFront * 0.62, -segLen * 0.48],
            rot: [-0.48, side * 0.12, -side * 0.56],
            scale: [w * 0.66, h * 0.65, d * 0.64],
            popDir: [side * 0.54, 0.72, -0.44],
            orderT: orderT - 0.015,
            variant: 'flank',
            geoIdx: i + (side > 0 ? 0 : 1),
            popDist: 0.84 - i * 0.1,
          });
        }
      }
    }

    // Sharp dorsal-flank & lateral obsidian spike clusters along tail segments 0..14!
    if (i < 15) {
      const rMid = (rFront + rBack) * 0.5;
      const tailSpikeSpecs = [];
      for (let side = -1; side <= 1; side += 2) {
        // Primary swept-back lateral tail armor spike
        tailSpikeSpecs.push({
          pos: [side * rMid * 0.86, rMid * 0.18, -segLen * 0.42],
          rot: [-0.55 - t0 * 0.18, side * 0.24, -side * 1.28],
          r: Math.max(0.24, rMid * 0.14),
          h: Math.max(1.15, rMid * 0.52),
        });
        // Secondary upper-lateral obsidian jagged shard offset aft
        tailSpikeSpecs.push({
          pos: [side * rMid * 0.64, rMid * 0.56, -segLen * 0.68],
          rot: [-0.62 - t0 * 0.15, side * 0.18, -side * 0.84],
          r: Math.max(0.18, rMid * 0.11),
          h: Math.max(0.95, rMid * 0.40),
        });
      }
      segGroup.add(enableShadow(new THREE.Mesh(buildObsidianSpikeCluster(tailSpikeSpecs, 3000 + i * 37), tailLateralMat)));
    }

    // Sharp bony obsidian ridge tip on the final tail segment
    if (i === TAIL_SEGMENTS - 1) {
      const tipSpike = sculptGeometry(new THREE.ConeGeometry(0.86, 4.6, 8, 5), {
        ridgeAmp: 0.12,
        ridgeFreq: 1.4,
        sharpness: 1.35,
        seed: 1399,
      });
      tipSpike.rotateX(-Math.PI / 2);
      tipSpike.translate(0, 0, -segLen - 1.5);
      segGroup.add(enableShadow(new THREE.Mesh(tipSpike, obsidianLimbMat)));
    }

    // Pronounced muscular S-curve swooping powerfully down near the street (botY ~ 4.5m+) then curling up at the spiked tip!
    let basePitch = 0;
    if (i === 0) basePitch = -0.34;
    else if (i <= 4) basePitch = -0.075;
    else if (i <= 10) basePitch = 0.095;
    else if (i <= 14) basePitch = 0.068;
    else basePitch = 0.045;

    // Dramatic sweeping horizontal S-curve (bold outward arc -> sweeping counter-curl -> predatory whip!)
    let baseYaw = 0;
    if (i <= 4) baseYaw = -0.145;
    else if (i <= 10) baseYaw = 0.135;
    else if (i <= 14) baseYaw = -0.155;
    else baseYaw = 0.085;

    segGroup.rotation.set(basePitch, baseYaw, 0);

    tailSegs.push({
      group: segGroup,
      basePitch,
      baseYaw,
      index: i,
    });

    tailParent = segGroup;
  }

  // ==========================================================================
  // 8. ANIMATION STATE MACHINE & REALTIME TARGET TRACKING
  // ==========================================================================
  const magmaRootColor = new THREE.Color(0xff4208);
  const magmaHotColor = new THREE.Color(0xff6b14);
  const magmaEmberColor = new THREE.Color(0xd92804);
  const chargeColor = new THREE.Color(0x0ec8ff);
  const clashColor = new THREE.Color(0x6ef2ff);
  const mouthCrimsonEmissive = new THREE.Color(0x2b0507);
  const mouthCherenkovEmissive = new THREE.Color(0x1ad8ff);
  const tmpColor = new THREE.Color();

  const defaultTarget = new THREE.Vector3(27, 46, -98);
  const localTarget = new THREE.Vector3();
  const invGroupQuat = new THREE.Quaternion();

  // Smoothed state channels for weighty, seamless kaiju transitions
  let lastTime = null;
  let smoothAimWeight = 0.42;
  let smoothHunch = 0.0;
  let smoothRecoil = 0.0;
  let smoothRoar = 0.0;
  let smoothJaw = 0.16;
  let smoothPlasma = 0.0;
  let smoothBodyFissure = 1.05;
  let smoothThroatFissure = 1.05;
  let smoothThroatBlueShift = 0.0;
  let smoothSkinMagma = 1.15;
  let smoothEyeCharge = 0.0;

  function damp(cur, target, lambda, dt) {
    return THREE.MathUtils.lerp(cur, target, 1 - Math.exp(-lambda * dt));
  }

  function update(time, battleState = {}) {
    const dt = lastTime === null ? 0.016 : THREE.MathUtils.clamp(time - lastTime, 0.001, 0.05);
    lastTime = time;

    const phase = battleState.phase || 'idle';
    const chargeProgress = THREE.MathUtils.clamp(battleState.chargeProgress ?? 0, 0, 1);
    const beamPower = THREE.MathUtils.clamp(battleState.beamPower ?? 0, 0, 1.5);
    const roarAmount = THREE.MathUtils.clamp(battleState.roarAmount ?? 0, 0, 1);
    const targetPos = battleState.targetPos || defaultTarget;

    // ------------------------------------------------------------------------
    // A. Compute Target Direction in Godzilla's Local Space
    // ------------------------------------------------------------------------
    invGroupQuat.copy(group.quaternion).invert();
    // Aim origin roughly at Godzilla's upper neck/head height in local space
    localTarget.copy(targetPos).sub(group.position).applyQuaternion(invGroupQuat);
    const dx = localTarget.x;
    const dy = localTarget.y - 63.5;
    const dz = localTarget.z - 12.0;
    const horizDist = Math.max(1.0, Math.hypot(dx, dz));

    const rawAimYaw = Math.atan2(dx, dz);
    const rawAimPitch = -Math.atan2(dy, horizDist); // +X rotation pitches down, -X pitches up
    const clampedAimYaw = THREE.MathUtils.clamp(rawAimYaw, -1.25, 1.42);
    const clampedAimPitch = THREE.MathUtils.clamp(rawAimPitch, -0.58, 0.52);

    // ------------------------------------------------------------------------
    // B. Phase Targets (Smooth Weighty Interpolation + Dual Magma/Cherenkov State)
    // ------------------------------------------------------------------------
    const lavaBreath = 0.5 + 0.5 * Math.sin(time * 1.85);
    const lavaPulseFast = 0.5 + 0.5 * Math.sin(time * 4.4);

    let targetAimWeight = 0.42;
    let targetHunch = 0.0;
    let targetRecoil = 0.0;
    let targetJaw = 0.14 + 0.05 * Math.sin(time * 1.4);
    let targetPlasma = 0.0;
    // Living molten lava breathing (0.85..1.55 in idle/roar, surging to 1.85 at charge onset)
    let targetSkinMagma = 0.85 + lavaBreath * 0.62 + lavaPulseFast * 0.08;
    let targetBodyFissure = 0.88 + lavaBreath * 0.42;
    let targetThroatFissure = 0.92 + lavaBreath * 0.42;
    let targetThroatBlueShift = 0.0;
    let targetEyeCharge = 0.0;

    if (phase === 'roar') {
      targetAimWeight = 0.34;
      // Ferocious forward-leaning roar stance (deep predatory torso lean while head arches wide roaring!)
      targetHunch = 0.12 * roarAmount;
      targetJaw = 0.24 + 0.50 * roarAmount + 0.04 * Math.sin(time * 22.0) * roarAmount;
      targetPlasma = 0.05 * roarAmount;
      targetSkinMagma = 1.10 + lavaBreath * 0.25 + roarAmount * 0.25;
      targetBodyFissure = 1.05 + roarAmount * 0.38;
      targetThroatFissure = 1.12 + roarAmount * 0.42;
      targetThroatBlueShift = 0.0;
      targetEyeCharge = 0.14 * roarAmount;
    } else if (phase === 'charge') {
      targetAimWeight = THREE.MathUtils.lerp(0.55, 1.0, THREE.MathUtils.smoothstep(chargeProgress, 0.0, 0.72));
      targetHunch = Math.sin(chargeProgress * Math.PI * 0.78) * 1.0; // Deep menacing predator crouch
      // Jaw clenches early while building energy, then pries wide as plasma fills mouth
      targetJaw =
        chargeProgress < 0.45
          ? THREE.MathUtils.lerp(0.18, 0.26, chargeProgress / 0.45)
          : THREE.MathUtils.lerp(0.26, 0.62, (chargeProgress - 0.45) / 0.55);
      targetPlasma = THREE.MathUtils.smoothstep(chargeProgress, 0.50, 1.0) * 0.95;

      // Molten obsidian magma surges hotter to 1.85 at start of charge, then shifts to dramatic ember contrast as fins ignite blue!
      const onsetSurge = Math.sin(THREE.MathUtils.clamp(chargeProgress / 0.45, 0, 1) * Math.PI);
      const lateContrast = THREE.MathUtils.smoothstep(chargeProgress, 0.48, 0.95);
      targetSkinMagma = THREE.MathUtils.lerp(1.22 + onsetSurge * 0.63, 1.28 + lavaPulseFast * 0.18, lateContrast);
      targetBodyFissure = 1.15 + onsetSurge * 0.35 + lavaPulseFast * 0.12;
      targetThroatFissure = 1.15 + THREE.MathUtils.smoothstep(chargeProgress, 0.30, 1.0) * 0.55;
      targetThroatBlueShift = THREE.MathUtils.smoothstep(chargeProgress, 0.36, 0.88);
      targetEyeCharge = THREE.MathUtils.smoothstep(chargeProgress, 0.38, 1.0);
    } else if (phase === 'victory') {
      // Triumphant skyward victory roar with roaring blazing Cherenkov fins over molten obsidian armor!
      targetAimWeight = 0.15;
      targetHunch = -0.22 * roarAmount;
      targetJaw = 0.32 + 0.44 * roarAmount + 0.05 * Math.sin(time * 24.0);
      targetPlasma = 0.32 + beamPower * 0.8;
      targetSkinMagma = 1.32 + lavaPulseFast * 0.28;
      targetBodyFissure = 1.22 + roarAmount * 0.30;
      targetThroatFissure = 1.35 + roarAmount * 0.35;
      targetThroatBlueShift = 0.95;
      targetEyeCharge = 1.0;
    } else if (phase === 'clash') {
      targetAimWeight = 1.0;
      targetHunch = 0.66;
      targetRecoil = 0.28 + 0.72 * Math.min(1, beamPower);
      targetJaw = 0.70 + 0.045 * Math.sin(time * 44.0);
      targetPlasma = 1.0 + 0.35 * beamPower;
      targetSkinMagma = 1.28 + lavaPulseFast * 0.32;
      targetBodyFissure = 1.25 + 0.25 * Math.min(1, beamPower);
      targetThroatFissure = 1.45 + 0.35 * Math.min(1, beamPower);
      targetThroatBlueShift = 1.0;
      targetEyeCharge = 1.0;
    } else if (phase === 'recovery') {
      targetAimWeight = 0.48;
      targetHunch = -0.24; // Recoil upward venting nuclear steam
      targetRecoil = 0.15;
      targetJaw = 0.24 + 0.22 * Math.max(0, Math.sin(time * 2.5));
      targetPlasma = Math.max(0, beamPower * 0.55);
      targetSkinMagma = 1.05 + lavaBreath * 0.35;
      targetBodyFissure = 0.98 + lavaBreath * 0.32;
      targetThroatFissure = 1.0 + beamPower * 0.45;
      targetThroatBlueShift = THREE.MathUtils.clamp(beamPower * 0.82, 0, 1);
      targetEyeCharge = THREE.MathUtils.clamp(beamPower * 0.7, 0.1, 0.65);
    } else {
      // idle (can still blend roarAmount if externally pulsed)
      if (roarAmount > 0.01) {
        targetJaw = THREE.MathUtils.lerp(targetJaw, 0.68, roarAmount);
        targetHunch = 0.10 * roarAmount;
        targetSkinMagma = THREE.MathUtils.lerp(targetSkinMagma, 1.52, roarAmount);
      }
    }

    smoothAimWeight = damp(smoothAimWeight, targetAimWeight, 3.6, dt);
    smoothHunch = damp(smoothHunch, targetHunch, 3.2, dt);
    smoothRecoil = damp(smoothRecoil, targetRecoil, 8.5, dt);
    smoothRoar = damp(smoothRoar, roarAmount, 5.0, dt);
    smoothJaw = damp(smoothJaw, targetJaw, 7.5, dt);
    smoothPlasma = damp(smoothPlasma, targetPlasma, 6.5, dt);
    smoothSkinMagma = damp(smoothSkinMagma, targetSkinMagma, 4.8, dt);
    smoothBodyFissure = damp(smoothBodyFissure, targetBodyFissure, 5.0, dt);
    smoothThroatFissure = damp(smoothThroatFissure, targetThroatFissure, 5.2, dt);
    smoothThroatBlueShift = damp(smoothThroatBlueShift, targetThroatBlueShift, 4.4, dt);
    smoothEyeCharge = damp(smoothEyeCharge, targetEyeCharge, 4.5, dt);

    // Drive restrained heavy molten magma emission deep inside `godzilla_skin.jpg` rock fractures
    skinMat.emissiveIntensity = smoothSkinMagma * 0.46;
    obsidianLimbMat.emissiveIntensity = smoothSkinMagma * 0.24;
    if (phase === 'charge' && chargeProgress < 0.45) {
      tmpColor.copy(magmaRootColor).lerp(magmaHotColor, THREE.MathUtils.clamp(chargeProgress / 0.35, 0, 1));
    } else if (smoothThroatBlueShift > 0.25) {
      // Subtle deeper ember-crimson magma contrast while Cherenkov blue blazes overhead
      tmpColor.copy(magmaRootColor).lerp(magmaEmberColor, smoothThroatBlueShift * 0.42);
    } else {
      tmpColor.copy(magmaRootColor).lerp(magmaHotColor, lavaBreath * 0.30);
    }
    skinMat.emissive.copy(tmpColor);
    obsidianLimbMat.emissive.copy(tmpColor);

    // ------------------------------------------------------------------------
    // C. Heavy Breathing, Pelvis Crouch & Ground-Locked Leg Flex
    // ------------------------------------------------------------------------
    const breath = Math.sin(time * 1.35);
    const breathDeep = Math.sin(time * 0.68);
    const recoilShake = smoothRecoil * 0.018;

    const crouchY = Math.max(0, smoothHunch) * 1.15;
    pelvisGroup.position.y = PELVIS_BASE_Y - crouchY + breath * 0.24;
    pelvisGroup.position.x = Math.sin(time * 0.52) * 0.32;
    pelvisGroup.position.z = PELVIS_BASE_Z + Math.max(0, smoothHunch) * 0.65;
    pelvisGroup.rotation.z = Math.sin(time * 0.52) * 0.022;
    pelvisGroup.rotation.x = Math.max(0, smoothHunch) * 0.075;

    // Flex legs harmoniously with pelvis crouch while feet stay 100% bolted to y = 0!
    for (const leg of legs) {
      const kneeBend = crouchY * 0.085 - breath * 0.012;
      leg.anklePivot.rotation.x = leg.baseAnkleX + kneeBend;
      leg.kneePivot.rotation.x = leg.baseKneeX - kneeBend * 1.75;
    }

    // ------------------------------------------------------------------------
    // D. Ferocious Forward-Leaning Torso Hunch, Breathing Chest Heave & Target Yaw
    // ------------------------------------------------------------------------
    const aimYaw = clampedAimYaw * smoothAimWeight;
    const aimPitch = clampedAimPitch * smoothAimWeight;

    torsoGroup.rotation.y = aimYaw * 0.28 + Math.sin(time * 0.62) * 0.04;
    // Deeper predatory forward lean (0.14 base lean) maintaining menacing forward drive even during roar!
    torsoGroup.rotation.x =
      0.14 +
      smoothHunch * 0.26 -
      smoothRoar * 0.06 +
      breath * 0.026 +
      Math.sin(time * 36.0) * recoilShake;
    torsoGroup.rotation.z = -aimYaw * 0.05 + Math.cos(time * 0.62) * 0.018;

    // Heavy organic chest heave scaling
    const chestScale = 1.0 + breath * 0.024 + (phase === 'charge' ? chargeProgress * 0.032 : 0);
    torsoGroup.scale.set(chestScale, 1.0 + breath * 0.012, chestScale);

    // ------------------------------------------------------------------------
    // E. Articulated 3-Segment Neck & Fierce Head Aiming / Roar / Recoil
    // ------------------------------------------------------------------------
    const roarPitchLift = -smoothRoar * 0.44;
    const recoveryLift = phase === 'recovery' ? -0.26 : 0;

    neckSegs.forEach((seg, idx) => {
      const yawShare = idx === 0 ? 0.16 : idx === 1 ? 0.17 : 0.15;
      const pitchShare = idx === 0 ? 0.22 : idx === 1 ? 0.24 : 0.22;
      const sway = Math.sin(time * 1.1 - idx * 0.55) * 0.028;
      const vib = Math.sin(time * 43.0 + idx * 1.7) * recoilShake * 1.25;

      seg.group.rotation.y = aimYaw * yawShare + sway;
      seg.group.rotation.x =
        seg.basePitch +
        aimPitch * pitchShare +
        roarPitchLift * (idx === 0 ? 0.18 : 0.34) +
        recoveryLift * 0.25 +
        smoothHunch * (idx === 0 ? 0.08 : -0.05) +
        vib;
      seg.group.rotation.z = -aimYaw * 0.035 + Math.cos(time * 0.9 - idx * 0.5) * 0.02;
    });

    // Head finishes target lock + intense recoil vibration during atomic beam clash!
    const headVibX = Math.sin(time * 51.0) * recoilShake * 1.8;
    const headVibY = Math.cos(time * 47.0) * recoilShake * 1.5;
    headGroup.rotation.y = aimYaw * 0.24 + Math.sin(time * 0.85) * 0.045 + headVibY;
    headGroup.rotation.x =
      -0.14 +
      aimPitch * 0.32 +
      roarPitchLift * 0.48 +
      recoveryLift * 0.38 -
      smoothHunch * 0.18 +
      headVibX;
    headGroup.rotation.z = -aimYaw * 0.06 + Math.sin(time * 1.2) * 0.025;

    // Articulated wide-roaring lower jaw opening (exposing wet crimson mouth & fangs!)
    jawGroup.rotation.x = THREE.MathUtils.clamp(smoothJaw, 0.08, 0.78);

    // ------------------------------------------------------------------------
    // F. Wider-Splayed Muscular Arms Thrust Outward & Razor Claw Flexing
    // ------------------------------------------------------------------------
    const clawClench =
      phase === 'charge'
        ? chargeProgress * 0.65
        : phase === 'clash'
        ? 0.72 + 0.1 * Math.sin(time * 32.0)
        : 0.12 + 0.16 * smoothRoar;

    for (const arm of arms) {
      const s = arm.side;
      const armWave = Math.sin(time * 1.5 + s * 1.1);
      const roarFlare = smoothRoar * 0.38;
      const chargeBrace = Math.max(0, smoothHunch) * 0.26;
      const twitch = Math.sin(time * 28.0 + s) * recoilShake * 1.6;

      arm.shoulderPivot.rotation.x = arm.baseShoulder.x - roarFlare * 0.72 + chargeBrace + armWave * 0.08 + twitch;
      arm.shoulderPivot.rotation.y = arm.baseShoulder.y + s * (roarFlare * 0.42 - chargeBrace * 0.18);
      arm.shoulderPivot.rotation.z = arm.baseShoulder.z + s * (roarFlare * 0.46 + breathDeep * 0.07);

      arm.elbowPivot.rotation.x = arm.baseElbow.x - clawClench * 0.24 + roarFlare * 0.22 + Math.cos(time * 1.9 + s) * 0.07;
      arm.handPivot.rotation.z = s * (0.08 + roarFlare * 0.2 + Math.sin(time * 2.2 + s) * 0.12);

      arm.clawPivots.forEach((fp, fIdx) => {
        fp.rotation.x = 0.22 + clawClench * (0.48 + fIdx * 0.06) - roarFlare * 0.18;
      });
    }

    // ------------------------------------------------------------------------
    // G. Colossal 18-Segment Spiked S-Curve Tail Momentum Wave
    // ------------------------------------------------------------------------
    const tailSpeed = phase === 'clash' ? 1.55 : phase === 'charge' ? 1.32 : 1.05;
    const tailAmp = phase === 'clash' ? 1.22 : phase === 'roar' ? 1.18 : 1.0;

    for (const seg of tailSegs) {
      const i = seg.index;
      const t = i / (TAIL_SEGMENTS - 1);
      // Heavy low-frequency inertia at base, sinuous whip toward the tip
      const ampScale = (0.024 + t * 0.088) * tailAmp;
      const yawWave = Math.sin(time * tailSpeed - i * 0.34) * ampScale;
      const pitchWave = Math.cos(time * (tailSpeed * 0.72) - i * 0.28) * ampScale * 0.36;

      seg.group.rotation.y = seg.baseYaw + yawWave;
      seg.group.rotation.x = seg.basePitch + pitchWave;
      seg.group.rotation.z = yawWave * 0.26;
    }

    // ------------------------------------------------------------------------
    // H. DUAL-STATE DORSAL SWORD FINS: MOLTEN MAGMA ROOTS -> SEQUENTIAL CHERENKOV BLUE WAVE!
    // ------------------------------------------------------------------------
    const waveHead = chargeProgress * 1.24;

    function computeDualFinState(ord, phaseJitter) {
      let popAmount = 0.0;
      let magmaInt = 1.45;
      let chMix = 0.0;
      let chInt = 0.0;

      const idleWave = 0.5 + 0.5 * Math.sin(time * 2.0 - ord * 5.2 + phaseJitter * 0.25);

      if (phase === 'charge') {
        // Sequential tail-tip -> mid-back -> neck pop-out & pitch-black crystal -> Cherenkov cyan-blue ignition!
        const activate = THREE.MathUtils.smoothstep(waveHead, ord - 0.15, ord + 0.05);
        const frontSpike = Math.exp(-Math.pow((waveHead - ord) * 9.0, 2));

        popAmount = activate * (1.0 + frontSpike * 0.18);
        magmaInt = 0.0;
        chMix = activate;
        const reactorPulse = 0.86 + 0.14 * Math.sin(time * 16.0 - ord * 12.0);
        chInt = activate * (3.2 + chargeProgress * 1.85 + frontSpike * 1.4) * reactorPulse;
      } else if (phase === 'victory') {
        const vicWave = 0.80 + 0.20 * Math.sin(time * 16.0 - ord * 10.0);
        popAmount = 1.04;
        magmaInt = 0.0;
        chMix = 1.0;
        chInt = 3.8 * vicWave;
      } else if (phase === 'clash') {
        const shudder = 0.06 * Math.sin(time * 38.0 + phaseJitter);
        popAmount = 1.08 + shudder;
        const plasmaWave = 0.84 + 0.16 * Math.sin(time * 22.0 - ord * 14.0);
        magmaInt = 0.0;
        chMix = 1.0;
        chInt = (4.1 + Math.min(1.0, beamPower) * 1.45) * plasmaWave;
      } else if (phase === 'recovery') {
        const coolWave = 0.5 + 0.5 * Math.sin(time * 6.5 - ord * 7.0);
        const residual = THREE.MathUtils.clamp(beamPower * 0.9, 0, 1);
        popAmount = residual * 0.65;
        magmaInt = 0.0;
        chMix = residual;
        chInt = residual * (3.2 + coolWave * 0.85);
      } else if (phase === 'roar') {
        // Pitch-black obsidian crystal fins at roar (only ignite Cherenkov blue when charging atomic breath!)
        popAmount = smoothRoar * 0.18;
        magmaInt = 0.0;
        chMix = 0.0;
        chInt = 0.0;
      } else {
        // Idle: pure pitch-black obsidian crystal fins catching night rim light only
        popAmount = 0.0;
        magmaInt = 0.0;
        chMix = 0.0;
        chInt = 0.0;
      }

      return { popAmount, magmaInt, chMix, chInt };
    }

    for (const fin of dorsalFins) {
      const { popAmount, magmaInt, chMix, chInt } = computeDualFinState(fin.orderT, fin.phaseJitter);

      // Apply pop-out displacement along spine normal
      const disp = popAmount * fin.popDist;
      fin.mesh.position.set(
        fin.basePos.x + fin.popDir.x * disp,
        fin.basePos.y + fin.popDir.y * disp,
        fin.basePos.z + fin.popDir.z * disp
      );

      // Update dual-state GLSL uniforms (magma root -> Cherenkov cyan-blue)
      fin.uniforms.uMagmaIntensity.value = magmaInt;
      fin.uniforms.uCherenkov.value = chMix;
      fin.uniforms.uCherenkovIntensity.value = chInt;

      // Mirror summary emissive color on material for external inspection consistency
      if (chMix < 0.01) {
        fin.mat.emissive.copy(magmaRootColor);
        fin.mat.emissiveIntensity = magmaInt;
      } else {
        tmpColor.copy(magmaRootColor).lerp(chMix > 0.75 ? clashColor : chargeColor, chMix);
        fin.mat.emissive.copy(tmpColor);
        fin.mat.emissiveIntensity = Math.max(magmaInt, chInt);
      }
    }

    // Update merged auxiliary obsidian spike clusters (upper back, shoulder blades, pelvis, tail lateral)
    for (const aux of auxFinEntries) {
      const { magmaInt, chMix, chInt } = computeDualFinState(aux.orderT, aux.orderT * 9.0);
      aux.uniforms.uMagmaIntensity.value = magmaInt * 0.92;
      aux.uniforms.uCherenkov.value = chMix;
      aux.uniforms.uCherenkovIntensity.value = chInt * 0.82;
    }

    // ------------------------------------------------------------------------
    // I. Update Custom GLSL Shaders (Mouth Plasma Core, Magma/Cherenkov Fissures, Eyes)
    // ------------------------------------------------------------------------
    plasmaCoreMat.uniforms.uTime.value = time;
    plasmaCoreMat.uniforms.uPower.value = smoothPlasma;

    plasmaHaloMat.uniforms.uTime.value = time;
    plasmaHaloMat.uniforms.uPower.value = smoothPlasma;

    bodyFissureMat.uniforms.uTime.value = time;
    bodyFissureMat.uniforms.uIntensity.value = smoothBodyFissure * 0.62;
    bodyFissureMat.uniforms.uBlueShift.value = 0.0;

    throatSpineFissureMat.uniforms.uTime.value = time;
    throatSpineFissureMat.uniforms.uIntensity.value = smoothThroatFissure;
    throatSpineFissureMat.uniforms.uBlueShift.value = smoothThroatBlueShift;

    eyeMat.uniforms.uTime.value = time;
    eyeMat.uniforms.uCharge.value = smoothEyeCharge;

    // Wet crimson-red inner mouth flesh glows warm crimson while roaring, then floods Cherenkov blue during beam!
    const mouthBlueMix = THREE.MathUtils.smoothstep(smoothPlasma, 0.12, 0.55);
    mouthFleshMat.emissive.copy(mouthCrimsonEmissive).lerp(mouthCherenkovEmissive, mouthBlueMix);
    mouthFleshMat.emissiveIntensity = 0.28 + smoothRoar * 0.24 + smoothPlasma * 2.8;

    const showPlasma = smoothPlasma > 0.03;
    mouthCoreMesh.visible = showPlasma;
    mouthHaloMesh.visible = showPlasma;
    mouthFunnel.visible = showPlasma;
    if (showPlasma) {
      const pulse = 1.0 + 0.12 * Math.sin(time * 32.0);
      const coreScale = THREE.MathUtils.lerp(0.25, 1.35, Math.min(1.15, smoothPlasma)) * pulse;
      mouthCoreMesh.scale.setScalar(coreScale);
      mouthHaloMesh.scale.setScalar(coreScale * 1.18);
    }

    // Keep world matrices synchronized for exact VFX / GI light attachment
    group.updateMatrixWorld(true);
  }

  // Initialize pose immediately so first frame & world-position queries are accurate
  update(0, { phase: 'idle', chargeProgress: 0, beamPower: 0, roarAmount: 0, targetPos: defaultTarget });

  return {
    group,
    update,
    getMouthWorldPos(out = new THREE.Vector3()) {
      group.updateWorldMatrix(true, true);
      return mouthEmitter.getWorldPosition(out);
    },
    getDorsalCorePos(out = new THREE.Vector3()) {
      group.updateWorldMatrix(true, true);
      return dorsalCoreNode.getWorldPosition(out);
    },
  };
}
