import { expect, test } from "bun:test";
import type { GraphNode } from "../../../types/graph";
import { flightGesture, siteUrl } from "./flight-gesture";

test("flight sites only accept absolute HTTP(S) URLs without credentials", () => {
  for (const invalid of [
    "javascript:alert(1)",
    "data:text/html,foo",
    "file:///etc",
    "https://a:b@evil.com",
    "/foo",
    null,
  ]) {
    expect(siteUrl(invalid)).toBeNull();
  }
  expect(siteUrl("https://example.org")).toBe("https://example.org/");
  expect(siteUrl("http://example.org/blog#top")).toBe("http://example.org/blog#top");
});

test("flight uses stable reticle or direct taps; drags, long presses and lock changes never open", () => {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const doc: { pointerLockElement: HTMLCanvasElement | null } = { pointerLockElement: canvas };
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  const node = { id: "sample" } as GraphNode;
  let turns = 0,
    opens = 0,
    locks = 0;
  const stop = flightGesture(
    canvas,
    (e, locked) => (locked || e.clientX === 50 ? node : null),
    () => turns++,
    () => opens++,
    () => locks++,
  );
  function fire(type: string, overrides: Record<string, unknown> = {}) {
    const e = new Event(type);
    const fields = {
      button: 0,
      pointerId: 1,
      isPrimary: true,
      pointerType: "mouse",
      movementX: 0,
      movementY: 0,
      clientX: 0,
      clientY: 0,
      timeStamp: 1,
      ...overrides,
    };
    for (const [key, value] of Object.entries(fields)) Object.defineProperty(e, key, { value });
    canvas.dispatchEvent(e);
  }
  const tap = (fields = {}) => {
    for (const event of ["pointerdown", "pointerup", "click"]) fire(event, fields);
  };
  try {
    tap();
    expect(opens).toBe(1);
    fire("pointerdown");
    fire("pointermove", { movementX: 7 });
    fire("pointerup");
    fire("click");
    fire("pointerdown");
    doc.pointerLockElement = null;
    fire("pointerup");
    fire("click");
    expect(opens).toBe(1);
    expect(locks).toBe(0);
    tap();
    expect(locks).toBe(1);
    Reflect.deleteProperty(doc, "pointerLockElement"); // e.g. iOS Safari without the Pointer Lock API
    const touch = { clientX: 50, pointerType: "touch" };
    tap(touch);
    expect(opens).toBe(2);
    for (const [event, extra] of [
      ["pointercancel", {}],
      ["pointerdown", { isPrimary: false, pointerId: 2 }],
      ["pointermove", { clientX: 90 }],
      ["pointerup", { timeStamp: 900 }],
      ["pointerup", { clientX: 51 }],
    ] as const) {
      fire("pointerdown", touch);
      fire(event, { ...touch, ...extra });
      if (event !== "pointerup") fire("pointerup", touch);
      fire("click", touch);
    }
    expect(turns).toBeGreaterThan(0);
    expect(opens).toBe(2);
    expect(locks).toBe(1);
    stop();
    tap(touch);
    expect(opens).toBe(2);
  } finally {
    stop();
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
