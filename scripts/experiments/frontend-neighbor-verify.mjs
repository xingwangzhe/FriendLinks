import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
const origin = process.env.VERIFY_URL || "http://127.0.0.1:4662";
const reportDir = process.env.VERIFY_REPORT_DIR || "reports/neighbor-panel";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: false,
  args: ["--disable-background-networking", "--disable-component-update"],
});
const stats = await fetch(origin + "/stats.json").then((r) => r.json());
const popular = stats.topLinked[0];
const cases = [
  [1366, 768, false],
  [1024, 600, false],
  [390, 844, true],
  [320, 568, true],
  [844, 390, true],
];
const results = [];
await mkdir(reportDir, { recursive: true });
try {
  for (const [width, height, touch] of cases) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      serviceWorkers: "block",
    });
    const page = await ctx.newPage();
    await page.bringToFront();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__graphApi?.getPerformanceStats()?.frames, undefined, { timeout: 12000 });
    const info = await page.evaluate((popular) => {
      const api = window.__graphApi;
      const graph = api.getGraphData();
      const node = graph.nodes.find((n) => n.id === popular.id || n.url === popular.url || n.name === popular.name);
      if (!node) throw Error("Most linked site is missing");
      const ids = new Set();
      for (const link of graph.links) {
        const id = (node) => (typeof node === "object" ? node.id : node);
        const source = id(link.source ?? link[0]),
          target = id(link.target ?? link[1]);
        if (source === node.id) ids.add(target);
        if (target === node.id) ids.add(source);
      }
      api.focusNode(node.id);
      return { name: node.name, url: node.url, expected: ids.size };
    }, popular);
    const panel = page.locator("#panel-shell-neighbor-panel");
    const rows = panel.locator(".np-item");
    await panel.waitFor({ state: "visible" });
    // Recount every incident edge; the current dataset exercises hundreds of neighbors.
    assert.ok(info.expected >= 2, JSON.stringify(info));
    assert.equal(await rows.count(), info.expected);
    const card = panel.locator("[data-site-card=panel]");
    assert.match(await card.innerText(), /已收录|外链/);
    assert.equal(await card.locator("a").getAttribute("href"), info.url);
    const row = await rows
      .first()
      .evaluate((el) => ({
        url: el.querySelector(".np-item-url").textContent,
        name: el.querySelector(".np-item-name").textContent,
      }));
    assert.ok(row.url.startsWith("http"));
    const scrollable = panel.locator(".app-panel-body");
    const layout = await scrollable.evaluate((el) => {
      const toolbar = el.querySelector(".np-toolbar");
      const panel = el.parentElement.getBoundingClientRect();
      el.scrollTop = el.scrollHeight;
      const end = el.querySelector(".np-section:last-child .np-item:last-child").getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return {
        bodyWidth: el.clientWidth,
        bodyScrollWidth: el.scrollWidth,
        globalOverflow: document.documentElement.scrollWidth - innerWidth,
        scrollable: el.scrollTop > 0,
        footerVisible: end.bottom <= bounds.bottom + 2,
        toolbarVisible: toolbar.getBoundingClientRect().top >= bounds.top - 2,
        panelWithin: panel.left >= 0 && panel.right <= innerWidth && panel.top >= 0 && panel.bottom <= innerHeight,
      };
    });
    assert.equal(layout.globalOverflow, 0, JSON.stringify(layout));
    assert.doesNotMatch(await page.locator("#main").innerText(), /空闲停绘|FPS:/);
    assert.ok(layout.bodyScrollWidth <= layout.bodyWidth + 1, JSON.stringify(layout));
    assert.ok(
      layout.scrollable && layout.footerVisible && layout.toolbarVisible && layout.panelWithin,
      JSON.stringify(layout),
    );
    await scrollable.evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(220);
    await page.screenshot({ path: `${reportDir}/${width}x${height}.png` });
    const filter = panel.locator(".np-filter").filter({ hasText: /链入/ });
    await filter.click();
    assert.equal(await filter.getAttribute("aria-pressed"), "true");
    const count = await rows.count();
    assert.ok(count > 0 && count < info.expected);
    await panel.locator(".np-filter").first().click();
    const search = panel.locator(".np-search-input");
    await search.fill(row.url);
    const matching = await rows.count();
    assert.ok(matching >= 1 && matching < info.expected);
    assert.ok((await rows.allTextContents()).some((text) => text.includes(row.url)));
    await search.fill("");
    assert.equal(await rows.count(), info.expected);
    const sourceLink = rows.first().locator("a");
    assert.equal(await sourceLink.getAttribute("rel"), "noopener noreferrer");
    assert.equal(await sourceLink.getAttribute("target"), "_blank");
    assert.deepEqual(errors, []);
    const result = { width, height, ...info, ...layout, relationshipFiltered: count, searchMatches: matching, errors };
    results.push(result);
    console.log(JSON.stringify(result));
    await ctx.close();
  }
  await writeFile(`${reportDir}/results.json`, JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
