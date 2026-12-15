import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTileNoise(gridSize, seed) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  return function sample(u, v) {
    const x = (((u % 1) + 1) % 1) * gridSize;
    const y = (((v % 1) + 1) % 1) * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    return n00 + (n10 - n00) * sx + (n01 - n00 + (n00 - n10 - n01 + n11) * sx) * sy;
  };
}

function fbmTile(u, v, octaves) {
  let val = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves.length; i++) {
    val += octaves[i](u, v) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return val / norm;
}

function finalizeTexture(canvas, { srgb = true, repeat = [1, 1], anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 1. PITCH-BLACK WET CHARCOAL ASPHALT & HIGH-CONTRAST PUDDLE ROUGHNESS/BUMP
 * Base color: #07090d charcoal-black; sharp distinction between gritty rough tarmac (0.82)
 * and irregular glass-mirror puddles (0.02), with worn crosswalks, cracks & faded lane markings.
 */
function createWetAsphaltTextures(anisotropy) {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  albedoCanvas.width = roughCanvas.width = bumpCanvas.width = size;
  albedoCanvas.height = roughCanvas.height = bumpCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  const puddleOct = [makeTileNoise(4, 111), makeTileNoise(8, 112), makeTileNoise(16, 113), makeTileNoise(32, 114)];
  const grainOct = [makeTileNoise(48, 211), makeTileNoise(96, 212), makeTileNoise(192, 213)];
  const crackOct = [makeTileNoise(10, 311), makeTileNoise(22, 312), makeTileNoise(44, 313)];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const pRaw = fbmTile(u, v, puddleOct);
      const grain = fbmTile(u, v, grainOct);
      const crackVal = Math.abs(fbmTile(u, v, crackOct) - 0.5);
      const crack = crackVal < 0.011 ? 1.0 - crackVal / 0.011 : 0.0;

      // High-contrast puddle threshold: ~34% irregular puddles, ~66% gritty damp black tarmac
      const puddleMask = THREE.MathUtils.smoothstep(pRaw, 0.50, 0.56);

      // Pitch-black wet charcoal asphalt (#07090d .. #13161c)
      const base = 6.5 + grain * 12.5 - puddleMask * 4.5 - crack * 6.0;
      aImg.data[idx] = Math.max(2, Math.min(255, Math.floor(base * 0.92)));
      aImg.data[idx + 1] = Math.max(3, Math.min(255, Math.floor(base * 0.96)));
      aImg.data[idx + 2] = Math.max(4, Math.min(255, Math.floor(base * 1.12)));
      aImg.data[idx + 3] = 255;

      // Extreme Roughness contrast: rough matte tarmac (0.76..0.94) vs mirror puddle (0.02)
      const rough = THREE.MathUtils.lerp(0.74 + grain * 0.20, 0.02, puddleMask);
      const rByte = Math.floor(THREE.MathUtils.clamp(rough, 0.01, 0.98) * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      // Gritty sharp asphalt bump outside puddles, mirror-flat inside puddles
      const bump = THREE.MathUtils.lerp(0.52 + (grain - 0.5) * 0.95 - crack * 0.5, 0.5, puddleMask);
      const bByte = Math.max(0, Math.min(255, Math.floor(bump * 255)));
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Grimy, weathered faded amber center lines & chipped crosswalk bars
  const rand = mulberry32(419);
  aCtx.save();
  aCtx.globalAlpha = 0.24;
  aCtx.fillStyle = '#8f6b32';
  for (let y = 0; y < size; y += 10) {
    if (rand() < 0.22) continue;
    aCtx.fillRect(size * 0.486, y, 7, 8);
    aCtx.fillRect(size * 0.506, y, 7, 8);
  }
  // Faded weathered dashed lane markers
  aCtx.fillStyle = '#5c6670';
  aCtx.globalAlpha = 0.16;
  for (let i = 0; i < 4; i++) {
    const ly = i * (size / 4) + 32;
    aCtx.fillRect(size * 0.24, ly, 7, size / 4 - 92);
    aCtx.fillRect(size * 0.75, ly, 7, size / 4 - 92);
  }
  // Subtle worn crosswalk band near top edge of tile (sparsely chipped)
  aCtx.globalAlpha = 0.14;
  aCtx.fillStyle = '#687078';
  for (let cx = 70; cx < size - 70; cx += 88) {
    for (let s = 0; s < 16; s++) {
      if (rand() < 0.35) continue;
      aCtx.fillRect(cx + rand() * 34, 24 + s * 6, 22, 5);
    }
  }
  aCtx.restore();

  return {
    map: finalizeTexture(albedoCanvas, { srgb: true, repeat: [2, 12], anisotropy }),
    roughnessMap: finalizeTexture(roughCanvas, { srgb: false, repeat: [2, 12], anisotropy }),
    bumpMap: finalizeTexture(bumpCanvas, { srgb: false, repeat: [2, 12], anisotropy }),
  };
}

/**
 * 2. 1982 BLADE RUNNER DOUGLAS TRUMBULL MINIATURE SKYSCRAPER FACADES
 * 75%+ pitch-dark soot-stained concrete & iron-ribbed heavy industrial cladding.
 * Remaining 20-25%: dense needle-pinhole micro-lights in warm tungsten amber (#ffbe6b),
 * pale incandescent white, and muted cold slate-blue (#7aa8cc) for massive scale!
 */
function createBuildingFacadeStyle(styleIdx, anisotropy) {
  const w = 512;
  const h = 1024;
  const rand = mulberry32(2049 + styleIdx * 137);

  const mapC = document.createElement('canvas');
  const emC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  mapC.width = emC.width = roughC.width = bumpC.width = w;
  mapC.height = emC.height = roughC.height = bumpC.height = h;

  const mCtx = mapC.getContext('2d');
  const eCtx = emC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const bCtx = bumpC.getContext('2d');

  // Deep soot-charcoal / oxidized iron / dark slate concrete base
  const bases = ['#090b0f', '#0c0b0c', '#080c10', '#0b0a09'];
  mCtx.fillStyle = bases[styleIdx % 4];
  mCtx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = styleIdx === 3 ? '#585858' : '#8c8c8c';
  rCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, w, h);

  // Heavy brutalist vertical fluted ribs & recessed industrial channels
  const ribCount = styleIdx === 3 ? 12 : 16;
  const ribStep = w / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const x = i * ribStep;
    mCtx.fillStyle = i % 2 === 0 ? '#11151b' : '#05070a';
    mCtx.fillRect(x, 0, 5, h);
    bCtx.fillStyle = '#d4d4d4';
    bCtx.fillRect(x, 0, 4, h);
    bCtx.fillStyle = '#2c2c2c';
    bCtx.fillRect(x + 4, 0, 3, h);
  }

  // Diagonal structural cross-bracing embossed into style 1 & 3 (Tyrell / Refinery style!)
  if (styleIdx === 1 || styleIdx === 3) {
    mCtx.strokeStyle = '#151920';
    mCtx.lineWidth = 6;
    bCtx.strokeStyle = '#ececec';
    bCtx.lineWidth = 6;
    for (let y = 0; y < h; y += 128) {
      mCtx.beginPath();
      mCtx.moveTo(0, y);
      mCtx.lineTo(w, y + 128);
      mCtx.moveTo(w, y);
      mCtx.lineTo(0, y + 128);
      mCtx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(0, y);
      bCtx.lineTo(w, y + 128);
      bCtx.moveTo(w, y);
      bCtx.lineTo(0, y + 128);
      bCtx.stroke();
    }
  }

  // Dense micro-scale needle-pinhole window matrix (gives colossal Trumbull miniature scale!)
  const floorH = styleIdx === 3 ? 12 : 14;
  const cols = styleIdx === 3 ? 40 : 34;
  const cellW = w / cols;

  // Strictly 1982 Blade Runner muted two-temperature incandescent / cold-slate palette
  const warmPalette = ['#ffbe6b', '#ff9b3d', '#ffdca8', '#e8822a', '#ffe9c6'];
  const coldPalette = ['#8cb8d4', '#6d9cb8', '#a8cee2'];

  for (let y = 0; y < h; y += floorH) {
    // Structural floor slab ledge
    mCtx.fillStyle = '#06080b';
    mCtx.fillRect(0, y, w, 4);
    bCtx.fillStyle = '#bdbdbd';
    bCtx.fillRect(0, y, w, 3);

    // Occasional thick dark mechanical / ventilation floor
    const isMech = (Math.floor(y / floorH) % 11) === 0;
    if (isMech) {
      mCtx.fillStyle = '#050608';
      mCtx.fillRect(0, y + 3, w, floorH - 3);
      for (let vx = 4; vx < w; vx += 10) {
        mCtx.fillStyle = '#161b22';
        mCtx.fillRect(vx, y + 4, 5, floorH - 6);
        bCtx.fillStyle = '#383838';
        bCtx.fillRect(vx, y + 4, 5, floorH - 6);
      }
      // Rare dim amber industrial catwalk warning dot
      if (rand() < 0.32) {
        eCtx.fillStyle = '#ff8c2b';
        for (let wx = 18; wx < w; wx += 96) {
          eCtx.fillRect(wx, y + floorH - 4, 4, 2);
        }
      }
      continue;
    }

    // 75-85% of windows remain completely UNLIT dark soot/glass!
    const floorBandActive = rand() < 0.58;
    const litChance = floorBandActive ? 0.08 + rand() * 0.16 : 0.02;

    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 2.5;
      const wy = y + 5;
      const ww = Math.max(2, cellW - 5.5);
      const wh = Math.max(2, floorH - 8);

      // Dark wet reflective glass recess
      rCtx.fillStyle = '#202020';
      rCtx.fillRect(wx, wy, ww, wh);
      bCtx.fillStyle = '#424242';
      bCtx.fillRect(wx, wy, ww, wh);

      if (rand() < litChance) {
        // 78% warm tungsten/amber, 22% cold slate-blue industrial fluorescent
        const isWarm = rand() < 0.78;
        const pal = isWarm ? warmPalette : coldPalette;
        const col = pal[Math.floor(rand() * pal.length)];
        const br = 0.35 + rand() * 0.65;

        mCtx.globalAlpha = br;
        mCtx.fillStyle = col;
        mCtx.fillRect(wx, wy, ww, wh);
        eCtx.globalAlpha = br * 0.92;
        eCtx.fillStyle = col;
        eCtx.fillRect(wx, wy, ww, wh);

        // Micro-cluster neighbor (realistic office suite pinhole pair)
        if (rand() < 0.36 && c + 1 < cols) {
          eCtx.fillRect((c + 1) * cellW + 2.5, wy, ww, wh);
          mCtx.fillRect((c + 1) * cellW + 2.5, wy, ww, wh);
        }
        mCtx.globalAlpha = 1;
        eCtx.globalAlpha = 1;
      } else {
        mCtx.fillStyle = '#070b10';
        mCtx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  // Heavy acid-rain grime streaks, rust stains & wet glossy vertical drips
  for (let i = 0; i < 180; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const sh = 50 + rand() * 240;
    const sw = 2 + rand() * 6;
    mCtx.fillStyle = rand() < 0.3 ? 'rgba(32, 18, 10, 0.22)' : 'rgba(0, 2, 4, 0.36)';
    mCtx.fillRect(sx, sy, sw, sh);
    rCtx.fillStyle = 'rgba(26, 26, 26, 0.45)';
    rCtx.fillRect(sx, sy, sw * 0.7, sh);
  }

  return {
    map: finalizeTexture(mapC, { srgb: true, repeat: [1, 1], anisotropy }),
    emissiveMap: finalizeTexture(emC, { srgb: true, repeat: [1, 1], anisotropy }),
    roughnessMap: finalizeTexture(roughC, { srgb: false, repeat: [1, 1], anisotropy }),
    bumpMap: finalizeTexture(bumpC, { srgb: false, repeat: [1, 1], anisotropy }),
  };
}

/**
 * 3. WEATHERED 1982 INCANDESCENT / MONOCHROME-AMBER SIGNAGE WITH DEAD BULBS & RAIN GRIME
 */
function createNeonSignTexture(spec, anisotropy) {
  const vertical = spec.vertical;
  const w = vertical ? 256 : 640;
  const h = vertical ? 768 : 220;
  const rand = mulberry32(spec.seed || 777);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Oxidized rusted dark iron housing
  ctx.fillStyle = '#07080a';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal CRT / steel louver scanlines
  ctx.fillStyle = 'rgba(255, 220, 170, 0.025)';
  for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 2);

  // Weathered bulb/tube border frame
  ctx.save();
  ctx.strokeStyle = spec.color;
  ctx.lineWidth = 6;
  ctx.shadowColor = spec.color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.restore();

  // Incandescent bulb dots along frame perimeter (some burned out!)
  ctx.save();
  for (let p = 24; p < (vertical ? h - 24 : w - 24); p += 26) {
    if (rand() < 0.22) continue; // Dead bulb!
    ctx.fillStyle = spec.color;
    ctx.shadowColor = spec.color;
    ctx.shadowBlur = 8;
    if (vertical) {
      ctx.beginPath();
      ctx.arc(24, p, 3.2, 0, Math.PI * 2);
      ctx.arc(w - 24, p, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(p, 24, 3.2, 0, Math.PI * 2);
      ctx.arc(p, h - 24, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Kanji / English typography with realistic burned-out dead character glitch
  const deadCharIdx = spec.deadChar ?? -1;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    const chars = [...spec.jp];
    const topPad = 78;
    const availH = h - 185;
    const step = availH / Math.max(1, chars.length);
    const fontSize = Math.min(96, Math.floor(step * 0.78));
    ctx.font = `900 ${fontSize}px "Hiragino Sans", "Noto Sans JP", serif`;
    chars.forEach((ch, idx) => {
      const cy = topPad + idx * step + step * 0.38;
      const isDead = idx === deadCharIdx;
      ctx.shadowColor = spec.color;
      ctx.shadowBlur = isDead ? 0 : 18;
      ctx.fillStyle = isDead ? '#24201c' : spec.color;
      ctx.fillText(ch, w * 0.5, cy);
      if (!isDead) {
        ctx.fillStyle = '#fff4de';
        ctx.globalAlpha = 0.52;
        ctx.fillText(ch, w * 0.5, cy);
        ctx.globalAlpha = 1;
      }
    });
    if (spec.en) {
      ctx.shadowBlur = 6;
      ctx.font = '700 20px "SF Mono", monospace';
      ctx.fillStyle = spec.accent || '#d8b27c';
      ctx.fillText(spec.en, w * 0.5, h - 56);
    }
  } else {
    ctx.font = '900 70px "Hiragino Sans", "Noto Sans JP", serif';
    ctx.shadowColor = spec.color;
    ctx.shadowBlur = 18;
    ctx.fillStyle = spec.color;
    ctx.fillText(spec.jp, w * 0.5, h * 0.40);
    ctx.fillStyle = '#fff4de';
    ctx.globalAlpha = 0.48;
    ctx.fillText(spec.jp, w * 0.5, h * 0.40);
    ctx.globalAlpha = 1;

    if (spec.en) {
      ctx.shadowBlur = 8;
      ctx.font = '700 22px "SF Mono", monospace';
      ctx.fillStyle = spec.accent || '#d8b27c';
      ctx.fillText(spec.en, w * 0.5, h - 46);
    }
  }
  ctx.restore();

  // Heavy rain-drip soot grime & dark weathering streaks over the sign face
  for (let i = 0; i < 48; i++) {
    const gx = rand() * w;
    const gy = rand() * h * 0.7;
    const gh = 30 + rand() * 160;
    ctx.fillStyle = `rgba(3, 5, 7, ${0.22 + rand() * 0.32})`;
    ctx.fillRect(gx, gy, 2 + rand() * 5, gh);
  }
  // Scanline overlay
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);

  const tex = finalizeTexture(c, { srgb: true, repeat: [1, 1], anisotropy });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return { texture: tex, color: new THREE.Color(spec.color), vertical };
}

/**
 * 4. SMOG-VEILED 1982 WALL PROJECTION BILLBOARDS (MONOCHROME / WARM AMBER / STEEL BLUE)
 */
function createHologramTexture(index, anisotropy) {
  const w = 512;
  const h = 768;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  if (index === 0) {
    // 1982 Blade Runner iconic Geisha / Tyrell monochrome-amber smog projection
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(122, 168, 204, 0.06)');
    grad.addColorStop(0.5, 'rgba(255, 178, 92, 0.22)');
    grad.addColorStop(1, 'rgba(40, 28, 16, 0.04)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.41);
    ctx.strokeStyle = '#ffbe6b';
    ctx.shadowColor = '#ff942e';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 158, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#8bb4cf';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 186, -0.4, Math.PI * 1.2);
    ctx.stroke();

    // Stylized silhouette portrait (1982 video-billboard look)
    ctx.fillStyle = 'rgba(255, 198, 128, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 92, 124, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pale glowing eyes & crimson-amber lips
    ctx.fillStyle = '#ffe9c4';
    ctx.beginPath();
    ctx.ellipse(-32, -8, 20, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(32, -8, 20, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d95b26';
    ctx.beginPath();
    ctx.ellipse(0, 58, 22, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#ffd08e';
    ctx.shadowColor = '#ff8c2b';
    ctx.shadowBlur = 16;
    ctx.font = '900 42px "Hiragino Sans", serif';
    ['強', '力', 'わ', 'か', 'も', 'と'].forEach((ch, i) => {
      ctx.fillText(ch, 34, 96 + i * 62);
    });
    ctx.textAlign = 'center';
    ctx.font = '900 50px "Hiragino Sans", serif';
    ctx.fillStyle = '#ffbe6b';
    ctx.fillText('タイレル社・1982', w * 0.5, h - 122);
    ctx.font = '700 22px "SF Mono", monospace';
    ctx.fillStyle = '#a8c6dc';
    ctx.fillText('NEXUS-6 // OFF-WORLD', w * 0.5, h - 68);
    ctx.restore();
  } else if (index === 1) {
    // Warm amber Off-World Blimp / Orbital Colony Wall Projection
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.38, 18, w * 0.5, h * 0.38, 250);
    grad.addColorStop(0, 'rgba(255, 188, 96, 0.42)');
    grad.addColorStop(0.55, 'rgba(180, 102, 34, 0.16)');
    grad.addColorStop(1, 'rgba(10, 18, 26, 0.02)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.38);
    ctx.strokeStyle = '#ffbe6b';
    ctx.shadowColor = '#ff8c2b';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 114, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(-0.28);
    ctx.strokeStyle = '#8bb6d4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 205, 42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd596';
    ctx.shadowColor = '#ff8c2b';
    ctx.shadowBlur = 16;
    ctx.font = '900 54px "Hiragino Sans", serif';
    ctx.fillText('軌道植民地計画', w * 0.5, h - 165);
    ctx.fillStyle = '#9ec4dc';
    ctx.font = '700 28px "SF Mono", monospace';
    ctx.fillText('OFF-WORLD COLONIES', w * 0.5, h - 104);
    ctx.font = '600 18px "SF Mono", monospace';
    ctx.fillStyle = '#e0b878';
    ctx.fillText('A NEW LIFE AWAITS YOU', w * 0.5, h - 58);
    ctx.restore();
  } else {
    // Muted Amber-Crimson Industrial Emergency Projection
    ctx.fillStyle = 'rgba(140, 32, 18, 0.14)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e06630';
    ctx.lineWidth = 8;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff9848';
    ctx.shadowColor = '#d94418';
    ctx.shadowBlur = 20;
    ctx.font = '900 66px "Hiragino Sans", serif';
    ctx.fillText('特級警戒', w * 0.5, 165);
    ctx.font = '900 38px "SF Mono", monospace';
    ctx.fillStyle = '#ffcf7a';
    ctx.fillText('SECTOR 09 LOCKDOWN', w * 0.5, 250);

    ctx.beginPath();
    ctx.moveTo(w * 0.5, 310);
    ctx.lineTo(w * 0.5 + 115, 510);
    ctx.lineTo(w * 0.5 - 115, 510);
    ctx.closePath();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffad44';
    ctx.stroke();
    ctx.font = '900 100px monospace';
    ctx.fillText('!', w * 0.5, 480);

    ctx.font = '800 38px "Hiragino Sans", serif';
    ctx.fillStyle = '#ffb566';
    ctx.fillText('巨大生物出現・退避せよ', w * 0.5, 620);
    ctx.restore();
  }

  // Heavy analog CRT scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.36)';
  for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 2);

  const tex = finalizeTexture(c, { srgb: true, repeat: [1, 1], anisotropy });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Retro 1982 Corporate Blue Neon Sign ("PAN AM" style — Reference Image #1!)
 */
function createPanAmNeonTexture(anisotropy) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 640, 192);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 108px "Helvetica Neue", "Arial Black", sans-serif';
  ctx.shadowColor = '#28b8ff';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#3cc8ff';
  ctx.fillText('PAN AM', 320, 96);
  ctx.fillStyle = '#e6fbff';
  ctx.globalAlpha = 0.72;
  ctx.fillText('PAN AM', 320, 96);
  ctx.restore();

  const tex = finalizeTexture(c, { srgb: true, repeat: [1, 1], anisotropy });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Giant Vertical Incandescent Bulb Marquee Sign ("YUKON" style — Reference Image #3!)
 */
function createVerticalMarqueeTexture(text, anisotropy) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#060a0d';
  ctx.fillRect(0, 0, 256, 1024);

  const chars = [...text];
  const step = 920 / chars.length;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 132px "Arial Black", sans-serif';
  chars.forEach((ch, idx) => {
    const cy = 62 + idx * step + step * 0.45;
    // Outer warm incandescent glow
    ctx.shadowColor = '#ffdf9e';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#ffe6b0';
    ctx.fillText(ch, 128, cy);
    // Crisp white-hot bulb core
    ctx.fillStyle = '#fffaf0';
    ctx.globalAlpha = 0.85;
    ctx.fillText(ch, 128, cy);
    ctx.globalAlpha = 1;
  });

  // Individual incandescent marquee bulb dots along left & right vertical rails
  for (let y = 24; y < 1000; y += 22) {
    ctx.fillStyle = '#ffe5ac';
    ctx.shadowColor = '#ffca66';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(20, y, 4.2, 0, Math.PI * 2);
    ctx.arc(236, y, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = finalizeTexture(c, { srgb: true, repeat: [1, 1], anisotropy });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * 5. GODZILLA (-0.0) VOLCANIC OBSIDIAN ARMOR + SPARSE DEEP MAGMA CREVICE TEXTURE SET
 * 95%+ rugged dark cooled-lava obsidian skin; magmaMap restricts glowing red-orange cracks
 * strictly to sparse organic deep-fold crevices so it never looks like a uniform red grid!
 */
function createGodzillaSkinTextures(anisotropy) {
  const size = 512;
  const mapC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const magmaC = document.createElement('canvas');
  mapC.width = bumpC.width = roughC.width = magmaC.width = size;
  mapC.height = bumpC.height = roughC.height = magmaC.height = size;

  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = magmaC.getContext('2d');

  const mImg = mCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const eImg = eCtx.createImageData(size, size);

  const nPlate = [makeTileNoise(6, 511), makeTileNoise(12, 512), makeTileNoise(24, 513), makeTileNoise(48, 514)];
  const nFissure = [makeTileNoise(4, 611), makeTileNoise(8, 612), makeTileNoise(16, 613)];
  const nPatch = [makeTileNoise(2, 677), makeTileNoise(4, 678)]; // Low-freq organic localization mask!
  const nMicro = [makeTileNoise(32, 711), makeTileNoise(64, 712)];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const base = fbmTile(u, v, nPlate);
      const micro = fbmTile(u, v, nMicro);
      const ridgeRaw = 1.0 - Math.abs(fbmTile(u * 1.1, v * 0.9, nFissure) * 2.0 - 1.0);

      // Organic patch gate: only ~35% of surface folds actually split open into glowing crevices!
      const patchGate = THREE.MathUtils.smoothstep(fbmTile(u, v, nPatch), 0.52, 0.72);
      const fissureDist = Math.abs(fbmTile(u, v, nFissure) - 0.5);
      const magmaGlow = (1.0 - THREE.MathUtils.smoothstep(fissureDist, 0.002, 0.017)) * patchGate;
      const magmaCore = (1.0 - THREE.MathUtils.smoothstep(fissureDist, 0.0005, 0.006)) * patchGate;

      const height = THREE.MathUtils.clamp(base * 0.40 + Math.pow(ridgeRaw, 2.2) * 0.52 + micro * 0.24 - magmaGlow * 0.72, 0, 1);

      // Deep heavy wet volcanic obsidian-charcoal rock (#08090c .. #24272c)
      const lum = 8 + height * 30;
      mImg.data[idx] = Math.floor(lum * 0.94 + magmaGlow * 24);
      mImg.data[idx + 1] = Math.floor(lum * 0.95 + magmaGlow * 5);
      mImg.data[idx + 2] = Math.floor(lum * 1.05);
      mImg.data[idx + 3] = 255;

      const bByte = Math.floor(height * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rough = THREE.MathUtils.lerp(0.90, 0.28, Math.pow(height, 1.5));
      const rByte = Math.floor(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      // Subtle deep-recess molten red-orange embers ONLY inside sparse deep folds
      eImg.data[idx] = Math.min(255, Math.floor(magmaGlow * 245));
      eImg.data[idx + 1] = Math.min(255, Math.floor(magmaGlow * 42 + magmaCore * 110));
      eImg.data[idx + 2] = Math.min(255, Math.floor(magmaCore * 14));
      eImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: finalizeTexture(mapC, { srgb: true, repeat: [2.5, 2.5], anisotropy }),
    bumpMap: finalizeTexture(bumpC, { srgb: false, repeat: [2.5, 2.5], anisotropy }),
    roughnessMap: finalizeTexture(roughC, { srgb: false, repeat: [2.5, 2.5], anisotropy }),
    magmaMap: finalizeTexture(magmaC, { srgb: true, repeat: [2.5, 2.5], anisotropy }),
  };
}

/**
 * 6. KING GHIDORAH SMOKED-GOLD / ANTIQUE-BRONZE HEAVY ARMOR SCALE TEXTURES
 * Deep burnished antique bronze (#8c6d2e -> #bfa054) with heavy dark-umber interlocking edges,
 * sculpted central spine keel per scale, and wet heavy specular variation.
 */
function createGhidorahScaleTextures(anisotropy) {
  const size = 512;
  const mapC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  mapC.width = bumpC.width = roughC.width = size;
  mapC.height = bumpC.height = roughC.height = size;

  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  // Deep smoked-bronze soot shadow base
  mCtx.fillStyle = '#241908';
  mCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#101010';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  const rows = 20;
  const cols = 16;
  const cellW = size / cols;
  const cellH = size / rows;
  const rand = mulberry32(982);

  for (let row = -1; row <= rows; row++) {
    for (let col = -1; col <= cols; col++) {
      const cx = (col + (row % 2 === 0 ? 0 : 0.5)) * cellW;
      const cy = row * cellH;
      const jitter = (rand() - 0.5) * 14;

      // Rigid diamond-armored heavy dragon scale
      const drawArmorScale = (ctx) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - cellH * 0.72);
        ctx.lineTo(cx + cellW * 0.56, cy - cellH * 0.08);
        ctx.quadraticCurveTo(cx + cellW * 0.42, cy + cellH * 0.55, cx, cy + cellH * 0.86);
        ctx.quadraticCurveTo(cx - cellW * 0.42, cy + cellH * 0.55, cx - cellW * 0.56, cy - cellH * 0.08);
        ctx.closePath();
      };

      // Antique smoked gold / tarnished bronze gradient (#58421b -> #8c6d2e -> #bfa054)
      const g = mCtx.createLinearGradient(cx, cy - cellH * 0.7, cx, cy + cellH * 0.85);
      g.addColorStop(0, `rgb(${64 + jitter}, ${46 + jitter * 0.7}, ${18 + jitter * 0.3})`);
      g.addColorStop(0.42, `rgb(${138 + jitter}, ${107 + jitter * 0.7}, ${44 + jitter * 0.3})`);
      g.addColorStop(0.80, `rgb(${188 + jitter}, ${156 + jitter * 0.7}, ${80 + jitter * 0.3})`);
      g.addColorStop(1, '#3c2b10');

      drawArmorScale(mCtx);
      mCtx.fillStyle = g;
      mCtx.fill();
      mCtx.strokeStyle = 'rgba(18, 12, 4, 0.88)';
      mCtx.lineWidth = 2.0;
      mCtx.stroke();

      // Subtle central armor keel ridge down each scale
      mCtx.strokeStyle = 'rgba(218, 188, 108, 0.35)';
      mCtx.lineWidth = 1.2;
      mCtx.beginPath();
      mCtx.moveTo(cx, cy - cellH * 0.45);
      mCtx.lineTo(cx, cy + cellH * 0.72);
      mCtx.stroke();

      // Sculpted high-relief bump map + raised central keel
      const bg = bCtx.createLinearGradient(cx, cy - cellH * 0.65, cx, cy + cellH * 0.82);
      bg.addColorStop(0, '#363636');
      bg.addColorStop(0.65, '#eaeaea');
      bg.addColorStop(1, '#141414');
      drawArmorScale(bCtx);
      bCtx.fillStyle = bg;
      bCtx.fill();
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 1.6;
      bCtx.beginPath();
      bCtx.moveTo(cx, cy - cellH * 0.4);
      bCtx.lineTo(cx, cy + cellH * 0.68);
      bCtx.stroke();

      // Heavy damped metallic patina (duller tarnished recesses, rain-glossed scale crests)
      drawArmorScale(rCtx);
      rCtx.fillStyle = rand() < 0.35 ? '#464646' : '#606060';
      rCtx.fill();
    }
  }

  return {
    map: finalizeTexture(mapC, { srgb: true, repeat: [3, 3], anisotropy }),
    bumpMap: finalizeTexture(bumpC, { srgb: false, repeat: [3, 3], anisotropy }),
    roughnessMap: finalizeTexture(roughC, { srgb: false, repeat: [3, 3], anisotropy }),
  };
}

/**
 * 7. KING GHIDORAH ORGANIC VEINED DRAGON-LEATHER WING MEMBRANE SET ({ map, bumpMap, roughnessMap })
 * Dark umber / smoked bronze hide with radial branching veins, stretched muscle fibers fanning
 * from the wing bones, and micro-scale leather grain so wings NEVER look like flat smooth plates!
 */
function createGhidorahWingTexture(anisotropy) {
  const size = 512;
  const mapC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  mapC.width = bumpC.width = roughC.width = size;
  mapC.height = bumpC.height = roughC.height = size;

  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  // Pixel-level micro-scale leather & radial muscle fiber base
  const mImg = mCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const scaleNoise = [makeTileNoise(24, 911), makeTileNoise(48, 912), makeTileNoise(96, 913)];
  const fiberNoise = [makeTileNoise(8, 921), makeTileNoise(16, 922)];

  for (let y = 0; y < size; y++) {
    const v = y / size; // 0 = wing bone root, 1 = trailing scalloped edge
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Stretched muscle-fiber striations fanning radially down the membrane
      const fanAngle = (u - 0.5) * (1.2 + v * 1.4);
      const fibers = 0.5 + 0.5 * Math.sin(fanAngle * 46.0 + fbmTile(u, v, fiberNoise) * 6.5);
      const microScales = fbmTile(u * 1.4, v * 1.4, scaleNoise);
      // Darker thicker hide near wing bones (u near 0 or 1, v near 0), thinner warm umber-bronze center
      const boneProx = Math.max(1.0 - Math.min(u, 1.0 - u) * 3.8, 1.0 - v * 2.5);
      const thick = THREE.MathUtils.clamp(boneProx, 0, 1);

      const h = THREE.MathUtils.clamp(microScales * 0.55 + fibers * 0.35 + thick * 0.25, 0, 1);

      // Rich dark-umber -> smoked antique bronze leather albedo
      const rCol = THREE.MathUtils.lerp(72, 34, thick) * (0.68 + h * 0.58);
      const gCol = THREE.MathUtils.lerp(50, 22, thick) * (0.68 + h * 0.58);
      const bCol = THREE.MathUtils.lerp(18, 8, thick) * (0.68 + h * 0.58);

      mImg.data[idx] = Math.min(255, Math.floor(rCol));
      mImg.data[idx + 1] = Math.min(255, Math.floor(gCol));
      mImg.data[idx + 2] = Math.min(255, Math.floor(bCol));
      mImg.data[idx + 3] = 255;

      const bVal = Math.floor(h * 255);
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // Wet rain-slicked tendon ridges (smoother) vs matte pebble-leather valleys (rougher)
      const rough = THREE.MathUtils.lerp(0.84, 0.34, fibers * 0.55 + microScales * 0.45);
      const rVal = Math.floor(rough * 255);
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Draw bold raised branching blood vessels & tendon cords radiating outward from wing bones!
  const rand = mulberry32(995);
  for (let i = 0; i < 42; i++) {
    const startFromTop = i < 24;
    let x = startFromTop ? rand() * size : (i % 2 === 0 ? 4 : size - 4);
    let y = startFromTop ? 0 : rand() * size * 0.72;
    const width = 1.6 + rand() * 3.8;
    const dxBias = startFromTop ? (x < size * 0.5 ? 10 : -10) : (x < size * 0.5 ? 28 : -28);

    const pts = [[x, y]];
    for (let s = 0; s < 10; s++) {
      x += dxBias + (rand() - 0.5) * 34;
      y += size / 10 + (rand() - 0.5) * 14;
      pts.push([x, y]);
    }

    // Dark recessed blood-vein shadow + bronze ridge on albedo
    mCtx.strokeStyle = 'rgba(16, 10, 4, 0.78)';
    mCtx.lineWidth = width + 1.4;
    mCtx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? mCtx.moveTo(px, py) : mCtx.lineTo(px, py)));
    mCtx.stroke();

    mCtx.strokeStyle = 'rgba(148, 114, 48, 0.42)';
    mCtx.lineWidth = Math.max(0.8, width * 0.45);
    mCtx.stroke();

    // Raised bulging vein relief on bumpMap!
    bCtx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    bCtx.lineWidth = width;
    bCtx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? bCtx.moveTo(px, py) : bCtx.lineTo(px, py)));
    bCtx.stroke();

    // Wet specular vein sheen on roughnessMap (darker = glossier!)
    rCtx.strokeStyle = 'rgba(48, 48, 48, 0.82)';
    rCtx.lineWidth = width;
    rCtx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? rCtx.moveTo(px, py) : rCtx.lineTo(px, py)));
    rCtx.stroke();
  }

  const map = finalizeTexture(mapC, { srgb: true, repeat: [1, 1], anisotropy });
  const bumpMap = finalizeTexture(bumpC, { srgb: false, repeat: [1, 1], anisotropy });
  const roughnessMap = finalizeTexture(roughC, { srgb: false, repeat: [1, 1], anisotropy });
  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  }
  return { map, bumpMap, roughnessMap };
}

function createYataiCurtainTexture(anisotropy) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#3b100e';
  ctx.fillRect(0, 0, 512, 160);

  const panels = ['麺', '処', '九', '龍'];
  ctx.fillStyle = '#060405';
  for (let i = 1; i < 4; i++) ctx.fillRect(i * 128 - 4, 24, 8, 136);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 72px "Hiragino Sans", serif';
  ctx.fillStyle = '#e8cfa0';
  panels.forEach((ch, idx) => {
    ctx.fillText(ch, idx * 128 + 64, 92);
  });

  ctx.fillStyle = '#180706';
  ctx.fillRect(0, 0, 512, 22);

  return finalizeTexture(c, { srgb: true, repeat: [1, 1], anisotropy });
}

function createRadialSpriteTexture(innerCol, midCol, outerCol) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, innerCol);
  g.addColorStop(0.42, midCol);
  g.addColorStop(1, outerCol);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates pixel-aligned derived PBR canvases (emissive, bump, roughness) from a loaded JPG/Canvas
 * so dark steel/painted surfaces stay matte & grounded while ONLY glowing bulbs, windows, LEDs,
 * and indicator lamps emit light, and structural relief (switches, trusses, conduits) catches light!
 */
function derivePbrCanvases(source, outW, outH, mode, sx = 0, sy = 0, sw = null, sh = null) {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const cropW = sw ?? srcW;
  const cropH = sh ?? srcH;

  const baseC = document.createElement('canvas');
  baseC.width = outW;
  baseC.height = outH;
  const baseCtx = baseC.getContext('2d');
  baseCtx.drawImage(source, sx, sy, cropW, cropH, 0, 0, outW, outH);

  const srcData = baseCtx.getImageData(0, 0, outW, outH).data;

  const emC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  emC.width = bumpC.width = roughC.width = outW;
  emC.height = bumpC.height = roughC.height = outH;

  const emCtx = emC.getContext('2d');
  const bumpCtx = bumpC.getContext('2d');
  const roughCtx = roughC.getContext('2d');

  const emImg = emCtx.createImageData(outW, outH);
  const bumpImg = bumpCtx.createImageData(outW, outH);
  const roughImg = roughCtx.createImageData(outW, outH);
  const ed = emImg.data;
  const bd = bumpImg.data;
  const rd = roughImg.data;

  for (let i = 0; i < srcData.length; i += 4) {
    const r = srcData[i] / 255;
    const g = srcData[i + 1] / 255;
    const b = srcData[i + 2] / 255;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0.001 ? (maxC - minC) / maxC : 0;
    const luma = r * 0.299 + g * 0.587 + b * 0.114;

    let er = 0;
    let eg = 0;
    let eb = 0;
    let bump = luma;
    let rough = 0.78;

    if (mode === 'facade') {
      // Extract ONLY warm amber pinhole windows (keep dark steel X-trusses pure 0 emissive!)
      const warmWin = THREE.MathUtils.smoothstep(luma, 0.23, 0.56) * THREE.MathUtils.smoothstep(r - b, 0.04, 0.22);
      const winBoost = Math.pow(warmWin, 1.15) * 1.45;
      er = Math.min(1, r * winBoost * 1.15);
      eg = Math.min(1, g * winBoost * 1.02);
      eb = Math.min(1, b * winBoost * 0.78);

      // Deep structural truss relief (bright steel ribs raised, dark window bays recessed)
      bump = THREE.MathUtils.clamp(0.18 + luma * 1.55 - warmWin * 0.45, 0, 1);
      // Wet metallic trusses (~0.48) vs matte recessed cavities (~0.88)
      rough = THREE.MathUtils.clamp(0.86 - luma * 0.42 + warmWin * 0.18, 0.36, 0.94);
    } else if (mode === 'neon') {
      // Extract luminous neon glass tubes, bulbs & amber LED dot-matrix while dark rusted metal stays non-emissive
      const neonMask = Math.max(
        THREE.MathUtils.smoothstep(maxC, 0.42, 0.78) * THREE.MathUtils.smoothstep(sat, 0.16, 0.45),
        THREE.MathUtils.smoothstep(luma, 0.52, 0.84)
      );
      const boost = neonMask * 1.38;
      er = Math.min(1, r * boost);
      eg = Math.min(1, g * boost);
      eb = Math.min(1, b * boost);

      bump = THREE.MathUtils.clamp(0.2 + luma * 1.25 + neonMask * 0.35, 0, 1);
      rough = THREE.MathUtils.clamp(0.84 - neonMask * 0.64 - luma * 0.12, 0.16, 0.90);
    } else if (mode === 'cockpit') {
      // Extract ONLY glowing indicator lamps (amber/cyan/red squares) and tiny backlit CRT instrument screens!
      const isLitLamp = THREE.MathUtils.smoothstep(maxC, 0.50, 0.82) * THREE.MathUtils.smoothstep(sat, 0.15, 0.42);
      const isMiniCrt = THREE.MathUtils.smoothstep(b - r, 0.06, 0.24) * THREE.MathUtils.smoothstep(maxC, 0.26, 0.58);
      const isWarmGauge = THREE.MathUtils.smoothstep(r - b, 0.14, 0.36) * THREE.MathUtils.smoothstep(maxC, 0.46, 0.78);
      const glow = Math.min(1, Math.max(isLitLamp, isMiniCrt * 1.15, isWarmGauge * 0.92));

      er = Math.min(1, r * glow * 1.18);
      eg = Math.min(1, g * glow * 1.14);
      eb = Math.min(1, b * glow * 1.18);

      // Sharp tactile switch, bezel, screw head & cable relief
      bump = THREE.MathUtils.clamp((luma - 0.14) * 2.15, 0, 1);
      // Shiny metallic switch shafts & glass bezels (~0.24) vs matte painted black-iron plates (~0.86)
      rough = THREE.MathUtils.clamp(0.88 - THREE.MathUtils.smoothstep(luma, 0.26, 0.68) * 0.58 - glow * 0.22, 0.20, 0.92);
    } else if (mode === 'godzilla_skin') {
      // Extract ONLY glowing molten magma cracks deep inside volcanic obsidian fissures (rock stays 0 emissive!)
      const magmaMask = THREE.MathUtils.smoothstep(r - b, 0.14, 0.42) * THREE.MathUtils.smoothstep(r, 0.28, 0.74);
      const magmaBoost = Math.pow(magmaMask, 1.15) * 1.35;
      er = Math.min(1, r * magmaBoost * 1.12);
      eg = Math.min(1, g * magmaBoost * 0.88);
      eb = Math.min(1, b * magmaBoost * 0.35);

      // Raised craggy obsidian plates, deeply recessed inside molten fractures
      bump = magmaMask > 0.22 ? Math.max(0.03, 0.14 * (1.0 - magmaMask)) : THREE.MathUtils.clamp(0.18 + luma * 2.35, 0, 1);
      // Wet specular obsidian peaks (~0.32..0.58) vs rough charred cracks (~0.88)
      rough = THREE.MathUtils.clamp(0.82 - luma * 1.15 + magmaMask * 0.38, 0.26, 0.92);
    } else if (mode === 'ghidorah_scales') {
      // Heavy overlapping smoked-bronze dragon armor scale relief & metallic roughness
      bump = THREE.MathUtils.clamp((luma - 0.05) * 1.88, 0, 1);
      // Burnished metallic scale ridges (~0.24..0.44) vs dark oxidized shadow seams (~0.88)
      rough = THREE.MathUtils.clamp(0.88 - THREE.MathUtils.smoothstep(luma, 0.12, 0.66) * 0.60, 0.22, 0.90);
    } else if (mode === 'ghidorah_wing') {
      // Raised muscular struts, branching blood vessels & stretched micro-scale leather folds
      bump = THREE.MathUtils.clamp((luma - 0.08) * 1.92, 0, 1);
      // Wet leathery specular on taut veins/struts (~0.32..0.52) vs deeper matte pockets (~0.84)
      rough = THREE.MathUtils.clamp(0.84 - THREE.MathUtils.smoothstep(luma, 0.14, 0.64) * 0.48, 0.28, 0.88);
    } else if (mode === 'spinner_hull') {
      // Weathered slate-teal Spinner armor: crisp recessed panel seams, raised rivets, rust & edge wear!
      const isRust = THREE.MathUtils.smoothstep(r - b, 0.06, 0.24) * THREE.MathUtils.smoothstep(r, 0.16, 0.45);
      const isEdgeWear = THREE.MathUtils.smoothstep(luma, 0.42, 0.72) * (1.0 - isRust);
      bump = THREE.MathUtils.clamp((luma - 0.14) * 2.25 - isRust * 0.18, 0, 1);
      // Shiny bare steel scratches & rivets (~0.24) vs weathered slate-teal paint (~0.56) vs rough rust (~0.90)
      rough = THREE.MathUtils.clamp(0.62 - isEdgeWear * 0.36 + isRust * 0.28, 0.22, 0.92);
    } else if (mode === 'spinner_front') {
      // Front Spinner nose: recessed black air ducts + glowing vertical stacked white headlights & amber markers!
      const isHeadlight = THREE.MathUtils.smoothstep(luma, 0.62, 0.88);
      const isMarker = THREE.MathUtils.smoothstep(r - b, 0.24, 0.55) * THREE.MathUtils.smoothstep(r, 0.45, 0.82);
      const glow = Math.min(1, Math.max(isHeadlight, isMarker));
      er = Math.min(1, r * glow * 1.35);
      eg = Math.min(1, g * glow * 1.30);
      eb = Math.min(1, b * glow * 1.25);
      bump = THREE.MathUtils.clamp((luma - 0.12) * 2.1, 0, 1);
      rough = THREE.MathUtils.clamp(0.66 - isHeadlight * 0.50 - THREE.MathUtils.smoothstep(luma, 0.35, 0.65) * 0.24, 0.14, 0.88);
    } else if (mode === 'shanghai_facade') {
      // Darkened 1982 Blade Runner color-graded Shanghai heritage architecture + glowing gilded windows & neon!
      const warmWin = THREE.MathUtils.smoothstep(luma, 0.44, 0.82) * THREE.MathUtils.smoothstep(r - b, 0.06, 0.32);
      const blueNeon = THREE.MathUtils.smoothstep(b - r, 0.12, 0.42) * THREE.MathUtils.smoothstep(b, 0.42, 0.85);
      const glow = Math.min(1, Math.max(warmWin * 0.88, blueNeon * 1.05));
      // Grade emissive into restrained 1982 warm tungsten amber & cold steel-cyan neon
      er = Math.min(1, (r * 0.92 * warmWin + r * 0.35 * blueNeon) * 1.05);
      eg = Math.min(1, (g * 0.78 * warmWin + g * 0.76 * blueNeon) * 1.02);
      eb = Math.min(1, (b * 0.42 * warmWin + b * 1.08 * blueNeon) * 1.05);
      bump = THREE.MathUtils.clamp((luma - 0.10) * 1.85, 0, 1);
      rough = THREE.MathUtils.clamp(0.84 - glow * 0.52 - luma * 0.18, 0.22, 0.92);
    } else if (mode === 'shanghai_pavement') {
      // Wet rain-slicked dark Shanghai stone/tile pavement (crisp grout lines & specular tile wet sheen)
      bump = THREE.MathUtils.clamp((luma - 0.12) * 1.95, 0, 1);
      rough = THREE.MathUtils.clamp(0.66 - THREE.MathUtils.smoothstep(luma, 0.28, 0.72) * 0.46, 0.14, 0.84);
    }

    ed[i] = Math.round(er * 255);
    ed[i + 1] = Math.round(eg * 255);
    ed[i + 2] = Math.round(eb * 255);
    ed[i + 3] = 255;

    const bv = Math.round(bump * 255);
    bd[i] = bv;
    bd[i + 1] = bv;
    bd[i + 2] = bv;
    bd[i + 3] = 255;

    const rv = Math.round(rough * 255);
    rd[i] = rv;
    rd[i + 1] = rv;
    rd[i + 2] = rv;
    rd[i + 3] = 255;
  }

  emCtx.putImageData(emImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  return { baseC, emC, bumpC, roughC };
}

/**
 * Creates a pre-sized CanvasTexture whose underlying <canvas> dimensions NEVER change.
 * Drawing loaded THREE.TextureLoader images into this same <canvas> guarantees 100% WebGL2
 * texSubImage2D updates across all materials and cloned repeat textures (avoiding immutable
 * texStorage2D dimension-mismatch silent drops!).
 */
function makeMutableCanvasTex(w, h, fill, { srgb = true, repeat = false, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return { tex: t, canvas: c, ctx };
}

/**
 * Draws a loaded image (or crop region) directly into target pre-sized PBR canvases
 * (map, emissive, bump, roughness) and flags all Three.js textures for instant GPU upload.
 */
function populatePbrSetFromImage(source, targetSet, mode, sx = 0, sy = 0, sw = null, sh = null) {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const cropW = sw ?? srcW;
  const cropH = sh ?? srcH;

  // 1. Draw crisp full-res diffuse albedo directly into map canvas
  targetSet.mapWrap.ctx.clearRect(0, 0, targetSet.mapWrap.canvas.width, targetSet.mapWrap.canvas.height);
  targetSet.mapWrap.ctx.drawImage(
    source,
    sx,
    sy,
    cropW,
    cropH,
    0,
    0,
    targetSet.mapWrap.canvas.width,
    targetSet.mapWrap.canvas.height
  );
  targetSet.mapWrap.tex.needsUpdate = true;

  // 2. Derive pixel-aligned emissive / bump / roughness maps at PBR working resolution
  const outW = targetSet.emWrap.canvas.width;
  const outH = targetSet.emWrap.canvas.height;
  const pbr = derivePbrCanvases(source, outW, outH, mode, sx, sy, cropW, cropH);

  targetSet.emWrap.ctx.drawImage(pbr.emC, 0, 0, outW, outH);
  targetSet.emWrap.tex.needsUpdate = true;

  targetSet.bumpWrap.ctx.drawImage(pbr.bumpC, 0, 0, outW, outH);
  targetSet.bumpWrap.tex.needsUpdate = true;

  targetSet.roughWrap.ctx.drawImage(pbr.roughC, 0, 0, outW, outH);
  targetSet.roughWrap.tex.needsUpdate = true;
}

export function createTextureLibrary(maxAnisotropy = 8) {
  const aniso = Math.min(8, maxAnisotropy);
  const loader = new THREE.TextureLoader();
  const TEX_BASE = `${import.meta.env.BASE_URL}textures/`;

  // Restrained 1982 Blade Runner incandescent amber / pale tungsten / muted steel-blue signage fallbacks
  const neonSpecs = [
    { jp: '新東京重工', en: 'TYRELL HEAVY IND.', color: '#ffbe6b', accent: '#c9a675', vertical: true, deadChar: 2, seed: 11 },
    { jp: '麺処・九龍', en: 'WHITE DRAGON', color: '#ff9638', accent: '#d8b482', vertical: true, deadChar: -1, seed: 22 },
    { jp: 'ホテル九龍', en: 'YUKON HOTEL', color: '#ffcf86', accent: '#9bb4c8', vertical: true, deadChar: 3, seed: 33 },
    { jp: '遺伝子設計', en: 'EYE WORKS', color: '#9ec4dc', accent: '#ffd094', vertical: true, deadChar: 1, seed: 44 },
    { jp: '大衆酒場', en: 'TAFFEY BAR', color: '#e8782e', accent: '#ffcf84', vertical: true, deadChar: -1, seed: 55 },
    { jp: '軌道公社', en: 'OFF-WORLD', color: '#e6d6bc', accent: '#8cb2cc', vertical: true, deadChar: 0, seed: 66 },
    { jp: '警戒区域・封鎖', en: 'RESTRICTED SECTOR 09', color: '#ff8c2b', accent: '#e8c494', vertical: false, deadChar: -1, seed: 77 },
    { jp: '精製工場第四', en: 'REFINERY DIST. 04', color: '#98bdd6', accent: '#ffbe6b', vertical: false, deadChar: -1, seed: 88 },
    { jp: '深夜営業・酒', en: 'OPEN 24 HOURS', color: '#ffae4e', accent: '#d8be98', vertical: false, deadChar: -1, seed: 99 },
    { jp: '高層連絡通路', en: 'SKYWAY LEVEL 02', color: '#d8ccb8', accent: '#ff9e42', vertical: false, deadChar: -1, seed: 108 },
  ];

  // Shared pre-sized 2K 16:9 RepeatWrapping canvas set for `public/textures/building_facade.jpg`
  const facadeMapWrap = makeMutableCanvasTex(2048, 1152, '#14171c', { srgb: true, repeat: true, aniso });
  const facadeEmWrap = makeMutableCanvasTex(1024, 576, '#000000', { srgb: true, repeat: true, aniso });
  const facadeBumpWrap = makeMutableCanvasTex(1024, 576, '#808080', { srgb: false, repeat: true, aniso });
  const facadeRoughWrap = makeMutableCanvasTex(1024, 576, '#c8c8c8', { srgb: false, repeat: true, aniso });
  const facadePbrInternal = {
    mapWrap: facadeMapWrap,
    emWrap: facadeEmWrap,
    bumpWrap: facadeBumpWrap,
    roughWrap: facadeRoughWrap,
  };
  // Pre-seed with procedural facade style 0 so frame 0 looks rich even before JPG finishes decoding
  const fallbackFacade = createBuildingFacadeStyle(0, aniso);
  facadeMapWrap.ctx.drawImage(fallbackFacade.map.image, 0, 0, 2048, 1152);
  facadeEmWrap.ctx.drawImage(fallbackFacade.emissiveMap.image, 0, 0, 1024, 576);
  facadeBumpWrap.ctx.drawImage(fallbackFacade.bumpMap.image, 0, 0, 1024, 576);
  facadeRoughWrap.ctx.drawImage(fallbackFacade.roughnessMap.image, 0, 0, 1024, 576);

  const sharedFacadeEntry = {
    map: facadeMapWrap.tex,
    emissiveMap: facadeEmWrap.tex,
    bumpMap: facadeBumpWrap.tex,
    roughnessMap: facadeRoughWrap.tex,
  };
  const buildingFacades = [sharedFacadeEntry, sharedFacadeEntry, sharedFacadeEntry, sharedFacadeEntry];

  const neonSigns = neonSpecs.map((spec) => createNeonSignTexture(spec, aniso));
  const holograms = [0, 1, 2].map((i) => createHologramTexture(i, aniso));

  // Replace holograms[0] with a pre-sized 2K 16:9 mutable canvas texture for `ad_wakamoto.jpg`!
  const wakamotoWrap = makeMutableCanvasTex(2048, 1152, '#1a0a06', { srgb: true, repeat: false, aniso });
  wakamotoWrap.ctx.drawImage(holograms[0].image, 0, 0, 2048, 1152);
  holograms[0] = wakamotoWrap.tex;

  const panAmNeon = createPanAmNeonTexture(aniso);
  const yukonMarquee = createVerticalMarqueeTexture('YUKON', aniso);

  function createMutablePbrSet(mapW, mapH, pbrW, pbrH, repeat = false) {
    const mapWrap = makeMutableCanvasTex(mapW, mapH, '#12161b', { srgb: true, repeat, aniso });
    const emWrap = makeMutableCanvasTex(pbrW, pbrH, '#000000', { srgb: true, repeat, aniso });
    const bumpWrap = makeMutableCanvasTex(pbrW, pbrH, '#808080', { srgb: false, repeat, aniso });
    const roughWrap = makeMutableCanvasTex(pbrW, pbrH, '#c8c8c8', { srgb: false, repeat, aniso });
    return {
      mapWrap,
      emWrap,
      bumpWrap,
      roughWrap,
      map: mapWrap.tex,
      texture: mapWrap.tex,
      emissiveMap: emWrap.tex,
      bumpMap: bumpWrap.tex,
      roughnessMap: roughWrap.tex,
      loaded: false,
    };
  }

  // Pre-sized PBR sets for the 4 remaining Nano Banana 3 `.jpg` assets (dimensions NEVER change -> 100% WebGL2 safe!)
  const adNeon01Full = createMutablePbrSet(2048, 1152, 1024, 576, false);
  const adNeon01Left = createMutablePbrSet(512, 1344, 512, 1344, false);
  const adNeon01Right = createMutablePbrSet(512, 1344, 512, 1344, false);
  const adNeon02 = createMutablePbrSet(2048, 1152, 1024, 576, false);
  const cockpitPanel = createMutablePbrSet(2048, 1152, 1024, 576, false);
  cockpitPanel.isLoaded = () => cockpitPanel.loaded;

  // Track cloned building facade textures so ALL skyscrapers & Tyrell pyramids flag needsUpdate on JPG load!
  const facadeCloneEntries = [];
  let facadeLoaded = false;
  function registerFacadeClone(mapClone, emissiveClone, bumpClone, roughClone) {
    facadeCloneEntries.push({ mapClone, emissiveClone, bumpClone, roughClone });
    if (facadeLoaded) {
      mapClone.needsUpdate = true;
      emissiveClone.needsUpdate = true;
      bumpClone.needsUpdate = true;
      roughClone.needsUpdate = true;
    }
  }

  // 1. Load `public/textures/ad_wakamoto.jpg` -> Giant 16:9 Wakamoto CRT Wall Monitor
  loader.load(`${TEX_BASE}ad_wakamoto.jpg`, (loaded) => {
    wakamotoWrap.ctx.drawImage(loaded.image, 0, 0, wakamotoWrap.canvas.width, wakamotoWrap.canvas.height);
    wakamotoWrap.tex.needsUpdate = true;
    holograms[0].userData.isExternalPhoto = true;
  });

  // 2. Load `public/textures/ad_neon_01.jpg` -> Full 16:9 Hero Neon Sign + Cropped Vertical Strips (`新東京・九龍` & `電脳・不夜城`)
  loader.load(`${TEX_BASE}ad_neon_01.jpg`, (loaded) => {
    const img = loaded.image;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    populatePbrSetFromImage(img, adNeon01Full, 'neon');
    adNeon01Full.loaded = true;

    // Exact cropped left vertical strip: `新東京・九龍` (u: 0.012..0.220 -> clean 1:2.625 vertical aspect!)
    populatePbrSetFromImage(img, adNeon01Left, 'neon', Math.round(w * 0.012), 0, Math.round(w * 0.208), h);
    adNeon01Left.loaded = true;

    // Exact cropped right vertical strip: `電脳・不夜城` (u: 0.778..0.986 -> clean 1:2.625 vertical aspect!)
    populatePbrSetFromImage(img, adNeon01Right, 'neon', Math.round(w * 0.778), 0, Math.round(w * 0.208), h);
    adNeon01Right.loaded = true;
  });

  // 3. Load `public/textures/ad_neon_02.jpg` -> Giant 16:9 Skyscraper Corporate Sign (`PAN AM // OFF-WORLD FLIGHTS`)
  loader.load(`${TEX_BASE}ad_neon_02.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, adNeon02, 'neon');
    adNeon02.loaded = true;
  });

  // 4. Load `public/textures/cockpit_panel.jpg` -> Spinner Cockpit Dashboard Panel with Bump/Roughness/Emissive!
  loader.load(`${TEX_BASE}cockpit_panel.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, cockpitPanel, 'cockpit');
    cockpitPanel.loaded = true;
  });

  // 5. Load `public/textures/building_facade.jpg` -> Skyscrapers & Tyrell Pyramids (RepeatWrapping + Derived Emissive/Bump/Roughness!)
  loader.load(`${TEX_BASE}building_facade.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, facadePbrInternal, 'facade');
    facadeLoaded = true;
    for (const entry of facadeCloneEntries) {
      entry.mapClone.needsUpdate = true;
      entry.emissiveClone.needsUpdate = true;
      entry.bumpClone.needsUpdate = true;
      entry.roughClone.needsUpdate = true;
    }
  });

  // 6-8. External High-Res Seamless Kaiju PBR Sets (`godzilla_skin.jpg`, `ghidorah_scales.jpg`, `ghidorah_wing.jpg`)
  // Pre-sized 2K RepeatWrapping canvases (seeded with procedural fallbacks on frame 0 -> instant WebGL2 GPU swap on load!)
  const fallbackGodzilla = createGodzillaSkinTextures(aniso);
  const godzillaSkinSet = createMutablePbrSet(2048, 1152, 1024, 576, true);
  godzillaSkinSet.mapWrap.ctx.drawImage(fallbackGodzilla.map.image, 0, 0, 2048, 1152);
  godzillaSkinSet.emWrap.ctx.drawImage(fallbackGodzilla.magmaMap.image, 0, 0, 1024, 576);
  godzillaSkinSet.bumpWrap.ctx.drawImage(fallbackGodzilla.bumpMap.image, 0, 0, 1024, 576);
  godzillaSkinSet.roughWrap.ctx.drawImage(fallbackGodzilla.roughnessMap.image, 0, 0, 1024, 576);
  for (const t of [godzillaSkinSet.map, godzillaSkinSet.emissiveMap, godzillaSkinSet.bumpMap, godzillaSkinSet.roughnessMap]) {
    t.repeat.set(1.65, 1.65);
    t.needsUpdate = true;
  }

  const fallbackGhidorahScales = createGhidorahScaleTextures(aniso);
  const ghidorahScalesSet = createMutablePbrSet(2048, 1152, 1024, 576, true);
  ghidorahScalesSet.mapWrap.ctx.drawImage(fallbackGhidorahScales.map.image, 0, 0, 2048, 1152);
  ghidorahScalesSet.bumpWrap.ctx.drawImage(fallbackGhidorahScales.bumpMap.image, 0, 0, 1024, 576);
  ghidorahScalesSet.roughWrap.ctx.drawImage(fallbackGhidorahScales.roughnessMap.image, 0, 0, 1024, 576);
  for (const t of [ghidorahScalesSet.map, ghidorahScalesSet.bumpMap, ghidorahScalesSet.roughnessMap]) {
    t.repeat.set(1.5, 1.5);
    t.needsUpdate = true;
  }

  const fallbackGhidorahWing = createGhidorahWingTexture(aniso);
  const ghidorahWingMutable = createMutablePbrSet(2048, 1152, 1024, 576, true);
  ghidorahWingMutable.mapWrap.ctx.drawImage(fallbackGhidorahWing.map.image, 0, 0, 2048, 1152);
  ghidorahWingMutable.bumpWrap.ctx.drawImage(fallbackGhidorahWing.bumpMap.image, 0, 0, 1024, 576);
  ghidorahWingMutable.roughWrap.ctx.drawImage(fallbackGhidorahWing.roughnessMap.image, 0, 0, 1024, 576);
  for (const t of [ghidorahWingMutable.map, ghidorahWingMutable.bumpMap, ghidorahWingMutable.roughnessMap]) {
    t.needsUpdate = true;
  }

  loader.load(`${TEX_BASE}godzilla_skin.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, godzillaSkinSet, 'godzilla_skin');
    godzillaSkinSet.loaded = true;
  });

  loader.load(`${TEX_BASE}ghidorah_scales.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, ghidorahScalesSet, 'ghidorah_scales');
    ghidorahScalesSet.loaded = true;
  });

  loader.load(`${TEX_BASE}ghidorah_wing.jpg`, (loaded) => {
    populatePbrSetFromImage(loaded.image, ghidorahWingMutable, 'ghidorah_wing');
    ghidorahWingMutable.loaded = true;
  });

  // 9. External Spinner Orthographic & Surface Texture Sheet (`public/textures/spinner_sheet.jpg`)
  const spinnerHull = createMutablePbrSet(1024, 1024, 1024, 1024, true);
  const spinnerFront = createMutablePbrSet(1024, 448, 1024, 448, false);
  const spinnerCanopyWrap = makeMutableCanvasTex(512, 512, '#8a5624', { srgb: true, repeat: false, aniso });

  loader.load(`${TEX_BASE}spinner_sheet.jpg`, (loaded) => {
    const img = loaded.image;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    // Composite a 100% clean seamless 1024x1024 slate-teal weathered armor hull plate from the bottom surface swatches
    // (bottom-right riveted slate-teal swatch + bottom-center weathered wedge hood plate, ZERO blueprint text!)
    const hullComp = document.createElement('canvas');
    hullComp.width = 1024;
    hullComp.height = 1024;
    const hc = hullComp.getContext('2d');
    // Swatch A: riveted slate-teal plate (u: 0.822..0.902, v: 0.790..0.868)
    const ax = Math.round(w * 0.822), ay = Math.round(h * 0.790), aw = Math.round(w * 0.080), ah = Math.round(h * 0.078);
    // Swatch B: weathered wedge hood panel (u: 0.512..0.588, v: 0.832..0.946)
    const bx = Math.round(w * 0.512), by = Math.round(h * 0.832), bw = Math.round(w * 0.076), bh = Math.round(h * 0.114);
    hc.drawImage(img, ax, ay, aw, ah, 0, 0, 512, 512);
    hc.drawImage(img, bx, by, bw, bh, 512, 0, 512, 512);
    hc.drawImage(img, bx, by, bw, bh, 0, 512, 512, 512);
    hc.drawImage(img, ax, ay, aw, ah, 512, 512, 512, 512);
    // Subtle dark bolted seam lines separating the 2x2 hull armor plates
    hc.strokeStyle = 'rgba(10, 16, 20, 0.72)';
    hc.lineWidth = 6;
    hc.strokeRect(3, 3, 506, 506);
    hc.strokeRect(515, 3, 506, 506);
    hc.strokeRect(3, 515, 506, 506);
    hc.strokeRect(515, 515, 506, 506);

    populatePbrSetFromImage(hullComp, spinnerHull, 'spinner_hull');
    spinnerHull.loaded = true;

    // Front View nose grille, recessed air intakes & stacked vertical headlights (u: 0.095..0.455, v: 0.428..0.605)
    populatePbrSetFromImage(
      img,
      spinnerFront,
      'spinner_front',
      Math.round(w * 0.095),
      Math.round(h * 0.428),
      Math.round(w * 0.360),
      Math.round(h * 0.177)
    );
    spinnerFront.loaded = true;

    // Bottom-right warm translucent amber canopy glass swatch (u: 0.686..0.758, v: 0.796..0.856)
    spinnerCanopyWrap.ctx.drawImage(
      img,
      Math.round(w * 0.686),
      Math.round(h * 0.796),
      Math.round(w * 0.072),
      Math.round(h * 0.060),
      0,
      0,
      512,
      512
    );
    spinnerCanopyWrap.tex.needsUpdate = true;
  });

  // 10. External Shanghai Nightscape Textures (`shanghai_01.jpg`, `shanghai_02.jpg`, `shanghai_03.jpg`)
  // Color-graded deeply into moody 1982 Blade Runner amber/teal contrast (zero stock watermarks!)
  const shanghaiFacade = createMutablePbrSet(1024, 1024, 1024, 1024, true);
  const shanghaiSignA = createMutablePbrSet(512, 1280, 512, 1280, false);
  const shanghaiSignB = createMutablePbrSet(512, 1280, 512, 1280, false);
  const shanghaiArcade = createMutablePbrSet(1024, 512, 1024, 512, false);
  const shanghaiPavement = createMutablePbrSet(1024, 1024, 1024, 1024, true);
  for (const t of [shanghaiPavement.map, shanghaiPavement.bumpMap, shanghaiPavement.roughnessMap]) {
    t.repeat.set(1.5, 24.0);
    t.needsUpdate = true;
  }

  function applyDarkBladeRunnerGrade(ctx, w, h, brightness = 0.56, contrast = 1.24, satTint = 'rgba(10, 22, 30, 0.28)') {
    const imgD = ctx.getImageData(0, 0, w, h);
    const d = imgD.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] / 255;
      let g = d[i + 1] / 255;
      let b = d[i + 2] / 255;
      // Crush overly bright modern street washout into deep cinematic 1982 shadows while preserving warm/cyan highlights
      r = THREE.MathUtils.clamp((Math.pow(r, 1.32) - 0.5) * contrast + 0.5, 0, 1) * brightness;
      g = THREE.MathUtils.clamp((Math.pow(g, 1.36) - 0.5) * contrast + 0.5, 0, 1) * brightness * 0.96;
      b = THREE.MathUtils.clamp((Math.pow(b, 1.28) - 0.5) * contrast + 0.5, 0, 1) * brightness * 0.94;
      d[i] = Math.round(r * 255);
      d[i + 1] = Math.round(g * 255);
      d[i + 2] = Math.round(b * 255);
    }
    ctx.putImageData(imgD, 0, 0);
    ctx.fillStyle = satTint;
    ctx.fillRect(0, 0, w, h);
  }

  // `shanghai_02.jpg`: Clean classic Nanjing Road arched heritage facades, vertical Chinese neon signs & wet stone tiles!
  loader.load(`${TEX_BASE}shanghai_02.jpg`, (loaded) => {
    const img = loaded.image;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    // A. Classic illuminated Shanghai arched heritage building facade (left classical bay u: 0.00..0.44, v: 0.02..0.60)
    const facC = document.createElement('canvas');
    facC.width = 1024;
    facC.height = 1024;
    const fc = facC.getContext('2d');
    fc.drawImage(img, 0, Math.round(h * 0.02), Math.round(w * 0.44), Math.round(h * 0.58), 0, 0, 512, 1024);
    fc.save();
    fc.translate(1024, 0);
    fc.scale(-1, 1);
    fc.drawImage(img, 0, Math.round(h * 0.02), Math.round(w * 0.44), Math.round(h * 0.58), 0, 0, 512, 1024);
    fc.restore();
    applyDarkBladeRunnerGrade(fc, 1024, 1024, 0.74, 1.18, 'rgba(8, 20, 28, 0.22)');
    populatePbrSetFromImage(facC, shanghaiFacade, 'shanghai_facade');
    shanghaiFacade.loaded = true;

    // B. Vertical Shanghai neon sign A (`上海市第一食品商店` + `上海时装商店`, u: 0.215..0.335, v: 0.065..0.525)
    const sAC = document.createElement('canvas');
    sAC.width = 512;
    sAC.height = 1280;
    const sAc = sAC.getContext('2d');
    sAc.drawImage(img, Math.round(w * 0.215), Math.round(h * 0.065), Math.round(w * 0.120), Math.round(h * 0.460), 0, 0, 512, 1280);
    applyDarkBladeRunnerGrade(sAc, 512, 1280, 0.86, 1.22, 'rgba(6, 16, 24, 0.14)');
    populatePbrSetFromImage(sAC, shanghaiSignA, 'neon');
    shanghaiSignA.loaded = true;

    // C. Wet tiled Shanghai stone pavement (bottom promenade u: 0.24..0.76, v: 0.68..0.98 -> mirrored seamless dark wet stone!)
    const pavC = document.createElement('canvas');
    pavC.width = 1024;
    pavC.height = 1024;
    const pc = pavC.getContext('2d');
    pc.drawImage(img, Math.round(w * 0.24), Math.round(h * 0.68), Math.round(w * 0.52), Math.round(h * 0.30), 0, 0, 1024, 512);
    pc.save();
    pc.translate(0, 1024);
    pc.scale(1, -1);
    pc.drawImage(img, Math.round(w * 0.24), Math.round(h * 0.68), Math.round(w * 0.52), Math.round(h * 0.30), 0, 0, 1024, 512);
    pc.restore();
    applyDarkBladeRunnerGrade(pc, 1024, 1024, 0.34, 1.25, 'rgba(6, 12, 18, 0.48)');
    populatePbrSetFromImage(pavC, shanghaiPavement, 'shanghai_pavement');
    shanghaiPavement.loaded = true;
  });

  // `shanghai_01.jpg`: Vertical glowing Chinese corporate neon tower (`江蘇陽光集團公司` / `珍珠城`, cropped strictly above watermark!)
  loader.load(`${TEX_BASE}shanghai_01.jpg`, (loaded) => {
    const img = loaded.image;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const sBC = document.createElement('canvas');
    sBC.width = 512;
    sBC.height = 1280;
    const sBc = sBC.getContext('2d');
    sBc.drawImage(img, Math.round(w * 0.512), Math.round(h * 0.025), Math.round(w * 0.215), Math.round(h * 0.480), 0, 0, 512, 1280);
    applyDarkBladeRunnerGrade(sBc, 512, 1280, 0.86, 1.24, 'rgba(6, 14, 22, 0.14)');
    populatePbrSetFromImage(sBC, shanghaiSignB, 'neon');
    shanghaiSignB.loaded = true;
  });

  // `shanghai_03.jpg`: Moody rain-slicked cyberpunk covered Shanghai shopping arcade!
  loader.load(`${TEX_BASE}shanghai_03.jpg`, (loaded) => {
    const img = loaded.image;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const arcC = document.createElement('canvas');
    arcC.width = 1024;
    arcC.height = 512;
    const ac = arcC.getContext('2d');
    // Crop cleanly above bottom-right signature
    ac.drawImage(img, 0, 0, w, Math.round(h * 0.92), 0, 0, 1024, 512);
    applyDarkBladeRunnerGrade(ac, 1024, 512, 0.78, 1.18, 'rgba(8, 18, 26, 0.18)');
    populatePbrSetFromImage(arcC, shanghaiArcade, 'shanghai_facade');
    shanghaiArcade.loaded = true;
  });

  return {
    asphalt: createWetAsphaltTextures(aniso),
    buildingFacades,
    registerFacadeClone,
    neonSigns,
    adNeon01Full,
    adNeon01Left,
    adNeon01Right,
    adNeon02,
    holograms,
    yataiCurtain: createYataiCurtainTexture(aniso),
    panAmNeon,
    yukonMarquee,
    cockpitPanel,
    spinnerHull,
    spinnerFront,
    spinnerCanopy: spinnerCanopyWrap.tex,
    shanghaiFacade,
    shanghaiSignA,
    shanghaiSignB,
    shanghaiArcade,
    shanghaiPavement,
    godzillaSkin: {
      map: godzillaSkinSet.map,
      bumpMap: godzillaSkinSet.bumpMap,
      roughnessMap: godzillaSkinSet.roughnessMap,
      magmaMap: godzillaSkinSet.emissiveMap,
    },
    ghidorahScales: {
      map: ghidorahScalesSet.map,
      bumpMap: ghidorahScalesSet.bumpMap,
      roughnessMap: ghidorahScalesSet.roughnessMap,
    },
    ghidorahWing: ghidorahWingMutable.map,
    ghidorahWingSet: {
      map: ghidorahWingMutable.map,
      bumpMap: ghidorahWingMutable.bumpMap,
      roughnessMap: ghidorahWingMutable.roughnessMap,
    },
    smokeSprite: createRadialSpriteTexture('rgba(240,238,232,0.85)', 'rgba(145,158,170,0.34)', 'rgba(0,0,0,0)'),
    sparkSprite: createRadialSpriteTexture('rgba(255,248,225,1.0)', 'rgba(255,172,72,0.62)', 'rgba(180,60,0,0)'),
  };
}
