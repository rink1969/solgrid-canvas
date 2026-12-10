// 项目目录存储：projects/<id>/{project.json, canvas.json}
// canvas.json 是 JSON Canvas 1.0（nodes/edges），solgrid 扩展字段放 x-solgrid 命名空间。
// 这里不做任何旧数据兼容：dataURL 一律剥离（由资产层接管），见 AGENTS.md 架构铁律 1/2。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { imageSizeFromFile } from "./image-size.mjs";

export const FORMAT = "solgrid-canvas/1";
// 项目数据格式版本：后续结构变更时递增，并按版本做迁移
export const SCHEMA_VERSION = 1;

// 画布节点类型 → JSON Canvas 的四种标准类型
const TO_JSON_CANVAS = { text: "text", image: "file", video: "file", audio: "file", group: "group", whiteboard: "file", config: "text" };
const FROM_JSON_CANVAS = { text: "text", file: "image", group: "group", link: "text" };

function backupFile(file) {
    try {
        if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    } catch {
        /* 备份失败不阻塞保存 */
    }
}

function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
    return JSON.stringify(value);
}

function ensureDir(dir) {
    fs.mkdirSync(dir, { recursive: true });
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
    }
}

// 先写临时文件再 rename，避免进程中断留下半个文档
function writeJsonAtomic(file, value) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
    fs.renameSync(tmp, file);
}

// 递归剔除浏览器临时地址（data: / blob:）：画布文档里只允许 assetId / storageKey。
// blob: URL 只在创建它的标签页存活，写进文档等于写了个死链。
function stripDataUrls(value, counter) {
    if (typeof value === "string") {
        return value.startsWith("data:") || value.startsWith("blob:") ? (counter.n++, undefined) : value;
    }
    if (Array.isArray(value)) {
        const next = [];
        for (const item of value) {
            const cleaned = stripDataUrls(item, counter);
            if (cleaned !== undefined) next.push(cleaned);
        }
        return next;
    }
    if (value && typeof value === "object") {
        const next = {};
        for (const [key, item] of Object.entries(value)) {
            const cleaned = stripDataUrls(item, counter);
            if (cleaned !== undefined) next[key] = cleaned;
        }
        return next;
    }
    return value;
}

function nodeToJsonCanvas(node) {
    // 保持 JSON Canvas 1.0 的标准字段；原始类型/标题/生成参数进 x-solgrid
    const base = {
        id: node.id,
        type: TO_JSON_CANVAS[node.type] || "text",
        x: node.position?.x ?? 0,
        y: node.position?.y ?? 0,
        width: node.width ?? 320,
        height: node.height ?? 240,
        "x-solgrid": {
            nodeType: node.type,
            title: node.title,
            metadata: node.metadata || {},
        },
    };
    if (base.type === "text") base.text = node.metadata?.content || "";
    if (base.type === "file") base.file = node.metadata?.assetId || node.metadata?.storageKey || node.metadata?.previewStorageKey || "";
    return base;
}

function connectionToEdge(connection) {
    return { id: connection.id, fromNode: connection.fromNodeId, toNode: connection.toNodeId };
}

function normalizeApiUrls(value) {
    if (typeof value === "string") return value.split("/api/projects/").join("/api/v1/projects/");
    if (Array.isArray(value)) return value.map(normalizeApiUrls);
    if (value && typeof value === "object") {
        const next = {};
        for (const [key, item] of Object.entries(value)) next[key] = normalizeApiUrls(item);
        return next;
    }
    return value;
}

function fromJsonCanvasNode(raw) {
    const ext = raw["x-solgrid"] || {};
    return {
        id: raw.id,
        type: ext.nodeType || FROM_JSON_CANVAS[raw.type] || "text",
        title: ext.title || "",
        position: { x: raw.x ?? 0, y: raw.y ?? 0 },
        width: raw.width ?? 320,
        height: raw.height ?? 240,
        metadata: normalizeApiUrls(ext.metadata || {}),
    };
}

function fromEdge(edge) {
    return { id: edge.id, fromNodeId: edge.fromNode, toNodeId: edge.toNode };
}

function collectAssetFiles(value, projectId, files) {
    if (typeof value === "string") {
        const keyPrefix = `asset:${projectId}/`;
        const urlPrefix = `/api/projects/${projectId}/assets/`;
        if (value.startsWith(keyPrefix)) files.add(value.slice(keyPrefix.length).split(/[?#]/)[0]);
        const index = value.indexOf(urlPrefix);
        if (index >= 0) files.add(value.slice(index + urlPrefix.length).split(/[?#]/)[0]);
        return files;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectAssetFiles(item, projectId, files);
        return files;
    }
    if (value && typeof value === "object") {
        for (const item of Object.values(value)) collectAssetFiles(item, projectId, files);
    }
    return files;
}

export function createStore(root) {
    const projectsDir = path.join(root, "projects");

    function projectDir(id) {
        // id 只允许安全字符，防止路径穿越
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`invalid project id: ${id}`);
        return path.join(projectsDir, id);
    }

    // 尺寸修复使用文件头，和浏览器端图片探测解耦；按 mtime/size 缓存避免每次读盘。
    const imageSizeCache = new Map();
    function imageSizeForAsset(projectId, storageKey) {
        if (typeof storageKey !== "string" || !storageKey.startsWith(`asset:${projectId}/`)) return null;
        const file = path.join(projectsDir, projectId, "assets", path.basename(storageKey.slice(storageKey.indexOf("/") + 1)));
        try {
            const stat = fs.statSync(file);
            const key = `${file}:${stat.mtimeMs}:${stat.size}`;
            const cached = imageSizeCache.get(key);
            if (cached) return cached;
            const size = imageSizeFromFile(file);
            if (size) imageSizeCache.set(key, size);
            return size;
        } catch {
            return null;
        }
    }

    function repairImageDimensions(nodes, projectId) {
        return nodes.map((node) => {
            if (node.type !== "image" || !node.metadata?.storageKey) return node;
            const naturalWidth = Number(node.metadata.naturalWidth) || 0;
            const naturalHeight = Number(node.metadata.naturalHeight) || 0;
            // 只修复缺失或经典的 1024 兜底值，避免每次加载都重读正常图片
            if (naturalWidth > 0 && naturalHeight > 0 && !(naturalWidth === 1024 && naturalHeight === 1024)) return node;
            const size = imageSizeForAsset(projectId, node.metadata.storageKey);
            if (!size || (size.width === naturalWidth && size.height === naturalHeight)) return node;
            return { ...node, metadata: { ...node.metadata, naturalWidth: size.width, naturalHeight: size.height } };
        });
    }

    function readProject(id) {
        const dir = projectDir(id);
        const meta = readJson(path.join(dir, "project.json"));
        const canvas = readJson(path.join(dir, "canvas.json"));
        if (!meta || !canvas) return null;
        const schemaVersion = Number(meta.schemaVersion) || 1;
        if (schemaVersion > SCHEMA_VERSION) {
            throw Object.assign(new Error(`项目 ${id} 使用更高版本的数据格式 v${schemaVersion}，请升级 solgrid-canvas`), { code: "schema_too_new" });
        }
        const ext = canvas["x-solgrid"] || {};
        return {
            id: meta.id,
            title: meta.title,
            createdAt: meta.createdAt,
            updatedAt: meta.updatedAt,
            nodes: (() => {
                const nodes = (canvas.nodes || []).map(fromJsonCanvasNode);
                const groupIds = new Set(nodes.filter((node) => node.type === "group").map((node) => node.id));
                const cleaned = nodes.map((node) => { if (!node.metadata?.groupId || groupIds.has(node.metadata.groupId)) return node; const { groupId: _groupId, ...metadata } = node.metadata; return { ...node, metadata }; });
                return repairImageDimensions(cleaned, id);
            })(),
            connections: (canvas.edges || []).map(fromEdge),
            chatSessions: ext.chatSessions || [],
            activeChatId: ext.activeChatId ?? null,
            backgroundMode: meta.backgroundMode || "lines",
            showImageInfo: Boolean(meta.showImageInfo),
            showNodeLabels: Boolean(meta.showNodeLabels),
            viewport: meta.viewport || { x: 0, y: 0, k: 1 },
            rev: meta.rev || 0,
        };
    }

    function listProjects() {
        ensureDir(projectsDir);
        const projects = [];
        for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            try {
                const project = readProject(entry.name);
                if (project) projects.push(project);
            } catch {
                // 损坏或更高版本的项目在列表里跳过，不影响其它画布
            }
        }
        projects.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
        return projects;
    }

    function saveProject(id, input) {
        const dir = projectDir(id);
        ensureDir(path.join(dir, "assets"));
        const previous = readProject(id);
        const counter = { n: 0 };
        const nodes = normalizeApiUrls(stripDataUrls(Array.isArray(input.nodes) ? input.nodes : [], counter));
        const chatSessions = normalizeApiUrls(stripDataUrls(Array.isArray(input.chatSessions) ? input.chatSessions : [], counter));
        const now = new Date().toISOString();
        const title = String(input.title || "未命名画布");
        const backgroundMode = input.backgroundMode || "lines";
        const showImageInfo = Boolean(input.showImageInfo);
        const showNodeLabels = Boolean(input.showNodeLabels);
        const activeChatId = input.activeChatId ?? null;
        const connections = Array.isArray(input.connections) ? input.connections : [];
        // viewport 是 UI 状态：只有文档内容变化才推进 rev / updatedAt / 自动快照
        const documentChanged =
            !previous ||
            stableStringify(previous.nodes) !== stableStringify(nodes) ||
            stableStringify(previous.connections) !== stableStringify(connections) ||
            stableStringify(previous.chatSessions) !== stableStringify(chatSessions) ||
            (previous.activeChatId ?? null) !== activeChatId ||
            previous.title !== title ||
            (previous.backgroundMode || "lines") !== backgroundMode ||
            Boolean(previous.showImageInfo) !== showImageInfo ||
            Boolean(previous.showNodeLabels) !== showNodeLabels;
        if (documentChanged) maybeAutoSnapshot(previous);
        const rev = documentChanged ? (previous?.rev || 0) + 1 : previous?.rev || 0;
        const updatedAt = documentChanged ? input.updatedAt || now : previous?.updatedAt || input.updatedAt || now;

        const meta = {
            id,
            schemaVersion: SCHEMA_VERSION,
            title,
            createdAt: input.createdAt || previous?.createdAt || now,
            updatedAt,
            backgroundMode,
            showImageInfo,
            showNodeLabels,
            viewport: input.viewport || { x: 0, y: 0, k: 1 },
            rev,
        };
        const canvas = {
            "x-solgrid": { format: FORMAT, chatSessions, activeChatId },
            nodes: nodes.map(nodeToJsonCanvas),
            edges: connections.map(connectionToEdge),
        };

        // 保留上一版：写坏/半截文件时可回退（.bak 只留一份，够了）
        backupFile(path.join(dir, "project.json"));
        backupFile(path.join(dir, "canvas.json"));
        writeJsonAtomic(path.join(dir, "project.json"), meta);
        writeJsonAtomic(path.join(dir, "canvas.json"), canvas);
        return { rev, changed: documentChanged, stripped: counter.n, dir };
    }

    function cleanupOrphanAssets(id, { minAgeMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
        const project = readProject(id);
        if (!project) throw new Error("项目不存在");
        const referenced = new Set();
        collectAssetFiles(project.nodes, id, referenced);
        collectAssetFiles(project.chatSessions, id, referenced);
        const timelineFile = path.join(projectDir(id), "timeline.json");
        try {
            if (fs.existsSync(timelineFile)) collectAssetFiles(JSON.parse(fs.readFileSync(timelineFile, "utf8")), id, referenced);
        } catch {
            /* timeline 损坏时不要误删资产 */
            throw new Error("timeline.json 无法解析，已停止资产清理");
        }
        const dir = path.join(projectDir(id), "assets");
        if (!fs.existsSync(dir)) return { deleted: 0, kept: 0 };
        let deleted = 0;
        let kept = 0;
        for (const file of fs.readdirSync(dir)) {
            if (file.startsWith(".upload-")) continue;
            const absolute = path.join(dir, file);
            const stat = fs.statSync(absolute);
            if (!stat.isFile()) continue;
            if (referenced.has(file) || Date.now() - stat.mtimeMs < minAgeMs) {
                kept += 1;
                continue;
            }
            fs.rmSync(absolute, { force: true });
            deleted += 1;
        }
        return { deleted, kept };
    }

    function deleteProject(id) {
        const dir = projectDir(id);
        if (!fs.existsSync(dir)) return false;
        fs.rmSync(dir, { recursive: true, force: true });
        return true;
    }

    // ---- 回收站：删除项目改为整目录移动到 trash/，可恢复 ----
    const trashDir = path.join(root, "trash");

    function assertTrashId(trashId) {
        if (!/^[0-9]+-[A-Za-z0-9_-]{1,64}$/.test(String(trashId || ""))) throw new Error(`invalid trash id: ${trashId}`);
    }

    function trashProject(id) {
        const dir = projectDir(id);
        if (!fs.existsSync(dir)) return null;
        const project = readProject(id);
        ensureDir(trashDir);
        const deletedAt = new Date().toISOString();
        const trashId = `${Date.now()}-${id}`;
        const entryDir = path.join(trashDir, trashId);
        fs.renameSync(dir, entryDir);
        const meta = { trashId, projectId: id, title: project?.title || id, deletedAt, rev: project?.rev ?? 0 };
        writeJsonAtomic(path.join(trashDir, `${trashId}.json`), meta);
        return meta;
    }

    function listTrash() {
        ensureDir(trashDir);
        const entries = [];
        for (const entry of fs.readdirSync(trashDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const meta = readJson(path.join(trashDir, `${entry.name}.json`));
            if (meta) {
                entries.push(meta);
                continue;
            }
            const stat = fs.statSync(path.join(trashDir, entry.name));
            entries.push({ trashId: entry.name, projectId: entry.name.split("-").slice(1).join("-") || entry.name, title: entry.name, deletedAt: new Date(stat.mtimeMs).toISOString(), rev: 0 });
        }
        return entries.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
    }

    function restoreTrash(trashId) {
        assertTrashId(trashId);
        const entryDir = path.join(trashDir, String(trashId));
        const meta = readJson(path.join(trashDir, `${trashId}.json`));
        if (!meta || !fs.existsSync(entryDir)) return null;
        const target = projectDir(meta.projectId);
        if (fs.existsSync(target)) throw Object.assign(new Error("同名项目已存在，无法恢复"), { code: "project_exists" });
        fs.renameSync(entryDir, target);
        fs.rmSync(path.join(trashDir, `${trashId}.json`), { force: true });
        return readProject(meta.projectId);
    }

    function deleteTrash(trashId) {
        assertTrashId(trashId);
        const entryDir = path.join(trashDir, String(trashId));
        if (!fs.existsSync(entryDir)) return false;
        fs.rmSync(entryDir, { recursive: true, force: true });
        fs.rmSync(path.join(trashDir, `${trashId}.json`), { force: true });
        return true;
    }

    // 启动时清理超过保留期的回收站条目（默认 30 天，CANVAS_TRASH_DAYS 可调）
    function purgeTrash(days = 30) {
        ensureDir(trashDir);
        const cutoff = Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000;
        let purged = 0;
        for (const entry of listTrash()) {
            const entryDir = path.join(trashDir, entry.trashId);
            if (!fs.existsSync(entryDir)) continue;
            if (fs.statSync(entryDir).mtimeMs >= cutoff) continue;
            deleteTrash(entry.trashId);
            purged += 1;
        }
        return purged;
    }


    // ---- 版本快照：自动/手动保存画布文档，供回滚；资产仍走内容寻址，不复制 ----
    const SNAPSHOT_LIMIT = 50;
    const SNAPSHOT_AUTO_OPS = 20;
    const SNAPSHOT_AUTO_MS = 5 * 60 * 1000;
    const snapshotState = new Map(); // projectId -> { ops, last }

    function snapshotsDir(id) {
        return path.join(projectDir(id), ".snapshots");
    }

    function snapshotMeta(snapshot) {
        return { id: snapshot.id, name: snapshot.name || "", createdAt: snapshot.createdAt, reason: snapshot.reason, rev: snapshot.rev };
    }

    function assertSnapshotId(snapshotId) {
        if (!/^[0-9]+-[a-f0-9]{6}$/.test(String(snapshotId || ""))) throw new Error(`invalid snapshot id: ${snapshotId}`);
    }

    function listSnapshots(id) {
        const dir = snapshotsDir(id);
        if (!fs.existsSync(dir)) return [];
        const list = [];
        for (const entry of fs.readdirSync(dir)) {
            if (!entry.endsWith(".json")) continue;
            try {
                list.push(snapshotMeta(JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8"))));
            } catch {
                /* 跳过损坏快照 */
            }
        }
        return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }

    function trimSnapshots(id) {
        const list = listSnapshots(id);
        if (list.length <= SNAPSHOT_LIMIT) return;
        const overflow = list.length - SNAPSHOT_LIMIT;
        const removable = [...list.filter((item) => item.reason === "auto"), ...list.filter((item) => item.reason !== "auto")];
        for (const item of removable.slice(0, overflow)) {
            try {
                fs.rmSync(path.join(snapshotsDir(id), `${item.id}.json`), { force: true });
            } catch {
                /* 忽略 */
            }
        }
    }

    function writeSnapshot(project, { name = "", reason = "manual" } = {}) {
        if (!project) return null;
        const dir = snapshotsDir(project.id);
        ensureDir(dir);
        const id = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
        const snapshot = { id, name: String(name || "").slice(0, 60), createdAt: new Date().toISOString(), reason, rev: project.rev, project };
        writeJsonAtomic(path.join(dir, `${id}.json`), snapshot);
        trimSnapshots(project.id);
        return snapshotMeta(snapshot);
    }

    function maybeAutoSnapshot(previous) {
        if (!previous) return;
        const state = snapshotState.get(previous.id) || { ops: 0, last: 0 };
        state.ops += 1;
        const now = Date.now();
        const due = state.last > 0 && now - state.last >= SNAPSHOT_AUTO_MS;
        if (state.ops >= SNAPSHOT_AUTO_OPS || due) {
            try {
                writeSnapshot(previous, { reason: "auto" });
            } catch {
                /* 快照失败不影响保存 */
            }
            state.ops = 0;
            state.last = now;
        }
        snapshotState.set(previous.id, state);
    }

    function createSnapshot(id, options = {}) {
        return writeSnapshot(readProject(id), { name: options.name, reason: "manual" });
    }

    function readSnapshot(id, snapshotId) {
        assertSnapshotId(snapshotId);
        const file = path.join(snapshotsDir(id), `${snapshotId}.json`);
        if (!fs.existsSync(file)) return null;
        const snapshot = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!snapshot?.project || snapshot.project.id !== id) return null;
        return snapshot;
    }

    function restoreSnapshot(id, snapshotId) {
        const snapshot = readSnapshot(id, snapshotId);
        if (!snapshot) return null;
        // 回滚前先存一份当前状态，避免回滚本身不可逆
        try {
            writeSnapshot(readProject(id), { name: "回滚前自动保存", reason: "before-restore" });
        } catch {
            /* 忽略 */
        }
        saveProject(id, { ...snapshot.project, updatedAt: new Date().toISOString() });
        return readProject(id);
    }

    function deleteSnapshot(id, snapshotId) {
        assertSnapshotId(snapshotId);
        const file = path.join(snapshotsDir(id), `${snapshotId}.json`);
        if (!fs.existsSync(file)) return false;
        fs.rmSync(file, { force: true });
        return true;
    }

    // 启动自检：canvas.json 无法解析时尝试从 .bak 回退；坏文件保留为 .corrupt 供排查
    // 资产完整性：引用存在但文件缺失 / 文件存在但没被引用
    function checkAssets(id) {
        const project = readProject(id);
        if (!project) return null;
        const referenced = new Set();
        collectAssetFiles(project.nodes, id, referenced);
        collectAssetFiles(project.chatSessions, id, referenced);
        const assetsDir = path.join(projectDir(id), "assets");
        const missing = [];
        for (const file of referenced) {
            if (!fs.existsSync(path.join(assetsDir, file))) missing.push(file);
        }
        const orphans = [];
        if (fs.existsSync(assetsDir)) {
            for (const file of fs.readdirSync(assetsDir)) {
                if (file.startsWith(".upload-")) continue;
                if (!referenced.has(file)) orphans.push(file);
            }
        }
        return { total: referenced.size, missing, orphans };
    }

    function verifyProjects() {
        ensureDir(projectsDir);
        const issues = [];
        for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const canvasFile = path.join(projectsDir, entry.name, "canvas.json");
            if (!fs.existsSync(canvasFile)) {
                issues.push({ projectId: entry.name, action: "missing", detail: "缺少 canvas.json" });
                continue;
            }
            let document = null;
            let detail = "";
            try {
                const text = fs.readFileSync(canvasFile, "utf8");
                if (!text.trim()) throw new Error("空文件");
                document = JSON.parse(text);
                if (!document || !Array.isArray(document.nodes)) throw new Error("缺少 nodes 数组");
            } catch (error) {
                detail = error.message;
            }
            if (document) {
                const bad = document.nodes.filter((node) => !node || typeof node.id !== "string" || !Number.isFinite(node.x) || !Number.isFinite(node.y) || !Number.isFinite(node.width) || !Number.isFinite(node.height));
                if (bad.length) issues.push({ projectId: entry.name, action: "geometry", detail: `${bad.length} 个节点几何字段异常` });
                continue;
            }
            const bakFile = `${canvasFile}.bak`;
            try {
                const restored = JSON.parse(fs.readFileSync(bakFile, "utf8"));
                if (!restored || !Array.isArray(restored.nodes)) throw new Error("备份文件不可用");
                fs.copyFileSync(canvasFile, `${canvasFile}.corrupt`);
                fs.copyFileSync(bakFile, canvasFile);
                issues.push({ projectId: entry.name, action: "restored", detail });
            } catch {
                try {
                    fs.copyFileSync(canvasFile, `${canvasFile}.corrupt`);
                } catch {
                    /* 忽略 */
                }
                issues.push({ projectId: entry.name, action: "corrupt", detail });
            }
        }
        return issues;
    }

    return { root, projectsDir, trashDir, listProjects, readProject, saveProject, deleteProject, trashProject, listTrash, restoreTrash, deleteTrash, purgeTrash, listSnapshots, createSnapshot, restoreSnapshot, deleteSnapshot, verifyProjects, checkAssets, cleanupOrphanAssets };
}

export function hashId(text) {
    return crypto.createHash("sha256").update(text).digest("hex");
}
