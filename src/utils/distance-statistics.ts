import { createBfsGraph } from "@xingwangzhe/bfs-rs";
import type { StatsData } from "../../types/stats";

const buckets = [
  ["1 (孤立)", 1],
  ["2-5", 5],
  ["6-20", 20],
  ["21-100", 100],
  ["101-1000", 1000],
  ["1000+", Infinity],
] as const;

/**
 * Relabel by BFS discovery order within each component. Rust processes blocks
 * of 64 sources; nearby sources tend to visit the same rows in the same wave.
 * This is a permutation, not a subgraph. Keep the presentation CSR untouched
 * so interactive path ties and link order do not change.
 */
export function summarizeDistances(csrAdj: ArrayLike<number>, csrOffsets: ArrayLike<number>) {
  const n = csrOffsets.length - 1;
  const queue = new Uint32Array(n);
  const rank = new Int32Array(n).fill(-1);
  const adj = new Uint32Array(csrAdj.length);
  const offsets = new Uint32Array(n + 1);
  const counts = new Uint32Array(buckets.length);
  let tail = 0,
    edge = 0,
    componentCount = 0,
    mainComponentSize = 0,
    expectedPairs = 0;
  for (let root = 0; root < n; root++) {
    if (rank[root] !== -1) continue;
    const start = tail;
    rank[root] = tail;
    queue[tail++] = root;
    for (let head = start; head < tail; head++) {
      const u = queue[head];
      for (let i = csrOffsets[u], end = csrOffsets[u + 1]; i < end; i++) {
        const v = csrAdj[i];
        if (rank[v] === -1) {
          rank[v] = tail;
          queue[tail++] = v;
        }
        adj[edge++] = rank[v];
      }
      offsets[head + 1] = edge;
    }
    const size = tail - start;
    componentCount++;
    mainComponentSize = Math.max(mainComponentSize, size);
    expectedPairs += (size * (size - 1)) / 2;
    counts[buckets.findIndex(([, max]) => size <= max)]++;
  }
  const { histogram, maxDistance } = createBfsGraph(adj, offsets, n).mergedHistogram();
  const edgeDistanceDistribution: Record<number, number> = {};
  const intermediateVertexDistribution: Record<number, number> = {};
  let reachablePairs = 0,
    distanceSum = 0;
  for (let i = 0; i < histogram.length; i++) {
    const count = histogram[i] / 2;
    if (!Number.isInteger(count)) throw new Error("Asymmetric distance count in undirected graph");
    edgeDistanceDistribution[i + 1] = count;
    intermediateVertexDistribution[i] = count;
    reachablePairs += count;
    distanceSum += (i + 1) * count;
  }
  if (reachablePairs !== expectedPairs || edge !== csrAdj.length || histogram[0] !== edge) {
    throw new Error(
      `Inconsistent BFS histogram: ${reachablePairs}/${expectedPairs} reachable pairs, ${histogram[0]}/${csrAdj.length} arcs`,
    );
  }
  const averagePathLength = reachablePairs ? distanceSum / reachablePairs : 0;
  const sixDegrees: StatsData["sixDegrees"] = {
    totalNodes: n,
    mainComponentSize,
    componentCount,
    isolatedCount: counts[0],
    compSizeDistribution: buckets.flatMap(([label], i) => (counts[i] ? [{ label, count: counts[i] }] : [])),
    maxEdgeDistance: maxDistance,
    maxIntermediateVertices: Math.max(0, maxDistance - 1),
    avgPathLength: Math.round(averagePathLength * 100) / 100,
    edgeDistanceDistribution,
    intermediateVertexDistribution,
    totalPairsConsidered: (n * (n - 1)) / 2,
  };
  return { sixDegrees, reachablePairs, averagePathLength };
}
