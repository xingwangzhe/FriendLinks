import { createGraphSearchIndex } from "./graph-search";
import type { Request, Reply } from "./graph-search-client";

let index: ReturnType<typeof createGraphSearchIndex>;
globalThis.addEventListener("message", async ({ data }: MessageEvent<Request>) => {
  const { id } = data;
  let reply: Reply;
  try {
    if ("nodes" in data) {
      index = createGraphSearchIndex(data.nodes, undefined, false);
      reply = { id, documents: (await index).documents };
    } else {
      reply = { id, hits: await (await index).find(data.query) };
    }
  } catch (error) {
    reply = { id, error: String(error) };
  }
  globalThis.postMessage(reply);
});
