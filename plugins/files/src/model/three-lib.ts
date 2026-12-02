// three.js and the add-ons the 3D viewer uses. Packed by the build and only run the first time a
// 3D file is opened (`import load from "lazy:three"`, see src/lazy-libs.d.ts). Never import this
// file directly from the plugin: that would put three.js back into the startup code.
export * as THREE from "three";
export { OrbitControls } from "three/addons/controls/OrbitControls.js";
export { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export { FBXLoader } from "three/addons/loaders/FBXLoader.js";
export { OBJLoader } from "three/addons/loaders/OBJLoader.js";
export { MTLLoader } from "three/addons/loaders/MTLLoader.js";
export { STLLoader } from "three/addons/loaders/STLLoader.js";
export { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
export { TGALoader } from "three/addons/loaders/TGALoader.js";
export { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
