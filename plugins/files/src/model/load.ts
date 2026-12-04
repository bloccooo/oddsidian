// Turning a 3D file's bytes into a three.js scene. three.js runs the first time this is called.
import { threeLib } from "./lib";
import type { AnimationClip, LoadingManager, Object3D } from "three";
import { LFS_PLACEHOLDER, PlainError, isLfsPointer } from "../problems";
import { VAULT_URL, findResource, mtlLibraries, vaultBase } from "./formats";

export interface LoadedModel {
  object: Object3D;
  animations: AnimationClip[];
}

/** The model file plus how to reach the vault, for the textures and files it refers to. */
export interface ModelSource {
  extension: string;
  /** Vault folder of the model ("" for the root). */
  folder: string;
  data: ArrayBuffer;
  exists(path: string): boolean;
  readText(path: string): Promise<string>;
  /** A URL the app can load (Obsidian's resource URL for a vault file). */
  url(path: string): string;
}

export async function loadModel(src: ModelSource): Promise<LoadedModel> {
  if (isLfsPointer(src.data)) {
    throw new PlainError(LFS_PLACEHOLDER);
  }
  const lib = threeLib();
  const { THREE } = lib;
  const manager = vaultManager(src);
  const base = vaultBase(src.folder);
  const text = () => new TextDecoder().decode(src.data);

  switch (src.extension) {
    case "glb":
    case "gltf": {
      const loader = new lib.GLTFLoader(manager).setMeshoptDecoder(lib.MeshoptDecoder);
      try {
        const gltf = await loader.parseAsync(src.data, base);
        return { object: gltf.scene, animations: gltf.animations };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (/DRACOLoader|KTX2Loader/.test(message)) {
          throw new PlainError(
            "This 3D file is saved with a compression the viewer can't open yet (Draco or KTX2). Export it again without it.",
            { cause: e }
          );
        }
        throw e;
      }
    }
    case "fbx": {
      const object = new lib.FBXLoader(manager).parse(src.data, base);
      return { object, animations: object.animations };
    }
    case "obj": {
      const obj = text();
      const loader = new lib.OBJLoader(manager);
      for (const name of mtlLibraries(obj)) {
        const path = findResource(src.folder, name, src.exists);
        if (!path) continue;
        const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        const materials = new lib.MTLLoader(manager).parse(await src.readText(path), vaultBase(folder));
        materials.preload();
        loader.setMaterials(materials);
      }
      return { object: loader.parse(obj), animations: [] };
    }
    case "stl": {
      const geometry = new lib.STLLoader(manager).parse(src.data);
      if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: geometry.hasAttribute("color") ? 0xffffff : 0xb4b4b4,
        vertexColors: geometry.hasAttribute("color"),
        roughness: 0.6,
        metalness: 0.1
      });
      const mesh = new THREE.Mesh(geometry, material);
      // STL files are usually Z-up (3D printing); three.js is Y-up.
      mesh.rotation.x = -Math.PI / 2;
      return { object: mesh, animations: [] };
    }
    case "dae": {
      const collada = new lib.ColladaLoader(manager).parse(text(), base);
      if (!collada) throw new PlainError("This isn't a valid Collada (.dae) file. Try exporting it again.");
      return { object: collada.scene, animations: collada.scene.animations };
    }
    default:
      throw new PlainError(`.${src.extension} files aren't supported. Export the model as .glb instead.`);
  }
}

/** Loaders ask for "odd-vault:/folder/texture.png": point them at the real vault file. */
function vaultManager(src: ModelSource): LoadingManager {
  const lib = threeLib();
  const manager = new lib.THREE.LoadingManager();
  const base = vaultBase(src.folder);
  manager.setURLModifier((url) => {
    if (!url.startsWith(VAULT_URL)) return url;
    const path = url.startsWith(base)
      ? findResource(src.folder, url.slice(base.length), src.exists)
      : findResource("", url.slice(VAULT_URL.length), src.exists);
    // Not found: leave the URL as is; that texture fails to load and the model shows without it.
    return path ? src.url(path) : url;
  });
  manager.addHandler(/\.tga$/i, new lib.TGALoader(manager));
  return manager;
}
