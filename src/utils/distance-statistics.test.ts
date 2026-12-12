import { test, expect } from "bun:test";
import { summarizeDistances } from "./distance-statistics";
import { summarizeTopology } from "./graph-statistics";
import { buildGraph, getStats } from "../../tools/six-degrees";

function compare(rows: Set<number>[]) {
  const offsets = [0],
    adj: number[] = [];
  for (const row of rows) {
    adj.push(...row);
    offsets.push(adj.length);
  }
  const original = adj.slice();
  const { sixDegrees: s, reachablePairs, averagePathLength } = summarizeDistances(adj, offsets);
  expect(adj).toEqual(original);
  // Independent unordered-pair reference, including every disconnected component.
  const bins: number[] = [];
  let pairs = 0,
    sum = 0;
  for (let source = 0; source < rows.length; source++) {
    const dist = new Int32Array(rows.length).fill(-1);
    dist[source] = 0;
    const q = [source];
    for (let h = 0; h < q.length; h++)
      for (const v of rows[q[h]]) {
        if (dist[v] !== -1) continue;
        q.push(v);
        const d = (dist[v] = dist[q[h]] + 1);
        if (v > source) {
          bins[d - 1] = (bins[d - 1] ?? 0) + 1;
          pairs++;
          sum += d;
        }
      }
  }
  expect(s.maxEdgeDistance).toBe(bins.length);
  expect(reachablePairs).toBe(pairs);
  expect(averagePathLength).toBe(pairs ? sum / pairs : 0);
  expect(Object.values(s.edgeDistanceDistribution).slice(0, bins.length)).toEqual(bins);
  expect(
    Object.values(s.edgeDistanceDistribution)
      .slice(bins.length)
      .every((x) => x === 0),
  ).toBe(true);
  expect(Object.values(s.intermediateVertexDistribution)).toEqual(Object.values(s.edgeDistanceDistribution));
  expect(s.compSizeDistribution.reduce((a, b) => a + b.count, 0)).toBe(s.componentCount);
  return s;
}
test("exact distances: ordered ties, islands, twin leaves, and paths beyond 128 hops", () => {
  compare([]);
  compare([new Set(), new Set()]);
  const rows = Array.from({ length: 300 }, () => new Set<number>());
  for (let i = 1; i < 300; i++) {
    if (i === 145 || i === 297 || i === 299) continue;
    const parent = i < 145 || i === 298 ? i - 1 : 145;
    rows[parent].add(i);
    rows[i].add(parent);
  }
  const s = compare(rows);
  expect(s.componentCount).toBe(4);
  expect(s.mainComponentSize).toBe(152);
  expect(s.isolatedCount).toBe(1);
  expect(s.maxEdgeDistance).toBe(144);
});
test("all unordered pairs agree on synthetic disconnected graphs", () => {
  let state = 35;
  for (const n of [1, 7, 63, 64, 65, 99, 120, 256]) {
    const rows = Array.from({ length: n }, () => new Set<number>());
    for (let i = 1; i < n; i++)
      for (let j = 0; j < i; j++) {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        if (state % 19 !== 0 || i % 3 !== j % 3) continue;
        rows[i].add(j);
        rows[j].add(i);
      }
    compare(rows);
  }
});
test("one-way, reciprocal and external links preserve core rankings, degree ties and CLI totals", () => {
  const url = (id: string) => `https://${id}.example/`;
  const site = (name: string, targets: string[]) => ({
    name,
    description: name,
    url: url(name),
    links: "/links",
    friends: targets.map((id) => ({ name: id, url: url(id) })),
  });
  const sites = [site("a", ["b", "c", "ext"]), site("b", ["a"]), site("c", ["b"]), site("d", [])];
  const stats = summarizeTopology(sites);
  expect(stats.topLinked.map((s) => [s.name, s.inDegree])).toEqual([
    ["b", 2],
    ["a", 1],
    ["c", 1],
    ["d", 0],
  ]);
  expect(stats.connections).toEqual({
    coreToCore: { total: 3, bidirectional: 1, unidirectional: 2 },
    coreToFriend: 1,
    total: 4,
  });
  const cli = getStats(buildGraph(sites));
  expect(cli.reachablePairs).toBe(6);
  expect(cli.diameter).toBe(2);
  expect(cli.averagePathLength).toBe(8 / 6);
  expect(cli.isolatedCount).toBe(1);
});
