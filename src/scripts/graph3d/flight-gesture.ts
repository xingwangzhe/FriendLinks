import type { GraphNode } from "../../../types/graph";

/** Press and release must agree. A click alone may be a relock or a synthetic touch click. */
export function flightGesture(
  canvas: HTMLCanvasElement,
  pick: (event: PointerEvent, locked: boolean) => GraphNode | null,
  turn: (dx: number, dy: number) => void,
  activate: (node: GraphNode) => void,
  relock: () => void,
) {
  let press: {
    id: number;
    locked: boolean;
    touch: boolean;
    x: number;
    y: number;
    distance: number;
    start: number;
    node: GraphNode | null;
    released: boolean;
  } | null = null;
  const cancel = () => {
    press = null;
  };

  function down(e: PointerEvent) {
    cancel();
    const lock = document.pointerLockElement;
    if (e.button !== 0 || !e.isPrimary || (lock && lock !== canvas)) return;
    const locked = lock === canvas;
    press = {
      id: e.pointerId,
      locked,
      touch: e.pointerType === "touch",
      x: e.clientX,
      y: e.clientY,
      distance: 0,
      start: e.timeStamp,
      node: pick(e, locked),
      released: false,
    };
  }

  function move(e: PointerEvent) {
    if (!press || press.released || press.id !== e.pointerId) return;
    const dx = press.locked ? e.movementX : e.clientX - press.x;
    const dy = press.locked ? e.movementY : e.clientY - press.y;
    press.x = e.clientX;
    press.y = e.clientY;
    press.distance += Math.hypot(dx, dy);
    if (press.touch && !press.locked && press.distance > 9) turn(dx, dy);
  }

  function up(e: PointerEvent) {
    if (!press || press.id !== e.pointerId || e.button !== 0 || !e.isPrimary) return cancel();
    if (
      e.timeStamp - press.start > 500 ||
      press.distance + Math.hypot(e.clientX - press.x, e.clientY - press.y) > (press.touch ? 9 : 5) ||
      (document.pointerLockElement ?? null) !== (press.locked ? canvas : null) ||
      pick(e, press.locked) !== press.node
    )
      return cancel();
    press.released = true;
  }

  function click(e: MouseEvent) {
    const selected = press;
    cancel();
    if (
      !selected?.released ||
      e.button !== 0 ||
      e.defaultPrevented ||
      (document.pointerLockElement ?? null) !== (selected.locked ? canvas : null)
    )
      return;
    if (selected.node) activate(selected.node);
    else if (!selected.locked && !selected.touch) relock();
  }

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("click", click);
  return () => {
    cancel();
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", cancel);
    canvas.removeEventListener("click", click);
  };
}

/** Never let a graph entry supply a script, local file or credential-bearing URL. */
export function siteUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}
