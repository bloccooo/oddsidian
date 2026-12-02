import { describe, expect, it } from "vitest";
import { cameraDistance, findResource, joinPath, mtlLibraries, vaultBase } from "../src/model/formats";
import { type ModelSource, loadModel } from "../src/model/load";

const files = new Set([
  "Art/Props/chair.obj",
  "Art/Props/chair.mtl",
  "Art/Props/wood.png",
  "Art/Props/textures/metal.tga"
]);
const exists = (p: string) => files.has(p);

describe("finding the files a model refers to", () => {
  it("joins paths and refuses to leave the vault", () => {
    expect(joinPath("Art/Props", "../Shared/./x.png")).toBe("Art/Shared/x.png");
    expect(joinPath("", "x.png")).toBe("x.png");
    expect(joinPath("Art", "../../x.png")).toBeNull();
  });

  it("finds relative, encoded, backslashed and absolute references", () => {
    expect(findResource("Art/Props", "wood.png", exists)).toBe("Art/Props/wood.png");
    expect(findResource("Art/Props", "./wood%2Epng", exists)).toBe("Art/Props/wood.png");
    expect(findResource("Art/Props", "C:\\Users\\artist\\Desktop\\wood.png", exists)).toBe("Art/Props/wood.png");
    expect(findResource("Art/Props", "/home/artist/metal.tga", exists)).toBe("Art/Props/textures/metal.tga");
    expect(findResource("Art/Props", "missing.png", exists)).toBeNull();
  });

  it("builds the loaders' base URL", () => {
    expect(vaultBase("")).toBe("odd-vault:/");
    expect(vaultBase("Art/Props")).toBe("odd-vault:/Art/Props/");
  });

  it("reads OBJ material libraries", () => {
    expect(mtlLibraries("# x\nmtllib my chair.mtl\r\nv 0 0 0\n  mtllib other.mtl")).toEqual([
      "my chair.mtl",
      "other.mtl"
    ]);
  });

  it("puts the camera far enough to see the whole model", () => {
    const d = cameraDistance(1, 45, 1);
    expect(d).toBeGreaterThan(2.6);
    expect(d).toBeLessThan(3.2);
    expect(cameraDistance(1, 45, 0.5)).toBeGreaterThan(d); // narrow tab: further away
  });
});

function source(extension: string, data: string | ArrayBuffer): ModelSource {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data).buffer : data;
  return {
    extension,
    folder: "Art/Props",
    data: bytes as ArrayBuffer,
    exists: () => false,
    readText: () => Promise.reject(new Error("no files")),
    url: (p) => p
  };
}

describe("loading models", () => {
  it("reads an OBJ", async () => {
    const obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\nf 1 3 4\n";
    const { object, animations } = await loadModel(source("obj", obj));
    let triangles = 0;
    object.traverse((o) => {
      const g = (o as { geometry?: { getAttribute(n: string): { count: number } } }).geometry;
      if (g) triangles += g.getAttribute("position").count / 3;
    });
    expect(triangles).toBe(2);
    expect(animations).toEqual([]);
  });

  it("reads an ASCII STL and turns it Y-up", async () => {
    const stl = `solid t
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 0 1 0
 endloop
endfacet
endsolid t`;
    const { object } = await loadModel(source("stl", stl));
    expect(object.rotation.x).toBeCloseTo(-Math.PI / 2);
  });

  it("spots Git LFS placeholders", async () => {
    const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n";
    await expect(loadModel(source("fbx", pointer))).rejects.toThrow(/placeholder/);
  });

  it("says when a file type isn't supported", async () => {
    await expect(loadModel(source("blend", ""))).rejects.toThrow(/aren't supported/);
  });
});
