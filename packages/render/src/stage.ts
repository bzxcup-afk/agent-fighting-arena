import {
  AbstractMesh, Color3, Color4, DirectionalLight, FreeCamera, HemisphericLight, ImageProcessingConfiguration, MeshBuilder, ShadowGenerator, StandardMaterial, Vector3,
  type AssetContainer, type Mesh, type Scene,
} from '@babylonjs/core';
import { RULES } from '@arena/sim';
import { createAmbient, type AmbientConfig } from './ambient';
import type { V3 } from './arc';
import { CAMERA } from './camera';
import { isGroundMesh } from './dynamic-light';
import { createStudioEnvironment } from './environment';
import { currentLook } from './look';
import { createPost } from './post';

export function createStage(scene: Scene, opts: { shadows: boolean; post?: boolean; scenery?: AssetContainer; ambient?: AmbientConfig | null }): { camera: FreeCamera; shadow: ShadowGenerator | null; grounds: AbstractMesh[] } {
  const look = currentLook();
  scene.clearColor = new Color4(0.06, 0.07, 0.1, 1);
  const half = RULES.stageHalf / 1000;

  const camera = new FreeCamera('cam', new Vector3(0, CAMERA.height, CAMERA.minDist), scene);
  camera.fov = CAMERA.fov;
  camera.minZ = 0.1;
  camera.setTarget(new Vector3(0, CAMERA.lookY, 0));
  scene.activeCamera = camera;

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0.3), scene);
  hemi.intensity = look.hemi;
  hemi.groundColor = new Color3(0.15, 0.15, 0.2);
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, -0.6), scene);
  sun.position = new Vector3(4, 10, 8);
  sun.intensity = look.sun;

  // 轮廓光：从角色背后左右两侧照向镜头，勾出剪影边缘；不投影
  const rim = (name: string, x: number, c: Color3) => {
    const l = new DirectionalLight(name, new Vector3(x, -0.35, 1), scene);
    l.intensity = look.rim;
    l.diffuse = c;
    l.specular = c;
  };
  rim('rimL', 0.7, new Color3(0.65, 0.8, 1));
  rim('rimR', -0.7, new Color3(1, 0.82, 0.62));

  const ipc = scene.imageProcessingConfiguration;
  ipc.exposure = look.exposure;
  ipc.contrast = look.contrast;
  ipc.toneMappingEnabled = look.toneMapping;
  if (look.toneMapping) ipc.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  if (look.environment > 0) createStudioEnvironment(scene, look.environment);

  const grounds: AbstractMesh[] = [];
  if (opts.scenery) {
    opts.scenery.addAllToScene();
    for (const mesh of opts.scenery.meshes) {
      mesh.receiveShadows = true;
      mesh.computeWorldMatrix(true);
      const bb = mesh.getBoundingInfo().boundingBox;
      const min: V3 = [bb.minimumWorld.x, bb.minimumWorld.y, bb.minimumWorld.z];
      const max: V3 = [bb.maximumWorld.x, bb.maximumWorld.y, bb.maximumWorld.z];
      if (isGroundMesh(min, max)) grounds.push(mesh);
    }
  } else {
    grounds.push(createPracticeFloor(scene, half));
  }
  const shadow = opts.shadows ? new ShadowGenerator(1024, sun) : null;
  if (shadow) shadow.useBlurExponentialShadowMap = true;
  if (opts.ambient) createAmbient(scene, opts.ambient);
  if (opts.post ?? opts.shadows) createPost(scene, camera, look);
  return { camera, shadow, grounds };
}

function createPracticeFloor(scene: Scene, half: number): Mesh {
  const floorMat = new StandardMaterial('floorMat', scene);
  floorMat.diffuseColor = new Color3(0.22, 0.23, 0.27);
  floorMat.specularColor = new Color3(0.05, 0.05, 0.05);
  const floor = MeshBuilder.CreateGround('floor', { width: half * 2 + 6, height: 6 }, scene);
  floor.material = floorMat;
  floor.receiveShadows = true;

  const wallMat = new StandardMaterial('wallMat', scene);
  wallMat.diffuseColor = new Color3(0.35, 0.3, 0.25);
  wallMat.alpha = 0.6;
  for (const s of [-1, 1]) {
    const wall = MeshBuilder.CreateBox(`wall${s}`, { width: 0.1, height: 3, depth: 2 }, scene);
    wall.position.set(s * (half + 0.05), 1.5, 0);
    wall.material = wallMat;
  }
  return floor;
}
