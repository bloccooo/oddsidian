import { describe, expect, it } from "vitest";
import {
  compareVersions,
  listedPluginIds,
  parseLockfile,
  parseRegistry,
  parseReleaseTag,
  registryFromTags,
  retiredReason,
  serializeLockfile
} from "./index";

describe("lockfile", () => {
  it("parses and serialises stably", () => {
    const lock = parseLockfile('{"tables":"0.9.2","git-sync":"1.4.0"}');
    expect(serializeLockfile(lock)).toBe('{\n  "git-sync": "1.4.0",\n  "tables": "0.9.2"\n}\n');
  });
  it("rejects bad versions and ids", () => {
    expect(() => parseLockfile('{"git-sync":"latest"}')).toThrow(/Invalid version/);
    expect(() => parseLockfile('{"../evil":"1.0.0"}')).toThrow(/Invalid plugin id/);
    expect(() => parseLockfile("[]")).toThrow();
  });
});

describe("release tags", () => {
  it("round-trips ids containing dashes", () => {
    expect(parseReleaseTag("git-sync-1.2.3")).toEqual({ id: "git-sync", version: "1.2.3" });
    expect(parseReleaseTag("git-sync-v1")).toBeNull();
  });
});

describe("registry.json", () => {
  it("is built from tags and read back, ignoring the registry tag and junk", () => {
    const reg = registryFromTags(["odd-a-0.1.0", "odd-a-0.10.0", "odd-b-1.0.0", "registry", "v1"]);
    expect(reg.plugins["odd-a"]).toEqual({ id: "odd-a", versions: ["0.10.0", "0.1.0"], latest: "0.10.0" });
    expect(parseRegistry(JSON.parse(JSON.stringify(reg)))).toEqual(reg);
    expect(
      parseRegistry({ plugins: { "odd-a": { versions: ["0.1.0", "nope", 3], latest: "9.9.9" }, x: null } })
    ).toEqual({ plugins: { "odd-a": { id: "odd-a", versions: ["0.1.0"], latest: "0.1.0" } } });
    expect(() => parseRegistry("<html>")).toThrow(/Not a plugin registry/);
  });
});

describe("compareVersions", () => {
  it("compares numerically", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.1.0", "0.2.0")).toBeLessThan(0);
  });
});

describe("retired plugins", () => {
  it("hides retired plugins nobody here has", () => {
    expect(listedPluginIds([], ["odd-xlsx", "odd-table"], [])).toEqual(["odd-table"]);
  });

  it("lists retired plugins that are still pinned or installed", () => {
    expect(listedPluginIds(["odd-xlsx"], ["odd-table"], [])).toEqual(["odd-table", "odd-xlsx"]);
    expect(listedPluginIds([], [], ["odd-xlsx"])).toEqual(["odd-xlsx"]);
  });

  it("knows why a plugin was retired", () => {
    expect(retiredReason("odd-xlsx")).toMatch(/Odd Files/);
    expect(retiredReason("odd-file-views")).toMatch(/Odd Files/);
    expect(retiredReason("odd-file-info")).toMatch(/Odd Files/);
    expect(retiredReason("odd-agent")).toMatch(/stopped/);
    expect(retiredReason("odd-table")).toBeUndefined();
    expect(retiredReason("constructor")).toBeUndefined();
  });
});
