// three.js and its add-ons, run the first time a 3D file is shown (see src/lazy-libs.d.ts).
import load from "lazy:three";
import { startLibrary } from "../problems";

export const threeLib = () => startLibrary(load, "3D viewer");
