/**
 * 六度分隔分析工具
 * 加载友链 YAML，构建邻接图，通过 bfs-rs (Rust) 精确计算全图最短路径。
 *
 * 用法：
 *   bun run tools/six-degrees.ts                    # 打印统计
 *   bun run tools/six-degrees.ts path A B           # 查找 A→B 最短路径
 *   bun run tools/six-degrees.ts neighbors A        # 列出 A 的邻居
 *   bun run tools/six-degrees.ts dist A             # A 的距离分布
 *
 * 被其他脚本 import：
 *   import { buildGraph, findPath, getStats } from "../tools/six-degrees";
 */

import path from "node:path";
import { loadSites } from "../src/utils/load-sites";
import { createBfsGraph, type BfsGraph } from "@xingwangzhe/bfs-rs";
import type { Site } from "../types/site";
import { summarizeDistances } from "../src/utils/distance-statistics";
import { buildTopology } from "../src/utils/graph-topology";
import { address, getCollectionInfo } from "../src/utils/site-identity";

// ═══════════════════════════════════════════════════════════════════
// 类型
// ═══════════════════════════════════════════════════════════════════

export interface GraphNode {
  id: string; // canonical URL or external identity
  name: string;
  url: string;
}

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  /** 度数分布: degree → node count */
  degreeDistribution: Map<number, number>;
  maxDegree: number;
  maxDegreeNodes: GraphNode[];
  /** 连通分量数 */
  componentCount: number;
  largestComponentSize: number;
  /** 全图精确直径（最长最短路径，仅可达对） */
  diameter: number;
  /** 全图精确平均最短路径（仅可达对） */
  averagePathLength: number;
  /** 孤立节点数（度数为 0） */
  isolatedCount: number;
  /** 距离分布: distance → pair count（可达对） */
  distanceDistribution: Map<number, number>;
  /** 总可达对数量 */
  reachablePairs: number;
  /** 连通分量大小分布（分桶） */
  compSizeDistribution: Array<{ label: string; count: number }>;
}

export interface NeighborMap {
  resolveId: (value: string) => string | undefined;
  adjacency: Map<string, Set<string>>;
  nodeMap: Map<string, GraphNode>;
  /** 节点 ID → index (for CSR conversion) */
  nodeIndex: Map<string, number>;
  nodes: GraphNode[];
  /** CSR 格式邻接数组（全图） */
  csrAdj: number[];
  csrOffsets: number[];
  /** 预处理后的 Rust BFS 图句柄 */
  bfsGraph: BfsGraph;
  /** 连通分量：每个节点属于哪个分量（节点 ID → componentIndex） */
  componentOf: Map<string, number>;
  /** 连通分量列表 */
  components: string[][];
}

// ═══════════════════════════════════════════════════════════════════
// 核心函数
// ═══════════════════════════════════════════════════════════════════

/** Shared full topology, including external nodes. Does not run all-pairs BFS. */
export function buildGraph(sites: Site[]): NeighborMap {
  const topology = buildTopology(sites);
  const adjacency = topology.adjacency;
  const nodeMap = new Map<string, GraphNode>(topology.nodes.map((node) => [node.id, node]));
  const { identity } = getCollectionInfo(sites);
  const resolveId = (value: string): string | undefined => {
    if (nodeMap.has(value)) return value;
    const url = value.includes("://") ? value : `https://${value}`;
    try {
      const resolved = identity.targetId(url);
      if (nodeMap.has(resolved)) return resolved;
      // Hostname convenience is only for bare CLI host arguments, never out-of-scope URLs.
      if (value.includes("://") || /[/?#]/.test(value)) return undefined;
      const host = address(url).host;
      const matches = topology.nodes.filter((node) => address(node.url).host === host);
      return matches.length === 1 ? matches[0].id : undefined;
    } catch {
      return undefined;
    }
  };

  // 构建 node → index 映射 + CSR
  const nodes = [...nodeMap.values()];
  const nodeIndex = new Map<string, number>();
  nodes.forEach((n, i) => nodeIndex.set(n.id, i));

  const { csrAdj, csrOffsets } = topology;
  const bfsGraph = createBfsGraph(new Uint32Array(csrAdj), new Uint32Array(csrOffsets), nodes.length);

  // 连通分量（预计算，供路径查找和统计剪枝使用）
  const components = findComponents(adjacency);
  components.sort((a, b) => b.length - a.length);
  const componentOf = new Map<string, number>();
  for (let ci = 0; ci < components.length; ci++) {
    for (const id of components[ci]) componentOf.set(id, ci);
  }

  return { resolveId, adjacency, nodeMap, nodeIndex, nodes, csrAdj, csrOffsets, bfsGraph, componentOf, components };
}

/**
 * 精确最短路径（Rust BFS，到目标即停止）
 * 剪枝：先检查连通分量，不在同一分量直接返回 null
 */
export function findPath(graph: NeighborMap, fromHost: string, toHost: string): string[] | null {
  const from = graph.resolveId(fromHost),
    to = graph.resolveId(toHost);
  if (!from || !to) return null;
  fromHost = from;
  toHost = to;
  // 剪枝：不同分量 → 无路径
  const fromComp = graph.componentOf.get(fromHost);
  const toComp = graph.componentOf.get(toHost);
  if (fromComp == null || toComp == null || fromComp !== toComp) return null;
  if (fromHost === toHost) return [fromHost];

  const fromIdx = graph.nodeIndex.get(fromHost);
  const toIdx = graph.nodeIndex.get(toHost);
  if (fromIdx == null || toIdx == null) return null;

  const result = graph.bfsGraph.path(fromIdx, toIdx);
  if (result.distance < 0) return null;

  return result.path.map((idx) => graph.nodes[idx].id);
}

/** Same exact all-component histogram as /stats.json, with unrounded CLI averages. */
export function getStats(graph: NeighborMap): GraphStats {
  const { nodes, csrAdj, csrOffsets } = graph;
  const degreeDistribution = new Map<number, number>();
  const maxDegreeNodes: GraphNode[] = [];
  let maxDegree = 0;
  for (let i = 0; i < nodes.length; i++) {
    const degree = csrOffsets[i + 1] - csrOffsets[i];
    degreeDistribution.set(degree, (degreeDistribution.get(degree) ?? 0) + 1);
    if (degree > maxDegree) {
      maxDegree = degree;
      maxDegreeNodes.length = 0;
    }
    if (degree === maxDegree) maxDegreeNodes.push(nodes[i]);
  }
  const { sixDegrees, reachablePairs, averagePathLength } = summarizeDistances(csrAdj, csrOffsets);
  const distanceDistribution = new Map<number, number>();
  for (const [distance, count] of Object.entries(sixDegrees.edgeDistanceDistribution)) {
    if (count) distanceDistribution.set(Number(distance), count);
  }
  return {
    nodeCount: nodes.length,
    edgeCount: csrAdj.length / 2,
    degreeDistribution,
    maxDegree,
    maxDegreeNodes,
    componentCount: sixDegrees.componentCount,
    largestComponentSize: sixDegrees.mainComponentSize,
    diameter: sixDegrees.maxEdgeDistance,
    averagePathLength,
    isolatedCount: sixDegrees.isolatedCount,
    distanceDistribution,
    reachablePairs,
    compSizeDistribution: sixDegrees.compSizeDistribution,
  };
}

/**
 * 单节点距离分布（剪枝：仅在同分量内可达）
 */
export function getDistanceDistribution(
  graph: NeighborMap,
  host: string,
): {
  histogram: number[];
  maxDistance: number;
} | null {
  const resolved = graph.resolveId(host);
  const idx = resolved ? graph.nodeIndex.get(resolved) : undefined;
  if (idx == null) return null;
  return graph.bfsGraph.oneHistogram(idx);
}

/**
 * 找出连通分量
 */
export function findComponents(adjacency: Map<string, Set<string>>): string[][] {
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const id of adjacency.keys()) {
    if (visited.has(id)) continue;
    const comp: string[] = [];
    const queue = [id];
    visited.add(id);
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      comp.push(current);
      for (const nb of adjacency.get(current) || []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    components.push(comp);
  }
  return components;
}

/**
 * 计算每个节点的度数
 */
export function computeDegrees(adjacency: Map<string, Set<string>>): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const [id, neighbors] of adjacency) {
    degrees.set(id, neighbors.size);
  }
  return degrees;
}

// ═══════════════════════════════════════════════════════════════════
// 格式化
// ═══════════════════════════════════════════════════════════════════

function formatStats(stats: GraphStats): string {
  const lines: string[] = [];
  lines.push(`节点数：${stats.nodeCount}`);
  lines.push(`边数（无向）：${stats.edgeCount}`);
  lines.push(`孤立节点：${stats.isolatedCount}`);
  lines.push(`最大度数：${stats.maxDegree}`);
  const topNames = stats.maxDegreeNodes
    .slice(0, 5)
    .map((n) => `${n.name}(${n.id})`)
    .join("、");
  lines.push(`最大度节点：${topNames}`);
  lines.push(`连通分量数：${stats.componentCount}`);
  lines.push(`最大连通分量：${stats.largestComponentSize} 节点`);
  lines.push(`\n全图直径（最远两点距离）：${stats.diameter} 步`);
  lines.push(`精确平均最短路径（全图可达对）：${stats.averagePathLength.toFixed(2)} 步`);
  lines.push(`总可达对：${stats.reachablePairs.toLocaleString()}`);

  // 度数分布 Top 10
  const degSorted = [...stats.degreeDistribution.entries()].sort((a, b) => b[0] - a[0]);
  lines.push(`\n度数分布 (Top 10)：`);
  for (const [deg, count] of degSorted.slice(0, 10)) {
    lines.push(`  deg=${deg}: ${count} 节点`);
  }

  // 距离分布
  const distSorted = [...stats.distanceDistribution.entries()].sort((a, b) => a[0] - b[0]);
  lines.push(`\n距离分布（全图可达对）：`);
  for (const [dist, count] of distSorted) {
    const pct = stats.reachablePairs > 0 ? ((count / stats.reachablePairs) * 100).toFixed(1) : "0.0";
    lines.push(`  ${dist} 步: ${count.toLocaleString()} 对 (${pct}%)`);
  }

  return lines.join("\n");
}

// ═══════════════════════════════════════════════════════════════════
// CLI
// ═══════════════════════════════════════════════════════════════════

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  console.log("加载友链数据…");
  const sites = await loadSites(path.resolve("links"));
  console.log(`已加载 ${sites.length} 个站点`);

  const graph = buildGraph(sites);

  if (cmd === "path") {
    const [from, to] = [args[1], args[2]];
    if (!from || !to) {
      console.error("用法: bun run tools/six-degrees.ts path <URL-or-host-A> <URL-or-host-B>");
      process.exit(1);
    }
    const route = findPath(graph, from, to);
    if (route) {
      console.log(`\n${from} → ${to}: ${route.length - 1} 步`);
      for (const id of route) {
        const node = graph.nodeMap.get(id);
        console.log(`  ${node?.name || id}  (${id})`);
      }
    } else {
      console.log(`\n${from} 和 ${to} 之间没有路径`);
    }
  } else if (cmd === "neighbors") {
    const host = args[1];
    if (!host) {
      console.error("用法: bun run tools/six-degrees.ts neighbors <URL-or-host>");
      process.exit(1);
    }
    const resolved = graph.resolveId(host);
    const nbrs = resolved ? graph.adjacency.get(resolved) : undefined;
    if (!nbrs) {
      console.log(`未找到节点: ${host}`);
    } else {
      console.log(`\n${host} 的邻居 (${nbrs.size} 个)：`);
      for (const nb of nbrs) {
        const node = graph.nodeMap.get(nb);
        console.log(`  ${node?.name || nb}  (${nb})`);
      }
    }
  } else if (cmd === "dist") {
    const host = args[1];
    if (!host) {
      console.error("用法: bun run tools/six-degrees.ts dist <URL-or-host>");
      process.exit(1);
    }
    const result = getDistanceDistribution(graph, host);
    if (!result) {
      console.log(`未找到节点: ${host}`);
    } else {
      console.log(`\n${host} 的距离分布 (max=${result.maxDistance})：`);
      for (let d = 0; d < result.histogram.length; d++) {
        if (result.histogram[d] > 0) {
          console.log(`  ${d + 1} 步: ${result.histogram[d]} 个节点`);
        }
      }
    }
  } else {
    console.log("精确计算全图最短路径（Rust 并行）…");
    const t0 = performance.now();
    const stats = getStats(graph);
    const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(`\n${formatStats(stats)}`);
    console.log(`\n计算耗时: ${elapsed}s`);
  }
}

// 仅在直接运行时执行 CLI，被 import 时跳过
const isMain = process.argv[1]?.includes("/tools/six-degrees.ts");
if (isMain) {
  main().catch(console.error);
}
