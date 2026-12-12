# 2026-12-12 全量性能验收

基线为 `923da19c7`。正式数据 9,192 站，图中 31,733 个节点、67,224 条边。没有对统计、寻路、浏览器验收使用节点抽样。待验证目录仍按原有准入规则排除。

## 数据与计算

- `all.json` 和 `stats.json` 与基线逐字节一致；完整 CSR、节点元信息、每条边端点保持一致。可达无序对 427,780,673，总无序节点对 503,475,778，分为 630 个连通分量。
- **交互寻路**：直接用构建好的 CSR；同一出发点继续扩展 BFS，保持最短路选择顺序。真实全图 32 条混合起点查询的中位耗时 244.7→11.9 ms；32 条同源查询 350.7→1.31 ms。另有 64 路径与旧算法逐项核对。
- **六度统计**：统计内部按分量和 BFS 顺序重编号，改变计算布局，不改变关系或缩小输入。4 线程、每组 7 次交错，原全量直方图 295.47 ms，新全量直方图及对数验证 159.84 ms。基础统计 30.95→16.02 ms。
- **Orama**：全图 31,733 个可搜索节点，按需在一个 Worker 建索引，阻断 Worker 时回退分批调度。5 对 Chrome 实测，56 条查询的结果与排序完全一致；搜索期间主线程 TaskDuration 中位数 1,284→34 ms，首条结果 1,216→1,157 ms。主线程降幅不是总 CPU 降幅。

## 浏览器

- 生产全量图在本机 Iris Xe WebGPU Chrome 检查。桌面准星左键开站；320×568、390×844、844×390 触屏仿真轻点开站，拖动转向不误开。新页没有 opener 和 referrer；退出飞船正常，静止不重复绘制。非实体手机实测，不把 60 Hz 样本当作跨设备帧率保证。
- 邻居面板用全宽单列，不再三栏压缩。站点名称、完整网址、说明和关系数单独显示，工具栏在面板内部滚动时保持可用。使用站点张洪 Heo 验收全部 746 邻居：关系分组、URL 搜索、滚到底、外部链接、五个桌面/手机尺寸均验证。
- Lighthouse 13.7 三组交错冷访问：移动性能评分中位数 91→90，属于这一轮的波动；可访问性 95→100，最佳实践和 SEO 保持 100。前述寻路、统计和搜索是独立负载的定量收益，不是首屏或整站倍数。

## Astro

- Astro 7.5.1。官方 `collectionStorageDrivers` SQLite 面向 Astro build-time Content Collections 的按需取数；本项目没有调用该内容层，继续以现有的 YAML 内容摘要缓存、Rust 图和静态资源服务访客。冷构建的主要成本是力导布局及曲线打包（约 9.5 秒），不是统计端点（约 0.15 秒）。
- `experimental.incrementalBuild` 默认关闭。本项目首页和四个固定端点不走 `getStaticPaths`，没有可用的页面级 `cacheKey`；可用 `FRIENDLINKS_ASTRO_INCREMENTAL=1` 做实验。

## 本机复测

```sh
bun install --frozen-lockfile
bun run lint
bun run check
bun test
bun run build -- --force
bun scripts/verify-build-output.ts dist /path/to/baseline/dist
bun run preview --host 127.0.0.1 --port 4662
VERIFY_URL=http://127.0.0.1:4662 VERIFY_REPORT_DIR=/path/to/report node scripts/experiments/frontend-neighbor-verify.mjs
codegraph index .
```

生产构建和本机全量测试无需逐次确认，但不要加会修改友链源数据的 `--filter`。未经授权不得推送。
