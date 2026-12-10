// solgrid-canvas E2E：独立临时 CANVAS_HOME + daemon + Vite + 无头 Chrome。
// 默认运行一次真实图片生成（可用 E2E_REAL_GENERATION=0 跳过）。
//
// 运行：npm run e2e
// 可选：E2E_PROVIDER / E2E_ENDPOINT / E2E_PROMPT / E2E_PORT / E2E_WEB_PORT
// 要求：本机已安装 Chrome；真实生成需要 solgrid CLI 已配置。
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "solgrid-canvas-e2e-"));
const artifacts = path.join(root, "e2e", "artifacts");
fs.mkdirSync(artifacts, { recursive: true });

const port = Number(process.env.E2E_PORT || 17430);
const webPort = Number(process.env.E2E_WEB_PORT || 3011);
const token = "e2e-token";
const daemonBase = `http://127.0.0.1:${port}`;
const webBase = `http://127.0.0.1:${webPort}`;
const projectId = `e2e-${Date.now().toString(36)}`;
const provider = process.env.E2E_PROVIDER || "alibaba";
const endpoint = process.env.E2E_ENDPOINT || "/v1/image/qwen-image-3.0-pro";
const prompt = process.env.E2E_PROMPT || "一只橘猫坐在窗台上，自然光摄影，细节清晰";
const realGeneration = process.env.E2E_REAL_GENERATION !== "0";
const chromePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";

const children = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
const check = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "✓" : "✗"} ${name}${ok || !detail ? "" : ` — ${detail}`}`);
    if (!ok) throw new Error(`E2E failed: ${name}${detail ? ` — ${detail}` : ""}`);
};

function start(command, args, options = {}) {
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], ...options });
    children.push(child);
    child.stdout.on("data", (chunk) => process.env.E2E_VERBOSE && process.stdout.write(`[${command}] ${chunk}`));
    child.stderr.on("data", (chunk) => process.env.E2E_VERBOSE && process.stderr.write(`[${command}:err] ${chunk}`));
    return child;
}

async function waitFor(url, timeout = 30000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url);
            if (response.ok) return;
        } catch {
            /* not up yet */
        }
        await wait(200);
    }
    throw new Error(`timeout waiting for ${url}`);
}

async function api(method, pathname, body) {
    const response = await fetch(`${daemonBase}/api/v1${pathname}`, {
        method,
        headers: { "content-type": "application/json", "x-canvas-token": token, "x-canvas-client": "web" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    return { status: response.status, payload, data: payload?.data };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitRun(id, timeoutMs = 180000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const response = await api("GET", `/runs/${id}`);
        const run = response.data?.run;
        if (run && ["completed", "failed", "uncertain", "stopped"].includes(run.status)) return run;
        await sleep(2000);
    }
    throw new Error(`run ${id} timeout`);
}

function killTree(child) {
    if (!child || child.exitCode !== null) return;
    try {
        if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        else child.kill("SIGTERM");
    } catch {
        /* ignore */
    }
}

let chrome;
let ws;
try {
    // 1. daemon 与 v1 契约
    const daemon = start(process.execPath, [path.join(root, "daemon", "server.mjs")], {
        env: { ...process.env, CANVAS_HOME: home, CANVAS_PORT: String(port), CANVAS_TOKEN: token },
    });
    await waitFor(`${daemonBase}/health`);
    const health = await fetch(`${daemonBase}/health`).then((r) => r.json());
    check("health 不走 API 包层", health.ok === true && !("data" in health));

    const meta = await api("GET", "/meta");
    check("v1 meta 返回 data 包层", meta.status === 200 && typeof meta.data?.version === "string");

    const legacy = await fetch(`${daemonBase}/api/projects`, { headers: { "x-canvas-token": token } });
    const legacyBody = await legacy.json();
    check("旧 /api 路径返回 404", legacy.status === 404 && legacyBody.error?.code === "not_found");

    // 2. 项目：摘要 + 详情
    const project = {
        id: projectId,
        title: "E2E 画布",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        backgroundMode: "lines",
        showImageInfo: true,
        showNodeLabels: true,
        viewport: { x: 0, y: 0, k: 1 },
        chatSessions: [],
        activeChatId: null,
        connections: [],
        nodes: [
            { id: "e2e-image", type: "image", title: "E2E 图片", position: { x: 0, y: 0 }, width: 320, height: 320, metadata: { status: "loading" } },
        ],
    };
    const put = await api("PUT", `/projects/${projectId}`, { project });
    check("PUT 项目", put.status === 200 && put.data?.rev >= 1, JSON.stringify(put.payload).slice(0, 200));

    const summary = await api("GET", "/projects");
    const summaryItem = summary.data?.projects?.find((item) => item.id === projectId);
    check("项目列表返回摘要", Boolean(summaryItem) && summaryItem.nodeCount === 1 && summaryItem.nodes === undefined, JSON.stringify(summaryItem));

    const detail = await api("GET", `/projects/${projectId}`);
    check("项目详情返回完整节点", detail.data?.project?.nodes?.length === 1);

    // 3. 真实生成（可通过 E2E_REAL_GENERATION=0 跳过）
    if (realGeneration) {
        const created = await api("POST", "/runs", {
            projectId,
            nodeId: "e2e-image",
            provider,
            endpoint,
            params: { prompt, size: "1536x864", count: 1 },
        });
        check("POST run 入队", created.status === 200 && created.data?.run?.id, JSON.stringify(created.payload).slice(0, 200));
        const finished = await waitRun(created.data.run.id);
        check("真实生成完成", finished.status === "completed", JSON.stringify(finished).slice(0, 400));
        check("产物 URL 使用 v1", /^\/api\/v1\/projects\/[^/]+\/assets\//.test(finished.outputs?.[0]?.url || ""), finished.outputs?.[0]?.url);

        const after = await api("GET", `/projects/${projectId}`);
        const imageNode = after.data?.project?.nodes?.find((node) => node.id === "e2e-image");
        check("生成结果回填图片节点", Boolean(imageNode?.metadata?.content) && imageNode.metadata.naturalWidth > 0 && imageNode.metadata.naturalHeight > 0, JSON.stringify(imageNode?.metadata).slice(0, 300));
        check("生成尺寸与请求一致", imageNode.metadata.naturalWidth === 1536 && imageNode.metadata.naturalHeight === 864, `${imageNode.metadata.naturalWidth}x${imageNode.metadata.naturalHeight}`);
    }

    // 4. 画布 ops：分组跟随、资产与诊断接口
    const ops = await api("POST", `/projects/${projectId}/ops`, {
        ops: [
            { type: "add_node", node: { id: "e2e-group", type: "group", title: "E2E 分组", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: {} } },
            { type: "update_node", id: "e2e-image", patch: { metadata: { groupId: "e2e-group" } } },
            { type: "place_nodes", placements: [{ id: "e2e-image", x: 200, y: 300 }] },
        ],
    });
    check("ops 更新项目", ops.status === 200 && ops.data?.rev > 0, JSON.stringify(ops.payload).slice(0, 200));
    const grouped = await api("GET", `/projects/${projectId}`);
    const groupNode = grouped.data?.project?.nodes?.find((node) => node.id === "e2e-group");
    const memberNode = grouped.data?.project?.nodes?.find((node) => node.id === "e2e-image");
    check("分组跟随成员重算", Boolean(groupNode && memberNode) && groupNode.position.x === memberNode.position.x - 24 && groupNode.position.y === memberNode.position.y - 52, JSON.stringify({ groupNode, member: memberNode?.position }));

    const invalid = await api("POST", `/projects/${projectId}/ops`, { ops: [{ type: "no_such_op" }] });
    check("非法 op 返回结构化错误", invalid.status === 400 && invalid.payload.error?.code === "invalid_op" && invalid.payload.error?.details?.failedOpIndex === 0, JSON.stringify(invalid.payload));

    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63600000020001e621bc330000000049454e44ae426082", "hex");
    const uploadResponse = await fetch(`${daemonBase}/api/v1/projects/${projectId}/assets?mime=image/png`, {
        method: "POST",
        headers: { "x-canvas-token": token, "content-type": "image/png" },
        body: png,
    });
    const uploadBody = await uploadResponse.json();
    check("资产上传返回 data 包层", uploadResponse.status === 200 && /^[a-f0-9]{64}\.png$/.test(uploadBody.data?.file || ""), JSON.stringify(uploadBody));
    const assetUrl = `${daemonBase}/api/v1/projects/${projectId}/assets/${uploadBody.data.file}`;
    const assetResponse = await fetch(assetUrl, { headers: { "x-canvas-token": token } });
    const assetBytes = Buffer.from(await assetResponse.arrayBuffer());
    check("v1 资产可读取", assetResponse.status === 200 && assetBytes.equals(png));
    const integrity = await api("GET", `/projects/${projectId}/diagnostics/assets`);
    check("诊断接口返回资产完整性", integrity.status === 200 && typeof integrity.data?.total === "number");

    // 5. Vite + Chrome 真实渲染
    start("npm", ["--prefix", "web", "run", "dev", "--", "--port", String(webPort)], {
        shell: process.platform === "win32",
        env: { ...process.env, CANVAS_HOME: home, CANVAS_DAEMON_URL: daemonBase, CANVAS_TOKEN: token },
    });
    await waitFor(webBase);
    if (!fs.existsSync(chromePath)) throw new Error(`找不到 Chrome：${chromePath}`);

    const cdpPort = Number(process.env.E2E_CDP_PORT || 9456);
    chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${path.join(home, "chrome-profile")}`, "--window-size=1440,900", "about:blank"], { stdio: ["ignore", "pipe", "pipe"] });
    chrome.stderr.on("data", () => undefined);
    for (let i = 0; i < 100; i++) {
        try {
            if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break;
        } catch {
            /* not up */
        }
        await wait(200);
    }
    const tab = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${webBase}/canvas/${projectId}`)}`, { method: "PUT" }).then((r) => r.json());
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
    });
    let cdpId = 1;
    const pending = new Map();
    const exceptions = [];
    ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) {
            const entry = pending.get(message.id);
            pending.delete(message.id);
            clearTimeout(entry.timer);
            if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
            else entry.resolve(message.result);
        } else if (message.method === "Runtime.exceptionThrown") {
            exceptions.push(message.params?.exceptionDetails?.exception?.description || message.params?.exceptionDetails?.text);
        }
    };
    const cdp = (method, params = {}) => {
        const id = cdpId++;
        ws.send(JSON.stringify({ id, method, params }));
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`CDP ${method} timeout`));
            }, 30000);
            pending.set(id, { resolve, reject, timer });
        });
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Page.navigate", { url: `${webBase}/canvas/${projectId}` });
    await wait(5000);
    const evalJs = async (expression) => (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
    const body = String(await evalJs("document.body.innerText"));
    check("浏览器打开 E2E 画布", body.includes("E2E 画布"), body.slice(0, 300));
    const allImages = await evalJs("([...document.images].map((item) => ({ src: item.src, width: item.naturalWidth, height: item.naturalHeight, complete: item.complete })))");
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    const screenshot = path.join(artifacts, `e2e-${projectId}.png`);
    fs.writeFileSync(screenshot, Buffer.from(shot.data, "base64"));
    console.log(`screenshot: ${screenshot}`);
    console.log("images:", JSON.stringify(allImages));
    if (realGeneration) {
        const media = allImages.find((item) => item.width > 100 && item.height > 100);
        check("浏览器渲染真实资产", Boolean(media?.complete && media.width > 0), JSON.stringify(allImages));
    }
    check("浏览器无运行时异常", exceptions.length === 0, exceptions.join("\n"));
} catch (error) {
    console.error(error?.stack || error);
    process.exitCode = 1;
} finally {
    try { ws?.close(); } catch { /* ignore */ }
    try { chrome?.kill(); } catch { /* ignore */ }
    for (const child of children) killTree(child);
    await wait(500);
    try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* Windows 上可能仍被占用 */ }
}
