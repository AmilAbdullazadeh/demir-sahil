import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GraphicsPresetSpec } from '../config/effects';
import type { MapBlock, MapDefinition } from '../config/map';
import { MAP_MATERIALS, PALETTE, type SurfaceType } from '../config/palette';
import { getRealismStageFlags, parseInitialBasamak } from '../config/realismStage';
import { createProceduralTextureSet, type ProceduralTextureSet } from './ProceduralTextures';

export interface WallColliderUserData {
  kind: 'wall';
  blockId: string;
  penetrable: boolean;
  surface: SurfaceType;
}

export interface BuiltMapResult {
  group: THREE.Group;
  wallRaycastMeshes: THREE.Mesh[];
  updateVisuals: (dt: number) => void;
  setGraphics: (preset: GraphicsPresetSpec, reduceFlash: boolean) => void;
  setRealismStage: (stage: number) => void;
  dispose: () => void;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds DUZ ZAVODU with paired procedural PBR maps (albedo, normal, roughness),
 * atmospheric Rayleigh/Mie sky dome shader, PMREM world IBL, Center Hall steel
 * skylight lattice with Fresnel volumetric sunbeams and GPU dust motes, distant
 * coastal industrial skyline, and an animated conveyor belt — all batched to
 * stay well under 150 draw calls.
 */
export function buildDuzZavoduMap(
  map: MapDefinition,
  scene: THREE.Scene,
  renderer?: THREE.WebGLRenderer,
): BuiltMapResult {
  const group = new THREE.Group();
  group.name = 'duz-zavodu-map';

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];
  const texturesToDispose: THREE.Texture[] = [];
  const textures = createProceduralTextureSet();

  // Midday coastal atmosphere with directional exponential distance fog
  const worldFog = new THREE.FogExp2(0xdddcd2, 0.0105);
  scene.background = new THREE.Color(0xdcdbd0);
  scene.fog = worldFog;

  const hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.62);
  hemiLight.position.set(0, 40, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(PALETTE.sunColor, 2.55);
  sunLight.position.set(-28, 48, -22);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 8;
  sunLight.shadow.camera.far = 112;
  sunLight.shadow.camera.left = -38;
  sunLight.shadow.camera.right = 38;
  sunLight.shadow.camera.top = 30;
  sunLight.shadow.camera.bottom = -30;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.03;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0xa8d4e0, 0.24);
  fillLight.position.set(30, 18, 26);
  scene.add(fillLight);

  const sunDir = sunLight.position.clone().normalize();
  const { skyDome, skyMat } = createSkyDome(sunDir, geometriesToDispose, materialsToDispose);
  scene.add(skyDome);

  // Bake lightweight coastal sky + salt/sea ground PMREM IBL when renderer is provided.
  let worldEnvRT: THREE.WebGLRenderTarget | null = null;
  if (renderer) {
    worldEnvRT = createWorldEnvMap(renderer, sunDir);
    scene.environment = worldEnvRT.texture;
  }

  // Batch map blocks by (materialKey, castShadow) for ultra-low draw calls.
  const buckets = new Map<
    string,
    { materialKey: string; castShadow: boolean; geometries: THREE.BufferGeometry[] }
  >();
  const wallRaycastMeshes: THREE.Mesh[] = [];
  const dummyMat = new THREE.Matrix4();
  const dummyQuat = new THREE.Quaternion();
  const dummyEuler = new THREE.Euler();
  const dummyPos = new THREE.Vector3();
  const dummyScale = new THREE.Vector3();

  let saltFloorBlock: MapBlock | null = null;
  let beltMat: THREE.MeshStandardMaterial | null = null;

  for (const block of map.blocks) {
    // Conveyor belt surface gets its own animated scrolling texture mesh
    if (block.id === 'conveyor-belt-top') {
      const beltGeo = new THREE.BoxGeometry(block.size[0], block.size[1], block.size[2]);
      applyWorldBoxUv(beltGeo, block.size, 0.35);
      beltMat = new THREE.MeshStandardMaterial({
        map: textures.conveyorBelt,
        roughness: 0.78,
        metalness: 0.15,
        envMapIntensity: 0.72,
      });
      geometriesToDispose.push(beltGeo);
      materialsToDispose.push(beltMat);
      const beltMesh = new THREE.Mesh(beltGeo, beltMat);
      beltMesh.position.set(block.pos[0], block.pos[1], block.pos[2]);
      beltMesh.receiveShadow = true;
      group.add(beltMesh);
    } else if (block.id === 'floor-north-salt') {
      // Built separately as paired flat/displaced visual meshes while physics & raycasts stay flat.
      saltFloorBlock = block;
    } else {
      const geom = createTransformedBoxGeometry(
        block,
        dummyPos,
        dummyEuler,
        dummyQuat,
        dummyScale,
        dummyMat,
      );
      const castShadow = block.castShadow ?? true;
      const bucketKey = `${block.materialKey}__${castShadow ? 's' : 'ns'}`;
      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        bucket = { materialKey: block.materialKey, castShadow, geometries: [] };
        buckets.set(bucketKey, bucket);
      }
      bucket.geometries.push(geom);

      if (block.penetrable) {
        addPenetrableMarkers(block, buckets, dummyPos, dummyEuler, dummyQuat, dummyScale, dummyMat);
      }
    }

    // Exact non-rendered mesh for ballistic raycasts (0 draw calls).
    const rayGeom = new THREE.BoxGeometry(block.size[0], block.size[1], block.size[2]);
    geometriesToDispose.push(rayGeom);
    const rayMesh = new THREE.Mesh(rayGeom);
    rayMesh.position.set(block.pos[0], block.pos[1], block.pos[2]);
    if (block.rot) rayMesh.rotation.set(block.rot[0], block.rot[1], block.rot[2]);
    rayMesh.updateMatrixWorld(true);
    const data: WallColliderUserData = {
      kind: 'wall',
      blockId: block.id,
      penetrable: Boolean(block.penetrable),
      surface: block.surface,
    };
    rayMesh.userData = data;
    wallRaycastMeshes.push(rayMesh);
  }

  // Add Center Hall overhead steel skylight lattice (casts dramatic sunlit grid!)
  addSkylightLattice(buckets, dummyPos, dummyEuler, dummyQuat, dummyScale, dummyMat);

  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const getOrCreateMaterial = (materialKey: string): THREE.MeshStandardMaterial => {
    let material = materialCache.get(materialKey);
    if (!material) {
      const spec = MAP_MATERIALS[materialKey] ?? MAP_MATERIALS.concreteWall;
      const tex = textures.maps[materialKey];
      const normalMap = textures.normalMaps[materialKey] ?? null;
      const roughnessMap = textures.roughnessMaps[materialKey] ?? null;
      material = new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : spec.color,
        map: tex ?? null,
        normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap,
        // Roughness maps encode physical roughness directly; scalar must be 1.0 to avoid double attenuation.
        roughness: roughnessMap ? 1.0 : spec.roughness,
        metalness: spec.metalness,
        envMapIntensity: spec.metalness > 0.3 ? 1.15 : 0.72,
      });
      materialCache.set(materialKey, material);
      materialsToDispose.push(material);
    }
    return material;
  };

  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    geometriesToDispose.push(merged);

    const material = getOrCreateMaterial(bucket.materialKey);

    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = true;
    mesh.name = `map-batch-${bucket.materialKey}`;
    group.add(mesh);
  }

  // Paired flat (BASAMAK = 0) and vertex-displaced (BASAMAK >= 1) North Salt Yard meshes.
  let saltFloorFlatMesh: THREE.Mesh | null = null;
  let saltFloorDisplacedMesh: THREE.Mesh | null = null;
  let saltDisplacedMat: THREE.MeshStandardMaterial | null = null;
  if (saltFloorBlock) {
    const saltMat = getOrCreateMaterial(saltFloorBlock.materialKey);

    const flatSaltGeo = createTransformedBoxGeometry(
      saltFloorBlock,
      dummyPos,
      dummyEuler,
      dummyQuat,
      dummyScale,
      dummyMat,
    );
    flatSaltGeo.computeBoundingSphere();
    geometriesToDispose.push(flatSaltGeo);
    saltFloorFlatMesh = new THREE.Mesh(flatSaltGeo, saltMat);
    saltFloorFlatMesh.castShadow = false;
    saltFloorFlatMesh.receiveShadow = true;
    saltFloorFlatMesh.name = 'north-salt-floor-flat';
    group.add(saltFloorFlatMesh);

    saltDisplacedMat = saltMat.clone();
    saltDisplacedMat.vertexColors = true;
    materialsToDispose.push(saltDisplacedMat);

    const displacedSaltGeo = createDisplacedSaltTerrainGeometry(saltFloorBlock, map);
    geometriesToDispose.push(displacedSaltGeo);
    saltFloorDisplacedMesh = new THREE.Mesh(displacedSaltGeo, saltDisplacedMat);
    saltFloorDisplacedMesh.castShadow = false;
    saltFloorDisplacedMesh.receiveShadow = true;
    saltFloorDisplacedMesh.name = 'north-salt-floor-displaced';
    group.add(saltFloorDisplacedMesh);
  }

  // Step 3: Instanced industrial & salt-yard props (5 compound prop types + HDR beacons)
  const { instancedGroup, instancedMaterialSpecs } = createInstancedProps(
    textures,
    geometriesToDispose,
    materialsToDispose,
  );
  group.add(instancedGroup);

  // Step 7: Ground & wall contact ambient occlusion skirts (1 merged draw call)
  const aoGroup = createContactAoSkirts(
    map,
    geometriesToDispose,
    materialsToDispose,
    texturesToDispose,
  );
  group.add(aoGroup);

  // Fresnel volumetric midday sunbeam shafts through the Center Hall skylight
  const { sunbeamGroup, sunbeamMat } = createSkylightSunbeams(
    geometriesToDispose,
    materialsToDispose,
  );
  group.add(sunbeamGroup);

  // GPU-animated drifting sunlit dust motes inside Center Hall (1 draw call)
  const { dustMotes, dustMotesMat } = createCenterHallDustMotes(
    geometriesToDispose,
    materialsToDispose,
  );
  group.add(dustMotes);

  // Step 10: GPU-animated wind-blown salt-dust motes across the North Salt Yard (1 draw call)
  const { saltDust, saltDustMat } = createSaltYardDustParticles(
    geometriesToDispose,
    materialsToDispose,
  );
  group.add(saltDust);

  // Coastal sea horizon (multi-wave vertex displacement) + industrial silhouettes
  const { backdrop, seaMat, seaUniforms, skylineMat } = createCoastalBackdrop(
    geometriesToDispose,
    materialsToDispose,
  );
  group.add(backdrop);

  scene.add(group);

  let elapsedTime = 0;
  let currentStage = parseInitialBasamak();
  let currentPreset: GraphicsPresetSpec | null = null;
  let currentReduceFlash = false;

  const applyRealismAndGraphics = (): void => {
    const flags = getRealismStageFlags(currentStage);
    const presetShadows = currentPreset ? currentPreset.shadows : true;
    const presetSunbeams = currentPreset ? currentPreset.sunbeams : true;

    // Step 1: Displacement (North Salt Yard vertex terrain + coastal sea waves)
    if (saltFloorFlatMesh) {
      saltFloorFlatMesh.visible = !flags.displacement;
    }
    if (saltFloorDisplacedMesh) {
      saltFloorDisplacedMesh.visible = flags.displacement;
    }
    seaUniforms.uDispStrength.value = flags.displacement ? 1.0 : 0.0;

    // Step 3: Scene instancing
    instancedGroup.visible = flags.instancing;

    // Step 4: Normal maps (normalScale avoids recompiling shaders)
    const normalScaleValue = flags.normalMaps ? 0.95 : 0.0;
    for (const material of materialCache.values()) {
      material.normalScale.set(normalScaleValue, normalScaleValue);
    }
    if (saltDisplacedMat) {
      saltDisplacedMat.normalScale.set(normalScaleValue, normalScaleValue);
    }
    for (const entry of instancedMaterialSpecs) {
      const s = flags.normalMaps ? entry.normalScale : 0.0;
      entry.material.normalScale.set(s, s);
    }

    // Step 5: PBR roughness maps & specular environment response
    for (const [key, material] of materialCache.entries()) {
      const spec = MAP_MATERIALS[key] ?? MAP_MATERIALS.concreteWall;
      const nextRoughnessMap = flags.pbrMaps ? (textures.roughnessMaps[key] ?? null) : null;
      if (material.roughnessMap !== nextRoughnessMap) {
        material.roughnessMap = nextRoughnessMap;
        material.needsUpdate = true;
      }
      material.roughness = nextRoughnessMap ? 1.0 : spec.roughness;
      material.envMapIntensity = flags.pbrMaps
        ? (spec.metalness > 0.3 ? 1.15 : 0.72)
        : 0.15;
    }
    if (saltDisplacedMat) {
      const saltSpec = MAP_MATERIALS.saltFloor;
      const nextSaltRough = flags.pbrMaps ? (textures.roughnessMaps.saltFloor ?? null) : null;
      if (saltDisplacedMat.roughnessMap !== nextSaltRough) {
        saltDisplacedMat.roughnessMap = nextSaltRough;
        saltDisplacedMat.needsUpdate = true;
      }
      saltDisplacedMat.roughness = nextSaltRough ? 1.0 : saltSpec.roughness;
      saltDisplacedMat.envMapIntensity = flags.pbrMaps ? 0.72 : 0.15;
    }
    for (const entry of instancedMaterialSpecs) {
      const nextRough = flags.pbrMaps ? entry.roughnessMap : null;
      if (entry.material.roughnessMap !== nextRough) {
        entry.material.roughnessMap = nextRough;
        entry.material.needsUpdate = true;
      }
      entry.material.roughness = nextRough ? 1.0 : entry.fallbackRoughness;
      entry.material.envMapIntensity = flags.pbrMaps ? entry.envMapIntensity : 0.15;
    }
    if (beltMat) {
      beltMat.envMapIntensity = flags.pbrMaps ? 0.72 : 0.15;
    }
    seaMat.roughness = flags.pbrMaps ? 0.35 : 0.78;
    seaMat.envMapIntensity = flags.pbrMaps ? 0.95 : 0.2;
    if (skylineMat) {
      skylineMat.envMapIntensity = flags.pbrMaps ? 0.72 : 0.15;
    }

    // Step 6: Directional shadows
    sunLight.castShadow = presetShadows && flags.shadows;

    // Step 7: Contact ambient occlusion skirts
    aoGroup.visible = flags.ambientOcclusion;

    // Step 8: PMREM world IBL and high-altitude cirrus clouds
    scene.environment = flags.hdriIbl ? (worldEnvRT?.texture ?? null) : null;
    skyMat.uniforms.uEnableClouds.value = flags.hdriIbl ? 1.0 : 0.0;

    // Step 9: Atmospheric distance fog
    scene.fog = flags.atmosphericFog ? worldFog : null;

    // Step 10: Volumetric sunbeam shafts, Center Hall motes & North salt-dust drift
    const showParticles = presetSunbeams && flags.particles;
    sunbeamGroup.visible = showParticles;
    dustMotes.visible = showParticles;
    saltDust.visible = showParticles;
    sunbeamMat.uniforms.uOpacity.value = currentReduceFlash ? 0.035 : 0.095;
    dustMotesMat.uniforms.uOpacity.value = currentReduceFlash ? 0.22 : 0.55;
    saltDustMat.uniforms.uOpacity.value = currentReduceFlash ? 0.18 : 0.44;
  };

  applyRealismAndGraphics();

  return {
    group,
    wallRaycastMeshes,
    updateVisuals: (dt: number) => {
      elapsedTime += dt;
      textures.conveyorBelt.offset.x -= dt * 0.45;
      skyMat.uniforms.uTime.value = elapsedTime;
      sunbeamMat.uniforms.uTime.value = elapsedTime;
      dustMotesMat.uniforms.uTime.value = elapsedTime;
      saltDustMat.uniforms.uTime.value = elapsedTime;
      seaUniforms.uTime.value = elapsedTime;
    },
    setGraphics: (preset: GraphicsPresetSpec, reduceFlash: boolean) => {
      currentPreset = preset;
      currentReduceFlash = reduceFlash;

      const desiredShadowSize =
        (preset as GraphicsPresetSpec & { shadowMapSize?: number }).shadowMapSize ??
        (preset.shadows ? (preset.maxDpr >= 2 ? 2048 : 1024) : 0);
      if (desiredShadowSize > 0 && sunLight.shadow.mapSize.x !== desiredShadowSize) {
        sunLight.shadow.mapSize.set(desiredShadowSize, desiredShadowSize);
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
      }

      applyRealismAndGraphics();
    },
    setRealismStage: (stage: number) => {
      currentStage = stage;
      applyRealismAndGraphics();
    },
    dispose: () => {
      scene.remove(group);
      scene.remove(skyDome);
      scene.remove(hemiLight);
      scene.remove(sunLight);
      scene.remove(fillLight);
      if (worldEnvRT) {
        worldEnvRT.dispose();
        worldEnvRT = null;
        scene.environment = null;
      }
      textures.dispose();
      for (const t of texturesToDispose) t.dispose();
      for (const g of geometriesToDispose) g.dispose();
      for (const m of materialsToDispose) m.dispose();
    },
  };
}

function createSkyShaderMaterial(
  sunDir: THREE.Vector3,
  enableClouds: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      // Vivid coastal azure zenith contrasted against warm golden-cream horizon mist.
      uSkyTop: { value: new THREE.Color(0x2a7ab5) },
      uSkyHorizon: { value: new THREE.Color(0xe8dfd0) },
      uTime: { value: 0 },
      uEnableClouds: { value: enableClouds ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform float uTime;
      uniform float uEnableClouds;

      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbmClouds(vec2 p) {
        float sum = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          sum += amp * valueNoise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return sum;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);

        float elev = clamp(dir.y, 0.0, 1.0);
        // Vibrant Rayleigh-inspired coastal azure zenith gradient.
        vec3 zenithDeep = uSkyTop * vec3(0.76, 0.87, 1.02);
        vec3 sky = mix(uSkyHorizon, uSkyTop, pow(max(elev, 0.0001), 0.52));
        sky = mix(sky, zenithDeep, smoothstep(0.42, 1.0, elev) * 0.55);

        // Warm golden coastal haze hugging the horizon band.
        float horizonBand = exp(-abs(dir.y) * 8.2);
        sky += vec3(0.14, 0.088, 0.024) * horizonBand;

        // Subtle below-horizon mist fade matching surrounding sea/fog.
        if (dir.y < 0.0) {
          float below = clamp(-dir.y * 4.5, 0.0, 1.0);
          sky = mix(sky, uSkyHorizon * vec3(0.74, 0.83, 0.86), below);
        }

        // Rich directional Mie forward-scattering halo matching sunLight.
        float sunCos = max(dot(dir, sunDir), 0.0001);
        float mieWide = pow(sunCos, 5.0) * 0.2;
        float mieTight = pow(sunCos, 36.0) * 0.34;
        vec3 mieTint = vec3(1.0, 0.91, 0.72);
        sky += mieTint * (mieWide + mieTight) * smoothstep(-0.08, 0.22, dir.y);

        // Drifting high-altitude wispy cirrus clouds.
        if (uEnableClouds > 0.5 && dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.24);
          vec2 driftA = cloudUv * 1.35 + vec2(uTime * 0.009, uTime * 0.004);
          vec2 driftB = cloudUv * 2.4 - vec2(uTime * 0.006, -uTime * 0.003);
          float n = fbmClouds(driftA) * 0.68 + fbmClouds(driftB) * 0.32;
          float wisp = smoothstep(0.53, 0.84, n);
          float horizonFade = smoothstep(0.03, 0.28, dir.y);
          float cloudAlpha = wisp * horizonFade * 0.38;
          vec3 cloudLit = mix(vec3(0.88, 0.92, 0.95), vec3(0.98, 0.94, 0.86), pow(sunCos, 4.0) * 0.72);
          sky = mix(sky, cloudLit, cloudAlpha);
        }

        // Keep dome luminance <= 0.95 so only the solar disc softly triggers HDR bloom.
        sky = min(sky, vec3(0.95));

        // Crisp midday solar disc core (~1.58 linear intensity) that gently triggers HDR bloom.
        float sunDisc = smoothstep(0.9989, 0.9996, sunCos) * smoothstep(-0.02, 0.04, dir.y);
        sky = mix(sky, vec3(1.58, 1.46, 1.24), sunDisc);

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
}

function createSkyDome(
  sunDir: THREE.Vector3,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { skyDome: THREE.Mesh; skyMat: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(185, 32, 20);
  const skyMat = createSkyShaderMaterial(sunDir, true);
  geos.push(geo);
  mats.push(skyMat);
  const skyDome = new THREE.Mesh(geo, skyMat);
  skyDome.name = 'coastal-sky-dome';
  return { skyDome, skyMat };
}

function createWorldEnvMap(
  renderer: THREE.WebGLRenderer,
  sunDir: THREE.Vector3,
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();

  const envSkyGeo = new THREE.SphereGeometry(40, 20, 12);
  const envSkyMat = createSkyShaderMaterial(sunDir, false);
  envScene.add(new THREE.Mesh(envSkyGeo, envSkyMat));

  // Outer coastal sea hemisphere reflection bounce.
  const envSeaGeo = new THREE.CircleGeometry(40, 24);
  envSeaGeo.rotateX(-Math.PI / 2);
  const envSeaMat = new THREE.MeshBasicMaterial({ color: 0x1a6870 });
  const envSea = new THREE.Mesh(envSeaGeo, envSeaMat);
  envSea.position.y = -0.6;
  envScene.add(envSea);

  // Inner warm sunlit salt-pan ground bounce for vivid metallic & weapon IBL.
  const envSaltGeo = new THREE.CircleGeometry(16, 24);
  envSaltGeo.rotateX(-Math.PI / 2);
  const envSaltMat = new THREE.MeshBasicMaterial({ color: 0xeee6d2 });
  const envSalt = new THREE.Mesh(envSaltGeo, envSaltMat);
  envSalt.position.y = -0.5;
  envScene.add(envSalt);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(envScene, 0.04);

  pmrem.dispose();
  envSkyGeo.dispose();
  envSkyMat.dispose();
  envSeaGeo.dispose();
  envSeaMat.dispose();
  envSaltGeo.dispose();
  envSaltMat.dispose();

  return envRT;
}

function createSkylightSunbeams(
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { sunbeamGroup: THREE.Group; sunbeamMat: THREE.ShaderMaterial } {
  const sunbeamGroup = new THREE.Group();
  sunbeamGroup.name = 'skylight-sunbeams';

  const sunbeamMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xfff1c4) },
      uTime: { value: 0 },
      uOpacity: { value: 0.095 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);
        float verticalFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float topBias = mix(0.45, 1.0, vUv.y);

        // Gentle animated light-mote shimmer along the diagonal dust shaft.
        float waveA = sin(vWorldPos.y * 1.45 - uTime * 0.55 + vWorldPos.x * 0.65);
        float waveB = sin(vWorldPos.z * 2.1 + uTime * 0.35 - vWorldPos.y * 0.8);
        float shimmer = 0.88 + 0.12 * (waveA * 0.6 + waveB * 0.4);

        float alpha = fresnel * verticalFade * uOpacity * shimmer;
        gl_FragColor = vec4(uColor * topBias, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mats.push(sunbeamMat);

  const shaftGeo = new THREE.CylinderGeometry(1.15, 2.35, 9.2, 16, 1, true);
  geos.push(shaftGeo);

  const positions = [-10, -3.5, 3.5, 10];
  for (const x of positions) {
    const shaft = new THREE.Mesh(shaftGeo, sunbeamMat);
    shaft.position.set(x + 1.4, 3.6, 1.2);
    shaft.rotation.z = -0.3;
    shaft.rotation.x = 0.2;
    sunbeamGroup.add(shaft);
  }
  return { sunbeamGroup, sunbeamMat };
}

function createCenterHallDustMotes(
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { dustMotes: THREE.Points; dustMotesMat: THREE.ShaderMaterial } {
  const count = 180;
  const rng = createSeededRng(4207);

  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const speeds = new Float32Array(count);

  // Center Hall bounds: x in [-15, 15], y in [0.6, 8.2], z in [-5, 7].
  for (let i = 0; i < count; i++) {
    positions[i * 3] = -15 + rng() * 30;
    positions[i * 3 + 1] = 0.6 + rng() * 7.6;
    positions[i * 3 + 2] = -5 + rng() * 12;
    seeds[i] = rng();
    sizes[i] = 0.65 + rng() * 1.15;
    speeds[i] = 0.14 + rng() * 0.22;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geos.push(geo);

  const dustMotesMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xfff3cc) },
      uTime: { value: 0 },
      uOpacity: { value: 0.55 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;
      attribute float aSpeed;

      uniform float uTime;

      varying float vAlpha;

      void main() {
        vec3 p = position;
        // Buoyant upward loop with gentle horizontal swirl inside Center Hall bounds.
        float heightSpan = 7.6;
        p.y = mod(p.y - 0.6 + uTime * aSpeed, heightSpan) + 0.6;
        p.x += sin(uTime * (0.38 + aSpeed) + aSeed * 6.28318) * 0.55;
        p.z += cos(uTime * (0.31 + aSpeed * 0.8) + aSeed * 4.71239) * 0.45;

        float verticalFade = smoothstep(0.6, 1.5, p.y) * smoothstep(8.2, 7.1, p.y);
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.2 + aSpeed * 2.0) + aSeed * 18.8495);
        vAlpha = verticalFade * twinkle;

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(aSize * (165.0 / max(1.0, -mvPosition.z)), 1.5, 8.5);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;

      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float radial = pow(1.0 - d * 2.0, 2.2);
        gl_FragColor = vec4(uColor, radial * vAlpha * uOpacity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  mats.push(dustMotesMat);

  const dustMotes = new THREE.Points(geo, dustMotesMat);
  dustMotes.name = 'center-hall-dust-motes';
  return { dustMotes, dustMotesMat };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface HorizontalAabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function computeBlockWorldXzBounds(block: MapBlock): HorizontalAabb {
  const hx = block.size[0] * 0.5;
  const hz = block.size[2] * 0.5;
  const hy = block.size[1] * 0.5;
  if (!block.rot) {
    return {
      minX: block.pos[0] - hx,
      maxX: block.pos[0] + hx,
      minZ: block.pos[2] - hz,
      maxZ: block.pos[2] + hz,
    };
  }

  const euler = new THREE.Euler(block.rot[0], block.rot[1], block.rot[2], 'XYZ');
  const corner = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        corner.set(sx * hx, sy * hy, sz * hz).applyEuler(euler);
        const wx = block.pos[0] + corner.x;
        const wz = block.pos[2] + corner.z;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }
  }
  return { minX, maxX, minZ, maxZ };
}

function sampleSaltDisplacementHeight(x: number, z: number): number {
  // Layer 1: Broad wind-blown salt dunes running diagonally across the open yard.
  const driftA = Math.sin(x * 0.21 + z * 0.32 + 0.4) * 0.5 + 0.5;
  const driftB = Math.sin(x * 0.13 - z * 0.27 + 1.8) * 0.5 + 0.5;
  const largeDrift = 0.62 * driftA + 0.38 * driftB;

  // Layer 2: Medium wind ripples perpendicular to the coastal breeze.
  const warp = Math.sin(x * 0.19 - z * 0.16) * 0.9;
  const rippleA = Math.sin(x * 0.68 + z * 0.92 + warp) * 0.5 + 0.5;
  const rippleB = Math.sin(x * 0.52 - z * 1.12 + warp * 0.6 + 2.1) * 0.5 + 0.5;
  const mediumRipple = 0.58 * rippleA + 0.42 * rippleB;

  // Layer 3: Crisp folded wind-carved crests catching raking sunlight.
  const ridgeA = 1.0 - Math.abs(Math.sin(x * 0.88 + z * 1.2 + warp * 0.5));
  const ridgeB = 1.0 - Math.abs(Math.sin(x * 0.72 - z * 1.4 + 0.7));
  const crispRidge = Math.pow(0.62 * ridgeA + 0.38 * ridgeB, 1.65);

  const combined = largeDrift * 0.52 + mediumRipple * 0.25 + crispRidge * 0.28;
  const shaped = Math.pow(Math.max(0, Math.min(1, combined)), 1.12);
  return shaped * 0.34;
}

/**
 * Generates a 72x32 vertex-displaced salt yard terrain with linear vertex-color
 * crest/trough shading (warm sunlit cream crests to cooler shaded dune-taupe
 * troughs) so 3D relief reads clearly even at BASAMAK=1 before shadows turn on.
 * Height feathers smoothly to 0 at walls, center hall entry (z >= -10.8),
 * perches, ramps, obstacles, spawns, and ground-level target footprints.
 */
function createDisplacedSaltTerrainGeometry(
  block: MapBlock,
  map: MapDefinition,
): THREE.BufferGeometry {
  const width = block.size[0];
  const depth = block.size[2];
  const centerX = block.pos[0];
  const centerZ = block.pos[2];
  const topY = block.pos[1] + block.size[1] * 0.5;
  const uvPerMeter = 0.22;

  const minX = centerX - width * 0.5;
  const maxX = centerX + width * 0.5;
  const minZ = centerZ - depth * 0.5;
  const maxZ = centerZ + depth * 0.5;

  // Collect ground-touching obstacle/perch/ramp footprints overlapping the North Salt Yard.
  const flatRects: HorizontalAabb[] = [];
  for (const other of map.blocks) {
    if (other.id === block.id || other.tag === 'floor') continue;
    const bottomY = other.pos[1] - other.size[1] * 0.5;
    if (bottomY > 0.6) continue;
    const bounds = computeBlockWorldXzBounds(other);
    if (bounds.maxZ < minZ - 0.5 || bounds.minZ > maxZ + 0.5) continue;
    flatRects.push(bounds);
  }

  // Keep ground-level North targets and any nearby spawns completely flush on y = 0.
  const flatPoints: Array<[number, number, number, number]> = [];
  for (const t of map.targets) {
    if (t.zone === 'north' && t.position[1] < 0.5) {
      flatPoints.push([t.position[0], t.position[2], 0.55, 1.45]);
    }
  }
  for (const spawn of map.spawns) {
    for (const pt of spawn.points) {
      if (pt[2] < maxZ + 1.5 && pt[1] < 0.5) {
        flatPoints.push([pt[0], pt[2], 0.7, 1.6]);
      }
    }
  }

  const geo = new THREE.PlaneGeometry(width, depth, 72, 32);
  geo.rotateX(-Math.PI / 2);
  geo.translate(centerX, topY, centerZ);

  const posAttr = geo.getAttribute('position');
  const uvAttr = geo.getAttribute('uv');
  const colors = new Float32Array(posAttr.count * 3);

  const troughColor = new THREE.Color('#c5bda8');
  const crestColor = new THREE.Color('#fffdf7');
  const flatColor = new THREE.Color('#ffffff');
  const duneColor = new THREE.Color();
  const outColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);

    // Match floor box UV density (0.22 UV units per meter).
    uvAttr.setXY(i, (x - minX) * uvPerMeter, (z - minZ) * uvPerMeter);

    // Perimeter wall & center hall entrance feathering (strictly 0 for z >= -10.8).
    let mask = 1.0;
    mask *= smoothstep(minX + 0.8, minX + 2.2, x);
    mask *= smoothstep(maxX - 0.8, maxX - 2.2, x);
    mask *= smoothstep(minZ + 0.8, minZ + 2.2, z);
    mask *= smoothstep(maxZ - 0.8, maxZ - 2.3, z);

    // Obstacle, sniper perch, and ramp footprints feathering.
    if (mask > 0) {
      for (let r = 0; r < flatRects.length; r++) {
        const rect = flatRects[r];
        const dx = Math.max(rect.minX - x, 0, x - rect.maxX);
        const dz = Math.max(rect.minZ - z, 0, z - rect.maxZ);
        const dist = Math.hypot(dx, dz);
        mask *= smoothstep(0.15, 1.15, dist);
        if (mask <= 0.0001) {
          mask = 0;
          break;
        }
      }
    }

    // Target and spawn footprints feathering.
    if (mask > 0) {
      for (let p = 0; p < flatPoints.length; p++) {
        const [px, pz, innerR, outerR] = flatPoints[p];
        const dist = Math.hypot(x - px, z - pz);
        mask *= smoothstep(innerR, outerR, dist);
        if (mask <= 0.0001) {
          mask = 0;
          break;
        }
      }
    }

    const rawHeight = sampleSaltDisplacementHeight(x, z);
    const height = rawHeight * mask;
    posAttr.setY(i, topY + height);

    // Normalize relative height across dune relief and blend smoothly back to white at edges.
    const heightNorm = smoothstep(0.06, 0.29, rawHeight);
    duneColor.copy(troughColor).lerp(crestColor, heightNorm);
    outColor.copy(flatColor).lerp(duneColor, Math.min(1, mask * 1.15));
    colors[i * 3] = outColor.r;
    colors[i * 3 + 1] = outColor.g;
    colors[i * 3 + 2] = outColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  posAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

interface CoastalSeaUniforms {
  uTime: { value: number };
  uDispStrength: { value: number };
}

function createCoastalBackdrop(
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): {
  backdrop: THREE.Group;
  seaMat: THREE.MeshStandardMaterial;
  seaUniforms: CoastalSeaUniforms;
  skylineMat: THREE.MeshStandardMaterial | null;
} {
  const g = new THREE.Group();

  // Vast surrounding sea with non-uniform 80x80 spacing: denser near plant walls, sparser at horizon.
  const seaSize = 340;
  const seaHalf = seaSize * 0.5;
  const seaGeo = new THREE.PlaneGeometry(seaSize, seaSize, 80, 80);
  seaGeo.rotateX(-Math.PI / 2);

  const seaPos = seaGeo.getAttribute('position');
  const seaUv = seaGeo.getAttribute('uv');
  const remapCoord = (v: number): number => {
    const n = v / seaHalf;
    const sign = n < 0 ? -1 : 1;
    const absN = Math.abs(n);
    return sign * (0.28 * absN + 0.72 * Math.pow(absN, 2.2)) * seaHalf;
  };
  for (let i = 0; i < seaPos.count; i++) {
    const nx = remapCoord(seaPos.getX(i));
    const nz = remapCoord(seaPos.getZ(i));
    seaPos.setX(i, nx);
    seaPos.setZ(i, nz);
    seaUv.setXY(i, (nx + seaHalf) / seaSize, (nz + seaHalf) / seaSize);
  }
  seaPos.needsUpdate = true;
  seaUv.needsUpdate = true;
  seaGeo.computeVertexNormals();
  seaGeo.computeBoundingSphere();

  const seaUniforms: CoastalSeaUniforms = {
    uTime: { value: 0 },
    uDispStrength: { value: 1.0 },
  };

  const seaMat = new THREE.MeshStandardMaterial({
    color: PALETTE.sea,
    roughness: 0.35,
    metalness: 0.3,
    envMapIntensity: 0.95,
  });
  seaMat.customProgramCacheKey = () => 'duz-zavodu-coastal-sea-v1';
  seaMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = seaUniforms.uTime;
    shader.uniforms.uDispStrength = seaUniforms.uDispStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uDispStrength;

        // Returns vec3(height, dh/dx, dh/dz) for 3 layered directional coastal waves.
        vec3 evalCoastalWaves(vec2 p, float t) {
          float h = 0.0;
          float dhdx = 0.0;
          float dhdz = 0.0;

          // Wave 1: broad coastal swell
          vec2 d1 = vec2(0.8211, 0.5708);
          float ph1 = dot(p, d1) * 0.11 + t * 0.95;
          float c1 = cos(ph1) * 0.42 * 0.11;
          h += sin(ph1) * 0.42;
          dhdx += c1 * d1.x;
          dhdz += c1 * d1.y;

          // Wave 2: medium cross-wave
          vec2 d2 = vec2(-0.5408, 0.8412);
          float ph2 = dot(p, d2) * 0.24 + t * 1.45;
          float c2 = cos(ph2) * 0.18 * 0.24;
          h += sin(ph2) * 0.18;
          dhdx += c2 * d2.x;
          dhdz += c2 * d2.y;

          // Wave 3: fine wind chop
          vec2 d3 = vec2(0.3193, -0.9477);
          float ph3 = dot(p, d3) * 0.58 + t * 2.35;
          float c3 = cos(ph3) * 0.075 * 0.58;
          h += sin(ph3) * 0.075;
          dhdx += c3 * d3.x;
          dhdz += c3 * d3.y;

          return vec3(h, dhdx, dhdz);
        }
        `,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        vec3 seaWave = evalCoastalWaves(position.xz, uTime);
        objectNormal = normalize(vec3(-seaWave.y * uDispStrength, 1.0, -seaWave.z * uDispStrength));
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        transformed.y += seaWave.x * uDispStrength;
        `,
      );
  };

  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.set(0, -1.6, 0);
  sea.name = 'coastal-sea';
  g.add(sea);
  geos.push(seaGeo);
  mats.push(seaMat);

  // Distant industrial salt silos & crane tower silhouettes merged into 1 draw call
  const parts: THREE.BufferGeometry[] = [];
  const addCyl = (r: number, h: number, x: number, y: number, z: number) => {
    const cyl = new THREE.CylinderGeometry(r, r, h, 10);
    cyl.translate(x, y, z);
    const nonIdx = cyl.index ? cyl.toNonIndexed() : cyl;
    if (nonIdx !== cyl) cyl.dispose();
    parts.push(nonIdx);
  };
  const addBoxPart = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
    const b = new THREE.BoxGeometry(w, h, d);
    if (rz !== 0) b.rotateZ(rz);
    b.translate(x, y, z);
    const nonIdx = b.index ? b.toNonIndexed() : b;
    if (nonIdx !== b) b.dispose();
    parts.push(nonIdx);
  };

  // West/North-West salt silos
  addCyl(4.5, 16, -52, 6.5, -38);
  addCyl(4.5, 19, -43, 8.0, -45);
  addCyl(3.8, 14, -60, 5.5, -24);
  // East port crane silhouette
  addBoxPart(2.2, 24, 2.2, 54, 10.5, -34);
  addBoxPart(28, 1.8, 1.8, 45, 22, -34, -0.06);
  // South storage tanks
  addCyl(6.0, 12, -28, 4.5, 48);
  addCyl(5.5, 14, 26, 5.5, 50);

  let skylineMat: THREE.MeshStandardMaterial | null = null;
  const skylineGeo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (skylineGeo) {
    skylineMat = new THREE.MeshStandardMaterial({
      color: 0x5c6e72,
      roughness: 0.85,
      metalness: 0.25,
      flatShading: true,
      envMapIntensity: 0.72,
    });
    const skyline = new THREE.Mesh(skylineGeo, skylineMat);
    g.add(skyline);
    geos.push(skylineGeo);
    mats.push(skylineMat);
  }

  return { backdrop: g, seaMat, seaUniforms, skylineMat };
}

function addSkylightLattice(
  buckets: Map<
    string,
    { materialKey: string; castShadow: boolean; geometries: THREE.BufferGeometry[] }
  >,
  pos: THREE.Vector3,
  euler: THREE.Euler,
  quat: THREE.Quaternion,
  scale: THREE.Vector3,
  mat: THREE.Matrix4,
): void {
  const pushBeam = (id: string, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const b: MapBlock = {
      id,
      pos: [x, y, z],
      size: [sx, sy, sz],
      surface: 'metal',
      materialKey: 'steelDark',
      castShadow: true,
    };
    const geo = createTransformedBoxGeometry(b, pos, euler, quat, scale, mat);
    const key = 'steelDark__s';
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { materialKey: 'steelDark', castShadow: true, geometries: [] };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(geo);
  };

  // Longitudinal skylight cross-bars over Center Hall
  for (const z of [-6.0, -2.0, 2.0, 6.0]) {
    pushBeam(`skylight-long-${z}`, 0, 7.25, z, 40, 0.24, 0.28);
  }
  // Transverse lattice ribs
  for (const x of [-12, -8, -4, 4, 8, 12]) {
    pushBeam(`skylight-cross-${x}`, x, 7.25, 0, 0.26, 0.22, 18.8);
  }
}

function applyWorldBoxUv(
  box: THREE.BufferGeometry,
  size: readonly [number, number, number],
  uvPerMeter = 0.25,
): void {
  const uv = box.getAttribute('uv');
  const norm = box.getAttribute('normal');
  if (!uv || !norm) return;
  const [sx, sy, sz] = size;

  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const u = uv.getX(i);
    const v = uv.getY(i);

    if (ny > 0.5) {
      uv.setXY(i, u * sx * uvPerMeter, v * sz * uvPerMeter);
    } else if (nx > 0.5) {
      uv.setXY(i, u * sz * uvPerMeter, v * sy * uvPerMeter);
    } else {
      uv.setXY(i, u * sx * uvPerMeter, v * sy * uvPerMeter);
    }
  }
  uv.needsUpdate = true;
}

function createTransformedBoxGeometry(
  block: MapBlock,
  pos: THREE.Vector3,
  euler: THREE.Euler,
  quat: THREE.Quaternion,
  scale: THREE.Vector3,
  mat: THREE.Matrix4,
): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(block.size[0], block.size[1], block.size[2]);
  applyWorldBoxUv(box, block.size, block.tag === 'floor' ? 0.22 : 0.32);

  const nonIndexed = box.index ? box.toNonIndexed() : box;
  if (nonIndexed !== box) box.dispose();

  pos.set(block.pos[0], block.pos[1], block.pos[2]);
  if (block.rot) {
    euler.set(block.rot[0], block.rot[1], block.rot[2], 'XYZ');
  } else {
    euler.set(0, 0, 0);
  }
  quat.setFromEuler(euler);
  scale.set(1, 1, 1);
  mat.compose(pos, quat, scale);
  nonIndexed.applyMatrix4(mat);
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function addPenetrableMarkers(
  block: MapBlock,
  buckets: Map<
    string,
    { materialKey: string; castShadow: boolean; geometries: THREE.BufferGeometry[] }
  >,
  pos: THREE.Vector3,
  euler: THREE.Euler,
  quat: THREE.Quaternion,
  scale: THREE.Vector3,
  mat: THREE.Matrix4,
): void {
  const thinAlongX = block.size[0] < block.size[2];
  const stripeBlock: MapBlock = {
    id: `${block.id}-stripe`,
    pos: [block.pos[0], block.pos[1] - block.size[1] * 0.18, block.pos[2]],
    size: thinAlongX
      ? [block.size[0] + 0.04, 0.24, block.size[2] + 0.02]
      : [block.size[0] + 0.02, 0.24, block.size[2] + 0.04],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: false,
  };
  const stripeGeom = createTransformedBoxGeometry(stripeBlock, pos, euler, quat, scale, mat);
  const key = 'signalYellow__ns';
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { materialKey: 'signalYellow', castShadow: false, geometries: [] };
    buckets.set(key, bucket);
  }
  bucket.geometries.push(stripeGeom);
}

interface InstancedMaterialEntry {
  material: THREE.MeshStandardMaterial;
  normalScale: number;
  roughnessMap: THREE.Texture | null;
  fallbackRoughness: number;
  envMapIntensity: number;
}

function normalizeAndMergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (const part of parts) {
    const g = part.index ? part.toNonIndexed() : part;
    if (g !== part) part.dispose();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    normalized.push(g);
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge instanced prop geometry parts');
  }
  merged.computeBoundingSphere();
  return merged;
}

function buildChemicalDrumGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14);
  body.translate(0, 0.44, 0);
  parts.push(body);

  // Two protruding rolled steel rolling hoops + top/bottom chine rims
  for (const y of [0.03, 0.3, 0.58, 0.85]) {
    const hoop = new THREE.CylinderGeometry(0.312, 0.312, 0.045, 14);
    hoop.translate(0, y, 0);
    parts.push(hoop);
  }

  // Offset steel bung cap on top lid
  const cap = new THREE.CylinderGeometry(0.038, 0.038, 0.035, 8);
  cap.translate(0.14, 0.895, 0.06);
  parts.push(cap);

  return normalizeAndMergeParts(parts);
}

function buildSaltBoulderGeometry(seed: number): THREE.BufferGeometry {
  const rng = createSeededRng(seed);
  const parts: THREE.BufferGeometry[] = [];

  const makeCrystal = (
    radius: number,
    sx: number,
    sy: number,
    sz: number,
    ox: number,
    oz: number,
  ): THREE.BufferGeometry => {
    const ico = new THREE.IcosahedronGeometry(radius, 1);
    const pos = ico.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      // Crisp crystalline facet jitter
      const jitter = 0.82 + 0.34 * Math.abs(Math.sin(x * 7.3 + z * 5.9 + seed) * Math.cos(y * 6.1));
      x *= sx * jitter;
      y *= sy * jitter;
      z *= sz * jitter;
      // Flatten underside strictly at y >= 0 so every boulder sits solidly grounded
      if (y < 0) y *= 0.22;
      pos.setXYZ(i, x + ox, y, z + oz);
    }
    pos.needsUpdate = true;
    ico.computeVertexNormals();
    // Planar top-down UVs so Voronoi salt normal map wraps cleanly
    const uv = ico.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * 0.85, pos.getZ(i) * 0.85);
    }
    uv.needsUpdate = true;
    return ico;
  };

  parts.push(makeCrystal(0.56, 1.28, 0.72, 1.05, 0, 0));
  parts.push(makeCrystal(0.38, 1.15, 0.56, 0.92, 0.34 + rng() * 0.12, 0.18));
  parts.push(makeCrystal(0.31, 0.95, 0.48, 1.12, -0.32, -0.2 + rng() * 0.1));

  const merged = normalizeAndMergeParts(parts);
  merged.computeBoundingBox();
  if (merged.boundingBox && merged.boundingBox.min.y !== 0) {
    merged.translate(0, -merged.boundingBox.min.y, 0);
  }
  merged.computeBoundingSphere();
  return merged;
}

function buildBollardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Heavy bolted square base flange
  const base = new THREE.BoxGeometry(0.34, 0.06, 0.34);
  base.translate(0, 0.03, 0);
  parts.push(base);

  // Main tubular steel post
  const post = new THREE.CylinderGeometry(0.095, 0.105, 0.82, 12);
  post.translate(0, 0.47, 0);
  parts.push(post);

  // Reflective raised collar band near top
  const collar = new THREE.CylinderGeometry(0.108, 0.108, 0.12, 12);
  collar.translate(0, 0.73, 0);
  parts.push(collar);

  // Chamfered cap dome
  const cap = new THREE.CylinderGeometry(0.06, 0.098, 0.07, 12);
  cap.translate(0, 0.915, 0);
  parts.push(cap);

  return normalizeAndMergeParts(parts);
}

function buildSupplyCratePalletGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Bottom timber skids (3 runners)
  for (const z of [-0.38, 0, 0.38]) {
    const skid = new THREE.BoxGeometry(0.96, 0.1, 0.12);
    skid.translate(0, 0.05, z);
    parts.push(skid);
  }
  // Pallet deck top slats
  const deck = new THREE.BoxGeometry(0.98, 0.05, 0.96);
  deck.translate(0, 0.125, 0);
  parts.push(deck);
  // Main strapped cargo crate resting cleanly on pallet deck
  const crate = new THREE.BoxGeometry(0.84, 0.62, 0.82);
  applyWorldBoxUv(crate, [0.84, 0.62, 0.82], 0.95);
  crate.translate(0, 0.46, 0);
  parts.push(crate);
  // Perimeter wood frame battens
  for (const sx of [-0.425, 0.425]) {
    const batten = new THREE.BoxGeometry(0.035, 0.65, 0.86);
    batten.translate(sx, 0.46, 0);
    parts.push(batten);
  }
  const lid = new THREE.BoxGeometry(0.88, 0.05, 0.86);
  lid.translate(0, 0.785, 0);
  parts.push(lid);

  return normalizeAndMergeParts(parts);
}

function buildFloodlightPoleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Concrete anchor plinth at base
  const plinth = new THREE.CylinderGeometry(0.24, 0.28, 0.46, 8);
  plinth.translate(0, 0.23, 0);
  parts.push(plinth);
  // Tapered vertical galvanized steel mast (reaches y = 6.2 m)
  const mast = new THREE.CylinderGeometry(0.068, 0.115, 5.74, 10);
  mast.translate(0, 3.33, 0);
  parts.push(mast);
  // Cantilevered bracket arm pointing inward along +Z
  const arm = new THREE.BoxGeometry(0.09, 0.09, 0.95);
  arm.translate(0, 6.14, 0.42);
  parts.push(arm);
  // Diagonal brace strut under arm
  const brace = new THREE.BoxGeometry(0.055, 0.055, 0.62);
  brace.rotateX(-0.68);
  brace.translate(0, 5.88, 0.24);
  parts.push(brace);
  // Angled floodlight shroud housing
  const head = new THREE.BoxGeometry(0.46, 0.18, 0.34);
  head.rotateX(0.32);
  head.translate(0, 6.08, 0.9);
  parts.push(head);

  return normalizeAndMergeParts(parts);
}

/**
 * Step 3: Populates instanced multi-scale industrial & salt-yard props
 * (5 compound silhouettes = 108 props + 10 HDR amber beacon bulbs = 6 draw calls).
 * Every instance sits grounded at y = 0 and keeps all main lanes, spawns, ramps,
 * portals, targets, and the Poliqon firing lane (x in [-23, 18], z in [-21.5, -14.5]) clear.
 */
function createInstancedProps(
  textures: ProceduralTextureSet,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { instancedGroup: THREE.Group; instancedMaterialSpecs: InstancedMaterialEntry[] } {
  const instancedGroup = new THREE.Group();
  instancedGroup.name = 'instanced-world-props';
  const instancedMaterialSpecs: InstancedMaterialEntry[] = [];
  const rng = createSeededRng(7319);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const registerMat = (
    mat: THREE.MeshStandardMaterial,
    normalScale: number,
    roughnessMap: THREE.Texture | null,
    fallbackRoughness: number,
    envMapIntensity: number,
  ): THREE.MeshStandardMaterial => {
    mats.push(mat);
    instancedMaterialSpecs.push({
      material: mat,
      normalScale,
      roughnessMap,
      fallbackRoughness,
      envMapIntensity,
    });
    return mat;
  };

  // 1) Ribbed steel chemical drums — 24 instances
  const drumPlacements: ReadonlyArray<[number, number]> = [
    // North-west & north-east outer corners
    [-34.1, -24.0], [-33.3, -24.1], [-34.0, -23.1],
    [34.1, -24.0], [33.3, -24.1], [34.0, -23.1],
    // North wall clusters strictly north of Poliqon firing lane (z <= -23.9)
    [-19.6, -24.1], [-18.85, -24.05], [-18.1, -24.15],
    [19.2, -24.1], [20.0, -24.0],
    // Center outer flank corners (clear of rear perch ramps and spawns)
    [-34.1, -7.8], [-34.1, -6.9],
    [34.1, -7.8], [34.1, -6.9],
    // Center spawn bulkhead outer ends
    [-22.8, -6.2], [-22.8, 6.2],
    [22.8, -6.2], [22.8, 6.2],
    // South-west & south-east warehouse corners
    [-33.8, 23.8], [-33.0, 24.05], [-34.05, 22.95],
    [33.8, 23.8], [33.0, 24.05],
  ];
  const drumGeo = buildChemicalDrumGeometry();
  geos.push(drumGeo);
  const drumMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.normalMaps.rust ?? null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: textures.roughnessMaps.rust ?? null,
      roughness: 1.0,
      metalness: 0.48,
      envMapIntensity: 1.0,
    }),
    0.55,
    textures.roughnessMaps.rust ?? null,
    0.58,
    1.0,
  );
  const drumMesh = new THREE.InstancedMesh(drumGeo, drumMat, drumPlacements.length);
  drumMesh.name = 'instanced-chemical-drums';
  drumMesh.castShadow = true;
  drumMesh.receiveShadow = true;
  drumMesh.frustumCulled = false;

  const drumPalette = [0xb64e2e, 0x266b72, 0x454f56, 0x9b7e42];
  for (let i = 0; i < drumPlacements.length; i++) {
    const [x, z] = drumPlacements[i];
    const hScale = 0.92 + rng() * 0.22;
    const rScale = 0.94 + rng() * 0.14;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(rScale, hScale, rScale);
    dummy.updateMatrix();
    drumMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(drumPalette[i % drumPalette.length]);
    drumMesh.setColorAt(i, color);
  }
  drumMesh.instanceMatrix.needsUpdate = true;
  if (drumMesh.instanceColor) drumMesh.instanceColor.needsUpdate = true;
  instancedGroup.add(drumMesh);

  // 2) Crystalline low-poly salt boulders / drift piles — 32 instances
  const boulderPlacements: ReadonlyArray<[number, number]> = [
    // North perimeter wall west of north-salt-mound-3 (strictly z <= -22.8)
    [-31.0, -24.1], [-28.8, -23.7], [-26.4, -24.2], [-24.0, -23.5], [-21.6, -24.1],
    [-16.2, -23.9], [-14.2, -24.2], [-12.0, -23.5], [-9.6, -24.1], [-7.4, -23.7],
    // North perimeter wall east of north-salt-mound-3 (strictly z <= -22.8)
    [0.8, -24.1], [3.5, -23.6], [6.2, -24.2], [9.4, -23.8], [12.5, -24.1],
    [15.4, -23.6], [17.8, -24.2], [22.8, -23.7], [26.2, -24.1], [29.8, -23.8],
    // West North-yard outer wall edge (behind west perch)
    [-34.2, -21.8], [-34.1, -19.8], [-34.2, -17.6], [-34.1, -15.4], [-34.2, -13.2], [-34.0, -11.2],
    // East North-yard outer wall edge (behind east perch)
    [34.2, -21.8], [34.1, -19.8], [34.2, -17.6], [34.1, -15.4], [34.2, -13.2], [34.0, -11.2],
  ];
  const boulderGeo = buildSaltBoulderGeometry(9123);
  geos.push(boulderGeo);
  const boulderMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.maps.saltMound ?? null,
      normalMap: textures.normalMaps.saltMound ?? null,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures.roughnessMaps.saltMound ?? null,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.68,
    }),
    0.95,
    textures.roughnessMaps.saltMound ?? null,
    0.9,
    0.68,
  );
  const boulderMesh = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderPlacements.length);
  boulderMesh.name = 'instanced-salt-boulders';
  boulderMesh.castShadow = true;
  boulderMesh.receiveShadow = true;
  boulderMesh.frustumCulled = false;

  const boulderPalette = [0xf8f4ea, 0xe8e0cf, 0xf2ece0, 0xded6c4];
  for (let i = 0; i < boulderPlacements.length; i++) {
    const [x, z] = boulderPlacements[i];
    const s = 0.68 + rng() * 0.72;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.9 + rng() * 0.35), s * (0.75 + rng() * 0.45), s * (0.9 + rng() * 0.35));
    dummy.updateMatrix();
    boulderMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(boulderPalette[i % boulderPalette.length]);
    boulderMesh.setColorAt(i, color);
  }
  boulderMesh.instanceMatrix.needsUpdate = true;
  if (boulderMesh.instanceColor) boulderMesh.instanceColor.needsUpdate = true;
  instancedGroup.add(boulderMesh);

  // 3) Industrial steel bollards & stanchions — 24 instances
  const bollardPlacements: ReadonlyArray<[number, number]> = [
    // Center <-> North main portal
    [-3.25, -9.4], [3.25, -9.4], [-3.25, -10.6], [3.25, -10.6],
    // Center <-> South main portal
    [-2.8, 9.4], [2.8, 9.4], [-2.8, 10.6], [2.8, 10.6],
    // North <-> Center side portals
    [-20.2, -9.4], [-14.8, -9.4], [14.8, -9.4], [20.2, -9.4],
    // Center <-> South side portals
    [-20.2, 9.4], [-14.8, 9.4], [14.8, 9.4], [20.2, 9.4],
    // Center mezzanine ramp bases
    [-21.9, -2.0], [-21.9, 2.0], [21.9, -2.0], [21.9, 2.0],
    // Sniper perch rear ramp entries
    [-32.4, -8.3], [-28.6, -8.3], [28.6, -8.3], [32.4, -8.3],
  ];
  const bollardGeo = buildBollardGeometry();
  geos.push(bollardGeo);
  const bollardMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.normalMaps.steelDark ?? null,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: textures.roughnessMaps.steelDark ?? null,
      roughness: 1.0,
      metalness: 0.62,
      envMapIntensity: 1.15,
    }),
    0.45,
    textures.roughnessMaps.steelDark ?? null,
    0.48,
    1.15,
  );
  const bollardMesh = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardPlacements.length);
  bollardMesh.name = 'instanced-steel-bollards';
  bollardMesh.castShadow = true;
  bollardMesh.receiveShadow = true;
  bollardMesh.frustumCulled = false;

  for (let i = 0; i < bollardPlacements.length; i++) {
    const [x, z] = bollardPlacements[i];
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, (i % 4) * (Math.PI * 0.5), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(i % 2 === 0 ? 0xf2b632 : 0x454e54);
    bollardMesh.setColorAt(i, color);
  }
  bollardMesh.instanceMatrix.needsUpdate = true;
  if (bollardMesh.instanceColor) bollardMesh.instanceColor.needsUpdate = true;
  instancedGroup.add(bollardMesh);

  // 4) Supply crates / timber pallets — 18 instances tucked cleanly against walls
  const cratePlacements: ReadonlyArray<[number, number, number]> = [
    // South perimeter wall (z = 24.25, wall inner face at 25.0)
    [-28.5, 24.25, 0.04], [-26.9, 24.25, -0.06],
    [-12.1, 24.25, 0.03], [-10.5, 24.25, -0.05],
    [10.5, 24.25, 0.05], [12.1, 24.25, -0.04],
    [26.9, 24.25, 0.03], [28.5, 24.25, -0.05],
    // Center North divider interior face (z = -8.95)
    [-12.6, -8.95, 0.02], [-11.3, -8.95, -0.04],
    [11.3, -8.95, 0.04], [12.6, -8.95, -0.02],
    // Center South divider interior face (z = 8.95)
    [-29.2, 8.95, -0.03], [-27.6, 8.95, 0.04],
    [27.6, 8.95, -0.04], [29.2, 8.95, 0.03],
    // Warehouse side walls clear of shelves
    [-34.25, 14.5, Math.PI * 0.5], [34.25, 14.5, -Math.PI * 0.5],
  ];
  const crateGeo = buildSupplyCratePalletGeometry();
  geos.push(crateGeo);
  const crateMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.maps.wood ?? null,
      normalMap: textures.normalMaps.wood ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: textures.roughnessMaps.wood ?? null,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.65,
    }),
    0.9,
    textures.roughnessMaps.wood ?? null,
    0.84,
    0.65,
  );
  const crateMesh = new THREE.InstancedMesh(crateGeo, crateMat, cratePlacements.length);
  crateMesh.name = 'instanced-supply-crates';
  crateMesh.castShadow = true;
  crateMesh.receiveShadow = true;
  crateMesh.frustumCulled = false;

  const cratePalette = [0xf2ece2, 0xd8cbb6, 0xe8ddc8];
  for (let i = 0; i < cratePlacements.length; i++) {
    const [x, z, yaw] = cratePlacements[i];
    const s = 0.92 + rng() * 0.2;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(s, 0.92 + rng() * 0.24, s);
    dummy.updateMatrix();
    crateMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(cratePalette[i % cratePalette.length]);
    crateMesh.setColorAt(i, color);
  }
  crateMesh.instanceMatrix.needsUpdate = true;
  if (crateMesh.instanceColor) crateMesh.instanceColor.needsUpdate = true;
  instancedGroup.add(crateMesh);

  // 5) Tall industrial floodlight poles — 10 instances + 10 HDR glowing amber bulbs
  const polePlacements: ReadonlyArray<[number, number, number]> = [
    // North perimeter wall (facing +Z inward, strictly north of firing lane)
    [-22.0, -24.45, 0], [0.0, -24.45, 0], [22.0, -24.45, 0],
    // South perimeter wall (facing -Z inward)
    [-22.0, 24.45, Math.PI], [0.0, 24.45, Math.PI], [22.0, 24.45, Math.PI],
    // West perimeter wall (facing +X inward)
    [-34.45, -12.0, Math.PI * 0.5], [-34.45, 12.0, Math.PI * 0.5],
    // East perimeter wall (facing -X inward)
    [34.45, -12.0, -Math.PI * 0.5], [34.45, 12.0, -Math.PI * 0.5],
  ];
  const poleGeo = buildFloodlightPoleGeometry();
  geos.push(poleGeo);
  const poleMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.normalMaps.steelDark ?? null,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: textures.roughnessMaps.steelDark ?? null,
      roughness: 1.0,
      metalness: 0.72,
      envMapIntensity: 1.2,
    }),
    0.5,
    textures.roughnessMaps.steelDark ?? null,
    0.45,
    1.2,
  );
  const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, polePlacements.length);
  poleMesh.name = 'instanced-floodlight-poles';
  poleMesh.castShadow = true;
  poleMesh.receiveShadow = true;
  poleMesh.frustumCulled = false;

  const bulbGeo = new THREE.BoxGeometry(0.36, 0.08, 0.22);
  geos.push(bulbGeo);
  const bulbMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.52, 0.44),
    toneMapped: false,
  });
  mats.push(bulbMat);
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, polePlacements.length);
  bulbMesh.name = 'instanced-beacon-bulbs';
  bulbMesh.castShadow = false;
  bulbMesh.receiveShadow = false;
  bulbMesh.frustumCulled = false;

  const bulbOffset = new THREE.Vector3(0, 5.98, 0.92);
  const rotY = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < polePlacements.length; i++) {
    const [x, z, yaw] = polePlacements[i];
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(0x4c565e);
    poleMesh.setColorAt(i, color);

    rotY.copy(bulbOffset).applyAxisAngle(yAxis, yaw);
    dummy.position.set(x + rotY.x, rotY.y, z + rotY.z);
    dummy.rotation.set(0.32, yaw, 0, 'YXZ');
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bulbMesh.setMatrixAt(i, dummy.matrix);
  }
  poleMesh.instanceMatrix.needsUpdate = true;
  if (poleMesh.instanceColor) poleMesh.instanceColor.needsUpdate = true;
  bulbMesh.instanceMatrix.needsUpdate = true;

  instancedGroup.add(poleMesh);
  instancedGroup.add(bulbMesh);

  return { instancedGroup, instancedMaterialSpecs };
}

/**
 * Generates a 64x64 soft vertical linear-gradient dark AO texture (alpha 0.42
 * at v=0 wall base edge -> 0.0 at v=1 outer edge).
 */
function createContactAoTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas for contact AO texture');

  // CanvasTexture flipY=true maps canvas bottom (y=size) -> v=0 (wall base edge).
  const grad = ctx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0.0, 'rgba(8, 12, 14, 0.42)');
  grad.addColorStop(0.35, 'rgba(8, 12, 14, 0.22)');
  grad.addColorStop(0.7, 'rgba(8, 12, 14, 0.07)');
  grad.addColorStop(1.0, 'rgba(8, 12, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single merged contact-AO skirt mesh hugging base edges of perimeter
 * walls, interior divider walls, perches, mounds, barriers, crates, and shelves.
 */
function createContactAoSkirts(
  map: MapDefinition,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  texs: THREE.Texture[],
): THREE.Group {
  const aoGroup = new THREE.Group();
  aoGroup.name = 'contact-ao-group';

  const skirtDepth = 0.72;
  const skirtY = 0.014;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  // Push one horizontal quad where edge (x0,z0)->(x1,z1) is at v=0 (dark wall edge)
  // and extends outward along unit normal (nx, nz) by `skirtDepth` to v=1 (transparent).
  const pushSkirt = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nx: number,
    nz: number,
  ): void => {
    const ox0 = x0 + nx * skirtDepth;
    const oz0 = z0 + nz * skirtDepth;
    const ox1 = x1 + nx * skirtDepth;
    const oz1 = z1 + nz * skirtDepth;

    // Two upward-facing triangles
    const tris = [
      x0, skirtY, z0,
      ox0, skirtY, oz0,
      x1, skirtY, z1,

      x1, skirtY, z1,
      ox0, skirtY, oz0,
      ox1, skirtY, oz1,
    ];
    for (let i = 0; i < tris.length; i += 3) {
      positions.push(tris[i], tris[i + 1], tris[i + 2]);
      normals.push(0, 1, 0);
    }
    uvs.push(
      0, 0,
      0, 1,
      1, 0,

      1, 0,
      0, 1,
      1, 1,
    );
  };

  // Perimeter wall inner faces
  pushSkirt(map.minX, map.minZ, map.maxX, map.minZ, 0, 1);   // North
  pushSkirt(map.maxX, map.maxZ, map.minX, map.maxZ, 0, -1);  // South
  pushSkirt(map.minX, map.maxZ, map.minX, map.minZ, 1, 0);   // West
  pushSkirt(map.maxX, map.minZ, map.maxX, map.maxZ, -1, 0);  // East

  // Interior walls, perches, mounds, barriers, crates, pillars, conveyor, shelves
  for (const block of map.blocks) {
    if (block.tag === 'floor' || block.tag === 'ramp') continue;
    if (block.id.startsWith('wall-perimeter-')) continue;
    const bottomY = block.pos[1] - block.size[1] * 0.5;
    if (bottomY > 0.15) continue;
    if (block.size[1] < 0.8) continue;
    if (Math.min(block.size[0], block.size[2]) < 0.4) continue;

    const minX = block.pos[0] - block.size[0] * 0.5;
    const maxX = block.pos[0] + block.size[0] * 0.5;
    const minZ = block.pos[2] - block.size[2] * 0.5;
    const maxZ = block.pos[2] + block.size[2] * 0.5;

    // Extend slightly around corners so wall-end silhouettes stay continuous
    pushSkirt(minX, minZ, maxX, minZ, 0, -1);
    pushSkirt(maxX, maxZ, minX, maxZ, 0, 1);
    pushSkirt(minX, maxZ, minX, minZ, -1, 0);
    pushSkirt(maxX, minZ, maxX, maxZ, 1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  geos.push(geo);

  const aoTex = createContactAoTexture();
  texs.push(aoTex);

  const mat = new THREE.MeshBasicMaterial({
    map: aoTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  mats.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'contact-ao-skirts';
  mesh.renderOrder = 1;
  aoGroup.add(mesh);

  return aoGroup;
}

/**
 * Step 10: Creates 160 low-altitude wind-drifting sunlit salt-dust motes
 * skimming across the North Salt Yard, animated purely on the GPU via uTime.
 */
function createSaltYardDustParticles(
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { saltDust: THREE.Points; saltDustMat: THREE.ShaderMaterial } {
  const count = 160;
  const rng = createSeededRng(8841);

  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const speeds = new Float32Array(count);

  // North Salt Yard bounds: x in [-34, 34], y in [0.18, 2.55], z in [-24.5, -10.5]
  for (let i = 0; i < count; i++) {
    positions[i * 3] = -34 + rng() * 68;
    positions[i * 3 + 1] = 0.18 + rng() * 2.37;
    positions[i * 3 + 2] = -24.5 + rng() * 14.0;
    seeds[i] = rng();
    sizes[i] = 0.75 + rng() * 1.45;
    speeds[i] = 1.6 + rng() * 2.4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geo.computeBoundingSphere();
  geos.push(geo);

  const saltDustMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xfff6dc) },
      uTime: { value: 0 },
      uOpacity: { value: 0.44 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;
      attribute float aSpeed;

      uniform float uTime;

      varying float vAlpha;

      void main() {
        vec3 p = position;
        // Steady coastal breeze drifting +X across the North Salt Yard
        float spanX = 68.0;
        p.x = mod(p.x + 34.0 + uTime * aSpeed, spanX) - 34.0;
        p.z += sin(uTime * (0.42 + aSpeed * 0.12) + aSeed * 6.28318) * 0.9;
        p.z = clamp(p.z, -24.5, -10.5);
        p.y += sin(uTime * (0.85 + aSpeed * 0.18) + aSeed * 12.5663) * 0.28;

        // Smooth edge fade along yard boundaries and floor/height limits
        float edgeX = smoothstep(-34.0, -29.0, p.x) * smoothstep(34.0, 29.0, p.x);
        float edgeY = smoothstep(0.12, 0.45, p.y) * smoothstep(2.9, 2.1, p.y);
        float gust = 0.6 + 0.4 * sin(uTime * 0.65 + aSeed * 18.8495);
        vAlpha = edgeX * edgeY * gust;

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(aSize * (180.0 / max(1.0, -mvPosition.z)), 1.5, 9.5);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;

      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float radial = pow(1.0 - d * 2.0, 2.4);
        gl_FragColor = vec4(uColor, radial * vAlpha * uOpacity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  mats.push(saltDustMat);

  const saltDust = new THREE.Points(geo, saltDustMat);
  saltDust.name = 'north-yard-salt-dust';
  return { saltDust, saltDustMat };
}
