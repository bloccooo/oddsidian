// Groups and stacking order. A group is a tag shared by shapes that sit next to each other in the
// list; groups don't nest. Pure.
import { type Shape, newId } from "./model";

/** The ids of these shapes plus everything grouped with them. */
export function withGroups(shapes: Shape[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  const groups = new Set(shapes.filter((s) => wanted.has(s.id) && s.group).map((s) => s.group));
  return shapes.filter((s) => wanted.has(s.id) || (s.group && groups.has(s.group))).map((s) => s.id);
}

/** A group needs two shapes: drops the tag from any left alone. */
export function tidyGroups(shapes: Shape[]): Shape[] {
  const count = new Map<string, number>();
  for (const s of shapes) if (s.group) count.set(s.group, (count.get(s.group) ?? 0) + 1);
  return shapes.map((s) => (s.group && count.get(s.group)! < 2 ? { ...s, group: undefined } : s));
}

/** Makes the shapes one group, gathered where the topmost of them is. */
export function group(shapes: Shape[], ids: ReadonlySet<string>): Shape[] {
  const picked = shapes.filter((s) => ids.has(s.id));
  if (picked.length < 2) return shapes;
  const tag = newId();
  const rest = shapes.filter((s) => !ids.has(s.id));
  const top = shapes.lastIndexOf(picked[picked.length - 1]!);
  let at = shapes.slice(0, top).filter((s) => !ids.has(s.id)).length;
  // Don't land in the middle of another group.
  while (at > 0 && rest[at]?.group && rest[at]!.group === rest[at - 1]!.group) at++;
  rest.splice(at, 0, ...picked.map((s) => ({ ...s, group: tag })));
  return tidyGroups(rest);
}

/** Breaks up every group that has a selected shape. */
export function ungroup(shapes: Shape[], ids: ReadonlySet<string>): Shape[] {
  const members = new Set(withGroups(shapes, ids));
  return shapes.map((s) => (members.has(s.id) && s.group ? { ...s, group: undefined } : s));
}

/** Copies with new ids. Shapes copied together stay grouped, in a group of their own. */
export function copiesOf(shapes: Shape[]): Shape[] {
  const tags = new Map<string, string>();
  const copies = shapes.map((s) => {
    if (s.group && !tags.has(s.group)) tags.set(s.group, newId());
    return { ...s, id: newId(), ...(s.group ? { group: tags.get(s.group) } : {}) };
  });
  return tidyGroups(copies);
}

/** Moves the picked items one step up (+1) or down (-1), keeping their order among themselves. */
function shift<T>(items: T[], picked: (item: T) => boolean, step: 1 | -1): T[] {
  const out = items.slice();
  const indexes = out.map((_, i) => i);
  if (step === 1) indexes.reverse();
  for (const i of indexes) {
    const j = i + step;
    if (j < 0 || j >= out.length || !picked(out[i]!) || picked(out[j]!)) continue;
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Each group as one block, other shapes on their own. */
export function blocksOf(shapes: Shape[]): Shape[][] {
  const blocks: Shape[][] = [];
  for (const s of shapes) {
    const last = blocks[blocks.length - 1];
    if (last && s.group && last[0]!.group === s.group) last.push(s);
    else blocks.push([s]);
  }
  return blocks;
}

/** Bring forward / send backward. Groups move as one; part of a group moves inside it. */
export function reorder(shapes: Shape[], ids: ReadonlySet<string>, step: 1 | -1): Shape[] {
  const picked = (s: Shape) => ids.has(s.id);
  const blocks = blocksOf(shapes);
  const touched = blocks.filter((b) => b.some(picked));
  const only = touched.length === 1 ? touched[0]! : null;
  if (only && !only.every(picked)) {
    return blocks.flatMap((b) => (b === only ? shift(b, picked, step) : b));
  }
  return shift(blocks, (b) => b.some(picked), step).flat();
}

/** Puts the shapes `ids` right above or below the shapes `targets` (dragging in the list). */
export function moveNextTo(
  shapes: Shape[],
  ids: ReadonlySet<string>,
  targets: ReadonlySet<string>,
  above: boolean
): Shape[] {
  if ([...targets].some((id) => ids.has(id))) return shapes;
  const moved = shapes.filter((s) => ids.has(s.id));
  const rest = shapes.filter((s) => !ids.has(s.id));
  const found = rest.flatMap((s, i) => (targets.has(s.id) ? [i] : []));
  if (!moved.length || !found.length) return shapes;
  rest.splice(above ? found[found.length - 1]! + 1 : found[0]!, 0, ...moved);
  return rest;
}
