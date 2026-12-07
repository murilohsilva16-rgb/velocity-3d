export type CarId = 'apex-gtr' | 'veloce-v12' | 'stuttgart-911';

export type CameraMode = 'dynamic' | 'close' | 'hood';

export type GamePhase = 'garage' | 'countdown' | 'racing' | 'paused' | 'gameover';

export type TimeOfDayPhase = 'sunset' | 'night' | 'dawn';

export interface CarSpec {
  id: CarId;
  name: string;
  subtitle: string;
  inspiration: string;
  description: string;
  stats: {
    topSpeed: number;     // 0-100 display
    acceleration: number; // 0-100 display
    handling: number;     // 0-100 display
  };
  physics: {
    maxSpeedKmh: number;
    nitroSpeedKmh: number;
    accelForce: number;
    turnRate: number;
    driftGrip: number;
    normalGrip: number;
  };
  defaultColor: string;
  defaultCaliperColor: string;
  exhaustLayout: 'quad' | 'center-dual' | 'quad-oval';
}

export interface PaintSwatch {
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
}

export interface CaliperSwatch {
  name: string;
  hex: string;
}

export interface HighScoreRecord {
  bestScore: number;
  bestDistanceKm: number;
  topSpeedKmh: number;
}

export const CAR_SPECS: CarSpec[] = [
  {
    id: 'apex-gtr',
    name: 'Apex GT-R',
    subtitle: 'AWD Twin-Turbo R-Spec',
    inspiration: 'Inspirado no Nissan GT-R R35',
    description:
      'Tração integral feroz com frente agressiva, 4 lanternas redondas em LED e estabilidade cirúrgica em alta velocidade.',
    stats: {
      topSpeed: 91,
      acceleration: 94,
      handling: 92,
    },
    physics: {
      maxSpeedKmh: 330,
      nitroSpeedKmh: 405,
      accelForce: 68,
      turnRate: 2.35,
      driftGrip: 0.92,
      normalGrip: 0.97,
    },
    defaultColor: '#1357d8',
    defaultCaliperColor: '#f5b800',
    exhaustLayout: 'quad',
  },
  {
    id: 'veloce-v12',
    name: 'Veloce V12',
    subtitle: 'Italiano V12 Aspirado',
    inspiration: 'Inspirado em F40 / Aventador',
    description:
      'Perfil baixo em cunha extrema, entradas de ar laterais esculpidas e traseira larga para velocidade máxima brutal.',
    stats: {
      topSpeed: 98,
      acceleration: 91,
      handling: 86,
    },
    physics: {
      maxSpeedKmh: 358,
      nitroSpeedKmh: 432,
      accelForce: 65,
      turnRate: 2.22,
      driftGrip: 0.89,
      normalGrip: 0.955,
    },
    defaultColor: '#d41317',
    defaultCaliperColor: '#f5b800',
    exhaustLayout: 'center-dual',
  },
  {
    id: 'stuttgart-911',
    name: 'Stuttgart 911 Turbo',
    subtitle: 'Boxer Biturbo Traseiro',
    inspiration: 'Inspirado no Porsche 911 Turbo S',
    description:
      'Silhueta clássica em gota com teto contínuo, faróis ovais icônicos, barra de LED traseira e agilidade nata no drift.',
    stats: {
      topSpeed: 93,
      acceleration: 96,
      handling: 95,
    },
    physics: {
      maxSpeedKmh: 338,
      nitroSpeedKmh: 412,
      accelForce: 71,
      turnRate: 2.48,
      driftGrip: 0.905,
      normalGrip: 0.968,
    },
    defaultColor: '#e0a912',
    defaultCaliperColor: '#d91c1c',
    exhaustLayout: 'quad-oval',
  },
];

export const PAINT_SWATCHES: PaintSwatch[] = [
  { name: 'Azul Bayside', hex: '#1357d8', metalness: 0.85, roughness: 0.16 },
  { name: 'Rosso Corsa', hex: '#d41317', metalness: 0.78, roughness: 0.14 },
  { name: 'Amarelo Racing', hex: '#e0a912', metalness: 0.76, roughness: 0.15 },
  { name: 'Roxo Midnight', hex: '#4c1b7a', metalness: 0.9, roughness: 0.16 },
  { name: 'Verde Esmeralda', hex: '#0d6b47', metalness: 0.84, roughness: 0.17 },
  { name: 'Cinza Titânio', hex: '#636c7a', metalness: 0.88, roughness: 0.18 },
  { name: 'Branco Pérola', hex: '#e8edf5', metalness: 0.55, roughness: 0.12 },
  { name: 'Preto Obsidiana', hex: '#151820', metalness: 0.85, roughness: 0.13 },
];

export const CALIPER_SWATCHES: CaliperSwatch[] = [
  { name: 'Ouro Brembo', hex: '#f5b800' },
  { name: 'Vermelho Racing', hex: '#e01b24' },
  { name: 'Ciano Elétrico', hex: '#00d9ff' },
  { name: 'Verde Ácido', hex: '#76ff03' },
];
