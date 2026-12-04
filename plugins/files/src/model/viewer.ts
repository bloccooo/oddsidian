// The 3D scene: renderer, lights, orbit camera, animation. three.js runs the first time a viewer
// is made. Renders only when something changes (or while an animation plays), to spare batteries.
import { threeLib } from "./lib";
import type {
  AnimationClip,
  AnimationMixer,
  Material,
  Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
  Timer,
  WebGLRenderer
} from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cameraDistance } from "./formats";

export interface ModelStats {
  meshes: number;
  vertices: number;
  triangles: number;
  animations: number;
}

export class ModelViewer {
  private readonly lib = threeLib();
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly environment: Texture;
  private readonly resize: ResizeObserver;
  private readonly timer: Timer;
  private model: Object3D | null = null;
  private helpers: Object3D[] = [];
  private mixer: AnimationMixer | null = null;
  private playing = false;
  private frame = 0;

  /** Throws when the device has no WebGL. */
  constructor(private readonly parent: HTMLElement) {
    const { THREE, OrbitControls, RoomEnvironment } = this.lib;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.domElement.addClass("odd-model-canvas");
    parent.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.environment;
    // Older material types (FBX, OBJ, Collada) ignore the environment: plain lights for them.
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(1, 2, 1.5);
    this.scene.add(sun);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.requestRender());
    this.timer = new THREE.Timer();

    this.resize = new ResizeObserver(() => this.fitCanvas());
    this.resize.observe(parent);
    this.fitCanvas();
  }

  /** Shows a model (replacing the previous one), framed, with its first animation playing. */
  show(model: Object3D, animations: AnimationClip[]): ModelStats {
    const { THREE } = this.lib;
    this.clear();
    this.model = model;
    this.scene.add(model);

    const box = new THREE.Box3().setFromObject(model);
    if (!box.isEmpty()) {
      const radius = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
      const size = box.getSize(new THREE.Vector3());
      const grid = new THREE.GridHelper(Math.max(size.x, size.z) * 2 || radius * 2, 20, 0x888888, 0x888888);
      for (const m of [grid.material].flat()) Object.assign(m, { transparent: true, opacity: 0.25 });
      grid.position.set(box.getCenter(new THREE.Vector3()).x, box.min.y, box.getCenter(new THREE.Vector3()).z);
      this.helpers.push(grid);
      this.scene.add(grid);
    }
    this.resetView();

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.clipAction(animations[0]!).play();
      this.setPlaying(true);
    }
    return { ...countMeshes(model), animations: animations.length };
  }

  /** Back to the starting angle: the whole model in view, seen from the front-right, a bit above. */
  resetView() {
    const { THREE } = this.lib;
    if (!this.model) return;
    const box = new THREE.Box3().setFromObject(this.model);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = sphere.radius || 1;
    const distance = cameraDistance(radius, this.camera.fov, this.camera.aspect);
    const direction = new THREE.Vector3(0.6, 0.45, 1).normalize();
    this.camera.near = radius / 100;
    this.camera.far = radius * 100;
    this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(sphere.center);
    this.controls.minDistance = radius / 50;
    this.controls.maxDistance = radius * 20;
    this.controls.update();
    this.requestRender();
  }

  get hasAnimation(): boolean {
    return this.mixer !== null;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  setPlaying(play: boolean) {
    if (!this.mixer) return;
    this.playing = play;
    if (play) {
      this.timer.reset();
      this.renderer.setAnimationLoop((time) => {
        this.timer.update(time);
        this.mixer?.update(this.timer.getDelta());
        this.renderer.render(this.scene, this.camera);
      });
    } else {
      this.renderer.setAnimationLoop(null);
      this.requestRender();
    }
  }

  /** Removes the model and frees its memory (the viewer stays usable). */
  clear() {
    this.renderer.setAnimationLoop(null);
    this.playing = false;
    this.mixer?.stopAllAction();
    this.mixer = null;
    for (const h of this.helpers) {
      this.scene.remove(h);
      disposeObject(h);
    }
    this.helpers = [];
    if (this.model) {
      this.scene.remove(this.model);
      disposeObject(this.model);
      this.model = null;
    }
    this.requestRender();
  }

  /** Frees everything, including the WebGL context (browsers allow only a few at once). */
  dispose() {
    this.clear();
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private requestRender() {
    if (this.playing || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  private fitCanvas() {
    const width = this.parent.clientWidth;
    const height = this.parent.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }
}

function countMeshes(root: Object3D): Omit<ModelStats, "animations"> {
  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  root.traverse((o) => {
    const mesh = o as Partial<{ isMesh: boolean; geometry: import("three").BufferGeometry }>;
    if (!mesh.isMesh || !mesh.geometry) return;
    meshes++;
    const g = mesh.geometry;
    vertices += g.getAttribute("position")?.count ?? 0;
    triangles += Math.floor((g.index ? g.index.count : (g.getAttribute("position")?.count ?? 0)) / 3);
  });
  return { meshes, vertices, triangles };
}

/** Frees geometries, materials and textures of a model (three.js doesn't do it on its own). */
function disposeObject(root: Object3D) {
  root.traverse((o) => {
    const node = o as Partial<{ geometry: { dispose(): void }; material: Material | Material[] }>;
    node.geometry?.dispose();
    for (const material of [node.material ?? []].flat()) {
      for (const value of Object.values(material)) {
        if (value && typeof value === "object" && (value as Texture).isTexture) (value as Texture).dispose();
      }
      material.dispose();
    }
  });
}
