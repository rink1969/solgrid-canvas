// 性能基线：500 节点项目的保存 / 读取 / 批量移动 / 列举耗时
// 用法：node scripts/perf-baseline.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createStore } from "../daemon/store.mjs";
import { applyOps } from "../daemon/ops.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "solgrid-perf-"));
const store = createStore(dir);

const nodes = Array.from({ length: 500 }, (_, index) => ({
    id: `n${index}`,
    type: index % 5 === 0 ? "text" : "image",
    title: `节点 ${index}`,
    position: { x: (index % 25) * 360, y: Math.floor(index / 25) * 260 },
    width: 320,
    height: 200,
    metadata: { content: index % 5 === 0 ? `文本 ${index}` : "" },
}));

function time(label, fn) {
    const start = performance.now();
    const result = fn();
    const ms = performance.now() - start;
    console.log(`${label}: ${ms.toFixed(1)} ms`);
    return { result, ms };
}

const save = time("保存 500 节点", () => store.saveProject("perf", { title: "perf", nodes, connections: [] }));
time("读取项目", () => store.readProject("perf"));
time("列举项目", () => store.listProjects());
time("移动 100 个节点", () => applyOps(store, "perf", [{ type: "move_nodes", ids: nodes.slice(0, 100).map((node) => node.id), dx: 10, dy: 10 }]));
time("写快照", () => store.createSnapshot("perf", { name: "perf" }));

console.log(JSON.stringify({ dir, rev: save.result.rev, nodes: nodes.length }));
fs.rmSync(dir, { recursive: true, force: true });
