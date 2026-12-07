import * as THREE from 'three';

type ParticleKind = 'smoke' | 'spark' | 'nitro';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  mesh: THREE.Sprite | THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

export class ParticleSystem {
  private group = new THREE.Group();
  private particles: Particle[] = [];

  private sparkGeo: THREE.BoxGeometry;
  private sparkMat: THREE.MeshBasicMaterial;
  private smokeSpriteMat: THREE.SpriteMaterial;
  private nitroSpriteMat: THREE.SpriteMaterial;

  constructor(private scene: THREE.Scene, smokeTex: THREE.Texture) {
    this.scene.add(this.group);

    this.smokeSpriteMat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: 0xd8dde8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    this.nitroSpriteMat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.32);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffaa33,
      transparent: true,
      opacity: 1.0,
    });

    // Pre-allocate pools for zero GC spikes
    for (let i = 0; i < 85; i++) {
      const sp = new THREE.Sprite(this.smokeSpriteMat.clone());
      sp.visible = false;
      this.group.add(sp);
      this.particles.push({
        active: false,
        kind: 'smoke',
        mesh: sp,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.9,
        startScale: 0.6,
        endScale: 2.8,
      });
    }

    for (let i = 0; i < 55; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this.sparkMat.clone());
      m.visible = false;
      this.group.add(m);
      this.particles.push({
        active: false,
        kind: 'spark',
        mesh: m,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.45,
        startScale: 1,
        endScale: 0.2,
      });
    }

    for (let i = 0; i < 48; i++) {
      const sp = new THREE.Sprite(this.nitroSpriteMat.clone());
      sp.visible = false;
      this.group.add(sp);
      this.particles.push({
        active: false,
        kind: 'nitro',
        mesh: sp,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.2,
        startScale: 0.45,
        endScale: 0.08,
      });
    }
  }

  private spawn(
    kind: ParticleKind,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    maxAge: number,
    startScale: number,
    endScale: number,
    colorHex?: number
  ): void {
    const p = this.particles.find((item) => !item.active && item.kind === kind);
    if (!p) return;

    p.active = true;
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.vel.copy(vel);
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(startScale);
    p.mesh.visible = true;

    if (colorHex !== undefined) {
      if (p.mesh instanceof THREE.Sprite) {
        p.mesh.material.color.setHex(colorHex);
      } else {
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      }
    }
  }

  public emitDriftSmoke(pos: THREE.Vector3, intensity: number): void {
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 2.2,
      0.7 + Math.random() * 1.1,
      (Math.random() - 0.5) * 2.2
    );
    this.spawn(
      'smoke',
      pos,
      vel,
      0.65 + Math.random() * 0.35,
      0.55 + intensity * 0.4,
      2.3 + intensity * 1.1
    );
  }

  public emitSparks(pos: THREE.Vector3, dirX: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(
        dirX * (3 + Math.random() * 6),
        2.5 + Math.random() * 5.5,
        (Math.random() - 0.2) * 8
      );
      const col = Math.random() > 0.35 ? 0xffbb33 : 0xff6611;
      this.spawn('spark', pos, vel, 0.3 + Math.random() * 0.22, 1.0, 0.25, col);
    }
  }

  public emitNitroFlame(pos: THREE.Vector3, carVel: THREE.Vector3, isBackfire = false): void {
    const vel = carVel
      .clone()
      .multiplyScalar(0.35)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.4, 4.5));
    const col = isBackfire ? 0xff7722 : Math.random() > 0.3 ? 0x00e5ff : 0x5599ff;
    this.spawn('nitro', pos, vel, isBackfire ? 0.14 : 0.16, isBackfire ? 0.65 : 0.48, 0.06, col);
  }

  public update(dt: number, groundY: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      if (p.kind === 'spark') {
        p.vel.y -= 18 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.mesh.position.y < groundY + 0.05) {
          p.mesh.position.y = groundY + 0.05;
          p.vel.y = Math.abs(p.vel.y) * 0.45;
        }
        p.mesh.lookAt(p.mesh.position.clone().add(p.vel));
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      } else if (p.kind === 'smoke') {
        p.vel.multiplyScalar(1 - 1.4 * dt);
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = p.startScale + (p.endScale - p.startScale) * t;
        p.mesh.scale.setScalar(s);
        (p.mesh as THREE.Sprite).material.opacity = 0.44 * (1 - t);
      } else {
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = p.startScale + (p.endScale - p.startScale) * t;
        p.mesh.scale.setScalar(s);
        (p.mesh as THREE.Sprite).material.opacity = 0.95 * (1 - t * t);
      }
    }
  }

  public clear(): void {
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
  }
}
