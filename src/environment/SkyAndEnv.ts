import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TimeOfDayPhase } from '../types';

interface SkyTheme {
  elevationDeg: number;
  azimuthDeg: number;
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  streetLightFactor: number;
  cityEmissiveFactor: number;
  starOpacity: number;
}

const THEMES: Record<TimeOfDayPhase, SkyTheme> = {
  sunset: {
    elevationDeg: 4.5,
    azimuthDeg: -158,
    turbidity: 8.5,
    rayleigh: 2.6,
    mieCoefficient: 0.006,
    mieDirectionalG: 0.84,
    sunColor: new THREE.Color('#ffbe78'),
    sunIntensity: 3.4,
    hemiSky: new THREE.Color('#ffaa72'),
    hemiGround: new THREE.Color('#1f2230'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#6b4d5e'),
    fogDensity: 0.00145,
    exposure: 0.82,
    streetLightFactor: 0.45,
    cityEmissiveFactor: 0.55,
    starOpacity: 0.12,
  },
  night: {
    elevationDeg: -3.5,
    azimuthDeg: 145,
    turbidity: 2.0,
    rayleigh: 0.4,
    mieCoefficient: 0.002,
    mieDirectionalG: 0.72,
    sunColor: new THREE.Color('#9ac4ff'),
    sunIntensity: 1.35,
    hemiSky: new THREE.Color('#274072'),
    hemiGround: new THREE.Color('#090d16'),
    hemiIntensity: 0.85,
    fogColor: new THREE.Color('#081022'),
    fogDensity: 0.0018,
    exposure: 1.05,
    streetLightFactor: 1.0,
    cityEmissiveFactor: 1.2,
    starOpacity: 0.95,
  },
  dawn: {
    elevationDeg: 9.0,
    azimuthDeg: 155,
    turbidity: 6.0,
    rayleigh: 1.8,
    mieCoefficient: 0.0045,
    mieDirectionalG: 0.82,
    sunColor: new THREE.Color('#ffe0b5'),
    sunIntensity: 3.1,
    hemiSky: new THREE.Color('#ffd3a8'),
    hemiGround: new THREE.Color('#262c3a'),
    hemiIntensity: 1.15,
    fogColor: new THREE.Color('#75667c'),
    fogDensity: 0.0014,
    exposure: 0.85,
    streetLightFactor: 0.3,
    cityEmissiveFactor: 0.35,
    starOpacity: 0.05,
  },
};

export class SkyAndEnvironment {
  public sky: Sky;
  public starsPoints: THREE.Points;
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;

  public sunDir = new THREE.Vector3(-0.35, 0.12, -0.92).normalize();
  public sunColor = new THREE.Color('#ffbe78');
  public streetLightFactor = 0.5;
  public cityEmissiveFactor = 0.6;

  private pmrem: THREE.PMREMGenerator;
  private garageEnvRT: THREE.WebGLRenderTarget;
  private phaseEnvRTs: THREE.WebGLRenderTarget[] = [];
  private activeEnvIndex = -1;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    // Studio HDR reflection map for Garage
    const roomEnv = new RoomEnvironment();
    this.garageEnvRT = this.pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();

    // Real physical Rayleigh/Mie Atmospheric Sky
    this.sky = new Sky();
    this.sky.scale.setScalar(1800);
    this.scene.add(this.sky);

    // Starfield for night transition
    const starCount = 750;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.14 + Math.random() * 0.86);
      const r = 820;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe6f0ff,
      size: 2.2,
      transparent: true,
      opacity: 0.15,
      fog: false,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starsPoints);

    // High-resolution 2048x2048 Directional Sun Light with PCFSoftShadowMap
    this.sunLight = new THREE.DirectionalLight(0xffbe78, 3.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 180;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xffaa72, 0x1f2230, 1.05);
    this.scene.add(this.hemiLight);

    this.bakePhaseEnvironments();
  }

  private applySkyThemeToMesh(
    skyObj: Sky,
    a: SkyTheme,
    b: SkyTheme,
    t: number
  ): THREE.Vector3 {
    const uniforms = skyObj.material.uniforms;
    const elev = THREE.MathUtils.lerp(a.elevationDeg, b.elevationDeg, t);
    const azim = THREE.MathUtils.lerp(a.azimuthDeg, b.azimuthDeg, t);
    const phi = THREE.MathUtils.degToRad(90 - elev);
    const theta = THREE.MathUtils.degToRad(azim);

    const dir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta).normalize();
    uniforms['sunPosition'].value.copy(dir);
    uniforms['turbidity'].value = THREE.MathUtils.lerp(a.turbidity, b.turbidity, t);
    uniforms['rayleigh'].value = THREE.MathUtils.lerp(a.rayleigh, b.rayleigh, t);
    uniforms['mieCoefficient'].value = THREE.MathUtils.lerp(a.mieCoefficient, b.mieCoefficient, t);
    uniforms['mieDirectionalG'].value = THREE.MathUtils.lerp(a.mieDirectionalG, b.mieDirectionalG, t);
    return dir;
  }

  private bakePhaseEnvironments(): void {
    const cycle: [TimeOfDayPhase, TimeOfDayPhase, number][] = [
      ['sunset', 'sunset', 0],
      ['sunset', 'night', 0.5],
      ['night', 'night', 0],
      ['night', 'dawn', 0.5],
      ['dawn', 'dawn', 0],
      ['dawn', 'sunset', 0.5],
    ];

    const tempScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(100);
    tempScene.add(envSky);

    // Subtle ground bounce plane for realistic lower-body reflections
    const groundGeo = new THREE.CircleGeometry(90, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({ color: 0x111622 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -2;
    tempScene.add(ground);

    for (const [a, b, t] of cycle) {
      this.applySkyThemeToMesh(envSky, THEMES[a], THEMES[b], t);
      this.phaseEnvRTs.push(this.pmrem.fromScene(tempScene, 0.015));
    }

    groundGeo.dispose();
    groundMat.dispose();
  }

  public setGarageMode(): void {
    this.scene.environment = this.garageEnvRT.texture;
    this.scene.fog = new THREE.FogExp2('#090d16', 0.014);
    this.sky.visible = false;
    this.starsPoints.visible = false;
    this.renderer.toneMappingExposure = 1.05;

    this.sunLight.position.set(8, 14, 10);
    this.sunLight.target.position.set(0, 0.6, 0);
    this.sunLight.color.setHex(0xfff5eb);
    this.sunLight.intensity = 2.6;
    this.hemiLight.color.setHex(0xdde8ff);
    this.hemiLight.groundColor.setHex(0x161a26);
    this.hemiLight.intensity = 1.1;
  }

  public setRaceMode(): void {
    this.sky.visible = true;
    this.starsPoints.visible = true;
    this.activeEnvIndex = -1;
    this.updateCycle(0, new THREE.Vector3(0, 0, 0));
  }

  public updateCycle(cycleProgress: number, playerPos: THREE.Vector3): TimeOfDayPhase {
    const wrapped = ((cycleProgress % 3) + 3) % 3;
    let fromKey: TimeOfDayPhase = 'sunset';
    let toKey: TimeOfDayPhase = 'night';
    let localT = 0;

    if (wrapped < 1) {
      fromKey = 'sunset';
      toKey = 'night';
      localT = wrapped;
    } else if (wrapped < 2) {
      fromKey = 'night';
      toKey = 'dawn';
      localT = wrapped - 1;
    } else {
      fromKey = 'dawn';
      toKey = 'sunset';
      localT = wrapped - 2;
    }

    const a = THEMES[fromKey];
    const b = THEMES[toKey];

    this.sunDir.copy(this.applySkyThemeToMesh(this.sky, a, b, localT));
    this.sunColor.copy(a.sunColor).lerp(b.sunColor, localT);

    // Keep shadow directional light above horizon even during night moon phase
    const lightDir = this.sunDir.clone();
    lightDir.y = Math.max(0.24, Math.abs(lightDir.y) + 0.14);
    lightDir.normalize();

    this.sunLight.color.copy(this.sunColor);
    this.sunLight.intensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, localT);
    this.sunLight.position.set(
      playerPos.x + lightDir.x * 64,
      playerPos.y + lightDir.y * 64,
      playerPos.z + lightDir.z * 64
    );
    this.sunLight.target.position.copy(playerPos);

    this.hemiLight.color.copy(a.hemiSky).lerp(b.hemiSky, localT);
    this.hemiLight.groundColor.copy(a.hemiGround).lerp(b.hemiGround, localT);
    this.hemiLight.intensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, localT);

    const fogCol = a.fogColor.clone().lerp(b.fogColor, localT);
    const fogDen = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, localT);
    if (!(this.scene.fog instanceof THREE.FogExp2)) {
      this.scene.fog = new THREE.FogExp2(fogCol.getHex(), fogDen);
    } else {
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.density = fogDen;
    }

    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(a.exposure, b.exposure, localT);
    this.streetLightFactor = THREE.MathUtils.lerp(a.streetLightFactor, b.streetLightFactor, localT);
    this.cityEmissiveFactor = THREE.MathUtils.lerp(a.cityEmissiveFactor, b.cityEmissiveFactor, localT);
    (this.starsPoints.material as THREE.PointsMaterial).opacity =
      THREE.MathUtils.lerp(a.starOpacity, b.starOpacity, localT);

    this.sky.position.copy(playerPos);
    this.starsPoints.position.copy(playerPos);

    const envIdx = Math.round((wrapped / 3) * this.phaseEnvRTs.length) % this.phaseEnvRTs.length;
    if (envIdx !== this.activeEnvIndex) {
      this.activeEnvIndex = envIdx;
      this.scene.environment = this.phaseEnvRTs[envIdx].texture;
    }

    if (wrapped < 0.55 || wrapped >= 2.55) return 'sunset';
    if (wrapped < 1.55) return 'night';
    return 'dawn';
  }
}
