/**
 * BFS 最短路径查找（无向无权图）
 * @param neighborMap 邻接表 Map<nodeId, Set<neighborId>>
 * @param from 起点节点 ID
 * @param to 终点节点 ID
 * @returns 从 from 到 to 的最短路径节点 ID 数组（包含两端），无路径返回 null
 */
export function findShortestPath(neighborMap: Map<string, Set<string>>, from: string, to: string): string[] | null {
  if (from === to) return [from];

  const parent = new Map<string, string | undefined>([[from, undefined]]);
  const queue: string[] = [from];

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const neighbors = neighborMap.get(current);
    if (!neighbors) continue;

    for (const neighbor of neighbors) {
      if (parent.has(neighbor)) continue;
      parent.set(neighbor, current);
      if (neighbor === to) {
        // 回溯构建路径
        const path: string[] = [];
        let node: string | undefined = to;
        while (node !== undefined) {
          path.push(node);
          node = parent.get(node);
        }
        return path.reverse();
      }
      queue.push(neighbor);
    }
  }
  return null;
}

/**
 * A graph instance owns one immutable CSR snapshot in Set insertion order.
 * Keep only the active source's BFS frontier; changing the graph creates a new search.
 */
export function createCsrPathfinder(
  nodes: readonly { id: string }[],
  index: ReadonlyMap<string, number>,
  offsets: ArrayLike<number>,
  adjacency: ArrayLike<number>,
) {
  // Zero means unseen. Store parent + 1 so node 0 is valid.
  const parent = new Uint32Array(nodes.length);
  const queue = new Uint32Array(nodes.length);
  let source = -1;
  let head = 0;
  let tail = 0;

  return (from: string, to: string): string[] | null => {
    if (from === to) return [from];
    const start = index.get(from);
    const end = index.get(to);
    if (start === undefined || end === undefined) return null;
    if (source !== start) {
      source = start;
      parent.fill(0);
      parent[start] = start + 1;
      queue[0] = start;
      head = 0;
      tail = 1;
    }

    while (!parent[end] && head < tail) {
      const current = queue[head++];
      // Finish this row even on a hit: the next query may need its remaining siblings.
      for (let i = offsets[current], stop = offsets[current + 1]; i < stop; i++) {
        const next = adjacency[i];
        if (parent[next]) continue;
        parent[next] = current + 1;
        queue[tail++] = next;
      }
    }
    if (!parent[end]) return null;
    const path: string[] = [];
    for (let i = end; i !== start; i = parent[i] - 1) path.push(nodes[i].id);
    path.push(from);
    return path.reverse();
  };
}
