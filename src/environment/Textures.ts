import * as THREE from 'three';

export interface ProceduralTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  asphaltBumpMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  rotorMap: THREE.CanvasTexture;
  tireBumpMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockBumpMap: THREE.CanvasTexture;
  cityWindowMap: THREE.CanvasTexture;
  cityWindowEmissiveMap: THREE.CanvasTexture;
  gantrySignMap: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
}

export function createProceduralTextures(): ProceduralTextures {
  // 1. 1024x1024 High-Resolution Dark Granular Asphalt (Albedo + Roughness + Bump)
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const x = i % size;
    const y = (i / size) | 0;

    const n1 = rand();
    const n2 = rand();
    // Subtle multi-scale aggregate speckle + longitudinal micro-texture
    const grit = n1 * 0.62 + n2 * 0.38;
    const microPatch = Math.sin(x * 0.045) * Math.cos(y * 0.03) * 0.12;

    // 4 lanes across width: polished tire tracks inside each lane
    const laneLocal = (x % 256) / 256;
    const tirePolish =
      Math.exp(-Math.pow((laneLocal - 0.32) * 7.5, 2)) +
      Math.exp(-Math.pow((laneLocal - 0.68) * 7.5, 2));

    const baseVal = Math.max(12, Math.min(82, 22 + grit * 26 + microPatch * 14 - tirePolish * 5));
    aImg.data[idx] = baseVal;
    aImg.data[idx + 1] = baseVal + 2;
    aImg.data[idx + 2] = baseVal + 5;
    aImg.data[idx + 3] = 255;

    // Polished tire tracks have much lower roughness for crisp sun/sky specular reflection
    const roughVal = Math.max(38, Math.min(242, 152 + (grit - 0.5) * 95 - tirePolish * 58));
    rImg.data[idx] = roughVal;
    rImg.data[idx + 1] = roughVal;
    rImg.data[idx + 2] = roughVal;
    rImg.data[idx + 3] = 255;

    const bumpVal = Math.max(0, Math.min(255, Math.floor(grit * 245 + microPatch * 30)));
    bImg.data[idx] = bumpVal;
    bImg.data[idx + 1] = bumpVal;
    bImg.data[idx + 2] = bumpVal;
    bImg.data[idx + 3] = 255;
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Crisp road markings
  aCtx.fillStyle = 'rgba(240, 245, 252, 0.9)';
  aCtx.fillRect(24, 0, 14, size);
  aCtx.fillRect(size - 38, 0, 14, size);

  aCtx.fillStyle = 'rgba(245, 185, 42, 0.92)';
  aCtx.fillRect(size * 0.5 - 11, 0, 7, size);
  aCtx.fillRect(size * 0.5 + 4, 0, 7, size);

  aCtx.fillStyle = 'rgba(235, 240, 248, 0.86)';
  for (let y = 24; y < size; y += 256) {
    aCtx.fillRect(size * 0.25 - 5, y, 10, 132);
    aCtx.fillRect(size * 0.75 - 5, y, 10, 132);
  }

  const wrapTex = (canvas: HTMLCanvasElement, repeatX: number, repeatY: number, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const asphaltMap = wrapTex(albedoCanvas, 1, 2, true);
  const asphaltRoughnessMap = wrapTex(roughCanvas, 1, 2, false);
  const asphaltBumpMap = wrapTex(bumpCanvas, 1, 2, false);

  // 2. Red/White Curb Texture (Zebra)
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cCtx = curbCanvas.getContext('2d')!;
  cCtx.fillStyle = '#e01d25';
  cCtx.fillRect(0, 0, 128, 128);
  cCtx.fillStyle = '#f2f5fa';
  cCtx.fillRect(0, 128, 128, 128);
  cCtx.fillStyle = 'rgba(0,0,0,0.22)';
  cCtx.fillRect(0, 0, 12, 256);
  const curbMap = wrapTex(curbCanvas, 1, 4, true);

  // 3. Drilled Brake Rotor Texture
  const rotorCanvas = document.createElement('canvas');
  rotorCanvas.width = 256;
  rotorCanvas.height = 256;
  const roCtx = rotorCanvas.getContext('2d')!;
  roCtx.fillStyle = '#a4acb8';
  roCtx.fillRect(0, 0, 256, 256);
  roCtx.strokeStyle = 'rgba(30,34,42,0.42)';
  for (let r = 35; r < 120; r += 7) {
    roCtx.beginPath();
    roCtx.arc(128, 128, r, 0, Math.PI * 2);
    roCtx.stroke();
  }
  roCtx.fillStyle = '#20242d';
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2;
    for (let r = 52; r <= 108; r += 14) {
      roCtx.beginPath();
      roCtx.arc(
        128 + Math.cos(ang + r * 0.012) * r,
        128 + Math.sin(ang + r * 0.012) * r,
        2.8,
        0,
        Math.PI * 2
      );
      roCtx.fill();
    }
  }
  const rotorMap = new THREE.CanvasTexture(rotorCanvas);
  rotorMap.colorSpace = THREE.SRGBColorSpace;

  // 4. Tire Tread Bump Map
  const treadCanvas = document.createElement('canvas');
  treadCanvas.width = 256;
  treadCanvas.height = 256;
  const tCtx = treadCanvas.getContext('2d')!;
  tCtx.fillStyle = '#d0d0d0';
  tCtx.fillRect(0, 0, 256, 256);
  tCtx.fillStyle = '#222222';
  // Circumferential grooves
  for (const gx of [70, 124, 178]) {
    tCtx.fillRect(gx, 0, 8, 256);
  }
  // Angled sipes
  for (let y = 0; y < 256; y += 20) {
    tCtx.beginPath();
    tCtx.moveTo(20, y);
    tCtx.lineTo(68, y + 10);
    tCtx.lineTo(68, y + 15);
    tCtx.lineTo(20, y + 5);
    tCtx.fill();

    tCtx.beginPath();
    tCtx.moveTo(236, y);
    tCtx.lineTo(188, y + 10);
    tCtx.lineTo(188, y + 15);
    tCtx.lineTo(236, y + 5);
    tCtx.fill();
  }
  const tireBumpMap = wrapTex(treadCanvas, 4, 1, false);

  // 5. Coastal Cliff / Mountain Rock Texture
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = 512;
  rockCanvas.height = 512;
  const rkCtx = rockCanvas.getContext('2d')!;
  const rkBumpCanvas = document.createElement('canvas');
  rkBumpCanvas.width = 512;
  rkBumpCanvas.height = 512;
  const rkbCtx = rkBumpCanvas.getContext('2d')!;

  const rkImg = rkCtx.createImageData(512, 512);
  const rkbImg = rkbCtx.createImageData(512, 512);
  for (let i = 0; i < 512 * 512; i++) {
    const idx = i * 4;
    const x = i % 512;
    const y = (i / 512) | 0;
    const strata = Math.sin(y * 0.08 + Math.sin(x * 0.03) * 2.5) * 0.5 + 0.5;
    const n = rand();
    const shade = 28 + strata * 34 + n * 24;
    rkImg.data[idx] = shade + 6;
    rkImg.data[idx + 1] = shade + 3;
    rkImg.data[idx + 2] = shade;
    rkImg.data[idx + 3] = 255;

    const bv = Math.floor((strata * 0.6 + n * 0.4) * 255);
    rkbImg.data[idx] = bv;
    rkbImg.data[idx + 1] = bv;
    rkbImg.data[idx + 2] = bv;
    rkbImg.data[idx + 3] = 255;
  }
  rkCtx.putImageData(rkImg, 0, 0);
  rkbCtx.putImageData(rkbImg, 0, 0);
  const rockMap = wrapTex(rockCanvas, 2, 2, true);
  const rockBumpMap = wrapTex(rkBumpCanvas, 2, 2, false);

  // 6. City Building Windows Texture
  const winCanvas = document.createElement('canvas');
  winCanvas.width = 256;
  winCanvas.height = 512;
  const wCtx = winCanvas.getContext('2d')!;
  wCtx.fillStyle = '#111622';
  wCtx.fillRect(0, 0, 256, 512);

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 512;
  const eCtx = emCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 12; col++) {
      const lit = rand();
      if (lit > 0.35) {
        const warm = rand() > 0.45;
        const color = warm ? '#ffd88a' : '#8fd8ff';
        const alpha = 0.35 + rand() * 0.65;
        wCtx.fillStyle = color;
        wCtx.globalAlpha = alpha;
        wCtx.fillRect(10 + col * 20, 8 + row * 15.5, 12, 9);

        eCtx.fillStyle = color;
        eCtx.globalAlpha = alpha;
        eCtx.fillRect(10 + col * 20, 8 + row * 15.5, 12, 9);
      } else {
        wCtx.fillStyle = '#1a2234';
        wCtx.globalAlpha = 1;
        wCtx.fillRect(10 + col * 20, 8 + row * 15.5, 12, 9);
      }
    }
  }
  wCtx.globalAlpha = 1;
  eCtx.globalAlpha = 1;
  const cityWindowMap = wrapTex(winCanvas, 1, 1, true);
  const cityWindowEmissiveMap = wrapTex(emCanvas, 1, 1, true);

  // 7. Highway Gantry Signboard Texture
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 192;
  const sgCtx = signCanvas.getContext('2d')!;
  sgCtx.fillStyle = '#0b4f3a';
  sgCtx.fillRect(0, 0, 1024, 192);
  sgCtx.strokeStyle = '#e8f5f0';
  sgCtx.lineWidth = 8;
  sgCtx.strokeRect(12, 12, 1000, 168);
  sgCtx.fillStyle = '#ffffff';
  sgCtx.font = 'bold 48px Segoe UI, sans-serif';
  sgCtx.textAlign = 'center';
  sgCtx.fillText('CHECKPOINT  •  RODOVIA COSTEIRA', 512, 82);
  sgCtx.fillStyle = '#ffd54f';
  sgCtx.font = 'bold 34px Segoe UI, sans-serif';
  sgCtx.fillText('SERRA DO MAR   ↑   TÚNEL & PONTE ESTAIADA', 512, 142);
  const gantrySignMap = new THREE.CanvasTexture(signCanvas);
  gantrySignMap.colorSpace = THREE.SRGBColorSpace;

  // 8. Soft Radial Smoke/Flame Sprite
  const spCanvas = document.createElement('canvas');
  spCanvas.width = 128;
  spCanvas.height = 128;
  const sCtx = spCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const smokeSprite = new THREE.CanvasTexture(spCanvas);

  return {
    asphaltMap,
    asphaltRoughnessMap,
    asphaltBumpMap,
    curbMap,
    rotorMap,
    tireBumpMap,
    rockMap,
    rockBumpMap,
    cityWindowMap,
    cityWindowEmissiveMap,
    gantrySignMap,
    smokeSprite,
  };
}
