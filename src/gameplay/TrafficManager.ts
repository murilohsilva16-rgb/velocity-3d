import * as THREE from 'three';
import { TrackManager } from '../environment/TrackManager';

type TrafficKind = 'sedan' | 'coupe' | 'suv';

export interface TrafficCar {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  s: number;
  laneX: number;
  speedMs: number;
  kind: TrafficKind;
  nearMissed: boolean;
  hitCooldown: number;
}

const LANE_CENTERS = [-6.2, -2.1, 2.1, 6.2];
const TRAFFIC_COLORS = [
  0xdbe2ee,
  0x24344d,
  0x8a1c24,
  0x303640,
  0x1b5e4a,
  0xc98820,
  0x5a4c7a,
];

function createSculptedTrafficMesh(kind: TrafficKind, colorHex: number): {
  group: THREE.Group;
  wheels: THREE.Mesh[];
} {
  const group = new THREE.Group();

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 0.72,
    roughness: 0.24,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1018,
    metalness: 0.1,
    roughness: 0.08,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1a2a,
    emissive: 0xff1626,
    emissiveIntensity: 1.8,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xddf4ff,
    emissiveIntensity: 1.8,
  });

  // Side silhouette extruded cleanly across width with bevels (NO crude boxes!)
  const shape = new THREE.Shape();
  if (kind === 'suv') {
    shape.moveTo(-2.15, 0.22);
    shape.quadraticCurveTo(-2.18, 0.72, -1.75, 0.88);
    shape.lineTo(-0.95, 0.96);
    shape.lineTo(-0.42, 1.56);
    shape.lineTo(1.55, 1.54);
    shape.quadraticCurveTo(2.08, 1.45, 2.15, 0.85);
    shape.lineTo(2.12, 0.24);
    shape.closePath();
  } else if (kind === 'coupe') {
    shape.moveTo(-2.18, 0.16);
    shape.quadraticCurveTo(-2.15, 0.56, -1.4, 0.74);
    shape.lineTo(-0.78, 0.82);
    shape.quadraticCurveTo(-0.15, 1.34, 0.55, 1.28);
    shape.quadraticCurveTo(1.5, 1.12, 2.16, 0.82);
    shape.lineTo(2.14, 0.22);
    shape.closePath();
  } else {
    // Sedan
    shape.moveTo(-2.18, 0.18);
    shape.quadraticCurveTo(-2.16, 0.62, -1.55, 0.78);
    shape.lineTo(-0.85, 0.86);
    shape.lineTo(-0.32, 1.38);
    shape.lineTo(0.88, 1.36);
    shape.lineTo(1.48, 0.94);
    shape.lineTo(2.14, 0.82);
    shape.lineTo(2.12, 0.22);
    shape.closePath();
  }

  const width = kind === 'suv' ? 1.88 : 1.76;
  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 10,
  });
  bodyGeo.center();
  // Extrude is in XY (X = longitudinal here, Z = width); rotate so -Z is forward
  bodyGeo.rotateY(-Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, paintMat);
  body.position.y = kind === 'suv' ? 0.9 : 0.76;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Smoked Glass Canopy inlay
  const glassW = width * 0.86;
  const glassGeo = new THREE.CylinderGeometry(0.65, 0.82, 1.85, 12);
  glassGeo.rotateX(Math.PI / 2);
  glassGeo.scale(glassW / 1.4, kind === 'suv' ? 0.56 : 0.44, 1);
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(0, kind === 'suv' ? 1.22 : 1.06, 0.12);
  group.add(glass);

  // Taillights & Headlights
  for (const sgn of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.28, 4, 8), tailMat);
    tail.rotation.z = Math.PI / 2;
    tail.position.set(sgn * 0.62, kind === 'suv' ? 0.92 : 0.78, 2.18);
    group.add(tail);

    const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.24, 4, 8), headMat);
    head.rotation.z = Math.PI / 2;
    head.position.set(sgn * 0.62, kind === 'suv' ? 0.76 : 0.62, -2.16);
    group.add(head);
  }

  // Wheels
  const wheelR = kind === 'suv' ? 0.37 : 0.32;
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  const xOff = width * 0.5 + 0.02;
  for (const [wx, wz] of [
    [-xOff, -1.36],
    [xOff, -1.36],
    [-xOff, 1.32],
    [xOff, 1.32],
  ]) {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, wheelR, wz);
    w.castShadow = true;
    group.add(w);
    wheels.push(w);
  }

  return { group, wheels };
}

export class TrafficManager {
  public cars: TrafficCar[] = [];
  private group = new THREE.Group();
  private maxCars = 14;

  constructor(private scene: THREE.Scene, private track: TrackManager) {
    this.scene.add(this.group);
  }

  public reset(playerS: number): void {
    for (const c of this.cars) {
      this.group.remove(c.mesh);
    }
    this.cars = [];

    for (let i = 0; i < this.maxCars; i++) {
      this.spawnCar(playerS + 75 + i * 38 + Math.random() * 18);
    }
  }

  private spawnCar(s: number): void {
    const kinds: TrafficKind[] = ['sedan', 'coupe', 'suv'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const color = TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)];
    const { group, wheels } = createSculptedTrafficMesh(kind, color);

    const laneX = LANE_CENTERS[Math.floor(Math.random() * LANE_CENTERS.length)];
    // Varied speeds 80 - 140 km/h (22 - 39 m/s)
    const speedMs = 22 + Math.random() * 17;

    const car: TrafficCar = {
      mesh: group,
      wheels,
      s,
      laneX,
      speedMs,
      kind,
      nearMissed: false,
      hitCooldown: 0,
    };

    this.positionCarOnTrack(car);
    this.group.add(group);
    this.cars.push(car);
  }

  private positionCarOnTrack(car: TrafficCar): void {
    const tp = this.track.getTrackPointAtS(car.s);
    const len = Math.hypot(1, tp.dxds);
    const rx = 1 / len;
    const rz = tp.dxds / len;
    car.mesh.position.set(tp.x + rx * car.laneX, tp.y, tp.z + rz * car.laneX);
    car.mesh.rotation.set(0, tp.yaw, 0);
  }

  public update(
    dt: number,
    playerS: number,
    playerLaneX: number,
    playerSpeedMs: number,
    onNearMiss: (worldPos: THREE.Vector3) => void,
    onCollision: (car: TrafficCar, lateralDir: number) => void
  ): void {
    for (const car of this.cars) {
      car.s += car.speedMs * dt;
      if (car.hitCooldown > 0) car.hitCooldown -= dt;

      // Spin wheels
      const spinDelta = (car.speedMs / 0.34) * dt;
      for (const w of car.wheels) {
        w.rotation.x -= spinDelta;
      }

      // Recycle cars left far behind or too far ahead
      if (car.s < playerS - 45) {
        car.s = playerS + 320 + Math.random() * 240;
        car.laneX = LANE_CENTERS[Math.floor(Math.random() * LANE_CENTERS.length)];
        car.speedMs = 22 + Math.random() * 17;
        car.nearMissed = false;
      }

      this.positionCarOnTrack(car);

      // Check proximity with player in track coordinates (s, laneX)
      const ds = car.s - playerS;
      const dx = car.laneX - playerLaneX;
      const absDs = Math.abs(ds);
      const absDx = Math.abs(dx);

      // Collision check
      if (absDs < 4.35 && absDx < 1.85 && car.hitCooldown <= 0) {
        car.hitCooldown = 0.65;
        car.nearMissed = true; // no near-miss reward on crash
        const lateralDir = playerLaneX < car.laneX ? -1 : 1;
        onCollision(car, lateralDir);
      } else if (
        !car.nearMissed &&
        playerSpeedMs > 34 && // > ~122 km/h
        ds < -0.5 &&
        ds > -6.5 &&
        absDx >= 1.85 &&
        absDx < 3.45
      ) {
        car.nearMissed = true;
        onNearMiss(car.mesh.position.clone());
      }
    }
  }
}
