/**
 * 100% Procedural Web Audio API Surround Soundscape for Spinner Aerial Tour
 * Zero external audio files — real-time synthesis routed through a master
 * DynamicsCompressorNode (cinematic limiter) and procedural canyon reverb:
 *  1. Spinner Anti-Gravity Hover Engine (50-110Hz sub/triangle + bandpass drone, speed-reactive)
 *  2. Acid Rain on Cockpit Canopy vs Open Air (pink noise, muffled interior vs open wind on C toggle)
 *  3. Distant Rolling Thunder (random 10-25s + lightning/clash synced, deep 60-180Hz LP + feedback echo)
 *  4. Godzilla (-0.0) Deep Metallic Roar (FM sawtooth + rumble noise, 3D distance air-absorption & reverb)
 *  5. King Ghidorah Metallic Alien Shriek + Beam Clash 40-70Hz Sub-Bass Plasma Shockwave
 */
export function createCinematicAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let reverbNode = null;
  let muted = false;
  let unlocked = false;

  // Continuous nodes
  let engSubOsc = null;
  let engTriOsc = null;
  let engNoiseFilter = null;
  let engGain = null;

  let rainPatterFilter = null;
  let rainBodyFilter = null;
  let rainMasterFilter = null;
  let rainGain = null;

  let clashSubOsc = null;
  let clashSubGain = null;
  let clashCrackleFilter = null;
  let clashCrackleGain = null;

  let whiteBuf = null;
  let pinkBuf = null;
  let nextThunderTime = 9.0;

  function buildNoiseBuffers(audioCtx) {
    const len = audioCtx.sampleRate * 3;
    // White noise buffer
    const wBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) wData[i] = Math.random() * 2 - 1;

    // Paul Kellet Pink Noise buffer (rich organic rain & wind texture!)
    const pBuf = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const pData = pBuf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;
      }
    }
    return { wBuf, pBuf };
  }

  function buildCanyonReverb(audioCtx) {
    // 2.8s dark skyscraper-canyon impulse response (smooth exponential low-passed decay)
    const sr = audioCtx.sampleRate;
    const len = Math.floor(sr * 2.8);
    const ir = audioCtx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.6);
        const raw = (Math.random() * 2 - 1) * env;
        // One-pole low-pass inside IR so reverb tail sounds dark & monumental, never metallic/harsh
        prev = prev * 0.72 + raw * 0.28;
        d[i] = prev * 0.65;
      }
    }
    const conv = audioCtx.createConvolver();
    conv.buffer = ir;
    return conv;
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
      const bufs = buildNoiseBuffers(ctx);
      whiteBuf = bufs.wBuf;
      pinkBuf = bufs.pBuf;

      // Master DynamicsCompressorNode (cinematic glue + anti-clipping limiter!)
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 14;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.22;

      // Gentle master warm tilt EQ (tames harsh highs above 5.5kHz)
      const masterHiCut = ctx.createBiquadFilter();
      masterHiCut.type = 'lowpass';
      masterHiCut.frequency.value = 6800;
      masterHiCut.Q.value = 0.5;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0.0001 : 0.48;

      masterHiCut.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Shared Canyon Reverb Bus
      reverbNode = buildCanyonReverb(ctx);
      const reverbReturn = ctx.createGain();
      reverbReturn.gain.value = 0.42;
      reverbNode.connect(reverbReturn);
      reverbReturn.connect(masterHiCut);

      // =====================================================================
      // TRACK 1: SPINNER ANTI-GRAVITY HOVER ENGINE (50-110Hz Drone + Speed)
      // =====================================================================
      engGain = ctx.createGain();
      engGain.gain.value = 0.24;

      const engWarmLP = ctx.createBiquadFilter();
      engWarmLP.type = 'lowpass';
      engWarmLP.frequency.value = 210;
      engWarmLP.Q.value = 1.2;

      engSubOsc = ctx.createOscillator();
      engSubOsc.type = 'sine';
      engSubOsc.frequency.value = 56;

      engTriOsc = ctx.createOscillator();
      engTriOsc.type = 'triangle';
      engTriOsc.frequency.value = 84;
      const triGain = ctx.createGain();
      triGain.gain.value = 0.36;

      const engNoiseSrc = ctx.createBufferSource();
      engNoiseSrc.buffer = whiteBuf;
      engNoiseSrc.loop = true;
      engNoiseFilter = ctx.createBiquadFilter();
      engNoiseFilter.type = 'bandpass';
      engNoiseFilter.frequency.value = 115;
      engNoiseFilter.Q.value = 2.2;
      const engNoiseGain = ctx.createGain();
      engNoiseGain.gain.value = 0.32;

      engSubOsc.connect(engWarmLP);
      engTriOsc.connect(triGain);
      triGain.connect(engWarmLP);
      engNoiseSrc.connect(engNoiseFilter);
      engNoiseFilter.connect(engNoiseGain);
      engNoiseGain.connect(engWarmLP);
      engWarmLP.connect(engGain);
      engGain.connect(masterHiCut);

      engSubOsc.start();
      engTriOsc.start();
      engNoiseSrc.start();

      // =====================================================================
      // TRACK 2: ACID RAIN ON COCKPIT CANOPY vs OPEN AIR (Pink Noise)
      // =====================================================================
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = pinkBuf;
      rainSrc.loop = true;

      // Glass droplet patter band (1500-3800Hz)
      rainPatterFilter = ctx.createBiquadFilter();
      rainPatterFilter.type = 'bandpass';
      rainPatterFilter.frequency.value = 2400;
      rainPatterFilter.Q.value = 0.85;
      const patterGain = ctx.createGain();
      patterGain.gain.value = 0.42;

      // Subtle rain gust LFO modulation
      const rainLfo = ctx.createOscillator();
      rainLfo.frequency.value = 0.23;
      const rainLfoGain = ctx.createGain();
      rainLfoGain.gain.value = 0.08;
      rainLfo.connect(rainLfoGain);
      rainLfoGain.connect(patterGain.gain);
      rainLfo.start();

      // Ambient rain body wash
      rainBodyFilter = ctx.createBiquadFilter();
      rainBodyFilter.type = 'bandpass';
      rainBodyFilter.frequency.value = 680;
      rainBodyFilter.Q.value = 0.6;
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.46;

      // Cockpit ON/OFF master acoustic filter (muffled interior glass vs open sky wind!)
      rainMasterFilter = ctx.createBiquadFilter();
      rainMasterFilter.type = 'lowpass';
      rainMasterFilter.frequency.value = 1850;
      rainMasterFilter.Q.value = 0.7;

      rainGain = ctx.createGain();
      rainGain.gain.value = 0.24;

      rainSrc.connect(rainPatterFilter);
      rainPatterFilter.connect(patterGain);
      patterGain.connect(rainMasterFilter);

      rainSrc.connect(rainBodyFilter);
      rainBodyFilter.connect(bodyGain);
      bodyGain.connect(rainMasterFilter);

      rainMasterFilter.connect(rainGain);
      rainGain.connect(masterHiCut);
      rainSrc.start();

      // =====================================================================
      // TRACK 5B: BEAM CLASH SUB-BASS SHOCKWAVE (40-70Hz) & PLASMA CRACKLE
      // =====================================================================
      clashSubOsc = ctx.createOscillator();
      clashSubOsc.type = 'sine';
      clashSubOsc.frequency.value = 50;
      clashSubGain = ctx.createGain();
      clashSubGain.gain.value = 0.0001;
      clashSubOsc.connect(clashSubGain);
      clashSubGain.connect(masterHiCut);
      clashSubOsc.start();

      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = whiteBuf;
      crackleSrc.loop = true;
      clashCrackleFilter = ctx.createBiquadFilter();
      clashCrackleFilter.type = 'bandpass';
      clashCrackleFilter.frequency.value = 1150;
      clashCrackleFilter.Q.value = 1.6;
      clashCrackleGain = ctx.createGain();
      clashCrackleGain.gain.value = 0.0001;
      crackleSrc.connect(clashCrackleFilter);
      clashCrackleFilter.connect(clashCrackleGain);
      clashCrackleGain.connect(masterHiCut);
      clashCrackleGain.connect(reverbNode);
      crackleSrc.start();

      unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  function unlock() {
    return ensureContext();
  }

  function setMuted(isMuted) {
    muted = !!isMuted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.48, ctx.currentTime, 0.06);
    }
  }

  // =========================================================================
  // TRACK 3: DISTANT ROLLING THUNDER (60-180Hz LP + Canyon Feedback Echo)
  // =========================================================================
  function triggerThunder(intensity = 0.85) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !whiteBuf) return;
    const now = ctx.currentTime;
    const dur = 3.8 + Math.random() * 1.6;

    const src = ctx.createBufferSource();
    src.buffer = whiteBuf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(165 * intensity, now);
    lp.frequency.exponentialRampToValueAtTime(58, now + dur);
    lp.Q.value = 1.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.11 * intensity, now + 0.65);
    env.gain.linearRampToValueAtTime(0.19 * intensity, now + 1.15); // secondary canyon crack!
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    // Canyon feedback delay for long rolling tail
    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.42 + Math.random() * 0.18;
    const fb = ctx.createGain();
    fb.gain.value = 0.46;
    const fbLP = ctx.createBiquadFilter();
    fbLP.type = 'lowpass';
    fbLP.frequency.value = 120;

    src.connect(lp);
    lp.connect(env);
    env.connect(compressor);
    env.connect(delay);
    delay.connect(fbLP);
    fbLP.connect(fb);
    fb.connect(delay);
    fbLP.connect(reverbNode);

    src.start(now);
    src.stop(now + dur + 0.2);
  }

  // =========================================================================
  // TRACK 4: GODZILLA (-0.0) DEEP METALLIC ROAR (FM Saw + Distance Air-LP)
  // =========================================================================
  function triggerGodzillaRoar(distanceMeters = 90) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !whiteBuf) return;
    const now = ctx.currentTime;
    const dur = 3.2;

    // 3D spatial distance attenuation & realistic atmospheric lowpass air absorption
    const distNorm = Math.max(0, Math.min(1, (distanceMeters - 28) / 145));
    const gainScale = Math.max(0.18, 1.0 - distNorm * 0.68);
    const airCutoff = 2100 - distNorm * 1650; // Farther = deeper seismic rumble only!

    // FM Carrier (low growling sawtooth) + Metallic Modulator
    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(142, now);
    carrier.frequency.exponentialRampToValueAtTime(175, now + 0.35);
    carrier.frequency.exponentialRampToValueAtTime(62, now + 2.5);
    carrier.frequency.exponentialRampToValueAtTime(44, now + dur);

    const modOsc = ctx.createOscillator();
    modOsc.type = 'triangle';
    modOsc.frequency.setValueAtTime(295, now);
    modOsc.frequency.exponentialRampToValueAtTime(118, now + dur);
    const modDepth = ctx.createGain();
    modDepth.gain.setValueAtTime(110, now);
    modDepth.gain.exponentialRampToValueAtTime(24, now + dur);
    modOsc.connect(modDepth);
    modDepth.connect(carrier.frequency);

    // Guttural breath noise component
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = whiteBuf;
    nSrc.loop = true;
    const nBand = ctx.createBiquadFilter();
    nBand.type = 'bandpass';
    nBand.frequency.setValueAtTime(380, now);
    nBand.frequency.exponentialRampToValueAtTime(130, now + dur);
    nBand.Q.value = 1.8;
    const nGain = ctx.createGain();
    nGain.gain.value = 0.42;
    nSrc.connect(nBand);
    nBand.connect(nGain);

    // Air-absorption distance filter + dry/wet reverb split
    const airLP = ctx.createBiquadFilter();
    airLP.type = 'lowpass';
    airLP.frequency.value = airCutoff;
    airLP.Q.value = 0.9;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.32 * gainScale, now + 0.28);
    env.gain.setValueAtTime(0.28 * gainScale, now + 1.35);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.35 + distNorm * 0.55; // Distant roar echoes more in canyon!

    carrier.connect(airLP);
    nGain.connect(airLP);
    airLP.connect(env);
    env.connect(compressor);
    env.connect(wetSend);
    wetSend.connect(reverbNode);

    carrier.start(now);
    modOsc.start(now);
    nSrc.start(now);
    carrier.stop(now + dur + 0.1);
    modOsc.stop(now + dur + 0.1);
    nSrc.stop(now + dur + 0.1);
  }

  // =========================================================================
  // TRACK 5A: KING GHIDORAH METALLIC ALIEN SHRIEK ("Biiii... Kiiii...")
  // =========================================================================
  function triggerGhidorahShriek(distanceMeters = 95) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !whiteBuf) return;
    const now = ctx.currentTime;
    const dur = 2.4;

    const distNorm = Math.max(0, Math.min(1, (distanceMeters - 30) / 145));
    const gainScale = Math.max(0.14, 1.0 - distNorm * 0.65);

    // Eerie metallic FM warble (kept smoothly EQ'd below 2.8kHz so it's haunting, never piercing!)
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(1280, now + 0.32);
    osc.frequency.exponentialRampToValueAtTime(620, now + 1.15);
    osc.frequency.exponentialRampToValueAtTime(980, now + 1.55);
    osc.frequency.exponentialRampToValueAtTime(420, now + dur);

    const vib = ctx.createOscillator();
    vib.frequency.value = 26; // Alien trill warble
    const vibGain = ctx.createGain();
    vibGain.gain.value = 55;
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);

    // Sweeping high-Q metallic bandpass noise
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = whiteBuf;
    nSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(720, now + dur);
    bp.Q.value = 4.5;

    const toneLP = ctx.createBiquadFilter();
    toneLP.type = 'lowpass';
    toneLP.frequency.value = 2600 - distNorm * 1200;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.16 * gainScale, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.09 * gainScale, now + 1.2);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.55 + distNorm * 0.4;

    osc.connect(toneLP);
    nSrc.connect(bp);
    bp.connect(toneLP);
    toneLP.connect(env);
    env.connect(compressor);
    env.connect(wetSend);
    wetSend.connect(reverbNode);

    osc.start(now);
    vib.start(now);
    nSrc.start(now);
    osc.stop(now + dur + 0.1);
    vib.stop(now + dur + 0.1);
    nSrc.stop(now + dur + 0.1);
  }

  /**
   * Continuous per-frame modulation for Engine, Rain Acoustics, Random Thunder & Beam Clash Sub-Bass
   */
  function update(time, dt, params) {
    if (!unlocked || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const {
      speed = 0,
      accel = 0,
      cockpitVisible = true,
      clashGlow = 0,
      clashDistance = 85,
    } = params;

    // 1. Speed-reactive Spinner Hover Engine (50Hz-110Hz smooth sweep)
    const speedFactor = Math.min(1, speed / 34.0);
    const accelBoost = Math.min(0.35, Math.abs(accel) * 0.015);
    const subFreq = 52 + speedFactor * 36 + accelBoost * 24;
    const triFreq = subFreq * 1.5;
    engSubOsc.frequency.setTargetAtTime(subFreq, now, 0.10);
    engTriOsc.frequency.setTargetAtTime(triFreq, now, 0.10);
    engNoiseFilter.frequency.setTargetAtTime(105 + speedFactor * 190 + accelBoost * 110, now, 0.12);
    engGain.gain.setTargetAtTime(0.21 + speedFactor * 0.11, now, 0.10);

    // 2. Cockpit ON (muffled interior rain on glass) vs Cockpit OFF (raw open-air rain & wind!)
    const targetRainLP = cockpitVisible ? 1650 : 4900;
    const targetRainVol = cockpitVisible ? 0.22 : 0.30;
    rainMasterFilter.frequency.setTargetAtTime(targetRainLP, now, 0.14);
    rainGain.gain.setTargetAtTime(targetRainVol, now, 0.14);
    rainPatterFilter.frequency.setTargetAtTime(cockpitVisible ? 2250 + speedFactor * 450 : 3100 + speedFactor * 600, now, 0.15);

    // 3. Distant Random Rolling Thunder (every 10-25 seconds)
    if (time >= nextThunderTime) {
      triggerThunder(0.65 + Math.random() * 0.45);
      nextThunderTime = time + 10.5 + Math.random() * 14.5;
    }

    // 4. Mid-Air Beam Clash 40-70Hz Seismic Sub-Bass + Plasma Crackle (distance-scaled!)
    const cDistScale = Math.max(0.25, 1.0 - Math.max(0, clashDistance - 25) / 150);
    if (clashGlow > 0.04) {
      const subPulse = 46 + Math.sin(time * 9.5) * 10 + clashGlow * 12;
      clashSubOsc.frequency.setTargetAtTime(subPulse, now, 0.06);
      clashSubGain.gain.setTargetAtTime(clashGlow * 0.32 * cDistScale, now, 0.08);
      clashCrackleFilter.frequency.setTargetAtTime(880 + Math.sin(time * 18) * 320, now, 0.06);
      clashCrackleGain.gain.setTargetAtTime(clashGlow * 0.15 * cDistScale, now, 0.08);
    } else {
      clashSubGain.gain.setTargetAtTime(0.0001, now, 0.15);
      clashCrackleGain.gain.setTargetAtTime(0.0001, now, 0.15);
    }
  }

  return {
    unlock,
    setMuted,
    isMuted: () => muted,
    isUnlocked: () => unlocked,
    update,
    triggerThunder,
    triggerGodzillaRoar,
    triggerGhidorahShriek,
  };
}
