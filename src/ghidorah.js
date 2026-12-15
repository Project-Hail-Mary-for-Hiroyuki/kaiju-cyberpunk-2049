import * as THREE from 'three';

/**
 * Procedural King Ghidorah ("Monster Zero")
 * Smoked-Gold / Antique-Bronze Heavy Armored Design.
 * Built 100% from sculpted Three.js procedural geometry and custom GLSL shaders.
 * 1 unit = 1 meter | Colossal wall-like wings (~156m wingspan) | +35% thicker muscular 3 necks
 * with overlapping ribbed belly scutes & continuous dorsal spike ridges | Radial 11-horn crowned heads | Twin 48m whip tails.
 */

// ---------------------------------------------------------------------------
// PROCEDURAL GEOMETRY SCULPTING & MERGING HELPERS
// ---------------------------------------------------------------------------

/**
 * Merges multiple indexed BufferGeometries (with position, normal, uv) into a single
 * BufferGeometry to keep draw calls minimal while preserving dense sculpted detail.
 */
function mergeIndexedGeometries(geos, disposeInputs = true) {
  let totalVerts = 0;
  let totalIndices = 0;

  for (let g = 0; g < geos.length; g++) {
    const geo = geos[g];
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const vCount = geo.attributes.position.count;
    totalVerts += vCount;
    totalIndices += geo.index ? geo.index.count : vCount;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let g = 0; g < geos.length; g++) {
    const geo = geos[g];
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const vCount = pos.count;

    positions.set(pos.array, vOffset * 3);
    normals.set(norm.array, vOffset * 3);
    if (uv) {
      uvs.set(uv.array, vOffset * 2);
    }

    if (geo.index) {
      const idxArr = geo.index.array;
      for (let k = 0; k < idxArr.length; k++) {
        indices[iOffset + k] = idxArr[k] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let k = 0; k < vCount; k++) {
        indices[iOffset + k] = k + vOffset;
      }
      iOffset += vCount;
    }

    vOffset += vCount;
    if (disposeInputs) geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Displaces every vertex of a geometry via callback(pos, index) and recomputes smooth normals.
 */
function sculptGeometry(geo, deformFn) {
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    deformFn(v, i);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a smooth, parallel-transport tapered curved mesh along a CatmullRomCurve3.
 * Used for crescent crown horns, curved wing-finger spars, hooked thumb-claws, and talons.
 */
function createTaperedCurvedMeshGeo(
  controlPoints,
  radiusStart,
  radiusEnd,
  tubularSegs = 16,
  radialSegs = 8,
  opts = {}
) {
  const {
    taperPower = 1.0,
    ridgeFreq = 0,
    ridgeAmp = 0,
    flattenX = 1.0,
    flattenY = 1.0,
    capTip = true,
  } = opts;

  const curve = new THREE.CatmullRomCurve3(controlPoints);
  const ringCount = tubularSegs + 1;
  const vertsPerRing = radialSegs + 1;
  const totalVerts = ringCount * vertsPerRing + (capTip ? 1 : 0);

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = [];

  const tangents = [];
  const centers = [];
  for (let i = 0; i < ringCount; i++) {
    const t = i / tubularSegs;
    centers.push(curve.getPoint(t));
    tangents.push(curve.getTangent(t).normalize());
  }

  // Parallel-transport frame avoids Frenet twisting on S-curves
  const normals = [];
  const binormals = [];
  const initRef = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const n0 = new THREE.Vector3().crossVectors(tangents[0], initRef).normalize();
  const b0 = new THREE.Vector3().crossVectors(tangents[0], n0).normalize();
  normals.push(n0);
  binormals.push(b0);

  const rotAxis = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (let i = 1; i < ringCount; i++) {
    const prevT = tangents[i - 1];
    const currT = tangents[i];
    const prevN = normals[i - 1].clone();
    const dot = THREE.MathUtils.clamp(prevT.dot(currT), -1, 1);
    if (dot < 0.99999) {
      rotAxis.crossVectors(prevT, currT).normalize();
      if (rotAxis.lengthSq() > 1e-8) {
        q.setFromAxisAngle(rotAxis, Math.acos(dot));
        prevN.applyQuaternion(q);
      }
    }
    // Re-orthogonalize
    prevN.addScaledVector(currT, -prevN.dot(currT)).normalize();
    const currB = new THREE.Vector3().crossVectors(currT, prevN).normalize();
    normals.push(prevN);
    binormals.push(currB);
  }

  const p = new THREE.Vector3();
  for (let i = 0; i < ringCount; i++) {
    const t = i / tubularSegs;
    const baseR = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, taperPower));
    const ridge = ridgeFreq > 0 ? 1.0 + Math.sin(t * Math.PI * 2 * ridgeFreq) * ridgeAmp * (1.0 - t * 0.6) : 1.0;
    const r = Math.max(0.004, baseR * ridge);

    const c = centers[i];
    const n = normals[i];
    const b = binormals[i];

    for (let j = 0; j < vertsPerRing; j++) {
      const u = j / radialSegs;
      const ang = u * Math.PI * 2;
      const cosA = Math.cos(ang) * flattenX;
      const sinA = Math.sin(ang) * flattenY;
      p.copy(c).addScaledVector(n, cosA * r).addScaledVector(b, sinA * r);

      const idx = i * vertsPerRing + j;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t * 2.5;
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * vertsPerRing + j;
      const b = (i + 1) * vertsPerRing + j;
      const c = (i + 1) * vertsPerRing + (j + 1);
      const d = i * vertsPerRing + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  if (capTip) {
    const tipIdx = ringCount * vertsPerRing;
    const lastCenter = centers[ringCount - 1];
    const lastTan = tangents[ringCount - 1];
    positions[tipIdx * 3] = lastCenter.x + lastTan.x * Math.max(0.15, radiusEnd * 2.2);
    positions[tipIdx * 3 + 1] = lastCenter.y + lastTan.y * Math.max(0.15, radiusEnd * 2.2);
    positions[tipIdx * 3 + 2] = lastCenter.z + lastTan.z * Math.max(0.15, radiusEnd * 2.2);
    uvs[tipIdx * 2] = 0.5;
    uvs[tipIdx * 2 + 1] = 2.6;

    const lastRingStart = (ringCount - 1) * vertsPerRing;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(lastRingStart + j, tipIdx, lastRingStart + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted heavily armored muscular dragon torso (~21.5m wide, ~28m tall, ~15.5m deep).
 */
function createSculptedTorsoGeometry() {
  const geo = new THREE.SphereGeometry(1, 36, 28);
  return sculptGeometry(geo, (v) => {
    const yNorm = v.y; // -1..1
    const absX = Math.abs(v.x);

    // Broad muscular dragon chest tapering to armored waist and flaring at hips
    const chestFlare = Math.exp(-Math.pow((yNorm - 0.36) / 0.44, 2));
    const hipFlare = Math.exp(-Math.pow((yNorm + 0.68) / 0.3, 2));
    const waistTaper = 1.0 - 0.30 * Math.exp(-Math.pow((yNorm + 0.25) / 0.28, 2));

    const sx = (8.0 + chestFlare * 3.5 + hipFlare * 1.5) * waistTaper;
    const sy = 14.0;
    const sz = (6.3 + chestFlare * 2.5 + hipFlare * 1.0) * waistTaper;

    v.x *= sx;
    v.y *= sy;
    v.z *= sz;

    // Prominent muscular pectoral bulges & sternum keel on the front (+Z)
    if (v.z > 0) {
      const pecMask = Math.exp(-Math.pow((yNorm - 0.34) / 0.32, 2)) * Math.exp(-Math.pow((absX - 0.50) / 0.36, 2));
      v.z += pecMask * 2.65;
      // Central dragon sternum keel
      const keel = Math.exp(-Math.pow(absX / 0.22, 2)) * THREE.MathUtils.smoothstep(yNorm, -0.75, 0.55);
      v.z += keel * 1.5;

      // Overlapping horizontal chevron breastplate armor scutes
      const platePhase = v.y * 1.12 - Math.abs(v.x) * 0.26;
      const plateStep = Math.sin(platePhase) * 0.52 + Math.sin(platePhase * 2.0) * 0.16;
      const frontWeight = THREE.MathUtils.smoothstep(v.z, 0.8, 4.8);
      v.z += plateStep * frontWeight * 0.62;
      v.y += Math.cos(platePhase) * frontWeight * 0.18;
    }

    // Muscular armored dorsal spine ridge & shoulder blade contour on the back (-Z)
    if (v.z < 0) {
      const spineMask = Math.exp(-Math.pow(absX / 0.18, 2));
      v.z -= spineMask * 1.75;
      const scapula = Math.exp(-Math.pow((yNorm - 0.38) / 0.3, 2)) * Math.exp(-Math.pow((absX - 0.56) / 0.28, 2));
      v.z -= scapula * 1.7;
    }

    // Flared ridged shoulders for colossal wings and +35% thicker triple-neck attachment
    const shoulderLift = Math.exp(-Math.pow((yNorm - 0.56) / 0.26, 2)) * THREE.MathUtils.smoothstep(absX, 0.32, 0.85);
    v.y += shoulderLift * 2.15;
    v.x += Math.sign(v.x) * shoulderLift * 1.7;

    // Subtle forward dragon posture arch
    v.z += Math.sin((yNorm + 0.3) * 1.6) * 1.3;
  });
}

/**
 * Builds 10 overlapping ribbed bronze-ochre horizontal belly scute armor plates
 * descending across the front chest & sternum (+Z) of the torso, merged into 1 draw call.
 */
function createChestBellyPlatesGeometry() {
  const plateGeos = [];
  const plateCount = 10;

  for (let i = 0; i < plateCount; i++) {
    const t = i / (plateCount - 1); // 0 = upper chest, 1 = lower abdomen
    const yCenter = THREE.MathUtils.lerp(9.6, -9.6, t);
    const yNorm = yCenter / 14.0;
    const chestFlare = Math.exp(-Math.pow((yNorm - 0.36) / 0.44, 2));
    const hipFlare = Math.exp(-Math.pow((yNorm + 0.68) / 0.3, 2));
    const waistTaper = 1.0 - 0.30 * Math.exp(-Math.pow((yNorm + 0.25) / 0.28, 2));

    const rx = (5.4 + chestFlare * 2.6 + hipFlare * 0.9) * waistTaper;
    const rz = (6.3 + chestFlare * 2.5 + hipFlare * 1.0) * waistTaper + 1.65 + Math.sin((yNorm + 0.3) * 1.6) * 1.25;
    const plateH = THREE.MathUtils.lerp(2.45, 1.95, t);

    // Partial curved horizontal scute band across front chest (-58 deg to +58 deg)
    const arcSpan = Math.PI * 0.64;
    const geo = new THREE.CylinderGeometry(1.0, 1.06, plateH, 12, 2, false, -arcSpan * 0.5, arcSpan);

    sculptGeometry(geo, (v) => {
      const ny = v.y / (plateH * 0.5); // -1 (bottom lip) .. +1 (top edge tucked under previous plate)
      const angle = Math.atan2(v.x, v.z); // -arcSpan/2 .. +arcSpan/2
      const edgeTaper = Math.cos(angle * 1.15);
      const chevronDrop = -Math.abs(angle) * 0.95;

      // Project onto torso front contour with crisp overlapping shingle lip
      const flareOut = THREE.MathUtils.lerp(1.06, 0.96, (ny + 1.0) * 0.5);
      const thickness = 0.65 * Math.max(0.25, edgeTaper);
      const rScale = flareOut + (ny < 0 ? 0.035 : -0.02);

      const xOut = Math.sin(angle) * rx * rScale;
      const zOut = Math.cos(angle) * rz * rScale + thickness * Math.pow(Math.max(0.0, edgeTaper), 1.2);
      const yOut = yCenter + v.y + chevronDrop;

      v.set(xOut, yOut, zOut);
    });

    plateGeos.push(geo);
  }

  return mergeIndexedGeometries(plateGeos, true);
}

/**
 * Sculpted heavy muscular serpentine armored neck segment (+35% thicker girth)
 * with armored scale collar, deep lateral tendon ribs, and sculpted ventral scute bed.
 */
function createNeckSegmentGeometry(rBottom, rTop, segLen) {
  const height = segLen * 1.48; // Extra overlap so extreme S-coiling never reveals gaps
  const geo = new THREE.CylinderGeometry(rTop, rBottom, height, 14, 6, false);
  geo.translate(0, segLen * 0.44, 0);

  return sculptGeometry(geo, (v) => {
    const t = THREE.MathUtils.clamp((v.y + segLen * 0.28) / height, 0, 1);
    const rLen = Math.hypot(v.x, v.z) || 1;
    const nx = v.x / rLen;
    const nz = v.z / rLen;

    // Heavy armored serpentine cross-section (thick muscular shoulders & keel)
    v.x *= 1.02;
    v.z *= 1.13;

    // Overlapping armored scale collar bulge near base & mid-segment
    const collar = Math.sin(t * Math.PI) * 0.14 + Math.exp(-Math.pow((t - 0.24) / 0.16, 2)) * 0.13;
    v.x *= 1.0 + collar;
    v.z *= 1.0 + collar;

    // Lateral muscular ridge & dorsal spine ridge backing
    const ang = Math.atan2(v.z, v.x);
    const rib = Math.cos(ang * 6.0) * 0.048;
    v.x += nx * rib * rBottom;
    v.z += nz * rib * rBottom;

    if (nz < -0.25) {
      const dorsalMask = THREE.MathUtils.smoothstep(-nz, 0.25, 0.92);
      v.z -= dorsalMask * rBottom * 0.14;
    }
  });
}

/**
 * Builds 3 overlapping horizontal ribbed bronze-ochre snake-belly scute plates
 * wrapping across the ventral underside (+Z) of each neck segment (merged into 1 draw call).
 */
function createNeckBellyScutesGeometry(rBottom, rTop, segLen) {
  const plates = [];
  const subPlates = 3;
  const bandH = (segLen * 1.24) / subPlates;

  for (let p = 0; p < subPlates; p++) {
    const fMid = (p + 0.5) / subPlates;
    const yCenter = THREE.MathUtils.lerp(-segLen * 0.08, segLen * 0.96, fMid);
    const rLocal = THREE.MathUtils.lerp(rBottom, rTop, fMid);

    // Partial arc spanning the ventral front (-66 deg to +66 deg around +Z)
    const arcSpan = Math.PI * 0.74;
    const geo = new THREE.CylinderGeometry(
      rLocal * 1.01,
      rLocal * 1.09,
      bandH * 1.16,
      8,
      2,
      false,
      -arcSpan * 0.5,
      arcSpan
    );

    sculptGeometry(geo, (v) => {
      const ny = v.y / (bandH * 0.58); // -1 (lower protruding shingle lip) .. +1 (tucked upper rim)
      const angle = Math.atan2(v.x, v.z);
      const centerWeight = Math.max(0.0, Math.cos(angle * 1.25));

      // Match oval neck cross-section + proud overlapping horizontal scute lip
      const lipBulge = ny < 0 ? 1.12 : 1.02;
      const keel = Math.exp(-Math.pow(angle / 0.35, 2)) * 0.06;
      v.x *= 1.03 * lipBulge;
      v.z = v.z * 1.16 * lipBulge + rLocal * (0.09 + keel) * centerWeight;
      // Subtle downward V-chevron scute curvature
      v.y += yCenter - Math.abs(angle) * rLocal * 0.08;
    });

    plates.push(geo);
  }

  return mergeIndexedGeometries(plates, true);
}

/**
 * Builds a dense continuous dorsal spike ridge per neck segment:
 * 2 tall sharp curved central blade spikes + 2 flanking lateral serration blades (1 draw call).
 */
function createNeckDorsalRidgeGeometry(rBottom, rTop, segLen, spikeScale) {
  const parts = [];
  const rMid = (rBottom + rTop) * 0.5;

  // 2 staggered tall curved central dorsal blade spikes per segment -> 24 continuous blades per neck!
  const centralOffsets = [
    { yFrac: 0.14, lenMul: 1.04, rBase: rBottom },
    { yFrac: 0.64, lenMul: 0.94, rBase: rMid },
  ];

  for (const co of centralOffsets) {
    const y0 = segLen * co.yFrac;
    const r = co.rBase;
    const spLen = (2.6 + spikeScale * 1.85) * co.lenMul;
    const geo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, y0, -r * 0.96),
        new THREE.Vector3(0, y0 + segLen * 0.24, -r * 1.28 - spLen * 0.55),
        new THREE.Vector3(0, y0 + segLen * 0.06, -r * 1.38 - spLen * 1.08),
      ],
      0.56 * spikeScale * co.lenMul,
      0.035,
      6,
      5,
      { flattenX: 0.34, flattenY: 1.38, taperPower: 0.85, capTip: true }
    );
    parts.push(geo);
  }

  // Paired flanking serrated lateral crest blades hugging the dorsal spine
  for (const side of [-1, 1]) {
    const flLen = 1.65 + spikeScale * 1.15;
    const yF = segLen * 0.40;
    const flankGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(side * rMid * 0.38, yF, -rMid * 0.88),
        new THREE.Vector3(side * (rMid * 0.62 + flLen * 0.28), yF + segLen * 0.16, -rMid * 1.12 - flLen * 0.52),
        new THREE.Vector3(side * (rMid * 0.72 + flLen * 0.44), yF + segLen * 0.02, -rMid * 1.18 - flLen * 0.95),
      ],
      0.34 * spikeScale,
      0.03,
      5,
      4,
      { flattenX: 0.42, flattenY: 1.25, taperPower: 0.88, capTip: true }
    );
    parts.push(flankGeo);
  }

  return mergeIndexedGeometries(parts, true);
}

/**
 * Sculpted ferocious angular dragon upper skull facing +Z with fierce brow ridges & cheek armor.
 */
function createDragonSkullGeometry() {
  const geo = new THREE.SphereGeometry(1, 24, 18);
  return sculptGeometry(geo, (v) => {
    const zN = v.z; // -1 (occiput) .. +1 (snout tip)
    const yN = v.y;
    const absX = Math.abs(v.x);

    // Elongated predatory dragon skull: wider armored cranium/jaws, razor angular snout
    const snoutFactor = THREE.MathUtils.smoothstep(zN, -0.1, 1.0);
    const widthProfile = THREE.MathUtils.lerp(2.55, 0.78, Math.pow(snoutFactor, 0.84));
    const heightProfile = THREE.MathUtils.lerp(1.85, 0.62, Math.pow(snoutFactor, 0.9));

    v.x *= widthProfile;
    v.y *= heightProfile;
    v.z = zN * 3.85 + 1.1; // Spans z ≈ -2.75 to +4.95

    // Flatten the bottom roof of the mouth so the lower jaw & curved fangs fit cleanly
    if (v.y < -0.24) {
      v.y = -0.24 + (v.y + 0.24) * 0.20;
    }

    // Fierce heavy overhanging armored brow ridges angled downward into a predatory scowl
    const browMask =
      Math.exp(-Math.pow((zN - 0.08) / 0.28, 2)) *
      THREE.MathUtils.smoothstep(absX, 0.30, 0.92) *
      THREE.MathUtils.smoothstep(yN, 0.04, 0.80);
    v.x += Math.sign(v.x) * browMask * 0.85;
    v.y += browMask * (0.68 - Math.max(0, zN) * 0.32);

    // Deep recessed eye socket hollows right beneath the armored brows
    const eyeSocket =
      Math.exp(-Math.pow((zN - 0.16) / 0.16, 2)) *
      Math.exp(-Math.pow((yN - 0.16) / 0.2, 2)) *
      THREE.MathUtils.smoothstep(absX, 0.48, 0.95);
    v.x -= Math.sign(v.x) * eyeSocket * 0.52;

    // Swept angular cheekbone armor flares at rear jaw hinge
    const cheekFlare = Math.exp(-Math.pow((zN + 0.40) / 0.34, 2)) * THREE.MathUtils.smoothstep(absX, 0.38, 1.0);
    v.x += Math.sign(v.x) * cheekFlare * 0.95;
    v.z -= cheekFlare * 0.62;

    // Jagged central nasal ridge & fierce flared dragon nostrils near snout tip
    const nasalCrest = Math.exp(-Math.pow(absX / 0.24, 2)) * THREE.MathUtils.smoothstep(yN, 0.18, 0.95);
    v.y += nasalCrest * (0.46 + Math.sin(zN * 9.5) * 0.12);

    const nostril =
      Math.exp(-Math.pow((zN - 0.74) / 0.14, 2)) *
      Math.exp(-Math.pow((absX - 0.45) / 0.28, 2)) *
      THREE.MathUtils.smoothstep(yN, -0.1, 0.65);
    v.x += Math.sign(v.x) * nostril * 0.34;
    v.y += nostril * 0.28;

    // Snarling serrated upper lip curve
    if (zN > 0.08 && yN < 0.0) {
      v.y += Math.sin((zN - 0.08) * 5.2) * 0.14;
    }
  });
}

/**
 * Sculpted dragon lower jaw mandible facing +Z (hinged near origin).
 */
function createLowerJawGeometry() {
  const geo = new THREE.SphereGeometry(1, 20, 14);
  return sculptGeometry(geo, (v) => {
    const zN = v.z; // -1..1
    const snoutT = THREE.MathUtils.smoothstep(zN, -0.5, 1.0);
    const widthProfile = THREE.MathUtils.lerp(2.08, 0.62, Math.pow(snoutT, 0.90));

    v.x *= widthProfile;
    v.y *= THREE.MathUtils.lerp(0.76, 0.42, snoutT);
    v.z = (zN + 0.85) * 2.6; // Spans z ≈ -0.39 to +4.81

    // Scoop out top inner floor of mandible so glowing mouth core sits deep inside
    if (v.y > 0.05 && Math.abs(v.x) < widthProfile * 0.72) {
      v.y *= 0.24;
    }

    // Armored dragon chin keel & jagged beard spur at tip
    const chinSpur = Math.exp(-Math.pow((zN - 0.80) / 0.25, 2)) * THREE.MathUtils.smoothstep(-v.y, 0.04, 0.55);
    v.y -= chinSpur * 0.54;
    v.z += chinSpur * 0.28;
  });
}

/**
 * Builds one curved scalloped outer wing membrane panel spanning between two 3D finger curves.
 * Lives in wristPivot space; zero displacement along spar edges (aBillowWeight = 0) prevents tearing!
 */
function createOuterWingPanelGeometry(curveA, curveB, side, uSegs = 14, vSegs = 10, scallopDepth = 0.2) {
  const rows = uSegs + 1;
  const cols = vSegs + 1;
  const vertCount = rows * cols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const billowWeights = new Float32Array(vertCount);
  const thinnessAttr = new Float32Array(vertCount);
  const indices = [];

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const p = new THREE.Vector3();
  const chordDir = new THREE.Vector3();
  const spanDir = new THREE.Vector3();
  const camberNorm = new THREE.Vector3();

  for (let iu = 0; iu < rows; iu++) {
    const uRaw = iu / uSegs;
    for (let iv = 0; iv < cols; iv++) {
      const v = iv / vSegs;
      // Scalloped concave bat-wing arch along trailing edge (u -> 1)
      const arch = Math.sin(Math.PI * v);
      const uEff = uRaw * (1.0 - scallopDepth * arch * Math.pow(uRaw, 1.35));

      curveA.getPoint(uEff, pA);
      curveB.getPoint(uEff, pB);
      p.lerpVectors(pA, pB, v);

      // Subtle organic aerodynamic bat-wing camber bulge
      chordDir.copy(pA).add(pB).multiplyScalar(0.5).normalize();
      spanDir.subVectors(pB, pA).normalize();
      camberNorm.crossVectors(spanDir, chordDir).normalize();
      if (camberNorm.z < 0) camberNorm.negate(); // Bow gently toward +Z (sky/wind loft)
      const camber = arch * Math.sin(Math.PI * uRaw) * 1.85;
      p.addScaledVector(camberNorm, camber);

      const idx = iu * cols + iv;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;

      uvs[idx * 2] = v;
      uvs[idx * 2 + 1] = uRaw;

      // Billow weight is strictly 0 along the two bone spars (v=0 and v=1) and wrist (u=0)
      billowWeights[idx] = arch * THREE.MathUtils.smoothstep(uRaw, 0.08, 0.88);
      // Thin translucent golden membrane brightest in center & trailing scallops
      thinnessAttr[idx] = (0.28 + 0.72 * arch) * THREE.MathUtils.smoothstep(uRaw, 0.06, 0.72);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * cols + iv;
      const b = (iu + 1) * cols + iv;
      const c = (iu + 1) * cols + (iv + 1);
      const d = iu * cols + (iv + 1);
      if (side > 0) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aBillowWeight', new THREE.BufferAttribute(billowWeights, 1));
  geo.setAttribute('aThinness', new THREE.BufferAttribute(thinnessAttr, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a dynamic Coons-patch inner wing membrane (plagiopatagium) that stays
 * 100% seamlessly welded to the torso flank, upper arm, forearm, wrist, and Finger 4!
 */
function createInnerWingMembrane(side, uSegs = 10, vSegs = 12) {
  const rows = uSegs + 1;
  const cols = vSegs + 1;
  const vertCount = rows * cols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const billowWeights = new Float32Array(vertCount);
  const thinnessAttr = new Float32Array(vertCount);
  const indices = [];

  for (let iu = 0; iu < rows; iu++) {
    const u = iu / uSegs;
    for (let iv = 0; iv < cols; iv++) {
      const v = iv / vSegs;
      const idx = iu * cols + iv;
      uvs[idx * 2] = v;
      uvs[idx * 2 + 1] = u;
      const edgeMask = Math.sin(Math.PI * v) * THREE.MathUtils.smoothstep(u, 0.06, 0.85);
      billowWeights[idx] = edgeMask;
      thinnessAttr[idx] = (0.25 + 0.75 * Math.sin(Math.PI * v)) * THREE.MathUtils.smoothstep(u, 0.08, 0.78);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * cols + iv;
      const b = (iu + 1) * cols + iv;
      const c = (iu + 1) * cols + (iv + 1);
      const d = iu * cols + (iv + 1);
      if (side > 0) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aBillowWeight', new THREE.BufferAttribute(billowWeights, 1));
  geo.setAttribute('aThinness', new THREE.BufferAttribute(thinnessAttr, 1));
  geo.setIndex(indices);
  return { geo, uSegs, vSegs };
}

/**
 * Custom GLSL Dark-Umber / Smoked-Bronze Heavy Leathery Bat-Wing Membrane Shader:
 * - Rich dark-umber to smoked-bronze dragon hide albedo (never blows out pale yellow!)
 * - Procedural leather folds & micro-grain + textures.ghidorahWing sinew veins
 * - Strong cold steel-blue & warm amber rim highlights catching storm sky & city lights
 * - Subtle heavy subsurface bronze translucency through thin membrane webs
 * - Restrained burnt-gold electric veins surging along sinews during charge & clash
 */
function createWingMembraneMaterial(wingTexOrSet) {
  const mapTex = wingTexOrSet?.map || wingTexOrSet || null;
  const bumpTex = wingTexOrSet?.bumpMap || mapTex;
  const roughTex = wingTexOrSet?.roughnessMap || mapTex;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uWingTex: { value: mapTex },
      uWingBumpTex: { value: bumpTex },
      uWingRoughTex: { value: roughTex },
      uTime: { value: 0 },
      uChargeGlow: { value: 0.08 },
      uFlapVel: { value: 0 },
      uKeyLightDir: { value: new THREE.Vector3(-0.55, 0.58, 0.6).normalize() },
      uRimLightDir: { value: new THREE.Vector3(0.22, 0.68, -0.7).normalize() },
      uClashPos: { value: new THREE.Vector3(0, 32, -88) },
      uClashPower: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aBillowWeight;
      attribute float aThinness;

      uniform float uTime;
      uniform float uFlapVel;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vThinness;

      void main() {
        vUv = uv;
        vThinness = aThinness;

        vec3 p = position;
        // Heavy thick leather sail billow during massive wingbeats + stormy wind shudder
        float flutter = sin(uv.y * 8.0 - uTime * 6.8 + uv.x * 4.5) * 0.38
                      + sin(uv.x * 12.0 + uTime * 9.8) * 0.18;
        float pressureBillow = (-uFlapVel * 1.9 + flutter) * aBillowWeight;
        p += normal * pressureBillow;

        vec4 worldPos = modelMatrix * vec4(p, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uWingTex;
      uniform sampler2D uWingBumpTex;
      uniform sampler2D uWingRoughTex;
      uniform float uTime;
      uniform float uChargeGlow;
      uniform vec3 uKeyLightDir;
      uniform vec3 uRimLightDir;
      uniform vec3 uClashPos;
      uniform float uClashPower;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vThinness;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Sample photographic ghidorah_wing.jpg PBR maps (RepeatWrapping organic bat-wing veins & muscle fibers!)
        vec2 wUv = vUv * vec2(1.35, 1.15);
        vec3 texRaw = texture2D(uWingTex, wUv).rgb;
        vec3 texCol = pow(max(texRaw, vec3(0.0001)), vec3(2.2));
        float texLum = dot(texRaw, vec3(0.299, 0.587, 0.114));

        // 3D normal perturbation from radiating blood vessels, muscle fibers & micro-scale leather bumpMap!
        float eps = 0.0040;
        float hC = texture2D(uWingBumpTex, wUv).r;
        float hU = texture2D(uWingBumpTex, wUv + vec2(eps, 0.0)).r;
        float hV = texture2D(uWingBumpTex, wUv + vec2(0.0, eps)).r;
        vec3 dPdx = dFdx(vWorldPos);
        vec3 dPdy = dFdy(vWorldPos);
        vec3 tang = normalize(dPdx + vec3(0.0001));
        vec3 bitang = normalize(dPdy + vec3(0.0001));
        N = normalize(N - (tang * (hU - hC) + bitang * (hV - hC)) * 5.4);

        float wingRough = clamp(texture2D(uWingRoughTex, wUv).r, 0.24, 0.90);
        // Thick muscular struts & branching blood vessels stand raised (high hC) and darker crimson-umber
        float veinMask = smoothstep(0.54, 0.84, hC) + smoothstep(0.24, 0.08, texLum) * 0.55;
        veinMask = clamp(veinMask, 0.0, 1.0);

        // Preserve rich dark-umber crimson-veined leather hide from ghidorah_wing.jpg (deepened so backlit veins stay dramatic!)
        vec3 hideBase = texCol * vec3(0.84, 0.64, 0.44);
        hideBase = mix(hideBase, hideBase * vec3(0.68, 0.52, 0.36), veinMask * 0.36);

        // Wet heavy-leather diffuse & roughness-driven specular (veins & sinew catch wet glints!)
        float NdotL = max(dot(N, uKeyLightDir), 0.0);
        float wrapDiff = max(0.0, (dot(N, uKeyLightDir) + 0.32) / 1.32);
        vec3 H1 = normalize(uKeyLightDir + V);
        float specPow = mix(54.0, 12.0, wingRough);
        float specKey = pow(max(0.0001, dot(N, H1)), specPow) * mix(1.18, 0.28, wingRough);

        // Cold steel-blue storm cloud rim & warm amber grazing edge highlights
        vec3 H2 = normalize(uRimLightDir + V);
        float specRim = pow(max(0.0001, dot(N, H2)), 20.0) * 0.92;
        float fresnel = pow(max(0.0001, 1.0 - max(dot(N, V), 0.0)), 2.85);
        float skyFacing = smoothstep(-0.25, 0.85, N.y);

        vec3 steelBlueRim = vec3(0.24, 0.42, 0.68) * (specRim * 0.62 + fresnel * (0.38 + 0.28 * skyFacing));
        vec3 warmAmberRim = vec3(0.82, 0.46, 0.12) * (specKey * 0.66 + fresnel * (0.20 + 0.18 * clamp(uChargeGlow, 0.0, 1.0)));

        // Organic crimson-amber subsurface backlight (thin skin transmits warm glow while thick blood vessels silhouette dark!)
        float sssTrans = vThinness * (1.0 - veinMask * 0.74);
        vec3 backDir = normalize(uRimLightDir + N * 0.35);
        float sssRim = pow(max(0.0001, clamp(dot(V, -backDir), 0.0, 1.0)), 2.6) * 0.58 + 0.18;
        // Dynamic warm red-orange magma backlight coming directly from Godzilla's direction (-25, 42, -86)
        vec3 toGodzilla = normalize(vec3(-25.0, 42.0, -86.0) - vWorldPos);
        float gBack = pow(max(0.0001, clamp(dot(V, -toGodzilla), 0.0, 1.0)), 2.0) * 0.52 + max(dot(N, toGodzilla), 0.0) * 0.40;
        vec3 sssCol = vec3(0.54, 0.18, 0.038) * sssTrans * (0.16 + sssRim * 0.34 + clamp(uChargeGlow, 0.0, 1.2) * 0.18);
        vec3 godzillaRedBounce = vec3(0.76, 0.16, 0.03) * (gBack * (0.16 + sssTrans * 0.42));

        // Live dynamic illumination from the mid-air Godzilla/Ghidorah beam clash
        vec3 toClash = uClashPos - vWorldPos;
        float clashDist = length(toClash);
        vec3 clashDir = toClash / max(clashDist, 1.0);
        float clashAtten = 1.0 / (1.0 + clashDist * clashDist * 0.00038);
        float clashDiff = abs(dot(N, clashDir)) * 0.62 + 0.38;
        vec3 clashLight = mix(vec3(0.88, 0.54, 0.12), vec3(0.24, 0.66, 1.05), 0.45) * clashDiff * clashAtten * uClashPower * 0.84;

        // Restrained burnt-gold electric veins pulsing along sinews during charge & clash
        float chargeGate = smoothstep(0.10, 1.05, uChargeGlow);
        float n1 = noise2D(wUv * vec2(8.0, 14.0) - vec2(0.0, uTime * 2.0));
        float n2 = noise2D(wUv * vec2(18.0, 26.0) + vec2(uTime * 1.3, -uTime * 3.5));
        float electricArc = smoothstep(0.76, 0.96, 1.0 - abs(n1 - 0.5) * 2.6) * (0.45 + 0.55 * n2);
        float surgeWave = 0.50 + 0.50 * sin(wUv.y * 12.0 - uTime * 8.0 + wUv.x * 4.5);
        float veinPulse = (veinMask * 0.58 + electricArc * 0.85) * surgeWave * (0.03 + chargeGate * 0.62);
        vec3 bioElectric = mix(vec3(0.76, 0.42, 0.06), vec3(1.22, 0.74, 0.15), clamp(chargeGate * 0.75, 0.0, 1.0)) * veinPulse;

        // Combine dark photographic veined leather + steel-blue/amber rims + crimson-amber SSS + Godzilla magma bounce
        vec3 ambient = hideBase * vec3(0.22, 0.25, 0.34);
        vec3 direct = hideBase * (wrapDiff * vec3(0.76, 0.62, 0.46) + NdotL * 0.26);

        vec3 color = ambient + direct + steelBlueRim + warmAmberRim + sssCol + godzillaRedBounce + clashLight + bioElectric;

        // Subtle dark storm atmospheric haze for monumental cathedral-wall scale
        float camDist = length(cameraPosition - vWorldPos);
        float fogDist = camDist * 0.0021;
        float fogFactor = 1.0 - exp(-(fogDist * fogDist));
        vec3 stormFog = vec3(0.040, 0.058, 0.098);
        color = mix(color, stormFog, clamp(fogFactor * 0.66, 0.0, 0.66));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// MAIN FACTORY: createKingGhidorah(textures)
// ---------------------------------------------------------------------------

export function createKingGhidorah(textures) {
  const group = new THREE.Group();
  group.name = 'KingGhidorah';

  // Iconic commanding sky placement over shattered skyscraper canyon
  group.position.set(27, 46, -98);
  group.rotation.y = -0.68;

  // Root hover rig for aerial bobbing, pitch, banking & clash recoil
  const bodyRoot = new THREE.Group();
  bodyRoot.name = 'GhidorahBodyRoot';
  group.add(bodyRoot);

  // =========================================================================
  // MATERIALS (Photographic Smoked-Gold Armor `ghidorah_scales.jpg` + Veined Bat-Wing `ghidorah_wing.jpg`)
  // =========================================================================
  const scaleMat = new THREE.MeshStandardMaterial({
    map: textures?.ghidorahScales?.map || null,
    bumpMap: textures?.ghidorahScales?.bumpMap || null,
    bumpScale: 1.75,
    roughnessMap: textures?.ghidorahScales?.roughnessMap || null,
    color: 0xe6be6c,
    metalness: 0.80,
    roughness: 0.48,
    envMapIntensity: 1.85,
    emissive: new THREE.Color(0x3a2408),
    emissiveIntensity: 0.16,
  });

  // Dark oxidized gunmetal-bronze for crown horns, dorsal spine ridges & wing claws
  const hornMat = new THREE.MeshStandardMaterial({
    color: 0x6b5124,
    metalness: 0.86,
    roughness: 0.34,
    envMapIntensity: 1.25,
    emissive: new THREE.Color(0x281805),
    emissiveIntensity: 0.08,
  });

  // Distinct darker overlapping ribbed bronze-ochre belly scute armor (necks & chest)
  const bellyPlateMat = new THREE.MeshStandardMaterial({
    map: textures?.ghidorahScales?.map || null,
    color: 0xa68a52,
    metalness: 0.72,
    roughness: 0.56,
    roughnessMap: textures?.ghidorahScales?.roughnessMap || null,
    bumpMap: textures?.ghidorahScales?.bumpMap || null,
    bumpScale: 1.15,
    envMapIntensity: 1.18,
    emissive: new THREE.Color(0x261605),
    emissiveIntensity: 0.08,
  });

  const talonMat = new THREE.MeshStandardMaterial({
    color: 0x2c1f0c,
    metalness: 0.88,
    roughness: 0.28,
    envMapIntensity: 1.3,
  });

  const fangMat = new THREE.MeshStandardMaterial({
    color: 0xe6d6b5,
    metalness: 0.18,
    roughness: 0.30,
    emissive: new THREE.Color(0x30210a),
    emissiveIntensity: 0.14,
  });

  // Menacing smoldering amber eyes (0xff9a24 boosted gently for HDR glint in fog)
  const eyeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff9a24).multiplyScalar(2.05),
    toneMapped: false,
  });

  const eyeSocketMat = new THREE.MeshStandardMaterial({
    color: 0x140a04,
    roughness: 0.85,
    metalness: 0.2,
  });

  // Custom GLSL dark-umber / smoked-bronze heavy leathery wing membrane shader
  const wingMembraneMat = createWingMembraneMaterial(textures?.ghidorahWingSet || textures?.ghidorahWing || null);

  // =========================================================================
  // 1. ARMORED ANTIQUE-BRONZE DRAGON TORSO (`torsoGroup`)
  // =========================================================================
  const torsoGroup = new THREE.Group();
  torsoGroup.name = 'GhidorahTorso';
  bodyRoot.add(torsoGroup);

  const torsoGeo = createSculptedTorsoGeometry();
  const torsoMesh = new THREE.Mesh(torsoGeo, scaleMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoGroup.add(torsoMesh);

  // Overlapping ribbed bronze-ochre chest/sternum belly scute plates
  const chestPlatesGeo = createChestBellyPlatesGeometry();
  const chestPlatesMesh = new THREE.Mesh(chestPlatesGeo, bellyPlateMat);
  chestPlatesMesh.castShadow = true;
  chestPlatesMesh.receiveShadow = true;
  torsoGroup.add(chestPlatesMesh);

  // Armored bronze breastplate collar crest & clavicle shields across neck bases
  const collarGeo = createTaperedCurvedMeshGeo(
    [
      new THREE.Vector3(-9.8, 10.2, -0.6),
      new THREE.Vector3(-4.8, 11.8, 5.6),
      new THREE.Vector3(0.0, 11.2, 7.4),
      new THREE.Vector3(4.8, 11.8, 5.6),
      new THREE.Vector3(9.8, 10.2, -0.6),
    ],
    1.85,
    1.85,
    20,
    8,
    { ridgeFreq: 6, ridgeAmp: 0.12, capTip: false }
  );
  const collarMesh = new THREE.Mesh(collarGeo, hornMat);
  torsoGroup.add(collarMesh);

  // Heavy sculpted shoulder armor pauldrons
  for (const side of [-1, 1]) {
    const pauldronGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(side * 7.2, 9.8, 1.4),
        new THREE.Vector3(side * 10.6, 9.4, -1.8),
        new THREE.Vector3(side * 12.2, 6.8, -4.8),
      ],
      3.0,
      1.5,
      10,
      8,
      { ridgeFreq: 3, ridgeAmp: 0.14, capTip: true }
    );
    torsoGroup.add(new THREE.Mesh(pauldronGeo, scaleMat));
  }

  // Row of fierce swept dorsal oxidized-bronze spine blades down the torso back (-Z)
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const yPos = THREE.MathUtils.lerp(11.6, -10.8, t);
    const zPos = -6.2 - Math.sin(t * Math.PI) * 2.2;
    const spikeLen = 3.6 + Math.sin(t * Math.PI) * 2.5;
    const spikeGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, spikeLen * 0.35, -spikeLen * 0.6),
        new THREE.Vector3(0, spikeLen * 0.12, -spikeLen * 1.18),
      ],
      0.95,
      0.06,
      8,
      6,
      { flattenX: 0.42, flattenY: 1.25, capTip: true }
    );
    const spike = new THREE.Mesh(spikeGeo, hornMat);
    spike.position.set(0, yPos, zPos);
    torsoGroup.add(spike);
  }

  // Reference core anchor for getCoreWorldPos()
  const coreNode = new THREE.Object3D();
  coreNode.position.set(0, 2.5, 4.2);
  torsoGroup.add(coreNode);

  // =========================================================================
  // 2. POWERFUL GOLDEN TALONED AVIAN-DRAGON LEGS (`legs[0..1]`)
  // =========================================================================
  const legs = [];
  for (const side of [-1, 1]) {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(side * 5.8, -9.8, -0.4);
    torsoGroup.add(hipPivot);

    // Muscular golden thigh
    const thighGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 1.2, 0),
        new THREE.Vector3(side * 1.8, -4.5, 2.6),
        new THREE.Vector3(side * 2.2, -10.2, 3.8),
      ],
      3.4,
      1.95,
      12,
      10,
      { ridgeFreq: 3, ridgeAmp: 0.08, flattenX: 0.92, flattenY: 1.1, capTip: false }
    );
    const thighMesh = new THREE.Mesh(thighGeo, scaleMat);
    hipPivot.add(thighMesh);

    // Knee & powerful avian-reptilian shin
    const shinPivot = new THREE.Group();
    shinPivot.position.set(side * 2.2, -10.0, 3.7);
    hipPivot.add(shinPivot);

    const shinGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 0.8, 0),
        new THREE.Vector3(side * 0.3, -4.8, -1.8),
        new THREE.Vector3(side * 0.4, -10.0, -0.6),
      ],
      2.05,
      1.25,
      12,
      10,
      { ridgeFreq: 4, ridgeAmp: 0.09, capTip: false }
    );
    shinPivot.add(new THREE.Mesh(shinGeo, scaleMat));

    // Knee spur spike
    const kneeSpurGeo = createTaperedCurvedMeshGeo(
      [new THREE.Vector3(0, 0.3, 1.4), new THREE.Vector3(0, 0.6, 3.2), new THREE.Vector3(0, -0.4, 4.1)],
      0.7,
      0.06,
      7,
      6,
      { capTip: true }
    );
    shinPivot.add(new THREE.Mesh(kneeSpurGeo, hornMat));

    // Foot + 4 Razor-Curved Golden-Black Talons
    const footPivot = new THREE.Group();
    footPivot.position.set(side * 0.4, -10.0, -0.6);
    shinPivot.add(footPivot);

    const footHub = new THREE.Mesh(new THREE.SphereGeometry(1.55, 10, 8), scaleMat);
    footHub.scale.set(1.2, 0.72, 1.3);
    footPivot.add(footHub);

    // 3 forward clutching toes + 1 rear dewclaw talon
    const toeSpecs = [
      { yaw: -0.46, len: 5.4, droop: 3.4, r: 0.62 },
      { yaw: 0.0, len: 6.4, droop: 3.9, r: 0.72 },
      { yaw: 0.46, len: 5.4, droop: 3.4, r: 0.62 },
      { yaw: Math.PI, len: 4.3, droop: 2.8, r: 0.58 },
    ];
    const clawPivots = [];
    for (const ts of toeSpecs) {
      const toeHolder = new THREE.Group();
      toeHolder.rotation.y = ts.yaw;
      footPivot.add(toeHolder);

      // Scaled golden toe segment
      const toeGeo = createTaperedCurvedMeshGeo(
        [
          new THREE.Vector3(0, 0, 0.4),
          new THREE.Vector3(0, -ts.droop * 0.25, ts.len * 0.48),
          new THREE.Vector3(0, -ts.droop * 0.62, ts.len * 0.78),
        ],
        ts.r,
        ts.r * 0.56,
        8,
        7,
        { ridgeFreq: 3, ridgeAmp: 0.12, capTip: false }
      );
      toeHolder.add(new THREE.Mesh(toeGeo, scaleMat));

      // Hooked razor obsidian-bronze talon claw at tip
      const clawGeo = createTaperedCurvedMeshGeo(
        [
          new THREE.Vector3(0, -ts.droop * 0.6, ts.len * 0.76),
          new THREE.Vector3(0, -ts.droop * 1.05, ts.len * 0.96),
          new THREE.Vector3(0, -ts.droop * 1.48, ts.len * 0.72),
        ],
        ts.r * 0.52,
        0.04,
        9,
        6,
        { taperPower: 0.85, capTip: true }
      );
      toeHolder.add(new THREE.Mesh(clawGeo, talonMat));
      clawPivots.push(toeHolder);
    }

    legs.push({ side, hipPivot, shinPivot, footPivot, clawPivots });
  }

  // =========================================================================
  // 3 & 4. THREE INDEPENDENT +35% THICKER MUSCULAR NECKS & RADIAL-CROWNED HEADS
  // =========================================================================
  const sharedSkullGeo = createDragonSkullGeometry();
  const sharedJawGeo = createLowerJawGeometry();
  const sharedEyeGeo = new THREE.SphereGeometry(0.46, 12, 10);

  // Build dramatic 11-horn radial sweeping dragon crown (merged into 1 shared BufferGeometry!)
  const crownHornParts = [
    // 1-2: Massive Primary Upper Crescent Crown Horns (L/R)
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-0.82, 1.15, -0.85),
        new THREE.Vector3(-2.65, 3.10, -3.25),
        new THREE.Vector3(-3.85, 5.65, -6.25),
        new THREE.Vector3(-3.05, 7.95, -8.35),
      ],
      0.80,
      0.05,
      14,
      8,
      { taperPower: 0.88, ridgeFreq: 8, ridgeAmp: 0.09, capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0.82, 1.15, -0.85),
        new THREE.Vector3(2.65, 3.10, -3.25),
        new THREE.Vector3(3.85, 5.65, -6.25),
        new THREE.Vector3(3.05, 7.95, -8.35),
      ],
      0.80,
      0.05,
      14,
      8,
      { taperPower: 0.88, ridgeFreq: 8, ridgeAmp: 0.09, capTip: true }
    ),
    // 3-4: Tall Inner-Upper Royal Crown Horns flanking center crest (L/R)
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-0.42, 1.35, -0.65),
        new THREE.Vector3(-1.35, 3.35, -2.85),
        new THREE.Vector3(-1.72, 5.80, -5.25),
        new THREE.Vector3(-1.35, 7.35, -6.75),
      ],
      0.56,
      0.04,
      12,
      7,
      { taperPower: 0.9, ridgeFreq: 6, ridgeAmp: 0.08, capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0.42, 1.35, -0.65),
        new THREE.Vector3(1.35, 3.35, -2.85),
        new THREE.Vector3(1.72, 5.80, -5.25),
        new THREE.Vector3(1.35, 7.35, -6.75),
      ],
      0.56,
      0.04,
      12,
      7,
      { taperPower: 0.9, ridgeFreq: 6, ridgeAmp: 0.08, capTip: true }
    ),
    // 5-6: Wide Sweeping Mid-Lateral Fan Crown Horns (L/R)
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-1.45, 0.65, -1.15),
        new THREE.Vector3(-3.75, 1.55, -3.10),
        new THREE.Vector3(-5.55, 2.65, -5.55),
      ],
      0.56,
      0.04,
      12,
      7,
      { taperPower: 0.88, ridgeFreq: 6, ridgeAmp: 0.08, capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(1.45, 0.65, -1.15),
        new THREE.Vector3(3.75, 1.55, -3.10),
        new THREE.Vector3(5.55, 2.65, -5.55),
      ],
      0.56,
      0.04,
      12,
      7,
      { taperPower: 0.88, ridgeFreq: 6, ridgeAmp: 0.08, capTip: true }
    ),
    // 7-8: Lower Radial Sweeping Fan Horns completing the intimidating halo (L/R)
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-1.75, 0.12, -1.25),
        new THREE.Vector3(-3.65, 0.35, -2.95),
        new THREE.Vector3(-5.05, 0.55, -4.95),
      ],
      0.46,
      0.04,
      10,
      6,
      { taperPower: 0.9, ridgeFreq: 5, ridgeAmp: 0.08, capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(1.75, 0.12, -1.25),
        new THREE.Vector3(3.65, 0.35, -2.95),
        new THREE.Vector3(5.05, 0.55, -4.95),
      ],
      0.46,
      0.04,
      10,
      6,
      { taperPower: 0.9, ridgeFreq: 5, ridgeAmp: 0.08, capTip: true }
    ),
    // 9-10: Sharp Armored Cheekbone / Jaw-Hinge Spikes (L/R)
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-1.90, -0.32, -1.15),
        new THREE.Vector3(-3.45, -0.62, -2.45),
        new THREE.Vector3(-4.25, -0.45, -3.95),
      ],
      0.42,
      0.04,
      9,
      6,
      { ridgeFreq: 4, ridgeAmp: 0.07, capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(1.90, -0.32, -1.15),
        new THREE.Vector3(3.45, -0.62, -2.45),
        new THREE.Vector3(4.25, -0.45, -3.95),
      ],
      0.42,
      0.04,
      9,
      6,
      { ridgeFreq: 4, ridgeAmp: 0.07, capTip: true }
    ),
    // 11: Tall Occipital Central Blade Crest joining the neck dorsal ridge
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 1.32, 0.05),
        new THREE.Vector3(0, 2.85, -2.05),
        new THREE.Vector3(0, 4.35, -4.75),
      ],
      0.48,
      0.04,
      10,
      6,
      { flattenX: 0.38, flattenY: 1.32, capTip: true }
    ),
  ];
  const sharedCrownHornsGeo = mergeIndexedGeometries(crownHornParts, true);

  // Sharp lower jaw / cheek angle spikes + swept chin beard spur (merged into 1 geo!)
  const jawSpikeParts = [
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-1.65, -0.22, 0.45),
        new THREE.Vector3(-2.65, -0.58, -0.65),
        new THREE.Vector3(-3.25, -0.82, -1.85),
      ],
      0.36,
      0.035,
      8,
      5,
      { capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(1.65, -0.22, 0.45),
        new THREE.Vector3(2.65, -0.58, -0.65),
        new THREE.Vector3(3.25, -0.82, -1.85),
      ],
      0.36,
      0.035,
      8,
      5,
      { capTip: true }
    ),
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, -0.42, 3.65),
        new THREE.Vector3(0, -1.18, 3.15),
        new THREE.Vector3(0, -1.82, 2.25),
      ],
      0.34,
      0.03,
      7,
      5,
      { flattenX: 0.55, flattenY: 1.15, capTip: true }
    ),
  ];
  const sharedJawSpikesGeo = mergeIndexedGeometries(jawSpikeParts, true);

  // Prominent curved upper razor fangs (10 curved fangs merged into 1 shared geo!)
  const upperFangSpecs = [
    [-1.24, -0.26, 1.55, 0.95],
    [1.24, -0.26, 1.55, 0.95],
    [-1.12, -0.25, 2.35, 1.08],
    [1.12, -0.25, 2.35, 1.08],
    [-0.96, -0.24, 3.12, 1.15],
    [0.96, -0.24, 3.12, 1.15],
    [-0.76, -0.22, 3.78, 1.48], // Massive curved front predator canine fangs!
    [0.76, -0.22, 3.78, 1.48],
    [-0.46, -0.22, 4.38, 1.02],
    [0.46, -0.22, 4.38, 1.02],
  ];
  const upperFangGeos = upperFangSpecs.map(([fx, fy, fz, fs]) =>
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(fx, fy + 0.08, fz),
        new THREE.Vector3(fx * 0.95, fy - 0.52 * fs, fz + 0.06 * fs),
        new THREE.Vector3(fx * 0.88, fy - 1.02 * fs, fz - 0.22 * fs),
      ],
      0.17 * fs,
      0.02,
      6,
      5,
      { taperPower: 0.88, capTip: true }
    )
  );
  const sharedUpperFangsGeo = mergeIndexedGeometries(upperFangGeos, true);

  // Prominent curved lower razor fangs (8 curved fangs merged into 1 shared geo!)
  const lowerFangSpecs = [
    [-1.02, 0.22, 1.85, 0.85],
    [1.02, 0.22, 1.85, 0.85],
    [-0.86, 0.22, 2.68, 0.96],
    [0.86, 0.22, 2.68, 0.96],
    [-0.68, 0.22, 3.45, 1.08],
    [0.68, 0.22, 3.45, 1.08],
    [-0.48, 0.22, 4.18, 1.32], // Long hooked front lower canines!
    [0.48, 0.22, 4.18, 1.32],
  ];
  const lowerFangGeos = lowerFangSpecs.map(([fx, fy, fz, fs]) =>
    createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(fx, fy - 0.06, fz),
        new THREE.Vector3(fx * 0.96, fy + 0.44 * fs, fz + 0.05 * fs),
        new THREE.Vector3(fx * 0.90, fy + 0.88 * fs, fz - 0.18 * fs),
      ],
      0.15 * fs,
      0.018,
      6,
      5,
      { taperPower: 0.88, capTip: true }
    )
  );
  const sharedLowerFangsGeo = mergeIndexedGeometries(lowerFangGeos, true);

  // Three +35% thicker muscular necks at dramatic asymmetric predatory angles:
  // [0] Left ("Ni"): lunging low & aggressively forward toward Godzilla
  // [1] Center Alpha ("Ichi"): towering highest & glaring down toward Godzilla
  // [2] Right ("San"): arcing fiercely outward & twisting toward the viewer
  const neckSpecs = [
    {
      name: 'Ni_Left',
      rootPos: new THREE.Vector3(-6.8, 11.6, 2.4),
      segLen: 2.86, // ~34.3m thick muscular lunging neck
      baseR: 4.12, // +35% thicker (was 3.05)
      tipR: 2.10, // +35% thicker (was 1.55)
      headScale: 1.12,
      splayZ: 0.26,
      splayY: -0.26,
      pitchCurve: 0.116, // Aggressive forward lunge toward Godzilla
      lowerArchBias: -0.025,
      upperArchBias: 0.17,
      idleAimOffset: new THREE.Vector3(-6.0, -5.0, 2.0),
      freq: 1.44,
      phase: 0.0,
      clashOffset: new THREE.Vector3(-8.2, -2.0, 3.2),
    },
    {
      name: 'Ichi_Center',
      rootPos: new THREE.Vector3(0.0, 12.9, 2.9),
      segLen: 3.24, // ~38.9m towering commanding alpha neck!
      baseR: 4.52, // +35% thicker (was 3.35)
      tipR: 2.32, // +35% thicker (was 1.72)
      headScale: 1.24,
      splayZ: -0.02,
      splayY: 0.02,
      pitchCurve: 0.056, // Rears high & upright before glaring down imperiously
      lowerArchBias: -0.085,
      upperArchBias: 0.135,
      idleAimOffset: new THREE.Vector3(0.0, -3.5, 0.0),
      freq: 1.14,
      phase: 2.15,
      clashOffset: new THREE.Vector3(0.0, 4.8, 5.2),
    },
    {
      name: 'San_Right',
      rootPos: new THREE.Vector3(6.8, 11.6, 2.4),
      segLen: 2.94, // ~35.3m wide sweeping neck
      baseR: 4.12, // +35% thicker (was 3.05)
      tipR: 2.10, // +35% thicker (was 1.55)
      headScale: 1.12,
      splayZ: -0.33, // Dramatic fierce outward sweep
      splayY: 0.34, // Twisting outward/toward the viewer
      pitchCurve: 0.084,
      lowerArchBias: -0.055,
      upperArchBias: 0.145,
      idleAimOffset: new THREE.Vector3(24.0, 4.0, 22.0),
      freq: 1.62,
      phase: 4.3,
      clashOffset: new THREE.Vector3(8.2, -1.4, 2.6),
    },
  ];

  const NECK_SEGMENTS = 12;
  const necks = [];

  for (let nIdx = 0; nIdx < neckSpecs.length; nIdx++) {
    const spec = neckSpecs[nIdx];
    const neckRoot = new THREE.Group();
    neckRoot.name = `GhidorahNeck_${spec.name}`;
    neckRoot.position.copy(spec.rootPos);
    torsoGroup.add(neckRoot);

    const segments = [];
    const throatGlowMats = [];
    let parentObj = neckRoot;

    for (let s = 0; s < NECK_SEGMENTS; s++) {
      const t0 = s / NECK_SEGMENTS;
      const t1 = (s + 1) / NECK_SEGMENTS;
      // Muscular cobra-hood flare near upper neck (segments 7-10) before joining heavy skull
      const hood0 = Math.exp(-Math.pow((t0 - 0.76) / 0.17, 2)) * 0.42;
      const hood1 = Math.exp(-Math.pow((t1 - 0.76) / 0.17, 2)) * 0.42;
      const r0 = THREE.MathUtils.lerp(spec.baseR, spec.tipR, Math.pow(t0, 0.84)) + hood0;
      const r1 = THREE.MathUtils.lerp(spec.baseR, spec.tipR, Math.pow(t1, 0.84)) + hood1;

      const segPivot = new THREE.Group();
      if (s > 0) segPivot.position.set(0, spec.segLen, 0);
      parentObj.add(segPivot);

      // 1) Heavy smoked-gold armored neck cylinder
      const segGeo = createNeckSegmentGeometry(r0, r1, spec.segLen);
      const segMesh = new THREE.Mesh(segGeo, scaleMat);
      segMesh.castShadow = true;
      segPivot.add(segMesh);

      // 2) Overlapping horizontal ribbed bronze-ochre belly scute armor plates (+Z ventral)
      const bellyGeo = createNeckBellyScutesGeometry(r0, r1, spec.segLen);
      const bellyMesh = new THREE.Mesh(bellyGeo, bellyPlateMat);
      bellyMesh.castShadow = true;
      segPivot.add(bellyMesh);

      // 3) Continuous dense dorsal spike ridge (2 central blades + 2 flanking lateral crests)
      const spikeScale = THREE.MathUtils.lerp(1.18, 0.76, t0);
      const dorsalRidgeGeo = createNeckDorsalRidgeGeometry(r0, r1, spec.segLen, spikeScale);
      segPivot.add(new THREE.Mesh(dorsalRidgeGeo, hornMat));

      // 4) Glowing golden bio-electric throat surge veins (lights up sequentially during charge/clash!)
      const veinMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.2, 0.12, 0.02),
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      throatGlowMats.push(veinMat);

      const veinGeo = new THREE.CylinderGeometry(r1 * 0.34, r0 * 0.38, spec.segLen * 1.06, 6, 1, true);
      veinGeo.translate(0, spec.segLen * 0.48, r0 * 0.98);
      const veinMesh = new THREE.Mesh(veinGeo, veinMat);
      segPivot.add(veinMesh);

      segments.push(segPivot);
      parentObj = segPivot;
    }

    // --- CROWNED DRAGON HEAD at tip of segment 11 ---
    const headPivot = new THREE.Group();
    headPivot.name = `GhidorahHead_${spec.name}`;
    headPivot.position.set(0, spec.segLen, 0);
    headPivot.scale.setScalar(spec.headScale);
    parentObj.add(headPivot);

    // Upper sculpted armored skull
    const skullMesh = new THREE.Mesh(sharedSkullGeo, scaleMat);
    skullMesh.castShadow = true;
    headPivot.add(skullMesh);

    // Dramatic 11-horn radial sweeping dragon crown & cheek spikes (single merged draw call!)
    const crownMesh = new THREE.Mesh(sharedCrownHornsGeo, hornMat);
    crownMesh.castShadow = true;
    headPivot.add(crownMesh);

    // Fierce glowing smoldering amber eyes nestled deep beneath heavy armored brow ridges
    for (const eside of [-1, 1]) {
      const socket = new THREE.Mesh(sharedEyeGeo, eyeSocketMat);
      socket.position.set(eside * 1.32, 0.58, 1.12);
      socket.scale.set(1.28, 0.85, 1.45);
      headPivot.add(socket);

      const eye = new THREE.Mesh(sharedEyeGeo, eyeMat);
      eye.position.set(eside * 1.46, 0.60, 1.26);
      eye.scale.set(0.84, 0.48, 1.18);
      eye.rotation.y = eside * 0.34;
      eye.rotation.z = -eside * 0.28; // Menacing slanted dragon glare
      headPivot.add(eye);
    }

    // Prominent curved upper fangs (merged draw call)
    headPivot.add(new THREE.Mesh(sharedUpperFangsGeo, fangMat));

    // Articulated Lower Jaw (`jawPivot`)
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -0.48, -0.35);
    headPivot.add(jawPivot);

    const jawMesh = new THREE.Mesh(sharedJawGeo, scaleMat);
    jawPivot.add(jawMesh);

    // Sharp jaw-angle & chin spikes
    jawPivot.add(new THREE.Mesh(sharedJawSpikesGeo, hornMat));

    // Prominent curved lower fangs (merged draw call)
    jawPivot.add(new THREE.Mesh(sharedLowerFangsGeo, fangMat));

    // Inner Golden Gravity-Beam Throat / Mouth Core (`mouthCore` + outer plasma flare)
    const mouthCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 0.85, 0.15),
      transparent: true,
      opacity: 0.72,
      toneMapped: false,
    });
    const mouthCore = new THREE.Mesh(new THREE.SphereGeometry(0.98, 14, 10), mouthCoreMat);
    mouthCore.position.set(0, -0.26, 2.25);
    mouthCore.scale.set(0.95, 0.72, 1.9);
    headPivot.add(mouthCore);

    const mouthFlareMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(5.2, 3.5, 0.75),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mouthFlare = new THREE.Mesh(new THREE.SphereGeometry(1.55, 12, 10), mouthFlareMat);
    mouthFlare.position.set(0, -0.28, 3.55);
    headPivot.add(mouthFlare);

    // Explicit emitter anchor node inside the open mouth for vfx.js gravity beams!
    const mouthTipNode = new THREE.Object3D();
    mouthTipNode.name = `MouthTip_${spec.name}`;
    mouthTipNode.position.set(0, -0.28, 4.18);
    headPivot.add(mouthTipNode);

    necks.push({
      spec,
      neckRoot,
      segments,
      throatGlowMats,
      headPivot,
      jawPivot,
      mouthCore,
      mouthCoreMat,
      mouthFlare,
      mouthFlareMat,
      mouthTipNode,
    });
  }

  // =========================================================================
  // 5. COLOSSAL WALL-LIKE DARK-LEATHER BAT WINGS & +30% THICKER WING BONES
  // =========================================================================
  const wings = [];
  for (const side of [-1, 1]) {
    const wingName = side < 0 ? 'RightWing' : 'LeftWing';

    // 1) Shoulder Pivot elevated slightly higher & wider on upper torso back
    const shoulderPos = new THREE.Vector3(side * 9.0, 8.6, -3.2);
    const shoulderPivot = new THREE.Group();
    shoulderPivot.name = `Ghidorah_${wingName}_Shoulder`;
    shoulderPivot.position.copy(shoulderPos);
    torsoGroup.add(shoulderPivot);

    // Heavy armored deltoid shoulder cap anchoring the massive wing arm
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 10), scaleMat);
    shoulderCap.scale.set(1.15, 0.92, 0.95);
    shoulderCap.castShadow = true;
    shoulderPivot.add(shoulderCap);

    // +30% thicker muscular antique-bronze upper arm bone (humerus)
    const elbowLocal = new THREE.Vector3(side * 16.8, 6.4, -2.6);
    const upperArmGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 8.4, 3.6, -1.6),
        elbowLocal.clone(),
      ],
      4.15,
      2.95,
      12,
      10,
      { ridgeFreq: 4, ridgeAmp: 0.09, capTip: false }
    );
    const upperArmMesh = new THREE.Mesh(upperArmGeo, scaleMat);
    upperArmMesh.castShadow = true;
    shoulderPivot.add(upperArmMesh);

    // 2) Forearm Pivot (elbow)
    const forearmPivot = new THREE.Group();
    forearmPivot.name = `Ghidorah_${wingName}_Forearm`;
    forearmPivot.position.copy(elbowLocal);
    shoulderPivot.add(forearmPivot);

    // +32% thicker towering forearm rising like a fortress beam to the high wing apex wrist!
    const wristLocal = new THREE.Vector3(side * 22.4, 17.6, 2.8);
    const forearmGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 11.4, 9.6, 1.1),
        wristLocal.clone(),
      ],
      3.05,
      2.32,
      14,
      10,
      { ridgeFreq: 5, ridgeAmp: 0.09, capTip: false }
    );
    const forearmMesh = new THREE.Mesh(forearmGeo, scaleMat);
    forearmMesh.castShadow = true;
    forearmPivot.add(forearmMesh);

    // Heavy oxidized-bronze elbow spur spike
    const elbowSpurGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 0, -1.4),
        new THREE.Vector3(-side * 1.9, -1.5, -4.1),
        new THREE.Vector3(-side * 2.8, -3.1, -6.2),
      ],
      1.15,
      0.06,
      7,
      6,
      { capTip: true }
    );
    forearmPivot.add(new THREE.Mesh(elbowSpurGeo, hornMat));

    // 3) Armored Wrist Joint Pivot (Towering Wing Apex ~48m out & elevated!)
    const wristPivot = new THREE.Group();
    wristPivot.name = `Ghidorah_${wingName}_Wrist`;
    wristPivot.position.copy(wristLocal);
    forearmPivot.add(wristPivot);

    // Heavy sculpted armored wrist knuckle bulb (+32% thicker)
    const wristKnuckle = new THREE.Mesh(new THREE.SphereGeometry(2.72, 12, 10), scaleMat);
    wristKnuckle.scale.set(1.18, 0.96, 1.18);
    wristKnuckle.castShadow = true;
    wristPivot.add(wristKnuckle);

    // Massive curved apex thumb-claw crowning the wing peak!
    const thumbClawGeo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(0, 1.4, 0.8),
        new THREE.Vector3(side * 2.1, 5.4, 3.4),
        new THREE.Vector3(side * 2.8, 7.8, 6.4),
        new THREE.Vector3(side * 1.7, 6.5, 8.6),
      ],
      1.30,
      0.07,
      12,
      7,
      { taperPower: 0.86, ridgeFreq: 5, ridgeAmp: 0.08, capTip: true }
    );
    wristPivot.add(new THREE.Mesh(thumbClawGeo, hornMat));

    // Secondary hooked wing-apex talon
    const thumbClaw2Geo = createTaperedCurvedMeshGeo(
      [
        new THREE.Vector3(-side * 0.5, 1.0, 0.5),
        new THREE.Vector3(-side * 1.2, 3.8, 2.8),
        new THREE.Vector3(-side * 1.5, 4.9, 4.8),
      ],
      0.78,
      0.05,
      8,
      6,
      { capTip: true }
    );
    wristPivot.add(new THREE.Mesh(thumbClaw2Geo, talonMat));

    // 4) Five +30% Thicker Sculpted Radiating Wing-Finger Bones spanning a towering cathedral-wall silhouette (~156m wingspan!)
    const fingerPointSets = [
      // Finger 0: Leading edge primary pinion spar (sweeps towering high & wide!)
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 12.6, 7.2, 1.0),
        new THREE.Vector3(side * 24.2, 8.2, -1.8),
        new THREE.Vector3(side * 32.8, 4.8, -6.2),
      ],
      // Finger 1: Upper-outer spar
      [
        new THREE.Vector3(0, -0.4, -0.2),
        new THREE.Vector3(side * 11.8, 1.4, -1.4),
        new THREE.Vector3(side * 22.6, -2.8, -4.6),
        new THREE.Vector3(side * 30.4, -9.4, -9.0),
      ],
      // Finger 2: Mid-outer spar
      [
        new THREE.Vector3(0, -0.7, -0.3),
        new THREE.Vector3(side * 9.4, -4.6, -2.2),
        new THREE.Vector3(side * 17.6, -12.6, -5.6),
        new THREE.Vector3(side * 23.4, -22.0, -9.8),
      ],
      // Finger 3: Lower-mid spar
      [
        new THREE.Vector3(0, -0.9, -0.4),
        new THREE.Vector3(side * 5.8, -9.0, -2.6),
        new THREE.Vector3(side * 10.6, -19.8, -6.0),
        new THREE.Vector3(side * 13.6, -30.4, -9.4),
      ],
      // Finger 4: Inner trailing spar (connects seamlessly to inner Coons wing membrane!)
      [
        new THREE.Vector3(0, -1.1, -0.5),
        new THREE.Vector3(side * 1.6, -10.8, -2.8),
        new THREE.Vector3(side * 2.1, -22.8, -5.6),
        new THREE.Vector3(side * 1.4, -34.2, -8.2),
      ],
    ];

    const fingerCurves = [];
    for (let f = 0; f < fingerPointSets.length; f++) {
      const pts = fingerPointSets[f];
      const curve = new THREE.CatmullRomCurve3(pts);
      fingerCurves.push(curve);

      // +30–35% thicker sculptural bone ribs so the wing skeleton commands the silhouette
      const rStart = f === 0 ? 1.82 : 1.28 - f * 0.09;
      const rEnd = f === 0 ? 0.24 : 0.16;
      const sparGeo = createTaperedCurvedMeshGeo(pts, rStart, rEnd, 18, 7, {
        taperPower: 0.90,
        ridgeFreq: 7,
        ridgeAmp: 0.08,
        capTip: true,
      });
      const sparMesh = new THREE.Mesh(sparGeo, f === 0 ? scaleMat : hornMat);
      sparMesh.castShadow = true;
      wristPivot.add(sparMesh);
    }

    // 5) Four Outer Scalloped Curved Wing Membrane Panels (locked seamlessly between fingers 0..4!)
    const scallopDepths = [0.18, 0.21, 0.22, 0.24];
    for (let pIdx = 0; pIdx < 4; pIdx++) {
      const panelGeo = createOuterWingPanelGeometry(
        fingerCurves[pIdx],
        fingerCurves[pIdx + 1],
        side,
        14,
        10,
        scallopDepths[pIdx]
      );
      const panelMesh = new THREE.Mesh(panelGeo, wingMembraneMat);
      wristPivot.add(panelMesh);
    }

    // 6) Dynamic Coons-Patch Inner Wing Membrane (Plagiopatagium: Torso Flank -> Arm -> Wrist -> Finger 4)
    const innerMem = createInnerWingMembrane(side, 10, 12);
    const innerMemMesh = new THREE.Mesh(innerMem.geo, wingMembraneMat);
    innerMemMesh.frustumCulled = false; // Vertices update live every frame
    torsoGroup.add(innerMemMesh);

    // Pre-sample Finger 4 points in wristPivot local space for ultra-fast Coons patch updates
    const finger4SamplesLocal = [];
    for (let iu = 0; iu <= innerMem.uSegs; iu++) {
      finger4SamplesLocal.push(fingerCurves[4].getPoint(iu / innerMem.uSegs));
    }

    // Fixed torso flank curve (shoulder -> mid-rib -> hip) in torsoGroup local space
    const torsoFlankCurve = new THREE.CatmullRomCurve3([
      shoulderPos.clone(),
      new THREE.Vector3(side * 8.3, -1.6, -4.6),
      new THREE.Vector3(side * 6.5, -11.2, -3.9),
    ]);
    const torsoFlankSamples = [];
    for (let iu = 0; iu <= innerMem.uSegs; iu++) {
      torsoFlankSamples.push(torsoFlankCurve.getPoint(iu / innerMem.uSegs));
    }

    wings.push({
      side,
      shoulderPos,
      shoulderPivot,
      forearmPivot,
      wristPivot,
      elbowLocal,
      wristLocal,
      innerMem,
      innerMemMesh,
      finger4SamplesLocal,
      torsoFlankSamples,
    });
  }

  // =========================================================================
  // 6. TWIN 48m LONG ARTICULATED WHIP-TAILS WITH SPIKED MACE/RATTLE FANS
  // =========================================================================
  const TAIL_SEGMENTS = 16;
  const TAIL_SEG_LEN = 3.0; // 16 * 3.0 = 48 meters!
  const tails = [];

  // Shared tail spike blade geometry for rattle fans
  const maceSpikeGeo = createTaperedCurvedMeshGeo(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.4, -0.6), new THREE.Vector3(0, -3.2, -1.5)],
    0.42,
    0.04,
    8,
    5,
    { flattenX: 0.48, flattenY: 1.1, capTip: true }
  );

  for (let tIdx = 0; tIdx < 2; tIdx++) {
    const side = tIdx === 0 ? -1 : 1;
    const tailRoot = new THREE.Group();
    tailRoot.name = `GhidorahTail_${tIdx === 0 ? 'Right' : 'Left'}`;
    tailRoot.position.set(side * 3.2, -11.4, -4.8);
    torsoGroup.add(tailRoot);

    const segments = [];
    let parentObj = tailRoot;

    for (let s = 0; s < TAIL_SEGMENTS; s++) {
      const f0 = s / TAIL_SEGMENTS;
      const f1 = (s + 1) / TAIL_SEGMENTS;
      const r0 = THREE.MathUtils.lerp(2.55, 0.58, Math.pow(f0, 0.78));
      const r1 = THREE.MathUtils.lerp(2.55, 0.58, Math.pow(f1, 0.78));

      const segPivot = new THREE.Group();
      if (s > 0) segPivot.position.set(0, -TAIL_SEG_LEN, 0); // Tails hang downward (-Y) and curl back (-Z)
      parentObj.add(segPivot);

      const segGeo = new THREE.CylinderGeometry(r0, r1, TAIL_SEG_LEN * 1.38, 10, 4);
      segGeo.translate(0, -TAIL_SEG_LEN * 0.46, 0);
      sculptGeometry(segGeo, (v) => {
        const ring = Math.sin(v.y * 2.2) * 0.08;
        v.x *= 1.0 + ring;
        v.z *= 1.08 + ring;
      });
      segPivot.add(new THREE.Mesh(segGeo, scaleMat));

      // Sharp dorsal tail spine ridge on each segment
      const spLen = THREE.MathUtils.lerp(2.1, 0.9, f0);
      const spGeo = createTaperedCurvedMeshGeo(
        [
          new THREE.Vector3(0, -TAIL_SEG_LEN * 0.35, -r0 * 0.85),
          new THREE.Vector3(0, -TAIL_SEG_LEN * 0.65, -r0 - spLen * 0.75),
          new THREE.Vector3(0, -TAIL_SEG_LEN * 0.95, -r0 - spLen * 1.1),
        ],
        0.34 * (1 - f0 * 0.45),
        0.04,
        6,
        5,
        { flattenX: 0.4, capTip: true }
      );
      segPivot.add(new THREE.Mesh(spGeo, hornMat));

      segments.push(segPivot);
      parentObj = segPivot;
    }

    // Iconic King Ghidorah Spiked Golden Mace / Rattle Fan at tip of each tail!
    const rattleGroup = new THREE.Group();
    rattleGroup.position.set(0, -TAIL_SEG_LEN * 0.95, 0);
    parentObj.add(rattleGroup);

    const maceClubGeo = new THREE.SphereGeometry(1.15, 12, 10);
    sculptGeometry(maceClubGeo, (v) => {
      v.x *= 1.35;
      v.y *= 2.4;
      v.z *= 0.85;
      v.y -= 1.8;
    });
    rattleGroup.add(new THREE.Mesh(maceClubGeo, scaleMat));

    // Twin bilateral rows of jagged golden rattle spikes + central spear tips
    for (let k = 0; k < 5; k++) {
      const kt = k / 4;
      const yOff = -0.4 - kt * 3.1;
      const sScale = 0.75 + Math.sin(kt * Math.PI) * 0.55;
      for (const sSide of [-1, 1]) {
        const sp = new THREE.Mesh(maceSpikeGeo, hornMat);
        sp.position.set(sSide * (0.95 + Math.sin(kt * Math.PI) * 0.5), yOff, 0);
        sp.rotation.z = sSide * (0.55 + kt * 0.35);
        sp.rotation.x = 0.28;
        sp.scale.setScalar(sScale);
        rattleGroup.add(sp);
      }
    }
    // Central forked spear spikes at the very tail tip
    for (const sSide of [-0.32, 0, 0.32]) {
      const tipSp = new THREE.Mesh(maceSpikeGeo, hornMat);
      tipSp.position.set(sSide * 1.6, -3.5, 0);
      tipSp.rotation.z = sSide * 0.8;
      tipSp.scale.setScalar(sSide === 0 ? 1.45 : 1.05);
      rattleGroup.add(tipSp);
    }

    tails.push({ side, tailRoot, segments, phaseOffset: tIdx * Math.PI });
  }

  // =========================================================================
  // PRE-ALLOCATED SCRATCH OBJECTS FOR ZERO-GC 60FPS ANIMATION
  // =========================================================================
  const _mShoulder = new THREE.Matrix4();
  const _mArmToTorso = new THREE.Matrix4();
  const _mWristToTorso = new THREE.Matrix4();

  const _pElbowT = new THREE.Vector3();
  const _pWristT = new THREE.Vector3();
  const _pTopEdge = [];
  const _pRightEdge = [];
  const _pBotEdge = [];
  const _pBotCtrl = new THREE.Vector3();

  // Head aiming scratch math
  const _defaultTarget = new THREE.Vector3(-25, 36, -86);
  const _headWorldPos = new THREE.Vector3();
  const _aimForward = new THREE.Vector3();
  const _aimRight = new THREE.Vector3();
  const _aimUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _aimMat = new THREE.Matrix4();
  const _desiredWorldQ = new THREE.Quaternion();
  const _parentWorldQ = new THREE.Quaternion();
  const _desiredLocalQ = new THREE.Quaternion();
  const _naturalHeadQ = new THREE.Quaternion();
  const _naturalEuler = new THREE.Euler();

  // Persistent animation state (continuous phase prevents speed-change pops)
  let lastTime = null;
  let wingPhase = 0.6;
  let smoothCharge = 0;
  let smoothBeam = 0;
  let smoothRoar = 0;

  /**
   * Recomputes the Coons-patch inner wing membrane vertices in torsoGroup local space
   * so the golden leather remains 100% seamlessly welded across all wingbeat angles.
   */
  function updateInnerWingMembrane(wing) {
    const {
      shoulderPos,
      shoulderPivot,
      forearmPivot,
      wristPivot,
      elbowLocal,
      wristLocal,
      innerMem,
      finger4SamplesLocal,
      torsoFlankSamples,
    } = wing;

    // Update local transforms for arm chain without touching the whole scene graph
    shoulderPivot.updateMatrix();
    forearmPivot.updateMatrix();
    wristPivot.updateMatrix();

    _mShoulder.copy(shoulderPivot.matrix);
    _mArmToTorso.multiplyMatrices(_mShoulder, forearmPivot.matrix);
    _mWristToTorso.multiplyMatrices(_mArmToTorso, wristPivot.matrix);

    // Key points in torsoGroup local space
    _pElbowT.copy(elbowLocal).applyMatrix4(_mShoulder);
    _pWristT.copy(wristLocal).applyMatrix4(_mArmToTorso);

    const uSegs = innerMem.uSegs;
    const vSegs = innerMem.vSegs;

    // 1) Top leading edge (u = 0, v: 0..1): shoulder -> elbow -> wrist
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      if (!_pTopEdge[iv]) _pTopEdge[iv] = new THREE.Vector3();
      if (v <= 0.45) {
        _pTopEdge[iv].lerpVectors(shoulderPos, _pElbowT, v / 0.45);
      } else {
        _pTopEdge[iv].lerpVectors(_pElbowT, _pWristT, (v - 0.45) / 0.55);
      }
    }

    // 2) Right outer edge (v = 1, u: 0..1): live Finger 4 curve in torsoGroup space
    for (let iu = 0; iu <= uSegs; iu++) {
      if (!_pRightEdge[iu]) _pRightEdge[iu] = new THREE.Vector3();
      _pRightEdge[iu].copy(finger4SamplesLocal[iu]).applyMatrix4(_mWristToTorso);
    }

    // 3) Bottom scalloped bat-wing trailing edge (u = 1, v: 0..1): hip -> concave arch -> Finger 4 tip
    const pHip = torsoFlankSamples[uSegs];
    const pFinger4Tip = _pRightEdge[uSegs];
    // Pull control point upward & slightly toward elbow for an iconic concave dragon-wing arch
    _pBotCtrl.lerpVectors(pHip, pFinger4Tip, 0.52);
    _pBotCtrl.y += 9.5;
    _pBotCtrl.z += 2.2;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const omt = 1.0 - v;
      if (!_pBotEdge[iv]) _pBotEdge[iv] = new THREE.Vector3();
      _pBotEdge[iv]
        .set(0, 0, 0)
        .addScaledVector(pHip, omt * omt)
        .addScaledVector(_pBotCtrl, 2.0 * omt * v)
        .addScaledVector(pFinger4Tip, v * v);
    }

    // 4) Evaluate bilinearly blended Coons patch into BufferGeometry
    const p00 = shoulderPos;
    const p01 = _pWristT;
    const p10 = pHip;
    const p11 = pFinger4Tip;

    const posAttr = innerMem.geo.attributes.position;
    const arr = posAttr.array;
    const cols = vSegs + 1;

    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const omu = 1.0 - u;
      const cLeft = torsoFlankSamples[iu];
      const cRight = _pRightEdge[iu];

      for (let iv = 0; iv <= vSegs; iv++) {
        const v = iv / vSegs;
        const omv = 1.0 - v;
        const cTop = _pTopEdge[iv];
        const cBot = _pBotEdge[iv];

        // Coons patch: (1-u)Ctop + uCbot + (1-v)Cleft + vCright - bilinear(corners)
        const bx = omu * omv * p00.x + omu * v * p01.x + u * omv * p10.x + u * v * p11.x;
        const by = omu * omv * p00.y + omu * v * p01.y + u * omv * p10.y + u * v * p11.y;
        const bz = omu * omv * p00.z + omu * v * p01.z + u * omv * p10.z + u * v * p11.z;

        // Subtle organic aerodynamic belly loft
        const loft = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * 2.0;

        const idx = (iu * cols + iv) * 3;
        arr[idx] = omu * cTop.x + u * cBot.x + omv * cLeft.x + v * cRight.x - bx;
        arr[idx + 1] = omu * cTop.y + u * cBot.y + omv * cLeft.y + v * cRight.y - by;
        arr[idx + 2] = omu * cTop.z + u * cBot.z + omv * cLeft.z + v * cRight.z - bz + loft;
      }
    }

    posAttr.needsUpdate = true;
    innerMem.geo.computeVertexNormals();
  }

  // =========================================================================
  // MAIN LIVE ANIMATION UPDATE
  // =========================================================================
  function update(time, battleState = {}) {
    const dt = lastTime === null ? 0.016 : Math.min(0.05, Math.max(0, time - lastTime));
    lastTime = time;

    const phase = battleState.phase || 'idle';
    const chargeProgress = THREE.MathUtils.clamp(battleState.chargeProgress || 0, 0, 1);
    const beamPower = THREE.MathUtils.clamp(battleState.beamPower || 0, 0, 1);
    const roarAmount = THREE.MathUtils.clamp(battleState.roarAmount || 0, 0, 1);
    const retreat = THREE.MathUtils.clamp(battleState.ghidorahRetreat || 0, 0, 1);
    const targetPos = (battleState.sweepBeamActive && battleState.sweepBeamTarget)
      ? battleState.sweepBeamTarget
      : (battleState.targetPos || _defaultTarget);

    // Smooth energy states for cinematic continuity
    const lerpRate = Math.min(1, dt * 7.5);
    smoothCharge = THREE.MathUtils.lerp(smoothCharge, chargeProgress, lerpRate);
    smoothBeam = THREE.MathUtils.lerp(smoothBeam, beamPower, lerpRate);
    smoothRoar = THREE.MathUtils.lerp(smoothRoar, roarAmount, lerpRate);
    const energy = Math.max(smoothCharge * 0.9, smoothBeam);

    // -----------------------------------------------------------------------
    // 1. HEAVY COMMANDING AERIAL HOVER & WINGBEAT KINEMATICS
    // -----------------------------------------------------------------------
    // Flap faster & wider during clash or panicked victory retreat!
    const wingSpeed = 1.65 + smoothCharge * 0.52 + smoothBeam * 1.25 + smoothRoar * 0.35 + retreat * 2.2;
    wingPhase += dt * wingSpeed;

    const flapVel = Math.cos(wingPhase);
    const flapAmp = 1.0 + smoothBeam * 0.24 + smoothRoar * 0.14 + retreat * 0.35;

    // Powerful hover bobbing synchronized with downstroke lift (+ retreat ascent on defeat!)
    const hoverLift = -Math.sin(wingPhase - 0.72) * (2.6 + smoothBeam * 0.9) + retreat * 92.0;
    const stormDriftX = Math.sin(time * 0.42) * 1.4 + retreat * 28.0;
    const stormDriftZ = Math.cos(time * 0.35) * 1.1 - smoothBeam * 1.8 - retreat * 62.0;
    bodyRoot.position.set(stormDriftX, hoverLift, stormDriftZ);

    // Commanding predatory hover posture (pitches back recoiling during retreat)
    bodyRoot.rotation.x =
      0.14 +
      Math.sin(wingPhase - 0.5) * 0.065 -
      smoothCharge * 0.12 +
      smoothBeam * 0.16 -
      smoothRoar * 0.14 -
      retreat * 0.55;
    bodyRoot.rotation.z = Math.sin(time * 0.55) * 0.045 + Math.sin(time * 9.0) * retreat * 0.18;
    bodyRoot.rotation.y = Math.sin(time * 0.38) * 0.055 + retreat * 0.4;

    // Articulated wings with fluid aerodynamic phase lag (shoulder leads -> forearm -> wrist/fingers)
    for (const wing of wings) {
      const s = wing.side;
      const shoulderFlap = Math.sin(wingPhase) * 0.36 * flapAmp;
      const forearmFlap = Math.sin(wingPhase - 0.58) * 0.32 * flapAmp;
      const wristFlap = Math.sin(wingPhase - 1.12) * 0.24 * flapAmp;

      // Towering monolithic upward dihedral bias so the colossal dark-leather wings rise like an ancient wall behind the 3 necks!
      wing.shoulderPivot.rotation.set(
        -0.08 + Math.cos(wingPhase) * 0.07,
        -s * (0.28 - Math.cos(wingPhase) * 0.18 + smoothCharge * 0.12),
        s * (0.21 + shoulderFlap)
      );

      wing.forearmPivot.rotation.set(
        0.03 + Math.cos(wingPhase - 0.58) * 0.06,
        -s * (0.14 - Math.cos(wingPhase - 0.58) * 0.14),
        s * (-0.04 + forearmFlap)
      );

      wing.wristPivot.rotation.set(
        Math.cos(wingPhase - 1.12) * 0.05,
        -s * (0.06 - Math.cos(wingPhase - 1.12) * 0.11),
        s * (-0.06 + wristFlap)
      );

      updateInnerWingMembrane(wing);
    }

    // Update custom dark-umber wing membrane shader uniforms (restrained glow keeps leather dark & monumental!)
    wingMembraneMat.uniforms.uTime.value = time;
    wingMembraneMat.uniforms.uChargeGlow.value = 0.06 + energy * 0.92 + smoothRoar * 0.18;
    wingMembraneMat.uniforms.uFlapVel.value = flapVel * flapAmp;
    wingMembraneMat.uniforms.uClashPos.value.copy(targetPos);
    wingMembraneMat.uniforms.uClashPower.value = smoothBeam * 0.95 + smoothCharge * 0.28;

    // Smoked-gold / antique-bronze ominous metallic glint: 0.14 idle rising smoothly to ~0.68 during charge & clash
    const electricFlicker = energy > 0.05 ? (Math.sin(time * 34.0) * 0.06 + Math.sin(time * 57.0) * 0.04) * energy : 0;
    scaleMat.emissiveIntensity = THREE.MathUtils.clamp(0.14 + energy * 0.54 + smoothRoar * 0.08 + electricFlicker, 0.14, 0.72);
    bellyPlateMat.emissiveIntensity = THREE.MathUtils.clamp(0.10 + energy * 0.34 + smoothRoar * 0.06 + electricFlicker * 0.6, 0.10, 0.46);
    hornMat.emissiveIntensity = THREE.MathUtils.clamp(0.08 + energy * 0.32 + electricFlicker * 0.5, 0.08, 0.42);

    // -----------------------------------------------------------------------
    // 2. TALONED LEGS AERIAL SWAY & CLUTCHING
    // -----------------------------------------------------------------------
    for (const leg of legs) {
      const lPhase = time * 1.25 + (leg.side < 0 ? 0 : 1.4);
      const tense = smoothCharge * 0.25 + smoothBeam * 0.35;
      leg.hipPivot.rotation.x = -0.18 + Math.sin(wingPhase - 0.3) * 0.11 - tense * 0.4;
      leg.hipPivot.rotation.z = leg.side * (0.08 + Math.sin(lPhase) * 0.04);
      leg.shinPivot.rotation.x = 0.28 + Math.sin(wingPhase - 0.9) * 0.12 + tense * 0.35;
      leg.footPivot.rotation.x = 0.15 + tense * 0.32;
      for (let c = 0; c < leg.clawPivots.length; c++) {
        const dir = c === 3 ? -1 : 1;
        leg.clawPivots[c].rotation.x = dir * (0.12 + tense * 0.45 + Math.sin(lPhase * 1.5 + c) * 0.08);
      }
    }

    // -----------------------------------------------------------------------
    // 3. THREE INDEPENDENTLY WRITHING SERPENTINE NECKS & HEAD-TRACKING
    // -----------------------------------------------------------------------
    // Compute world transforms up to torso first so neck & head aim math is exact
    group.updateMatrixWorld(true);

    for (let nIdx = 0; nIdx < necks.length; nIdx++) {
      const neck = necks[nIdx];
      const sp = neck.spec;
      const tFreq = sp.freq * (1.0 + smoothCharge * 0.28 + smoothBeam * 0.35);
      const wTime = time * tFreq + sp.phase;

      // Neck posture choreography:
      // - idle: fierce independent serpentine coiling, rearing, and hissing snaps
      // - charge: pull back into coiled cobra lightning strike pose!
      // - clash: surge aggressively forward locking all 3 heads on targetPos!
      const coilBack = smoothCharge * (1.0 - smoothBeam * 0.85);
      const strikeForward = smoothBeam;
      const idleWrithe = 1.0 - strikeForward * 0.68;

      for (let s = 0; s < NECK_SEGMENTS; s++) {
        const frac = s / (NECK_SEGMENTS - 1);
        const seg = neck.segments[s];

        // Traveling sinusoidal dragon wave up the 12 segments
        const waveSide = Math.sin(wTime - s * 0.56) * (0.145 * idleWrithe + 0.035);
        const wavePitch = Math.cos(wTime * 0.84 - s * 0.48 + nIdx) * (0.085 * idleWrithe + 0.02);
        const waveTwist = Math.sin(wTime * 0.72 - s * 0.38) * 0.085 * idleWrithe;

        // Asymmetric predatory S-curve arch:
        // - Center (Ichi) rears towering high before arching imperiously down
        // - Left (Ni) lunges aggressively forward & low toward Godzilla
        // - Right (San) sweeps fiercely outward/toward the viewer
        const baseArchX =
          sp.pitchCurve +
          (frac < 0.42 ? sp.lowerArchBias : sp.upperArchBias) +
          (frac < 0.5 ? -coilBack * 0.13 : coilBack * 0.16) + // Cobra coil pull-back during charge!
          strikeForward * (frac < 0.4 ? 0.045 : 0.065) - // Aggressive forward lunge during clash!
          smoothRoar * (frac < 0.5 ? 0.06 : -0.04);

        // Spread left/right necks outward cleanly so all 3 thick muscular silhouettes separate dramatically
        const baseSplayZ =
          sp.splayZ * (frac < 0.45 ? 1.18 : -0.74) * (1.0 + coilBack * 0.30 - strikeForward * 0.28);
        const baseSplayY = sp.splayY * (frac < 0.5 ? 0.42 : -0.16);

        // Electric recoil vibration during triple gravity beam firing
        const tremor = strikeForward > 0.05 ? Math.sin(time * 46.0 + s * 1.9 + nIdx * 2.7) * 0.014 * strikeForward : 0;

        seg.rotation.set(
          baseArchX + wavePitch + tremor,
          baseSplayY + waveTwist,
          baseSplayZ + waveSide + tremor * 0.7
        );

        // Surging golden bio-electric energy wave climbing segments 0 -> 11 into the throat!
        const veinMat = neck.throatGlowMats[s];
        if (energy > 0.02 || smoothRoar > 0.05) {
          // During charge, wave climbs progressively up from base to skull with chargeProgress
          const surgeFront = smoothCharge * 1.25;
          const climbEnvelope = THREE.MathUtils.smoothstep(surgeFront - frac * 0.85, -0.15, 0.35);
          const pulseWave = 0.5 + 0.5 * Math.sin(frac * 9.0 - time * 16.0 - nIdx * 1.7);
          const clashCrackle = smoothBeam * (0.65 + 0.35 * Math.sin(time * 42.0 + s * 2.3 + nIdx));
          const glowStrength = Math.max(climbEnvelope * smoothCharge * (0.45 + 0.85 * pulseWave), clashCrackle, smoothRoar * 0.25);

          veinMat.opacity = THREE.MathUtils.clamp(glowStrength * 0.9, 0, 0.95);
          veinMat.color.setRGB(
            (2.2 + glowStrength * 2.6) * glowStrength,
            (1.35 + glowStrength * 1.95) * glowStrength,
            (0.22 + glowStrength * 0.55) * glowStrength
          );
        } else {
          veinMat.opacity = 0.0;
        }
      }

      // Update neck world matrices so headPivot has exact world position for target tracking
      neck.neckRoot.updateMatrixWorld(true);

      // Compute natural serpentine head orientation
      _naturalEuler.set(
        0.22 + Math.sin(wTime * 1.15) * 0.14 - smoothRoar * 0.32,
        Math.cos(wTime * 0.92) * 0.24,
        Math.sin(wTime * 0.8) * 0.16
      );
      _naturalHeadQ.setFromEuler(_naturalEuler);

      // Compute exact target-tracking orientation aiming +Z (snout/mouth) directly toward targetPos!
      neck.headPivot.getWorldPosition(_headWorldPos);
      _aimForward.copy(targetPos).sub(_headWorldPos);
      if (phase === 'idle') {
        // Distinct predatory asymmetric head scanning during idle (Center glares down, Left lunges at Godzilla, Right flares toward viewer!)
        _aimForward.add(sp.idleAimOffset);
        _aimForward.x += Math.sin(time * 0.9 + nIdx * 2.1) * 11.0;
        _aimForward.y += Math.cos(time * 0.75 + nIdx * 1.7) * 6.5;
      }
      if (_aimForward.lengthSq() > 1e-4) {
        _aimForward.normalize();
        _aimRight.crossVectors(_worldUp, _aimForward);
        if (_aimRight.lengthSq() < 1e-4) _aimRight.set(1, 0, 0);
        else _aimRight.normalize();
        _aimUp.crossVectors(_aimForward, _aimRight).normalize();

        _aimMat.makeBasis(_aimRight, _aimUp, _aimForward);
        _desiredWorldQ.setFromRotationMatrix(_aimMat);

        neck.headPivot.parent.getWorldQuaternion(_parentWorldQ);
        _desiredLocalQ.copy(_parentWorldQ).invert().multiply(_desiredWorldQ);

        // Blend smoothly: independent menacing curiosity in idle -> locked laser-focus during clash!
        const trackWeight = THREE.MathUtils.clamp(0.32 + smoothCharge * 0.42 + smoothBeam * 0.62, 0.32, 0.94);
        neck.headPivot.quaternion.copy(_naturalHeadQ).slerp(_desiredLocalQ, trackWeight);
      } else {
        neck.headPivot.quaternion.copy(_naturalHeadQ);
      }

      // High-frequency lightning-discharge head tremor during gravity beam firing
      if (smoothBeam > 0.04) {
        neck.headPivot.rotation.x += Math.sin(time * 52.0 + nIdx * 2.1) * 0.032 * smoothBeam;
        neck.headPivot.rotation.y += Math.cos(time * 47.0 + nIdx * 1.6) * 0.028 * smoothBeam;
      }

      // Articulated Lower Jaw & Molten Golden Throat/Mouth Core
      const hissJaw = Math.max(0, Math.sin(wTime * 1.35)) * 0.22;
      const jawOpen =
        0.14 +
        hissJaw * (1.0 - smoothBeam) +
        smoothRoar * 0.42 +
        smoothCharge * 0.44 +
        smoothBeam * (0.56 + 0.07 * Math.sin(time * 26.0 + nIdx * 1.9));
      neck.jawPivot.rotation.x = THREE.MathUtils.clamp(jawOpen, 0.1, 0.78);

      // Blazing HDR molten gold mouth core intensifies on charge & beam clash!
      const corePower = 0.25 + smoothRoar * 0.55 + smoothCharge * 2.4 + smoothBeam * 4.2;
      const coreFlicker = 0.88 + 0.12 * Math.sin(time * 38.0 + nIdx * 2.5);
      neck.mouthCoreMat.color.setRGB(
        1.65 * corePower * coreFlicker,
        1.08 * corePower * coreFlicker,
        0.24 * corePower * coreFlicker
      );
      neck.mouthCoreMat.opacity = THREE.MathUtils.clamp(0.45 + energy * 0.55 + smoothRoar * 0.3, 0, 1);
      const coreScale = 0.85 + smoothCharge * 0.45 + smoothBeam * 0.65;
      neck.mouthCore.scale.set(0.95 * coreScale, 0.72 * coreScale, 1.85 * coreScale);

      // Additive solar-gold plasma discharge flare right at mouth opening
      const flareAlpha = THREE.MathUtils.clamp(smoothCharge * 0.65 + smoothBeam * 0.95, 0, 1);
      neck.mouthFlareMat.opacity = flareAlpha * coreFlicker;
      neck.mouthFlare.visible = flareAlpha > 0.02;
      const flareScale = (0.55 + smoothCharge * 0.75 + smoothBeam * 1.25) * (0.9 + 0.15 * Math.sin(time * 45 + nIdx));
      neck.mouthFlare.scale.setScalar(flareScale);
    }

    // -----------------------------------------------------------------------
    // 4. TWIN 48m WHIP-TAILS COUNTER-PHASE DYNAMIC LASHING
    // -----------------------------------------------------------------------
    const tailFreq = 1.95 + smoothCharge * 0.75 + smoothBeam * 1.35;
    const tailAmp = 1.0 + smoothCharge * 0.25 + smoothBeam * 0.45;
    for (const tail of tails) {
      for (let s = 0; s < tail.segments.length; s++) {
        const frac = s / (tail.segments.length - 1);
        const seg = tail.segments[s];
        const waveZ = Math.sin(time * tailFreq - s * 0.42 + tail.phaseOffset) * (0.11 + frac * 0.16) * tailAmp;
        const waveX = Math.cos(time * tailFreq * 0.82 - s * 0.36 + tail.phaseOffset) * (0.08 + frac * 0.12) * tailAmp;

        // Sweep gracefully behind (-Z) and curl slightly outward so twin spiked maces dance visibly!
        seg.rotation.set(
          -0.08 - Math.sin(frac * Math.PI) * 0.11 + waveX,
          tail.side * 0.06,
          tail.side * (0.065 * (1.0 - frac * 0.7)) + waveZ
        );
      }
    }

    // Ensure world matrices are completely fresh for vfx.js beam attachment
    group.updateMatrixWorld(true);
  }

  // Run one initial pose update so inner wing membranes & world nodes are valid on frame 0
  update(0, { phase: 'idle', chargeProgress: 0, beamPower: 0, roarAmount: 0 });

  // =========================================================================
  // PUBLIC API
  // =========================================================================
  const _mouthVecs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  function getMouthWorldPositions() {
    group.updateMatrixWorld(true);
    for (let i = 0; i < 3; i++) {
      necks[i].mouthTipNode.getWorldPosition(_mouthVecs[i]);
    }
    return [_mouthVecs[0].clone(), _mouthVecs[1].clone(), _mouthVecs[2].clone()];
  }

  function getCoreWorldPos(out = new THREE.Vector3()) {
    group.updateMatrixWorld(true);
    return coreNode.getWorldPosition(out);
  }

  return {
    group,
    update,
    getMouthWorldPositions,
    getCoreWorldPos,
  };
}
