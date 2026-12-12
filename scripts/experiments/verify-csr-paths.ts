/** Explicit read-only check: bun scripts/experiments/verify-csr-paths.ts
 * Loads every verified record, checks every adjacency row, then compares a
 * deterministic sample of point-to-point queries. Never starts an Astro build.
 */
import assert from "node:assert/strict";
import { createCsrPathfinder, findShortestPath } from "../../src/scripts/graph3d/pathfinder";
import { buildTopology } from "../../src/utils/graph-topology";
import { loadSiteCollection } from "../../src/utils/site-collection";

const sites = await loadSiteCollection("links", Infinity, undefined, null);
const { nodes, links, csrOffsets, csrAdj, directed, adjacency } = buildTopology(sites);
const index = new Map(nodes.map(({ id }, i) => [id, i]));
assert(nodes.length > 0);
assert.equal(index.size, nodes.length);
assert.equal(csrOffsets.length, nodes.length + 1);
assert.equal(csrOffsets[0], 0);
assert.equal(csrOffsets.at(-1), csrAdj.length);
assert.equal(csrAdj.length, links.length * 2);
const rows = new Map(nodes.map(({ id }) => [id, new Set<string>()]));
for (const { source, target, symbol } of links) {
  assert(directed.get(source)?.has(target));
  assert.equal(!symbol, !!directed.get(target)?.has(source));
  rows.get(source)!.add(target);
  rows.get(target)!.add(source);
}
for (const [source, targets] of directed) for (const target of targets) assert(rows.get(source)!.has(target));
nodes.forEach(({ id }, i) => {
  const ids = [...rows.get(id)!];
  assert.deepEqual([...adjacency.get(id)!], ids);
  assert.deepEqual(
    csrAdj.slice(csrOffsets[i], csrOffsets[i + 1]).map((j) => nodes[j].id),
    ids,
  );
});
const search = createCsrPathfinder(nodes, index, csrOffsets, csrAdj);
let reachable = 0;
for (const fixed of [false, true])
  for (let i = 0; i < 32; i++) {
    const from = nodes[(fixed ? 1 : i * 1877 + 100) % nodes.length].id;
    const to = nodes[(i * 997 + 3) % nodes.length].id;
    const result = search(from, to);
    assert.deepEqual(result, findShortestPath(adjacency, from, to));
    if (result) reachable++;
  }
console.log({
  sites: sites.length,
  nodes: nodes.length,
  edges: links.length,
  slots: csrAdj.length,
  queries: 64,
  reachable,
});
