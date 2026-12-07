import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export class ViceAtmosphere {
  private sky: Sky;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private waterUniforms: { [uniform: string]: THREE.IUniform };
  private cityLights: THREE.PointLight[] = [];

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    // 1. Configuração Cinematográfica do Renderer (Estilo RAGE Engine / GTA 6)
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 2. Neblina Atmosférica Tropical (Dourado/Magenta suave no horizonte)
    scene.fog = new THREE.FogExp2(0xff9e7d, 0.0014);

    // 3. Céu Físico Atmosférico (Pôr do Sol de Vice City)
    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    scene.add(this.sky);

    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = 10;
    skyUniforms['rayleigh'].value = 3.2;
    skyUniforms['mieCoefficient'].value = 0.005;
    skyUniforms['mieDirectionalG'].value = 0.82;

    const sunPosition = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(86.5); // Sol baixo no horizonte
    const theta = THREE.MathUtils.degToRad(195);
    sunPosition.setFromSphericalCoords(1, phi, theta);
    skyUniforms['sunPosition'].value.copy(sunPosition);

    // 4. Environment Map Dinâmico (Para reflexos reais na lataria e nos vidros)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const renderTarget = pmremGenerator.fromScene(this.sky as unknown as THREE.Scene);
    scene.environment = renderTarget.texture;
    scene.environmentIntensity = 1.6;

    // 5. Iluminação Direcional do Sol + Luz Ambiente Tropical
    this.sunLight = new THREE.DirectionalLight(0xffb469, 3.4);
    this.sunLight.position.copy(sunPosition).multiplyScalar(300);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 800;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0xff7eb3, 0x1b263b, 1.1);
    scene.add(this.hemiLight);

    // 6. Shader Customizado de Oceano Tropical (Água estilo Miami / Leonida)
    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunPosition.clone().normalize() },
      uDeepColor: { value: new THREE.Color(0x004e64) },
      uShallowColor: { value: new THREE.Color(0x00a896) },
      uSunColor: { value: new THREE.Color(0xffb703) }
    };

    const waterGeo = new THREE.PlaneGeometry(6000, 6000, 128, 128);
    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec3 pos = position;
          float w1 = sin(pos.x * 0.04 + uTime * 1.4) * 0.6;
          float w2 = cos(pos.y * 0.05 + uTime * 1.1) * 0.5;
          pos.z += w1 + w2;
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          vNormal = normalize(vec3(-cos(pos.x * 0.04 + uTime * 1.4) * 0.08, 1.0, sin(pos.y * 0.05 + uTime * 1.1) * 0.08));
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(viewDir, vNormal), 0.0), 3.0);
          vec3 waterCol = mix(uDeepColor, uShallowColor, fresnel * 0.85);
          vec3 halfDir = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(vNormal, halfDir), 0.0), 180.0);
          vec3 finalCol = waterCol + uSunColor * spec * 2.5;
          gl_FragColor = vec4(finalCol, 0.96);
        }
      `,
      transparent: true
    });

    const ocean = new THREE.Mesh(waterGeo, waterMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(420, -1.8, 0); // Margem costeira ao lado da rodovia
    scene.add(ocean);

    // 7. Skyline de Vice City (Prédios Art Déco com Neon Rosa/Ciano + Palmeiras)
    this.buildViceSkyline(scene);
  }

  private buildViceSkyline(scene: THREE.Scene) {
    const neonColors = [0xff2a85, 0x00f5d4, 0xff9e00, 0x9b5de5];
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0x161b2e,
      roughness: 0.25,
      metalness: 0.8
    });

    // Prédios ao longo da orla
    for (let i = -15; i < 45; i++) {
      const height = 28 + Math.abs(Math.sin(i * 1.7)) * 75;
      const width = 16 + (i % 3) * 6;
      const geo = new THREE.BoxGeometry(width, height, width);
      const building = new THREE.Mesh(geo, buildingMat);
      const xOffset = i % 2 === 0 ? -95 - (i % 4) * 18 : 110 + (i % 3) * 20;
      building.position.set(xOffset, height / 2 - 1, i * 65);
      building.castShadow = true;
      building.receiveShadow = true;
      scene.add(building);

      // Faixa Neon estilo Ocean Drive
      const neonColor = neonColors[Math.abs(i) % neonColors.length];
      const neonMat = new THREE.MeshBasicMaterial({ color: neonColor });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.8, width + 0.4), neonMat);
      strip.position.set(xOffset, height - 3, i * 65);
      scene.add(strip);
    }

    // Palmeiras Instanciadas de Alta Performance (60 FPS)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1b4332, roughness: 0.6 });
    const palmCount = 120;
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.45, 11, 7);
    const crownGeo = new THREE.ConeGeometry(3.8, 2.2, 6);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
    const crowns = new THREE.InstancedMesh(crownGeo, leafMat, palmCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < palmCount; i++) {
      const side = i % 2 === 0 ? -24 : 24;
      const zPos = -200 + i * 28;
      dummy.position.set(side, 5.2, zPos);
      dummy.rotation.set(0, i * 0.8, side > 0 ? -0.08 : 0.08);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(side + (side > 0 ? 0.5 : -0.5), 10.6, zPos);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    }
    trunks.castShadow = true;
    crowns.castShadow = true;
    scene.add(trunks, crowns);
  }

  public update(elapsedTime: number, carPosition: THREE.Vector3) {
    this.waterUniforms.uTime.value = elapsedTime;
    // Mantém a sombra do sol sempre nítida acompanhando o carro
    this.sunLight.position.z = carPosition.z + 120;
    this.sunLight.target.position.copy(carPosition);
    this.sunLight.target.updateMatrixWorld();
  }
}
