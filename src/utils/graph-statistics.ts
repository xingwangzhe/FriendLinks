import type { Site } from "../../types/site";
import { buildTopology } from "./graph-topology";
import { getCollectionInfo } from "./site-identity";

/** Lightweight topology statistics: no simulation or all-pairs BFS. */
export function summarizeTopology(sites: Site[]) {
  const topology = buildTopology(sites);
  const { counts } = getCollectionInfo(sites);
  const coreToCore = { total: 0, bidirectional: 0, unidirectional: 0 };
  const coreDegrees = sites.map((s) => ({
    name: s.name,
    url: s.url,
    inDegree: 0,
    outDegree: topology.directed.get(s.url)?.size ?? 0,
  }));
  const byId = new Map(coreDegrees.map((entry) => [entry.url, entry]));
  let coreToFriend = 0;
  // Only core sites originate links. A reciprocal row contributes one incoming
  // reference at each end; external targets never participate in core rankings.
  for (const link of topology.links) {
    const target = byId.get(link.target);
    if (!target) {
      coreToFriend++;
      continue;
    }
    target.inDegree++;
    coreToCore.total++;
    if (link.symbol) coreToCore.unidirectional++;
    else {
      coreToCore.bidirectional++;
      byId.get(link.source)!.inDegree++;
    }
  }
  let totalFriendReferences = 0;
  const routes = new Map<string, number>();
  for (const site of sites) {
    totalFriendReferences += site.friends.length;
    routes.set(site.links, (routes.get(site.links) ?? 0) + 1);
  }
  return {
    coreNodes: { count: sites.length },
    friendNodes: { count: topology.nodes.length - sites.length },
    connections: { coreToCore, coreToFriend, total: topology.links.length },
    overview: { totalNodes: topology.nodes.length, totalConnections: topology.links.length },
    totalFriendReferences,
    sourceRecords: counts,
    topLinked: [...coreDegrees].sort((a, b) => b.inDegree - a.inDegree).slice(0, 10),
    topLinking: [...coreDegrees].sort((a, b) => b.outDegree - a.outDegree).slice(0, 10),
    linkRoutes: [...routes].sort(([, a], [, b]) => b - a).map(([route, count]) => ({ route, count })),
  };
}
