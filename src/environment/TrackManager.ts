import * as THREE from 'three';
import { ProceduralTextures } from './Textures';

export const ROAD_WIDTH = 17.6;
export const ROAD_HALF = ROAD_WIDTH * 0.5;
export const CHUNK_LEN = 40;
export const VISIBLE_CHUNKS_AHEAD = 18;
export const VISIBLE_CHUNKS_BEHIND = 4;
export const CHECKPOINT_INTERVAL = 650;

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  dxds: number;
  dyds: number;
  yaw: number;
  curvature: number;
}

interface VegetationSlot {
  chunkIndex: number;
  matrix: THREE.Matrix4;
}

interface TrackChunk {
  index: number;
  group: THREE.Group;
  pines: VegetationSlot[];
  palms: VegetationSlot[];
  bushes: VegetationSlot[];
}

export class TrackManager {
  public group = new THREE.Group();
  private chunks = new Map<number, TrackChunk>();
  private checkpointGantries: { s: number; group: THREE.Group; passed: boolean }[] = [];
  private nextGantryS = CHECKPOINT_INTERVAL;

  private asphaltMat: THREE.MeshStandardMaterial;
  private curbMat: THREE.MeshStandardMaterial;
  private railMat: THREE.MeshStandardMaterial;
  private poleMat: THREE.MeshStandardMaterial;
  private lampBulbMat: THREE.MeshStandardMaterial;
  private tunnelWallMat: THREE.MeshStandardMaterial;
  private tunnelLedMat: THREE.MeshStandardMaterial;
  private bridgeTowerMat: THREE.MeshStandardMaterial;
  private mountainMat: THREE.MeshStandardMaterial;
  private cliffMat: THREE.MeshStandardMaterial;
  private cityMat: THREE.MeshStandardMaterial;
  private gantryMat: THREE.MeshStandardMaterial;
  private gantryGlowMat: THREE.MeshStandardMaterial;
  private gantrySignMat: THREE.MeshStandardMaterial;

  // Animated Ocean Shader
  private oceanMesh: THREE.Mesh;
  private oceanUniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
  };

  // Global InstancedMesh foliage (hundreds of trees & bushes in 5 draw calls!)
  private maxPines = 340;
  private maxPalms = 140;
  private maxBushes = 320;
  private pineTrunkInst: THREE.InstancedMesh;
  private pineCanopyInst: THREE.InstancedMesh;
  private palmTrunkInst: THREE.InstancedMesh;
  private palmCrownInst: THREE.InstancedMesh;
  private bushInst: THREE.InstancedMesh;
  private foliageDirty = true;

  // Pooled real PointLights placed on nearest poles/tunnel ahead of player
  private activeLampLights: THREE.PointLight[] = [];

  constructor(private scene: THREE.Scene, private textures: ProceduralTextures) {
    this.scene.add(this.group);

    this.asphaltMat = new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      roughnessMap: textures.asphaltRoughnessMap,
      bumpMap: textures.asphaltBumpMap,
      bumpScale: 0.045,
      roughness: 0.72,
      metalness: 0.16,
      envMapIntensity: 1.35,
    });

    this.curbMat = new THREE.MeshStandardMaterial({
      map: textures.curbMap,
      roughness: 0.6,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.railMat = new THREE.MeshStandardMaterial({
      color: 0xb2bccb,
      metalness: 0.86,
      roughness: 0.26,
      side: THREE.DoubleSide,
    });

    this.poleMat = new THREE.MeshStandardMaterial({
      color: 0x394252,
      metalness: 0.78,
      roughness: 0.34,
    });

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d0,
      emissive: new THREE.Color(0xffb85c),
      emissiveIntensity: 3.4,
    });

    this.tunnelWallMat = new THREE.MeshStandardMaterial({
      color: 0x1e232e,
      roughness: 0.78,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });

    this.tunnelLedMat = new THREE.MeshStandardMaterial({
      color: 0xd4f8ff,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 3.0,
    });

    this.bridgeTowerMat = new THREE.MeshStandardMaterial({
      color: 0xd0d7e2,
      metalness: 0.6,
      roughness: 0.3,
    });

    this.mountainMat = new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      bumpMap: textures.rockBumpMap,
      bumpScale: 0.45,
      color: 0x5c685e,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });

    this.cliffMat = new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      bumpMap: textures.rockBumpMap,
      bumpScale: 0.55,
      color: 0x6b6762,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });

    this.cityMat = new THREE.MeshStandardMaterial({
      map: textures.cityWindowMap,
      emissiveMap: textures.cityWindowEmissiveMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.9,
      roughness: 0.45,
      metalness: 0.35,
    });

    this.gantryMat = new THREE.MeshStandardMaterial({
      color: 0x1e2534,
      metalness: 0.75,
      roughness: 0.28,
    });

    this.gantryGlowMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 3.0,
    });

    this.gantrySignMat = new THREE.MeshStandardMaterial({
      map: textures.gantrySignMap,
      emissiveMap: textures.gantrySignMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.38,
      roughness: 0.4,
    });

    // Animated Coastal Ocean Shader
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.35, 0.14, -0.92).normalize() },
      uSunColor: { value: new THREE.Color(0xffbe78) },
      uSkyColor: { value: new THREE.Color(0x3a6a9c) },
    };

    const oceanGeo = new THREE.PlaneGeometry(1600, 1400, 1, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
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
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyColor;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          float w1 = sin(p.x * 0.14 + uTime * 1.6) * cos(p.y * 0.11 - uTime * 1.1);
          float w2 = sin((p.x + p.y) * 0.28 - uTime * 2.2) * 0.5;
          float w3 = cos(p.x * 0.52 - p.y * 0.45 + uTime * 2.8) * 0.25;
          vec3 N = normalize(vec3((w1 + w2) * 0.14, 1.0, (w2 + w3) * 0.14));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);

          vec3 deepWater = vec3(0.02, 0.09, 0.18);
          vec3 shallowTint = vec3(0.04, 0.22, 0.30);
          vec3 baseCol = mix(deepWater, shallowTint, clamp(0.5 + w1 * 0.35, 0.0, 1.0));
          vec3 col = mix(baseCol, uSkyColor * 0.85, clamp(fresnel * 0.9, 0.08, 0.92));

          // Specular sun shimmer path on waves
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 140.0) * 2.8;
          float broadSpec = pow(max(dot(N, H), 0.0), 22.0) * 0.32;
          col += uSunColor * (spec + broadSpec);

          // Distance atmospheric fade into horizon
          float dist = length(cameraPosition - vWorldPos);
          float fogF = 1.0 - exp(-pow(dist * 0.0014, 2.0));
          col = mix(col, uSkyColor * 0.72 + uSunColor * 0.18, clamp(fogF, 0.0, 0.92));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.position.y = -11.5;
    this.oceanMesh.visible = false; // Ocean handled by ViceAtmosphere
    this.group.add(this.oceanMesh);

    // Build Global InstancedMesh Vegetation
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3525, roughness: 0.92 });
    const pineLeafMat = new THREE.MeshStandardMaterial({ color: 0x1d4d2c, roughness: 0.85, flatShading: true });
    const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x2f6b2f, roughness: 0.78, flatShading: true });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x295932, roughness: 0.88, flatShading: true });

    const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 3.2, 6);
    pineTrunkGeo.translate(0, 1.6, 0);
    const pineCanopyGeo = new THREE.ConeGeometry(2.1, 7.2, 7);
    pineCanopyGeo.translate(0, 6.2, 0);

    const palmTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 6.8, 7);
    palmTrunkGeo.translate(0, 3.4, 0);
    const palmCrownGeo = new THREE.DodecahedronGeometry(1.75, 0);
    palmCrownGeo.scale(1.45, 0.45, 1.45);
    palmCrownGeo.translate(0, 6.9, 0);

    const bushGeo = new THREE.DodecahedronGeometry(1.25, 0);
    bushGeo.scale(1.2, 0.75, 1.2);
    bushGeo.translate(0, 0.65, 0);

    this.pineTrunkInst = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, this.maxPines);
    this.pineCanopyInst = new THREE.InstancedMesh(pineCanopyGeo, pineLeafMat, this.maxPines);
    this.palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, this.maxPalms);
    this.palmCrownInst = new THREE.InstancedMesh(palmCrownGeo, palmLeafMat, this.maxPalms);
    this.bushInst = new THREE.InstancedMesh(bushGeo, bushMat, this.maxBushes);

    for (const im of [
      this.pineTrunkInst,
      this.pineCanopyInst,
      this.palmTrunkInst,
      this.palmCrownInst,
      this.bushInst,
    ]) {
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
    }

    // 5 pooled dynamic PointLights
    for (let i = 0; i < 5; i++) {
      const pl = new THREE.PointLight(0xffb75e, 18, 52, 1.45);
      this.scene.add(pl);
      this.activeLampLights.push(pl);
    }
  }

  public getTrackPointAtS(s: number): TrackPoint {
    const x = 11 * Math.sin(s * 0.0042) + 4 * Math.sin(s * 0.011);
    const dxds = 11 * 0.0042 * Math.cos(s * 0.0042) + 4 * 0.011 * Math.cos(s * 0.011);
    const d2xds2 =
      -11 * 0.0042 * 0.0042 * Math.sin(s * 0.0042) -
      4 * 0.011 * 0.011 * Math.sin(s * 0.011);

    const cycleS = ((s % 1600) + 1600) % 1600;
    const isBridgeOrTunnel = cycleS > 480 && cycleS < 1160;
    const elevScale = isBridgeOrTunnel ? 0.2 : 1.0;
    const y = 0.6 + 1.4 * (0.5 + 0.5 * Math.sin(s * 0.0045)) * elevScale;
    const dyds = 1.4 * 0.5 * 0.0045 * Math.cos(s * 0.0045) * elevScale;
    const yaw = -Math.atan2(dxds, 1);

    return { x, y, z: -s, dxds, dyds, yaw, curvature: d2xds2 };
  }

  public isTunnelAtS(s: number): boolean {
    const cycleS = ((s % 1600) + 1600) % 1600;
    return cycleS >= 520 && cycleS <= 760;
  }

  public isBridgeAtS(s: number): boolean {
    const cycleS = ((s % 1600) + 1600) % 1600;
    return cycleS >= 800 && cycleS <= 1120;
  }

  public reset(): void {
    for (const chunk of this.chunks.values()) {
      this.group.remove(chunk.group);
      chunk.group.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      });
    }
    this.chunks.clear();

    for (const g of this.checkpointGantries) {
      this.group.remove(g.group);
    }
    this.checkpointGantries = [];
    this.nextGantryS = CHECKPOINT_INTERVAL;
    this.foliageDirty = true;

    this.update(0, 0.5, 0.5, 0, new THREE.Vector3(-0.35, 0.15, -0.92), new THREE.Color(0xffbe78), new THREE.Color(0x4b6a96));
  }

  public update(
    playerS: number,
    streetLightFactor: number,
    cityEmissiveFactor: number,
    elapsedTime = 0,
    sunDir?: THREE.Vector3,
    sunColor?: THREE.Color,
    skyHorizonColor?: THREE.Color
  ): void {
    this.lampBulbMat.emissiveIntensity = 0.65 + streetLightFactor * 3.5;
    this.cityMat.emissiveIntensity = 0.15 + cityEmissiveFactor * 1.15;

    // Update Ocean shader & position following player
    const tpPlayer = this.getTrackPointAtS(playerS);
    this.oceanMesh.position.set(tpPlayer.x - 160, -11.5, tpPlayer.z - 220);
    this.oceanUniforms.uTime.value = elapsedTime;
    if (sunDir) this.oceanUniforms.uSunDir.value.copy(sunDir);
    if (sunColor) this.oceanUniforms.uSunColor.value.copy(sunColor);
    if (skyHorizonColor) this.oceanUniforms.uSkyColor.value.copy(skyHorizonColor);

    const currentChunk = Math.floor(playerS / CHUNK_LEN);
    const minChunk = currentChunk - VISIBLE_CHUNKS_BEHIND;
    const maxChunk = currentChunk + VISIBLE_CHUNKS_AHEAD;

    for (const [idx, chunk] of this.chunks.entries()) {
      if (idx < minChunk || idx > maxChunk) {
        this.group.remove(chunk.group);
        chunk.group.traverse((obj) => {
          if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        });
        this.chunks.delete(idx);
        this.foliageDirty = true;
      }
    }

    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.chunks.has(idx)) {
        const chunk = this.buildChunk(idx);
        this.chunks.set(idx, chunk);
        this.group.add(chunk.group);
        this.foliageDirty = true;
      }
    }

    if (this.foliageDirty) {
      this.rebuildFoliageInstances();
      this.foliageDirty = false;
    }

    // Spawn upcoming checkpoint gantries
    while (this.nextGantryS < (maxChunk + 2) * CHUNK_LEN) {
      const gantry = this.buildCheckpointGantry(this.nextGantryS);
      this.checkpointGantries.push(gantry);
      this.group.add(gantry.group);
      this.nextGantryS += CHECKPOINT_INTERVAL;
    }

    this.checkpointGantries = this.checkpointGantries.filter((g) => {
      if (g.s < playerS - 180) {
        this.group.remove(g.group);
        return false;
      }
      return true;
    });

    // Position 5 pooled PointLights ahead of player
    const lightStep = 40;
    const baseS = Math.floor(playerS / lightStep) * lightStep;
    for (let i = 0; i < this.activeLampLights.length; i++) {
      const sPos = baseS + i * lightStep + 10;
      const tp = this.getTrackPointAtS(sPos);
      const inTunnel = this.isTunnelAtS(sPos);
      const light = this.activeLampLights[i];

      if (inTunnel) {
        light.color.setHex(0x88ebff);
        light.intensity = 30;
        light.position.set(tp.x, tp.y + 6.4, tp.z);
      } else {
        light.color.setHex(0xffb454);
        light.intensity = 9 + streetLightFactor * 26;
        const side = (Math.floor(sPos / lightStep) % 2 === 0 ? 1 : -1) * (ROAD_HALF + 0.8);
        light.position.set(tp.x + side, tp.y + 7.2, tp.z);
      }
    }
  }

  private rebuildFoliageInstances(): void {
    let pineCount = 0;
    let palmCount = 0;
    let bushCount = 0;

    for (const chunk of this.chunks.values()) {
      for (const p of chunk.pines) {
        if (pineCount >= this.maxPines) break;
        this.pineTrunkInst.setMatrixAt(pineCount, p.matrix);
        this.pineCanopyInst.setMatrixAt(pineCount, p.matrix);
        pineCount++;
      }
      for (const pl of chunk.palms) {
        if (palmCount >= this.maxPalms) break;
        this.palmTrunkInst.setMatrixAt(palmCount, pl.matrix);
        this.palmCrownInst.setMatrixAt(palmCount, pl.matrix);
        palmCount++;
      }
      for (const b of chunk.bushes) {
        if (bushCount >= this.maxBushes) break;
        this.bushInst.setMatrixAt(bushCount, b.matrix);
        bushCount++;
      }
    }

    this.pineTrunkInst.count = pineCount;
    this.pineCanopyInst.count = pineCount;
    this.palmTrunkInst.count = palmCount;
    this.palmCrownInst.count = palmCount;
    this.bushInst.count = bushCount;

    for (const im of [
      this.pineTrunkInst,
      this.pineCanopyInst,
      this.palmTrunkInst,
      this.palmCrownInst,
      this.bushInst,
    ]) {
      im.instanceMatrix.needsUpdate = true;
    }
  }

  public checkCheckpointCrossed(playerS: number): boolean {
    for (const g of this.checkpointGantries) {
      if (!g.passed && playerS >= g.s) {
        g.passed = true;
        return true;
      }
    }
    return false;
  }

  private buildChunk(index: number): TrackChunk {
    const group = new THREE.Group();
    const pines: VegetationSlot[] = [];
    const palms: VegetationSlot[] = [];
    const bushes: VegetationSlot[] = [];

    const startS = index * CHUNK_LEN;
    const midS = startS + CHUNK_LEN * 0.5;
    const steps = 8;
    const stepLen = CHUNK_LEN / steps;

    const inTunnel = this.isTunnelAtS(midS);
    const onBridge = this.isBridgeAtS(midS);

    const roadPos: number[] = [];
    const roadUvs: number[] = [];
    const roadIdx: number[] = [];

    const curbLeftPos: number[] = [];
    const curbRightPos: number[] = [];
    const curbUvs: number[] = [];
    const curbIdx: number[] = [];

    const railLeftPos: number[] = [];
    const railRightPos: number[] = [];
    const railIdx: number[] = [];

    const points: TrackPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      points.push(this.getTrackPointAtS(startS + i * stepLen));
    }

    for (let i = 0; i <= steps; i++) {
      const p = points[i];
      const v = (i / steps) * 2;
      const len = Math.hypot(1, p.dxds);
      const rx = 1 / len;
      const rz = p.dxds / len;

      roadPos.push(p.x - rx * ROAD_HALF, p.y, p.z - rz * ROAD_HALF);
      roadPos.push(p.x + rx * ROAD_HALF, p.y, p.z + rz * ROAD_HALF);
      roadUvs.push(0, v, 1, v);

      // 3D Raised Curbstones (zebras)
      const curbW = 0.78;
      const curbRaise = 0.08;
      curbLeftPos.push(
        p.x - rx * (ROAD_HALF + curbW),
        p.y + curbRaise,
        p.z - rz * (ROAD_HALF + curbW),
        p.x - rx * ROAD_HALF,
        p.y + 0.015,
        p.z - rz * ROAD_HALF
      );
      curbRightPos.push(
        p.x + rx * ROAD_HALF,
        p.y + 0.015,
        p.z + rz * ROAD_HALF,
        p.x + rx * (ROAD_HALF + curbW),
        p.y + curbRaise,
        p.z + rz * (ROAD_HALF + curbW)
      );
      curbUvs.push(0, v, 1, v);

      const railOffset = ROAD_HALF + 0.9;
      railLeftPos.push(
        p.x - rx * railOffset,
        p.y + 0.45,
        p.z - rz * railOffset,
        p.x - rx * railOffset,
        p.y + 0.84,
        p.z - rz * railOffset
      );
      railRightPos.push(
        p.x + rx * railOffset,
        p.y + 0.84,
        p.z + rz * railOffset,
        p.x + rx * railOffset,
        p.y + 0.45,
        p.z + rz * railOffset
      );

      if (i < steps) {
        const b = i * 2;
        roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        curbIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        railIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }

    const makeRibbon = (pos: number[], idx: number[], uvs: number[] | null, mat: THREE.Material) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      return m;
    };

    group.add(makeRibbon(roadPos, roadIdx, roadUvs, this.asphaltMat));

    const avgCurv = Math.abs(points[Math.floor(steps / 2)].curvature);
    if (avgCurv > 0.0004 || inTunnel || onBridge) {
      group.add(makeRibbon(curbLeftPos, curbIdx, curbUvs, this.curbMat));
      group.add(makeRibbon(curbRightPos, curbIdx, curbUvs, this.curbMat));
    }

    group.add(makeRibbon(railLeftPos, railIdx, null, this.railMat));
    group.add(makeRibbon(railRightPos, railIdx, null, this.railMat));

    const postGeo = new THREE.BoxGeometry(0.12, 0.88, 0.12);
    for (let i = 0; i < steps; i += 2) {
      const p = points[i];
      const len = Math.hypot(1, p.dxds);
      const rx = 1 / len;
      const rz = p.dxds / len;
      for (const sgn of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, this.poleMat);
        post.position.set(
          p.x + sgn * rx * (ROAD_HALF + 0.96),
          p.y + 0.44,
          p.z + sgn * rz * (ROAD_HALF + 0.96)
        );
        group.add(post);
      }
    }

    const midP = points[Math.floor(steps / 2)];
    const hSeed = Math.abs(Math.sin(index * 12.9898) * 43758.5453) % 1;
    const hSeed2 = Math.abs(Math.sin(index * 78.233) * 19341.123) % 1;

    if (inTunnel) {
      // Illuminated Concrete Arch Tunnel + Rows of Ceiling LED Lights
      const archGeo = new THREE.CylinderGeometry(
        ROAD_HALF + 1.9,
        ROAD_HALF + 1.9,
        CHUNK_LEN + 1.5,
        22,
        1,
        true,
        0,
        Math.PI
      );
      archGeo.rotateZ(Math.PI / 2);
      archGeo.rotateY(Math.PI / 2);
      const arch = new THREE.Mesh(archGeo, this.tunnelWallMat);
      arch.position.set(midP.x, midP.y - 0.5, midP.z);
      arch.rotation.y = midP.yaw;
      group.add(arch);

      for (const offset of [-10, 10]) {
        const p = this.getTrackPointAtS(midS + offset);
        const ribGeo = new THREE.TorusGeometry(ROAD_HALF + 1.45, 0.13, 8, 28, Math.PI);
        const rib = new THREE.Mesh(ribGeo, this.tunnelLedMat);
        rib.position.set(p.x, p.y - 0.3, p.z);
        rib.rotation.y = p.yaw;
        group.add(rib);
      }

      // Twin ceiling LED strip rows along tunnel length
      for (const lx of [-3.5, 3.5]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, CHUNK_LEN - 4), this.tunnelLedMat);
        strip.position.set(midP.x + lx, midP.y + 8.6, midP.z);
        strip.rotation.y = midP.yaw;
        group.add(strip);
      }
    } else if (onBridge) {
      // Cable-Stayed Bridge (Ponte Estaiada) over Coastal Bay
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(ROAD_WIDTH + 2.4, 1.5, CHUNK_LEN + 1.2),
        this.tunnelWallMat
      );
      deck.position.set(midP.x, midP.y - 0.82, midP.z);
      deck.rotation.y = midP.yaw;
      group.add(deck);

      const cycleS = ((midS % 1600) + 1600) % 1600;
      if ((cycleS > 840 && cycleS < 880) || (cycleS > 1020 && cycleS < 1060)) {
        // Tall A-Frame Pylon Towers
        for (const sgn of [-1, 1]) {
          const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.7, 50, 2.5), this.bridgeTowerMat);
          pylon.position.set(midP.x + sgn * (ROAD_HALF + 1.7), midP.y + 20, midP.z);
          pylon.rotation.y = midP.yaw;
          pylon.castShadow = true;
          group.add(pylon);

          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 10), this.lampBulbMat);
          beacon.position.set(midP.x + sgn * (ROAD_HALF + 1.7), midP.y + 45.5, midP.z);
          group.add(beacon);

          // Fanning Diagonal Steel Stay Cables (Ponte Estaiada)
          for (const cableZ of [-28, -18, -9, 9, 18, 28]) {
            const p0 = new THREE.Vector3(
              midP.x + sgn * (ROAD_HALF + 1.5),
              midP.y + 41,
              midP.z
            );
            const p1 = new THREE.Vector3(
              midP.x + sgn * (ROAD_HALF + 1.2),
              midP.y + 0.6,
              midP.z + cableZ
            );
            const lenC = p0.distanceTo(p1);
            const cable = new THREE.Mesh(
              new THREE.CylinderGeometry(0.06, 0.06, lenC, 6),
              this.railMat
            );
            cable.position.copy(p0).lerp(p1, 0.5);
            cable.quaternion.setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              p1.clone().sub(p0).normalize()
            );
            group.add(cable);
          }
        }
        const cross = new THREE.Mesh(
          new THREE.BoxGeometry(ROAD_WIDTH + 4.4, 2.2, 2.0),
          this.bridgeTowerMat
        );
        cross.position.set(midP.x, midP.y + 34, midP.z);
        cross.rotation.y = midP.yaw;
        group.add(cross);
      }
    } else {
      // COASTAL SIDE (LEFT, x < -ROAD_HALF): Rocky Sea Cliffs dropping into Animated Ocean
      const cliffShoulder = new THREE.Mesh(
        new THREE.BoxGeometry(8, 12.5, CHUNK_LEN + 2),
        this.cliffMat
      );
      cliffShoulder.position.set(midP.x - (ROAD_HALF + 4.5), midP.y - 6.45, midP.z);
      cliffShoulder.rotation.y = midP.yaw;
      cliffShoulder.receiveShadow = true;
      group.add(cliffShoulder);

      // Sculpted rock crags along coastline
      for (let c = 0; c < 2; c++) {
        const cragScale = 5 + ((c === 0 ? hSeed : hSeed2) * 7);
        const crag = new THREE.Mesh(
          new THREE.DodecahedronGeometry(cragScale, 0),
          this.cliffMat
        );
        crag.scale.set(1.4, 1.3, 1.7);
        crag.position.set(
          midP.x - (ROAD_HALF + 11 + c * 9),
          midP.y - 7.5,
          midP.z + (c - 0.5) * 18
        );
        crag.rotation.set(hSeed, hSeed2 * 2, 0.4);
        group.add(crag);
      }

      // SIERRA SIDE (RIGHT, x > ROAD_HALF): Coastal strip + Textured Mountains + InstancedMesh Foliage
      const rightApron = new THREE.Mesh(
        new THREE.BoxGeometry(26, 2.8, CHUNK_LEN + 2),
        new THREE.MeshStandardMaterial({ color: 0x1b261c, roughness: 0.94, metalness: 0.03 })
      );
      rightApron.position.set(midP.x + (ROAD_HALF + 13.5), midP.y - 1.5, midP.z);
      rightApron.rotation.y = midP.yaw;
      rightApron.receiveShadow = true;
      group.add(rightApron);

      // Textured Sierra Mountain Peaks on Right Side
      const mH = 34 + hSeed * 48;
      const mMesh = new THREE.Mesh(new THREE.ConeGeometry(38 + hSeed2 * 18, mH, 7), this.mountainMat);
      mMesh.position.set(midP.x + 76 + hSeed * 35, midP.y + mH * 0.42 - 3, midP.z);
      mMesh.rotation.y = hSeed * Math.PI;
      group.add(mMesh);

      // Distant Coastal City Skyline Towers on Peninsula / Sierra Foothills
      if (index % 3 === 0) {
        const bH = 26 + hSeed2 * 44;
        const bMesh = new THREE.Mesh(new THREE.BoxGeometry(14, bH, 14), this.cityMat);
        bMesh.position.set(midP.x + 42 + hSeed * 16, midP.y + bH * 0.5 - 2, midP.z);
        group.add(bMesh);
      }

      // Streetlight Pole
      const side = index % 2 === 0 ? 1 : -1;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8), this.poleMat);
      pole.position.set(midP.x + side * (ROAD_HALF + 1.3), midP.y + 4.1, midP.z);
      group.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.14), this.poleMat);
      arm.position.set(midP.x + side * (ROAD_HALF + 0.1), midP.y + 8.1, midP.z);
      group.add(arm);

      const bulb = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.35), this.lampBulbMat);
      bulb.position.set(midP.x + side * (ROAD_HALF - 0.8), midP.y + 7.98, midP.z);
      group.add(bulb);

      // Populate InstancedMesh Vegetation (Pines, Coastal Palms & Bushes)
      const dummy = new THREE.Object3D();
      for (let t = 0; t < 11; t++) {
        const r1 = Math.abs(Math.sin((index * 31 + t * 17) * 12.9898) * 43758.5453) % 1;
        const r2 = Math.abs(Math.sin((index * 47 + t * 23) * 78.233) * 19341.123) % 1;
        const localZ = midP.z + (r1 - 0.5) * CHUNK_LEN;
        const tpT = this.getTrackPointAtS(-localZ);

        // Sierra Pines & Bushes on Right Side
        const distR = ROAD_HALF + 4.5 + r2 * 44;
        dummy.position.set(tpT.x + distR, tpT.y - 0.15, tpT.z);
        const scale = 0.75 + r1 * 0.65;
        dummy.scale.setScalar(scale);
        dummy.rotation.set(0, r2 * Math.PI * 2, 0);
        dummy.updateMatrix();
        if (t % 3 === 0) {
          bushes.push({ chunkIndex: index, matrix: dummy.matrix.clone() });
        } else {
          pines.push({ chunkIndex: index, matrix: dummy.matrix.clone() });
        }
      }

      // Coastal Palms along Left Cliff Edge
      for (let pIdx = 0; pIdx < 4; pIdx++) {
        const r1 = Math.abs(Math.sin((index * 19 + pIdx * 13) * 41.23) * 9123.45) % 1;
        const localZ = midP.z + (pIdx - 1.5) * 9.5;
        const tpP = this.getTrackPointAtS(-localZ);
        dummy.position.set(tpP.x - (ROAD_HALF + 2.8 + r1 * 4.2), tpP.y - 0.18, tpP.z);
        dummy.scale.setScalar(0.85 + r1 * 0.35);
        dummy.rotation.set((r1 - 0.5) * 0.16, r1 * Math.PI * 2, (r1 - 0.5) * 0.16);
        dummy.updateMatrix();
        palms.push({ chunkIndex: index, matrix: dummy.matrix.clone() });
      }
    }

    return { index, group, pines, palms, bushes };
  }

  private buildCheckpointGantry(s: number): { s: number; group: THREE.Group; passed: boolean } {
    const tp = this.getTrackPointAtS(s);
    const g = new THREE.Group();
    g.position.set(tp.x, tp.y, tp.z);
    g.rotation.y = tp.yaw;

    for (const sgn of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 9.2, 0.8), this.gantryMat);
      pillar.position.set(sgn * (ROAD_HALF + 1.15), 4.6, 0);
      g.add(pillar);
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH + 3.4, 2.2, 0.9), this.gantryMat);
    beam.position.set(0, 8.6, 0);
    g.add(beam);

    // Highway Directional Signboard
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 2.1), this.gantrySignMat);
    sign.position.set(0, 8.6, 0.48);
    g.add(sign);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH + 2.6, 0.24, 1.0), this.gantryGlowMat);
    strip.position.set(0, 7.4, 0);
    g.add(strip);

    const roadLine = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_WIDTH, 1.25),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.75,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    roadLine.rotation.x = -Math.PI / 2;
    roadLine.position.set(0, 0.03, 0);
    g.add(roadLine);

    return { s, group: g, passed: false };
  }
}
