import { describe, expect, it } from "vitest";
import { type ViewRegistryLike, takeOverExtension } from "../src/svg/takeover";

/** Behaves like Obsidian's registry: registering an extension that's taken throws. */
function fakeRegistry(initial: Record<string, string>): ViewRegistryLike & { typeByExtension: Record<string, string> } {
  const typeByExtension = { ...initial };
  return {
    typeByExtension,
    registerExtensions(exts, type) {
      for (const e of exts) if (typeByExtension[e]) throw new Error(`${e} already registered`);
      for (const e of exts) typeByExtension[e] = type;
    },
    unregisterExtensions(exts) {
      for (const e of exts) delete typeByExtension[e];
    }
  };
}

describe("takeOverExtension", () => {
  it("moves .svg to our view and gives it back", () => {
    const reg = fakeRegistry({ svg: "image", png: "image" });
    const giveBack = takeOverExtension(reg, "svg", "image", "odd-svg");
    expect(reg.typeByExtension).toEqual({ svg: "odd-svg", png: "image" });
    giveBack!();
    expect(reg.typeByExtension).toEqual({ svg: "image", png: "image" });
  });

  it("leaves it alone when another plugin owns it", () => {
    const reg = fakeRegistry({ svg: "someone-else" });
    expect(takeOverExtension(reg, "svg", "image", "odd-svg")).toBeNull();
    expect(reg.typeByExtension.svg).toBe("someone-else");
  });

  it("doesn't give back what another plugin took meanwhile", () => {
    const reg = fakeRegistry({ svg: "image" });
    const giveBack = takeOverExtension(reg, "svg", "image", "odd-svg")!;
    reg.unregisterExtensions!(["svg"]);
    reg.registerExtensions!(["svg"], "someone-else");
    giveBack();
    expect(reg.typeByExtension.svg).toBe("someone-else");
  });

  it("does nothing without a readable registry", () => {
    expect(takeOverExtension(null, "svg", "image", "odd-svg")).toBeNull();
    expect(takeOverExtension({}, "svg", "image", "odd-svg")).toBeNull();
  });

  it("restores Obsidian's view if registering ours fails", () => {
    const reg = fakeRegistry({ svg: "image" });
    const original = reg.registerExtensions!;
    reg.registerExtensions = (exts, type) => {
      if (type === "odd-svg") throw new Error("nope");
      original(exts, type);
    };
    expect(takeOverExtension(reg, "svg", "image", "odd-svg")).toBeNull();
    expect(reg.typeByExtension.svg).toBe("image");
  });
});
