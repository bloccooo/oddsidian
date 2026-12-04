/**
 * The Obsidian version the whole Odd suite is tested with. The team stays on it
 * (automatic updates off) so private APIs the plugins rely on don't change under us.
 * Bump it after testing every plugin on a newer Obsidian; `pnpm lint` then lists what else to
 * update (README, every manifest's minAppVersion, the types in pnpm-workspace.yaml).
 */
export const TESTED_OBSIDIAN_VERSION = "1.15.1";
