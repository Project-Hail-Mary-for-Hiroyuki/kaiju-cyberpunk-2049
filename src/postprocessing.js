import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * 1982 Blade Runner Final Cut 35mm Anamorphic Miniature Film Shader:
 * - Dynamic Auto-Exposure with deep chiaroscuro shadow toe
 * - Horizontal Anamorphic Lens Flare streaks off HDR highlights (Spinner lamps, searchlights, beams!)
 * - 35mm Film Halation & ACES Filmic Tone Mapping
 * - Restrained Analog Color Grade (sooty charcoal blacks, cold steel-blue shadows, warm amber highlights)
 * - Subtle screen-space acid raindrops, fine 35mm film grain, and optical vignette
 */
const ImaxCinematicShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uExposure: { value: 1.02 },
    uRainStrength: { value: 0.42 },
    uFlashChroma: { value: 0.0 },
    uGlowTint: { value: new THREE.Color(0x9ec4dc) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uExposure;
    uniform float uRainStrength;
    uniform float uFlashChroma;
    uniform vec3 uGlowTint;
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

    vec3 rainLayer(vec2 uv, float t, float scale) {
      vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
      vec2 st = uv * aspect * scale;
      vec2 grid = vec2(2.2, 0.85);
      st *= grid;
      float colId = floor(st.x);
      st.y += hash12(vec2(colId, scale)) * 12.0 + t * (0.28 + hash12(vec2(colId, 7.1)) * 0.25);

      vec2 id = floor(st);
      vec2 gv = fract(st) - 0.5;
      vec2 rnd = hash22(id + scale * 17.0);

      float keep = step(0.58, rnd.x);
      float x = (rnd.x - 0.5) * 0.65 + sin(st.y * 2.5 + rnd.y * 6.28) * 0.08;
      float y = -sin(t * (0.6 + rnd.y) + rnd.x * 6.28) * 0.24;
      vec2 dropPos = (gv - vec2(x, y)) / grid;
      float dropDist = length(dropPos);
      float drop = smoothstep(0.052, 0.015, dropDist) * keep;

      vec2 trailPos = (gv - vec2(x, fract(gv.y * 6.0) * 0.15)) / grid;
      float trail = smoothstep(0.020, 0.008, length(trailPos)) * smoothstep(y, y + 0.42, gv.y) * keep * 0.40;

      vec2 offset = dropPos * drop * 2.0 + trailPos * trail * 0.7;
      return vec3(offset, clamp(drop + trail, 0.0, 1.0));
    }

    vec3 acesToneMap(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      // Subtle 35mm anamorphic optical barrel distortion
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      vec2 uv = 0.5 + centered * (0.986 + 0.020 * r2);

      // Rain droplets biased toward lens perimeter
      float edgeMask = smoothstep(0.14, 0.54, length(centered));
      vec2 rainOffset = vec2(0.0);
      float dropMask = 0.0;
      if (uRainStrength > 0.01) {
        vec3 r1 = rainLayer(uv, uTime * 0.9, 5.5);
        vec3 r2 = rainLayer(uv + 0.37, uTime * 0.65, 9.5);
        float w = uRainStrength * (0.24 + 0.74 * edgeMask);
        rainOffset = (r1.xy + r2.xy * 0.6) * w * 0.16;
        dropMask = (r1.z + r2.z * 0.5) * w;
      }

      vec2 sampleUV = clamp(uv - rainOffset, 0.002, 0.998);

      // Subtle optical chromatic aberration
      float ca = (0.00055 + uFlashChroma * 0.0009) * (0.25 + 1.4 * r2);
      vec2 caDir = normalize(centered + vec2(0.0001)) * ca;
      float r = texture2D(tDiffuse, clamp(sampleUV + caDir, 0.002, 0.998)).r;
      float g = texture2D(tDiffuse, sampleUV).g;
      float b = texture2D(tDiffuse, clamp(sampleUV - caDir, 0.002, 0.998)).b;
      vec3 hdr = clamp(vec3(r, g, b), vec3(0.0), vec3(24.0));

      // Horizontal Anamorphic Lens Flare Streak (1982 Panavision C-Series glass signature!)
      vec3 anamorphic = vec3(0.0);
      float stepX = 1.0 / max(640.0, uResolution.x);
      for (int i = -4; i <= 4; i++) {
        if (i == 0) continue;
        float fi = float(i);
        vec2 off = vec2(fi * stepX * 9.5, 0.0);
        vec3 s = clamp(texture2D(tDiffuse, clamp(sampleUV + off, 0.002, 0.998)).rgb, vec3(0.0), vec3(12.0));
        float lumS = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float bright = max(0.0, lumS - 1.15);
        float w = exp(-abs(fi) * 0.42);
        // Subtle steel-blue / warm-amber anamorphic tint depending on source color
        vec3 streakTint = mix(vec3(0.55, 0.78, 1.05), vec3(1.15, 0.78, 0.42), smoothstep(0.0, 0.6, s.r - s.b));
        anamorphic += streakTint * bright * w;
      }
      hdr += anamorphic * 0.042;

      // Specular glint on lens droplets
      hdr += uGlowTint * dropMask * 0.036;

      // Dynamic Auto-Exposure
      hdr *= uExposure;

      // ACES Filmic Tone Mapping
      vec3 col = acesToneMap(hdr);

      // 1982 Blade Runner Final Cut Analog Film Grade:
      // Deep crushed charcoal-slate shadow toe, muted saturation, warm tungsten highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Slight analog desaturation (kills digital CG neon look!)
      col = mix(vec3(lum), col, 0.86);
      // Split-tone: cool steel-slate shadows (#7aa8cc bias) -> warm tungsten-amber highlights (#ffbe6b bias)
      vec3 shadowTint = vec3(0.86, 0.96, 1.08);
      vec3 highTint = vec3(1.08, 1.00, 0.90);
      col *= mix(shadowTint, highTint, smoothstep(0.06, 0.72, lum));

      // Deep film shadow contrast S-curve
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.24);
      // Crush extreme bottom shadow floor slightly for rich obsidian darks
      col = max(col - vec3(0.008), vec3(0.0)) * 1.01;

      // Analog 35mm optical vignette
      float vig = smoothstep(0.95, 0.26, length(centered * vec2(1.06, 1.15)));
      col *= mix(0.52, 1.0, vig);

      // Ultra-subtle fine film grain (reduced so dark shadows & cockpit stay crisp and clean)
      float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 513.0) - 0.5) * 0.0075;
      col += grain * (0.85 - lum * 0.45);

      col = pow(max(col, 0.00001), vec3(1.0 / 2.2));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createPostProcessing(renderer, scene, camera) {
  const width = window.innerWidth;
  const height = window.innerHeight;

  const renderTarget = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    samples: 0,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Film halation & highlight bloom (strong on true >1.05 HDR lights while leaving deep shadows untouched!)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.34,  // lush 35mm halation glow
    0.44,  // soft analog spread radius
    1.05   // HDR threshold (strictly preserves dark obsidian shadows!)
  );
  composer.addPass(bloomPass);

  const imaxPass = new ShaderPass(ImaxCinematicShader);
  imaxPass.uniforms.uResolution.value.set(width, height);
  composer.addPass(imaxPass);

  let currentExposure = 0.98;
  let rainEnabled = true;

  function resize(w, h) {
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    imaxPass.uniforms.uResolution.value.set(w, h);
  }

  function setRainEnabled(enabled) {
    rainEnabled = enabled;
  }

  function update(time, dt, battleState) {
    const { godzillaGlow = 0.25, ghidorahGlow = 0.3, clashGlow = 0.0 } = battleState;

    const gGlow = Number.isFinite(godzillaGlow) ? godzillaGlow : 0.25;
    const kGlow = Number.isFinite(ghidorahGlow) ? ghidorahGlow : 0.3;
    const cGlow = Number.isFinite(clashGlow) ? clashGlow : 0.0;
    if (!Number.isFinite(currentExposure)) currentExposure = 0.98;

    const sceneEnergy = gGlow * 0.22 + kGlow * 0.22 + cGlow * 0.48;
    const targetExposure = THREE.MathUtils.clamp(1.04 - sceneEnergy * 0.30, 0.68, 1.06);
    const adaptRate = targetExposure < currentExposure ? 4.5 : 2.0;
    currentExposure = THREE.MathUtils.lerp(currentExposure, targetExposure, THREE.MathUtils.clamp(dt * adaptRate, 0, 1));

    imaxPass.uniforms.uTime.value = time;
    imaxPass.uniforms.uExposure.value = currentExposure;
    imaxPass.uniforms.uRainStrength.value = rainEnabled ? 0.42 : 0.0;
    imaxPass.uniforms.uFlashChroma.value = cGlow * 0.55 + Math.max(gGlow, kGlow) * 0.14;

    const tint = imaxPass.uniforms.uGlowTint.value;
    tint.setRGB(
      0.55 + kGlow * 0.45,
      0.66 + gGlow * 0.14 + kGlow * 0.12,
      0.78 - kGlow * 0.24 + gGlow * 0.22
    );

    bloomPass.strength = 0.32 + cGlow * 0.14 + Math.max(gGlow, kGlow) * 0.07;

    return currentExposure;
  }

  return {
    composer,
    resize,
    update,
    setRainEnabled,
    getRainEnabled: () => rainEnabled,
    getExposure: () => currentExposure,
  };
}
