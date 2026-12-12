import type { GraphNode } from "../../../types/graph";
import { siteUrl } from "./flight-gesture";

interface SiteStats {
  index?: number;
  coreCount?: number;
  neighbors: number;
  incoming: number;
  outgoing: number;
  mode: "flight" | "hover" | "panel";
}

export function siteCard(node: GraphNode, stats: SiteStats) {
  const card = document.createElement("div");
  card.className = "card-body gap-1.5 p-3 text-xs leading-relaxed [overflow-wrap:anywhere]";
  card.dataset.siteCard = stats.mode;
  if (stats.mode === "panel")
    card.className = "flex flex-col gap-1.5 text-xs font-normal leading-relaxed [overflow-wrap:anywhere]";
  function line(text: string, classes: string) {
    const row = document.createElement("div");
    row.className = classes;
    row.textContent = text;
    card.appendChild(row);
    return row;
  }
  const { index, coreCount, neighbors, incoming, outgoing, mode } = stats;
  const title = line("", "flex items-start gap-2");
  const name = document.createElement("strong");
  name.className = "min-w-0 flex-1 text-sm leading-snug line-clamp-2";
  name.textContent = node.name || node.id;
  title.appendChild(name);
  // A URL-shaped ID can be external on a shared host. Never infer identity from its spelling.
  if (index !== undefined && coreCount !== undefined && Number.isSafeInteger(coreCount) && coreCount >= 0) {
    const kind = document.createElement("span");
    kind.className = "badge badge-sm badge-outline shrink-0";
    kind.textContent = index < coreCount ? "已收录" : "外链";
    title.appendChild(kind);
  }
  const href = siteUrl(node.url);
  if (href) {
    if (mode === "panel") {
      const address = document.createElement("a");
      address.className = "link link-primary self-start [overflow-wrap:anywhere]";
      address.textContent = href;
      address.href = href;
      address.target = "_blank";
      address.rel = "noopener noreferrer";
      address.dir = "ltr";
      card.appendChild(address);
    } else {
      const address = line(href, "text-primary line-clamp-2");
      address.dir = "ltr";
    }
  }
  if (node.desc?.trim()) line(node.desc, mode === "panel" ? "opacity-90" : "line-clamp-4 opacity-90");
  line(`关联 ${neighbors} 站 · 链入 ${incoming} · 链出 ${outgoing}`, "border-t border-base-300 pt-1.5 tabular-nums");
  if (href && mode !== "panel") {
    const hint = line("", "flex items-center gap-2 opacity-80");
    const key = document.createElement("kbd");
    key.className = "kbd kbd-xs";
    key.textContent = mode === "flight" ? "左键 / 轻点" : "中键";
    hint.append(key, document.createTextNode("在新标签页打开网站"));
  }
  return card;
}
