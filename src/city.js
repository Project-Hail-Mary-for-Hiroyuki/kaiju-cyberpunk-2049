import * as THREE from 'three';

// Deterministic PRNG for consistent art-directed 1982 Blade Runner heavy-industrial layout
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

/**
 * Pitch-Black Wet Charcoal Asphalt & High-Contrast Puddle-Only Reflections (1982 Blade Runner)
 *  - Rough/dry tarmac stays pitch-dark wet charcoal (ZERO pale gray washout)
 *  - Smooth mirror puddles (puddleGloss) project sharp elongated vertical SSR reflections
 *    with animated concentric raindrop ripples in muted 1982 tungsten amber, cold steel-blue,
 *    Spinner crimson/amber, Godzilla magma-red/Cherenkov, and Ghidorah antique gold.
 *  - ZERO pow() calls in GLSL (pure d * d arithmetic).
 */
function createWetRoadMaterial(asphaltTex, repeatX = 1, repeatY = 14) {
  const map = asphaltTex.map.clone();
  const roughnessMap = asphaltTex.roughnessMap.clone();
  const bumpMap = asphaltTex.bumpMap.clone();
  for (const t of [map, roughnessMap, bumpMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.needsUpdate = true;
  }

  const uniforms = {
    uTime: { value: 0 },
    uGodzillaGlow: { value: 0.3 },
    uGhidorahGlow: { value: 0.35 },
    uClashGlow: { value: 0.0 },
    uGodzillaPos: { value: new THREE.Vector3(-25, 48, -86) },
    uGhidorahPos: { value: new THREE.Vector3(27, 58, -98) },
    uClashPos: { value: new THREE.Vector3(2, 54, -92) },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0x06080c,
    map,
    roughnessMap,
    bumpMap,
    bumpScale: 0.24,
    metalness: 0.10,
    roughness: 1.0,
    envMapIntensity: 0.012,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uGodzillaGlow;
        uniform float uGhidorahGlow;
        uniform float uClashGlow;
        uniform vec3 uGodzillaPos;
        uniform vec3 uGhidorahPos;
        uniform vec3 uClashPos;
        varying vec3 vRoadWorldPos;

        float roadHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        vec2 roadHash22(vec2 p) {
          float n = roadHash21(p);
          return vec2(n, roadHash21(p + n * 17.13));
        }

        // Animated expanding concentric raindrop ripples (analytical 2D height gradient)
        vec2 computeRainRippleLayer(vec2 xz, float time, float scale) {
          vec2 uv = xz * scale;
          vec2 cell = floor(uv);
          vec2 local = fract(uv);
          vec2 grad = vec2(0.0);

          for (int dy = -1; dy <= 1; dy++) {
            for (int dx = -1; dx <= 1; dx++) {
              vec2 neighbor = cell + vec2(float(dx), float(dy));
              vec2 rnd = roadHash22(neighbor);
              float cycle = fract(time * (0.74 + rnd.x * 0.46) + rnd.y * 6.2831);
              vec2 center = vec2(float(dx), float(dy)) + 0.18 + 0.64 * rnd;
              vec2 diff = local - center;
              float dist = length(diff) + 0.0001;
              float radius = cycle * 0.88;
              float delta = dist - radius;
              float ringEnv = exp(-delta * delta * 56.0) * (1.0 - cycle) * smoothstep(0.0, 0.08, cycle);
              float wave = cos(delta * 40.0) * ringEnv;
              grad += (diff / dist) * wave;
            }
          }
          return grad;
        }

        vec2 computeRainRipples(vec2 xz, float time) {
          vec2 g1 = computeRainRippleLayer(xz, time, 0.64);
          vec2 g2 = computeRainRippleLayer(xz + vec2(13.7, 7.1), time * 1.18, 1.18);
          return g1 * 0.65 + g2 * 0.45;
        }

        // Crisp narrow vertical specular reflection streak on wet mirror puddles (sharp falloff -> pitch-black water between streaks!)
        float wetStreakLobe(vec2 p, vec2 src, float widthX, float lenZ, vec2 warp) {
          vec2 wp = p + warp * 0.75;
          float dx = (wp.x - src.x) / (widthX * 0.52);
          float dz = (wp.y - src.y) / (lenZ * 0.62);
          float tailBias = smoothstep(-lenZ * 0.85, lenZ * 0.22, wp.y - src.y);
          float core = exp(-(dx * dx * 2.6 + dz * dz * 0.72));
          return core * core * (0.24 + 0.76 * tailBias);
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float puddleMask = smoothstep(0.22, 0.04, roughnessFactor);
        // Prevent close point lights (e.g. yatai awning lights) from blowing out puddles into white GGX discs
        roughnessFactor = max(roughnessFactor, 0.17);
        vec2 rippleGrad = vec2(0.0);
        if (puddleMask > 0.005) {
          rippleGrad = computeRainRipples(vRoadWorldPos.xz, uTime);
          vec3 worldRip = vec3(rippleGrad.x, 0.0, rippleGrad.y) * puddleMask * 0.40;
          vec3 viewRip = (viewMatrix * vec4(worldRip, 0.0)).xyz;
          normal = normalize(normal + viewRip);
        }`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 viewDirW = normalize(cameraPosition - vRoadWorldPos + vec3(0.0001));
          float om = 1.0 - clamp(viewDirW.y, 0.0, 1.0);
          float om2 = om * om;
          float fresnel = om2 * om;

          // Pitch-dark rough tarmac (puddleMask == 0 -> dampMask = 0.012), mirror puddles softly reflect color!
          float puddleGloss = puddleMask;
          float dampMask = mix(0.012, 1.0, puddleGloss);
          float reflStrength = dampMask * (0.28 + 0.72 * fresnel);

          // Animated raindrop ripple distortion for crisp broken reflections
          float shimmer = sin(vRoadWorldPos.z * 2.6 + uTime * 3.1 + rippleGrad.x * 8.5) * 0.065;
          vec2 ripWarp = rippleGrad * (1.35 + 1.25 * puddleGloss) + vec2(shimmer, rippleGrad.y * 2.6);
          vec2 xz = vRoadWorldPos.xz;

          vec3 ssr = vec3(0.0);

          // 1982 Blade Runner muted incandescent tungsten amber & cold steel-blue palette
          vec3 colTungsten = vec3(1.00, 0.74, 0.42);   // #ffbe6b
          vec3 colAmber    = vec3(1.00, 0.55, 0.17);   // #ff8c2b
          vec3 colSteel    = vec3(0.48, 0.66, 0.80);   // #7aa8cc
          vec3 colCrimson  = vec3(1.10, 0.14, 0.10);

          float flickerA = 0.90 + 0.10 * sin(uTime * 11.4 + 1.1);
          float flickerB = 0.86 + 0.14 * sin(uTime * 16.8 + 3.7);
          float flickerStutter = step(0.14, fract(sin(floor(uTime * 8.0) * 91.7) * 43758.5));

          // Left canyon weathered incandescent signs, PAN AM blue neon & cold steel-blue searchlights
          ssr += colTungsten * wetStreakLobe(xz, vec2(-15.5, 15.0), 3.6, 15.0, ripWarp) * 0.92 * flickerA;
          ssr += colAmber    * wetStreakLobe(xz, vec2(-14.2,  3.0), 4.0, 17.0, ripWarp) * 0.96 * flickerB;
          ssr += colSteel    * wetStreakLobe(xz, vec2(-15.8,-13.0), 4.6, 20.0, ripWarp) * 0.82;
          ssr += vec3(0.24, 0.78, 1.15) * wetStreakLobe(xz, vec2(-15.8,-28.0), 5.6, 24.0, ripWarp) * 0.86;

          // White Dragon Noodle Bar dual-temperature reflection: warm orange lantern streaks + subtle dark teal awning!
          ssr += vec3(1.15, 0.38, 0.06) * wetStreakLobe(xz, vec2(-11.8, 13.6), 2.4, 8.5, ripWarp) * 0.72;
          ssr += vec3(0.08, 0.46, 0.50) * wetStreakLobe(xz, vec2(-10.8,  8.6), 2.6, 8.0, ripWarp) * 0.42;

          // Overhead street-arch gantry warm amber bulb reflection near z = +13
          ssr += colTungsten * wetStreakLobe(xz, vec2(-3.5, 13.5), 4.8, 12.5, ripWarp) * 0.44 * flickerA;
          ssr += colAmber    * wetStreakLobe(xz, vec2( 4.2, 13.5), 4.6, 12.0, ripWarp) * 0.42 * flickerB;

          // Right canyon YUKON vertical marquee, Geisha billboard & walkway sodium reflections
          ssr += colAmber    * wetStreakLobe(xz, vec2(15.2, 12.5), 3.8, 15.5, ripWarp) * 0.95 * flickerB;
          ssr += vec3(1.12, 0.94, 0.68) * wetStreakLobe(xz, vec2(15.0, -4.0), 4.8, 20.0, ripWarp) * 1.04;
          ssr += colSteel    * wetStreakLobe(xz, vec2(15.5,-19.0), 4.8, 20.0, ripWarp) * 0.84 * flickerA;
          ssr += vec3(1.10, 0.78, 0.46) * wetStreakLobe(xz, vec2(15.4,-31.0), 6.2, 26.0, ripWarp) * 0.96;

          // Wrecked foreground Spinner: crimson rear thrusters, warm amber headlight & amber/red strobe
          float strobe = step(0.0, sin(uTime * 9.5));
          vec3 strobeCol = mix(colCrimson * 1.15, vec3(1.25, 0.62, 0.14), strobe);
          ssr += colCrimson  * wetStreakLobe(xz, vec2(4.4, 11.4), 2.3, 8.2, ripWarp) * 1.05;
          ssr += strobeCol   * wetStreakLobe(xz, vec2(5.4, 10.2), 2.8, 10.5, ripWarp) * 0.78;
          ssr += colTungsten * wetStreakLobe(xz, vec2(7.0,  6.2), 2.4, 10.0, ripWarp) * 0.86;

          // Moving aerial Spinner searchlight glint sweeping wet puddles down canyon
          float sweepX = -9.0 + sin(uTime * 0.22) * 5.0;
          float sweepZ = -24.0 + cos(uTime * 0.16) * 14.0;
          ssr += colSteel * wetStreakLobe(xz, vec2(sweepX, sweepZ), 4.4, 16.0, ripWarp) * 0.56;

          // Dynamic Kaiju mirror reflections stretching down the wet boulevard puddles!
          float gDistFade = smoothstep(42.0, -28.0, xz.y);

          // Godzilla: volcanic magma-red at idle transitioning into Cherenkov steel-blue when charging/firing
          float gXCenter = mix(uGodzillaPos.x * 0.34, uGodzillaPos.x * 0.82, gDistFade);
          float gWidth = mix(7.2, 19.5, gDistFade);
          float gDx = (xz.x + ripWarp.x * 1.35 - gXCenter) / gWidth;
          float gColMask = exp(-(gDx * gDx));
          float gZEnv = smoothstep(38.0, 4.0, xz.y) * smoothstep(-150.0, -72.0, xz.y);
          float gRipSparkle = 0.82 + 0.36 * sin(xz.y * 0.65 - uTime * 2.6 + rippleGrad.y * 12.0);
          float gChargeBlend = smoothstep(0.32, 0.88, uGodzillaGlow);
          vec3 gReflCol = mix(vec3(1.18, 0.26, 0.06), vec3(0.24, 0.66, 1.08), gChargeBlend);
          ssr += gReflCol * gColMask * gZEnv * gRipSparkle * (0.24 + uGodzillaGlow * 0.58);

          // King Ghidorah: antique burnished gold reflection column
          float kXCenter = mix(uGhidorahPos.x * 0.34, uGhidorahPos.x * 0.82, gDistFade);
          float kWidth = mix(7.6, 21.0, gDistFade);
          float kDx = (xz.x + ripWarp.x * 1.35 - kXCenter) / kWidth;
          float kColMask = exp(-(kDx * kDx));
          float kZEnv = smoothstep(38.0, 2.0, xz.y) * smoothstep(-160.0, -80.0, xz.y);
          float kRipSparkle = 0.82 + 0.36 * sin(xz.y * 0.72 - uTime * 3.1 + rippleGrad.x * 12.0);
          ssr += vec3(1.12, 0.78, 0.26) * kColMask * kZEnv * kRipSparkle * (0.22 + uGhidorahGlow * 0.56);

          // Mid-air Beam Clash: pale steel-white & amber-gold streak right down center
          float cXCenter = mix(0.0, uClashPos.x * 0.75, gDistFade);
          float cDx = (xz.x + ripWarp.x * 1.6 - cXCenter) / 12.0;
          float cColMask = exp(-(cDx * cDx));
          float cZEnv = smoothstep(40.0, -6.0, xz.y) * smoothstep(-155.0, -75.0, xz.y);
          ssr += vec3(0.86, 0.88, 0.84) * cColMask * cZEnv * uClashGlow * 0.52;

          // Subtle dark-water raindrop ripple rim glints (only catches tiny highlights, never brightens whole puddle!)
          float ripSpec = clamp(length(rippleGrad) * 1.1, 0.0, 1.0) * puddleGloss;
          float ripPeak = ripSpec * ripSpec;
          ssr += (colSteel * 0.18 + vec3(0.32, 0.14, 0.04)) * ripPeak * 0.14;

          // Deep pitch-black standing water base (crushes milky uniform sky/IBL washout)
          outgoingLight *= mix(1.0, 0.10, puddleGloss);

          // Soft-shouldered dark-mirror reflections (pitch-black water with crisp amber lantern & muted teal streaks!)
          vec3 rawRefl = ssr * reflStrength * 0.18;
          vec3 darkMirrorRefl = rawRefl / (vec3(1.0) + rawRefl * 2.2);
          outgoingLight += darkMirrorRefl;
        }
        #include <opaque_fragment>`
      );
  };

  material.customProgramCacheKey = () => `wet-road-1982-ssr-v2-${repeatX}-${repeatY}`;
  return { material, uniforms };
}

/**
 * Smog-Veiled 1982 Wall Projection Monitor / Photo CRT ShaderMaterial:
 * - isPhotoCRT = true: Full-contrast NormalBlending CRT billboard (e.g. `ad_wakamoto.jpg`)
 *   with crisp horizontal scanlines, subtle RGB phosphor subpixel shift, rolling sync bar,
 *   broadcast flicker & dark CRT bezel vignette (ZERO additive washout!).
 * - isPhotoCRT = false: Translucent AdditiveBlending smog-veiled projection.
 */
function createWallProjectionMaterial(texture, tintHex, seed, brightness = 1.0, isPhotoCRT = false) {
  return new THREE.ShaderMaterial({
    transparent: !isPhotoCRT,
    depthWrite: isPhotoCRT,
    side: THREE.DoubleSide,
    blending: isPhotoCRT ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(tintHex) },
      uSeed: { value: seed },
      uBrightness: { value: brightness },
      uIsPhotoCRT: { value: isPhotoCRT ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform vec3 uTint;
      uniform float uSeed;
      uniform float uBrightness;
      uniform float uIsPhotoCRT;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      float hHash(float n) {
        return fract(sin(n) * 43758.5453123);
      }

      void main() {
        // Analog CRT horizontal jitter (restrained, weathered 1982 broadcast feel)
        float tBlock = floor(uTime * 2.6 + uSeed * 5.0);
        float glitch = step(0.90, hHash(tBlock));
        float band = floor(vUv.y * 24.0 + uTime * 1.4);
        float shift = glitch * step(0.76, hHash(band * 2.3 + tBlock)) * (hHash(band + tBlock) - 0.5) * 0.022;

        float chroma = mix(0.003, 0.0018, uIsPhotoCRT) + glitch * 0.004;
        vec2 uvG = vec2(clamp(vUv.x + shift, 0.0, 1.0), vUv.y);
        vec2 uvR = vec2(clamp(vUv.x + shift + chroma, 0.0, 1.0), vUv.y);
        vec2 uvB = vec2(clamp(vUv.x + shift - chroma, 0.0, 1.0), vUv.y);

        vec4 sR = texture2D(uMap, uvR);
        vec4 sG = texture2D(uMap, uvG);
        vec4 sB = texture2D(uMap, uvB);

        vec3 col = vec3(sR.r, sG.g, sB.b);
        float alpha = max(sG.a, max(sR.a, sB.a) * 0.78);

        // Heavy analog CRT horizontal scanlines + subtle RGB phosphor aperture grille + rolling vertical sync bar
        float scan = mix(0.72 + 0.28 * sin(vUv.y * 280.0 - uTime * 10.0), 0.80 + 0.20 * sin(vUv.y * 320.0 - uTime * 8.5), uIsPhotoCRT);
        float phosphor = mix(1.0, 0.94 + 0.06 * sin(vUv.x * 540.0), uIsPhotoCRT);
        float sweepDist = fract(vUv.y - uTime * 0.085 + uSeed) - 0.5;
        float sweep = exp(-(sweepDist * sweepDist) * 58.0);
        float hum = 0.94 + 0.06 * sin(uTime * 16.0 + uSeed * 9.0) - glitch * 0.10;

        if (uIsPhotoCRT > 0.5) {
          // Preserve vivid Wakamoto vermilion/gold/cream photography with authentic glowing 1982 CRT screen curve vignette
          vec2 dv = (vUv - 0.5) * 2.0;
          float vig = clamp(1.0 - dot(dv * vec2(0.88, 0.92), dv * vec2(0.88, 0.92)) * 0.34, 0.22, 1.0);
          float border = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x)
                       * smoothstep(0.0, 0.032, vUv.y) * smoothstep(1.0, 0.968, vUv.y);
          vec3 crtCol = col * scan * phosphor * (0.94 + 0.24 * sweep) * hum * vig * border * uBrightness;
          crtCol += vec3(0.08, 0.06, 0.04) * sweep * border;
          gl_FragColor = vec4(crtCol, 1.0);
          return;
        }

        // Translucent smog-veiled monochrome-steel / amber projection
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(luma) * uTint * 1.15, col * mix(vec3(1.0), uTint, 0.35), 0.72);
        col = col * (0.90 + 0.42 * sweep) * scan + uTint * sweep * 0.14;

        float smogWave = 0.78 + 0.22 * sin(vUv.x * 4.5 + uTime * 0.24 + uSeed) * cos(vUv.y * 3.2 - uTime * 0.18);
        float bottomMist = smoothstep(0.0, 0.26, vUv.y);
        float edgeX = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
        float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);

        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float viewFade = 0.42 + 0.58 * abs(dot(n, v));

        vec3 finalCol = col * (0.98 * hum * uBrightness);
        float finalAlpha = clamp(alpha * edgeX * edgeY * viewFade * smogWave * (0.58 + 0.42 * bottomMist) * 0.84, 0.0, 1.0);
        if (finalAlpha < 0.008) discard;
        gl_FragColor = vec4(finalCol * finalAlpha, finalAlpha);
      }
    `,
  });
}

/**
 * Wide Horizontal Anamorphic Lens-Flare Streak ShaderMaterial (Panavision 1982 look)
 * Always billboards horizontally across screen-X in view space for authentic horizontal flares!
 */
function createAnamorphicFlareMaterial(colorHex, intensity = 1.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uIntensity: { value: intensity },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float dx = abs(vUv.x - 0.5) * 2.0;
        float dy = abs(vUv.y - 0.5) * 2.0;
        float dx2 = dx * dx;
        float dy2 = dy * dy;

        float streakX = exp(-dx2 * 4.2) * (1.0 - smoothstep(0.80, 1.0, dx));
        float coreY = exp(-dy2 * 54.0);
        float haloY = exp(-dy2 * 9.0);
        float hotCore = exp(-(dx2 * 38.0 + dy2 * 24.0));

        float shimmer = 0.92 + 0.08 * sin(uTime * 19.0 + dx * 6.0);
        vec3 col = uColor * (streakX * (coreY * 1.15 + haloY * 0.34)) + vec3(1.0, 0.96, 0.88) * hotCore * 1.25;
        float alpha = clamp((streakX * coreY + hotCore) * 0.92, 0.0, 1.0) * uIntensity * shimmer;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col * uIntensity * shimmer, alpha);
      }
    `,
  });
}

/**
 * Volumetric Downward Spotlight / Headlight Cone ShaderMaterial (ZERO pow() calls)
 */
function createSpotlightConeMaterial(colorHex, maxOpacity = 0.20) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: maxOpacity },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float y = clamp(vUv.y, 0.0, 1.0);
        float yFade = y * y;
        float edge = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float softEdge = edge * edge;
        float fade = yFade * (0.28 + 0.72 * softEdge) * uOpacity;
        gl_FragColor = vec4(uColor * fade, fade);
      }
    `,
  });
}

/**
 * Patrol Spinner Additive Red/White Taillight & Thruster Halation Wake Trail (ZERO pow() calls)
 * UV.y = 0 at rear bumper, UV.y = 1 at far fading wake tip; UV.x = 0..1 across width.
 */
function createSpinnerWakeTrailMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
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
      varying vec2 vUv;
      void main() {
        float along = clamp(vUv.y, 0.0, 1.0);
        float invAlong = 1.0 - along;
        float tailFade = invAlong * invAlong * smoothstep(0.0, 0.06, along);
        float cx = (vUv.x - 0.5) * 2.0;
        float cx2 = cx * cx;

        // Twin vivid crimson taillight ribbons flanking a warm-white thruster halation core
        float leftRib = exp(-((cx + 0.42) * (cx + 0.42)) * 18.0);
        float rightRib = exp(-((cx - 0.42) * (cx - 0.42)) * 18.0);
        float centerCore = exp(-cx2 * 10.0) * invAlong;
        float mistHalo = exp(-cx2 * 2.4);

        float pulse = 0.88 + 0.12 * sin(uTime * 14.0 - along * 10.0);
        vec3 redCol = vec3(1.15, 0.14, 0.10) * (leftRib + rightRib) * 0.95;
        vec3 whiteCore = vec3(1.00, 0.94, 0.84) * centerCore * 0.72;
        vec3 haloCol = vec3(0.85, 0.24, 0.18) * mistHalo * 0.22;

        vec3 col = (redCol + whiteCore + haloCol) * tailFade * pulse;
        float alpha = clamp(((leftRib + rightRib) * 0.55 + centerCore * 0.42 + mistHalo * 0.16) * tailFade * 0.68, 0.0, 1.0);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Lightweight Indexed BufferGeometry Merger (batches 70+ cable TubeGeometries into 1 draw call!)
 */
function mergeCableGeometries(geos) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    positions.set(pos.array, vOffset * 3);
    if (norm) normals.set(norm.array, vOffset * 3);
    if (g.index) {
      const idxArr = g.index.array;
      for (let j = 0; j < idxArr.length; j++) {
        indices[iOffset + j] = idxArr[j] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let j = 0; j < pos.count; j++) {
        indices[iOffset + j] = vOffset + j;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Weathered 1982 Japanese Industrial Vending Machine Front Display (warm tungsten / muted amber-slate)
 */
function createVendingMachineTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([32, 24, 16, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0d1014';
  ctx.fillRect(0, 0, 256, 512);

  // Grimy warm fluorescent interior display case
  ctx.fillStyle = '#c8b89c';
  ctx.fillRect(18, 22, 220, 255);

  const colors = ['#a83224', '#c8842a', '#4a6b82', '#7a6e54', '#b84828', '#d4c6a8', '#52606b'];
  for (let row = 0; row < 4; row++) {
    const y = 34 + row * 60;
    ctx.fillStyle = '#181c22';
    ctx.fillRect(22, y + 42, 212, 8);
    for (let col = 0; col < 7; col++) {
      const x = 28 + col * 29;
      ctx.fillStyle = colors[(row * 3 + col) % colors.length];
      ctx.fillRect(x, y + 8, 19, 32);
      ctx.fillStyle = 'rgba(255,244,218,0.34)';
      ctx.fillRect(x + 3, y + 10, 4, 26);
      ctx.fillStyle = (row + col) % 5 === 0 ? '#cc3018' : '#e6a84c';
      ctx.fillRect(x + 2, y + 44, 15, 4);
    }
  }

  // Weathered Japanese kanji header banner
  ctx.fillStyle = '#12100e';
  ctx.fillRect(18, 288, 220, 52);
  ctx.fillStyle = '#ffbe6b';
  ctx.font = '900 28px "Hiragino Sans", serif';
  ctx.textAlign = 'center';
  ctx.fillText('自動販売機・四号', 128, 322);

  // Coin slot & pickup tray
  ctx.fillStyle = '#d48228';
  ctx.fillRect(195, 354, 24, 34);
  ctx.fillStyle = '#050608';
  ctx.fillRect(24, 396, 168, 86);
  ctx.strokeStyle = '#9c7848';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 396, 168, 86);

  // Acid rain grime drips
  ctx.fillStyle = 'rgba(8, 10, 12, 0.28)';
  for (let gx = 16; gx < 240; gx += 22) {
    ctx.fillRect(gx, 0, 4, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCyberpunkCity(textures) {
  const group = new THREE.Group();
  group.name = 'CyberpunkCity';

  const rand = mulberry32(204901);
  const burningSites = [];
  const animatedNeonSigns = [];
  const wallProjectionMats = [];
  const aviationBeacons = [];
  const fireCoreMats = [];
  const steamParticles = [];
  const spinnerSparks = [];
  const flareMats = [];
  const wakeTrailMats = [];
  const patrolSpinners = [];
  const animatedVinylTarps = [];
  const animatedNorenMeshes = [];
  const animatedPedestrians = [];
  const animatedPatrons = [];
  const animatedFluorTubes = [];

  // Batched structural steel collector -> single high-performance InstancedMesh!
  const steelBeams = [];
  const steelPlates = [];
  const _upAxis = new THREE.Vector3(0, 1, 0);
  const _dirVec = new THREE.Vector3();
  const _midVec = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scaleVec = new THREE.Vector3();
  const _mat4 = new THREE.Matrix4();

  function addSteelBeam(pA, pB, thickness = 0.26, depth = thickness) {
    _dirVec.subVectors(pB, pA);
    const len = _dirVec.length();
    if (len < 0.01) return;
    steelBeams.push({
      ax: pA.x,
      ay: pA.y,
      az: pA.z,
      bx: pB.x,
      by: pB.y,
      bz: pB.z,
      thickness,
      depth,
    });
  }

  function addSteelPlate(x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    steelPlates.push({ x, y, z, w, h, d, rx, ry, rz });
  }

  // ---------------------------------------------------------------------------
  // 1. SHARED 1982 HEAVY-INDUSTRIAL ARCHITECTURAL MATERIALS
  // ---------------------------------------------------------------------------
  const darkConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x101419,
    roughness: 0.78,
    metalness: 0.16,
    envMapIntensity: 0.55,
  });

  const wetSidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x424a54,
    map: textures.shanghaiPavement ? textures.shanghaiPavement.map : textures.asphalt.map,
    roughnessMap: textures.shanghaiPavement ? textures.shanghaiPavement.roughnessMap : textures.asphalt.roughnessMap,
    bumpMap: textures.shanghaiPavement ? textures.shanghaiPavement.bumpMap : textures.asphalt.bumpMap,
    bumpScale: 0.14,
    roughness: 0.44,
    metalness: 0.22,
    envMapIntensity: 0.52,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x161b21,
    roughness: 0.44,
    metalness: 0.78,
    envMapIntensity: 1.05,
  });

  const rustSteelMat = new THREE.MeshStandardMaterial({
    color: 0x241d19,
    roughness: 0.66,
    metalness: 0.56,
    envMapIntensity: 0.72,
  });

  const girderMat = new THREE.MeshStandardMaterial({
    color: 0x10141a,
    roughness: 0.46,
    metalness: 0.84,
    envMapIntensity: 1.0,
  });

  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0x15191e,
    roughness: 0.54,
    metalness: 0.66,
    envMapIntensity: 0.78,
  });

  const hazardYellowMat = new THREE.MeshStandardMaterial({
    color: 0x9c7220,
    roughness: 0.56,
    metalness: 0.24,
  });

  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x07090c,
    roughness: 0.52,
    metalness: 0.35,
  });

  const rubbleMat = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    roughness: 0.86,
    metalness: 0.10,
  });

  const beaconRedMat = new THREE.MeshStandardMaterial({
    color: 0xff241c,
    emissive: 0xff1e16,
    emissiveIntensity: 3.2,
    roughness: 0.2,
  });

  const beaconAmberMat = new THREE.MeshStandardMaterial({
    color: 0xff9828,
    emissive: 0xff8c1e,
    emissiveIntensity: 2.8,
    roughness: 0.22,
  });

  const trimAmberMat = new THREE.MeshStandardMaterial({
    color: 0xc27622,
    emissive: 0xff9630,
    emissiveIntensity: 1.45,
    roughness: 0.32,
  });

  const catwalkGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffbe6b,
    emissive: 0xff9a30,
    emissiveIntensity: 1.35,
    roughness: 0.3,
  });

  // Facade material cache: exact 16:9 RepeatWrapping tile ratio for `building_facade.jpg` X-trusses & warm pinhole windows!
  const facadeCache = new Map();
  const facadeStyleTints = [0x8c929a, 0x7a828c, 0x948a80, 0x707b86];
  function getFacadeMaterial(styleIdx, width, height, emissiveBoost = 0.92) {
    // 26m x 15m ≈ 1.733 matches 2720x1530 (1.778) so diagonal steel X-trusses stay crisp 45° with zero stretching!
    const repX = Math.max(1, Math.min(8, Math.round(width / 26)));
    const repY = Math.max(1, Math.min(12, Math.round(height / 15)));
    const clampedEm = THREE.MathUtils.clamp(emissiveBoost, 0.72, 1.15);
    const eBucket = Math.round(clampedEm * 10);
    const key = `${styleIdx}_${repX}_${repY}_${eBucket}`;
    if (facadeCache.has(key)) return facadeCache.get(key);

    const src = textures.buildingFacades[styleIdx % textures.buildingFacades.length];
    const cloneTex = (t) => {
      const c = t.clone();
      c.wrapS = THREE.RepeatWrapping;
      c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(repX, repY);
      c.needsUpdate = true;
      return c;
    };

    const mapClone = cloneTex(src.map);
    const emClone = cloneTex(src.emissiveMap);
    const bumpClone = cloneTex(src.bumpMap);
    const roughClone = cloneTex(src.roughnessMap);
    if (textures.registerFacadeClone) {
      textures.registerFacadeClone(mapClone, emClone, bumpClone, roughClone);
    }

    const mat = new THREE.MeshStandardMaterial({
      color: facadeStyleTints[styleIdx % facadeStyleTints.length],
      map: mapClone,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: emClone,
      emissiveIntensity: clampedEm * 1.18,
      roughnessMap: roughClone,
      bumpMap: bumpClone,
      bumpScale: 0.46,
      roughness: 0.84,
      metalness: styleIdx === 3 ? 0.56 : 0.42,
      envMapIntensity: 1.18,
    });
    facadeCache.set(key, mat);
    return mat;
  }

  // ---------------------------------------------------------------------------
  // 2. PITCH-BLACK WET ASPHALT BOULEVARD, WIDE INTERSECTION PLAZA & SIDEWALKS
  // ---------------------------------------------------------------------------
  const roadUniformsList = [];

  const mainRoad = createWetRoadMaterial(textures.asphalt, 1, 22);
  roadUniformsList.push(mainRoad.uniforms);
  const boulevardMesh = new THREE.Mesh(new THREE.PlaneGeometry(38, 450, 1, 1), mainRoad.material);
  boulevardMesh.rotation.x = -Math.PI / 2;
  boulevardMesh.position.set(0, 0, -15);
  boulevardMesh.receiveShadow = true;
  group.add(boulevardMesh);

  const plazaRoad = createWetRoadMaterial(textures.asphalt, 16, 22);
  roadUniformsList.push(plazaRoad.uniforms);
  const plazaMesh = new THREE.Mesh(new THREE.PlaneGeometry(480, 510, 1, 1), plazaRoad.material);
  plazaMesh.rotation.x = -Math.PI / 2;
  plazaMesh.position.set(0, -0.04, -15);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  // Foreground + Southern extended wet sidewalks: x = ±19..±25, y = 0.25, z = +138..-38
  const sidewalkGeo = new THREE.BoxGeometry(6.2, 0.25, 176);
  const curbGeo = new THREE.BoxGeometry(0.32, 0.28, 176);
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(sidewalkGeo, wetSidewalkMat);
    sw.position.set(side * 22.1, 0.125, 50);
    sw.receiveShadow = true;
    group.add(sw);

    const curb = new THREE.Mesh(curbGeo, darkConcreteMat);
    curb.position.set(side * 19.05, 0.14, 50);
    curb.receiveShadow = true;
    group.add(curb);
  }

  // Plaza perimeter sidewalks flanking the wide battleground
  const plazaSidewalkGeo = new THREE.BoxGeometry(8, 0.25, 104);
  for (const side of [-1, 1]) {
    const psw = new THREE.Mesh(plazaSidewalkGeo, wetSidewalkMat);
    psw.position.set(side * 76, 0.125, -90);
    psw.receiveShadow = true;
    group.add(psw);
  }

  // Weathered grimy crosswalk stripes near z = -36 (darkened so zero pale washout!)
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x262c32,
    roughness: 0.65,
    metalness: 0.08,
  });
  const stripeGeo = new THREE.PlaneGeometry(1.15, 3.8);
  for (let x = -15.5; x <= 15.5; x += 2.6) {
    const s = new THREE.Mesh(stripeGeo, stripeMat);
    s.rotation.x = -Math.PI / 2;
    s.position.set(x, 0.014, -35.5);
    group.add(s);
  }

  // ---------------------------------------------------------------------------
  // 3. TYRELL PYRAMIDAL MEGASTRUCTURES & HEAVY-INDUSTRIAL SKYSCRAPERS
  // ---------------------------------------------------------------------------
  const beaconGeo = new THREE.SphereGeometry(0.58, 8, 6);

  function addBeacon(x, y, z, amber = false) {
    const mat = (amber ? beaconAmberMat : beaconRedMat).clone();
    const m = new THREE.Mesh(beaconGeo, mat);
    m.position.set(x, y, z);
    group.add(m);
    aviationBeacons.push({ mesh: m, mat, phase: rand() * Math.PI * 2, amber });
  }

  /**
   * Colossal 1982 Tyrell Corporation Sloped Pyramidal Megastructure (140m–260m)
   * Features terraced truncated 4-sided pyramids, dark recessed mechanical shadow bands,
   * protruding 3D sloped structural buttress columns, giant external diagonal X-truss ribs,
   * weathered steel rooftop parapet frames, and blinking red/amber aviation beacons!
   */
  function buildTyrellMegastructure({ x, z, baseSize, height, styleIdx, tiers = 4, emissive = 0.78 }) {
    const aGroup = new THREE.Group();
    aGroup.position.set(x, 0, z);

    let curY = 0;
    const tierH = height / tiers;

    for (let t = 0; t < tiers; t++) {
      const botFrac = 1.0 - t * 0.205;
      const topFrac = 1.0 - (t + 1) * 0.195;
      const botR = baseSize * 0.68 * botFrac;
      const topR = baseSize * 0.68 * Math.max(0.18, topFrac);
      const bodyH = tierH * 0.90;

      const fMat = getFacadeMaterial((styleIdx + (t % 2)) % 4, botR * 1.45, bodyH, emissive);
      const pyr = new THREE.Mesh(new THREE.CylinderGeometry(topR, botR, bodyH, 4, 1), [
        fMat,
        darkConcreteMat,
        darkConcreteMat,
      ]);
      pyr.rotation.y = Math.PI / 4;
      pyr.position.y = curY + bodyH * 0.5;
      aGroup.add(pyr);

      // Dark recessed mechanical ventilation band + heavy weathered steel parapet collar
      const mechH = tierH * 0.10;
      const mechBand = new THREE.Mesh(
        new THREE.CylinderGeometry(topR * 1.025, topR * 1.045, mechH, 4, 1),
        darkSteelMat
      );
      mechBand.rotation.y = Math.PI / 4;
      mechBand.position.y = curY + bodyH + mechH * 0.5;
      aGroup.add(mechBand);

      // Protruding 3D sloped structural buttress ribs & giant external X-truss beams on visible faces!
      const halfBot = botR * Math.SQRT1_2;
      const halfTop = topR * Math.SQRT1_2;
      const y0 = curY;
      const y1 = curY + bodyH;
      const ribThick = Math.max(0.75, baseSize * 0.016);
      const ribDepth = Math.max(1.15, baseSize * 0.024);

      // Front (+Z) face + inward canyon-facing side (±X) get full external buttresses & giant X-trusses
      const faceDirs = [
        { nx: 0, nz: 1, tx: 1, tz: 0 },
        { nx: x < 0 ? 1 : -1, nz: 0, tx: 0, tz: 1 },
      ];

      for (const fd of faceDirs) {
        const outBot = halfBot + ribDepth * 0.32;
        const outTop = halfTop + ribDepth * 0.32;

        // 4 deep vertical/sloped structural buttress columns along the pyramidal slope
        for (const u of [-0.82, -0.28, 0.28, 0.82]) {
          const pBot = new THREE.Vector3(
            x + fd.nx * outBot + fd.tx * (halfBot * u),
            y0,
            z + fd.nz * outBot + fd.tz * (halfBot * u)
          );
          const pTop = new THREE.Vector3(
            x + fd.nx * outTop + fd.tx * (halfTop * u),
            y1,
            z + fd.nz * outTop + fd.tz * (halfTop * u)
          );
          addSteelBeam(pBot, pTop, ribThick * 1.15, ribDepth);
        }

        // Giant external diagonal X-truss ribs spanning across the sloped megastructure tier
        const spanU = 0.78;
        const bL = new THREE.Vector3(
          x + fd.nx * (outBot + 0.35) - fd.tx * (halfBot * spanU),
          y0 + 1.0,
          z + fd.nz * (outBot + 0.35) - fd.tz * (halfBot * spanU)
        );
        const bR = new THREE.Vector3(
          x + fd.nx * (outBot + 0.35) + fd.tx * (halfBot * spanU),
          y0 + 1.0,
          z + fd.nz * (outBot + 0.35) + fd.tz * (halfBot * spanU)
        );
        const tL = new THREE.Vector3(
          x + fd.nx * (outTop + 0.35) - fd.tx * (halfTop * spanU),
          y1 - 1.0,
          z + fd.nz * (outTop + 0.35) - fd.tz * (halfTop * spanU)
        );
        const tR = new THREE.Vector3(
          x + fd.nx * (outTop + 0.35) + fd.tx * (halfTop * spanU),
          y1 - 1.0,
          z + fd.nz * (outTop + 0.35) + fd.tz * (halfTop * spanU)
        );
        addSteelBeam(bL, tR, ribThick * 0.95, ribDepth * 0.85);
        addSteelBeam(bR, tL, ribThick * 0.95, ribDepth * 0.85);
      }

      // Corner blinking amber aviation warning lights on upper terraced corners
      if (t === tiers - 2) {
        addBeacon(x - halfTop * 0.96, y1 + 1.2, z + halfTop * 0.96, true);
        addBeacon(x + halfTop * 0.96, y1 + 1.2, z + halfTop * 0.96, true);
      }

      curY += tierH;
    }

    // Brutalist weathered steel parapet crown + communications gantry + twin red beacons
    const crownW = baseSize * 0.24;
    const crownH = 11 + rand() * 7;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(crownW, crownH, crownW), darkSteelMat);
    crown.position.y = height + crownH * 0.5;
    aGroup.add(crown);

    // Steel parapet frame bars atop the Tyrell crown
    const pTopY = height + crownH;
    const hw = crownW * 0.52;
    const c1 = new THREE.Vector3(x - hw, pTopY + 1.8, z + hw);
    const c2 = new THREE.Vector3(x + hw, pTopY + 1.8, z + hw);
    const c3 = new THREE.Vector3(x + hw, pTopY + 1.8, z - hw);
    const c4 = new THREE.Vector3(x - hw, pTopY + 1.8, z - hw);
    addSteelBeam(c1, c2, 0.55, 0.55);
    addSteelBeam(c2, c3, 0.55, 0.55);
    addSteelBeam(c3, c4, 0.55, 0.55);
    addSteelBeam(c4, c1, 0.55, 0.55);

    for (const sx of [-1, 1]) {
      const mastH = 16 + rand() * 14;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, mastH, 6), girderMat);
      mast.position.set(sx * crownW * 0.36, pTopY + mastH * 0.5, 0);
      aGroup.add(mast);
      addBeacon(x + sx * crownW * 0.36, pTopY + mastH + 0.6, z, false);
    }

    group.add(aGroup);
  }

  /**
   * Heavy-Industrial Skyscraper (stepped brutalist or sloped trapezoidal profile)
   * Features protruding vertical buttress columns, optional external X-truss bracing,
   * dark weathered steel rooftop parapet frames (ZERO cyan/magenta neon strips!),
   * and blinking red/amber aviation beacons.
   */
  function buildSkyscraper({
    x,
    z,
    w,
    d,
    h,
    styleIdx,
    emissive = 0.92,
    hasStorefront = false,
    castShadow = false,
    addSpire = true,
    slopedTop = false,
    externalTruss = false,
    canyonSide = 0, // -1 left canyon wall, +1 right canyon wall, 0 background/plaza
  }) {
    const bGroup = new THREE.Group();
    bGroup.position.set(x, 0, z);

    const facadeMat = getFacadeMaterial(styleIdx, Math.max(w, d), h, emissive);
    const bodyMats = [facadeMat, facadeMat, darkConcreteMat, darkConcreteMat, facadeMat, facadeMat];

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMats);
    body.position.y = h * 0.5;
    body.castShadow = castShadow;
    body.receiveShadow = true;
    bGroup.add(body);

    // Street-level heavy weathered steel industrial awning ledge (no cyan neon strip!)
    if (hasStorefront) {
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.3, 0.72, d + 1.1), darkSteelMat);
      ledge.position.y = 5.5;
      bGroup.add(ledge);

      const steelLip = new THREE.Mesh(new THREE.BoxGeometry(w + 1.45, 0.22, d + 1.25), girderMat);
      steelLip.position.y = 5.95;
      bGroup.add(steelLip);
    }

    // Protruding deep vertical structural buttress columns + diagonal X-truss bays
    if (externalTruss) {
      const faceSide = canyonSide !== 0 ? -canyonSide : x < 0 ? 1 : -1;
      const faceX = x + faceSide * (w * 0.5 + 0.26);
      const colSpanZ = d * 0.44;
      const bayTop = Math.min(h - 2, 74);

      // 3 deep vertical structural I-beam buttress columns on the canyon-facing wall
      for (const uz of [-colSpanZ, 0, colSpanZ]) {
        addSteelBeam(
          new THREE.Vector3(faceX, 0.2, z + uz),
          new THREE.Vector3(faceX, bayTop, z + uz),
          0.42,
          0.54
        );
      }
      // Horizontal girder tie bands & diagonal external X-truss bracing along the wall
      const bayStep = 14.0;
      for (let by = 6.2; by + bayStep <= bayTop; by += bayStep) {
        addSteelBeam(
          new THREE.Vector3(faceX, by, z - colSpanZ),
          new THREE.Vector3(faceX, by, z + colSpanZ),
          0.32,
          0.42
        );
        // X-truss inside alternating bays
        if (Math.floor(by / bayStep) % 2 === 0) {
          addSteelBeam(
            new THREE.Vector3(faceX, by, z - colSpanZ),
            new THREE.Vector3(faceX, by + bayStep, z + colSpanZ),
            0.24,
            0.28
          );
          addSteelBeam(
            new THREE.Vector3(faceX, by, z + colSpanZ),
            new THREE.Vector3(faceX, by + bayStep, z - colSpanZ),
            0.24,
            0.28
          );
        }
      }
    } else if (h > 100) {
      // Deep vertical structural corner buttresses on tall midground/plaza megatowers
      const bw = w * 0.5 + 0.35;
      const bd = d * 0.5 + 0.35;
      addSteelBeam(new THREE.Vector3(x - bw, 0, z + bd), new THREE.Vector3(x - bw, h, z + bd), 0.72, 0.72);
      addSteelBeam(new THREE.Vector3(x + bw, 0, z + bd), new THREE.Vector3(x + bw, h, z + bd), 0.72, 0.72);
    }

    // Stepped upper setback or sloped trapezoidal pyramidal crown
    let topY = h;
    if (h > 48) {
      const sh = h * (slopedTop ? 0.22 + rand() * 0.14 : 0.14 + rand() * 0.12);
      const sw = w * (0.66 + rand() * 0.14);
      const sd = d * (0.66 + rand() * 0.14);
      const setMat = getFacadeMaterial((styleIdx + 1) % 4, Math.max(sw, sd), sh, emissive * 0.94);

      if (slopedTop) {
        const botR = Math.min(w, d) * 0.66;
        const topR = botR * 0.52;
        const trap = new THREE.Mesh(new THREE.CylinderGeometry(topR, botR, sh, 4, 1), [
          setMat,
          darkConcreteMat,
          darkConcreteMat,
        ]);
        trap.rotation.y = Math.PI / 4;
        trap.position.y = h + sh * 0.5;
        bGroup.add(trap);
      } else {
        const setback = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), [
          setMat,
          setMat,
          darkConcreteMat,
          darkConcreteMat,
          setMat,
          setMat,
        ]);
        setback.position.y = h + sh * 0.5;
        bGroup.add(setback);
      }

      // Dark weathered steel parapet frame around roof perimeter (NO cyan/magenta neon ring!)
      const pW = slopedTop ? Math.min(w, d) * 0.46 : sw * 0.51;
      const pD = slopedTop ? Math.min(w, d) * 0.46 : sd * 0.51;
      const py = h + sh + 1.1;
      const p1 = new THREE.Vector3(x - pW, py, z + pD);
      const p2 = new THREE.Vector3(x + pW, py, z + pD);
      const p3 = new THREE.Vector3(x + pW, py, z - pD);
      const p4 = new THREE.Vector3(x - pW, py, z - pD);
      addSteelBeam(p1, p2, 0.36, 0.36);
      addSteelBeam(p2, p3, 0.36, 0.36);
      addSteelBeam(p3, p4, 0.36, 0.36);
      addSteelBeam(p4, p1, 0.36, 0.36);

      topY = h + sh;
    }

    // Rooftop heavy industrial HVAC mechanical penthouse & cooling tank
    const hvacW = Math.min(w * 0.38, 6.8);
    const hvacH = 2.8 + rand() * 3.4;
    const hvacD = Math.min(d * 0.38, 6.8);
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(hvacW, hvacH, hvacD), darkSteelMat);
    hvac.position.set((rand() - 0.5) * w * 0.18, topY + hvacH * 0.5, (rand() - 0.5) * d * 0.18);
    bGroup.add(hvac);

    // Tall steel antenna mast + blinking red/amber aviation warning beacon
    if (addSpire && topY > 62) {
      const spireH = 12 + rand() * 24;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.46, spireH, 6), girderMat);
      spire.position.set(0, topY + spireH * 0.5, 0);
      bGroup.add(spire);
      addBeacon(x, topY + spireH + 0.5, z, rand() < 0.25);
    } else if (topY > 52) {
      addBeacon(x + w * 0.28, topY + 1.2, z + d * 0.28, true);
    }

    group.add(bGroup);
    return topY;
  }

  // --- Foreground Canyon Left & Right Skyscrapers (inner wall strictly at |x| = 25) ---
  // Mid-canyon z = -26..-36 openings intentionally house the angled PAN AM Tower & Geisha Billboard Tower!
  const canyonLeftSpecs = [
    { z: 32, w: 20, d: 18, h: 58, style: 0 },
    { z: 14, w: 22, d: 18, h: 76, style: 1 },
    { z: -4, w: 20, d: 18, h: 92, style: 2 },
    { z: -18, w: 22, d: 14, h: 108, style: 3 },
    { z: -45, w: 24, d: 16, h: 126, style: 1 },
  ];
  for (const b of canyonLeftSpecs) {
    buildSkyscraper({
      x: -(25 + b.w * 0.5),
      z: b.z,
      w: b.w,
      d: b.d,
      h: b.h,
      styleIdx: b.style,
      emissive: 0.96,
      hasStorefront: true,
      castShadow: b.z > -25,
      slopedTop: b.h >= 90,
      externalTruss: true,
      canyonSide: -1,
    });
  }

  const canyonRightSpecs = [
    { z: 32, w: 20, d: 18, h: 62, style: 2 },
    { z: 14, w: 22, d: 18, h: 80, style: 0 },
    { z: -4, w: 22, d: 18, h: 96, style: 3 },
    { z: -17, w: 20, d: 12, h: 112, style: 1 },
    { z: -45, w: 24, d: 16, h: 128, style: 3 },
  ];
  for (const b of canyonRightSpecs) {
    buildSkyscraper({
      x: 25 + b.w * 0.5,
      z: b.z,
      w: b.w,
      d: b.d,
      h: b.h,
      styleIdx: b.style,
      emissive: 0.96,
      hasStorefront: true,
      castShadow: b.z > -25,
      slopedTop: b.h >= 90,
      externalTruss: true,
      canyonSide: 1,
    });
  }

  // Second dense canyon backing row behind left & right canyon walls
  for (const side of [-1, 1]) {
    for (let z = 30; z >= -36; z -= 22) {
      buildSkyscraper({
        x: side * (64 + rand() * 12),
        z: z + (rand() - 0.5) * 5,
        w: 24 + rand() * 10,
        d: 22 + rand() * 10,
        h: 118 + rand() * 64,
        styleIdx: Math.floor(rand() * 4),
        emissive: 0.84,
        slopedTop: true,
      });
    }
  }

  // --- Wide Intersection Plaza Flanking Sloped Industrial Megatowers (z = -46..-145, |x| >= 74) ---
  for (const side of [-1, 1]) {
    const plazaZ = [-52, -74, -96, -118, -140];
    for (let i = 0; i < plazaZ.length; i++) {
      const w = 26 + rand() * 12;
      const d = 22 + rand() * 10;
      const h = 128 + rand() * 88;
      buildSkyscraper({
        x: side * (76 + w * 0.5 + rand() * 4),
        z: plazaZ[i],
        w,
        d,
        h,
        styleIdx: (i + (side > 0 ? 1 : 3)) % 4,
        emissive: 0.86,
        slopedTop: true,
      });

      // Outer colossal trapezoidal blocks
      if (i % 2 === 1) {
        buildTyrellMegastructure({
          x: side * (126 + rand() * 16),
          z: plazaZ[i] - 8,
          baseSize: 56 + rand() * 14,
          height: 158 + rand() * 46,
          styleIdx: (i + 1) % 4,
          tiers: 3,
          emissive: 0.78,
        });
      } else {
        buildSkyscraper({
          x: side * (122 + rand() * 18),
          z: plazaZ[i] - 6,
          w: 30 + rand() * 14,
          d: 28 + rand() * 12,
          h: 144 + rand() * 76,
          styleIdx: Math.floor(rand() * 4),
          emissive: 0.80,
          slopedTop: true,
        });
      }
    }
  }

  // --- Battle-Damaged Shattered Skyscrapers near the Kaiju Intersection ---
  function buildDamagedSkyscraper({ x, z, w, d, h, styleIdx, isGhidorahPerch = false }) {
    const dGroup = new THREE.Group();
    dGroup.position.set(x, 0, z);

    const facadeMat = getFacadeMaterial(styleIdx, Math.max(w, d), h, 0.72);
    const bodyMats = [facadeMat, facadeMat, darkConcreteMat, darkConcreteMat, facadeMat, facadeMat];

    const baseH = h * 0.82;
    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(w, baseH, d), bodyMats);
    baseMesh.position.y = baseH * 0.5;
    baseMesh.receiveShadow = true;
    dGroup.add(baseMesh);

    const shardSpecs = [
      { ox: -w * 0.25, oz: -d * 0.25, sw: w * 0.48, sd: d * 0.46, sh: h * 0.28, rx: 0.08, rz: -0.06 },
      { ox: w * 0.24, oz: d * 0.22, sw: w * 0.44, sd: d * 0.48, sh: h * 0.22, rx: -0.07, rz: 0.09 },
      { ox: -w * 0.2, oz: d * 0.25, sw: w * 0.36, sd: d * 0.36, sh: h * 0.16, rx: 0.14, rz: 0.12 },
    ];
    for (const s of shardSpecs) {
      const shard = new THREE.Mesh(new THREE.BoxGeometry(s.sw, s.sh, s.sd), bodyMats);
      shard.position.set(s.ox, baseH + s.sh * 0.36, s.oz);
      shard.rotation.set(s.rx, 0, s.rz);
      dGroup.add(shard);
    }

    const slab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 1.35, d * 0.68), darkConcreteMat);
    slab.position.set(isGhidorahPerch ? 0 : w * 0.08, baseH + (isGhidorahPerch ? 3.2 : 2.2), 0);
    slab.rotation.set(isGhidorahPerch ? 0.18 : 0.28, 0.22, isGhidorahPerch ? -0.14 : -0.24);
    dGroup.add(slab);

    const girderCount = isGhidorahPerch ? 14 : 10;
    for (let i = 0; i < girderCount; i++) {
      const gh = 4.5 + rand() * 8.5;
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.42, gh, 0.42), girderMat);
      g.position.set((rand() - 0.5) * w * 0.78, baseH + gh * 0.42, (rand() - 0.5) * d * 0.78);
      g.rotation.set((rand() - 0.5) * 0.7, rand() * Math.PI, (rand() - 0.5) * 0.7);
      dGroup.add(g);
    }

    const fireMat = new THREE.MeshStandardMaterial({
      color: 0xff5a12,
      emissive: 0xff480a,
      emissiveIntensity: isGhidorahPerch ? 3.4 : 2.8,
      roughness: 0.4,
    });
    fireCoreMats.push({ mat: fireMat, base: fireMat.emissiveIntensity, phase: rand() * Math.PI * 2 });

    const fireCore = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 4.2, d * 0.56), fireMat);
    fireCore.position.set(0, baseH + 1.0, 0);
    dGroup.add(fireCore);

    const breachY = baseH * (0.45 + rand() * 0.25);
    const breach = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 4.8, d * 0.52), fireMat);
    breach.position.set(x < 0 ? w * 0.28 : -w * 0.28, breachY, d * 0.24);
    dGroup.add(breach);

    group.add(dGroup);

    // Record exact world coordinates for vfx.js fire & smoke plumes
    burningSites.push(new THREE.Vector3(x, baseH + 2.8, z));
    if (isGhidorahPerch || h >= 76) {
      burningSites.push(new THREE.Vector3(x + (x < 0 ? w * 0.35 : -w * 0.35), breachY + 1.2, z + d * 0.3));
    }
  }

  const damagedSpecs = [
    { x: -48, z: -78, w: 18, d: 18, h: 66, styleIdx: 0 },
    { x: -52, z: -108, w: 20, d: 20, h: 58, styleIdx: 1 },
    { x: 52, z: -82, w: 20, d: 18, h: 72, styleIdx: 2 },
    { x: 46, z: -118, w: 22, d: 20, h: 80, styleIdx: 3 },
    // Smashed lower skyscraper stub ~38m tall directly beneath King Ghidorah's talons!
    { x: 28, z: -104, w: 18, d: 18, h: 38, styleIdx: 1, isGhidorahPerch: true },
    { x: -42, z: -52, w: 16, d: 16, h: 48, styleIdx: 2 },
  ];
  for (const ds of damagedSpecs) buildDamagedSkyscraper(ds);

  // 2 street-level burning debris sites in outer battle intersection (total 10 burningSites)
  burningSites.push(new THREE.Vector3(-28, 1.4, -56));
  burningSites.push(new THREE.Vector3(34, 1.4, -62));

  // --- Background Colossal Tyrell Corporation Pyramidal Megastructures (140m–260m) ---
  buildTyrellMegastructure({ x: -86, z: -206, baseSize: 94, height: 248, styleIdx: 1, tiers: 4, emissive: 0.78 });
  buildTyrellMegastructure({ x: 8, z: -242, baseSize: 108, height: 260, styleIdx: 3, tiers: 4, emissive: 0.75 });
  buildTyrellMegastructure({ x: 100, z: -202, baseSize: 88, height: 234, styleIdx: 1, tiers: 4, emissive: 0.78 });
  buildTyrellMegastructure({ x: -158, z: -182, baseSize: 74, height: 196, styleIdx: 3, tiers: 3, emissive: 0.74 });
  buildTyrellMegastructure({ x: 162, z: -184, baseSize: 72, height: 188, styleIdx: 0, tiers: 3, emissive: 0.74 });

  // Mid-background sloped heavy-industrial monoliths & refinery stacks framing the horizon
  const bgMonoliths = [
    { x: -124, z: -168, w: 30, d: 28, h: 174, s: 3 },
    { x: -48, z: -188, w: 32, d: 28, h: 182, s: 1 },
    { x: -20, z: -208, w: 28, d: 26, h: 164, s: 2 },
    { x: 42, z: -190, w: 32, d: 28, h: 178, s: 1 },
    { x: 66, z: -176, w: 28, d: 26, h: 192, s: 3 },
    { x: 132, z: -168, w: 32, d: 30, h: 176, s: 0 },
    { x: -50, z: -246, w: 38, d: 34, h: 204, s: 3 },
    { x: 58, z: -240, w: 38, d: 34, h: 212, s: 1 },
  ];
  for (const t of bgMonoliths) {
    buildSkyscraper({
      x: t.x,
      z: t.z,
      w: t.w,
      d: t.d,
      h: t.h,
      styleIdx: t.s,
      emissive: 0.76,
      addSpire: true,
      slopedTop: true,
    });
  }

  // 2 Distant Hades-style industrial refinery smokestacks with steel lattice & subtle amber flare
  for (const [rx, rz, rh] of [
    [-148, -225, 168],
    [152, -222, 162],
  ]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 7.6, rh, 10), darkSteelMat);
    stack.position.set(rx, rh * 0.5, rz);
    group.add(stack);

    const flareMat = new THREE.MeshStandardMaterial({
      color: 0xff7a22,
      emissive: 0xff6212,
      emissiveIntensity: 3.4,
      roughness: 0.3,
    });
    fireCoreMats.push({ mat: flareMat, base: 3.4, phase: rand() * Math.PI * 2 });
    const flare = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8.5, 8), flareMat);
    flare.position.set(rx, rh + 3.8, rz);
    group.add(flare);
    addBeacon(rx + 4.2, rh - 6, rz, false);
  }

  // --- Full 360-Degree Southern (+Z) 1982 Blade Runner Skyline (eliminates rear void!) ---
  const southCanyonZ = [54, 78, 104, 132];
  for (const side of [-1, 1]) {
    southCanyonZ.forEach((zPos, i) => {
      // Inner canyon towers continuing smoothly behind the Spinner
      const w = 18 + (i % 2) * 5;
      const d = 19 + ((i + 1) % 2) * 4;
      const h = 76 + i * 16 + rand() * 32;
      buildSkyscraper({
        x: side * (25 + w * 0.5),
        z: zPos,
        w,
        d,
        h,
        styleIdx: (i + (side > 0 ? 2 : 0)) % 4,
        emissive: 0.88,
        addSpire: i >= 1,
        slopedTop: i % 2 === 1,
      });

      // Second deep tier flanking southern megablocks
      buildSkyscraper({
        x: side * (72 + rand() * 14),
        z: zPos + 8,
        w: 28 + rand() * 10,
        d: 26 + rand() * 10,
        h: 118 + rand() * 68,
        styleIdx: (i + 1) % 4,
        emissive: 0.80,
        addSpire: true,
        slopedTop: true,
      });

      // Outer industrial giants
      if (i % 2 === 0) {
        buildTyrellMegastructure({
          x: side * (126 + rand() * 18),
          z: zPos + 14,
          baseSize: 58 + rand() * 14,
          height: 155 + rand() * 48,
          styleIdx: (i + 3) % 4,
          tiers: 3,
          emissive: 0.76,
        });
      }
    });
  }

  // Colossal Southern Tyrell Corporation Sloped Pyramidal Megastructures closing the +Z horizon!
  buildTyrellMegastructure({ x: -78, z: 188, baseSize: 92, height: 238, styleIdx: 1, tiers: 4, emissive: 0.78 });
  buildTyrellMegastructure({ x: 4, z: 214, baseSize: 106, height: 252, styleIdx: 3, tiers: 4, emissive: 0.76 });
  buildTyrellMegastructure({ x: 88, z: 184, baseSize: 88, height: 226, styleIdx: 1, tiers: 4, emissive: 0.78 });
  buildTyrellMegastructure({ x: -150, z: 162, baseSize: 70, height: 188, styleIdx: 0, tiers: 3, emissive: 0.74 });
  buildTyrellMegastructure({ x: 154, z: 166, baseSize: 72, height: 192, styleIdx: 3, tiers: 3, emissive: 0.74 });

  // Southern horizon flanking monoliths + 2 high inter-building steel skybridges across +Z canyon
  const southMonoliths = [
    { x: -38, z: 166, w: 30, d: 28, h: 174, s: 2 },
    { x: 44, z: 168, w: 32, d: 28, h: 182, s: 1 },
    { x: -116, z: 146, w: 28, d: 26, h: 156, s: 3 },
    { x: 118, z: 148, w: 30, d: 28, h: 164, s: 0 },
  ];
  for (const m of southMonoliths) {
    buildSkyscraper({
      x: m.x,
      z: m.z,
      w: m.w,
      d: m.d,
      h: m.h,
      styleIdx: m.s,
      emissive: 0.78,
      addSpire: true,
      slopedTop: true,
    });
  }

  // Two monumental elevated steel truss bridges spanning across the southern (+Z) avenue
  for (const [bz, by] of [
    [68, 28],
    [106, 48],
  ]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(50, 3.2, 6.2), darkSteelMat);
    deck.position.set(0, by, bz);
    group.add(deck);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(50, 0.7, 6.6), girderMat);
    roof.position.set(0, by + 3.6, bz);
    group.add(roof);
    addBeacon(-18, by + 4.4, bz, true);
    addBeacon(18, by + 4.4, bz, true);
  }

  // Southern Hades-style refinery flare stack
  const sStack = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 7.6, 160, 10), darkSteelMat);
  sStack.position.set(-132, 80, 204);
  group.add(sStack);
  const sFlareMat = new THREE.MeshStandardMaterial({
    color: 0xff7a22,
    emissive: 0xff6212,
    emissiveIntensity: 3.2,
    roughness: 0.3,
  });
  fireCoreMats.push({ mat: sFlareMat, base: 3.2, phase: 2.1 });
  const sFlare = new THREE.Mesh(new THREE.ConeGeometry(3.0, 8.0, 8), sFlareMat);
  sFlare.position.set(-132, 163.5, 204);
  group.add(sFlare);
  addBeacon(-128, 154, 204, false);

  // ---------------------------------------------------------------------------
  // 4. WEATHERED VARIED-SCALE 1982 INCANDESCENT SIGNAGE, WALL PROJECTIONS & ARCH GANTRY
  // ---------------------------------------------------------------------------
  const bracketGeo = new THREE.BoxGeometry(1, 0.16, 0.16);

  function addIncandescentSign({ side, z, y, signIdx, width, height, projecting = true, offsetOut = 2.6 }) {
    const spec = textures.neonSigns[signIdx % textures.neonSigns.length];
    const depth = 0.28;
    const signGroup = new THREE.Group();
    const wallX = side * 25.0;

    // Use high-res cropped vertical neon PBR strips from `ad_neon_01.jpg` on vertical slots 0, 1, 2, 4!
    const useLeftStrip = (signIdx === 0 || signIdx === 2) && textures.adNeon01Left;
    const useRightStrip = (signIdx === 1 || signIdx === 4) && textures.adNeon01Right;
    const neonSet = useLeftStrip ? textures.adNeon01Left : useRightStrip ? textures.adNeon01Right : null;

    const emissiveIntensity = neonSet ? 1.25 + rand() * 0.35 : 0.85 + rand() * 0.50;
    const faceMat = neonSet
      ? new THREE.MeshStandardMaterial({
          map: neonSet.map,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: neonSet.emissiveMap,
          emissiveIntensity,
          bumpMap: neonSet.bumpMap,
          bumpScale: 0.16,
          roughnessMap: neonSet.roughnessMap,
          roughness: 0.84,
          metalness: 0.36,
        })
      : new THREE.MeshStandardMaterial({
          map: spec.texture,
          emissive: spec.color.clone(),
          emissiveMap: spec.texture,
          emissiveIntensity,
          roughness: 0.34,
          metalness: 0.18,
        });

    if (projecting) {
      const signX = wallX - side * offsetOut;
      signGroup.position.set(signX, y, z);

      const housing = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), [
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        faceMat,
        faceMat,
      ]);
      signGroup.add(housing);

      const reach = Math.max(0.7, offsetOut - width * 0.45);
      for (const by of [-height * 0.36, 0, height * 0.36]) {
        if (by === 0 && height < 7.0) continue;
        const br = new THREE.Mesh(bracketGeo, girderMat);
        br.scale.x = reach + 0.55;
        br.position.set(side * (width * 0.5 + reach * 0.5 - 0.18), by, 0);
        signGroup.add(br);
      }
    } else {
      const signX = wallX - side * 0.45;
      signGroup.position.set(signX, y, z);
      signGroup.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;

      const housing = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), [
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        faceMat,
        darkSteelMat,
      ]);
      signGroup.add(housing);
    }

    group.add(signGroup);
    animatedNeonSigns.push({
      mat: faceMat,
      baseIntensity: emissiveIntensity,
      phase: rand() * Math.PI * 2,
      speed: 5.0 + rand() * 14.0,
      faulty: rand() < 0.38,
      stutterRate: 2.2 + rand() * 4.5,
    });
  }

  // Extreme scale & depth variety (vertical `ad_neon_01.jpg` strips proportioned ~1:2.65 to prevent stretching!)
  // All strictly outside x = -17..+17!
  const variedSigns = [
    // --- LEFT CANYON ---
    // Tall monumental vertical neon signs (aspect ~ 1:2.65 matching cropped `新東京・九龍` & `電脳・不夜城`)
    { side: -1, z: 16.0, y: 18.5, idx: 0, w: 3.4, h: 9.2, proj: true, out: 3.4 },
    { side: -1, z: -2.0, y: 24.5, idx: 2, w: 3.8, h: 10.2, proj: true, out: 3.6 },
    { side: -1, z: -24.0, y: 29.0, idx: 5, w: 2.1, h: 14.5, proj: true, out: 3.5 },
    // Medium weathered projecting blade signs
    { side: -1, z: 24.5, y: 10.6, idx: 1, w: 2.35, h: 6.2, proj: true, out: 2.9 },
    { side: -1, z: 4.5, y: 12.8, idx: 4, w: 2.55, h: 6.8, proj: true, out: 3.1 },
    { side: -1, z: -21.5, y: 15.2, idx: 3, w: 1.8, h: 6.8, proj: true, out: 3.2 },
    { side: -1, z: -39.0, y: 16.5, idx: 0, w: 3.0, h: 8.0, proj: true, out: 3.4 },
    // Small low rusted storefront horizontal signs tucked near awnings & sidewalks
    { side: -1, z: 22.0, y: 4.4, idx: 8, w: 3.6, h: 1.15, proj: false, out: 0.45 },
    { side: -1, z: 10.5, y: 6.6, idx: 6, w: 4.4, h: 1.35, proj: false, out: 0.45 },
    { side: -1, z: -7.5, y: 4.7, idx: 9, w: 3.4, h: 1.05, proj: false, out: 0.45 },
    { side: -1, z: -19.5, y: 7.2, idx: 7, w: 4.8, h: 1.45, proj: false, out: 0.45 },
    { side: -1, z: 1.0, y: 21.0, idx: 7, w: 5.8, h: 1.75, proj: false, out: 0.45 },

    // --- RIGHT CANYON (keeping walkway deck y=4.8..7.5 and colossal marquee at z=-4 clear!) ---
    // Tall monumental vertical neon signs
    { side: 1, z: 15.0, y: 20.0, idx: 3, w: 1.8, h: 12.2, proj: true, out: 3.1 },
    { side: 1, z: -16.0, y: 25.5, idx: 0, w: 3.7, h: 10.0, proj: true, out: 3.6 },
    { side: 1, z: -41.0, y: 31.0, idx: 2, w: 4.0, h: 10.8, proj: true, out: 3.8 },
    // Medium weathered projecting blade signs
    { side: 1, z: 25.5, y: 12.0, idx: 4, w: 2.35, h: 6.2, proj: true, out: 3.0 },
    { side: 1, z: 3.5, y: 14.2, idx: 1, w: 2.45, h: 6.5, proj: true, out: 3.1 },
    { side: 1, z: -15.0, y: 16.5, idx: 5, w: 1.85, h: 7.2, proj: true, out: 3.2 },
    { side: 1, z: -38.0, y: 17.5, idx: 4, w: 3.1, h: 8.2, proj: true, out: 3.5 },
    // Small low rusted storefront horizontal signs (mounted above walkway awning y >= 8.2, or clear past z < -15)
    { side: 1, z: 21.0, y: 8.4, idx: 9, w: 3.8, h: 1.18, proj: false, out: 0.45 },
    { side: 1, z: 8.0, y: 9.0, idx: 8, w: 4.2, h: 1.28, proj: false, out: 0.45 },
    { side: 1, z: -9.5, y: 8.6, idx: 6, w: 3.9, h: 1.22, proj: false, out: 0.45 },
    { side: 1, z: -21.0, y: 5.0, idx: 7, w: 4.2, h: 1.28, proj: false, out: 0.45 },
    { side: 1, z: -2.0, y: 20.5, idx: 6, w: 5.6, h: 1.7, proj: false, out: 0.45 },
    // Southern (+Z) canyon weathered vertical signs (visible when panning behind Godzilla!)
    { side: -1, z: 52.0, y: 22.0, idx: 0, w: 3.8, h: 10.2, proj: true, out: 3.6 },
    { side: 1, z: 54.0, y: 25.0, idx: 2, w: 3.8, h: 10.2, proj: true, out: 3.6 },
    { side: -1, z: 76.0, y: 18.0, idx: 3, w: 1.85, h: 9.5, proj: true, out: 3.0 },
    { side: 1, z: 78.0, y: 20.0, idx: 4, w: 3.2, h: 8.6, proj: true, out: 3.4 },
    { side: -1, z: 98.0, y: 30.0, idx: 5, w: 2.2, h: 14.5, proj: true, out: 3.4 },
    { side: 1, z: 102.0, y: 28.0, idx: 1, w: 3.7, h: 10.0, proj: true, out: 3.6 },
  ];

  for (const s of variedSigns) {
    addIncandescentSign({
      side: s.side,
      z: s.z,
      y: s.y,
      signIdx: s.idx,
      width: s.w,
      height: s.h,
      projecting: s.proj,
      offsetOut: s.out,
    });
  }

  // --- Monumental Geisha "強力わかもと" CRT Video Billboard (Exact 16:9: 32m x 18m, zero wall clipping!) + Secondary Wall Monitor ---
  const wallProjSpecs = [
    {
      pos: [24.2, 42.0, -33.0],
      size: [32.0, 18.0],
      rotY: -0.44,
      texIdx: 0,
      tint: 0xffd28e,
      brightness: 1.12,
      isPhotoCRT: true,
      backingTowerH: 126,
      backingTowerW: 34,
      backingTowerD: 22,
    },
    {
      pos: [-52.0, 52.0, -56.0],
      size: [18.0, 26.0],
      rotY: 0.42,
      texIdx: 1,
      tint: 0x9ec4dc,
      brightness: 1.05,
      isPhotoCRT: false,
      backingTowerH: 0,
    },
  ];

  for (let i = 0; i < wallProjSpecs.length; i++) {
    const wp = wallProjSpecs[i];
    const pMat = createWallProjectionMaterial(
      textures.holograms[wp.texIdx],
      wp.tint,
      i * 2.17 + 0.4,
      wp.brightness || 1.0,
      Boolean(wp.isPhotoCRT)
    );
    wallProjectionMats.push(pMat);

    const pGroup = new THREE.Group();
    pGroup.position.set(...wp.pos);
    pGroup.rotation.y = wp.rotY;

    // Monumental dark skyscraper tower directly behind the Geisha Video Billboard (zero clipping, true facade mount!)
    if (wp.backingTowerH > 0) {
      const bFacade = getFacadeMaterial(3, wp.backingTowerW, wp.backingTowerH, 0.78);
      const towerBody = new THREE.Mesh(
        new THREE.BoxGeometry(wp.backingTowerW, wp.backingTowerH, wp.backingTowerD),
        [bFacade, bFacade, darkConcreteMat, darkConcreteMat, bFacade, bFacade]
      );
      towerBody.position.set(0, wp.backingTowerH * 0.5 - wp.pos[1], -(wp.backingTowerD * 0.5 + 0.85));
      pGroup.add(towerBody);

      const roofMast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.46, 18, 6), girderMat);
      roofMast.position.set(0, wp.backingTowerH - wp.pos[1] + 9.0, -(wp.backingTowerD * 0.5 + 0.85));
      pGroup.add(roofMast);
      addBeacon(
        wp.pos[0] - Math.sin(wp.rotY) * (wp.backingTowerD * 0.5 + 0.85),
        wp.backingTowerH + 18.5,
        wp.pos[2] - Math.cos(wp.rotY) * (wp.backingTowerD * 0.5 + 0.85),
        false
      );
    }

    // Dark industrial monitor backing frame & heavy steel support bezel
    const backFrame = new THREE.Mesh(
      new THREE.BoxGeometry(wp.size[0] + 1.3, wp.size[1] + 1.3, 0.8),
      darkSteelMat
    );
    backFrame.position.z = -0.45;
    pGroup.add(backFrame);

    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(wp.size[0], wp.size[1]), pMat);
    screenMesh.position.z = 0.08;
    pGroup.add(screenMesh);

    // Top & bottom weather-hood projector visors + steel vertical mullions
    for (const sy of [-1, 1]) {
      const visor = new THREE.Mesh(new THREE.BoxGeometry(wp.size[0] + 1.5, 0.65, 2.2), girderMat);
      visor.position.set(0, sy * (wp.size[1] * 0.5 + 0.55), 0.45);
      pGroup.add(visor);
    }

    group.add(pGroup);
  }

  // --- Giant 16:9 Corporate Skyscraper Sign (`ad_neon_02.jpg`: PAN AM // OFF-WORLD FLIGHTS!) at (-22.8, 50, -35) ---
  let panAmGlowMat = null;
  {
    const panAmGroup = new THREE.Group();
    panAmGroup.position.set(-22.8, 50.0, -35.0);
    panAmGroup.rotation.y = 0.34;

    // Dedicated dark monolithic skyscraper directly behind the 21.6m x 12.15m PAN AM corporate wall sign!
    const panTowerH = 132;
    const panTowerW = 24;
    const panTowerD = 22;
    const panFacade = getFacadeMaterial(1, panTowerW, panTowerH, 0.78);
    const panTower = new THREE.Mesh(
      new THREE.BoxGeometry(panTowerW, panTowerH, panTowerD),
      [panFacade, panFacade, darkConcreteMat, darkConcreteMat, panFacade, panFacade]
    );
    panTower.position.set(0, panTowerH * 0.5 - 50.0, -(panTowerD * 0.5 + 0.85));
    panAmGroup.add(panTower);

    // Rooftop crown mast + blinking aviation beacon on the Pan Am skyscraper
    const panMast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.44, 20, 6), girderMat);
    panMast.position.set(0, panTowerH - 50.0 + 10.0, -(panTowerD * 0.5 + 0.85));
    panAmGroup.add(panMast);
    addBeacon(
      -22.8 - Math.sin(0.34) * (panTowerD * 0.5 + 0.85),
      panTowerH + 20.5,
      -35.0 - Math.cos(0.34) * (panTowerD * 0.5 + 0.85),
      true
    );

    // Heavy steel structural billboard frame (exact 16:9: 21.6m x 12.15m — 100% unobstructed PAN AM globe & OFF-WORLD board!)
    const signW = 21.6;
    const signH = 12.15;
    const signBezel = new THREE.Mesh(new THREE.BoxGeometry(signW + 1.0, signH + 1.0, 0.75), darkSteelMat);
    signBezel.position.z = -0.40;
    panAmGroup.add(signBezel);

    for (const sy of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(signW + 1.2, 0.42, 1.3), girderMat);
      rail.position.set(0, sy * (signH * 0.5 + 0.42), 0.15);
      panAmGroup.add(rail);
    }

    if (textures.adNeon02) {
      panAmGlowMat = new THREE.MeshStandardMaterial({
        map: textures.adNeon02.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: textures.adNeon02.emissiveMap,
        emissiveIntensity: 1.52,
        bumpMap: textures.adNeon02.bumpMap,
        bumpScale: 0.24,
        roughnessMap: textures.adNeon02.roughnessMap,
        roughness: 0.84,
        metalness: 0.42,
      });
      const panAmSign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), panAmGlowMat);
      panAmSign.position.z = 0.06;
      panAmGroup.add(panAmSign);

      // Secondary massive 16:9 `ad_neon_02.jpg` corporate sign on the towering background megastructure!
      const farCorp = new THREE.Group();
      farCorp.position.set(52.0, 74.0, -76.0);
      farCorp.rotation.y = -0.34;
      const farFrame = new THREE.Mesh(new THREE.BoxGeometry(29.0, 16.6, 0.9), darkSteelMat);
      farFrame.position.z = -0.5;
      const farFace = new THREE.Mesh(new THREE.PlaneGeometry(28.0, 15.75), panAmGlowMat);
      farCorp.add(farFrame, farFace);
      group.add(farCorp);
    }

    group.add(panAmGroup);
  }

  // --- Colossal Vertical Neon Marquees (`ad_neon_01.jpg` cropped strips: `新東京・九龍` & `電脳・不夜城`, exact 1:2.66 ratio!) ---
  if (textures.adNeon01Left && textures.adNeon01Right) {
    const marqueeSpecs = [
      // Primary colossal right canyon marquee (`新東京・九龍`)
      { pos: [23.2, 28.0, -4.0], rotY: -0.32, w: 6.2, h: 16.5, em: 1.55, wallDir: 1, set: textures.adNeon01Left },
      // Secondary colossal left canyon marquee (`電脳・不夜城`)
      { pos: [-23.4, 32.0, -14.0], rotY: 0.28, w: 6.0, h: 16.0, em: 1.52, wallDir: -1, set: textures.adNeon01Right },
    ];

    for (const mq of marqueeSpecs) {
      const mGroup = new THREE.Group();
      mGroup.position.set(...mq.pos);
      mGroup.rotation.y = mq.rotY;

      const mFaceMat = new THREE.MeshStandardMaterial({
        map: mq.set.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: mq.set.emissiveMap,
        emissiveIntensity: mq.em,
        bumpMap: mq.set.bumpMap,
        bumpScale: 0.20,
        roughnessMap: mq.set.roughnessMap,
        roughness: 0.82,
        metalness: 0.36,
      });

      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(mq.w, mq.h, 0.72), [
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        mFaceMat,
        darkSteelMat,
      ]);
      mGroup.add(cabinet);

      // Heavy steel marquee top/bottom cornice caps & mounting struts back to skyscraper corner
      for (const sy of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(mq.w + 0.45, 0.45, 1.05), girderMat);
        cap.position.set(0, sy * (mq.h * 0.5 + 0.22), 0.08);
        mGroup.add(cap);
      }
      for (let by = -mq.h * 0.42; by <= mq.h * 0.43; by += mq.h * 0.28) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.24), girderMat);
        strut.position.set(mq.wallDir * (mq.w * 0.5 + 1.0), by, -0.25);
        mGroup.add(strut);
      }

      // Subtle atmospheric neon halation glow layer hovering just off marquee face
      const haloMat = new THREE.MeshBasicMaterial({
        map: mq.set.emissiveMap,
        color: 0xffffff,
        transparent: true,
        opacity: 0.20,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloPlane = new THREE.Mesh(new THREE.PlaneGeometry(mq.w * 1.06, mq.h * 1.02), haloMat);
      haloPlane.position.z = 0.44;
      mGroup.add(haloPlane);

      group.add(mGroup);
      animatedNeonSigns.push({
        mat: mFaceMat,
        baseIntensity: mq.em,
        phase: rand() * Math.PI * 2,
        speed: 4.5 + rand() * 3.0,
        faulty: false,
        stutterRate: 1.5,
      });
    }

    // Full 16:9 `ad_neon_01.jpg` hero industrial neon sign (red gear emblem + both kanji strips) on left canyon wall!
    if (textures.adNeon01Full) {
      const heroNeonGroup = new THREE.Group();
      heroNeonGroup.position.set(-24.2, 24.5, 4.0);
      heroNeonGroup.rotation.y = Math.PI / 2;
      const heroW = 16.0;
      const heroH = 9.0;
      const heroMat = new THREE.MeshStandardMaterial({
        map: textures.adNeon01Full.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: textures.adNeon01Full.emissiveMap,
        emissiveIntensity: 1.48,
        bumpMap: textures.adNeon01Full.bumpMap,
        bumpScale: 0.22,
        roughnessMap: textures.adNeon01Full.roughnessMap,
        roughness: 0.84,
        metalness: 0.38,
      });
      const heroBox = new THREE.Mesh(new THREE.BoxGeometry(heroW, heroH, 0.6), [
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        heroMat,
        darkSteelMat,
      ]);
      heroNeonGroup.add(heroBox);
      animatedNeonSigns.push({
        mat: heroMat,
        baseIntensity: 1.48,
        phase: 1.4,
        speed: 7.2,
        faulty: false,
        stutterRate: 3.5,
      });
      group.add(heroNeonGroup);
    }

    // --- Shanghai Heritage Nightscape Architecture, Vertical Chinese Neon & Rainy Covered Arcades ---
    if (textures.shanghaiFacade) {
      const shHeritageMat = new THREE.MeshStandardMaterial({
        color: 0xc4ccd6,
        map: textures.shanghaiFacade.map,
        emissive: new THREE.Color(0xffe0b0),
        emissiveMap: textures.shanghaiFacade.emissiveMap,
        emissiveIntensity: 1.42,
        bumpMap: textures.shanghaiFacade.bumpMap,
        bumpScale: 0.32,
        roughnessMap: textures.shanghaiFacade.roughnessMap,
        roughness: 0.74,
        metalness: 0.26,
        envMapIntensity: 1.05,
      });

      // Midground classic Shanghai arched heritage commercial podiums tucked cleanly into the lower-mid canyon walls!
      const heritageSpecs = [
        { side: -1, z: 16.0, y: 12.2, w: 18.0, h: 19.0 },
        { side: 1, z: 14.0, y: 14.5, w: 18.0, h: 18.0 },
        { side: -1, z: -14.0, y: 13.0, w: 20.0, h: 20.0 },
        { side: 1, z: -22.0, y: 13.0, w: 20.0, h: 20.0 },
      ];
      for (const hs of heritageSpecs) {
        const hGroup = new THREE.Group();
        hGroup.position.set(hs.side * 24.45, hs.y, hs.z);
        hGroup.rotation.y = hs.side < 0 ? Math.PI / 2 : -Math.PI / 2;
        const panel = new THREE.Mesh(new THREE.BoxGeometry(hs.w, hs.h, 0.55), [
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          shHeritageMat,
          darkSteelMat,
        ]);
        hGroup.add(panel);
        // Classic architectural stone cornice molding capping each Shanghai heritage bay
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(hs.w + 0.8, 0.55, 1.15), girderMat);
        cornice.position.set(0, hs.h * 0.5 + 0.25, 0.15);
        hGroup.add(cornice);
        group.add(hGroup);
      }
    }

    // Rain-slicked Shanghai cyberpunk covered arcade storefronts along lower street level (`shanghai_03.jpg`)
    if (textures.shanghaiArcade) {
      const shArcadeMat = new THREE.MeshStandardMaterial({
        color: 0xbac4ce,
        map: textures.shanghaiArcade.map,
        emissive: new THREE.Color(0xffe6c4),
        emissiveMap: textures.shanghaiArcade.emissiveMap,
        emissiveIntensity: 1.15,
        bumpMap: textures.shanghaiArcade.bumpMap,
        bumpScale: 0.22,
        roughnessMap: textures.shanghaiArcade.roughnessMap,
        roughness: 0.68,
        metalness: 0.30,
      });
      const arcadeSpecs = [
        { side: -1, z: 26.0, y: 2.8, w: 12.0, h: 5.2 },
        { side: -1, z: -4.0, y: 2.8, w: 12.0, h: 5.2 },
        { side: 1, z: -24.0, y: 2.8, w: 12.0, h: 5.2 },
      ];
      for (const ar of arcadeSpecs) {
        const aMesh = new THREE.Mesh(new THREE.PlaneGeometry(ar.w, ar.h), shArcadeMat);
        aMesh.position.set(ar.side * 24.35, ar.y, ar.z);
        aMesh.rotation.y = ar.side < 0 ? Math.PI / 2 : -Math.PI / 2;
        group.add(aMesh);
      }
    }

    // Glowing Shanghai vertical neon signs (`上海时装商店` / `江蘇陽光集團公司` from `shanghai_02.jpg` & `shanghai_01.jpg`)
    if (textures.shanghaiSignA && textures.shanghaiSignB) {
      const shSigns = [
        { side: -1, z: 9.5, y: 17.5, w: 3.5, h: 9.2, out: 3.3, set: textures.shanghaiSignA },
        { side: 1, z: 10.5, y: 19.5, w: 3.6, h: 9.4, out: 3.4, set: textures.shanghaiSignB },
        { side: -1, z: -12.0, y: 22.0, w: 3.8, h: 10.0, out: 3.5, set: textures.shanghaiSignB },
        { side: 1, z: -28.0, y: 23.0, w: 3.8, h: 10.0, out: 3.5, set: textures.shanghaiSignA },
      ];
      for (const ss of shSigns) {
        const sg = new THREE.Group();
        sg.position.set(ss.side * (25.0 - ss.out), ss.y, ss.z);
        const sMat = new THREE.MeshStandardMaterial({
          map: ss.set.map,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: ss.set.emissiveMap,
          emissiveIntensity: 1.58,
          bumpMap: ss.set.bumpMap,
          bumpScale: 0.18,
          roughnessMap: ss.set.roughnessMap,
          roughness: 0.74,
          metalness: 0.34,
        });
        const box = new THREE.Mesh(new THREE.BoxGeometry(ss.w, ss.h, 0.44), [
          rustSteelMat,
          rustSteelMat,
          rustSteelMat,
          rustSteelMat,
          sMat,
          sMat,
        ]);
        sg.add(box);
        animatedNeonSigns.push({
          mat: sMat,
          baseIntensity: 1.58,
          phase: ss.z * 0.25,
          speed: 7.5,
          faulty: false,
          stutterRate: 2.8,
        });
        group.add(sg);
      }
    }
  }

  // --- Industrial Overhead Steel Street-Arch Gantry near z = +13, y = 13.5 ---
  // Frames the upper foreground cleanly while keeping the kaiju view wide open beneath (y = 0..12.6)!
  {
    const gz = 13.0;
    const yBot = 12.8;
    const yTop = 14.35;
    const xSpan = 24.8;

    // Heavy upper & lower twin steel truss chords (front & back of box-truss gantry)
    for (const oz of [-0.65, 0.65]) {
      addSteelBeam(new THREE.Vector3(-xSpan, yBot, gz + oz), new THREE.Vector3(xSpan, yBot, gz + oz), 0.24, 0.24);
      addSteelBeam(new THREE.Vector3(-xSpan, yTop, gz + oz), new THREE.Vector3(xSpan, yTop, gz + oz), 0.26, 0.26);
    }

    // Diagonal steel web bracing across the 49.6m arch gantry
    const segCount = 16;
    const segW = (xSpan * 2) / segCount;
    for (let i = 0; i < segCount; i++) {
      const x0 = -xSpan + i * segW;
      const x1 = x0 + segW;
      for (const oz of [-0.65, 0.65]) {
        addSteelBeam(new THREE.Vector3(x0, yBot, gz + oz), new THREE.Vector3(x0, yTop, gz + oz), 0.14, 0.14);
        if (i % 2 === 0) {
          addSteelBeam(new THREE.Vector3(x0, yBot, gz + oz), new THREE.Vector3(x1, yTop, gz + oz), 0.14, 0.14);
        } else {
          addSteelBeam(new THREE.Vector3(x0, yTop, gz + oz), new THREE.Vector3(x1, yBot, gz + oz), 0.14, 0.14);
        }
      }
      // Cross ties connecting front & rear truss faces
      addSteelBeam(new THREE.Vector3(x0, yBot, gz - 0.65), new THREE.Vector3(x0, yBot, gz + 0.65), 0.14, 0.14);
      addSteelBeam(new THREE.Vector3(x0, yTop, gz - 0.65), new THREE.Vector3(x0, yTop, gz + 0.65), 0.14, 0.14);
    }

    // Angled knee-brace haunches bolted into left & right canyon facades (strictly outside |x| <= 19!)
    for (const side of [-1, 1]) {
      const wx = side * 24.6;
      const ix = side * 19.6;
      addSteelBeam(new THREE.Vector3(wx, 8.6, gz - 0.6), new THREE.Vector3(ix, yBot, gz - 0.6), 0.28, 0.28);
      addSteelBeam(new THREE.Vector3(wx, 8.6, gz + 0.6), new THREE.Vector3(ix, yBot, gz + 0.6), 0.28, 0.28);
      // Side vertical steel wall anchor columns
      addSteelBeam(new THREE.Vector3(wx, 5.6, gz - 0.6), new THREE.Vector3(wx, yTop + 1.2, gz - 0.6), 0.34, 0.34);
      addSteelBeam(new THREE.Vector3(wx, 5.6, gz + 0.6), new THREE.Vector3(wx, yTop + 1.2, gz + 0.6), 0.34, 0.34);
    }

    // Weathered amber & warm-white incandescent bulb signage mounted along the upper gantry face
    const gantrySignSpecs = [
      { x: -11.5, idx: 6, w: 7.4, h: 1.75 },
      { x: 0.4, idx: 9, w: 8.6, h: 1.85 },
      { x: 11.8, idx: 8, w: 6.8, h: 1.65 },
    ];
    for (const gs of gantrySignSpecs) {
      const spec = textures.neonSigns[gs.idx];
      const emInt = 0.95 + rand() * 0.28;
      const fMat = new THREE.MeshStandardMaterial({
        map: spec.texture,
        emissive: spec.color.clone(),
        emissiveMap: spec.texture,
        emissiveIntensity: emInt,
        roughness: 0.35,
        metalness: 0.18,
      });
      const signMesh = new THREE.Mesh(new THREE.BoxGeometry(gs.w, gs.h, 0.26), [
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        rustSteelMat,
        fMat,
        fMat,
      ]);
      signMesh.position.set(gs.x, 13.75, gz + 0.84);
      group.add(signMesh);
      animatedNeonSigns.push({
        mat: fMat,
        baseIntensity: emInt,
        phase: rand() * Math.PI * 2,
        speed: 7.0 + rand() * 10.0,
        faulty: rand() < 0.35,
        stutterRate: 3.1,
      });
    }

    // Industrial sodium downlight pods under outer gantry wings
    const podBulbGeo = new THREE.BoxGeometry(1.4, 0.16, 0.36);
    for (const lx of [-17.5, -9.0, 9.0, 17.5]) {
      const pod = new THREE.Mesh(podBulbGeo, catwalkGlowMat);
      pod.position.set(lx, yBot - 0.12, gz);
      group.add(pod);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. ELEVATED CYBERPUNK WALKWAY (RIGHT SIDE) + ACCESSIBLE RAMP (API PRESERVED)
  // ---------------------------------------------------------------------------
  const walkwayGroup = new THREE.Group();
  const walkY = 4.8;
  const walkXMin = 13.5;
  const walkXMax = 21.5;
  const walkW = walkXMax - walkXMin; // 8.0m
  const walkCenterX = (walkXMin + walkXMax) * 0.5; // 17.5
  const walkZMin = -14.0;
  const walkZMax = 24.0;
  const walkLen = walkZMax - walkZMin; // 38.0m
  const walkCenterZ = (walkZMin + walkZMax) * 0.5; // 5.0

  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(walkW, 0.28, walkLen), darkSteelMat);
  deckMesh.position.set(walkCenterX, walkY - 0.14, walkCenterZ);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  walkwayGroup.add(deckMesh);

  const hazardLip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, walkLen), hazardYellowMat);
  hazardLip.position.set(walkXMin + 0.08, walkY - 0.14, walkCenterZ);
  walkwayGroup.add(hazardLip);

  for (const gx of [walkXMin + 0.55, walkXMax - 0.55]) {
    const girder = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, walkLen), girderMat);
    girder.position.set(gx, walkY - 0.52, walkCenterZ);
    walkwayGroup.add(girder);
  }

  const pillarZCoords = [-13.0, -5.5, 2.0, 9.5, 17.0, 23.6];
  const pillarGeo = new THREE.BoxGeometry(0.5, walkY - 0.3, 0.5);
  const crossBeamGeo = new THREE.BoxGeometry(walkW - 0.4, 0.42, 0.38);
  for (const pz of pillarZCoords) {
    for (const px of [walkXMin + 0.55, walkXMax - 0.55]) {
      const pil = new THREE.Mesh(pillarGeo, girderMat);
      pil.position.set(px, (walkY - 0.3) * 0.5, pz);
      pil.castShadow = true;
      walkwayGroup.add(pil);
    }
    const cross = new THREE.Mesh(crossBeamGeo, girderMat);
    cross.position.set(walkCenterX, walkY - 0.55, pz);
    walkwayGroup.add(cross);
  }

  for (const bz of [-8, 12]) {
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.28, 4.4), darkSteelMat);
    bridge.position.set(23.3, walkY - 0.14, bz);
    walkwayGroup.add(bridge);
  }

  const topRailGeo = new THREE.BoxGeometry(0.08, 0.08, walkLen);
  const midRailGeo = new THREE.BoxGeometry(0.06, 0.06, walkLen);
  const kickGeo = new THREE.BoxGeometry(0.06, 0.18, walkLen);
  for (const ry of [walkY + 1.08, walkY + 0.58]) {
    const rail = new THREE.Mesh(ry > walkY + 0.8 ? topRailGeo : midRailGeo, darkSteelMat);
    rail.position.set(walkXMin + 0.12, ry, walkCenterZ);
    walkwayGroup.add(rail);
  }
  const kickplate = new THREE.Mesh(kickGeo, hazardYellowMat);
  kickplate.position.set(walkXMin + 0.12, walkY + 0.09, walkCenterZ);
  walkwayGroup.add(kickplate);

  const postGeo = new THREE.BoxGeometry(0.08, 1.12, 0.08);
  for (let pz = walkZMin; pz <= walkZMax; pz += 2.375) {
    const post = new THREE.Mesh(postGeo, girderMat);
    post.position.set(walkXMin + 0.12, walkY + 0.56, pz);
    walkwayGroup.add(post);
  }
  for (const ry of [walkY + 1.08, walkY + 0.58]) {
    const endRail = new THREE.Mesh(new THREE.BoxGeometry(walkW, 0.08, 0.08), darkSteelMat);
    endRail.position.set(walkCenterX, ry, walkZMin + 0.1);
    walkwayGroup.add(endRail);
  }

  const rampXMin = 14.0;
  const rampXMax = 19.5;
  const rampW = rampXMax - rampXMin;
  const rampCenterX = (rampXMin + rampXMax) * 0.5;
  const rampDz = 8.0;
  const rampDy = walkY - 0.25;
  const rampLen = Math.hypot(rampDz, rampDy);
  const rampPitch = Math.atan2(rampDy, rampDz);

  const rampGroup = new THREE.Group();
  rampGroup.position.set(rampCenterX, (walkY + 0.25) * 0.5, 28.0);
  rampGroup.rotation.x = rampPitch;

  const rampDeck = new THREE.Mesh(new THREE.BoxGeometry(rampW, 0.26, rampLen), darkSteelMat);
  rampDeck.position.y = -0.13;
  rampDeck.receiveShadow = true;
  rampGroup.add(rampDeck);

  for (const rx of [-rampW * 0.5 + 0.1, rampW * 0.5 - 0.1]) {
    const rTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, rampLen), darkSteelMat);
    rTop.position.set(rx, 1.05, 0);
    rampGroup.add(rTop);
    const rMid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, rampLen), darkSteelMat);
    rMid.position.set(rx, 0.55, 0);
    rampGroup.add(rMid);
    for (let rz = -rampLen * 0.45; rz <= rampLen * 0.46; rz += rampLen * 0.225) {
      const rp = new THREE.Mesh(postGeo, girderMat);
      rp.position.set(rx, 0.52, rz);
      rampGroup.add(rp);
    }
  }
  walkwayGroup.add(rampGroup);

  for (const rx of [rampXMin + 0.35, rampXMax - 0.35]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.5, 0.32), girderMat);
    strut.position.set(rx, 1.25, 28.0);
    walkwayGroup.add(strut);
  }

  // Overhead warm incandescent sodium cage lamps along walkway
  const cageBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffc670,
    emissive: 0xff9b2c,
    emissiveIntensity: 3.1,
    roughness: 0.22,
  });
  const stanchionGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.8, 6);
  const armGeo = new THREE.BoxGeometry(1.1, 0.08, 0.08);
  const bulbGeo = new THREE.CylinderGeometry(0.14, 0.12, 0.34, 8);
  const shadeGeo = new THREE.ConeGeometry(0.32, 0.22, 8, 1, true);

  for (const lz of [-10, -2, 6, 14, 22]) {
    const stan = new THREE.Mesh(stanchionGeo, girderMat);
    stan.position.set(walkXMax - 0.35, walkY + 1.4, lz);
    walkwayGroup.add(stan);

    const arm = new THREE.Mesh(armGeo, girderMat);
    arm.position.set(walkXMax - 0.85, walkY + 2.75, lz);
    walkwayGroup.add(arm);

    const shade = new THREE.Mesh(shadeGeo, darkSteelMat);
    shade.position.set(walkXMax - 1.32, walkY + 2.66, lz);
    walkwayGroup.add(shade);

    const bulb = new THREE.Mesh(bulbGeo, cageBulbMat);
    bulb.position.set(walkXMax - 1.32, walkY + 2.48, lz);
    walkwayGroup.add(bulb);
  }

  // Accent Light #1 of 4: Warm tungsten-amber walkway sodium glow
  const walkwayLight = new THREE.PointLight(0xff9a34, 22, 24, 1.65);
  walkwayLight.position.set(18.5, walkY + 2.3, 6.0);
  walkwayGroup.add(walkwayLight);

  group.add(walkwayGroup);

  // ---------------------------------------------------------------------------
  // 6. DENSE FOREGROUND HEAVY-INDUSTRIAL SILHOUETTE DETAIL
  //    (Ventilation Ducts, Fire-Escapes, High Skybridges, Shutters, Vents, 34+ Cables)
  // ---------------------------------------------------------------------------
  const dummy = new THREE.Object3D();

  // --- 6A. Instanced AC Units (112 units) ---
  const acCount = 112;
  const acBodyGeo = new THREE.BoxGeometry(0.85, 0.72, 1.18);
  const acFanGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.1, 10);
  acFanGeo.rotateZ(Math.PI / 2);

  const acBodyInst = new THREE.InstancedMesh(acBodyGeo, darkSteelMat, acCount);
  const acFanInst = new THREE.InstancedMesh(acFanGeo, cableMat, acCount);

  let acIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < acCount / 2; i++) {
      const z = 34 - (i / (acCount / 2)) * 74 + (rand() - 0.5) * 1.4;
      const y = 3.8 + Math.floor(rand() * 10) * 3.1 + (rand() - 0.5) * 0.4;
      const safeY = side === 1 && y < 7.6 && z > -15 && z < 25 ? y + 4.8 : y;
      const x = side * 24.55;

      dummy.position.set(x, safeY, z);
      dummy.rotation.set(0, 0, (rand() - 0.5) * 0.06);
      const sc = 0.85 + rand() * 0.45;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      acBodyInst.setMatrixAt(acIdx, dummy.matrix);

      dummy.position.set(x - side * (0.43 * sc), safeY, z + 0.12 * sc);
      dummy.updateMatrix();
      acFanInst.setMatrixAt(acIdx, dummy.matrix);
      acIdx++;
    }
  }
  acBodyInst.instanceMatrix.needsUpdate = true;
  acFanInst.instanceMatrix.needsUpdate = true;
  group.add(acBodyInst, acFanInst);

  // --- 6B. Ground-Level Dark Corrugated Storefront Shutters & Rusted Exhaust Vents (Instanced) ---
  const shutterCoords = [];
  for (const side of [-1, 1]) {
    for (let z = 34; z >= -34; z -= 4.8) {
      // Skip right sidewalk where walkway connector bridges sit tightly if needed, shutters flush at wall x=±24.82
      shutterCoords.push([side, z]);
    }
  }
  const shutterGeo = new THREE.BoxGeometry(0.32, 3.65, 3.85);
  const shutterLintelGeo = new THREE.BoxGeometry(0.54, 0.36, 4.15);
  const shutterInst = new THREE.InstancedMesh(shutterGeo, shutterMat, shutterCoords.length);
  const shutterLintelInst = new THREE.InstancedMesh(shutterLintelGeo, rustSteelMat, shutterCoords.length);

  shutterCoords.forEach(([side, z], i) => {
    const wx = side * 24.84;
    // Slight random ajar height on a few shutters for lived-in decay
    const ajar = rand() < 0.25 ? 0.55 + rand() * 0.65 : 0;
    dummy.position.set(wx, 2.05 + ajar * 0.4, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1 - ajar * 0.2, 1);
    dummy.updateMatrix();
    shutterInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(wx - side * 0.1, 4.02, z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    shutterLintelInst.setMatrixAt(i, dummy.matrix);
  });
  shutterInst.instanceMatrix.needsUpdate = true;
  shutterLintelInst.instanceMatrix.needsUpdate = true;
  group.add(shutterInst, shutterLintelInst);

  // Rusted street & mid-wall exhaust vent louvers (Instanced)
  const ventCoords = [];
  for (const side of [-1, 1]) {
    for (let z = 32; z >= -36; z -= 6.5) {
      ventCoords.push([side * 24.6, 1.5 + rand() * 1.4, z]);
      ventCoords.push([side * 24.6, 8.8 + rand() * 9.0, z + 2.2]);
    }
  }
  const ventGeo = new THREE.BoxGeometry(0.65, 1.05, 1.35);
  const exhaustVentInst = new THREE.InstancedMesh(ventGeo, rustSteelMat, ventCoords.length);
  ventCoords.forEach(([vx, vy, vz], i) => {
    dummy.position.set(vx, vy, vz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.85 + rand() * 0.35, 0.85 + rand() * 0.35, 0.85 + rand() * 0.45);
    dummy.updateMatrix();
    exhaustVentInst.setMatrixAt(i, dummy.matrix);
  });
  exhaustVentInst.instanceMatrix.needsUpdate = true;
  group.add(exhaustVentInst);

  // --- 6C. Thick Vertical & Horizontal Cylindrical Ventilation Ducts with Ribbed Collars ---
  const flangeTransforms = [];
  for (const side of [-1, 1]) {
    // Thick vertical ventilation ducts running up canyon building faces
    for (const pz of [28, 19, 8, -3, -14, -25, -34]) {
      const pipeH = 38 + rand() * 34;
      const r = 0.36 + rand() * 0.28;
      const px = side * (24.45 - r * 0.45);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, pipeH, 10), rustSteelMat);
      pipe.position.set(px, pipeH * 0.5 + 1.0, pz);
      group.add(pipe);

      for (let fy = 4.0; fy < pipeH; fy += 5.5) {
        flangeTransforms.push({ x: px, y: fy, z: pz, r: r * 1.18, horiz: false });
      }
    }

    // Horizontal cylindrical ventilation ducts running along lower & upper wall faces
    for (const [hy, zStart, zEnd, r] of [
      [6.8, 30, -32, 0.44],
      [15.4, 26, -34, 0.54],
      [25.2, 18, -36, 0.62],
    ]) {
      // Keep right side clear of walkway headroom at y=6.8 -> lift slightly to y=7.9 on right
      const safeY = side === 1 && hy < 8.0 ? 7.9 : hy;
      const len = Math.abs(zStart - zEnd);
      const midZ = (zStart + zEnd) * 0.5;
      const hx = side * (24.3 - r * 0.5);
      const hPipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), darkSteelMat);
      hPipe.rotation.x = Math.PI / 2;
      hPipe.position.set(hx, safeY, midZ);
      group.add(hPipe);

      for (let fz = zEnd + 3; fz < zStart - 2; fz += 7.0) {
        flangeTransforms.push({ x: hx, y: safeY, z: fz, r: r * 1.18, horiz: true });
      }
    }
  }

  const flangeGeo = new THREE.CylinderGeometry(1, 1, 0.22, 10);
  const ductFlangeInst = new THREE.InstancedMesh(flangeGeo, girderMat, flangeTransforms.length);
  flangeTransforms.forEach((f, i) => {
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(f.horiz ? Math.PI / 2 : 0, 0, 0);
    dummy.scale.set(f.r, 1, f.r);
    dummy.updateMatrix();
    ductFlangeInst.setMatrixAt(i, dummy.matrix);
  });
  ductFlangeInst.instanceMatrix.needsUpdate = true;
  group.add(ductFlangeInst);

  // --- 6D. External Zigzag Metal Fire-Escape Staircases protruding off foreground walls (|x| = 21.8..24.9) ---
  function addFireEscape(side, zCenter, baseY, floors) {
    const wallX = side * 24.9;
    const outX = side * 22.3; // Protrudes 2.6m off wall; strictly outside x = -17..+17!
    const midX = (wallX + outX) * 0.5;
    const balconyW = Math.abs(wallX - outX);
    const balconyLen = 6.2;
    const floorStep = 3.8;

    for (let f = 0; f < floors; f++) {
      const y = baseY + f * floorStep;
      // Grated steel balcony landing
      addSteelPlate(midX, y, zCenter, balconyW, 0.14, balconyLen);

      // Diagonal under-bracket supports bolting balcony to facade
      for (const bz of [zCenter - balconyLen * 0.42, zCenter + balconyLen * 0.42]) {
        addSteelBeam(new THREE.Vector3(wallX, y - 1.35, bz), new THREE.Vector3(outX, y - 0.08, bz), 0.11, 0.11);
      }

      // Outer & side safety railings
      const railY = y + 1.02;
      addSteelBeam(
        new THREE.Vector3(outX, railY, zCenter - balconyLen * 0.5),
        new THREE.Vector3(outX, railY, zCenter + balconyLen * 0.5),
        0.07,
        0.07
      );
      addSteelBeam(
        new THREE.Vector3(outX, y + 0.52, zCenter - balconyLen * 0.5),
        new THREE.Vector3(outX, y + 0.52, zCenter + balconyLen * 0.5),
        0.05,
        0.05
      );
      for (let pz = -balconyLen * 0.5; pz <= balconyLen * 0.5 + 0.01; pz += balconyLen * 0.25) {
        addSteelBeam(new THREE.Vector3(outX, y, zCenter + pz), new THREE.Vector3(outX, railY, zCenter + pz), 0.06, 0.06);
      }

      // Alternating zigzag external metal stair flight ascending to next floor!
      if (f < floors - 1) {
        const dir = f % 2 === 0 ? 1 : -1;
        const zStart = zCenter - dir * (balconyLen * 0.36);
        const zEnd = zCenter + dir * (balconyLen * 0.36);
        const sx1 = outX + side * 0.35;
        const sx2 = outX + side * 1.25;
        // Twin diagonal stair stringers + handrail
        addSteelBeam(new THREE.Vector3(sx1, y + 0.08, zStart), new THREE.Vector3(sx1, y + floorStep + 0.08, zEnd), 0.14, 0.08);
        addSteelBeam(new THREE.Vector3(sx2, y + 0.08, zStart), new THREE.Vector3(sx2, y + floorStep + 0.08, zEnd), 0.14, 0.08);
        addSteelBeam(new THREE.Vector3(sx1, y + 1.05, zStart), new THREE.Vector3(sx1, y + floorStep + 1.05, zEnd), 0.06, 0.06);
        // Stair treads
        const steps = 6;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          addSteelPlate((sx1 + sx2) * 0.5, y + t * floorStep, THREE.MathUtils.lerp(zStart, zEnd, t), 0.9, 0.07, 0.34);
        }
      }
    }
  }

  addFireEscape(-1, 20.5, 6.4, 5);
  addFireEscape(-1, -8.5, 7.2, 6);
  addFireEscape(-1, -28.0, 9.0, 5);
  addFireEscape(1, 19.5, 9.4, 5); // Above right walkway!
  addFireEscape(1, -10.5, 9.8, 6);
  addFireEscape(1, -29.0, 8.6, 5);

  // --- 6E. Inter-Building High Skybridges (y = 32..48, framing upper edges & side alleys, clear of Kaiju!) ---
  function addSkybridge(pStart, pEnd, height = 3.8, width = 3.4) {
    const mid = pStart.clone().lerp(pEnd, 0.5);
    const dx = pEnd.x - pStart.x;
    const dz = pEnd.z - pStart.z;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);

    const sbGroup = new THREE.Group();
    sbGroup.position.copy(mid);
    sbGroup.rotation.y = yaw;

    // Enclosed steel catwalk floor & roof deck
    const floor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.48, len), darkSteelMat);
    floor.position.y = -height * 0.5;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, 0.38, len), girderMat);
    roof.position.y = height * 0.5;
    sbGroup.add(floor, roof);

    // Subtle recessed warm incandescent interior catwalk slit strip
    const innerCore = new THREE.Mesh(new THREE.BoxGeometry(width * 0.65, height * 0.28, len - 0.8), catwalkGlowMat);
    innerCore.position.y = -0.15;
    sbGroup.add(innerCore);

    // External 3D steel lattice truss sides in world coordinates
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toWorld = (lx, ly, lz) =>
      new THREE.Vector3(mid.x + lx * cosY + lz * sinY, mid.y + ly, mid.z - lx * sinY + lz * cosY);

    const bays = Math.max(4, Math.round(len / 5.5));
    const halfL = len * 0.5;
    const halfW = width * 0.5;
    const halfH = height * 0.5;

    for (const sx of [-halfW, halfW]) {
      addSteelBeam(toWorld(sx, -halfH, -halfL), toWorld(sx, -halfH, halfL), 0.24, 0.24);
      addSteelBeam(toWorld(sx, halfH, -halfL), toWorld(sx, halfH, halfL), 0.24, 0.24);
      for (let i = 0; i < bays; i++) {
        const z0 = -halfL + (i / bays) * len;
        const z1 = -halfL + ((i + 1) / bays) * len;
        addSteelBeam(toWorld(sx, -halfH, z0), toWorld(sx, halfH, z0), 0.16, 0.16);
        if (i % 2 === 0) {
          addSteelBeam(toWorld(sx, -halfH, z0), toWorld(sx, halfH, z1), 0.16, 0.16);
        } else {
          addSteelBeam(toWorld(sx, halfH, z0), toWorld(sx, -halfH, z1), 0.16, 0.16);
        }
      }
    }

    group.add(sbGroup);
  }

  // 2 High foreground cross-canyon skybridges framing the very top edges (strictly ABOVE Godzilla/Ghidorah!)
  addSkybridge(new THREE.Vector3(-25.5, 34.5, 6.5), new THREE.Vector3(25.5, 34.5, 6.5), 3.6, 3.2);
  addSkybridge(new THREE.Vector3(-25.5, 44.5, -10.0), new THREE.Vector3(25.5, 44.5, -10.0), 4.0, 3.6);

  // 6 Side-alley inter-building skybridges linking inner canyon towers to outer backing blocks (y = 32..48)
  addSkybridge(new THREE.Vector3(-44.0, 32.5, 16.0), new THREE.Vector3(-64.0, 32.5, 14.0), 3.4, 3.2);
  addSkybridge(new THREE.Vector3(-44.0, 41.0, -14.0), new THREE.Vector3(-64.0, 41.0, -16.0), 3.8, 3.4);
  addSkybridge(new THREE.Vector3(-46.0, 47.5, -34.0), new THREE.Vector3(-76.0, 47.5, -48.0), 4.0, 3.6);
  addSkybridge(new THREE.Vector3(44.0, 33.5, 14.0), new THREE.Vector3(64.0, 33.5, 12.0), 3.4, 3.2);
  addSkybridge(new THREE.Vector3(44.0, 42.5, -16.0), new THREE.Vector3(64.0, 42.5, -18.0), 3.8, 3.4);
  addSkybridge(new THREE.Vector3(46.0, 48.0, -34.0), new THREE.Vector3(76.0, 48.0, -50.0), 4.0, 3.6);

  // --- 6F. Dense Foreground-to-Midground Criss-Crossing Overhead Power Cable Web (Image #3!) ---
  // Batched into 1 merged BufferGeometry Mesh for silky 45+ FPS, keeping flight corridor y = 3.5..7.5 CLEAR!
  const cableGeometries = [];
  const insulatorPositions = [];

  function addCatenaryCable(pStart, pEnd, sag, radius = 0.042, segments = 12, addInsulator = false) {
    const mid = pStart.clone().lerp(pEnd, 0.5);
    mid.y -= sag;
    const curve = new THREE.CatmullRomCurve3([pStart, mid, pEnd]);
    cableGeometries.push(new THREE.TubeGeometry(curve, segments, radius, 5, false));
    if (addInsulator) {
      insulatorPositions.push(curve.getPoint(0.28 + rand() * 0.44));
    }
  }

  // 14 Crisp overhead cross-canyon silhouette cables in the foreground upper frame (z = +23..+1, y = 15..26.8)
  const crossCablesForeground = [
    [22.5, 21.8, 15.6, 15.2, 1.35, 0.044],
    [21.8, 22.4, 16.4, 15.9, 1.85, 0.036],
    [19.4, 18.8, 15.8, 15.4, 1.45, 0.045],
    [18.6, 19.8, 17.6, 18.2, 2.05, 0.038],
    [16.2, 15.5, 16.5, 15.8, 1.55, 0.042],
    [14.8, 16.4, 19.2, 18.6, 2.20, 0.036],
    [12.4, 11.6, 15.2, 15.6, 1.25, 0.040],
    [11.0, 12.8, 21.4, 20.6, 2.35, 0.044],
    [9.2, 8.0, 17.8, 18.5, 1.90, 0.035],
    [7.4, 9.2, 23.2, 22.4, 2.40, 0.042],
    [5.8, 4.6, 19.6, 18.8, 1.80, 0.038],
    [4.4, 6.0, 25.0, 24.4, 2.55, 0.044],
    [2.6, 1.8, 22.2, 21.6, 2.10, 0.036],
    [1.2, 3.0, 26.8, 26.0, 2.65, 0.040],
  ];
  for (const [zL, zR, yL, yR, sag, r] of crossCablesForeground) {
    addCatenaryCable(new THREE.Vector3(-24.8, yL, zL), new THREE.Vector3(24.8, yR, zR), sag, r, 12, false);
  }

  // 32 Dense Foreground-to-Midground Criss-Crossing Overhead Utility Cables & Diagonal Street Wires (Image #3!)
  // Spans y = 8.5..24, z = +24..-22 with dramatic X-diagonals & parallel bundles (lowest point strictly >= 8.0m!)
  const crissCrossWebCables = [
    // Low-tier dramatic street-canyon web right above the flight corridor (y = 8.8..12.2, minimal sag so minY >= 8.1m)
    [23.8, 14.2, 9.2, 10.4, 0.55, 0.042],
    [15.6, 23.4, 9.8, 9.0, 0.50, 0.038],
    [21.0, 10.5, 10.6, 11.4, 0.72, 0.046],
    [11.2, 20.4, 11.2, 10.2, 0.65, 0.036],
    [17.5, 6.8, 9.4, 10.8, 0.62, 0.048],
    [7.5, 17.0, 10.4, 9.3, 0.58, 0.038],
    [10.2, 0.4, 9.6, 11.2, 0.68, 0.044],
    [1.2, 11.4, 11.0, 9.5, 0.62, 0.036],
    [4.5, -6.5, 9.8, 11.6, 0.75, 0.050],
    [-5.8, 5.2, 11.4, 9.7, 0.70, 0.040],
    [-2.0, -13.5, 10.2, 12.0, 0.85, 0.044],
    [-12.8, -1.5, 11.8, 10.0, 0.78, 0.038],
    [-9.2, -21.5, 10.6, 12.2, 0.90, 0.046],
    [-20.8, -8.5, 12.0, 10.5, 0.85, 0.036],
    // Mid-tier dense X-crossing web silhouetted directly across the YUKON marquee & canyon mist (y = 12.8..18.8)
    [23.2, 12.0, 13.8, 15.6, 1.05, 0.048],
    [12.4, 22.8, 15.2, 13.4, 0.95, 0.038],
    [18.8, 5.4, 14.6, 16.8, 1.25, 0.052],
    [6.0, 18.2, 16.4, 14.2, 1.15, 0.040],
    [13.4, -1.2, 13.4, 16.2, 1.20, 0.046],
    [-0.6, 12.8, 15.8, 13.8, 1.10, 0.036],
    [6.8, -8.4, 14.8, 17.6, 1.35, 0.054],
    [-7.6, 7.2, 17.2, 14.4, 1.28, 0.042],
    [0.8, -14.8, 15.4, 18.2, 1.45, 0.048],
    [-14.0, 1.4, 17.8, 15.0, 1.38, 0.038],
    [-6.2, -21.2, 16.2, 18.8, 1.50, 0.050],
    [-20.4, -5.6, 18.4, 15.8, 1.42, 0.040],
    // Upper-mid diagonal guy-wires & parallel utility bundles (y = 19.2..24.0)
    [22.4, 8.6, 20.4, 22.6, 1.55, 0.046],
    [9.2, 22.0, 22.2, 19.8, 1.48, 0.038],
    [14.2, -2.5, 21.0, 23.6, 1.75, 0.052],
    [-1.8, 13.8, 23.2, 20.6, 1.65, 0.040],
    [3.5, -13.0, 21.8, 24.0, 1.80, 0.048],
    [-12.2, 4.0, 23.8, 21.2, 1.70, 0.038],
    [-5.0, -21.8, 22.4, 24.2, 1.85, 0.054],
    [-21.0, -4.4, 24.0, 22.0, 1.78, 0.042],
  ];
  for (let i = 0; i < crissCrossWebCables.length; i++) {
    const [zL, zR, yL, yR, sag, r] = crissCrossWebCables[i];
    addCatenaryCable(new THREE.Vector3(-24.8, yL, zL), new THREE.Vector3(24.8, yR, zR), sag, r, 10, i % 2 === 0);
  }

  // 8 High upper-canyon backlit silhouette cables (z = -2..-30, y = 35..47, well above kaiju!)
  const crossCablesHigh = [
    [-2.0, -3.5, 35.2, 36.0, 2.2, 0.052],
    [-6.5, -5.0, 38.4, 37.8, 2.6, 0.046],
    [-11.5, -13.0, 42.0, 41.2, 2.8, 0.050],
    [-16.0, -14.5, 44.5, 45.2, 3.0, 0.048],
    [-21.0, -22.5, 46.2, 45.6, 2.9, 0.052],
    [-26.0, -24.5, 47.4, 48.0, 3.1, 0.048],
    [14.0, 11.8, 29.5, 28.8, 2.4, 0.045],
    [8.2, 10.4, 32.8, 33.4, 2.6, 0.046],
  ];
  for (const [zL, zR, yL, yR, sag, r] of crossCablesHigh) {
    addCatenaryCable(new THREE.Vector3(-24.8, yL, zL), new THREE.Vector3(24.8, yR, zR), sag, r, 10, false);
  }

  // 14 Wall-hugging sagging conduit bundles + hanging gantry edge cables + snapped dangling storm wires
  for (const side of [-1, 1]) {
    const wallX = side * 24.3;
    const innerX = side * 21.8;
    const cableRuns = [
      [28, 14, 10.8, 1.5],
      [14, -2, 11.6, 1.9],
      [-2, -18, 13.8, 2.1],
      [-18, -34, 15.4, 2.3],
      [22, 6, 17.8, 2.0],
      [6, -12, 19.2, 2.2],
      [-10, -28, 22.4, 2.4],
    ];
    for (const [z1, z2, y, sag] of cableRuns) {
      addCatenaryCable(
        new THREE.Vector3(wallX, y, z1),
        new THREE.Vector3(innerX, y - 0.5, z2),
        sag,
        0.042 + rand() * 0.018,
        10,
        false
      );
    }
    // Hanging cables draping off outer edges of street-arch gantry (|x| = 17..24)
    addCatenaryCable(
      new THREE.Vector3(side * 24.4, 12.9, 13.0),
      new THREE.Vector3(side * 18.2, 12.8, 13.4),
      1.75,
      0.038,
      10,
      false
    );
  }
  // Broken snapped cables dangling down outer facades
  addCatenaryCable(new THREE.Vector3(-24.5, 14.8, 17.8), new THREE.Vector3(-21.2, 7.2, 16.9), 0.9, 0.038, 10, false);
  addCatenaryCable(new THREE.Vector3(24.5, 18.2, 9.6), new THREE.Vector3(21.4, 11.0, 9.0), 0.85, 0.036, 10, false);

  // Merge all 74 overhead cable TubeGeometries into ONE single draw-call Mesh!
  if (cableGeometries.length > 0) {
    const mergedCableMesh = new THREE.Mesh(mergeCableGeometries(cableGeometries), cableMat);
    group.add(mergedCableMesh);
  }

  // Instanced ceramic utility cable junction pods / insulator clamps along the overhead web
  if (insulatorPositions.length > 0) {
    const insGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.38, 6);
    insGeo.rotateZ(Math.PI / 2);
    const insInst = new THREE.InstancedMesh(insGeo, darkSteelMat, insulatorPositions.length);
    insulatorPositions.forEach((pt, idx) => {
      dummy.position.copy(pt);
      dummy.rotation.set(0, (rand() - 0.5) * 0.5, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      insInst.setMatrixAt(idx, dummy.matrix);
    });
    insInst.instanceMatrix.needsUpdate = true;
    group.add(insInst);
  }

  // Finalize batched structural steel InstancedMeshes (ALL Tyrell X-trusses, columns, fire-escapes, gantry, skybridges!)
  if (steelBeams.length > 0) {
    const beamUnitGeo = new THREE.BoxGeometry(1, 1, 1);
    const beamInst = new THREE.InstancedMesh(beamUnitGeo, girderMat, steelBeams.length);
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();

    for (let i = 0; i < steelBeams.length; i++) {
      const b = steelBeams[i];
      pA.set(b.ax, b.ay, b.az);
      pB.set(b.bx, b.by, b.bz);
      _dirVec.subVectors(pB, pA);
      const len = _dirVec.length();
      _midVec.addVectors(pA, pB).multiplyScalar(0.5);
      _dirVec.divideScalar(len);
      _quat.setFromUnitVectors(_upAxis, _dirVec);
      _scaleVec.set(b.thickness, len, b.depth);
      _mat4.compose(_midVec, _quat, _scaleVec);
      beamInst.setMatrixAt(i, _mat4);
    }
    beamInst.instanceMatrix.needsUpdate = true;
    group.add(beamInst);
  }

  if (steelPlates.length > 0) {
    const plateUnitGeo = new THREE.BoxGeometry(1, 1, 1);
    const plateInst = new THREE.InstancedMesh(plateUnitGeo, darkSteelMat, steelPlates.length);
    for (let i = 0; i < steelPlates.length; i++) {
      const p = steelPlates[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.updateMatrix();
      plateInst.setMatrixAt(i, dummy.matrix);
    }
    plateInst.instanceMatrix.needsUpdate = true;
    group.add(plateInst);
  }

  // ---------------------------------------------------------------------------
  // 7. FOREGROUND STORYTELLING PROPS: YATAI, WRECKED SPINNER, 4 PATROL SPINNERS, STEAM
  // ---------------------------------------------------------------------------

  // Helper for rising translucent white-gray ground steam plumes
  function addSteamCluster(
    origin,
    count,
    heightSpan,
    speed,
    radius,
    tintHex = 0xdce4ea,
    baseOpacity = 0.30,
    scaleMult = 1.0
  ) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.smokeSprite,
        color: tintHex,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      const scale = (0.95 + rand() * 1.15) * scaleMult;
      sprite.scale.set(scale, scale, 1);
      group.add(sprite);
      steamParticles.push({
        sprite,
        mat,
        origin: origin.clone(),
        phase: i / count + rand() * 0.25,
        heightSpan,
        speed: speed * (0.82 + rand() * 0.36),
        radius,
        baseScale: scale,
        baseOpacity,
        driftX: (rand() - 0.35) * 1.6,
      });
    }
  }

  // --- 7A. High-Density "White Dragon Noodle Bar (うどん・蕎麦屋台)" & Rain-Soaked Street Patrons (Image #2!) ---
  // Centered across x = -13.0..-7.5, z = +18.0..+2.0 (keeps lower street flight corridor y = 3.5..7.5 completely clear!)
  const yataiGroup = new THREE.Group();
  yataiGroup.position.set(-12.5, 0, 11.0);
  yataiGroup.rotation.y = 0.04;

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x2d1c12,
    roughness: 0.78,
    metalness: 0.08,
  });
  const counterSteelMat = new THREE.MeshStandardMaterial({
    color: 0x262d34,
    roughness: 0.24,
    metalness: 0.76,
    envMapIntensity: 1.35,
  });
  const corrugatedMat = new THREE.MeshStandardMaterial({
    color: 0x1d232a,
    roughness: 0.44,
    metalness: 0.72,
  });

  // Long L-shaped noodle bar base & kitchen backwall (z = -4.5..+5.0 -> world z = +6.5..+16.0)
  const mainCounterBase = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.04, 9.6), woodMat);
  mainCounterBase.position.set(0.18, 0.52, 0.25);
  mainCounterBase.castShadow = true;
  mainCounterBase.receiveShadow = true;
  yataiGroup.add(mainCounterBase);

  // Main long wet steel & wood serving counter top at y = 1.08
  const mainCounterTop = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.09, 9.85), counterSteelMat);
  mainCounterTop.position.set(0.32, 1.08, 0.25);
  mainCounterTop.receiveShadow = true;
  yataiGroup.add(mainCounterTop);

  // North & South L-return counter wings enclosing the steam-choked noodle kitchen
  const northWingBase = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.04, 1.05), woodMat);
  northWingBase.position.set(-0.65, 0.52, -4.45);
  const northWingTop = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.09, 1.2), counterSteelMat);
  northWingTop.position.set(-0.6, 1.08, -4.45);
  const southWingBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.04, 0.9), woodMat);
  southWingBase.position.set(-0.55, 0.52, 4.95);
  const southWingTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.09, 1.05), counterSteelMat);
  southWingTop.position.set(-0.5, 1.08, 4.95);
  yataiGroup.add(northWingBase, northWingTop, southWingBase, southWingTop);

  // Rear kitchen backsplash, prep shelf & hanging menu boards
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.05, 10.6), darkSteelMat);
  backWall.position.set(-1.62, 1.525, 0.15);
  const backPrepShelf = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 9.6), woodMat);
  backPrepShelf.position.set(-1.26, 1.78, 0.2);
  const backLowerCounter = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.96, 9.4), darkSteelMat);
  backLowerCounter.position.set(-1.2, 0.48, 0.2);
  yataiGroup.add(backWall, backPrepShelf, backLowerCounter);

  // Heavy weathered canopy support posts spanning z = -5.4..+5.4 (world z = +5.6..+16.4)
  const canopyPostGeo = new THREE.BoxGeometry(0.13, 3.22, 0.13);
  for (const px of [-1.62, 1.48]) {
    for (const pz of [-5.35, -1.8, 1.8, 5.35]) {
      const post = new THREE.Mesh(canopyPostGeo, px < 0 ? girderMat : woodMat);
      post.position.set(px, 1.61, pz);
      yataiGroup.add(post);
    }
  }

  // Extended Corrugated Metal Awning along z = +5.5..+16.5 at y = 3.2
  const awningDeck = new THREE.Mesh(new THREE.BoxGeometry(3.95, 0.12, 11.35), corrugatedMat);
  awningDeck.position.set(0.05, 3.22, 0.0);
  awningDeck.rotation.z = -0.09;
  awningDeck.castShadow = true;
  yataiGroup.add(awningDeck);

  // Corrugated steel roof ribs & weathered front drip gutter
  const ribGeo = new THREE.BoxGeometry(3.92, 0.05, 0.08);
  const ribInst = new THREE.InstancedMesh(ribGeo, rustSteelMat, 24);
  for (let i = 0; i < 24; i++) {
    dummy.position.set(0.05, 3.29, -5.45 + (i / 23) * 10.9);
    dummy.rotation.set(0, 0, -0.09);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ribInst.setMatrixAt(i, dummy.matrix);
  }
  ribInst.instanceMatrix.needsUpdate = true;
  yataiGroup.add(ribInst);

  const gutterTrim = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 11.45), girderMat);
  gutterTrim.position.set(1.98, 3.04, 0.0);
  yataiGroup.add(gutterTrim);

  // 3 Glowing Cold Teal-Cyan Fluorescent Strip Tubes (#66e8e0, HDR emissive 1.85) under canopy ceiling!
  const fluorHousingGeo = new THREE.BoxGeometry(0.24, 0.07, 2.75);
  const fluorTubeGeo = new THREE.CylinderGeometry(0.042, 0.042, 2.58, 10);
  fluorTubeGeo.rotateX(Math.PI / 2);
  const fluorZPositions = [-3.45, 0.0, 3.45];
  for (let i = 0; i < fluorZPositions.length; i++) {
    const fz = fluorZPositions[i];
    const fHousing = new THREE.Mesh(fluorHousingGeo, darkSteelMat);
    fHousing.position.set(0.32, 3.09, fz);
    yataiGroup.add(fHousing);

    const fMat = new THREE.MeshStandardMaterial({
      color: 0x8ef5ee,
      emissive: 0x66e8e0,
      emissiveIntensity: 1.85,
      roughness: 0.15,
    });
    const fTube = new THREE.Mesh(fluorTubeGeo, fMat);
    fTube.position.set(0.32, 3.01, fz);
    yataiGroup.add(fTube);
    animatedFluorTubes.push({ mat: fMat, base: 1.85, phase: i * 2.1, flickery: i === 1 });
  }

  // 6 Dangling Warm Incandescent Bare Lightbulbs (#ffc66e) hanging on dark wire cords along the awning!
  const bareBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4aa,
    emissive: 0xffc66e,
    emissiveIntensity: 3.1,
    roughness: 0.14,
  });
  const bareBulbGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const bareSocketGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.06, 8);
  const bareBulbSpecs = [
    [1.18, 2.52, -4.35],
    [1.36, 2.38, -2.55],
    [1.12, 2.58, -0.75],
    [1.34, 2.34, 1.05],
    [1.16, 2.50, 2.85],
    [1.38, 2.40, 4.65],
  ];
  for (const [bx, by, bz] of bareBulbSpecs) {
    const cordLen = Math.max(0.2, 3.06 - by);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, cordLen, 5), cableMat);
    cord.position.set(bx, by + cordLen * 0.5 + 0.04, bz);
    const sock = new THREE.Mesh(bareSocketGeo, darkSteelMat);
    sock.position.set(bx, by + 0.075, bz);
    const bulb = new THREE.Mesh(bareBulbGeo, bareBulbMat);
    bulb.position.set(bx, by, bz);
    yataiGroup.add(cord, sock, bulb);
  }

  // 4 Glowing Red-Amber Chochin Lanterns hanging along the noodle bar eaves
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xff6222,
    emissive: 0xff7020,
    emissiveIntensity: 3.1,
    roughness: 0.42,
  });
  const lanternBodyGeo = new THREE.SphereGeometry(0.24, 12, 10);
  const lanternCapGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.05, 8);
  for (const [lz, ly] of [
    [-4.85, 2.38],
    [-1.45, 2.46],
    [2.15, 2.36],
    [5.05, 2.42],
  ]) {
    const lGroup = new THREE.Group();
    lGroup.position.set(1.62, ly, lz);
    const lBody = new THREE.Mesh(lanternBodyGeo, lanternMat);
    lBody.scale.set(1.0, 1.48, 1.0);
    const lTop = new THREE.Mesh(lanternCapGeo, cableMat);
    lTop.position.y = 0.34;
    const lBot = new THREE.Mesh(lanternCapGeo, cableMat);
    lBot.position.y = -0.34;
    lGroup.add(lBody, lTop, lBot);
    yataiGroup.add(lGroup);
  }

  // 2 Traditional Red-Burgundy Noren Curtains (麺処九龍) gently swaying under the front eaves
  const norenMat = new THREE.MeshStandardMaterial({
    map: textures.yataiCurtain,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const norenGeo = new THREE.PlaneGeometry(3.45, 0.92, 6, 2);
  for (const [nz, phase] of [
    [-2.05, 0.0],
    [2.25, 1.4],
  ]) {
    const nm = new THREE.Mesh(norenGeo, norenMat);
    nm.rotation.y = Math.PI / 2;
    nm.rotation.z = 0.04;
    nm.position.set(1.52, 2.48, nz);
    yataiGroup.add(nm);
    animatedNorenMeshes.push({ mesh: nm, phase });
  }

  // Accent Light #2 of 5: Warm tungsten-amber chochin lantern glow (front/south half of noodle bar)
  const yataiLight = new THREE.PointLight(0xff7e2c, 20, 18, 1.75);
  yataiLight.position.set(1.55, 2.22, 2.65);
  yataiGroup.add(yataiLight);

  // Accent Light #3 of 5: Cold teal-cyan fluorescent awning glow (north/mid half -> dual-tone steam!)
  const yataiTealLight = new THREE.PointLight(0x369a9a, 6.5, 13, 1.95);
  yataiTealLight.position.set(0.92, 2.68, -2.35);
  yataiGroup.add(yataiTealLight);

  // 3 Glistening Translucent Rainproof Vinyl / Plastic Side Tarp Curtains draping off awning edges!
  const vinylTarpMat = new THREE.MeshPhysicalMaterial({
    color: 0xb6e6e8,
    transparent: true,
    opacity: 0.34,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  function makeDrapedVinylTarp(w, h, segW = 8, segH = 8) {
    const g = new THREE.PlaneGeometry(w, h, segW, segH);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const drop = (h * 0.5 - vy) / h; // 0 at top eave, 1 at bottom hem
      const ripple = Math.sin(vx * 3.8 + drop * 2.2) * 0.08 * drop + drop * drop * 0.14;
      p.setZ(i, ripple);
    }
    g.computeVertexNormals();
    return new THREE.Mesh(g, vinylTarpMat);
  }

  // Tarp 1: North awning end wind-shield curtain (z = -5.55)
  const tarpNorth = makeDrapedVinylTarp(3.45, 2.75);
  tarpNorth.position.set(0.05, 1.72, -5.55);
  yataiGroup.add(tarpNorth);
  animatedVinylTarps.push({ mesh: tarpNorth, axis: 'x', base: 0, phase: 0.4 });

  // Tarp 2: South awning end rain-curtain (z = +5.55)
  const tarpSouth = makeDrapedVinylTarp(3.45, 2.75);
  tarpSouth.position.set(0.05, 1.72, 5.55);
  yataiGroup.add(tarpSouth);
  animatedVinylTarps.push({ mesh: tarpSouth, axis: 'x', base: 0, phase: 2.1 });

  // Tarp 3: Side rainproof vinyl divider flap hanging off front-north eave (partially drawn aside so counter shines!)
  const tarpSide = makeDrapedVinylTarp(2.45, 2.42);
  tarpSide.rotation.y = Math.PI / 2;
  tarpSide.position.set(1.86, 1.84, -4.15);
  yataiGroup.add(tarpSide);
  animatedVinylTarps.push({ mesh: tarpSide, axis: 'z', base: 0, phase: 3.8 });

  // 3 Boiling Steel Broth Cauldrons + Glowing Broth + Ladles
  const brothMat = new THREE.MeshStandardMaterial({
    color: 0xd88832,
    emissive: 0x6a2e08,
    emissiveIntensity: 0.95,
    roughness: 0.14,
  });
  const potGeo = new THREE.CylinderGeometry(0.38, 0.34, 0.46, 12);
  const brothCircleGeo = new THREE.CircleGeometry(0.34, 12);
  brothCircleGeo.rotateX(-Math.PI / 2);
  const ladleHandleGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.56, 6);
  for (const cz of [-2.85, 0.25, 3.15]) {
    const pot = new THREE.Mesh(potGeo, counterSteelMat);
    pot.position.set(-0.22, 1.32, cz);
    const broth = new THREE.Mesh(brothCircleGeo, brothMat);
    broth.position.set(-0.22, 1.56, cz);
    const ladle = new THREE.Mesh(ladleHandleGeo, counterSteelMat);
    ladle.position.set(-0.08, 1.66, cz + 0.14);
    ladle.rotation.set(0.28, 0, -0.45);
    yataiGroup.add(pot, broth, ladle);
  }

  // --- Hyper-Dense Counter Clutter (InstancedMeshes for ZERO FPS drop!) ---
  // 1) 72 Instanced Translucent Glass Bottles (emerald sake, amber soy-sauce, clear glass with slender necks!)
  const bottleProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.044, 0.0),
    new THREE.Vector2(0.046, 0.16),
    new THREE.Vector2(0.036, 0.21),
    new THREE.Vector2(0.016, 0.255),
    new THREE.Vector2(0.015, 0.32),
    new THREE.Vector2(0.019, 0.33),
    new THREE.Vector2(0.014, 0.335),
  ];
  const bottleGeo = new THREE.LatheGeometry(bottleProfile, 8);
  const bottleGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.10,
    metalness: 0.06,
    transparent: true,
    opacity: 0.80,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const bottleCount = 72;
  const bottleInst = new THREE.InstancedMesh(bottleGeo, bottleGlassMat, bottleCount);
  const bottlePalette = [
    new THREE.Color(0x1b6e44), // Dark emerald sake bottle
    new THREE.Color(0x267d50), // Green shochu bottle
    new THREE.Color(0x9e4c14), // Warm amber soy-sauce bottle
    new THREE.Color(0xb8621c), // Amber beer bottle
    new THREE.Color(0xc2ece8), // Clear / cold-teal glass bottle
    new THREE.Color(0xe0e8ec), // Clear sake flask
  ];

  for (let i = 0; i < bottleCount; i++) {
    let bx, by, bz;
    if (i < 48) {
      // Crammed densely along the main serving counter & L-returns
      const t = i / 47;
      bz = -4.25 + t * 9.05 + (rand() - 0.5) * 0.18;
      bx = 0.08 + rand() * 0.92;
      by = 1.125;
    } else {
      // Crammed along the rear prep shelf at y = 1.82
      const t = (i - 48) / 23;
      bz = -4.2 + t * 8.6 + (rand() - 0.5) * 0.2;
      bx = -1.42 + rand() * 0.32;
      by = 1.82;
    }
    const scXZ = 0.72 + rand() * 0.55;
    const scY = 0.68 + rand() * 0.62;
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
    dummy.scale.set(scXZ, scY, scXZ);
    dummy.updateMatrix();
    bottleInst.setMatrixAt(i, dummy.matrix);
    bottleInst.setColorAt(i, bottlePalette[Math.floor(rand() * bottlePalette.length)]);
  }
  bottleInst.instanceMatrix.needsUpdate = true;
  if (bottleInst.instanceColor) bottleInst.instanceColor.needsUpdate = true;
  yataiGroup.add(bottleInst);

  // 2) 18 Instanced Condiment Jars & Shichimi / Chili Shakers packed between bottles
  const jarGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.11, 8);
  const jarCapGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.025, 8);
  const jarCount = 18;
  const jarInst = new THREE.InstancedMesh(jarGeo, bottleGlassMat, jarCount);
  const jarCapInst = new THREE.InstancedMesh(jarCapGeo, counterSteelMat, jarCount);
  const jarPalette = [new THREE.Color(0xc83a1c), new THREE.Color(0xd8a84e), new THREE.Color(0x883812), new THREE.Color(0xdce6e4)];
  for (let i = 0; i < jarCount; i++) {
    const jz = -4.0 + (i / (jarCount - 1)) * 8.5 + (rand() - 0.5) * 0.22;
    const jx = 0.42 + rand() * 0.58;
    const sc = 0.85 + rand() * 0.42;
    dummy.position.set(jx, 1.125 + 0.055 * sc, jz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    jarInst.setMatrixAt(i, dummy.matrix);
    jarInst.setColorAt(i, jarPalette[i % jarPalette.length]);

    dummy.position.set(jx, 1.125 + 0.118 * sc, jz);
    dummy.updateMatrix();
    jarCapInst.setMatrixAt(i, dummy.matrix);
  }
  jarInst.instanceMatrix.needsUpdate = true;
  if (jarInst.instanceColor) jarInst.instanceColor.needsUpdate = true;
  jarCapInst.instanceMatrix.needsUpdate = true;
  yataiGroup.add(jarInst, jarCapInst);

  // 3) 20 Instanced Ceramic Udon / Soba Bowls + Broth + Chopsticks!
  const bowlProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.072, 0.0),
    new THREE.Vector2(0.088, 0.035),
    new THREE.Vector2(0.145, 0.115),
    new THREE.Vector2(0.155, 0.132),
    new THREE.Vector2(0.138, 0.132),
    new THREE.Vector2(0.075, 0.025),
    new THREE.Vector2(0.0, 0.022),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 12);
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.06 });
  const bowlBrothGeo = new THREE.CircleGeometry(0.128, 10);
  bowlBrothGeo.rotateX(-Math.PI / 2);
  const chopstickGeo = new THREE.BoxGeometry(0.24, 0.008, 0.018);

  const bowlCount = 20;
  const bowlInst = new THREE.InstancedMesh(bowlGeo, bowlMat, bowlCount);
  const bowlBrothInst = new THREE.InstancedMesh(bowlBrothGeo, brothMat, bowlCount);
  const chopstickInst = new THREE.InstancedMesh(chopstickGeo, woodMat, 14);
  const bowlColors = [new THREE.Color(0x881e1c), new THREE.Color(0x262c34), new THREE.Color(0xcabca4), new THREE.Color(0x5c2218)];

  for (let i = 0; i < bowlCount; i++) {
    let bx, by, bz, tiltZ = 0;
    if (i < 14) {
      // Serving bowls along the customer counter edge
      bz = -3.95 + (i / 13) * 8.35 + (rand() - 0.5) * 0.16;
      bx = 0.72 + (rand() - 0.5) * 0.34;
      by = 1.125;
      tiltZ = i === 11 ? 0.28 : 0;
    } else {
      // Stacked clean ceramic bowls near prep zone
      const stackIdx = i - 14;
      bx = -0.35 + (stackIdx % 2) * 0.34;
      bz = -1.2 + Math.floor(stackIdx / 2) * 2.15;
      by = 1.125 + (stackIdx % 3) * 0.065;
    }
    const sc = 0.88 + rand() * 0.24;
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, rand() * Math.PI, tiltZ);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    bowlInst.setMatrixAt(i, dummy.matrix);
    bowlInst.setColorAt(i, bowlColors[i % bowlColors.length]);

    dummy.position.set(bx, by + 0.105 * sc, bz);
    dummy.rotation.set(0, 0, tiltZ);
    dummy.scale.set(sc, 1, sc);
    dummy.updateMatrix();
    bowlBrothInst.setMatrixAt(i, dummy.matrix);

    if (i < 14) {
      dummy.position.set(bx + 0.03, by + 0.138 * sc, bz + 0.04);
      dummy.rotation.set(0, 0.35 + rand() * 0.9, tiltZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chopstickInst.setMatrixAt(i, dummy.matrix);
    }
  }
  bowlInst.instanceMatrix.needsUpdate = true;
  if (bowlInst.instanceColor) bowlInst.instanceColor.needsUpdate = true;
  bowlBrothInst.instanceMatrix.needsUpdate = true;
  chopstickInst.instanceMatrix.needsUpdate = true;
  yataiGroup.add(bowlInst, bowlBrothInst, chopstickInst);

  // 4) 9 Instanced Counter Stools lined along the wet counter front
  const stoolSeatGeo = new THREE.CylinderGeometry(0.24, 0.22, 0.08, 10);
  const stoolLegGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.58, 6);
  const stoolSpecs = [
    [1.76, 0, -3.9, 0, 0],
    [1.72, 0, -2.8, 0, 0],
    [1.78, 0, -1.65, 0, 0],
    [1.75, 0, -0.55, 0, 0],
    [1.92, 0.22, 0.55, 0.14, 1.46], // Tipped stool on wet asphalt
    [1.74, 0, 1.55, 0, 0],
    [1.78, 0, 2.65, 0, 0],
    [1.72, 0, 3.65, 0, 0],
    [1.82, 0, 4.55, -0.06, 0.08],
  ];
  const stoolSeatInst = new THREE.InstancedMesh(stoolSeatGeo, woodMat, stoolSpecs.length);
  const stoolLegInst = new THREE.InstancedMesh(stoolLegGeo, darkSteelMat, stoolSpecs.length);
  stoolSpecs.forEach(([sx, sy, sz, rx, rz], i) => {
    dummy.position.set(sx, sy + 0.58, sz);
    dummy.rotation.set(rx, 0, rz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stoolSeatInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(sx, sy + 0.29, sz);
    dummy.updateMatrix();
    stoolLegInst.setMatrixAt(i, dummy.matrix);
  });
  stoolSeatInst.instanceMatrix.needsUpdate = true;
  stoolLegInst.instanceMatrix.needsUpdate = true;
  yataiGroup.add(stoolSeatInst, stoolLegInst);

  group.add(yataiGroup);

  // Thick Billowing White-Teal & Warm-Amber Cooking Steam Plumes rising densely right off the noodle counter!
  addSteamCluster(new THREE.Vector3(-12.6, 1.65, 8.15), 12, 4.8, 0.28, 0.65, 0x9cf2ec, 0.36, 1.25);
  addSteamCluster(new THREE.Vector3(-12.4, 1.65, 11.25), 12, 5.0, 0.26, 0.68, 0xd4ecea, 0.36, 1.28);
  addSteamCluster(new THREE.Vector3(-12.2, 1.65, 14.15), 12, 4.9, 0.27, 0.65, 0xf6dfc2, 0.38, 1.25);
  addSteamCluster(new THREE.Vector3(-11.1, 1.55, 9.8), 9, 4.2, 0.24, 0.78, 0xb6eeea, 0.30, 1.15);

  // --- 7A-2. 10 Rain-Soaked Patrons (4 Conical Kasa Hats) & Blade Runner Translucent Umbrella Pedestrians ---
  // Positioned across x = -12.0..-6.5, z = +18.0..+3.0 right at the White Dragon Noodle Bar & wet puddles!
  const trenchCoatMat = new THREE.MeshStandardMaterial({
    color: 0x0d1116,
    roughness: 0.34,
    metalness: 0.16,
    envMapIntensity: 0.9,
  });
  const trenchAltMat = new THREE.MeshStandardMaterial({
    color: 0x161a1d,
    roughness: 0.42,
    metalness: 0.12,
  });
  const skinShadowMat = new THREE.MeshStandardMaterial({
    color: 0x2c2420,
    roughness: 0.72,
  });
  const kasaHatMat = new THREE.MeshStandardMaterial({
    color: 0x5d4e38,
    roughness: 0.76,
    metalness: 0.08,
  });
  const umbrellaCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcf4f8,
    transparent: true,
    opacity: 0.38,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const umbrellaLedShaftMat = new THREE.MeshStandardMaterial({
    color: 0xd8fbff,
    emissive: 0x8ef2ff,
    emissiveIntensity: 2.75,
    roughness: 0.15,
  });

  // Shared human & umbrella geometries
  const humanTorsoGeo = new THREE.CylinderGeometry(0.18, 0.29, 0.96, 8);
  const humanShoulderGeo = new THREE.SphereGeometry(0.20, 8, 6);
  const humanHeadGeo = new THREE.SphereGeometry(0.125, 8, 8);
  const humanLegGeo = new THREE.CylinderGeometry(0.068, 0.055, 0.72, 6);
  const kasaHatGeo = new THREE.ConeGeometry(0.38, 0.18, 12);
  const umbDomeGeo = new THREE.SphereGeometry(0.58, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.44);
  const umbShaftGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.08, 6);
  const umbGripGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.14, 6);

  // Eerie Post-Evacuation Noodle Bar Storytelling Props (no blocky human cylinders!):
  // Patrons fled when the Kaiju alarm sounded — leaving knocked-over stools, dropped glowing umbrellas,
  // an abandoned kasa hat on the counter, and spilled bowls/bottles across the wet black asphalt!
  const kasaAbandoned = new THREE.Mesh(kasaHatGeo, kasaHatMat);
  kasaAbandoned.position.set(-11.45, 1.16, 12.4);
  kasaAbandoned.rotation.set(0.14, 0.6, -0.22);
  group.add(kasaAbandoned);

  // 3 Dropped / Abandoned Translucent Blade Runner Umbrellas resting sideways on the wet tarmac
  const droppedUmbrellas = [
    { x: -9.4, z: 14.2, rotY: 0.72, tiltZ: 1.28 },
    { x: -8.6, z: 9.8, rotY: -1.15, tiltZ: 1.32 },
    { x: -10.1, z: 6.4, rotY: 2.35, tiltZ: 1.25 },
  ];
  umbrellaLedShaftMat.emissiveIntensity = 1.35;
  for (const du of droppedUmbrellas) {
    const uGrp = new THREE.Group();
    uGrp.position.set(du.x, 0.32, du.z);
    uGrp.rotation.set(0.18, du.rotY, du.tiltZ);
    const grip = new THREE.Mesh(umbGripGeo, darkSteelMat);
    grip.position.y = -0.05;
    const ledShaft = new THREE.Mesh(umbShaftGeo, umbrellaLedShaftMat);
    ledShaft.position.y = 0.50;
    const dome = new THREE.Mesh(umbDomeGeo, umbrellaCanopyMat);
    dome.position.y = 0.56;
    uGrp.add(grip, ledShaft, dome);
    group.add(uGrp);
  }

  // 4 Knocked-Over Wooden Stools & Spilled Bowls/Bottles scattered across the wet alley
  const spilledBowlGeo = new THREE.CylinderGeometry(0.13, 0.08, 0.09, 10);
  const spilledBowlMat = new THREE.MeshStandardMaterial({ color: 0x3b2c26, roughness: 0.42, metalness: 0.08 });
  const fallenStoolGeo = new THREE.CylinderGeometry(0.18, 0.16, 0.52, 8);
  for (const [sx, sz, rot] of [
    [-10.4, 15.1, 0.4],
    [-10.2, 11.4, -0.8],
    [-10.5, 8.2, 1.1],
    [-9.8, 12.8, 2.2],
  ]) {
    const stool = new THREE.Mesh(fallenStoolGeo, darkSteelMat);
    stool.position.set(sx, 0.18, sz);
    stool.rotation.set(Math.PI / 2, rot, 0.15);
    group.add(stool);

    const bowl = new THREE.Mesh(spilledBowlGeo, spilledBowlMat);
    bowl.position.set(sx + 0.35, 0.08, sz - 0.25);
    bowl.rotation.set(1.25, rot, 0.4);
    group.add(bowl);
  }

  // --- 7B. Wrecked Foreground Spinner at (5.2, 0.04, 9.5) (`spinner_sheet.jpg` Weathered Slate-Teal Armor + Amber Canopy!) ---
  const spinnerGroup = new THREE.Group();
  spinnerGroup.position.set(5.2, 0.04, 9.5);
  spinnerGroup.rotation.set(-0.025, -0.58, 0.045);

  const spinnerPaintMat = new THREE.MeshStandardMaterial({
    color: 0xc2dce2,
    map: textures.spinnerHull ? textures.spinnerHull.map : null,
    bumpMap: textures.spinnerHull ? textures.spinnerHull.bumpMap : null,
    bumpScale: 0.065,
    roughnessMap: textures.spinnerHull ? textures.spinnerHull.roughnessMap : null,
    metalness: 0.54,
    roughness: 0.44,
    emissive: new THREE.Color(0x0d1d22),
    emissiveIntensity: 0.32,
    envMapIntensity: 2.15,
  });
  const spinnerTrimMat = new THREE.MeshStandardMaterial({
    color: 0x263238,
    map: textures.spinnerHull ? textures.spinnerHull.map : null,
    bumpMap: textures.spinnerHull ? textures.spinnerHull.bumpMap : null,
    bumpScale: 0.03,
    metalness: 0.74,
    roughness: 0.44,
    envMapIntensity: 1.25,
  });
  // Iconic warm translucent amber Spinner canopy glass from `spinner_sheet.jpg`!
  const crackedGlassMat = new THREE.MeshStandardMaterial({
    color: 0xc27e36,
    map: textures.spinnerCanopy || null,
    metalness: 0.24,
    roughness: 0.14,
    transparent: true,
    opacity: 0.72,
    emissive: new THREE.Color(0x2e1705),
    emissiveIntensity: 0.22,
    envMapIntensity: 1.85,
  });
  // Front air-duct grille & stacked vertical headlight plate from `spinner_sheet.jpg`!
  const spinnerFrontMat = new THREE.MeshStandardMaterial({
    color: 0xb8ccd0,
    map: textures.spinnerFront ? textures.spinnerFront.map : null,
    emissive: new THREE.Color(0xfff0d8),
    emissiveMap: textures.spinnerFront ? textures.spinnerFront.emissiveMap : null,
    emissiveIntensity: 1.85,
    bumpMap: textures.spinnerFront ? textures.spinnerFront.bumpMap : null,
    bumpScale: 0.045,
    roughnessMap: textures.spinnerFront ? textures.spinnerFront.roughnessMap : null,
    metalness: 0.58,
    roughness: 0.52,
    envMapIntensity: 1.45,
  });

  const chassisMain = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.56, 4.95), spinnerPaintMat);
  chassisMain.position.set(0, 0.48, 0);
  chassisMain.castShadow = true;
  chassisMain.receiveShadow = true;
  spinnerGroup.add(chassisMain);

  const noseWedge = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.42, 1.85), spinnerPaintMat);
  noseWedge.position.set(0, 0.68, -1.75);
  noseWedge.rotation.x = 0.24;
  spinnerGroup.add(noseWedge);

  // Textured front nose grille, dual air ducts & stacked vertical headlights from `spinner_sheet.jpg`!
  const noseFrontPlate = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 0.78), spinnerFrontMat);
  noseFrontPlate.position.set(0, 0.56, -2.52);
  noseFrontPlate.rotation.y = Math.PI;
  spinnerGroup.add(noseFrontPlate);

  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.48, 1.72), spinnerPaintMat);
  rearDeck.position.set(0, 0.92, 1.55);
  rearDeck.rotation.x = -0.06;
  spinnerGroup.add(rearDeck);
  for (let lz = 1.05; lz <= 2.05; lz += 0.22) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.06, 0.1), spinnerTrimMat);
    louver.position.set(0, 1.18, lz);
    spinnerGroup.add(louver);
  }

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.58, 1.95), crackedGlassMat);
  canopy.position.set(0, 1.02, -0.15);
  spinnerGroup.add(canopy);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.55), spinnerPaintMat);
  roofCap.position.set(0, 1.34, -0.05);
  spinnerGroup.add(roofCap);

  // Warm 1982 CRT amber dashboard console
  const dashGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.24),
    new THREE.MeshBasicMaterial({ color: 0xffa644 })
  );
  dashGlow.position.set(0, 0.88, -0.92);
  spinnerGroup.add(dashGlow);

  // Propped-open gullwing door
  const gullwingPivot = new THREE.Group();
  gullwingPivot.position.set(-0.82, 1.3, -0.18);
  gullwingPivot.rotation.z = -1.02;
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.82, 1.48), spinnerPaintMat);
  doorPanel.position.set(-0.08, -0.4, 0);
  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 1.24), crackedGlassMat);
  doorGlass.position.set(-0.1, -0.22, 0);
  gullwingPivot.add(doorPanel, doorGlass);
  spinnerGroup.add(gullwingPivot);

  const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6), darkSteelMat);
  strut.position.set(-1.05, 1.15, -0.68);
  strut.rotation.z = 0.55;
  spinnerGroup.add(strut);

  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.48, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const shroudGeo = new THREE.BoxGeometry(0.62, 0.62, 1.42);
  for (const side of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(side * 1.22, 0.46, -1.62);
    if (side === -1) {
      pod.rotation.set(0.18, 0.24, -0.22);
    } else {
      pod.rotation.set(0, -0.06, 0);
    }
    const wheel = new THREE.Mesh(wheelGeo, spinnerTrimMat);
    const shroud = new THREE.Mesh(shroudGeo, spinnerPaintMat);
    shroud.position.y = 0.12;
    pod.add(wheel, shroud);
    spinnerGroup.add(pod);
  }

  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(wheelGeo, spinnerTrimMat);
    rw.position.set(side * 1.14, 0.46, 1.52);
    spinnerGroup.add(rw);
  }

  // Crimson rear thruster vents
  const thrusterMat = new THREE.MeshStandardMaterial({
    color: 0xff241c,
    emissive: 0xe61812,
    emissiveIntensity: 3.2,
    roughness: 0.22,
  });
  for (const tx of [-0.54, 0.54]) {
    const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.34, 0.24), spinnerTrimMat);
    ventFrame.position.set(tx, 0.68, 2.48);
    const ventGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.22), thrusterMat);
    ventGlow.position.set(tx, 0.68, 2.61);
    spinnerGroup.add(ventFrame, ventGlow);
  }

  // Flickering warm-amber right headlight + volumetric headlight beam cone + subtle anamorphic flare
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffe8be,
    emissive: 0xffbe6b,
    emissiveIntensity: 3.2,
  });
  const hlRight = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.08), headlightMat);
  hlRight.position.set(0.62, 0.56, -2.58);
  spinnerGroup.add(hlRight);

  const wreckedBeamMat = createSpotlightConeMaterial(0xffbe6b, 0.16);
  const wreckedBeam = new THREE.Mesh(new THREE.ConeGeometry(2.1, 11.5, 16, 1, true), wreckedBeamMat);
  wreckedBeam.position.set(0.62, 0.46, -8.35);
  wreckedBeam.rotation.x = Math.PI / 2 + 0.05;
  spinnerGroup.add(wreckedBeam);

  const wreckedFlareMat = createAnamorphicFlareMaterial(0xffbe6b, 0.62);
  flareMats.push(wreckedFlareMat);
  const wreckedFlare = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.85), wreckedFlareMat);
  wreckedFlare.position.set(0.62, 0.58, -2.68);
  spinnerGroup.add(wreckedFlare);

  // Rooftop flickering warm-amber & crimson police strobe + Accent Light #3 of 4
  const lightbarBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.26), spinnerTrimMat);
  lightbarBase.position.set(0, 1.43, -0.05);
  spinnerGroup.add(lightbarBase);

  const strobeRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2818,
    emissive: 0xe62014,
    emissiveIntensity: 3.8,
  });
  const strobeAmberMat = new THREE.MeshStandardMaterial({
    color: 0xff9424,
    emissive: 0xff8218,
    emissiveIntensity: 3.8,
  });
  const barRed = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.22), strobeRedMat);
  barRed.position.set(-0.3, 1.5, -0.05);
  const barAmber = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.22), strobeAmberMat);
  barAmber.position.set(0.3, 1.5, -0.05);
  spinnerGroup.add(barRed, barAmber);

  const spinnerStrobeLight = new THREE.PointLight(0xff9c38, 28, 18, 1.55);
  spinnerStrobeLight.position.set(0, 2.05, -0.75);
  spinnerGroup.add(spinnerStrobeLight);

  group.add(spinnerGroup);

  addSteamCluster(new THREE.Vector3(6.2, 0.95, 7.8), 7, 3.6, 0.34, 0.38, 0x9aa6b0, 0.26, 0.95);

  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.18);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffbe55 });
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Mesh(sparkGeo, sparkMat);
    group.add(sp);
    spinnerSparks.push({
      mesh: sp,
      origin: new THREE.Vector3(6.15, 0.82, 7.95),
      vel: new THREE.Vector3((rand() - 0.5) * 2.2, 1.4 + rand() * 1.8, (rand() - 0.5) * 2.2),
      phase: rand(),
    });
  }

  // --- 7C. 4 Aerial Cruising Patrol Spinners (Image #1: Underside-Lit Hover Pads, Blue Side Beacons & Red Halation Trails!) ---
  const patrolHullGeo = new THREE.BoxGeometry(2.15, 0.56, 4.75);
  const patrolNoseGeo = new THREE.BoxGeometry(1.65, 0.36, 1.55);
  const patrolRearDeckGeo = new THREE.BoxGeometry(2.08, 0.42, 1.55);
  const patrolCanopyGeo = new THREE.BoxGeometry(1.48, 0.44, 1.85);
  const patrolPodGeo = new THREE.BoxGeometry(0.62, 0.52, 1.55);
  const patrolFinGeo = new THREE.BoxGeometry(0.08, 0.62, 1.15);
  const patrolHoverPadGeo = new THREE.CylinderGeometry(0.42, 0.36, 0.08, 12);
  const patrolNavGeo = new THREE.SphereGeometry(0.17, 8, 6);
  const patrolConeGeo = new THREE.ConeGeometry(4.6, 23.0, 16, 1, true);
  const wakeRibbonGeo = new THREE.PlaneGeometry(2.25, 13.5, 1, 1);
  // Orient wake ribbon so UV.y = 0 at rear bumper (z = 0) and UV.y = 1 at wake tip (z = +13.5)
  wakeRibbonGeo.translate(0, 6.75, 0);
  wakeRibbonGeo.rotateX(Math.PI / 2);

  const aerialSpinnerConfigs = [
    // 1. Low-Mid Left Canyon Patrol (gliding above cable web & noodle bar district)
    {
      cx: -10.2,
      rx: 2.6,
      cz: -14.0,
      rz: 16.0,
      baseY: 18.0,
      ampY: 1.6,
      speed: 0.15,
      phase: 0.2,
      flareCol: 0xfff0d4,
      coneCol: 0xfff4dc,
      flareW: 13.5,
      flareH: 1.55,
      coneScale: 0.88,
    },
    // 2. HERO Image #1 Cruiser: Glides horizontally right across the giant Geisha Billboard & PAN AM tower (y = 36..43, z = -22..-34)!
    {
      cx: -0.5,
      rx: 14.2,
      cz: -28.0,
      rz: 6.0,
      baseY: 39.5,
      ampY: 3.4,
      speed: 0.14,
      phase: 0.55,
      flareCol: 0xfff4dc,
      coneCol: 0xfff6e4,
      flareW: 17.5,
      flareH: 1.85,
      coneScale: 1.15,
    },
    // 3. High Left Burning Flank Patrol (far left, clear of Godzilla's head!)
    {
      cx: -48.0,
      rx: 8.5,
      cz: -70.0,
      rz: 24.0,
      baseY: 46.5,
      ampY: 3.0,
      speed: 0.11,
      phase: 4.0,
      flareCol: 0xfff0d4,
      coneCol: 0xfff4dc,
      flareW: 19.5,
      flareH: 2.1,
      coneScale: 1.3,
    },
    // 4. High Right Tyrell Skyway Patrol (far right, clear of Ghidorah's heads!)
    {
      cx: 56.0,
      rx: 10.0,
      cz: -84.0,
      rz: 28.0,
      baseY: 55.5,
      ampY: 3.2,
      speed: -0.095,
      phase: 1.1,
      flareCol: 0xfff0d4,
      coneCol: 0xfff4dc,
      flareW: 21.0,
      flareH: 2.2,
      coneScale: 1.4,
    },
  ];

  // Blinding warm-white underside hover/landing thruster pad material (Image #1!)
  const pUndersideThrusterMat = new THREE.MeshStandardMaterial({
    color: 0xfffcf2,
    emissive: 0xfff4d8,
    emissiveIntensity: 3.2,
    roughness: 0.12,
  });
  const pUnderHaloMat = new THREE.MeshBasicMaterial({
    map: textures.sparkSprite,
    color: 0xfff2d2,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Crisp police blue side nav beacon + vivid crimson rear taillight bar
  const pNavBlueMat = new THREE.MeshStandardMaterial({
    color: 0x62d0ff,
    emissive: 0x26a8ff,
    emissiveIntensity: 3.8,
    roughness: 0.15,
  });
  const pNavRedMat = new THREE.MeshStandardMaterial({
    color: 0xff3a28,
    emissive: 0xff1e16,
    emissiveIntensity: 3.6,
    roughness: 0.15,
  });
  const pRearCrimsonMat = new THREE.MeshStandardMaterial({
    color: 0xff2c1e,
    emissive: 0xff1a12,
    emissiveIntensity: 4.0,
    roughness: 0.14,
  });

  for (let i = 0; i < aerialSpinnerConfigs.length; i++) {
    const cfg = aerialSpinnerConfigs[i];
    const pGroup = new THREE.Group();

    // Sculpted weathered slate-teal Spinner fuselage + textured front air ducts & amber canopy!
    const pHull = new THREE.Mesh(patrolHullGeo, spinnerPaintMat);
    const pNose = new THREE.Mesh(patrolNoseGeo, spinnerPaintMat);
    pNose.position.set(0, 0.04, -2.55);
    pNose.rotation.x = 0.16;
    const pFrontGrille = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 0.72), spinnerFrontMat);
    pFrontGrille.position.set(0, 0.02, -3.48);
    pFrontGrille.rotation.y = Math.PI;
    const pRearDeck = new THREE.Mesh(patrolRearDeckGeo, spinnerTrimMat);
    pRearDeck.position.set(0, 0.34, 1.48);
    pRearDeck.rotation.x = -0.06;
    const pCanopy = new THREE.Mesh(patrolCanopyGeo, crackedGlassMat);
    pCanopy.position.set(0, 0.44, -0.25);
    pGroup.add(pHull, pNose, pFrontGrille, pRearDeck, pCanopy);

    // Sculpted slate-teal front wheel/turbine pods & twin rear tailfins
    for (const sx of [-1.22, 1.22]) {
      const pod = new THREE.Mesh(patrolPodGeo, spinnerPaintMat);
      pod.position.set(sx, -0.04, -1.62);
      pGroup.add(pod);

      const fin = new THREE.Mesh(patrolFinGeo, spinnerTrimMat);
      fin.position.set(sx * 0.82, 0.58, 1.72);
      fin.rotation.z = sx > 0 ? -0.14 : 0.14;
      pGroup.add(fin);
    }

    // 4 Blinding Warm-White Glowing Underside Hover/Landing Thruster Pads + Belly Glow Halo!
    for (const [ux, uz, sc] of [
      [-0.68, -1.25, 1.05],
      [0.68, -1.25, 1.05],
      [-0.62, 1.15, 0.92],
      [0.62, 1.15, 0.92],
    ]) {
      const pad = new THREE.Mesh(patrolHoverPadGeo, pUndersideThrusterMat);
      pad.position.set(ux, -0.31, uz);
      pad.scale.set(sc, 1, sc * 1.25);
      pGroup.add(pad);
    }
    const underHalo = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 5.2), pUnderHaloMat);
    underHalo.rotation.x = Math.PI / 2;
    underHalo.position.set(0, -0.38, -0.05);
    pGroup.add(underHalo);

    // Crisp Blue Side Nav Lights + Vivid Crimson Rear Taillight Bar
    const navBlueL = new THREE.Mesh(patrolNavGeo, pNavBlueMat);
    navBlueL.position.set(-1.38, 0.16, -0.18);
    const navBlueR = new THREE.Mesh(patrolNavGeo, pNavBlueMat);
    navBlueR.position.set(1.38, 0.16, -0.18);
    const navRedRear = new THREE.Mesh(patrolNavGeo, pNavRedMat);
    navRedRear.position.set(0, 0.72, 1.42);
    const rearBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.24, 0.18), pRearCrimsonMat);
    rearBar.position.set(0, 0.08, 2.42);
    pGroup.add(navBlueL, navBlueR, navRedRear, rearBar);

    // Subtle Additive Glowing Red/White Halation Wake Trail trailing smoothly behind the Spinner!
    const wakeMat = createSpinnerWakeTrailMaterial();
    wakeTrailMats.push(wakeMat);
    const wakeHoriz = new THREE.Mesh(wakeRibbonGeo, wakeMat);
    wakeHoriz.position.set(0, 0.04, 2.45);
    const wakeVert = new THREE.Mesh(wakeRibbonGeo, wakeMat);
    wakeVert.position.set(0, 0.04, 2.45);
    wakeVert.rotation.z = Math.PI / 2;
    wakeVert.scale.set(0.65, 1.0, 1.0);
    pGroup.add(wakeHoriz, wakeVert);

    // Bright White Downward Volumetric Landing Spotlight Cone (Image #1!)
    const coneMat = createSpotlightConeMaterial(cfg.coneCol, 0.26);
    const coneMesh = new THREE.Mesh(patrolConeGeo, coneMat);
    coneMesh.scale.setScalar(cfg.coneScale);
    coneMesh.position.set(0, -11.4 * cfg.coneScale, -2.6 * cfg.coneScale);
    coneMesh.rotation.x = 0.22;
    pGroup.add(coneMesh);

    // Wide horizontal Panavision anamorphic lens-flare streak at bright underside/nose lights
    const flareMat = createAnamorphicFlareMaterial(cfg.flareCol, 0.95);
    flareMats.push(flareMat);
    const flareMesh = new THREE.Mesh(new THREE.PlaneGeometry(cfg.flareW, cfg.flareH), flareMat);
    flareMesh.position.set(0, -0.12, -2.65);
    pGroup.add(flareMesh);

    pGroup.position.set(cfg.cx, cfg.baseY, cfg.cz);
    group.add(pGroup);

    patrolSpinners.push({
      group: pGroup,
      navA: navBlueL,
      navB: navBlueR,
      navRed: navRedRear,
      cfg,
    });
  }

  // --- 7D. Weathered 1982 Vending Machine on Left Sidewalk (x = -19.8, z = 16.5) ---
  const vendGroup = new THREE.Group();
  vendGroup.position.set(-19.8, 0.25, 16.5);
  vendGroup.rotation.y = Math.PI / 2;

  const vendTex = createVendingMachineTexture();
  const vendFrontMat = new THREE.MeshStandardMaterial({
    map: vendTex,
    emissive: new THREE.Color(0xffd296),
    emissiveMap: vendTex,
    emissiveIntensity: 1.35,
    roughness: 0.32,
    metalness: 0.22,
  });
  const vendMesh = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.28, 0.92), [
    darkSteelMat,
    darkSteelMat,
    darkSteelMat,
    darkSteelMat,
    vendFrontMat,
    darkSteelMat,
  ]);
  vendMesh.position.y = 1.14;
  vendMesh.castShadow = true;
  vendGroup.add(vendMesh);

  // Accent Light #5 of 5: Warm tungsten-amber sidewalk glow (strictly <= 5 total city PointLights!)
  const vendLight = new THREE.PointLight(0xffb862, 15, 13, 1.7);
  vendLight.position.set(0, 1.45, 0.95);
  vendGroup.add(vendLight);
  group.add(vendGroup);

  // --- 7E. Bent/Tilted Traffic Signal with Flickering Amber/Red LED (x = -18.5, z = -4.5) ---
  const trafficGroup = new THREE.Group();
  trafficGroup.position.set(-18.5, 0.25, -4.5);
  trafficGroup.rotation.z = -0.24;
  trafficGroup.rotation.x = 0.08;

  const tPole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 6.2, 8), girderMat);
  tPole.position.y = 3.1;
  trafficGroup.add(tPole);

  const tArm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.14), girderMat);
  tArm.position.set(1.2, 5.75, 0);
  trafficGroup.add(tArm);

  const tHousing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.24, 0.36), darkSteelMat);
  tHousing.position.set(2.2, 5.45, 0.1);
  trafficGroup.add(tHousing);

  const trafficRedMat = new THREE.MeshStandardMaterial({
    color: 0xff241c,
    emissive: 0xff1e18,
    emissiveIntensity: 3.2,
  });
  const trafficAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffa620,
    emissive: 0xff9414,
    emissiveIntensity: 3.2,
  });
  const ledGeo = new THREE.CircleGeometry(0.13, 10);
  const redLed = new THREE.Mesh(ledGeo, trafficRedMat);
  redLed.position.set(2.2, 5.78, 0.29);
  const amberLed = new THREE.Mesh(ledGeo, trafficAmberMat);
  amberLed.position.set(2.2, 5.45, 0.29);
  trafficGroup.add(redLed, amberLed);
  group.add(trafficGroup);

  // --- 7F. Metal Road Bollards (Instanced), Jersey Barriers (Instanced) & Concrete Rubble (Instanced) ---
  const bollardCoords = [];
  for (let z = 30; z >= -32; z -= 4.8) {
    bollardCoords.push([-18.55, z]);
    bollardCoords.push([18.55, z]);
  }
  const bollardGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.92, 8);
  const bollardCapGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.12, 8);
  const bollardInst = new THREE.InstancedMesh(bollardGeo, darkSteelMat, bollardCoords.length);
  const bollardCapInst = new THREE.InstancedMesh(bollardCapGeo, trimAmberMat, bollardCoords.length);

  bollardCoords.forEach(([bx, bz], i) => {
    dummy.position.set(bx, 0.46, bz);
    const bent = rand() < 0.22 ? (rand() - 0.5) * 0.38 : 0;
    dummy.rotation.set(bent * 0.5, 0, bent);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx - bent * 0.34, 0.78, bz);
    dummy.updateMatrix();
    bollardCapInst.setMatrixAt(i, dummy.matrix);
  });
  bollardInst.instanceMatrix.needsUpdate = true;
  bollardCapInst.instanceMatrix.needsUpdate = true;
  group.add(bollardInst, bollardCapInst);

  const barrierSpecs = [
    [-16.2, 22.5, 0.18],
    [-16.6, 19.2, -0.08],
    [-15.8, 3.0, 0.25],
    [-16.4, -10.5, -0.15],
    [-15.4, -22.0, 0.32],
    [-16.8, -30.0, 0.05],
    [15.8, 19.5, -0.22],
    [12.2, 6.2, 0.42],
    [12.5, -6.5, -0.18],
    [15.6, -18.5, 0.14],
    [16.2, -28.0, -0.26],
    [-25.0, -42.0, 0.55],
    [25.5, -44.0, -0.48],
    [11.2, 14.2, -0.35],
  ];
  const barrierGeo = new THREE.BoxGeometry(0.75, 0.92, 2.75);
  const barrierInst = new THREE.InstancedMesh(barrierGeo, darkConcreteMat, barrierSpecs.length);
  barrierSpecs.forEach(([x, z, ry], i) => {
    dummy.position.set(x, 0.46, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    barrierInst.setMatrixAt(i, dummy.matrix);
  });
  barrierInst.instanceMatrix.needsUpdate = true;
  group.add(barrierInst);

  const rubbleCount = 150;
  const rubbleGeo = new THREE.DodecahedronGeometry(0.45, 0);
  const rubbleInst = new THREE.InstancedMesh(rubbleGeo, rubbleMat, rubbleCount);
  for (let i = 0; i < rubbleCount; i++) {
    let rx, rz;
    if (i < 80) {
      const side = rand() < 0.5 ? -1 : 1;
      rx = side * (12.5 + rand() * 8.5);
      rz = 26 - rand() * 64;
    } else {
      rx = (rand() - 0.5) * 110;
      rz = -40 - rand() * 85;
    }
    const sx = 0.45 + rand() * 1.65;
    const sy = 0.25 + rand() * 0.95;
    const sz = 0.45 + rand() * 1.65;
    dummy.position.set(rx, sy * 0.22, rz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rubbleInst.setMatrixAt(i, dummy.matrix);
  }
  rubbleInst.instanceMatrix.needsUpdate = true;
  group.add(rubbleInst);

  // --- 7G. Expanded White Rising Ground Steam Plumes across Pitch-Black Wet Asphalt ---
  const manholePositions = [
    new THREE.Vector3(-7.5, 0.02, 16.5),
    new THREE.Vector3(10.5, 0.02, 2.0),
    new THREE.Vector3(-11.0, 0.02, -14.5),
    new THREE.Vector3(8.5, 0.02, -23.5),
    new THREE.Vector3(-3.2, 0.02, 5.5),
    new THREE.Vector3(11.8, 0.02, 18.2),
  ];
  const grateRingGeo = new THREE.CylinderGeometry(0.62, 0.66, 0.035, 16);
  const grateGlowMat = new THREE.MeshStandardMaterial({
    color: 0x101318,
    emissive: 0x6a2c0c,
    emissiveIntensity: 0.42,
    roughness: 0.65,
    metalness: 0.72,
  });
  const grateGlowGeo = new THREE.CircleGeometry(0.48, 16);
  grateGlowGeo.rotateX(-Math.PI / 2);

  for (const mp of manholePositions) {
    const ring = new THREE.Mesh(grateRingGeo, darkSteelMat);
    ring.position.copy(mp);
    group.add(ring);

    const glow = new THREE.Mesh(grateGlowGeo, grateGlowMat);
    glow.position.set(mp.x, mp.y + 0.028, mp.z);
    group.add(glow);

    // Dense billowing white street steam drifting across the wet asphalt
    addSteamCluster(new THREE.Vector3(mp.x, 0.30, mp.z), 9, 5.8, 0.22, 1.15, 0xe2e8ee, 0.32, 1.45);
  }

  // Extra street-level wall exhaust vent steam plumes drifting off the sidewalks
  addSteamCluster(new THREE.Vector3(-21.5, 1.4, 2.5), 7, 4.8, 0.25, 0.95, 0xdce4ea, 0.28, 1.35);
  addSteamCluster(new THREE.Vector3(21.2, 1.6, -18.0), 7, 5.2, 0.24, 1.0, 0xdce4ea, 0.28, 1.35);
  addSteamCluster(new THREE.Vector3(-20.8, 1.4, -26.0), 6, 5.0, 0.23, 1.05, 0xdce4ea, 0.26, 1.4);

  // ---------------------------------------------------------------------------
  // 8. REAL-TIME ANIMATION UPDATE LOOP
  // ---------------------------------------------------------------------------
  function update(time, battleState = {}) {
    const {
      godzillaGlow = 0.25,
      ghidorahGlow = 0.35,
      clashGlow = 0.0,
      godzillaEmitPos,
      ghidorahEmitPos,
      clashPos,
    } = battleState;

    // 1. Update Pitch-Black Wet Asphalt SSR & Raindrop Ripple Shaders
    for (let i = 0; i < roadUniformsList.length; i++) {
      const u = roadUniformsList[i];
      u.uTime.value = time;
      u.uGodzillaGlow.value = godzillaGlow;
      u.uGhidorahGlow.value = ghidorahGlow;
      u.uClashGlow.value = clashGlow;
      if (godzillaEmitPos) u.uGodzillaPos.value.copy(godzillaEmitPos);
      if (ghidorahEmitPos) u.uGhidorahPos.value.copy(ghidorahEmitPos);
      if (clashPos) u.uClashPos.value.copy(clashPos);
    }

    // 2. Update Massive Smog-Veiled Wall Projection Monitor Shaders
    for (let i = 0; i < wallProjectionMats.length; i++) {
      wallProjectionMats[i].uniforms.uTime.value = time;
    }

    // 3. Update Anamorphic Headlight Flare & Spinner Halation Wake Trail Shaders
    for (let i = 0; i < flareMats.length; i++) {
      flareMats[i].uniforms.uTime.value = time;
    }
    for (let i = 0; i < wakeTrailMats.length; i++) {
      wakeTrailMats[i].uniforms.uTime.value = time;
    }
    if (panAmGlowMat) {
      panAmGlowMat.emissiveIntensity = 1.44 + 0.14 * Math.sin(time * 9.2);
    }

    // 4. Weathered Incandescent Sign Flicker, Ballast Buzz & Dead-Bulb Stutter
    for (let i = 0; i < animatedNeonSigns.length; i++) {
      const s = animatedNeonSigns[i];
      let mult = 0.93 + 0.07 * Math.sin(time * s.speed + s.phase);
      if (s.faulty) {
        const burst = Math.sin(time * 29.0 + s.phase * 4.0) * Math.sin(time * s.stutterRate + s.phase);
        if (burst > 0.64) mult *= 0.14;
        else if (burst > 0.48) mult *= 0.58;
      }
      s.mat.emissiveIntensity = s.baseIntensity * mult;
    }

    // 5. Blinking Red & Amber Aviation Warning Beacons
    for (let i = 0; i < aviationBeacons.length; i++) {
      const b = aviationBeacons[i];
      const wave = 0.5 + 0.5 * Math.sin(time * (b.amber ? 1.9 : 2.5) + b.phase);
      const pulse = wave * wave * wave * wave;
      b.mat.emissiveIntensity = 0.20 + pulse * (b.amber ? 3.4 : 4.2);
    }

    // 6. Battle-Damaged Skyscraper Interior Fire Core & Refinery Flare Flicker
    for (let i = 0; i < fireCoreMats.length; i++) {
      const f = fireCoreMats[i];
      f.mat.emissiveIntensity =
        f.base * (0.82 + 0.18 * Math.sin(time * 11.5 + f.phase) + 0.12 * Math.sin(time * 23.0 + f.phase * 2.0));
    }

    // 7. White Dragon Noodle Bar: Noren & Vinyl Tarp Storm Sway, Fluorescent Hum, Dual Lights & Rain Patrons
    for (let i = 0; i < animatedNorenMeshes.length; i++) {
      const nm = animatedNorenMeshes[i];
      nm.mesh.rotation.x = Math.sin(time * 2.8 + nm.phase) * 0.055 + Math.sin(time * 6.3 + nm.phase) * 0.024;
    }
    for (let i = 0; i < animatedVinylTarps.length; i++) {
      const vt = animatedVinylTarps[i];
      const sway = Math.sin(time * 2.1 + vt.phase) * 0.032 + Math.sin(time * 5.4 + vt.phase) * 0.012;
      if (vt.axis === 'x') vt.mesh.rotation.x = vt.base + sway;
      else vt.mesh.rotation.z = vt.base + sway;
    }
    for (let i = 0; i < animatedFluorTubes.length; i++) {
      const ft = animatedFluorTubes[i];
      let mult = 0.96 + 0.04 * Math.sin(time * 24.0 + ft.phase);
      if (ft.flickery && Math.sin(time * 31.0) * Math.sin(time * 4.3) > 0.78) mult = 0.42;
      ft.mat.emissiveIntensity = ft.base * mult;
    }
    yataiLight.intensity = 19 + Math.sin(time * 7.4) * 2.4;
    yataiTealLight.intensity = 6.2 + Math.sin(time * 13.5 + 1.2) * 0.6;

    for (let i = 0; i < animatedPatrons.length; i++) {
      const ap = animatedPatrons[i];
      ap.upper.rotation.x = 0.18 + Math.sin(time * 1.6 + ap.phase) * 0.05;
    }
    for (let i = 0; i < animatedPedestrians.length; i++) {
      const ped = animatedPedestrians[i];
      ped.group.position.y = ped.baseY + Math.abs(Math.sin(time * 2.2 + ped.phase)) * ped.walkAmp * 0.45;
      ped.umbGroup.rotation.z = ped.baseTilt + Math.sin(time * 1.8 + ped.phase) * 0.045;
    }

    // 8. Wrecked Foreground Spinner: Warm Amber/Crimson Strobe, Flickering Headlight Beam & Hood Sparks
    const strobePhase = Math.sin(time * 10.5);
    const redOn = strobePhase > 0;
    const sharpFlash = Math.abs(Math.sin(time * 21.0)) > 0.34 ? 1.0 : 0.14;
    strobeRedMat.emissiveIntensity = redOn ? 4.4 * sharpFlash : 0.18;
    strobeAmberMat.emissiveIntensity = !redOn ? 4.4 * sharpFlash : 0.18;
    spinnerStrobeLight.color.setHex(redOn ? 0xe02818 : 0xff8c24);
    spinnerStrobeLight.intensity = 24 * sharpFlash;
    thrusterMat.emissiveIntensity = 2.6 + 1.0 * Math.sin(time * 16.0) * Math.sin(time * 4.7);

    const hlFail = Math.sin(time * 27.0) * Math.sin(time * 6.4) > 0.68;
    headlightMat.emissiveIntensity = hlFail ? 0.35 : 3.2;
    wreckedBeamMat.uniforms.uOpacity.value = hlFail ? 0.025 : 0.16;
    wreckedFlareMat.uniforms.uIntensity.value = hlFail ? 0.12 : 0.62;

    for (let i = 0; i < spinnerSparks.length; i++) {
      const sp = spinnerSparks[i];
      const life = (time * 1.45 + sp.phase) % 1.0;
      const burstGate = Math.sin(time * 3.1 + i) > 0.25;
      sp.mesh.visible = burstGate && life < 0.45;
      if (sp.mesh.visible) {
        sp.mesh.position.set(
          sp.origin.x + sp.vel.x * life,
          sp.origin.y + sp.vel.y * life - 3.6 * life * life,
          sp.origin.z + sp.vel.z * life
        );
        sp.mesh.scale.setScalar(1.0 - life * 1.8);
      }
    }

    // 9. 4 Aerial Cruising Patrol Spinners gliding smoothly with banked turns & nav strobes
    for (let i = 0; i < patrolSpinners.length; i++) {
      const ps = patrolSpinners[i];
      const c = ps.cfg;
      const ang = time * c.speed + c.phase;
      const nextAng = ang + (c.speed >= 0 ? 0.05 : -0.05);

      const px = c.cx + Math.sin(ang) * c.rx;
      const pz = c.cz + Math.cos(ang * 0.72) * c.rz;
      const py = c.baseY + Math.sin(time * 0.75 + c.phase * 2.0) * c.ampY;

      const nextPx = c.cx + Math.sin(nextAng) * c.rx;
      const nextPz = c.cz + Math.cos(nextAng * 0.72) * c.rz;

      ps.group.position.set(px, py, pz);
      ps.group.rotation.y = Math.atan2(nextPx - px, nextPz - pz) + Math.PI;
      ps.group.rotation.z = -Math.cos(ang) * 0.14 * (c.speed >= 0 ? 1 : -1);

      const navToggle = Math.sin(time * 8.5 + i * 1.7) > 0;
      ps.navA.visible = navToggle;
      ps.navB.visible = !navToggle;
      if (ps.navRed) ps.navRed.visible = Math.sin(time * 5.2 + i * 2.3) > -0.25;
    }

    // 10. Bent Traffic Signal Flickering Amber/Red LED
    const sigBlink = Math.sin(time * 5.2) > -0.15;
    trafficAmberMat.emissiveIntensity = sigBlink ? 3.5 : 0.15;
    trafficRedMat.emissiveIntensity = Math.sin(time * 19.0) > 0.6 ? 0.35 : 3.0;

    // 11. Animated Billowing White Ground Steam Plumes (Manholes, Yatai, Spinner Hood, Wall Vents)
    for (let i = 0; i < steamParticles.length; i++) {
      const p = steamParticles[i];
      const life = (time * p.speed + p.phase) % 1.0;
      const swayX = Math.sin(time * 1.15 + p.phase * 12.0) * p.radius * life + p.driftX * life;
      const swayZ = Math.cos(time * 0.95 + p.phase * 9.0) * p.radius * life;
      p.sprite.position.set(p.origin.x + swayX, p.origin.y + life * p.heightSpan, p.origin.z + swayZ);
      const sc = p.baseScale * (0.72 + life * 2.15);
      p.sprite.scale.set(sc, sc, 1);
      const fade = Math.sin(life * Math.PI);
      p.mat.opacity = p.baseOpacity * fade;
    }
  }

  return {
    group,
    update,
    burningSites,
    walkwayBounds: {
      xMin: 13.5,
      xMax: 21.0,
      zMin: -13.0,
      zMax: 24.0,
      y: 4.8,
      rampZStart: 24.0,
      rampZEnd: 32.0,
      rampXMin: 14.0,
      rampXMax: 19.5,
    },
  };
}
