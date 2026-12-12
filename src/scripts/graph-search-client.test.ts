import { expect, test } from "bun:test";
import { createGraphSearchIndex } from "./graph-search";
import { openGraphSearch } from "./graph-search-client";

const nodes = Array.from({ length: 512 }, (_, i) => ({
  id: "id" + i,
  name: "星空博客 " + i,
  url: "https://blog-" + i + ".example",
  desc: "前端与宇宙",
  renderOnly: () => i,
}));
nodes.push({ ...nodes[0], name: "duplicate" }, { ...nodes[0], id: "" });

test("module worker indexes only searchable fields, preserves ranking and can be disposed", async () => {
  const controller = new AbortController();
  const Original = globalThis.Worker;
  let deliveries = 0;
  class Observed extends Original {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      this.addEventListener("message", () => {
        deliveries++;
      });
    }
  }
  try {
    globalThis.Worker = Observed;
    const [reference, client] = await Promise.all([
      createGraphSearchIndex(nodes),
      openGraphSearch(nodes, controller.signal),
    ]);
    expect(client.documents).toBe(512);
    const queries = ["星空", "前端", "宇宙", "blog-111.example", "id511", "星空 博客", "missing"];
    expect(await Promise.all(queries.map((q) => client.find(q)))).toEqual(
      await Promise.all(queries.map((q) => reference.find(q))),
    );
    expect(deliveries).toBe(queries.length + 1);
    const inFlight = client.find("博客");
    controller.abort();
    await expect(inFlight).rejects.toMatchObject({ name: "AbortError" });
    await expect(client.find("博客")).rejects.toMatchObject({ name: "AbortError" });
  } finally {
    controller.abort();
    globalThis.Worker = Original;
  }
});
test("abort during worker startup releases the pending index without cooperative retry", async () => {
  const controller = new AbortController();
  const index = openGraphSearch(nodes, controller.signal);
  controller.abort();
  await expect(index).rejects.toMatchObject({ name: "AbortError" });
});
test("blocked worker falls back to the same local search engine", async () => {
  const Original = globalThis.Worker;
  const controller = new AbortController();
  try {
    globalThis.Worker = new Proxy(Original, {
      construct() {
        throw new Error("blocked");
      },
    });
    const index = await openGraphSearch(nodes, controller.signal);
    expect(index.documents).toBe(512);
    expect((await index.find("宇宙")).length).toBe(12);
  } finally {
    controller.abort();
    globalThis.Worker = Original;
  }
});
