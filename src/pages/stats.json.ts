import { loadSites } from "../utils/sites";
import { printProgress, printDone } from "../utils/progress";
import { summarizeDistances } from "../utils/distance-statistics";
import { buildTopology } from "../utils/graph-topology";
import { summarizeTopology } from "../utils/graph-statistics";
import type { StatsData } from "../../types/stats";
import { getCollectionInfo } from "../utils/site-identity";
import {
  artifactKey,
  buildArtifacts,
  buildCacheEnabled,
  implementationFingerprint,
  snapshotArtifactKey,
} from "../utils/build-artifact-cache";

export async function GET() {
  const start = performance.now();
  printProgress("❶", "加载友链数据…", 0);
  const validSites = await loadSites(undefined, (i, total) => {
    const pct = Math.round((i / total) * 100);
    printProgress("❶", `${i}/${total} 站点已加载`, pct);
  });
  printDone(`${validSites.length} 站点加载完成`);

  const implementation = buildCacheEnabled()
    ? await implementationFingerprint(
        [
          "src/pages/stats.json.ts",
          "src/utils/graph-statistics.ts",
          "src/utils/distance-statistics.ts",
          "src/utils/graph-topology.ts",
          "src/utils/site-identity.ts",
          "src/utils/build-artifact-cache.ts",
        ],
        ["@xingwangzhe/bfs-rs"],
      )
    : null;
  const cacheKey = implementation
    ? artifactKey({
        schema: 2,
        sites: snapshotArtifactKey(validSites),
        sourceCounts: getCollectionInfo(validSites).counts,
        implementation,
      })
    : null;
  if (cacheKey) {
    const cached = await buildArtifacts.read<StatsData>("stats", cacheKey);
    if (cached) {
      console.log(`[cache] stats hit: ${cached.overview.totalNodes} nodes (verified exact histogram)`);
      return new Response(JSON.stringify(cached), { headers: { "Content-Type": "application/json" } });
    }
    console.log("[cache] stats miss: computing exact all-source BFS");
  }
  const stats = summarizeTopology(validSites);
  const { totalFriendReferences } = stats;
  const topology = buildTopology(validSites);
  const n = topology.nodes.length;
  printProgress("❸", `全量 ${n} 节点, Rust bfsMergedHistogram…`, 10);
  const startBfs = performance.now();
  const { sixDegrees } = summarizeDistances(topology.csrAdj, topology.csrOffsets);
  const bfsElapsed = ((performance.now() - startBfs) / 1000).toFixed(3);
  printProgress("❸", `Rust BFS 完成 in ${bfsElapsed}s`, 100);
  const finalStats: StatsData = { ...stats, sixDegrees };
  const elapsed = ((performance.now() - start) / 1000).toFixed(1);
  printDone(
    `/stats.json  ${validSites.length} 站点, ${totalFriendReferences} 友链引用, ${stats.connections.total} 连接, ${n} 节点全量BFS, 耗时 ${elapsed}s`,
  );

  if (cacheKey) await buildArtifacts.write("stats", cacheKey, finalStats);
  return new Response(JSON.stringify(finalStats), {
    headers: { "Content-Type": "application/json" },
  });
}
