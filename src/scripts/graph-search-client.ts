import type { SearchNode, SearchHit } from "./graph-search";

export type Request = { id: number; nodes: SearchNode[] } | { id: number; query: string };
export type Reply =
  | { id: number; documents: number }
  | { id: number; hits: SearchHit[] }
  | { id: number; error: string };

async function openWorker(nodes: readonly SearchNode[], signal: AbortSignal) {
  const worker = new Worker(new URL("./graph-search-worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve: (value: Reply) => void; reject: (error: unknown) => void }>();
  let next = 0;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    worker.terminate();
    for (const request of pending.values()) request.reject(signal.reason ?? new Error("Search worker stopped"));
    pending.clear();
  }
  signal.addEventListener("abort", close, { once: true });
  worker.addEventListener("error", close);
  worker.addEventListener("messageerror", close);
  worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
    const request = pending.get(data.id);
    pending.delete(data.id);
    if ("error" in data) request?.reject(new Error(data.error));
    else request?.resolve(data);
  });
  function send(message: Request) {
    signal.throwIfAborted();
    if (closed) throw new Error("Search worker stopped");
    return new Promise<Reply>((resolve, reject) => {
      pending.set(message.id, { resolve, reject });
      try {
        worker.postMessage(message);
      } catch (error) {
        pending.delete(message.id);
        reject(error);
      }
    });
  }
  try {
    // Never clone Three.js state, adjacency or arbitrary node metadata.
    const init = await send({ id: next++, nodes: nodes.map(({ id, name, url, desc }) => ({ id, name, url, desc })) });
    if (!("documents" in init)) throw new Error("Invalid search handshake");
    return {
      close,
      documents: init.documents,
      async find(query: string) {
        const result = await send({ id: next++, query });
        if (!("hits" in result)) throw new Error("Invalid search response");
        return result.hits;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** One index per graph. A blocked or crashed worker falls back to cooperative indexing. */
export async function openGraphSearch(nodes: readonly SearchNode[], signal: AbortSignal) {
  signal.throwIfAborted();
  const local = async () => {
    signal.throwIfAborted();
    const { createGraphSearchIndex } = await import("./graph-search");
    return createGraphSearchIndex(nodes, () => !signal.aborted);
  };
  if (typeof Worker === "undefined") return local();
  try {
    const worker = await openWorker(nodes, signal);
    let fallback: ReturnType<typeof local> | undefined;
    return {
      documents: worker.documents,
      async find(query: string) {
        if (!fallback) {
          try {
            return await worker.find(query);
          } catch {
            signal.throwIfAborted();
            worker.close();
            fallback ??= local();
          }
        }
        return (await fallback).find(query);
      },
    };
  } catch {
    return local();
  }
}
