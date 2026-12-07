import * as THREE from 'three';
import { CarId, CarSpec, CAR_SPECS } from '../types';

export interface WheelAssembly {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  isFront: boolean;
  baseY: number;
}

export interface BuiltCar {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: WheelAssembly[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  caliperMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  exhaustGlowMaterial: THREE.MeshStandardMaterial;
  exhaustTipsWorldLocal: THREE.Vector3[];
  rearWheelOffsets: THREE.Vector3[];
  headlightSpotLeft?: THREE.SpotLight;
  headlightSpotRight?: THREE.SpotLight;
  spec: CarSpec;
  hoodCamAnchor: THREE.Vector3;
}

interface BodyStation {
  z: number;         // Longitudinal position (-Z is front, +Z is rear)
  halfWidth: number; // Half-width at beltline
  bottomY: number;   // Underbody clearance
  beltY: number;     // Shoulder/fender height
  hoodY: number;     // Centerline deck/hood height
  tumble: number;    // Bottom inward taper factor (0.8 - 1.0)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Gera uma malha esculpida por seções transversais ao longo do eixo Z (-Z frente, +Z traseira)
 * com normais suavizadas para eliminar qualquer aspecto quadrado.
 */
function createLoftedBodyGeometry(
  stations: BodyStation[],
  ringSegments = 28
): THREE.BufferGeometry {
  // Interpolate stations smoothly using CatmullRom / dense sampling
  const sampleCount = 46;
  const zMin = stations[0].z;
  const zMax = stations[stations.length - 1].z;

  const sampleStation = (tNorm: number): BodyStation => {
    const z = lerp(zMin, zMax, tNorm);
    let idx = 0;
    while (idx < stations.length - 2 && stations[idx + 1].z < z) {
      idx++;
    }
    const s0 = stations[idx];
    const s1 = stations[idx + 1];
    const localT =
      s1.z === s0.z ? 0 : Math.max(0, Math.min(1, (z - s0.z) / (s1.z - s0.z)));
    const st = localT * localT * (3 - 2 * localT);
    return {
      z,
      halfWidth: lerp(s0.halfWidth, s1.halfWidth, st),
      bottomY: lerp(s0.bottomY, s1.bottomY, st),
      beltY: lerp(s0.beltY, s1.beltY, st),
      hoodY: lerp(s0.hoodY, s1.hoodY, st),
      tumble: lerp(s0.tumble, s1.tumble, st),
    };
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const v = i / sampleCount;
    const s = sampleStation(v);

    // Build closed cross-section ring starting from bottom-center, going right, up, over top, left, down
    for (let j = 0; j <= ringSegments; j++) {
      const u = j / ringSegments;
      const theta = u * Math.PI * 2; // 0 = top-center, PI/2 = right, PI = bottom, 3PI/2 = left
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let x = 0;
      let y = 0;

      if (cosT >= 0) {
        // Upper half (hood/beltline/fenders)
        const absSin = Math.abs(sinT);
        // Sculpted fender swell near edges, smooth crown in center
        const crownBlend = Math.pow(cosT, 0.72);
        const sideFactor = Math.pow(absSin, 0.85);
        x = Math.sign(sinT) * s.halfWidth * sideFactor;
        // Slight fender arch rise for sculpted shoulders
        const shoulderBump = Math.sin(absSin * Math.PI) * 0.035;
        y = lerp(s.beltY, s.hoodY, crownBlend) + shoulderBump;
      } else {
        // Lower half (body side skirt -> rocker -> flat floor)
        const lowerT = -cosT; // 0 at beltline, 1 at bottom center
        const absSin = Math.abs(sinT);
        const widthScale = lerp(1.0, s.tumble, smoothstep(0.15, 0.85, lowerT));
        x = Math.sign(sinT) * s.halfWidth * Math.pow(absSin, 0.7) * widthScale;
        y = lerp(s.beltY, s.bottomY, Math.pow(lowerT, 0.78));
      }

      positions.push(x, y, s.z);
      uvs.push(u, v);
    }
  }

  const stride = ringSegments + 1;
  for (let i = 0; i < sampleCount; i++) {
    for (let j = 0; j < ringSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);

      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close front nose cap (i = 0) and rear fascia cap (i = sampleCount) so shell is completely solid
  const firstS = stations[0];
  const lastS = stations[stations.length - 1];
  const frontCenterIdx = positions.length / 3;
  positions.push(0, (firstS.bottomY + firstS.hoodY) * 0.52, zMin);
  uvs.push(0.5, 0);

  const rearCenterIdx = positions.length / 3;
  positions.push(0, (lastS.bottomY + lastS.hoodY) * 0.54, zMax);
  uvs.push(0.5, 1);

  for (let j = 0; j < ringSegments; j++) {
    indices.push(frontCenterIdx, j, j + 1);
    const rBase = sampleCount * stride;
    indices.push(rearCenterIdx, rBase + j + 1, rBase + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gera a cabine/vidros fumê esculpidos (para-brisa inclinado, teto curvo e vidro traseiro fastback)
 */
function createSculptedCabinGeometry(
  profile: {
    zStart: number;
    zPeak: number;
    zEnd: number;
    baseY: number;
    peakY: number;
    rearY: number;
    frontWidth: number;
    midWidth: number;
    rearWidth: number;
    teardrop?: boolean;
  }
): THREE.BufferGeometry {
  const zSteps = 26;
  const ringSteps = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= zSteps; i++) {
    const t = i / zSteps;
    const z = lerp(profile.zStart, profile.zEnd, t);

    // Height curve from front windshield base -> peak -> rear deck
    let topY: number;
    let halfW: number;
    if (z <= profile.zPeak) {
      const ft = Math.max(0, Math.min(1, (z - profile.zStart) / (profile.zPeak - profile.zStart)));
      // Smoothly curved windshield rising to roof
      topY = lerp(profile.baseY, profile.peakY, Math.pow(Math.sin(ft * Math.PI * 0.5), 0.85));
      halfW = lerp(profile.frontWidth, profile.midWidth, smoothstep(0, 1, ft));
    } else {
      const rt = Math.max(0, Math.min(1, (z - profile.zPeak) / (profile.zEnd - profile.zPeak)));
      const curvePower = profile.teardrop ? 1.35 : 1.05;
      topY = lerp(profile.peakY, profile.rearY, Math.pow(rt, curvePower));
      halfW = lerp(profile.midWidth, profile.rearWidth, smoothstep(0, 1, rt));
    }

    // Pinch ends down cleanly into body
    const endFade = Math.sin(t * Math.PI);
    const localBaseY = profile.baseY - 0.04;

    for (let j = 0; j <= ringSteps; j++) {
      const u = j / ringSteps; // 0 = left base, 0.5 = roof center, 1 = right base
      const angle = u * Math.PI; // 0..PI across top dome
      const cosA = Math.cos(angle); // 1 at left, -1 at right
      const sinA = Math.sin(angle); // 0 at base, 1 at crown

      // Tumblehome: roof narrower than glass base
      const roofNarrow = lerp(1.0, 0.78, Math.pow(sinA, 1.3));
      const x = -cosA * halfW * roofNarrow;
      const domeY = lerp(localBaseY, topY, Math.pow(sinA, 0.78));
      const y = lerp(localBaseY, domeY, smoothstep(0, 0.08, endFade));

      positions.push(x, y, z);
      uvs.push(u, t);
    }
  }

  const stride = ringSteps + 1;
  for (let i = 0; i < zSteps; i++) {
    for (let j = 0; j < ringSteps; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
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
 * Cria um para-lama alargado (arch flare) suave ao redor do arco da roda
 */
function createFenderFlareMesh(
  radius: number,
  width: number,
  thickness: number,
  material: THREE.Material
): THREE.Mesh {
  const geo = new THREE.TorusGeometry(radius, thickness, 12, 26, Math.PI * 0.96);
  geo.rotateY(Math.PI / 2);
  geo.rotateX(Math.PI * 0.02);
  geo.scale(width / (thickness * 2), 1.0, 1.04);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Cria uma asa/aerofólio com perfil aerodinâmico suavizado
 */
function createAirfoilWing(
  span: number,
  chord: number,
  archHeight: number,
  material: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-chord * 0.5, 0.015);
  shape.quadraticCurveTo(0, 0.045, chord * 0.5, -0.008);
  shape.quadraticCurveTo(0, -0.018, -chord * 0.5, 0.015);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 4,
    curveSegments: 12,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);

  // Add subtle sweep & arch along X
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const normX = x / (span * 0.5);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setY(i, y + (1 - normX * normX) * archHeight);
    pos.setZ(i, z + normX * normX * 0.07);
  }
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Cria roda esportiva realista com pneu perfilado, aro multi-raios, disco de freio e pinça fixa
 */
function buildWheelAssembly(
  radius: number,
  width: number,
  isFront: boolean,
  isLeft: boolean,
  caliperMat: THREE.Material,
  rotorTex?: THREE.Texture,
  tireBumpTex?: THREE.Texture
): WheelAssembly {
  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  steerPivot.add(spinGroup);

  // Tire profile via LatheGeometry (revolved around Y, then rotated to X)
  const rimR = radius * 0.67;
  const hw = width * 0.5;
  const tirePts: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.96, -hw * 0.85),
    new THREE.Vector2(rimR * 1.06, -hw * 0.98),
    new THREE.Vector2(radius * 0.96, -hw * 0.95),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(radius * 0.96, hw * 0.95),
    new THREE.Vector2(rimR * 1.06, hw * 0.98),
    new THREE.Vector2(rimR * 0.96, hw * 0.85),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 32);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14161b,
    roughness: 0.86,
    metalness: 0.05,
    bumpMap: tireBumpTex ?? null,
    bumpScale: 0.018,
  });
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);

  // Alloy rim outer barrel & lip
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcfd6e2,
    metalness: 0.92,
    roughness: 0.18,
  });
  const barrelGeo = new THREE.CylinderGeometry(rimR, rimR, width * 0.78, 28, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  spinGroup.add(barrel);

  // Dark inner drum
  const drumMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e25,
    metalness: 0.5,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  const drumGeo = new THREE.CylinderGeometry(rimR * 0.92, rimR * 0.92, width * 0.74, 24, 1, true);
  drumGeo.rotateZ(Math.PI / 2);
  spinGroup.add(new THREE.Mesh(drumGeo, drumMat));

  // Outer face offset sign (+1 for right side, -1 for left side)
  const sideSign = isLeft ? -1 : 1;

  // Ventilated Brake Rotor (spins with wheel)
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x9aa2ad,
    metalness: 0.88,
    roughness: 0.28,
    map: rotorTex ?? null,
  });
  const rotorGeo = new THREE.CylinderGeometry(rimR * 0.76, rimR * 0.76, 0.028, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = sideSign * 0.02;
  spinGroup.add(rotor);

  // Center Hub cap
  const hubGeo = new THREE.CylinderGeometry(0.068, 0.075, 0.07, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, rimMat);
  hub.position.x = sideSign * (hw * 0.58);
  spinGroup.add(hub);

  // 10 Y-Spokes (5 pairs)
  const spokeGeo = new THREE.BoxGeometry(0.024, rimR * 0.88, 0.022);
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const delta of [-0.14, 0.14]) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      const a = baseAngle + delta;
      const rMid = rimR * 0.52;
      spoke.position.set(
        sideSign * (hw * 0.68),
        Math.cos(a) * rMid,
        Math.sin(a) * rMid
      );
      spoke.rotation.x = -a;
      // Subtle concave dish
      spoke.rotation.z = sideSign * -0.11;
      spinGroup.add(spoke);
    }
  }

  // Colored Brake Caliper (attached to steerPivot, NOT spinGroup, so it stays stationary!)
  const caliperShape = new THREE.Shape();
  caliperShape.moveTo(-0.075, -0.055);
  caliperShape.quadraticCurveTo(0, -0.08, 0.075, -0.045);
  caliperShape.lineTo(0.085, 0.055);
  caliperShape.quadraticCurveTo(0, 0.08, -0.075, 0.045);
  caliperShape.closePath();

  const caliperGeo = new THREE.ExtrudeGeometry(caliperShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    bevelSegments: 2,
  });
  caliperGeo.center();
  caliperGeo.rotateY(Math.PI / 2);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  // Position on rear/front side of rotor so clearly visible between spokes
  caliper.position.set(sideSign * 0.035, 0.04, isFront ? 0.155 : -0.155);
  caliper.rotation.x = isFront ? -0.32 : 0.32;
  steerPivot.add(caliper);

  return {
    steerPivot,
    spinGroup,
    isFront,
    baseY: radius,
  };
}

function getStationsForCar(id: CarId): BodyStation[] {
  if (id === 'apex-gtr') {
    // Nissan GT-R R35 inspired: muscular broad nose, strong hood, wide rear haunches
    return [
      { z: -2.30, halfWidth: 0.72, bottomY: 0.14, beltY: 0.42, hoodY: 0.44, tumble: 0.90 },
      { z: -2.14, halfWidth: 0.90, bottomY: 0.13, beltY: 0.62, hoodY: 0.65, tumble: 0.92 },
      { z: -1.65, halfWidth: 0.96, bottomY: 0.13, beltY: 0.75, hoodY: 0.80, tumble: 0.93 },
      { z: -0.95, halfWidth: 0.94, bottomY: 0.13, beltY: 0.82, hoodY: 0.86, tumble: 0.91 },
      { z: 0.00,  halfWidth: 0.94, bottomY: 0.13, beltY: 0.85, hoodY: 0.86, tumble: 0.90 },
      { z: 1.05,  halfWidth: 0.98, bottomY: 0.14, beltY: 0.92, hoodY: 0.94, tumble: 0.92 },
      { z: 1.75,  halfWidth: 0.96, bottomY: 0.16, beltY: 0.95, hoodY: 0.97, tumble: 0.93 },
      { z: 2.24,  halfWidth: 0.88, bottomY: 0.24, beltY: 0.90, hoodY: 0.92, tumble: 0.90 },
    ];
  }

  if (id === 'veloce-v12') {
    // Italian V12 wedge supercar: razor-low front nose, dramatic wide rear hips
    return [
      { z: -2.34, halfWidth: 0.76, bottomY: 0.11, beltY: 0.30, hoodY: 0.32, tumble: 0.90 },
      { z: -2.05, halfWidth: 0.95, bottomY: 0.11, beltY: 0.50, hoodY: 0.54, tumble: 0.92 },
      { z: -1.42, halfWidth: 0.98, bottomY: 0.11, beltY: 0.66, hoodY: 0.68, tumble: 0.93 },
      { z: -0.70, halfWidth: 0.95, bottomY: 0.11, beltY: 0.74, hoodY: 0.75, tumble: 0.90 },
      { z: 0.20,  halfWidth: 1.02, bottomY: 0.11, beltY: 0.80, hoodY: 0.81, tumble: 0.92 },
      { z: 1.15,  halfWidth: 1.07, bottomY: 0.12, beltY: 0.88, hoodY: 0.87, tumble: 0.94 },
      { z: 1.85,  halfWidth: 1.04, bottomY: 0.16, beltY: 0.87, hoodY: 0.86, tumble: 0.92 },
      { z: 2.28,  halfWidth: 0.96, bottomY: 0.24, beltY: 0.80, hoodY: 0.79, tumble: 0.88 },
    ];
  }

  // Stuttgart 911 Turbo: sculpted dipping hood between raised fenders, iconic wide rear hips
  return [
    { z: -2.22, halfWidth: 0.68, bottomY: 0.13, beltY: 0.36, hoodY: 0.38, tumble: 0.88 },
    { z: -1.96, halfWidth: 0.90, bottomY: 0.13, beltY: 0.62, hoodY: 0.59, tumble: 0.92 },
    { z: -1.40, halfWidth: 0.94, bottomY: 0.13, beltY: 0.74, hoodY: 0.71, tumble: 0.93 },
    { z: -0.75, halfWidth: 0.91, bottomY: 0.13, beltY: 0.79, hoodY: 0.78, tumble: 0.90 },
    { z: 0.15,  halfWidth: 0.94, bottomY: 0.13, beltY: 0.83, hoodY: 0.84, tumble: 0.91 },
    { z: 1.10,  halfWidth: 1.03, bottomY: 0.14, beltY: 0.90, hoodY: 0.91, tumble: 0.94 },
    { z: 1.76,  halfWidth: 0.99, bottomY: 0.17, beltY: 0.89, hoodY: 0.88, tumble: 0.92 },
    { z: 2.18,  halfWidth: 0.86, bottomY: 0.24, beltY: 0.81, hoodY: 0.80, tumble: 0.88 },
  ];
}

export function buildSupercar(
  carId: CarId,
  paintHex?: string,
  caliperHex?: string,
  options?: { addSpotLights?: boolean; rotorTexture?: THREE.Texture; tireBumpTexture?: THREE.Texture }
): BuiltCar {
  const spec = CAR_SPECS.find((c) => c.id === carId) ?? CAR_SPECS[0];
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Automotive metallic clearcoat paint (Forza / GT PBR calibration)
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex ?? spec.defaultColor),
    metalness: 0.88,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.8,
  });

  // Reflective smoked glass allowing subtle view of dark interior cabin
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0a0f17,
    metalness: 0.14,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
    transparent: true,
    opacity: 0.78,
  });

  // Carbon fiber trim
  const carbonMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x181b22,
    metalness: 0.35,
    roughness: 0.35,
    clearcoat: 0.85,
    clearcoatRoughness: 0.18,
  });

  // Matte dark grille / diffuser plastic
  const darkTrimMaterial = new THREE.MeshStandardMaterial({
    color: 0x101318,
    metalness: 0.25,
    roughness: 0.65,
  });

  const chromeMaterial = new THREE.MeshStandardMaterial({
    color: 0xd9e1ec,
    metalness: 0.96,
    roughness: 0.12,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(caliperHex ?? spec.defaultCaliperColor),
    metalness: 0.45,
    roughness: 0.28,
  });

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xdcf4ff),
    emissiveIntensity: 2.4,
    roughness: 0.1,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff1122,
    emissive: new THREE.Color(0xff1428),
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });

  const exhaustGlowMaterial = new THREE.MeshStandardMaterial({
    color: 0x111317,
    emissive: new THREE.Color(0x00aaff),
    emissiveIntensity: 0.0,
    roughness: 0.4,
  });

  // 1. Main Sculpted Lower/Mid Body
  const stations = getStationsForCar(carId);
  const bodyGeo = createLoftedBodyGeometry(stations, 30);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  // 2. Sculpted Smoked Glass Cabin + Painted Roof Canopy
  const cabinProfile =
    carId === 'apex-gtr'
      ? {
          zStart: -0.92,
          zPeak: 0.08,
          zEnd: 1.56,
          baseY: 0.83,
          peakY: 1.32,
          rearY: 0.96,
          frontWidth: 0.78,
          midWidth: 0.76,
          rearWidth: 0.72,
          teardrop: false,
        }
      : carId === 'veloce-v12'
      ? {
          zStart: -1.10,
          zPeak: -0.05,
          zEnd: 1.48,
          baseY: 0.72,
          peakY: 1.15,
          rearY: 0.85,
          frontWidth: 0.80,
          midWidth: 0.76,
          rearWidth: 0.68,
          teardrop: false,
        }
      : {
          zStart: -0.82,
          zPeak: 0.05,
          zEnd: 1.66,
          baseY: 0.78,
          peakY: 1.29,
          rearY: 0.88,
          frontWidth: 0.75,
          midWidth: 0.74,
          rearWidth: 0.66,
          teardrop: true,
        };

  const cabinGeo = createSculptedCabinGeometry(cabinProfile);
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMaterial);
  cabinMesh.castShadow = true;
  chassis.add(cabinMesh);

  // Dark Interior Cabin Details (Bucket Seats, Dashboard & Steering Wheel tucked cleanly inside glasshouse)
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x0d1016,
    roughness: 0.85,
    metalness: 0.1,
  });
  for (const sgn of [-1, 1]) {
    const seatBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.17, 4, 8), interiorMat);
    seatBack.rotation.x = 0.28;
    seatBack.position.set(sgn * 0.28, cabinProfile.baseY + 0.09, 0.22);
    chassis.add(seatBack);
  }
  const dash = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.92, 10), interiorMat);
  dash.rotation.z = Math.PI / 2;
  dash.position.set(0, cabinProfile.baseY - 0.01, cabinProfile.zStart + 0.36);
  chassis.add(dash);

  const steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.015, 8, 16), carbonMaterial);
  steeringWheel.position.set(-0.28, cabinProfile.baseY + 0.07, cabinProfile.zStart + 0.48);
  steeringWheel.rotation.x = -0.35;
  chassis.add(steeringWheel);

  // Sculpted Hood Air Intake Vents flush along sloped hood
  for (const sgn of [-1, 1]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.016, 0.34), carbonMaterial);
    vent.position.set(sgn * 0.36, 0.725, -1.42);
    vent.rotation.x = 0.22;
    vent.rotation.y = sgn * -0.12;
    chassis.add(vent);
  }

  // Painted Roof Shell & C-pillars strip over center of cabin for realistic automotive framing
  const roofGeo = createSculptedCabinGeometry({
    ...cabinProfile,
    zStart: cabinProfile.zPeak - 0.34,
    zEnd: cabinProfile.zPeak + 0.58,
    baseY: cabinProfile.peakY - 0.07,
    peakY: cabinProfile.peakY + 0.012,
    rearY: cabinProfile.peakY - 0.11,
    frontWidth: cabinProfile.midWidth * 0.68,
    midWidth: cabinProfile.midWidth * 0.72,
    rearWidth: cabinProfile.rearWidth * 0.68,
  });
  const roofMesh = new THREE.Mesh(roofGeo, paintMaterial);
  roofMesh.castShadow = true;
  chassis.add(roofMesh);

  // 3. Wheelbase & Flared Widebody Fenders + Wheel Assemblies
  const frontZ = -1.42;
  const rearZ = 1.38;
  const frontTrackX = carId === 'veloce-v12' ? 0.90 : 0.88;
  const rearTrackX = carId === 'apex-gtr' ? 0.90 : 0.95;
  const wheelRadius = 0.345;
  const frontWidth = 0.27;
  const rearWidth = 0.32;

  const wheels: WheelAssembly[] = [];
  const wheelSpecs = [
    { x: -frontTrackX, z: frontZ, w: frontWidth, front: true, left: true },
    { x: frontTrackX, z: frontZ, w: frontWidth, front: true, left: false },
    { x: -rearTrackX, z: rearZ, w: rearWidth, front: false, left: true },
    { x: rearTrackX, z: rearZ, w: rearWidth, front: false, left: false },
  ];

  // Solid dark inner chassis tub so wheel wells & underside are never see-through
  const tubGeo = new THREE.BoxGeometry(1.36, 0.42, 3.85);
  const tubMesh = new THREE.Mesh(tubGeo, darkTrimMaterial);
  tubMesh.position.set(0, 0.36, 0);
  chassis.add(tubMesh);

  for (const ws of wheelSpecs) {
    // Dark inner wheel well liner recessed behind wheel so spokes & calipers are completely visible
    const wellGeo = new THREE.CylinderGeometry(wheelRadius + 0.04, wheelRadius + 0.04, ws.w * 0.75, 20);
    wellGeo.rotateZ(Math.PI / 2);
    const well = new THREE.Mesh(wellGeo, darkTrimMaterial);
    well.position.set(ws.x * 0.66, wheelRadius + 0.02, ws.z);
    chassis.add(well);

    // Sculpted widebody fender arch flush with body
    const flare = createFenderFlareMesh(wheelRadius + 0.058, 0.075, 0.032, paintMaterial);
    flare.position.set(ws.x + (ws.left ? -0.04 : 0.04), wheelRadius + 0.01, ws.z);
    chassis.add(flare);

    // Actual wheel assembly attached to root (stays grounded during body roll!)
    const wheel = buildWheelAssembly(
      wheelRadius,
      ws.w,
      ws.front,
      ws.left,
      caliperMaterial,
      options?.rotorTexture,
      options?.tireBumpTexture
    );
    wheel.steerPivot.position.set(ws.x, wheelRadius, ws.z);
    root.add(wheel.steerPivot);
    wheels.push(wheel);
  }

  // 4. Aerodynamic Front Splitter & Side Skirts
  const splitterShape = new THREE.Shape();
  splitterShape.moveTo(-0.88, 0.12);
  splitterShape.quadraticCurveTo(0, -0.14, 0.88, 0.12);
  splitterShape.lineTo(0.84, 0.45);
  splitterShape.lineTo(-0.84, 0.45);
  splitterShape.closePath();

  const splitterGeo = new THREE.ExtrudeGeometry(splitterShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  splitterGeo.rotateX(Math.PI / 2);
  const splitter = new THREE.Mesh(splitterGeo, carbonMaterial);
  splitter.position.set(0, 0.135, -2.26);
  splitter.castShadow = true;
  chassis.add(splitter);

  // Side Skirts
  for (const sign of [-1, 1]) {
    const skirtGeo = new THREE.CylinderGeometry(0.032, 0.038, 1.95, 10);
    skirtGeo.rotateX(Math.PI / 2);
    skirtGeo.scale(1.6, 0.6, 1);
    const skirt = new THREE.Mesh(skirtGeo, carbonMaterial);
    skirt.position.set(sign * 0.93, 0.13, -0.02);
    chassis.add(skirt);
  }

  // 5. Side Mirrors (aerodynamic teardrop stalks)
  for (const sign of [-1, 1]) {
    const mirrorGroup = new THREE.Group();
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.12, 8), carbonMaterial);
    stalk.rotation.z = sign * -0.55;
    stalk.position.set(sign * 0.04, 0.03, 0);
    mirrorGroup.add(stalk);

    const podGeo = new THREE.SphereGeometry(0.072, 16, 12);
    podGeo.scale(1.25, 0.68, 1.45);
    const pod = new THREE.Mesh(podGeo, paintMaterial);
    pod.position.set(sign * 0.09, 0.06, 0.01);
    pod.castShadow = true;
    mirrorGroup.add(pod);

    mirrorGroup.position.set(sign * 0.83, cabinProfile.baseY + 0.04, cabinProfile.zStart + 0.34);
    chassis.add(mirrorGroup);
  }

  // 6. Symmetric Rear Diffuser + Vertical Aero Fins
  const diffShape = new THREE.Shape();
  diffShape.moveTo(-0.74, -0.08);
  diffShape.lineTo(0.74, -0.08);
  diffShape.lineTo(0.66, 0.14);
  diffShape.quadraticCurveTo(0, 0.19, -0.66, 0.14);
  diffShape.closePath();

  const diffuserBaseGeo = new THREE.ExtrudeGeometry(diffShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2,
  });
  diffuserBaseGeo.center();
  const diffuserBase = new THREE.Mesh(diffuserBaseGeo, carbonMaterial);
  diffuserBase.position.set(0, 0.20, 2.15);
  chassis.add(diffuserBase);

  for (const fx of [-0.46, -0.23, 0, 0.23, 0.46]) {
    const finGeo = new THREE.BoxGeometry(0.02, 0.14, 0.26);
    const fin = new THREE.Mesh(finGeo, carbonMaterial);
    fin.position.set(fx, 0.18, 2.18);
    fin.rotation.x = 0.16;
    chassis.add(fin);
  }

  // 7. Car-Specific Iconic Styling (Front Grille, Headlights, Intakes, Taillights, Wing, Exhaust)
  const exhaustTipsWorldLocal: THREE.Vector3[] = [];

  if (carId === 'apex-gtr') {
    // GT-R V-Motion Front Grille
    const grilleGeo = new THREE.CylinderGeometry(0.55, 0.44, 0.24, 6);
    grilleGeo.rotateX(Math.PI / 2);
    grilleGeo.scale(1.15, 0.48, 0.22);
    const grille = new THREE.Mesh(grilleGeo, darkTrimMaterial);
    grille.position.set(0, 0.34, -2.26);
    chassis.add(grille);

    // Swept LED Boomerang Headlights
    for (const sign of [-1, 1]) {
      const hlGeo = new THREE.CapsuleGeometry(0.032, 0.24, 6, 12);
      hlGeo.rotateZ(sign * 0.42);
      hlGeo.rotateX(Math.PI / 2.2);
      const hl = new THREE.Mesh(hlGeo, headlightMaterial);
      hl.position.set(sign * 0.65, 0.56, -2.06);
      chassis.add(hl);
    }

    // Iconic 4 Round GT-R LED Taillights (outer large, inner slightly smaller)
    for (const sign of [-1, 1]) {
      for (const [offsetX, radiusRing] of [
        [0.64, 0.088],
        [0.42, 0.072],
      ]) {
        const ringGeo = new THREE.TorusGeometry(radiusRing, 0.017, 12, 24);
        const ring = new THREE.Mesh(ringGeo, brakeLightMaterial);
        ring.position.set(sign * offsetX, 0.72, 2.24);
        chassis.add(ring);

        const centerDot = new THREE.Mesh(
          new THREE.CircleGeometry(radiusRing * 0.45, 16),
          brakeLightMaterial
        );
        centerDot.position.set(sign * offsetX, 0.72, 2.235);
        chassis.add(centerDot);
      }
    }

    // Tall GT-R Rear Wing + Pylons
    const wing = createAirfoilWing(1.74, 0.27, 0.035, carbonMaterial);
    wing.position.set(0, 1.15, 2.02);
    chassis.add(wing);

    for (const sign of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.14), carbonMaterial);
      pylon.position.set(sign * 0.46, 1.03, 2.04);
      pylon.rotation.x = 0.18;
      chassis.add(pylon);
    }

    // Quad Titanium Exhausts
    for (const ex of [-0.62, -0.47, 0.47, 0.62]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.14, 16), chromeMaterial);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.25, 2.22);
      chassis.add(pipe);

      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.04, 14), exhaustGlowMaterial);
      core.rotation.x = Math.PI / 2;
      core.position.set(ex, 0.25, 2.28);
      chassis.add(core);
      exhaustTipsWorldLocal.push(new THREE.Vector3(ex, 0.25, 2.34));
    }
  } else if (carId === 'veloce-v12') {
    // Low aggressive Y-LED headlights
    for (const sign of [-1, 1]) {
      const blade1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.28, 6, 10), headlightMaterial);
      blade1.rotation.set(Math.PI / 2.4, 0, sign * 0.55);
      blade1.position.set(sign * 0.66, 0.45, -2.04);
      chassis.add(blade1);

      const blade2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.14, 6, 10), headlightMaterial);
      blade2.rotation.set(0.3, 0, sign * -0.4);
      blade2.position.set(sign * 0.72, 0.46, -2.12);
      chassis.add(blade2);

      // Front split air intakes
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.15, 0.18), darkTrimMaterial);
      intake.position.set(sign * 0.52, 0.24, -2.20);
      intake.rotation.y = sign * -0.18;
      chassis.add(intake);

      // Sculpted Side Air Intakes (Aventador/F40 style)
      const sideScoopOuter = createAirfoilWing(0.44, 0.26, 0.03, paintMaterial);
      sideScoopOuter.rotation.z = Math.PI / 2;
      sideScoopOuter.rotation.y = sign * 0.18;
      sideScoopOuter.position.set(sign * 1.04, 0.57, 0.62);
      chassis.add(sideScoopOuter);

      const sideVentDark = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 0.42), darkTrimMaterial);
      sideVentDark.position.set(sign * 0.96, 0.56, 0.62);
      chassis.add(sideVentDark);
    }

    // Louvered V12 Engine Cover on rear deck
    for (let i = 0; i < 4; i++) {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(0.84 - i * 0.06, 0.025, 0.12), carbonMaterial);
      louver.position.set(0, 0.87 - i * 0.01, 1.38 + i * 0.17);
      louver.rotation.x = -0.12;
      chassis.add(louver);
    }

    // Continuous + Y-shaped Rear Taillights
    const rearBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 1.56, 6, 12), brakeLightMaterial);
    rearBar.rotation.z = Math.PI / 2;
    rearBar.position.set(0, 0.72, 2.26);
    chassis.add(rearBar);

    for (const sign of [-1, 1]) {
      const yArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.18, 6, 10), brakeLightMaterial);
      yArm.rotation.z = sign * 0.75;
      yArm.position.set(sign * 0.78, 0.73, 2.24);
      chassis.add(yArm);
    }

    // Wide Supercar Wing
    const wing = createAirfoilWing(1.94, 0.29, 0.02, carbonMaterial);
    wing.position.set(0, 1.08, 2.08);
    chassis.add(wing);

    for (const sign of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.16), carbonMaterial);
      pylon.position.set(sign * 0.42, 0.94, 2.08);
      pylon.rotation.x = 0.22;
      chassis.add(pylon);
    }

    // Center Twin Hexagonal Exhaust
    for (const ex of [-0.11, 0.11]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.15, 6), chromeMaterial);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.36, 2.24);
      chassis.add(pipe);

      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 6), exhaustGlowMaterial);
      core.rotation.x = Math.PI / 2;
      core.position.set(ex, 0.36, 2.30);
      chassis.add(core);
      exhaustTipsWorldLocal.push(new THREE.Vector3(ex, 0.36, 2.35));
    }
  } else {
    // Stuttgart 911 Turbo: Iconic Oval Tilted LED Headlights + Continuous Lightbar + Ducktail Wing
    for (const sign of [-1, 1]) {
      const bezelGeo = new THREE.TorusGeometry(0.11, 0.022, 12, 24);
      const bezel = new THREE.Mesh(bezelGeo, chromeMaterial);
      bezel.scale.set(0.85, 1.18, 1);
      bezel.rotation.set(-0.68, sign * 0.22, 0);
      bezel.position.set(sign * 0.66, 0.56, -1.96);
      chassis.add(bezel);

      const lensGeo = new THREE.SphereGeometry(0.105, 16, 12);
      lensGeo.scale(0.82, 1.12, 0.45);
      const lens = new THREE.Mesh(lensGeo, headlightMaterial);
      lens.rotation.set(-0.68, sign * 0.22, 0);
      lens.position.set(sign * 0.66, 0.555, -1.96);
      chassis.add(lens);

      // Rear Quarter Turbo Side Intakes
      const qIntake = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24, 0.32), darkTrimMaterial);
      qIntake.position.set(sign * 0.96, 0.56, 0.88);
      qIntake.rotation.y = sign * -0.15;
      chassis.add(qIntake);
    }

    // Front Bumper Air Dam
    const dam = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.14), darkTrimMaterial);
    dam.position.set(0, 0.24, -2.18);
    chassis.add(dam);

    // Continuous 911 Full-Width Red LED Lightbar
    const lightbar = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 1.66, 8, 16), brakeLightMaterial);
    lightbar.rotation.z = Math.PI / 2;
    lightbar.position.set(0, 0.72, 2.17);
    chassis.add(lightbar);

    // Signature 911 Turbo Wing
    const wing = createAirfoilWing(1.62, 0.25, 0.045, paintMaterial);
    wing.position.set(0, 1.02, 1.94);
    chassis.add(wing);

    for (const sign of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.12), carbonMaterial);
      pylon.position.set(sign * 0.44, 0.93, 1.95);
      chassis.add(pylon);
    }

    // Quad Oval Exhausts
    for (const ex of [-0.58, -0.44, 0.44, 0.58]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.14, 14), chromeMaterial);
      pipe.rotation.x = Math.PI / 2;
      pipe.scale.set(1.25, 1, 0.85);
      pipe.position.set(ex, 0.25, 2.16);
      chassis.add(pipe);

      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.04, 12), exhaustGlowMaterial);
      core.rotation.x = Math.PI / 2;
      core.position.set(ex, 0.25, 2.22);
      chassis.add(core);
      exhaustTipsWorldLocal.push(new THREE.Vector3(ex, 0.25, 2.28));
    }
  }

  // Optional real Headlight SpotLights for player car illuminating road ahead
  let headlightSpotLeft: THREE.SpotLight | undefined;
  let headlightSpotRight: THREE.SpotLight | undefined;
  if (options?.addSpotLights) {
    const makeSpot = (xOffset: number) => {
      const spot = new THREE.SpotLight(0xdff2ff, 38, 115, Math.PI * 0.24, 0.55, 1.3);
      spot.position.set(xOffset, 0.58, -2.1);
      spot.target.position.set(xOffset * 0.7, 0.0, -28);
      chassis.add(spot);
      chassis.add(spot.target);
      return spot;
    };
    headlightSpotLeft = makeSpot(-0.64);
    headlightSpotRight = makeSpot(0.64);
  }

  return {
    root,
    chassis,
    wheels,
    paintMaterial,
    caliperMaterial,
    brakeLightMaterial,
    headlightMaterial,
    exhaustGlowMaterial,
    exhaustTipsWorldLocal,
    rearWheelOffsets: [
      new THREE.Vector3(-rearTrackX, 0.06, rearZ),
      new THREE.Vector3(rearTrackX, 0.06, rearZ),
    ],
    headlightSpotLeft,
    headlightSpotRight,
    spec,
    hoodCamAnchor: new THREE.Vector3(0, cabinProfile.baseY + 0.38, cabinProfile.zStart + 0.35),
  };
}
