// Heavy libraries packed as text into main.js and only run the first time they're needed
// (see "lazyLibs" in this plugin's package.json and scripts/build-plugins.mjs).
// Only for the heavy, less common viewers of this plugin.

declare module "lazy:xlsx" {
  /** Runs SheetJS on the first call, then returns the same copy. */
  const load: () => typeof import("xlsx");
  export default load;
}

declare module "lazy:three" {
  /** Runs three.js and the 3D viewer's add-ons on the first call, then returns the same copy. */
  const load: () => typeof import("./model/three-lib");
  export default load;
}
