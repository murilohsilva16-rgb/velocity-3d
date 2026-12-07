import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import {
  CALIPER_SWATCHES,
  CAR_SPECS,
  CameraMode,
  CarId,
  GamePhase,
  HighScoreRecord,
  PAINT_SWATCHES,
  TimeOfDayPhase,
} from '../types';
import { BuiltCar, buildSupercar } from '../cars/CarBuilder';
import { createProceduralTextures, ProceduralTextures } from '../environment/Textures';
import { ViceAtmosphere } from '../world/ViceAtmosphere';
import { ROAD_HALF, TrackManager } from '../environment/TrackManager';
import { TrafficManager } from '../gameplay/TrafficManager';
import { ParticleSystem } from '../effects/ParticleSystem';
import { SoundEngine } from '../audio/SoundEngine';

const RECORD_STORAGE_KEY = 'apex_velocity_record_v1';

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private smaaPass: SMAAPass;

  private textures: ProceduralTextures;
  private viceAtmosphere: ViceAtmosphere;
  private track: TrackManager;
  private traffic: TrafficManager;
  private particles: ParticleSystem;
  private sound = new SoundEngine();

  // Garage objects
  private garageGroup = new THREE.Group();
  private turntableGroup = new THREE.Group();
  private garageOrbitAngle = 0.55;
  private garageDragging = false;
  private lastPointerX = 0;

  // Player car & state
  private selectedCarId: CarId = 'apex-gtr';
  private selectedPaintHex: string = CAR_SPECS[0].defaultColor;
  private selectedCaliperHex: string = CAR_SPECS[0].defaultCaliperColor;
  private playerCar!: BuiltCar;

  private phase: GamePhase = 'garage';
  private cameraMode: CameraMode = 'dynamic';

  // Physics state
  private playerS = 0;
  private laneX = 0;
  private headingOffset = 0;
  private speedMs = 0;
  private driftAngle = 0;
  private steerVisual = 0;
  private rollVisual = 0;
  private pitchVisual = 0;
  private wheelSpin = 0;

  // Gameplay telemetry
  private nitro = 100;
  private nitroActive = false;
  private timeLeft = 45;
  private checkpointCount = 1;
  private score = 0;
  private driftBank = 0;
  private nearMissCount = 0;
  private topSpeedKmh = 0;
  private gear = 1;
  private rpmNorm = 0.12;
  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private timeCycleProgress = 0;
  private currentTod: TimeOfDayPhase = 'sunset';
  private record: HighScoreRecord;

  // Camera smoothing
  private camPosSmooth = new THREE.Vector3(0, 4, 8);
  private camLookSmooth = new THREE.Vector3(0, 1, -10);
  private shakeIntensity = 0;

  // Input
  private keys = new Set<string>();
  private clock = new THREE.Clock();

  // DOM Elements
  private ui = {
    garageOverlay: document.getElementById('garage-ui')!,
    racingHud: document.getElementById('racing-hud')!,
    gameoverModal: document.getElementById('gameover-modal')!,
    pauseModal: document.getElementById('pause-modal')!,
    carList: document.getElementById('car-list')!,
    paintSwatches: document.getElementById('paint-swatches')!,
    caliperSwatches: document.getElementById('caliper-swatches')!,
    detailInspiration: document.getElementById('detail-inspiration')!,
    detailName: document.getElementById('detail-name')!,
    detailSubtitle: document.getElementById('detail-subtitle')!,
    detailDesc: document.getElementById('detail-desc')!,
    statSpeed: document.getElementById('stat-speed')!,
    statSpeedVal: document.getElementById('stat-speed-val')!,
    statAccel: document.getElementById('stat-accel')!,
    statAccelVal: document.getElementById('stat-accel-val')!,
    statHandling: document.getElementById('stat-handling')!,
    statHandlingVal: document.getElementById('stat-handling-val')!,
    garageRecord: document.getElementById('garage-record')!,
    hudScore: document.getElementById('hud-score')!,
    hudCheckpoint: document.getElementById('hud-checkpoint')!,
    hudDistance: document.getElementById('hud-distance')!,
    hudRecord: document.getElementById('hud-record')!,
    hudTimer: document.getElementById('hud-timer')!,
    todBadge: document.getElementById('tod-badge')!,
    btnCamera: document.getElementById('btn-camera')!,
    btnCameraLabel: document.getElementById('btn-camera-label')!,
    btnHudMute: document.getElementById('btn-hud-mute')!,
    hudMuteIcon: document.getElementById('hud-mute-icon')!,
    garageMuteIcon: document.getElementById('garage-mute-icon')!,
    countdownBanner: document.getElementById('countdown-banner')!,
    eventFeed: document.getElementById('event-feed')!,
    driftBadge: document.getElementById('drift-badge')!,
    driftPoints: document.getElementById('drift-points')!,
    hudNitroPct: document.getElementById('hud-nitro-pct')!,
    hudNitroFill: document.getElementById('hud-nitro-fill')!,
    hudGear: document.getElementById('hud-gear')!,
    hudGearBadge: document.getElementById('hud-gear-badge')!,
    hudSpeed: document.getElementById('hud-speed')!,
    hudSpeedBarVal: document.getElementById('hud-speed-bar-val')!,
    tachoNeedle: document.getElementById('tacho-needle')!,
    tachoArc: document.getElementById('tacho-arc')!,
    tachoRedline: document.getElementById('tacho-redline')!,
    tachoTicks: document.getElementById('tacho-ticks')!,
    finalScore: document.getElementById('final-score')!,
    finalRecord: document.getElementById('final-record')!,
    finalDistance: document.getElementById('final-distance')!,
    finalTopSpeed: document.getElementById('final-top-speed')!,
    finalNearMiss: document.getElementById('final-nearmiss')!,
    newRecordBanner: document.getElementById('new-record-banner')!,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.record = this.loadRecord();

    // Renderer setup (logarithmicDepthBuffer avoids distant Z-fighting flicker)
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / window.innerHeight,
      0.3,
      16000
    );

    // Post-processing: RenderPass + UnrealBloomPass + OutputPass + SMAAPass (flicker-free across all GPUs)
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.28,
      0.35,
      1.05
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.smaaPass = new SMAAPass(window.innerWidth * dpr, window.innerHeight * dpr);
    this.composer.addPass(this.smaaPass);

    // World Systems
    this.textures = createProceduralTextures();
    this.viceAtmosphere = new ViceAtmosphere(this.scene, this.renderer);
    this.track = new TrackManager(this.scene, this.textures);
    this.traffic = new TrafficManager(this.scene, this.track);
    this.particles = new ParticleSystem(this.scene, this.textures.smokeSprite);

    this.buildGarageStage();
    this.buildTachometerTicks();
    this.bindEvents();
    this.populateGarageUI();
    this.enterGarage();

    this.animate();
  }

  private loadRecord(): HighScoreRecord {
    try {
      const raw = localStorage.getItem(RECORD_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as HighScoreRecord;
    } catch {
      // ignore storage failure
    }
    return { bestScore: 0, bestDistanceKm: 0, topSpeedKmh: 0 };
  }

  private saveRecord(): void {
    try {
      localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(this.record));
    } catch {
      // ignore
    }
  }

  private buildGarageStage(): void {
    this.scene.add(this.garageGroup);
    this.garageGroup.add(this.turntableGroup);

    // Studio reflective floor
    const floorGeo = new THREE.CircleGeometry(28, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b0f18,
      metalness: 0.72,
      roughness: 0.24,
      envMapIntensity: 1.2,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    this.garageGroup.add(floor);

    // Rotating Turntable Platform
    const plinthGeo = new THREE.CylinderGeometry(3.25, 3.45, 0.22, 64);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      metalness: 0.8,
      roughness: 0.22,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = 0.11;
    plinth.receiveShadow = true;
    this.turntableGroup.add(plinth);

    // Glowing cyan accent ring around turntable
    const ringGeo = new THREE.TorusGeometry(3.26, 0.032, 12, 72);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 2.5,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.22;
    this.turntableGroup.add(ring);

    // Studio soft overhead light panels (visual reflection bars)
    const panelGeo = new THREE.PlaneGeometry(7.5, 1.3);
    panelGeo.rotateX(Math.PI / 2);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xe8f4ff, side: THREE.DoubleSide });
    for (const x of [-2.2, 2.2]) {
      const p = new THREE.Mesh(panelGeo, panelMat);
      p.position.set(x, 4.6, 0);
      this.garageGroup.add(p);
    }

    // Studio SpotLight
    const studioSpot = new THREE.SpotLight(0xffffff, 48, 28, Math.PI * 0.3, 0.5, 1.2);
    studioSpot.position.set(4.5, 7.5, 5.5);
    studioSpot.castShadow = true;
    this.garageGroup.add(studioSpot);
  }

  private spawnPlayerCar(inGarage: boolean): void {
    if (this.playerCar) {
      this.turntableGroup.remove(this.playerCar.root);
      this.scene.remove(this.playerCar.root);
    }

    this.playerCar = buildSupercar(
      this.selectedCarId,
      this.selectedPaintHex,
      this.selectedCaliperHex,
      {
        addSpotLights: !inGarage,
        rotorTexture: this.textures.rotorMap,
        tireBumpTexture: this.textures.tireBumpMap,
      }
    );

    if (inGarage) {
      this.playerCar.root.position.set(0, 0.22, 0);
      this.playerCar.root.rotation.set(0, 0, 0);
      this.turntableGroup.add(this.playerCar.root);
    } else {
      this.scene.add(this.playerCar.root);
    }
  }

  private populateGarageUI(): void {
    this.ui.carList.innerHTML = '';
    for (const spec of CAR_SPECS) {
      const btn = document.createElement('button');
      btn.className = `nav-link car-nav-btn rounded-3 p-2 px-3 d-flex justify-content-between align-items-center ${spec.id === this.selectedCarId ? 'active' : ''}`;
      btn.dataset.carId = spec.id;
      btn.innerHTML = `
        <div>
          <div class="font-display fw-bold fs-6">${spec.name}</div>
          <div class="text-secondary" style="font-size: 11px;">${spec.subtitle}</div>
        </div>
        <span class="badge bg-info bg-opacity-25 border border-info border-opacity-25 text-info font-display">${spec.physics.maxSpeedKmh} km/h</span>
      `;
      btn.addEventListener('click', () => this.selectCar(spec.id));
      this.ui.carList.appendChild(btn);
    }

    this.ui.paintSwatches.innerHTML = '';
    for (const sw of PAINT_SWATCHES) {
      const btn = document.createElement('button');
      btn.className = `swatch-btn ${sw.hex.toLowerCase() === this.selectedPaintHex.toLowerCase() ? 'active' : ''}`;
      btn.style.background = sw.hex;
      btn.title = sw.name;
      btn.addEventListener('click', () => {
        this.selectedPaintHex = sw.hex;
        this.playerCar.paintMaterial.color.set(sw.hex);
        this.playerCar.paintMaterial.metalness = sw.metalness;
        this.playerCar.paintMaterial.roughness = sw.roughness;
        this.updateSwatchActiveStates();
      });
      this.ui.paintSwatches.appendChild(btn);
    }

    this.ui.caliperSwatches.innerHTML = '';
    for (const cw of CALIPER_SWATCHES) {
      const btn = document.createElement('button');
      btn.className = `caliper-btn ${cw.hex.toLowerCase() === this.selectedCaliperHex.toLowerCase() ? 'active' : ''}`;
      btn.style.background = cw.hex;
      btn.title = cw.name;
      btn.addEventListener('click', () => {
        this.selectedCaliperHex = cw.hex;
        this.playerCar.caliperMaterial.color.set(cw.hex);
        this.updateSwatchActiveStates();
      });
      this.ui.caliperSwatches.appendChild(btn);
    }

    this.updateGarageDetails();
  }

  private updateSwatchActiveStates(): void {
    this.ui.paintSwatches.querySelectorAll('.swatch-btn').forEach((el, idx) => {
      el.classList.toggle(
        'active',
        PAINT_SWATCHES[idx].hex.toLowerCase() === this.selectedPaintHex.toLowerCase()
      );
    });
    this.ui.caliperSwatches.querySelectorAll('.caliper-btn').forEach((el, idx) => {
      el.classList.toggle(
        'active',
        CALIPER_SWATCHES[idx].hex.toLowerCase() === this.selectedCaliperHex.toLowerCase()
      );
    });
  }

  private selectCar(carId: CarId): void {
    this.selectedCarId = carId;
    const spec = CAR_SPECS.find((c) => c.id === carId)!;
    this.selectedPaintHex = spec.defaultColor;
    this.selectedCaliperHex = spec.defaultCaliperColor;

    this.ui.carList.querySelectorAll('.car-nav-btn').forEach((el) => {
      el.classList.toggle('active', (el as HTMLElement).dataset.carId === carId);
    });
    this.updateSwatchActiveStates();
    this.updateGarageDetails();
    this.spawnPlayerCar(true);
  }

  private updateGarageDetails(): void {
    const spec = CAR_SPECS.find((c) => c.id === this.selectedCarId)!;
    this.ui.detailInspiration.textContent = spec.inspiration;
    this.ui.detailName.textContent = spec.name;
    this.ui.detailSubtitle.textContent = spec.subtitle;
    this.ui.detailDesc.textContent = spec.description;

    this.ui.statSpeed.style.width = `${spec.stats.topSpeed}%`;
    this.ui.statSpeedVal.textContent = String(spec.stats.topSpeed);
    this.ui.statAccel.style.width = `${spec.stats.acceleration}%`;
    this.ui.statAccelVal.textContent = String(spec.stats.acceleration);
    this.ui.statHandling.style.width = `${spec.stats.handling}%`;
    this.ui.statHandlingVal.textContent = String(spec.stats.handling);

    this.ui.garageRecord.textContent = `${this.record.bestScore.toLocaleString('pt-BR')} PTS`;
    this.ui.hudRecord.textContent = this.record.bestScore.toLocaleString('pt-BR');
  }

  private buildTachometerTicks(): void {
    const cx = 120;
    const cy = 120;
    const startDeg = 135; // bottom-left
    const totalDeg = 270; // sweep clockwise to bottom-right (405 deg)

    const polar = (r: number, deg: number) => {
      const rad = (deg * Math.PI) / 180;
      return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
    };

    const describeArc = (r: number, a0: number, a1: number) => {
      const p0 = polar(r, a0);
      const p1 = polar(r, a1);
      const large = a1 - a0 > 180 ? 1 : 0;
      return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    };

    // Redline from 7k to 9k RPM (7/9..1 of sweep)
    const redStart = startDeg + (7 / 9) * totalDeg;
    const redEnd = startDeg + totalDeg;
    this.ui.tachoRedline.setAttribute('d', describeArc(98, redStart, redEnd));

    this.ui.tachoTicks.innerHTML = '';
    for (let i = 0; i <= 9; i++) {
      const deg = startDeg + (i / 9) * totalDeg;
      const outer = polar(88, deg);
      const inner = polar(76, deg);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(inner.x));
      line.setAttribute('y1', String(inner.y));
      line.setAttribute('x2', String(outer.x));
      line.setAttribute('y2', String(outer.y));
      line.setAttribute('class', `tacho-tick ${i >= 7 ? 'red' : ''}`);
      this.ui.tachoTicks.appendChild(line);

      const labelPos = polar(63, deg);
      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', String(labelPos.x));
      txt.setAttribute('y', String(labelPos.y));
      txt.setAttribute('class', 'tacho-num');
      txt.textContent = String(i);
      this.ui.tachoTicks.appendChild(txt);
    }
  }

  private updateTachometerUI(rpmNorm: number, speedKmh: number, gear: number): void {
    const cx = 120;
    const cy = 120;
    const clamped = Math.max(0.05, Math.min(1, rpmNorm));
    const needleDeg = -135 + clamped * 270;
    this.ui.tachoNeedle.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 120 120)`);

    // Active arc from 135 deg to 135 + clamped*270
    const startDeg = 135;
    const endDeg = startDeg + clamped * 270;
    const r = 98;
    const sRad = (startDeg * Math.PI) / 180;
    const eRad = (endDeg * Math.PI) / 180;
    const x0 = cx + r * Math.cos(sRad);
    const y0 = cy + r * Math.sin(sRad);
    const x1 = cx + r * Math.cos(eRad);
    const y1 = cy + r * Math.sin(eRad);
    const large = endDeg - startDeg > 180 ? 1 : 0;
    this.ui.tachoArc.setAttribute(
      'd',
      `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
    );

    this.ui.hudGear.textContent = String(gear);
    this.ui.hudGearBadge.textContent = String(gear);
    const spdStr = String(Math.round(speedKmh));
    this.ui.hudSpeed.textContent = spdStr;
    this.ui.hudSpeedBarVal.textContent = spdStr;
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio, 2);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h);
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(w, h);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);

      if (code === 'KeyC' && (this.phase === 'racing' || this.phase === 'countdown')) {
        this.cycleCameraMode();
      } else if (code === 'KeyM') {
        this.toggleMute();
      } else if (code === 'KeyP' || code === 'Escape') {
        if (this.phase === 'racing') {
          this.pauseRace();
        } else if (this.phase === 'paused') {
          this.resumeRace();
        }
      } else if (code === 'KeyR' && this.phase === 'racing') {
        this.laneX = 0;
        this.headingOffset = 0;
        this.driftAngle = 0;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Garage orbit drag
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.phase !== 'garage') return;
      this.garageDragging = true;
      this.lastPointerX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.garageDragging || this.phase !== 'garage') return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.garageOrbitAngle -= dx * 0.008;
    });
    window.addEventListener('pointerup', () => {
      this.garageDragging = false;
    });

    document.getElementById('btn-start-race')!.addEventListener('click', () => this.startRace());
    document.getElementById('btn-retry')!.addEventListener('click', () => this.startRace());
    document.getElementById('btn-back-garage')!.addEventListener('click', () => this.enterGarage());
    document.getElementById('btn-garage')!.addEventListener('click', () => this.enterGarage());
    document.getElementById('btn-pause')!.addEventListener('click', () => this.pauseRace());
    document.getElementById('btn-resume')!.addEventListener('click', () => this.resumeRace());
    document.getElementById('btn-pause-retry')!.addEventListener('click', () => this.startRace());
    document.getElementById('btn-pause-garage')!.addEventListener('click', () => this.enterGarage());
    document.getElementById('btn-camera')!.addEventListener('click', () => this.cycleCameraMode());
    document.getElementById('btn-garage-mute')!.addEventListener('click', () => this.toggleMute());
    document.getElementById('btn-hud-mute')!.addEventListener('click', () => this.toggleMute());
  }

  private toggleMute(): void {
    this.sound.init();
    this.sound.setMuted(!this.sound.muted);
    const cls = this.sound.muted ? 'bi bi-volume-mute-fill' : 'bi bi-volume-up-fill';
    this.ui.garageMuteIcon.className = cls;
    this.ui.hudMuteIcon.className = cls;
  }

  private pauseRace(): void {
    if (this.phase !== 'racing') return;
    this.phase = 'paused';
    this.sound.update(0, false, this.selectedCarId, 0, 0, 0, false, false);
    this.ui.pauseModal.classList.remove('hidden');
  }

  private resumeRace(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'racing';
    this.clock.getDelta(); // flush paused delta
    this.ui.pauseModal.classList.add('hidden');
  }

  private cycleCameraMode(): void {
    const order: CameraMode[] = ['dynamic', 'close', 'hood'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    const labels: Record<CameraMode, string> = {
      dynamic: '[C] Traseira',
      close: '[C] Próxima',
      hood: '[C] Capô',
    };
    this.ui.btnCameraLabel.textContent = labels[next];
  }

  public enterGarage(): void {
    this.phase = 'garage';
    this.sound.update(0, false, this.selectedCarId, 0, 0, 0, false, false);

    this.garageGroup.visible = true;
    this.track.group.visible = false;
    this.traffic.reset(-9999);
    this.particles.clear();

    this.spawnPlayerCar(true);

    this.ui.garageOverlay.classList.remove('hidden');
    this.ui.racingHud.classList.add('hidden');
    this.ui.gameoverModal.classList.add('hidden');
    this.ui.pauseModal.classList.add('hidden');
    this.updateGarageDetails();
  }

  public startRace(): void {
    this.sound.init();
    this.phase = 'countdown';
    this.countdownTimer = 2.6;
    this.lastCountdownBeep = 4;

    this.garageGroup.visible = false;
    this.track.group.visible = true;
    this.particles.clear();

    this.playerS = 0;
    this.laneX = 0;
    this.headingOffset = 0;
    this.speedMs = 0;
    this.driftAngle = 0;
    this.steerVisual = 0;
    this.rollVisual = 0;
    this.pitchVisual = 0;
    this.wheelSpin = 0;

    this.nitro = 100;
    this.nitroActive = false;
    this.timeLeft = 45;
    this.checkpointCount = 1;
    this.score = 0;
    this.driftBank = 0;
    this.nearMissCount = 0;
    this.topSpeedKmh = 0;
    this.gear = 1;
    this.rpmNorm = 0.14;
    this.timeCycleProgress = 0;

    this.track.reset();
    this.traffic.reset(0);
    this.spawnPlayerCar(false);

    const tp = this.track.getTrackPointAtS(0);
    this.playerCar.root.position.set(tp.x, tp.y, tp.z);
    this.playerCar.root.rotation.set(0, tp.yaw, 0);

    this.camPosSmooth.set(tp.x, tp.y + 3.2, tp.z + 7.5);
    this.camLookSmooth.set(tp.x, tp.y + 1.0, tp.z - 12);

    this.ui.garageOverlay.classList.add('hidden');
    this.ui.gameoverModal.classList.add('hidden');
    this.ui.pauseModal.classList.add('hidden');
    this.ui.racingHud.classList.remove('hidden');
    this.ui.countdownBanner.classList.remove('hidden');
    this.ui.driftBadge.classList.add('hidden');
    this.ui.eventFeed.innerHTML = '';
    this.ui.hudRecord.textContent = this.record.bestScore.toLocaleString('pt-BR');
    this.updateTachometerUI(0.14, 0, 1);
  }

  private pushToast(text: string, isGold = false): void {
    const el = document.createElement('div');
    el.className = `event-toast ${isGold ? 'gold' : ''}`;
    el.textContent = text;
    this.ui.eventFeed.appendChild(el);
    setTimeout(() => el.remove(), 1850);
  }

  private finishRace(): void {
    this.phase = 'gameover';
    this.sound.update(0, false, this.selectedCarId, 0, 0, 0, false);

    const finalScore = Math.floor(this.score);
    const distKm = this.playerS / 1000;
    const isNewRecord = finalScore > this.record.bestScore;

    if (isNewRecord) {
      this.record.bestScore = finalScore;
    }
    if (distKm > this.record.bestDistanceKm) {
      this.record.bestDistanceKm = distKm;
    }
    if (this.topSpeedKmh > this.record.topSpeedKmh) {
      this.record.topSpeedKmh = Math.round(this.topSpeedKmh);
    }
    this.saveRecord();

    this.ui.finalScore.textContent = finalScore.toLocaleString('pt-BR');
    this.ui.finalRecord.textContent = `${this.record.bestScore.toLocaleString('pt-BR')} PTS`;
    this.ui.finalDistance.textContent = `${distKm.toFixed(2)} km`;
    this.ui.finalTopSpeed.textContent = `${Math.round(this.topSpeedKmh)} km/h`;
    this.ui.finalNearMiss.textContent = `${this.nearMissCount}x`;
    this.ui.newRecordBanner.classList.toggle('hidden', !isNewRecord);
    this.ui.gameoverModal.classList.remove('hidden');
  }

  private updateGarage(dt: number): void {
    if (!this.garageDragging) {
      this.turntableGroup.rotation.y += dt * 0.35;
    } else {
      this.turntableGroup.rotation.y = this.garageOrbitAngle;
    }

    const camR = 6.2;
    const angle = this.garageDragging ? 0.35 : Math.sin(this.clock.elapsedTime * 0.25) * 0.28 + 0.52;
    if (Math.abs(this.camera.fov - 44) > 0.05) {
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(
      Math.sin(angle) * camR,
      2.15 + Math.sin(this.clock.elapsedTime * 0.4) * 0.14,
      Math.cos(angle) * camR
    );
    this.camera.lookAt(0, 0.72, 0);
  }

  private updateRacing(dt: number, rawDt = dt): void {
    const spec = this.playerCar.spec;

    // Countdown handling
    if (this.phase === 'countdown') {
      this.countdownTimer -= rawDt;
      const step = Math.ceil(this.countdownTimer);
      if (step !== this.lastCountdownBeep && step >= 1 && step <= 3) {
        this.lastCountdownBeep = step;
        this.ui.countdownBanner.textContent = String(step);
        this.sound.triggerCountdownBeep(false);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.ui.countdownBanner.textContent = 'VAI!';
        this.sound.triggerCountdownBeep(true);
        setTimeout(() => this.ui.countdownBanner.classList.add('hidden'), 650);
      }

      // Allow revving engine on grid!
      const revPressed = this.keys.has('KeyW') || this.keys.has('ArrowUp');
      this.rpmNorm = THREE.MathUtils.lerp(this.rpmNorm, revPressed ? 0.85 : 0.16, dt * 7);
      this.sound.update(dt, true, this.selectedCarId, this.rpmNorm, revPressed ? 1 : 0, 0, false);
      this.updateTachometerUI(this.rpmNorm, 0, 1);

      const tp = this.track.getTrackPointAtS(0);
      this.currentTod = 'sunset';
      this.track.update(0, 0.5, 0.7, this.clock.elapsedTime);
      this.updateCamera(dt, tp, 0);
      return;
    }

    // Timer countdown
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.finishRace();
      return;
    }

    // Inputs
    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const steerLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const steerRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const steerInput = steerRight - steerLeft; // +1 right, -1 left

    const wantNitro =
      this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    this.nitroActive = wantNitro && this.nitro > 1.5 && this.speedMs > 10;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - 24 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 2.2 * dt);
    }

    const maxMs = (this.nitroActive ? spec.physics.nitroSpeedKmh : spec.physics.maxSpeedKmh) / 3.6;
    const accel = spec.physics.accelForce * (this.nitroActive ? 1.58 : 1.0);

    if (throttle > 0 || this.nitroActive) {
      // Torque tapers smoothly near top speed
      const speedRatio = Math.min(1, this.speedMs / maxMs);
      const effectiveAccel = accel * (1 - 0.65 * speedRatio * speedRatio);
      this.speedMs = Math.min(maxMs, this.speedMs + effectiveAccel * dt);
    } else if (brake > 0) {
      this.speedMs = Math.max(0, this.speedMs - 56 * dt);
    } else {
      // Aerodynamic drag & rolling resistance
      this.speedMs = Math.max(0, this.speedMs - (3.5 + this.speedMs * 0.14) * dt);
    }

    const speedKmh = this.speedMs * 3.6;
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;

    // 6-speed gearbox & RPM curve
    const speedNorm = Math.min(1, speedKmh / spec.physics.maxSpeedKmh);
    const prevGear = this.gear;
    const thresholds = [0.16, 0.32, 0.49, 0.67, 0.84, 1.2];
    let targetGear = 1;
    while (targetGear < 6 && speedNorm > thresholds[targetGear - 1]) {
      targetGear++;
    }
    this.gear = targetGear;
    if (this.gear > prevGear && throttle > 0) {
      this.sound.triggerGearShift();
      // Gearshift exhaust flame pop!
      for (const localTip of this.playerCar.exhaustTipsWorldLocal) {
        const tipWorld = localTip.clone().applyMatrix4(this.playerCar.chassis.matrixWorld);
        this.particles.emitNitroFlame(tipWorld, new THREE.Vector3(0, 0, 1), true);
      }
    }

    const lowBound = this.gear === 1 ? 0 : thresholds[this.gear - 2];
    const highBound = Math.min(1.0, thresholds[this.gear - 1]);
    const gearSpan = Math.max(0.08, highBound - lowBound);
    const targetRpm = 0.22 + Math.max(0, Math.min(0.76, ((speedNorm - lowBound) / gearSpan) * 0.74));
    this.rpmNorm = THREE.MathUtils.lerp(
      this.rpmNorm,
      this.speedMs < 1 ? 0.15 : targetRpm + (this.nitroActive ? 0.08 : 0),
      dt * 12
    );

    // Track point & curve geometry at current s
    const tp = this.track.getTrackPointAtS(this.playerS);

    // Steering & Drift Dynamics
    const speedSteerFactor = Math.min(1, this.speedMs / 16) * (1 - 0.25 * speedNorm);
    const latVel = steerInput * spec.physics.turnRate * 11.5 * speedSteerFactor;
    this.laneX += latVel * dt;

    // Road curvature subtly pulls car outward unless counter-steered (arcade feel!)
    this.laneX -= tp.curvature * this.speedMs * this.speedMs * 0.045 * dt;

    // Detect Drift when turning hard at speed or braking into turn
    const isDrifting =
      Math.abs(steerInput) > 0.2 &&
      speedKmh > 92 &&
      (brake > 0 || Math.abs(tp.curvature) > 0.00045 || Math.abs(steerInput) > 0.8);
    const targetDriftAngle = isDrifting ? -steerInput * 0.28 : 0;
    this.driftAngle = THREE.MathUtils.lerp(this.driftAngle, targetDriftAngle, dt * 6.5);
    const driftIntensity = Math.min(1, Math.abs(this.driftAngle) / 0.24);

    if (driftIntensity > 0.28 && this.speedMs > 22) {
      // Charge Nitro & award Drift points
      this.nitro = Math.min(100, this.nitro + driftIntensity * 14 * dt);
      const pts = driftIntensity * 260 * dt;
      this.driftBank += pts;
      this.score += pts;
      this.ui.driftBadge.classList.remove('hidden');
      this.ui.driftPoints.textContent = `+${Math.floor(this.driftBank)}`;
    } else if (this.driftBank > 0) {
      this.driftBank = 0;
      this.ui.driftBadge.classList.add('hidden');
    }

    // Guard-rail boundary & metallic sparks
    const maxLane = ROAD_HALF - 1.15;
    if (Math.abs(this.laneX) > maxLane) {
      const side = Math.sign(this.laneX);
      this.laneX = side * maxLane;
      if (this.speedMs > 18) {
        this.speedMs *= 1 - 0.55 * dt;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.25);
        // Emit sparks along guard-rail
        const sparkPos = this.playerCar.root.position.clone();
        sparkPos.x += side * 0.95;
        sparkPos.y += 0.48;
        this.particles.emitSparks(sparkPos, -side, 3);
      }
    }

    // Advance along track
    this.playerS += this.speedMs * dt;
    this.score += this.speedMs * 0.35 * dt;

    // Update Time-of-Day smoothly: Sunset -> Night -> Dawn -> Sunset
    // Cycles continuously every ~1100m + smooth boost at checkpoints
    this.timeCycleProgress = this.playerS / 900;
    const tpNew = this.track.getTrackPointAtS(this.playerS);
    const len = Math.hypot(1, tpNew.dxds);
    const rx = 1 / len;
    const rz = tpNew.dxds / len;

    this.playerCar.root.position.set(
      tpNew.x + rx * this.laneX,
      tpNew.y,
      tpNew.z + rz * this.laneX
    );

    // Heading follows road yaw + steering lean + drift slip angle
    const targetHeading = -steerInput * 0.08 * speedSteerFactor + this.driftAngle;
    this.headingOffset = THREE.MathUtils.lerp(this.headingOffset, targetHeading, dt * 8);
    this.playerCar.root.rotation.set(tpNew.dyds * 0.65, tpNew.yaw + this.headingOffset, 0);

    // Mechanical Details:
    // 1) Front wheel steering angle
    this.steerVisual = THREE.MathUtils.lerp(this.steerVisual, -steerInput * 0.36, dt * 12);
    // 2) Wheel spin proportional to speed
    this.wheelSpin -= (this.speedMs / 0.345) * dt;
    for (const w of this.playerCar.wheels) {
      if (w.isFront) {
        w.steerPivot.rotation.y = this.steerVisual;
      }
      w.spinGroup.rotation.x = this.wheelSpin;
    }

    // 3) Realistic Suspension Body Roll (cornering), Squat (accel/nitro), Dive (braking)
    const targetRoll = -steerInput * 0.048 * Math.min(1, speedKmh / 140);
    const targetPitch = brake > 0 ? -0.042 : (throttle > 0 || this.nitroActive) ? 0.028 * (this.nitroActive ? 1.5 : 1) : 0;
    this.rollVisual = THREE.MathUtils.lerp(this.rollVisual, targetRoll, dt * 9);
    this.pitchVisual = THREE.MathUtils.lerp(this.pitchVisual, targetPitch, dt * 8);
    this.playerCar.chassis.rotation.z = this.rollVisual;
    this.playerCar.chassis.rotation.x = this.pitchVisual;

    // 4) Dynamic Brake Lights & Exhaust Glow
    this.playerCar.brakeLightMaterial.emissiveIntensity = brake > 0 ? 5.2 : 2.0;
    this.playerCar.exhaustGlowMaterial.emissiveIntensity = this.nitroActive ? 4.8 : 0.0;

    // 5) 3D Particles: Drift Smoke & Blue Nitro Exhaust Flames
    this.playerCar.root.updateMatrixWorld(true);
    if (driftIntensity > 0.3 && this.speedMs > 20) {
      for (const offset of this.playerCar.rearWheelOffsets) {
        const wPos = offset.clone().applyMatrix4(this.playerCar.root.matrixWorld);
        this.particles.emitDriftSmoke(wPos, driftIntensity);
      }
    }

    if (this.nitroActive) {
      for (const localTip of this.playerCar.exhaustTipsWorldLocal) {
        const tipWorld = localTip.clone().applyMatrix4(this.playerCar.chassis.matrixWorld);
        const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.playerCar.root.quaternion);
        this.particles.emitNitroFlame(tipWorld, dir.multiplyScalar(14), false);
      }
    }

    // Checkpoint check
    if (this.track.checkCheckpointCrossed(this.playerS)) {
      this.checkpointCount++;
      this.timeLeft = Math.min(60, this.timeLeft + 16);
      this.score += 1000;
      this.sound.triggerCheckpoint();
      this.pushToast(`CHECKPOINT ${this.checkpointCount - 1} • +16s!`, true);
    }

    // Update Environment & Track
    const cycleMod = ((this.timeCycleProgress % 3) + 3) % 3;
    this.currentTod = cycleMod < 1 ? 'sunset' : cycleMod < 2 ? 'night' : 'dawn';
    this.track.update(this.playerS, 0.6, 0.8, this.clock.elapsedTime);

    this.traffic.update(
      dt,
      this.playerS,
      this.laneX,
      this.speedMs,
      () => {
        this.nearMissCount++;
        this.score += 500;
        this.nitro = Math.min(100, this.nitro + 14);
        this.sound.triggerNearMiss();
        this.pushToast('ULTRAPASSAGEM PRÓXIMA! +500 • +NITRO');
      },
      (car, lateralDir) => {
        this.speedMs *= 0.56;
        this.laneX += lateralDir * 1.4;
        this.shakeIntensity = 0.65;
        this.sound.triggerImpact();
        this.particles.emitSparks(car.mesh.position.clone().add(new THREE.Vector3(0, 0.7, 0)), lateralDir, 10);
        this.pushToast('COLISÃO! -VELOCIDADE');
      }
    );

    this.particles.update(dt, tpNew.y);

    // Sound update (with Tunnel Acoustic Echo when inside tunnel)
    const inTunnel = this.track.isTunnelAtS(this.playerS);
    this.sound.update(
      dt,
      true,
      this.selectedCarId,
      this.rpmNorm,
      throttle,
      driftIntensity,
      this.nitroActive,
      inTunnel
    );

    // Camera update
    this.updateCamera(dt, tpNew, speedKmh);

    // Update HUD
    this.updateRacingHUD(speedKmh);
  }

  private updateCamera(
    dt: number,
    tp: { x: number; y: number; z: number; yaw: number },
    speedKmh: number
  ): void {
    const speedFactor = Math.min(1, speedKmh / 340);

    // Dynamic FOV expansion with speed & Nitro
    const baseFov = this.cameraMode === 'hood' ? 68 : this.cameraMode === 'close' ? 64 : 58;
    const targetFov = baseFov + speedFactor * 16 + (this.nitroActive ? 9 : 0);
    const nextFov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 6);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // High-speed (>220 km/h) & Nitro camera shake
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.8);
    const speedShake = speedKmh > 220 ? ((speedKmh - 220) / 180) * 0.095 : 0;
    const nitroShake = this.nitroActive ? 0.055 : 0;
    const totalShake = this.shakeIntensity * 0.16 + speedShake + nitroShake;
    const sx = (Math.random() - 0.5) * totalShake;
    const sy = (Math.random() - 0.5) * totalShake;

    const carPos = this.playerCar.root.position;
    const carQuat = this.playerCar.root.quaternion;

    if (this.cameraMode === 'hood') {
      // Positioned right above windshield showing reflective sculpted hood
      const anchor = this.playerCar.hoodCamAnchor.clone().applyMatrix4(this.playerCar.chassis.matrixWorld);
      const lookTarget = new THREE.Vector3(0, 0.75, -24).applyQuaternion(carQuat).add(carPos);
      this.camera.position.set(anchor.x + sx * 0.4, anchor.y + sy * 0.4, anchor.z);
      this.camera.lookAt(lookTarget);
      return;
    }

    const backDist = this.cameraMode === 'close' ? 4.35 : 6.4 + speedFactor * 1.1;
    const height = this.cameraMode === 'close' ? 1.55 : 2.35 + speedFactor * 0.25;
    const lookAhead = this.cameraMode === 'close' ? 14 : 18;

    const desiredPos = new THREE.Vector3(0, height, backDist)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), tp.yaw + this.headingOffset * 0.45)
      .add(carPos);

    const desiredLook = new THREE.Vector3(0, 0.95, -lookAhead)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), tp.yaw + this.headingOffset * 0.25)
      .add(carPos);

    const posLerp = Math.min(1, dt * (this.cameraMode === 'close' ? 16 : 10));
    const lookLerp = Math.min(1, dt * 14);
    this.camPosSmooth.lerp(desiredPos, posLerp);
    this.camLookSmooth.lerp(desiredLook, lookLerp);

    this.camera.position.set(this.camPosSmooth.x + sx, this.camPosSmooth.y + sy, this.camPosSmooth.z);
    this.camera.lookAt(this.camLookSmooth);
  }

  private updateRacingHUD(speedKmh: number): void {
    this.ui.hudScore.textContent = Math.floor(this.score).toLocaleString('pt-BR');
    this.ui.hudCheckpoint.textContent = String(this.checkpointCount);
    this.ui.hudDistance.textContent = `${(this.playerS / 1000).toFixed(2)} km`;

    this.ui.hudTimer.textContent = this.timeLeft.toFixed(1);
    this.ui.hudTimer.classList.toggle('urgent', this.timeLeft < 10);

    const todLabels: Record<TimeOfDayPhase, string> = {
      sunset: '☀ PÔR DO SOL DOURADO',
      night: '🌙 NOITE ILUMINADA',
      dawn: '🌅 AMANHECER',
    };
    this.ui.todBadge.textContent = todLabels[this.currentTod];

    const nitroPct = Math.round(this.nitro);
    this.ui.hudNitroPct.textContent = `${nitroPct}%`;
    this.ui.hudNitroFill.style.width = `${nitroPct}%`;

    this.updateTachometerUI(this.rpmNorm, speedKmh, this.gear);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const rawDt = Math.min(0.25, this.clock.getDelta());
    const dt = Math.min(0.05, rawDt);

    if (this.phase === 'garage') {
      this.updateGarage(dt);
    } else if (this.phase === 'racing' || this.phase === 'countdown') {
      this.updateRacing(dt, rawDt);
    }

    this.viceAtmosphere.update(this.clock.elapsedTime, this.camera.position);
    this.composer.render();
  };
}
