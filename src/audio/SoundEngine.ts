import { CarId } from '../types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;

  private oscBase: OscillatorNode | null = null;
  private oscMid: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private tunnelEchoGain: GainNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private skidSource: AudioBufferSourceNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;

  private nitroSource: AudioBufferSourceNode | null = null;
  private nitroGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;

  public muted = false;
  private initialized = false;
  private prevThrottle = 0;
  private bovCooldown = 0;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.45;
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 2-second white/pink noise buffer for skid, turbo BOV, nitro & scrapes
    const sr = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
    }

    // Engine multi-layer synth
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 2.4;

    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = ((3 + 10) * x * 20 * (Math.PI / 180)) / (Math.PI + 10 * Math.abs(x));
    }
    shaper.curve = curve;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.oscBase = this.ctx.createOscillator();
    this.oscBase.type = 'sawtooth';

    this.oscMid = this.ctx.createOscillator();
    this.oscMid.type = 'triangle';

    this.oscHarmonic = this.ctx.createOscillator();
    this.oscHarmonic.type = 'sawtooth';

    const gBase = this.ctx.createGain();
    gBase.gain.value = 0.55;
    const gMid = this.ctx.createGain();
    gMid.gain.value = 0.35;
    const gHarm = this.ctx.createGain();
    gHarm.gain.value = 0.25;

    this.oscBase.connect(gBase).connect(shaper);
    this.oscMid.connect(gMid).connect(shaper);
    this.oscHarmonic.connect(gHarm).connect(shaper);
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.masterGain);

    // Tunnel acoustic echo loop (Delay + Lowpass feedback)
    const echoDelay = this.ctx.createDelay(0.5);
    echoDelay.delayTime.value = 0.095;
    const echoFeedback = this.ctx.createGain();
    echoFeedback.gain.value = 0.42;
    const echoFilter = this.ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 1400;
    this.tunnelEchoGain = this.ctx.createGain();
    this.tunnelEchoGain.gain.value = 0;

    this.engineGain.connect(this.tunnelEchoGain);
    this.tunnelEchoGain.connect(echoDelay);
    echoDelay.connect(echoFilter).connect(echoFeedback).connect(echoDelay);
    echoFilter.connect(this.masterGain);

    this.oscBase.start();
    this.oscMid.start();
    this.oscHarmonic.start();

    // Turbo spool whine
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.masterGain);
    this.turboOsc.start();

    // Tire drift skid loop
    this.skidSource = this.ctx.createBufferSource();
    this.skidSource.buffer = this.noiseBuffer;
    this.skidSource.loop = true;
    this.skidFilter = this.ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 1150;
    this.skidFilter.Q.value = 4.2;
    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSource.connect(this.skidFilter).connect(this.skidGain).connect(this.masterGain);
    this.skidSource.start();

    // Nitro roar loop
    this.nitroSource = this.ctx.createBufferSource();
    this.nitroSource.buffer = this.noiseBuffer;
    this.nitroSource.loop = true;
    const nitroFilter = this.ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 420;
    nitroFilter.Q.value = 0.9;
    this.nitroGain = this.ctx.createGain();
    this.nitroGain.gain.value = 0;
    this.nitroSource.connect(nitroFilter).connect(this.nitroGain).connect(this.masterGain);
    this.nitroSource.start();

    this.initialized = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public update(
    dt: number,
    active: boolean,
    carId: CarId,
    rpmNorm: number,
    throttle: number,
    driftAmount: number,
    nitroActive: boolean,
    inTunnel = false
  ): void {
    if (!this.initialized || !this.ctx) return;
    if (this.bovCooldown > 0) this.bovCooldown -= dt;

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.turboGain?.gain.setTargetAtTime(0, now, 0.08);
      this.skidGain?.gain.setTargetAtTime(0, now, 0.08);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.08);
      this.tunnelEchoGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    this.tunnelEchoGain?.gain.setTargetAtTime(inTunnel ? 0.52 : 0.0, now, 0.12);

    // Distinct engine pitch per supercar
    const basePitch = carId === 'veloce-v12' ? 68 : carId === 'stuttgart-911' ? 58 : 52;
    const freq = basePitch + rpmNorm * (carId === 'veloce-v12' ? 195 : 145);

    this.oscBase?.frequency.setTargetAtTime(freq, now, 0.03);
    this.oscMid?.frequency.setTargetAtTime(freq * 1.5, now, 0.03);
    this.oscHarmonic?.frequency.setTargetAtTime(freq * (carId === 'veloce-v12' ? 2.5 : 2.02), now, 0.03);

    const filterCutoff = 260 + rpmNorm * 1450 + throttle * 650 + (nitroActive ? 500 : 0);
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.04);
    this.engineGain?.gain.setTargetAtTime(0.18 + throttle * 0.14 + rpmNorm * 0.08, now, 0.04);

    // Turbo spool whine
    const boostLevel = Math.max(0, (rpmNorm - 0.35) * throttle);
    this.turboOsc?.frequency.setTargetAtTime(1600 + rpmNorm * 2400, now, 0.05);
    this.turboGain?.gain.setTargetAtTime(boostLevel * 0.035, now, 0.06);

    // Blow-off valve ("psshhh") when lifting throttle at high RPM
    if (this.prevThrottle > 0.5 && throttle < 0.15 && rpmNorm > 0.55 && this.bovCooldown <= 0) {
      this.triggerTurboBlowOff();
      this.bovCooldown = 0.45;
    }
    this.prevThrottle = throttle;

    // Tire skid
    const skidVol = Math.min(0.28, driftAmount * 0.3);
    this.skidGain?.gain.setTargetAtTime(skidVol, now, 0.03);
    this.skidFilter?.frequency.setTargetAtTime(950 + driftAmount * 550, now, 0.04);

    // Nitro roar
    this.nitroGain?.gain.setTargetAtTime(nitroActive ? 0.34 : 0, now, 0.04);
  }

  public triggerGearShift(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Exhaust pop / crackle
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.13);
  }

  public triggerTurboBlowOff(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.24);
    filter.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    src.connect(filter).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.27);
  }

  public triggerNearMiss(): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public triggerImpact(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(filter).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.24);
  }

  public triggerCheckpoint(): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.06);
      g.gain.linearRampToValueAtTime(0.14, now + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.26);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.28);
    });
  }

  public triggerCountdownBeep(go: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = go ? 880 : 440;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.35 : 0.16));
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (go ? 0.36 : 0.18));
  }
}
