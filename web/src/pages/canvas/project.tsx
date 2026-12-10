import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent as ReactChangeEvent, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Eye, Group, Video } from "lucide-react";
import { saveAs } from "file-saver";
import { useTranslation } from "react-i18next";

import { requestEdit, requestGeneration, requestImageQuestion } from "@/services/api/image";
import { cancelRun, createRun, listCatalog, listRuns, waitRun } from "@/services/api/solgrid";
import { estimateSpark, findToolPrice } from "@/lib/canvas/solgrid-cost";
import { parseRawBodyText, rawBodyEstimateInputs } from "@/lib/canvas/solgrid-raw-body";
import { daemonApi } from "@/services/api/daemon";
import { requestAudioGeneration, storeGeneratedAudio } from "@/services/api/audio";
import { createVideoGenerationTask, isVideoTaskFailed, storeGeneratedVideo, waitForVideoGenerationTask } from "@/services/api/video";
import { defaultConfig, useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { ensureImagePreview, uploadImage } from "@/services/image-storage";
import { assetKeyToUrl } from "@/services/api/assets";
import { setActiveProjectId } from "@/lib/canvas/active-project";
import { uploadMediaFile, type UploadedFile } from "@/services/file-storage";
import { nanoid } from "nanoid";
import { getDataUrlByteSize, readImageMeta } from "@/lib/image-utils";
import { imageReferenceLabel } from "@/lib/image-reference-prompt";
import { canvasThemes, type CanvasBackgroundMode } from "@/lib/canvas-theme";
import { useAssetStore } from "@/stores/use-asset-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { cropDataUrl, splitDataUrl, upscaleDataUrl } from "@/lib/canvas/canvas-image-data";
import { fitNodeSize, nodeSizeFromRatio } from "@/lib/canvas/canvas-node-size";
import { captureVideoFrame, type VideoFramePosition } from "@/lib/canvas/canvas-video-frame";
import { App, Button, Modal } from "antd";
import { DEFAULT_GROUP_COLOR, NODE_DEFAULT_SIZE, getNodeSpec } from "@/constant/canvas";
import { ActiveConnectionPath, ConnectionPath } from "@/components/canvas/canvas-connections";
import { CanvasConfigComposer } from "@/components/canvas/canvas-config-composer";
import { CanvasConfigNodePanel } from "@/components/canvas/canvas-config-node-panel";
import { CanvasNodeContextMenu } from "@/components/canvas/canvas-context-menu";
import { CanvasNodeAngleDialog, type CanvasImageAngleParams } from "@/components/canvas/canvas-node-angle-dialog";
import { CanvasNodeCropDialog, type CanvasImageCropRect } from "@/components/canvas/canvas-node-crop-dialog";
import { CanvasNodeMaskEditDialog, type CanvasImageMaskEditPayload } from "@/components/canvas/canvas-node-mask-edit-dialog";
import { CanvasVideoSegmentDialog } from "@/components/canvas/canvas-video-segment-dialog";
import { CanvasNodeSplitDialog, type CanvasImageSplitParams } from "@/components/canvas/canvas-node-split-dialog";
import { CanvasNodeUpscaleDialog, type CanvasImageUpscaleParams } from "@/components/canvas/canvas-node-upscale-dialog";
import { buildNodeGenerationContext, buildNodeGenerationInputs, buildNodeResponseMessages, hydrateNodeGenerationContext, type NodeGenerationInput } from "@/components/canvas/canvas-node-generation";
import { CanvasNodeHoverToolbar, CanvasNodeInfoModal } from "@/components/canvas/canvas-node-hover-toolbar";
import { CanvasSelectionToolbar } from "@/components/canvas/canvas-selection-toolbar";
import { InfiniteCanvas } from "@/components/canvas/infinite-canvas";
import { Minimap } from "@/components/canvas/canvas-mini-map";
import { CanvasNode } from "@/components/canvas/canvas-node";
import { CanvasNodePromptPanel, type CanvasNodeGenerationMode } from "@/components/canvas/canvas-node-prompt-panel";
import { CanvasHistoryDialog } from "@/components/canvas/canvas-history-dialog";
import { CanvasSearch } from "@/components/canvas/canvas-search";
import { CanvasLayoutCheckDialog } from "@/components/canvas/canvas-layout-check-dialog";
import { CanvasWhiteboardDialog } from "@/components/canvas/canvas-whiteboard-dialog";
import { CanvasErrorBoundary } from "@/components/canvas/canvas-error-boundary";
import { CanvasToolbar } from "@/components/canvas/canvas-toolbar";
import { AssetPickerModal, type InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { CanvasSidePanel } from "@/components/canvas/canvas-side-panel";
import { CanvasZoomControls } from "@/components/canvas/canvas-zoom-controls";
import { RunHistoryLauncher } from "@/components/canvas/run-history-launcher";
import { ApprovalCenter } from "@/components/canvas/approval-center";
import { useAgentStore } from "@/stores/use-agent-store";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { usePluginHost } from "@/pages/canvas/hooks/use-plugin-host";
import { buildCanvasResourceReferences, buildNodeMentionReferences, getGroupResourceNodes, isCanvasReferenceNode, type CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { exportCanvasProjects } from "@/lib/canvas/canvas-export";
import { applyNodeConfigPatch, audioMetadata, buildAudioGenerationMetadata, buildImageGenerationMetadata, createCanvasNode, imageMetadata, videoMetadata } from "@/lib/canvas/canvas-node-factory";
import { applyGroupSelection, applyUngroupSelection, canGroupSelectedNodes, canUngroupSelectedNodes, collectGroupMemberNodes, findContainingGroupId, findGroupDropTarget, focusViewportForNode, getConnectionTargetAnchor, getGroupWrapRect, nodeBounds, normalizeConnection } from "@/lib/canvas/canvas-node-geometry";
import {
    audioExtension,
    buildAngleLabel,
    buildAnglePrompt,
    buildGenerationConfig,
    findRetrySourceNode,
    generationReferenceUrls,
    getGenerationCount,
    getInputSummary,
    hasResumableVideoTask,
    hydrateAssistantImages,
    hydrateCanvasImages,
    imageExtension,
    isAudioFile,
    isGenerationCanceled,
    resetInterruptedGeneration,
    resolveMetadataReferences,
    sourceNodeReferenceImages,
} from "@/lib/canvas/canvas-generation-helpers";
import { getNodeDefinition, isBuiltinNodeType as isBuiltinType, useNodeRegistryVersion } from "@/lib/canvas/node-registry";
import { registerBuiltinNodes } from "@/components/canvas/nodes/builtin-nodes";
import { CanvasRefreshShell } from "@/components/canvas/canvas-refresh-shell";
import { CanvasTopBar } from "@/components/canvas/canvas-top-bar";
import { ConnectionCreateMenu, NodeCreateMenu, type PendingConnectionCreate } from "@/components/canvas/canvas-create-menus";
import {
    CanvasNodeType,
    type CanvasAssistantImage,
    type CanvasAssistantSession,
    type CanvasConnection,
    type CanvasNodeData,
    type CanvasNodeImage,
    type CanvasNodeText,
    type CanvasNodeMetadata,
    type CanvasNodeTypeId,
    type ConnectionHandle,
    type ContextMenuState,
    type Position,
    type SelectionBox,
    type ViewportTransform,
} from "@/types/canvas";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

// Register built-in nodes in the shared registry once when the module loads.
registerBuiltinNodes();

type CanvasClipboard = {
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
};

type ConnectionDropTarget = {
    nodeId: string | null;
    isNearNode: boolean;
};

type CanvasHistoryEntry = Pick<CanvasClipboard, "nodes" | "connections"> & {
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    backgroundMode: CanvasBackgroundMode;
    showImageInfo: boolean;
};

type CanvasGenerationRequest = {
    targetNodeId: string;
    originNodeId: string;
    runningNodeId: string;
    controller: AbortController;
};

const VIDEO_NODE_MAX_WIDTH = 420;
const VIDEO_NODE_MAX_HEIGHT = 420;
// Stable empty reference array prevents `... || []` from invalidating CanvasNode's React.memo on every render.
const EMPTY_REFERENCES: CanvasResourceReference[] = [];
const CONNECTION_HANDLE_HIT_RADIUS = 40;
const CONNECTION_NODE_HIT_PADDING = 32;
const NODE_STATUS_IDLE = "idle" as const;
const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

function applyGeneratedVideo(item: CanvasNodeData, video: UploadedFile, extra: CanvasNodeData["metadata"] = {}): CanvasNodeData {
    const videoSize = fitNodeSize(video.width || item.width, video.height || item.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
    return {
        ...item,
        width: videoSize.width,
        height: videoSize.height,
        position: { x: item.position.x + item.width / 2 - videoSize.width / 2, y: item.position.y + item.height / 2 - videoSize.height / 2 },
        metadata: { ...item.metadata, ...videoMetadata(video), ...extra },
    };
}

// 用函数而不是内联比较，避免 TypeScript 在提前 return 后把 mode 收窄成 text|audio
// daemon 是生成结果的唯一写入方：用它返回的文档覆盖"生成中/新产出"的节点，其余本地编辑保留
const SNAP_SCREEN_PX = 8;

// 拖动时的对象吸附：拿移动集合的左/中/右边与静止节点的对应边比较，取最近的一条参考线
function computeSnap(nodes: CanvasNodeData[], movedIds: Set<string>, dx: number, dy: number, scale: number) {
    const threshold = SNAP_SCREEN_PX / Math.max(0.05, scale);
    const moved = nodes.filter((node) => movedIds.has(node.id));
    const fixed = nodes.filter((node) => !movedIds.has(node.id));
    if (!moved.length || !fixed.length) return { dx, dy, guideX: null, guideY: null };
    const edgesX = (node: CanvasNodeData) => [node.position.x, node.position.x + node.width / 2, node.position.x + node.width];
    const edgesY = (node: CanvasNodeData) => [node.position.y, node.position.y + node.height / 2, node.position.y + node.height];
    let bestX: { delta: number; guide: number } | null = null;
    let bestY: { delta: number; guide: number } | null = null;
    for (const target of fixed) {
        const fixedX = edgesX(target);
        const fixedY = edgesY(target);
        for (const node of moved) {
            for (const value of edgesX({ ...node, position: { x: node.position.x + dx, y: node.position.y } })) {
                for (const anchor of fixedX) {
                    const delta = anchor - value;
                    if (Math.abs(delta) <= threshold && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, guide: anchor };
                }
            }
            for (const value of edgesY({ ...node, position: { x: node.position.x, y: node.position.y + dy } })) {
                for (const anchor of fixedY) {
                    const delta = anchor - value;
                    if (Math.abs(delta) <= threshold && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, guide: anchor };
                }
            }
        }
    }
    return { dx: dx + (bestX?.delta || 0), dy: dy + (bestY?.delta || 0), guideX: bestX?.guide ?? null, guideY: bestY?.guide ?? null };
}

function nextGroupTitle(nodes: CanvasNodeData[], base: string) {
    const used = new Set(nodes.filter((node) => node.type === CanvasNodeType.Group).map((node) => node.title || ""));
    let index = 1;
    while (used.has(`${base} ${index}`)) index += 1;
    return `${base} ${index}`;
}

const GROUP_LAYOUT_PADDING = 24;
const GROUP_LAYOUT_TOP = 52;
const GROUP_LAYOUT_GAP = 24;

// 按 groupLayout 排列成员：free 保持原位、grid 宫格、horizontal 单行、vertical 单列；排完重新包住组框
function layoutGroupChildren(nodes: CanvasNodeData[], groupId: string): CanvasNodeData[] {
    const group = nodes.find((node) => node.id === groupId && node.type === CanvasNodeType.Group);
    if (!group || group.metadata?.collapsed) return nodes;
    const members = nodes.filter((node) => node.type !== CanvasNodeType.Group && node.metadata?.groupId === groupId);
    if (!members.length) return nodes;
    const layout = group.metadata?.groupLayout || "free";
    if (layout === "free") return nodes;
    // 固定布局按当前空间位置排序：拖动成员越过邻居后即可换位
    const orderedMembers = members
        .map((node, index) => ({ node, index }))
        .sort((a, b) => {
            if (layout === "horizontal") return a.node.position.x - b.node.position.x || a.node.position.y - b.node.position.y || a.index - b.index;
            if (layout === "vertical") return a.node.position.y - b.node.position.y || a.node.position.x - b.node.position.x || a.index - b.index;
            return a.node.position.y - b.node.position.y || a.node.position.x - b.node.position.x || a.index - b.index;
        })
        .map((item) => item.node);
    const columns = layout === "horizontal" ? orderedMembers.length : layout === "vertical" ? 1 : Math.max(1, Math.ceil(Math.sqrt(orderedMembers.length)));
    const cellWidth = Math.max(...members.map((node) => node.width));
    const cellHeight = Math.max(...members.map((node) => node.height));
    const startX = group.position.x + GROUP_LAYOUT_PADDING;
    const startY = group.position.y + GROUP_LAYOUT_TOP;
    const positions = new Map<string, { x: number; y: number }>();
    orderedMembers.forEach((node, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        positions.set(node.id, {
            x: Math.round(startX + column * (cellWidth + GROUP_LAYOUT_GAP)),
            y: Math.round(startY + row * (cellHeight + GROUP_LAYOUT_GAP)),
        });
    });
    const arranged = nodes.map((node) => (positions.has(node.id) ? { ...node, position: positions.get(node.id) as { x: number; y: number } } : node));
    const arrangedMembers = arranged.filter((node) => positions.has(node.id));
    const wrap = getGroupWrapRect(arrangedMembers);
    return arranged.map((node) => (node.id === groupId ? { ...node, position: { x: wrap.x, y: wrap.y }, width: wrap.width, height: wrap.height } : node));
}

function setGroupCollapsedLocal(nodes: CanvasNodeData[], groupId: string, collapsed: boolean): CanvasNodeData[] {
    const group = nodes.find((node) => node.id === groupId && node.type === CanvasNodeType.Group);
    if (!group || group.metadata?.locked) return nodes;
    if (collapsed) return nodes.map((node) => (node.id === groupId ? { ...node, width: 280, height: 72, metadata: { ...node.metadata, collapsed: true } } : node));
    const members = nodes.filter((node) => node.type !== CanvasNodeType.Group && node.metadata?.groupId === groupId);
    if (!members.length) return nodes.map((node) => (node.id === groupId ? { ...node, width: 760, height: 480, metadata: { ...node.metadata, collapsed: false } } : node));
    const rect = getGroupWrapRect(members);
    return nodes.map((node) => (node.id === groupId ? { ...node, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height, metadata: { ...node.metadata, collapsed: false } } : node));
}

function refitGroupsLocal(nodes: CanvasNodeData[], groupIds: Iterable<string>): CanvasNodeData[] {
    const ids = groupIds instanceof Set ? groupIds : new Set(groupIds);
    if (!ids.size) return nodes;
    let next = nodes;
    for (const groupId of ids) {
        const index = next.findIndex((node) => node.id === groupId);
        if (index < 0) continue;
        const group = next[index];
        if (group.type !== CanvasNodeType.Group || group.metadata?.locked || group.metadata?.collapsed) continue;
        const members = next.filter((node) => node.type !== CanvasNodeType.Group && node.metadata?.groupId === groupId);
        if (!members.length) continue;
        const rect = getGroupWrapRect(members);
        if (next === nodes) next = [...nodes];
        next[index] = { ...group, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height };
    }
    return next;
}

function collectGroupIds(nodes: CanvasNodeData[], changedNodeIds: Set<string>): Set<string> {
    const groupIds = new Set<string>();
    for (const node of nodes) {
        if (!changedNodeIds.has(node.id)) continue;
        if (node.type !== CanvasNodeType.Group && node.metadata?.groupId) groupIds.add(node.metadata.groupId);
    }
    return groupIds;
}

function mergeGeneratedNodes(previous: CanvasNodeData[], fresh: CanvasNodeData[]) {
    const previousById = new Map(previous.map((node) => [node.id, node]));
    const freshIds = new Set(fresh.map((node) => node.id));
    const merged = fresh.map((node) => {
        const local = previousById.get(node.id);
        if (!local) return node;
        return local.metadata?.status === NODE_STATUS_LOADING ? node : local;
    });
    for (const node of previous) {
        if (!freshIds.has(node.id)) merged.push(node);
    }
    return merged;
}

// 页面刷新后：哪些 loading 节点其实还有 daemon 里的活跃 run
async function pendingSolgridNodeIds(projectId: string, nodes: CanvasNodeData[]) {
    const loading = nodes
        .filter((node) => node.metadata?.status === NODE_STATUS_LOADING && (node.type === CanvasNodeType.Image || node.type === CanvasNodeType.Video || node.type === CanvasNodeType.Audio))
        .map((node) => node.id);
    if (!loading.length) return new Set<string>();
    try {
        const runs = await listRuns(projectId, 100);
        const active = new Set(runs.filter((run) => ["queued", "submitting", "running"].includes(run.status)).map((run) => run.nodeId).filter(Boolean) as string[]);
        return new Set(loading.filter((id) => active.has(id)));
    } catch {
        return new Set<string>();
    }
}

function isSolgridGenerationMode(mode: CanvasNodeGenerationMode) {
    return mode === "image" || mode === "video" || mode === "audio";
}

function probeAudioMeta(url: string) {
    return new Promise<{ durationMs?: number }>((resolve) => {
        const audio = document.createElement("audio");
        const done = () => resolve({ durationMs: Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : undefined });
        audio.onloadedmetadata = done;
        audio.onerror = done;
        setTimeout(done, 5000);
        audio.src = url;
    });
}

function probeVideoMeta(url: string) {
    return new Promise<{ width: number; height: number; durationMs?: number }>((resolve) => {
        const video = document.createElement("video");
        const done = () => resolve({ width: video.videoWidth || 1280, height: video.videoHeight || 720, durationMs: Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : undefined });
        video.onloadedmetadata = done;
        video.onerror = done;
        setTimeout(done, 5000);
        video.src = url;
    });
}

export default function CanvasPage() {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return <CanvasRefreshShell />;

    return <InfiniteCanvasPage />;
}

function measureFocusFrame(container: HTMLDivElement | null, nodeId: string) {
    if (!container) return {};
    const nodeRect = container.querySelector<HTMLElement>(`[data-node-id="${nodeId}"]`)?.getBoundingClientRect();
    const panelRect = container.querySelector<HTMLElement>(`[data-node-id="${nodeId}"] [data-node-panel]`)?.getBoundingClientRect();
    const toolbarRect = document.querySelector<HTMLElement>(`[data-node-toolbar="${nodeId}"]`)?.getBoundingClientRect();
    const dockRect = document.querySelector<HTMLElement>("[data-canvas-bottom-toolbar]")?.getBoundingClientRect();
    const below = nodeRect && panelRect ? panelRect.bottom - nodeRect.bottom : 0;
    const above = nodeRect && toolbarRect ? nodeRect.top - toolbarRect.top : 0;
    return { above, below, bottomInset: dockRect && below > 0 ? Math.max(0, container.getBoundingClientRect().bottom - dockRect.top) : 0 };
}

function InfiniteCanvasPage() {
    const { message, modal } = App.useApp();
    const { t } = useTranslation();
    // Subscribe to the registry version so plugin registration changes rerender the canvas.
    const nodeRegistryVersion = useNodeRegistryVersion((state) => state.version);
    const params = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const projectId = params.id || "";
    const localAgentConnected = useAgentStore((state) => state.connected);
    const localAgentActivity = useAgentStore((state) => state.activity);
    const localAgentEnabled = useAgentStore((state) => state.enabled);
    const agentPanelOpen = useAgentStore((state) => state.panelOpen);
    const toggleAgentPanel = useAgentStore((state) => state.togglePanel);
    const openAgentPanel = useAgentStore((state) => state.openPanel);
    const containerRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const uploadTargetRef = useRef<{ nodeId?: string; position?: Position } | null>(null);
    const clipboardRef = useRef<CanvasClipboard | null>(null);
    const historyRef = useRef<{ past: CanvasHistoryEntry[]; future: CanvasHistoryEntry[] }>({ past: [], future: [] });
    const lastHistoryRef = useRef<CanvasHistoryEntry | null>(null);
    const historyCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const viewportSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Agent 临时视口：应用一次后跳过持久化，避免搬动用户的画布
    const skipViewportSaveRef = useRef(false);
    const applyingHistoryRef = useRef(false);
    const historyPausedRef = useRef(false);
    const rafRef = useRef<number | null>(null);
    const nodeDraggingRef = useRef(false);
    const dragRef = useRef<{
        isDraggingNode: boolean;
        hasMoved: boolean;
        startX: number;
        startY: number;
        // Keyed by node id so drag frames look positions up in O(1) instead of scanning the array per node.
        initialSelectedNodes: Map<string, { x: number; y: number }>;
        movedIds: Set<string>;
    }>({
        isDraggingNode: false,
        hasMoved: false,
        startX: 0,
        startY: 0,
        initialSelectedNodes: new Map(),
        movedIds: new Set(),
    });
    // 锁定节点拖动被拦时提示节流，避免刷屏
    const lockedHintAtRef = useRef(0);

    const config = useConfigStore((state) => state.config);
    const effectiveConfig = useEffectiveConfig();
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const addAsset = useAssetStore((state) => state.addAsset);
    const cleanupAssetImages = useAssetStore((state) => state.cleanupImages);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const createProject = useCanvasStore((state) => state.createProject);
    const openProject = useCanvasStore((state) => state.openProject);
    const updateProject = useCanvasStore((state) => state.updateProject);
    const renameProject = useCanvasStore((state) => state.renameProject);
    const deleteProjects = useCanvasStore((state) => state.deleteProjects);
    const currentProject = useCanvasStore((state) => state.projects.find((project) => project.id === projectId));
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [nodes, setNodes] = useState<CanvasNodeData[]>([]);
    const [connections, setConnections] = useState<CanvasConnection[]>([]);
    const [chatSessions, setChatSessions] = useState<CanvasAssistantSession[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [viewport, setViewport] = useState<ViewportTransform>({ x: 0, y: 0, k: 1 });
    const [canvasTool, setCanvasTool] = useState<"select" | "pan">("pan");
    const [size, setSize] = useState({ width: 1200, height: 720 });
    const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
    const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const [connectingParams, setConnectingParams] = useState<ConnectionHandle | null>(null);
    const [connectionTargetNodeId, setConnectionTargetNodeId] = useState<string | null>(null);
    const [pendingConnectionCreate, setPendingConnectionCreate] = useState<PendingConnectionCreate | null>(null);
    const [mouseWorld, setMouseWorld] = useState<Position>({ x: 0, y: 0 });
    const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [nodeCreatePosition, setNodeCreatePosition] = useState<Position | null>(null);
    const [runningNodeId, setRunningNodeId] = useState<string | null>(null);
    const [isMiniMapOpen, setIsMiniMapOpen] = useState(false);
    const [backgroundMode, setBackgroundMode] = useState<CanvasBackgroundMode>("lines");
    const [showImageInfo, setShowImageInfo] = useState(false);
    const [showNodeLabels, setShowNodeLabels] = useState(false);
    // 浏览模式：纯前端门，只拦 UI 写操作，不阻 MCP/Agent 写入（S02）
    const [browseMode, setBrowseMode] = useState(false);
    const browseModeRef = useRef(false);
    const toggleBrowseMode = useCallback(() => setBrowseMode((current) => !current), []);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [layoutCheckOpen, setLayoutCheckOpen] = useState(false);
    const [whiteboardNodeId, setWhiteboardNodeId] = useState<string | null>(null);
    const [whiteboardAspectOpen, setWhiteboardAspectOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    // Agent/daemon 远端改动：高亮受影响节点 5 秒，并在侧栏保留最近 20 条
    const [remoteHighlightIds, setRemoteHighlightIds] = useState<Set<string>>(new Set());
    const [snapGuides, setSnapGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
    const remoteHighlightTimerRef = useRef<number | null>(null);
    const [remoteChanges, setRemoteChanges] = useState<Array<{ id: string; at: string; origin: string; count: number; nodeIds: string[] }>>([]);
    useEffect(() => {
        browseModeRef.current = browseMode;
        if (!browseMode) return;
        setSelectedConnectionId(null);
        setContextMenu(null);
        setNodeCreatePosition(null);
        setDialogNodeId(null);
        setInfoNodeId(null);
        setCropNodeId(null);
        setMaskEditNodeId(null);
        setAngleNodeId(null);
        setPreviewNodeId(null);
        setSelectionBox(null);
        setConnecting(null);
        setPendingConnectionCreate(null);
    }, [browseMode]);
    const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [projectLoaded, setProjectLoaded] = useState(false);
    const [toolbarNodeId, setToolbarNodeId] = useState<string | null>(null);
    // 鼠标在节点标题上时隐藏悬浮工具条，避免它盖住重命名输入框
    const [titleHoverNodeId, setTitleHoverNodeId] = useState<string | null>(null);
    const [nodeImageSettingsOpen, setNodeImageSettingsOpen] = useState(false);
    const [dialogNodeId, setDialogNodeId] = useState<string | null>(null);
    const [infoNodeId, setInfoNodeId] = useState<string | null>(null);
    const [cropNodeId, setCropNodeId] = useState<string | null>(null);
    const [maskEditNodeId, setMaskEditNodeId] = useState<string | null>(null);
    const [segmentEditNodeId, setSegmentEditNodeId] = useState<string | null>(null);
    const [splitNodeId, setSplitNodeId] = useState<string | null>(null);
    const [upscaleNodeId, setUpscaleNodeId] = useState<string | null>(null);
    const [superResolveNodeId, setSuperResolveNodeId] = useState<string | null>(null);
    const [angleNodeId, setAngleNodeId] = useState<string | null>(null);
    const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
    const [hoverPreviewNodeId, setHoverPreviewNodeId] = useState<string | null>(null);
    const [previewImageId, setPreviewImageId] = useState<string | null>(null);
    const [titleEditing, setTitleEditing] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
    const [expandedBatchNodeIds, setExpandedBatchNodeIds] = useState<Set<string>>(new Set());
    const [isNodeDragging, setIsNodeDragging] = useState(false);
    const [isNodeResizing, setIsNodeResizing] = useState(false);
    const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null);
    const [referencePickerNodeId, setReferencePickerNodeId] = useState<string | null>(null);

    const nodesRef = useRef(nodes);
    const connectionsRef = useRef(connections);
    // 当前已经完成 restore 的项目 id；为空时禁止把上一张画布的状态写进新项目
    const loadedProjectIdRef = useRef("");
    // 远端（SSE/Agent）刷新文档时置位，跳过随之触发的本地回写
    const applyingRemoteRef = useRef(false);
    const selectedNodeIdsRef = useRef(selectedNodeIds);
    const viewportRef = useRef(viewport);
    const focusAnimRef = useRef<number | null>(null);
    const generateNodeRef = useRef<((nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => Promise<void>) | null>(null);
    const connectingParamsRef = useRef(connectingParams);
    const connectionTargetNodeIdRef = useRef(connectionTargetNodeId);
    const selectionBoxRef = useRef(selectionBox);
    const pendingConnectionCreateRef = useRef(pendingConnectionCreate);
    const generationRequestsRef = useRef(new Map<string, CanvasGenerationRequest>());
    // solgrid 生成：节点 -> runId，停止时要取消远端（否则平台继续计费）
    const solgridRunIdsRef = useRef(new Map<string, string>());
    // 刷新后仍在跑的节点：等 daemon 回填结果
    const pendingLoadingIdsRef = useRef<Set<string>>(new Set());
    const videoPollIdsRef = useRef(new Set<string>());

    const createHistoryEntry = useCallback(
        (): CanvasHistoryEntry => ({
            nodes: nodesRef.current,
            connections: connectionsRef.current,
            chatSessions,
            activeChatId,
            backgroundMode,
            showImageInfo,
        }),
        [activeChatId, backgroundMode, chatSessions, showImageInfo],
    );

    const cleanupCanvasFiles = useCallback(
        (extra?: unknown) => {
            cleanupAssetImages({ extra, history: historyRef.current, lastHistory: lastHistoryRef.current });
        },
        [cleanupAssetImages],
    );

    const startGenerationRequest = useCallback((targetNodeId: string, originNodeId: string, runningId = originNodeId, controller = new AbortController()) => {
        const previous = generationRequestsRef.current.get(targetNodeId);
        if (previous?.controller !== controller) previous?.controller.abort();
        generationRequestsRef.current.set(targetNodeId, { targetNodeId, originNodeId, runningNodeId: runningId, controller });
        return controller;
    }, []);

    const finishGenerationRequest = useCallback((targetNodeId: string, controller: AbortController) => {
        const request = generationRequestsRef.current.get(targetNodeId);
        if (request?.controller === controller) generationRequestsRef.current.delete(targetNodeId);
    }, []);

    const completeVideoNodeTask = useCallback(
        async (nodeId: string, config: Parameters<typeof buildGenerationConfig>[0], prompt: string, images: Parameters<typeof createVideoGenerationTask>[2], signal: AbortSignal, extra: CanvasNodeData["metadata"] = {}, videos: ReferenceVideo[] = [], audios: ReferenceAudio[] = []) => {
            const task = await createVideoGenerationTask(config, prompt, images, { signal, videos, audios });
            if (task.provider !== "plugin") {
                setNodes((prev) => prev.map((item) => (item.id === nodeId ? { ...item, metadata: { ...item.metadata, videoTaskId: task.id, videoTaskProvider: task.provider === "gemini" ? "gemini" : "openai", model: config.model } } : item)));
            }
            const video = await storeGeneratedVideo(await waitForVideoGenerationTask(config, task, { signal }));
            setNodes((prev) => prev.map((item) => (item.id === nodeId ? applyGeneratedVideo(item, video, { prompt, model: config.model, ...extra }) : item)));
        },
        [],
    );

    const pollVideoNodeTask = useCallback(
        async (node: CanvasNodeData, silent = false) => {
            const taskId = node.metadata?.videoTaskId;
            if (!taskId || node.metadata?.content || generationRequestsRef.current.has(node.id) || videoPollIdsRef.current.has(node.id)) return;
            videoPollIdsRef.current.add(node.id);
            let controller: AbortController | undefined;
            try {
                const generationConfig = buildGenerationConfig(effectiveConfig, node, "video");
                if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                    if (silent) {
                        setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: t("workbench.configFirst") } } : item)));
                        return;
                    }
                    openConfigDialog(true);
                    return;
                }
                setRunningNodeId(node.id);
                setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : item)));
                controller = startGenerationRequest(node.id, node.id, node.id);
                const video = await storeGeneratedVideo(await waitForVideoGenerationTask(generationConfig, { id: taskId, provider: node.metadata?.videoTaskProvider === "gemini" ? "gemini" : "openai", model: generationConfig.model }, { signal: controller.signal }));
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === node.id
                            ? applyGeneratedVideo(item, video, {
                                  prompt: item.metadata?.prompt,
                                  model: generationConfig.model,
                                  size: generationConfig.size,
                                  seconds: generationConfig.videoSeconds,
                                  vquality: generationConfig.vquality,
                                  generateAudio: generationConfig.videoGenerateAudio,
                                  watermark: generationConfig.videoWatermark,
                                  videoMode: generationConfig.videoMode,
                              })
                            : item,
                    ),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                message.error(errorDetails);
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === node.id
                            ? {
                                  ...item,
                                  metadata: {
                                      ...item.metadata,
                                      status: item.metadata?.content ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                                      errorDetails: item.metadata?.content ? undefined : errorDetails,
                                      ...(isVideoTaskFailed(error) ? { videoTaskId: undefined } : {}),
                                  },
                              }
                            : item,
                    ),
                );
            } finally {
                videoPollIdsRef.current.delete(node.id);
                if (controller) {
                    finishGenerationRequest(node.id, controller);
                    setRunningNodeId((current) => (current === node.id ? null : current));
                }
            }
        },
        [effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, startGenerationRequest, t],
    );

    const stopGenerationByRunningId = useCallback((runningId: string) => {
        const affectedNodeIds = new Set<string>();
        generationRequestsRef.current.forEach((request) => {
            if (request.runningNodeId !== runningId) return;
            request.controller.abort();
            generationRequestsRef.current.delete(request.targetNodeId);
            affectedNodeIds.add(request.targetNodeId);
            affectedNodeIds.add(request.originNodeId);
        });
        setRunningNodeId((current) => (current === runningId ? null : current));
        if (!affectedNodeIds.size) return;
        // solgrid 的 run 在 daemon 队列里，必须显式取消远端，否则平台继续跑并计费
        affectedNodeIds.forEach((nodeId) => {
            const runId = solgridRunIdsRef.current.get(nodeId);
            if (!runId) return;
            solgridRunIdsRef.current.delete(nodeId);
            void cancelRun(runId).catch(() => undefined);
        });
        setNodes((prev) =>
            prev.map((node) =>
                affectedNodeIds.has(node.id) && node.metadata?.status === NODE_STATUS_LOADING
                    ? {
                          ...node,
                          metadata: {
                              ...node.metadata,
                              status: NODE_STATUS_IDLE,
                              errorDetails: undefined,
                              images: node.metadata.images?.map((image) => (image.status === NODE_STATUS_LOADING ? { ...image, status: NODE_STATUS_ERROR, errorDetails: t("common.requestCanceled") } : image)),
                              texts: node.metadata.texts?.map((text) => (text.status === NODE_STATUS_LOADING ? { ...text, status: NODE_STATUS_ERROR, errorDetails: t("common.requestCanceled") } : text)),
                          },
                      }
                    : node,
            ),
        );
    }, [t]);

    const confirmStopGeneration = useCallback(
        (nodeId: string) => {
            modal.confirm({
                title: t("canvas.projectPage.stopTitle"),
                content: t("canvas.projectPage.stopDescription"),
                okText: t("canvas.projectPage.stop"),
                cancelText: t("canvas.projectPage.continue"),
                okButtonProps: { danger: true },
                onOk: () => stopGenerationByRunningId(nodeId),
            });
        },
        [modal, stopGenerationByRunningId, t],
    );

    // 切换项目时先同步清空上一张画布的状态，避免旧节点/会话在新 projectId 下被渲染或保存
    useLayoutEffect(() => {
        loadedProjectIdRef.current = "";
        pendingLoadingIdsRef.current = new Set();
        setProjectLoaded(false);
        setNodes([]);
        setConnections([]);
        setChatSessions([]);
        setActiveChatId(null);
    }, [projectId]);

    useEffect(() => {
        const handler = (event: Event) => {
            const detail = (event as CustomEvent<{ id: string; viewport: { x: number; y: number; k: number } }>).detail;
            if (!detail || detail.id !== projectId || !detail.viewport) return;
            skipViewportSaveRef.current = true;
            setViewport({ x: Number(detail.viewport.x) || 0, y: Number(detail.viewport.y) || 0, k: Math.max(0.05, Math.min(5, Number(detail.viewport.k) || 1)) });
        };
        window.addEventListener("canvas:agent.viewport", handler);
        return () => window.removeEventListener("canvas:agent.viewport", handler);
    }, [projectId]);

    useEffect(() => {
        const handler = (event: Event) => {
            const detail = (event as CustomEvent<{ id: string; rev?: number; origin: string; nodeIds: string[] }>).detail;
            if (!detail || detail.id !== projectId) return;
            const ids = (detail.nodeIds || []).slice(0, 500);
            if (!ids.length) return;
            if (detail.origin !== "agent" && detail.origin !== "daemon") return;
            setRemoteHighlightIds(new Set(ids));
            if (remoteHighlightTimerRef.current) window.clearTimeout(remoteHighlightTimerRef.current);
            remoteHighlightTimerRef.current = window.setTimeout(() => setRemoteHighlightIds(new Set()), 5000);
            setRemoteChanges((prev) => [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), origin: detail.origin, count: ids.length, nodeIds: ids }, ...prev].slice(0, 20));
        };
        window.addEventListener("canvas:remote.ops", handler);
        return () => window.removeEventListener("canvas:remote.ops", handler);
    }, [projectId]);
    useEffect(() => {
        if (!hydrated) return;
        let canceled = false;
        setProjectLoaded(false);
        const project = openProject(projectId);
        if (!project) {
            navigate("/canvas", { replace: true });
            return;
        }

        const restore = async () => {
            const keepLoading = await pendingSolgridNodeIds(projectId, project.nodes);
            const restoredNodes = await hydrateCanvasImages(resetInterruptedGeneration(project.nodes, keepLoading));
            const restoredSessions = await hydrateAssistantImages(project.chatSessions || []);
            if (canceled) return;
            pendingLoadingIdsRef.current = keepLoading;
            setNodes(restoredNodes);
            setConnections(project.connections);
            setChatSessions(restoredSessions);
            setActiveChatId(project.activeChatId || null);
            setBackgroundMode(project.backgroundMode);
            setShowImageInfo(project.showImageInfo || false);
            setShowNodeLabels(project.showNodeLabels || false);
            setViewport(project.viewport);
            historyRef.current = { past: [], future: [] };
            if (historyCommitTimerRef.current) {
                clearTimeout(historyCommitTimerRef.current);
                historyCommitTimerRef.current = null;
            }
            lastHistoryRef.current = {
                nodes: restoredNodes,
                connections: project.connections,
                chatSessions: restoredSessions,
                activeChatId: project.activeChatId || null,
                backgroundMode: project.backgroundMode,
                showImageInfo: project.showImageInfo || false,
            };
            setHistoryState({ canUndo: false, canRedo: false });
            loadedProjectIdRef.current = projectId;
            setProjectLoaded(true);
        };
        void restore();
        return () => {
            canceled = true;
        };
    }, [hydrated, navigate, openProject, projectId]);

    useEffect(() => {
        // 资产落在当前项目的 assets/；离开页面后回到 _inbox
        setActiveProjectId(projectId);
        return () => setActiveProjectId(null);
    }, [projectId]);

    // 刷新时还有活跃 run：轮询文档，daemon 写回结果后自动显示，不必手动再刷
    useEffect(() => {
        if (!projectLoaded) return;
        const loadingIds = [...pendingLoadingIdsRef.current];
        if (!loadingIds.length) return;
        let canceled = false;
        let timer: ReturnType<typeof setInterval> | null = null;
        const tick = async () => {
            try {
                const fresh = await daemonApi.getProject(projectId);
                if (canceled) return;
                setNodes((prev) => mergeGeneratedNodes(prev, fresh.nodes));
                setConnections(fresh.connections);
                const stillLoading = fresh.nodes.some((node) => loadingIds.includes(node.id) && node.metadata?.status === NODE_STATUS_LOADING);
                if (!stillLoading) {
                    pendingLoadingIdsRef.current = new Set();
                    if (timer) clearInterval(timer);
                }
            } catch {
                // daemon 不可用时保持原状，交给下一轮
            }
        };
        timer = setInterval(() => void tick(), 2500);
        void tick();
        return () => {
            canceled = true;
            if (timer) clearInterval(timer);
        };
    }, [projectLoaded, projectId]);

    useEffect(() => {
        if (!projectLoaded) return;
        nodesRef.current.filter(hasResumableVideoTask).forEach((node) => void pollVideoNodeTask(node, true));
        // Resume once after the current canvas is restored, not on later config identity changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectLoaded]);

    const commitHistoryEntry = useCallback(() => {
        const current = createHistoryEntry();
        const last = lastHistoryRef.current;
        if (!last) return;
        historyRef.current.past = [...historyRef.current.past.slice(-49), last];
        historyRef.current.future = [];
        setHistoryState({ canUndo: true, canRedo: false });
        lastHistoryRef.current = current;
    }, [createHistoryEntry]);

    useEffect(() => {
        if (!projectLoaded || applyingHistoryRef.current || historyPausedRef.current) return;
        const next = createHistoryEntry();
        const previous = lastHistoryRef.current;
        if (
            previous?.nodes === next.nodes &&
            previous.connections === next.connections &&
            previous.chatSessions === next.chatSessions &&
            previous.activeChatId === next.activeChatId &&
            previous.backgroundMode === next.backgroundMode &&
            previous.showImageInfo === next.showImageInfo
        )
            return;

        if (historyCommitTimerRef.current) clearTimeout(historyCommitTimerRef.current);
        historyCommitTimerRef.current = setTimeout(() => {
            historyCommitTimerRef.current = null;
            commitHistoryEntry();
        }, 180);

        return () => {
            if (historyCommitTimerRef.current) {
                clearTimeout(historyCommitTimerRef.current);
                historyCommitTimerRef.current = null;
            }
        };
    }, [activeChatId, backgroundMode, chatSessions, commitHistoryEntry, connections, createHistoryEntry, nodes, projectLoaded, showImageInfo]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (loadedProjectIdRef.current !== projectId) return;
        if (applyingRemoteRef.current) {
            applyingRemoteRef.current = false;
            return;
        }
        if (historyPausedRef.current) return;
        updateProject(projectId, { nodes, connections, chatSessions, activeChatId, backgroundMode, showImageInfo, showNodeLabels });
    }, [activeChatId, backgroundMode, chatSessions, connections, nodes, projectId, projectLoaded, showImageInfo, showNodeLabels, updateProject]);

    // 远端改动（Agent / 另一个标签页）会先落到 store，这里同步到画布本地状态，免手动刷新
    useEffect(() => {
        if (!projectLoaded || !currentProject) return;
        if (isNodeDragging || isNodeResizing) return;
        if (currentProject.nodes === nodesRef.current && currentProject.connections === connectionsRef.current) return;
        // 远端批次前先提交用户上一步，避免 Agent 改动与用户操作合并成一步历史
        if (historyCommitTimerRef.current) {
            clearTimeout(historyCommitTimerRef.current);
            historyCommitTimerRef.current = null;
            commitHistoryEntry();
        }
        applyingRemoteRef.current = true;
        setNodes(currentProject.nodes);
        setConnections(currentProject.connections);
        setSelectedNodeIds((prev) => new Set([...prev].filter((id) => currentProject.nodes.some((node) => node.id === id))));
    }, [commitHistoryEntry, currentProject, projectLoaded, isNodeDragging, isNodeResizing]);

    useEffect(() => {
        if (!dialogNodeId) setNodeImageSettingsOpen(false);
    }, [dialogNodeId]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (loadedProjectIdRef.current !== projectId) return;
        if (skipViewportSaveRef.current) {
            skipViewportSaveRef.current = false;
            if (viewportSaveTimerRef.current) {
                clearTimeout(viewportSaveTimerRef.current);
                viewportSaveTimerRef.current = null;
            }
            return;
        }
        if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        viewportSaveTimerRef.current = setTimeout(() => {
            updateProject(projectId, { viewport: viewportRef.current });
            viewportSaveTimerRef.current = null;
        }, 500);
        return () => {
            if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        };
    }, [projectId, projectLoaded, updateProject, viewport]);

    useLayoutEffect(() => {
        nodesRef.current = nodes;
        connectionsRef.current = connections;
        selectedNodeIdsRef.current = selectedNodeIds;
        viewportRef.current = viewport;
        connectingParamsRef.current = connectingParams;
        connectionTargetNodeIdRef.current = connectionTargetNodeId;
        pendingConnectionCreateRef.current = pendingConnectionCreate;
    }, [nodes, connections, selectedNodeIds, viewport, connectingParams, connectionTargetNodeId, pendingConnectionCreate]);

    useLayoutEffect(() => {
        selectionBoxRef.current = selectionBox;
    }, [selectionBox]);

    useEffect(() => {
        if (!projectLoaded) return;
        const el = containerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            setSize({ width: rect.width, height: rect.height });
        };

        updateSize();
        const resizeObserver = new ResizeObserver(updateSize);
        resizeObserver.observe(el);
        return () => resizeObserver.disconnect();
    }, [projectLoaded]);

    const screenToCanvas = useCallback((clientX: number, clientY: number) => {
        const rect = containerRef.current?.getBoundingClientRect();
        const currentViewport = viewportRef.current;
        const localX = clientX - (rect?.left || 0);
        const localY = clientY - (rect?.top || 0);

        return {
            x: (localX - currentViewport.x) / currentViewport.k,
            y: (localY - currentViewport.y) / currentViewport.k,
        };
    }, []);

    const getCanvasCenter = useCallback(() => {
        const rect = containerRef.current?.getBoundingClientRect();
        return screenToCanvas((rect?.left || 0) + (rect?.width || size.width) / 2, (rect?.top || 0) + (rect?.height || size.height) / 2);
    }, [screenToCanvas, size.height, size.width]);

    // 连续新建节点时沿右下方向错开，避免全部叠在同一个画布中心
    const getOpenNodePosition = useCallback(() => {
        const base = getCanvasCenter();
        const existing = nodesRef.current;
        for (let index = 0; index < 40; index += 1) {
            const point = { x: base.x + index * 44, y: base.y + index * 36 };
            if (!existing.some((node) => Math.abs(node.position.x - point.x) < 12 && Math.abs(node.position.y - point.y) < 12)) return point;
        }
        return base;
    }, [getCanvasCenter]);

    const setConnecting = useCallback((next: ConnectionHandle | null) => {
        connectingParamsRef.current = next;
        setConnectingParams(next);
        if (!next) {
            connectionTargetNodeIdRef.current = null;
            setConnectionTargetNodeId(null);
        }
    }, []);

    const keepNodeToolbar = useCallback(
        (nodeId: string) => {
            if (nodeDraggingRef.current || nodeImageSettingsOpen || !selectedNodeIdsRef.current.has(nodeId)) return;
            setToolbarNodeId(nodeId);
        },
        [nodeImageSettingsOpen],
    );

    const hideNodeToolbar = useCallback(() => {}, []);

    const connectNodes = useCallback(
        (current: ConnectionHandle, targetNodeId: string) => {
            if (current.nodeId === targetNodeId) return;

            const connection = normalizeConnection(current.nodeId, targetNodeId, nodesRef.current, current.handleType);
            if (!connection) {
                message.warning(t("canvas.projectPage.configConnection"));
                return;
            }
            const { fromNodeId, toNodeId } = connection;
            const exists = connectionsRef.current.some((conn) => conn.fromNodeId === fromNodeId && conn.toNodeId === toNodeId);
            if (!exists) {
                setConnections((prev) => [...prev, { id: `conn-${Date.now()}`, fromNodeId, toNodeId }]);
            }
            setContextMenu(null);
        },
        [message, t],
    );

    const createConnectedNode = useCallback(
        (type: CanvasNodeType.Image | CanvasNodeType.Text | CanvasNodeType.Config | CanvasNodeType.Video | CanvasNodeType.Audio, pending: PendingConnectionCreate) => {
            const metadata = type === CanvasNodeType.Config ? { model: effectiveConfig.imageModel || effectiveConfig.model, size: effectiveConfig.size, count: getGenerationCount(effectiveConfig.canvasImageCount || effectiveConfig.count) } : undefined;
            const newNode = createCanvasNode(type, pending.position, metadata);
            const connection = normalizeConnection(pending.connection.nodeId, newNode.id, [...nodesRef.current, newNode], pending.connection.handleType);
            if (!connection) {
                message.warning(t("canvas.projectPage.configConnection"));
                return;
            }
            setNodes((prev) => [...prev, newNode]);
            setConnections((prev) => [...prev, { id: nanoid(), ...connection }]);
            setSelectedNodeIds(new Set([newNode.id]));
            setSelectedConnectionId(null);
            if (type !== CanvasNodeType.Text && type !== CanvasNodeType.Audio) setDialogNodeId(newNode.id);
            setPendingConnectionCreate(null);
            setConnecting(null);
        },
        [effectiveConfig.canvasImageCount, effectiveConfig.count, effectiveConfig.imageModel, effectiveConfig.model, effectiveConfig.size, message, setConnecting, t],
    );

    const cancelPendingConnectionCreate = useCallback(() => {
        setPendingConnectionCreate(null);
        setConnecting(null);
    }, [setConnecting]);

    const getConnectionDropTarget = useCallback(
        (clientX: number, clientY: number, current: ConnectionHandle): ConnectionDropTarget => {
            const world = screenToCanvas(clientX, clientY);
            const scale = Math.max(viewportRef.current.k, 0.05);
            const padding = CONNECTION_NODE_HIT_PADDING / scale;
            const handleRadius = CONNECTION_HANDLE_HIT_RADIUS / scale;
            let isNearNode = false;
            let bestNodeId: string | null = null;
            let bestPriority = Number.POSITIVE_INFINITY;

            [...nodesRef.current]
                .reverse()
                .forEach((node) => {
                    const anchor = getConnectionTargetAnchor(node, current);
                    const dx = world.x - anchor.x;
                    const dy = world.y - anchor.y;
                    const hitsHandle = dx * dx + dy * dy <= handleRadius * handleRadius;
                    const hitsInside = world.x >= node.position.x && world.x <= node.position.x + node.width && world.y >= node.position.y && world.y <= node.position.y + node.height;
                    const hitsExpanded = world.x >= node.position.x - padding && world.x <= node.position.x + node.width + padding && world.y >= node.position.y - padding && world.y <= node.position.y + node.height + padding;

                    if (!hitsHandle && !hitsInside && !hitsExpanded) return;
                    isNearNode = true;
                    if (node.id === current.nodeId || !normalizeConnection(current.nodeId, node.id, nodesRef.current, current.handleType)) return;

                    const priority = hitsInside ? 0 : hitsHandle ? 1 : 2;
                    if (priority < bestPriority) {
                        bestNodeId = node.id;
                        bestPriority = priority;
                    }
                });

            return { nodeId: bestNodeId, isNearNode };
        },
        [screenToCanvas],
    );

    const viewBounds = useMemo(() => {
        const padding = 280;
        const rect = containerRef.current?.getBoundingClientRect();
        const width = rect?.width || size.width;
        const height = rect?.height || size.height;
        const left = -viewport.x / viewport.k - padding;
        const top = -viewport.y / viewport.k - padding;
        return { left, top, right: left + width / viewport.k + padding * 2, bottom: top + height / viewport.k + padding * 2 };
        // `nodes` keeps the container rect re-read on node changes, matching the previous behaviour when the container resizes without a size update.
    }, [nodes, size.height, size.width, viewport.k, viewport.x, viewport.y]);

    const collapsedGroupIds = useMemo(() => new Set(nodes.filter((node) => node.type === CanvasNodeType.Group && node.metadata?.collapsed).map((node) => node.id)), [nodes]);
    const hiddenMemberIds = useMemo(
        () => new Set(nodes.filter((node) => node.metadata?.groupId && collapsedGroupIds.has(node.metadata.groupId)).map((node) => node.id)),
        [collapsedGroupIds, nodes],
    );
    const visibleNodes = useMemo(
        () =>
            nodes.filter(
                (node) =>
                    !hiddenMemberIds.has(node.id) &&
                    node.position.x + node.width > viewBounds.left &&
                    node.position.x < viewBounds.right &&
                    node.position.y + node.height > viewBounds.top &&
                    node.position.y < viewBounds.bottom,
            ),
        [hiddenMemberIds, nodes, viewBounds],
    );

    const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

    // Connections are culled like nodes; a cubic curve stays inside its control-point hull, so endpoint bounds widened by the curvature is a safe test.
    const visibleConnections = useMemo(
        () =>
            connections.flatMap((connection) => {
                const from = nodeById.get(connection.fromNodeId);
                const to = nodeById.get(connection.toNodeId);
                if (!from || !to || hiddenMemberIds.has(from.id) || hiddenMemberIds.has(to.id)) return [];
                const startX = from.position.x + from.width;
                const startY = from.position.y + from.height / 2;
                const endX = to.position.x;
                const endY = to.position.y + to.height / 2;
                const curvature = Math.max(Math.abs(endX - startX) * 0.5, 50);
                const inView =
                    Math.max(startX + curvature, endX) > viewBounds.left && Math.min(startX, endX - curvature) < viewBounds.right && Math.max(startY, endY) > viewBounds.top && Math.min(startY, endY) < viewBounds.bottom;
                return inView ? [{ connection, from, to }] : [];
            }),
        [connections, hiddenMemberIds, nodeById, viewBounds],
    );
    // The toolbar follows a single selected node selected by click, creation, marquee, or keyboard.
    // It stays hidden for multi-selection and while isNodeDragging is true.
    const singleSelectedNodeId = selectedNodeIds.size === 1 ? Array.from(selectedNodeIds)[0] : null;
    const rawToolbarNode = (toolbarNodeId ? nodeById.get(toolbarNodeId) || null : null) || (singleSelectedNodeId ? nodeById.get(singleSelectedNodeId) || null : null);
    const toolbarNode = rawToolbarNode && rawToolbarNode.id === titleHoverNodeId ? null : rawToolbarNode;
    const whiteboardNode = whiteboardNodeId ? nodeById.get(whiteboardNodeId) || null : null;
    const whiteboardBaseNode = whiteboardNode?.metadata?.baseNodeId ? nodeById.get(whiteboardNode.metadata.baseNodeId) || null : null;
    const whiteboardHasPreview = Boolean(whiteboardNode?.metadata?.content);
    const whiteboardBlank = whiteboardNode?.metadata?.baseKind === "blank";
    const whiteboardWidth = Math.max(1, Math.round(whiteboardNode?.metadata?.canvasWidth || whiteboardBaseNode?.metadata?.naturalWidth || whiteboardNode?.width || 1024));
    const whiteboardHeight = Math.max(1, Math.round(whiteboardNode?.metadata?.canvasHeight || whiteboardBaseNode?.metadata?.naturalHeight || whiteboardNode?.height || 1024));
    const whiteboardBackgroundUrl = whiteboardHasPreview
        ? whiteboardNode?.metadata?.content
        : whiteboardBlank
          ? undefined
          : whiteboardBaseNode?.metadata?.content || (whiteboardBaseNode?.metadata?.storageKey ? assetKeyToUrl(whiteboardBaseNode.metadata.storageKey) : undefined);
    const infoNode = infoNodeId ? nodeById.get(infoNodeId) || null : null;
    const cropNode = cropNodeId ? nodeById.get(cropNodeId) || null : null;
    const maskEditNode = maskEditNodeId ? nodeById.get(maskEditNodeId) || null : null;
    const segmentEditNode = segmentEditNodeId ? nodeById.get(segmentEditNodeId) || null : null;
    const splitNode = splitNodeId ? nodeById.get(splitNodeId) || null : null;
    const upscaleNode = upscaleNodeId ? nodeById.get(upscaleNodeId) || null : null;
    const superResolveNode = superResolveNodeId ? nodeById.get(superResolveNodeId) || null : null;
    const angleNode = angleNodeId ? nodeById.get(angleNodeId) || null : null;
    const contextMenuNode = contextMenu?.type === "node" ? nodeById.get(contextMenu.nodeId) || null : null;
    const previewNode = previewNodeId ? nodeById.get(previewNodeId) || null : null;
    const previewContent = previewImageId ? previewNode?.metadata?.images?.find((image) => image.id === previewImageId)?.content : previewNode?.metadata?.content;
    const hasMultipleSelectedNodes = selectedNodeIds.size > 1;
    const selectedNodes = useMemo(() => nodes.filter((node) => selectedNodeIds.has(node.id)), [nodes, selectedNodeIds]);
    const canGroupSelection = canGroupSelectedNodes(selectedNodeIds, nodes);
    const canUngroupSelection = canUngroupSelectedNodes(selectedNodeIds, nodes);
    const activeNodeId = hasMultipleSelectedNodes ? null : hoveredNodeId || (selectedNodeIds.size === 1 ? Array.from(selectedNodeIds)[0] : null);
    const groupChildCountById = useMemo(() => {
        const map = new Map<string, number>();
        nodes.forEach((node) => {
            const groupId = node.metadata?.groupId;
            if (groupId) map.set(groupId, (map.get(groupId) || 0) + 1);
        });
        return map;
    }, [nodes]);
    const relatedHighlight = useMemo(() => {
        const nodeIds = new Set<string>();
        const connectionIds = new Set<string>();

        if (!activeNodeId) return { nodeIds, connectionIds };

        const addNode = (nodeId: string) => {
            nodeIds.add(nodeId);
            if (nodeById.get(nodeId)?.type === CanvasNodeType.Group) nodes.forEach((node) => node.metadata?.groupId === nodeId && nodeIds.add(node.id));
        };
        addNode(activeNodeId);
        connections.forEach((connection) => {
            if (connection.fromNodeId !== activeNodeId && connection.toNodeId !== activeNodeId) return;
            connectionIds.add(connection.id);
            addNode(connection.fromNodeId);
            addNode(connection.toNodeId);
        });

        return { nodeIds, connectionIds };
    }, [activeNodeId, connections, nodeById, nodes]);

    const configInputsById = useMemo(() => {
        const map = new Map<string, NodeGenerationInput[]>();
        nodes.forEach((node) => {
            if (node.type !== CanvasNodeType.Config) return;
            map.set(node.id, buildNodeGenerationInputs(node.id, nodes, connections));
        });
        return map;
    }, [connections, nodes]);
    const mentionReferencesByNodeId = useMemo(() => {
        const map = new Map<string, ReturnType<typeof buildNodeMentionReferences>>();
        nodes.forEach((node) => map.set(node.id, buildNodeMentionReferences(node, nodes, connections)));
        return map;
    }, [connections, nodes]);
    const connectedNodesByNodeId = useMemo(() => {
        const map = new Map<string, CanvasNodeData[]>();
        connections.forEach((connection) => {
            const source = nodeById.get(connection.fromNodeId);
            if (!source) return;
            const connected = map.get(connection.toNodeId);
            if (connected) connected.push(source);
            else map.set(connection.toNodeId, [source]);
        });
        return map;
    }, [connections, nodeById]);
    const referenceConnectedNodeIds = useMemo(() => new Set([referencePickerNodeId, ...(referencePickerNodeId ? connectedNodesByNodeId.get(referencePickerNodeId)?.flatMap((node) => node.type === CanvasNodeType.Group ? [node.id, ...getGroupResourceNodes(node.id, nodes).map((child) => child.id)] : [node.id]) || [] : [])].filter((id): id is string => Boolean(id))), [connectedNodesByNodeId, nodes, referencePickerNodeId]);
    const { pluginHost, renderPluginPanel, buildNodeToolbarItems } = usePluginHost({
        effectiveConfig,
        isAiConfigReady,
        openConfigDialog,
        theme,
        nodesRef,
        connectionsRef,
        viewportRef,
        setNodes,
        setDialogNodeId,
    });
    const sendNodeToAgent = useCallback((nodeId: string) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if (!node) return;
        // label 按整张画布编号（与 @ 提及列表同一套），避免单节点构造时序号恒为 1、多个 marker 撞名
        const reference = buildCanvasResourceReferences(nodesRef.current).find((item) => item.nodeId === node.id);
        if (!reference) return;
        const current = useAgentStore.getState().canvasReferences;
        if (!current.some((item) => item.nodeId === reference.nodeId)) {
            useAgentStore.getState().setAgentState({ canvasReferences: [...current, reference] });
        }
        useAgentStore.getState().openPanel();
        window.dispatchEvent(new CustomEvent("canvas:agent-focus-chat"));
        window.dispatchEvent(new CustomEvent("canvas:agent-reference", { detail: { reference } }));
        setContextMenu(null);
    }, []);

    const createNode = useCallback(
        (type: CanvasNodeTypeId, position?: Position) => {
            if (browseModeRef.current) return;
            const targetPosition = position || getOpenNodePosition();
            const configMetadata =
                type === CanvasNodeType.Config
                    ? {
                          model: effectiveConfig.imageModel || effectiveConfig.model,
                          size: effectiveConfig.size,
                          count: getGenerationCount(effectiveConfig.canvasImageCount || effectiveConfig.count),
                      }
                    : undefined;
            const newNode = createCanvasNode(type, targetPosition, configMetadata);
            if (type === CanvasNodeType.Group) {
                newNode.title = nextGroupTitle(nodesRef.current, t("canvas.node.group"));
                newNode.metadata = { ...newNode.metadata, groupColor: DEFAULT_GROUP_COLOR, groupLayout: "free" };
            }

            setNodes((prev) => [...prev, newNode]);
            setSelectedNodeIds(new Set([newNode.id]));
            setSelectedConnectionId(null);
            const definition = getNodeDefinition(type);
            // Display-only plugin nodes with hidePanel do not open a panel; custom Panels require autoOpenPanel on creation.
            // Plugin nodes declaring useBuiltinPanel open the built-in generation panel on creation, like image nodes.
            // Built-in image, video, and config nodes retain their existing open-on-create behavior.
            const wantsPanel = definition?.hidePanel
                ? false
                : definition?.Panel
                  ? Boolean(definition.autoOpenPanel)
                  : definition?.useBuiltinPanel
                    ? true
                    : isBuiltinType(type) && type !== CanvasNodeType.Text && type !== CanvasNodeType.Audio && type !== CanvasNodeType.Group;
            if (wantsPanel) setDialogNodeId(newNode.id);
            return newNode;
        },
        [effectiveConfig.canvasImageCount, effectiveConfig.count, effectiveConfig.imageModel, effectiveConfig.model, effectiveConfig.size, getOpenNodePosition, t],
    );

    const openWhiteboard = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node || node.type !== CanvasNodeType.Whiteboard) return;
            if (browseModeRef.current) {
                message.info(t("canvas.browse.readOnlyHint"));
                return;
            }
            if (node.metadata?.locked) {
                message.warning(t("canvas.node.lockedDragHint"));
                return;
            }
            // 从上游图片连到白板时，把该图片作为底图；不要求用户再拖一次
            if (!node.metadata?.baseNodeId && !node.metadata?.content) {
                const source = connectionsRef.current
                    .filter((edge) => edge.toNodeId === nodeId)
                    .map((edge) => nodesRef.current.find((item) => item.id === edge.fromNodeId && item.type === CanvasNodeType.Image && (item.metadata?.content || item.metadata?.storageKey)))
                    .find(Boolean);
                if (source) {
                    setNodes((prev) =>
                        prev.map((item) =>
                            item.id === nodeId
                                ? {
                                      ...item,
                                      metadata: {
                                          ...item.metadata,
                                          baseKind: "image",
                                          baseNodeId: source.id,
                                          baseStorageKey: source.metadata?.storageKey,
                                          canvasWidth: Math.max(1, Math.round(source.metadata?.naturalWidth || source.width)),
                                          canvasHeight: Math.max(1, Math.round(source.metadata?.naturalHeight || source.height)),
                                      },
                                  }
                                : item,
                        ),
                    );
                }
            }
            setWhiteboardNodeId(nodeId);
        },
        [message, t],
    );

    const saveWhiteboard = useCallback(
        async (blob: Blob, size: { width: number; height: number }) => {
            const nodeId = whiteboardNodeId;
            if (!nodeId) return;
            const uploaded = await uploadImage(blob);
            setNodes((prev) =>
                prev.map((node) => {
                    if (node.id !== nodeId) return node;
                    const fitted = fitNodeSize(size.width, size.height, 340, 340);
                    const centerX = node.position.x + node.width / 2;
                    const centerY = node.position.y + node.height / 2;
                    return {
                        ...node,
                        position: { x: centerX - fitted.width / 2, y: centerY - fitted.height / 2 },
                        width: fitted.width,
                        height: fitted.height,
                        metadata: {
                            ...node.metadata,
                            content: uploaded.url,
                            storageKey: uploaded.storageKey,
                            previewStorageKey: uploaded.storageKey,
                            naturalWidth: size.width,
                            naturalHeight: size.height,
                            canvasWidth: size.width,
                            canvasHeight: size.height,
                            status: "success",
                            errorDetails: undefined,
                        },
                    };
                }),
            );
            setWhiteboardNodeId(null);
        },
        [whiteboardNodeId],
    );

    const addBlankWhiteboard = useCallback(
        (width: number, height: number) => {
            const node = createNode(CanvasNodeType.Whiteboard);
            if (!node) return;
            const fitted = fitNodeSize(width, height, 340, 340);
            setNodes((prev) =>
                prev.map((item) =>
                    item.id === node.id
                        ? { ...item, width: fitted.width, height: fitted.height, metadata: { ...item.metadata, baseKind: "blank", canvasWidth: width, canvasHeight: height } }
                        : item,
                ),
            );
            setWhiteboardAspectOpen(false);
            setWhiteboardNodeId(node.id);
        },
        [createNode],
    );

    const createWhiteboardFromImage = useCallback((image: CanvasNodeData) => {
        if (!image.metadata?.content && !image.metadata?.storageKey) return;
        const width = Math.max(1, Math.round(image.metadata.naturalWidth || image.width));
        const height = Math.max(1, Math.round(image.metadata.naturalHeight || image.height));
        const created = createCanvasNode(CanvasNodeType.Whiteboard, { x: image.position.x + image.width + 96 + NODE_DEFAULT_SIZE[CanvasNodeType.Whiteboard].width / 2, y: image.position.y + image.height / 2 }, {
            status: "idle",
            baseKind: "image",
            baseNodeId: image.id,
            baseStorageKey: image.metadata.storageKey,
            canvasWidth: width,
            canvasHeight: height,
        });
        setNodes((prev) => [...prev, created]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: image.id, toNodeId: created.id }]);
        setSelectedNodeIds(new Set([created.id]));
        setSelectedConnectionId(null);
        setToolbarNodeId(created.id);
        setDialogNodeId(null);
        setWhiteboardNodeId(created.id);
    }, []);

    const deleteNodes = useCallback(
        (ids: Set<string>) => {
            if (browseModeRef.current) {
                message.info(t("canvas.browse.readOnlyHint"));
                return;
            }
            if (!ids.size) return;
            // 锁定几何的节点、锁定组的成员不允许删除；给出可见原因
            const lockedGroupIds = new Set(nodesRef.current.filter((node) => node.type === CanvasNodeType.Group && node.metadata?.locked).map((node) => node.id));
            const lockedIds = new Set(nodesRef.current.filter((node) => ids.has(node.id) && (node.metadata?.locked || (node.metadata?.groupId && lockedGroupIds.has(node.metadata.groupId)))).map((node) => node.id));
            const removeIds = new Set([...ids].filter((id) => !lockedIds.has(id)));
            if (lockedIds.size) message.warning(t("canvas.node.lockedDeleteHint", { count: lockedIds.size }));
            if (!removeIds.size) return;
            const allIds = new Set(removeIds);
            const removedNodes = nodesRef.current.filter((node) => allIds.has(node.id));
            const removedEdges = connectionsRef.current.filter((edge) => allIds.has(edge.fromNodeId) || allIds.has(edge.toNodeId));
            setNodes((prev) => {
                const removedGroupIds = new Set(prev.filter((node) => allIds.has(node.id)).map((node) => node.metadata?.groupId).filter((groupId): groupId is string => Boolean(groupId)));
                const next = prev.filter((node) => !allIds.has(node.id));
                const cleaned = next.map((node) => {
                    const groupId = node.metadata?.groupId;
                    if (groupId && allIds.has(groupId)) return { ...node, metadata: { ...node.metadata, groupId: undefined } };
                    return node;
                });
                return refitGroupsLocal(cleaned, removedGroupIds);
            });
            setConnections((prev) => prev.filter((conn) => !allIds.has(conn.fromNodeId) && !allIds.has(conn.toNodeId)));
            setSelectedNodeIds(new Set());
            setSelectedConnectionId(null);
            setHoveredNodeId((current) => (current && allIds.has(current) ? null : current));
            setToolbarNodeId((current) => (current && allIds.has(current) ? null : current));
            setDialogNodeId((current) => (current && allIds.has(current) ? null : current));
            setInfoNodeId((current) => (current && allIds.has(current) ? null : current));
            setCropNodeId((current) => (current && allIds.has(current) ? null : current));
            setMaskEditNodeId((current) => (current && allIds.has(current) ? null : current));
            setAngleNodeId((current) => (current && allIds.has(current) ? null : current));
            setPreviewNodeId((current) => (current && allIds.has(current) ? null : current));
            setRunningNodeId((current) => (current && allIds.has(current) ? null : current));
            setReferencePickerNodeId((current) => (current && allIds.has(current) ? null : current));
            setExpandedBatchNodeIds((current) => new Set([...current].filter((nodeId) => !allIds.has(nodeId))));
            setContextMenu((current) => (current?.type === "node" && allIds.has(current.nodeId) ? null : current));
            if (removedNodes.length) {
                const undoDelete = () => {
                    setNodes((prev) => [...prev, ...removedNodes.filter((node) => !prev.some((item) => item.id === node.id))]);
                    setConnections((prev) => [...prev, ...removedEdges.filter((edge) => !prev.some((item) => item.id === edge.id))]);
                };
                message.open({
                    type: "warning",
                    duration: 6,
                    content: (
                        <span>
                            {t("canvas.node.deletedToast", { count: removedNodes.length })}
                            <button type="button" className="ml-2 font-medium underline" onClick={undoDelete}>
                                {t("canvas.node.undoDelete")}
                            </button>
                        </span>
                    ),
                });
            }
            cleanupCanvasFiles({ projectId, nodes: nodesRef.current.filter((node) => !allIds.has(node.id)), chatSessions });
        },
        [chatSessions, cleanupCanvasFiles, message, projectId, t],
    );

    const groupSelection = useCallback(() => {
        const selectedIds = selectedNodeIdsRef.current;
        const lockedGroupIds = new Set(nodesRef.current.filter((node) => node.type === CanvasNodeType.Group && node.metadata?.locked).map((node) => node.id));
        const blocked = nodesRef.current.some((node) => selectedIds.has(node.id) && (node.metadata?.locked || (node.metadata?.groupId && lockedGroupIds.has(node.metadata.groupId))));
        if (blocked) {
            message.warning(t("canvas.node.groupLockedHint"));
            return;
        }
        const members = collectGroupMemberNodes(selectedIds, nodesRef.current);
        if (members.length < 2) return;
        const rect = getGroupWrapRect(members);
        const createdBase = createCanvasNode(CanvasNodeType.Group, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, { groupLayout: "free", groupColor: DEFAULT_GROUP_COLOR });
        const created = { ...createdBase, title: nextGroupTitle(nodesRef.current, t("canvas.node.group")) };
        const result = applyGroupSelection(selectedIds, nodesRef.current, connectionsRef.current, { ...created, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height, metadata: { ...created.metadata, groupLayout: "free", groupColor: DEFAULT_GROUP_COLOR } });
        if (!result) return;
        setNodes(layoutGroupChildren(result.nodes, result.selectedIds[0]));
        setConnections(result.connections);
        setSelectedNodeIds(new Set(result.selectedIds));
        setSelectedConnectionId(null);
        setToolbarNodeId(result.selectedIds[0] || null);
        setDialogNodeId(null);
        setContextMenu(null);
    }, []);

    const toggleGroupCollapsed = useCallback((groupId: string) => {
        setNodes((prev) => {
            const group = prev.find((node) => node.id === groupId && node.type === CanvasNodeType.Group);
            return group ? setGroupCollapsedLocal(prev, groupId, !group.metadata?.collapsed) : prev;
        });
        setSelectedNodeIds(new Set([groupId]));
        setContextMenu(null);
    }, []);

    const changeGroupLayout = useCallback((groupId: string, layout: "free" | "grid" | "horizontal" | "vertical") => {
        setNodes((prev) => {
            const next = prev.map((node) => (node.id === groupId ? { ...node, metadata: { ...node.metadata, groupLayout: layout } } : node));
            return layoutGroupChildren(next, groupId);
        });
        setContextMenu(null);
    }, []);

    const changeGroupColor = useCallback((groupId: string, groupColor: string) => {
        setNodes((prev) => prev.map((node) => (node.id === groupId ? { ...node, metadata: { ...node.metadata, groupColor } } : node)));
        setContextMenu(null);
    }, [t]);

    const ungroupSelection = useCallback((ids?: Set<string>) => {
        const targetIds = ids || selectedNodeIdsRef.current;
        const lockedGroupIds = new Set(nodesRef.current.filter((node) => node.type === CanvasNodeType.Group && node.metadata?.locked).map((node) => node.id));
        const blocked = nodesRef.current.some((node) => targetIds.has(node.id) && (node.metadata?.locked || (node.metadata?.groupId && lockedGroupIds.has(node.metadata.groupId))));
        if (blocked) {
            message.warning(t("canvas.node.groupLockedHint"));
            return;
        }
        const result = applyUngroupSelection(targetIds, nodesRef.current, connectionsRef.current);
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        setSelectedNodeIds(new Set(result.selectedIds));
        setSelectedConnectionId(null);
        setToolbarNodeId(result.selectedIds.length === 1 ? result.selectedIds[0] : null);
        setDialogNodeId(null);
        setContextMenu(null);
    }, []);

    const deleteConnection = useCallback((connectionId: string) => {
        setConnections((prev) => prev.filter((conn) => conn.id !== connectionId));
        setSelectedConnectionId((current) => (current === connectionId ? null : current));
        setContextMenu((current) => (current?.type === "connection" && current.connectionId === connectionId ? null : current));
    }, []);

    const disconnectNodeReference = useCallback((fromNodeId: string, toNodeId: string) => {
        setConnections((prev) => prev.filter((connection) => connection.fromNodeId !== fromNodeId || connection.toNodeId !== toNodeId));
    }, []);

    const startNodeReferenceSelection = useCallback((nodeId: string) => {
        setReferencePickerNodeId(nodeId);
        setSelectedNodeIds(new Set([nodeId]));
        setSelectedConnectionId(null);
        setDialogNodeId(null);
    }, []);

    const exitNodeReferenceSelection = useCallback(() => {
        if (!referencePickerNodeId) return;
        setSelectedNodeIds(new Set([referencePickerNodeId]));
        setDialogNodeId(referencePickerNodeId);
        setReferencePickerNodeId(null);
    }, [referencePickerNodeId]);

    const selectNodeReference = useCallback((fromNodeId: string) => {
        if (!referencePickerNodeId || referenceConnectedNodeIds.has(fromNodeId)) return;
        const source = nodesRef.current.find((node) => node.id === fromNodeId);
        if (!source || !isCanvasReferenceNode(source, nodesRef.current)) return;
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId, toNodeId: referencePickerNodeId }]);
    }, [referenceConnectedNodeIds, referencePickerNodeId]);

    useEffect(() => {
        if (!referencePickerNodeId) return;
        const exit = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            exitNodeReferenceSelection();
        };
        window.addEventListener("keydown", exit, true);
        return () => window.removeEventListener("keydown", exit, true);
    }, [exitNodeReferenceSelection, referencePickerNodeId]);

    const deselectCanvas = useCallback(() => {
        cancelPendingConnectionCreate();
        setSelectedNodeIds(new Set());
        setSelectedConnectionId(null);
        setContextMenu(null);
        setSelectionBox(null);
        setHoveredNodeId(null);
        setToolbarNodeId(null);
        setDialogNodeId(null);
    }, [cancelPendingConnectionCreate]);

    const clearCanvas = useCallback(() => {
        setNodes([]);
        setConnections([]);
        setInfoNodeId(null);
        setCropNodeId(null);
        setMaskEditNodeId(null);
        setAngleNodeId(null);
        setPreviewNodeId(null);
        setRunningNodeId(null);
        deselectCanvas();
        setClearConfirmOpen(false);
        cleanupCanvasFiles({ projectId, nodes: [], chatSessions: [] });
    }, [cleanupCanvasFiles, deselectCanvas, projectId]);

    const duplicateNode = useCallback((nodeId: string) => {
        const source = nodesRef.current.find((node) => node.id === nodeId);
        if (!source) return;

        const id = `${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const next: CanvasNodeData = {
            ...source,
            id,
            title: `${source.title} Copy`,
            position: { x: source.position.x + 36, y: source.position.y + 36 },
        };
        const referenceConnections = connectionsRef.current.filter((connection) => connection.toNodeId === nodeId).map((connection) => ({ ...connection, id: nanoid(), toNodeId: id }));

        setNodes((prev) => [...prev, next]);
        setConnections((prev) => [...prev, ...referenceConnections]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        if (next.type !== CanvasNodeType.Group) setDialogNodeId(id);
    }, []);

    const copySelectedNodes = useCallback(() => {
        const selectedIds = selectedNodeIdsRef.current;
        if (!selectedIds.size) return;

        const copiedNodes = nodesRef.current
            .filter((node) => selectedIds.has(node.id))
            .map((node) => ({
                ...node,
                position: { ...node.position },
                metadata: node.metadata ? { ...node.metadata } : undefined,
            }));

        if (!copiedNodes.length) return;

        clipboardRef.current = {
            nodes: copiedNodes,
            connections: connectionsRef.current.filter((connection) => selectedIds.has(connection.toNodeId)).map((connection) => ({ ...connection })),
        };
    }, []);

    const pasteCopiedNodes = useCallback(() => {
        if (browseModeRef.current) return false;
        const clipboard = clipboardRef.current;
        if (!clipboard?.nodes.length) return false;

        const center = getCanvasCenter();
        const bounds = clipboard.nodes.reduce(
            (acc, node) => ({
                left: Math.min(acc.left, node.position.x),
                top: Math.min(acc.top, node.position.y),
                right: Math.max(acc.right, node.position.x + node.width),
                bottom: Math.max(acc.bottom, node.position.y + node.height),
            }),
            { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
        );
        const dx = center.x - (bounds.left + bounds.right) / 2;
        const dy = center.y - (bounds.top + bounds.bottom) / 2;
        const idMap = new Map<string, string>();
        const nextNodes = clipboard.nodes.map((node, index) => {
            const id = `${node.type}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;
            idMap.set(node.id, id);
            return {
                ...node,
                id,
                title: node.title.endsWith(" Copy") ? node.title : `${node.title} Copy`,
                position: {
                    x: node.position.x + dx,
                    y: node.position.y + dy,
                },
                metadata: node.metadata ? { ...node.metadata } : undefined,
            };
        });

        const pastedNodes = nextNodes.map((node) => {
            const groupId = node.metadata?.groupId;
            if (!groupId) return node;
            return { ...node, metadata: { ...node.metadata, groupId: idMap.get(groupId) } };
        });

        const nextConnections = clipboard.connections.flatMap((connection, index) => {
            const toNodeId = idMap.get(connection.toNodeId);
            if (!toNodeId) return [];
            return [
                {
                    ...connection,
                    id: `conn-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
                    fromNodeId: idMap.get(connection.fromNodeId) ?? connection.fromNodeId,
                    toNodeId,
                },
            ];
        });

        setNodes((prev) => [...prev, ...pastedNodes]);
        setConnections((prev) => [...prev, ...nextConnections]);
        setSelectedNodeIds(new Set(pastedNodes.map((node) => node.id)));
        setSelectedConnectionId(null);
        setContextMenu(null);
        setDialogNodeId(pastedNodes[0]?.type === CanvasNodeType.Group ? null : pastedNodes[0]?.id || null);
        return true;
    }, [getCanvasCenter]);

    const resetViewport = useCallback(() => {
        setViewport({ x: size.width / 2, y: size.height / 2, k: 1 });
        setContextMenu(null);
    }, [size.height, size.width]);

    // 适配全部：把所有节点装进当前视口
    // 对齐 / 分布：选中组时把成员一起算进来，锁定的节点跳过
    const selectionWithGroupMembers = useCallback((nodes: CanvasNodeData[], ids: Set<string>) => {
        const targetIds = new Set(ids);
        for (const node of nodes) {
            if (!ids.has(node.id) || node.type !== CanvasNodeType.Group) continue;
            for (const child of nodes) if (child.metadata?.groupId === node.id) targetIds.add(child.id);
        }
        return nodes.filter((node) => targetIds.has(node.id) && !node.metadata?.locked);
    }, []);

    const alignSelected = useCallback((mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => {
        setNodes((prev) => {
            const list = selectionWithGroupMembers(prev, selectedNodeIdsRef.current);
            if (list.length < 2) return prev;
            const bounds = nodeBounds(list);
            const positions = new Map<string, { x: number; y: number }>();
            for (const node of list) {
                let x = node.position.x;
                let y = node.position.y;
                if (mode === "left") x = bounds.left;
                if (mode === "hcenter") x = bounds.left + (bounds.right - bounds.left - node.width) / 2;
                if (mode === "right") x = bounds.right - node.width;
                if (mode === "top") y = bounds.top;
                if (mode === "vcenter") y = bounds.top + (bounds.bottom - bounds.top - node.height) / 2;
                if (mode === "bottom") y = bounds.bottom - node.height;
                positions.set(node.id, { x: Math.round(x), y: Math.round(y) });
            }
            return prev.map((node) => (positions.has(node.id) ? { ...node, position: positions.get(node.id) as { x: number; y: number } } : node));
        });
    }, [selectionWithGroupMembers]);

    const distributeSelected = useCallback((axis: "x" | "y") => {
        setNodes((prev) => {
            const list = selectionWithGroupMembers(prev, selectedNodeIdsRef.current);
            if (list.length < 3) return prev;
            const ordered = [...list].sort((a, b) => (axis === "x" ? a.position.x - b.position.x : a.position.y - b.position.y));
            const start = axis === "x" ? Math.min(...ordered.map((node) => node.position.x)) : Math.min(...ordered.map((node) => node.position.y));
            const end = axis === "x" ? Math.max(...ordered.map((node) => node.position.x + node.width)) : Math.max(...ordered.map((node) => node.position.y + node.height));
            const totalSize = ordered.reduce((sum, node) => sum + (axis === "x" ? node.width : node.height), 0);
            const gap = Math.max(0, (end - start - totalSize) / (ordered.length - 1));
            let cursor = start;
            const positions = new Map<string, { x: number; y: number }>();
            for (const node of ordered) {
                positions.set(node.id, axis === "x" ? { x: Math.round(cursor), y: node.position.y } : { x: node.position.x, y: Math.round(cursor) });
                cursor += (axis === "x" ? node.width : node.height) + gap;
            }
            return prev.map((node) => (positions.has(node.id) ? { ...node, position: positions.get(node.id) as { x: number; y: number } } : node));
        });
    }, [selectionWithGroupMembers]);

    const fitAllNodes = useCallback(() => {
        const list = nodesRef.current;
        if (!list.length) return;
        const left = Math.min(...list.map((node) => node.position.x));
        const top = Math.min(...list.map((node) => node.position.y));
        const right = Math.max(...list.map((node) => node.position.x + node.width));
        const bottom = Math.max(...list.map((node) => node.position.y + node.height));
        const padding = 80;
        const width = Math.max(1, right - left + padding * 2);
        const height = Math.max(1, bottom - top + padding * 2);
        const k = Math.max(0.05, Math.min(2, Math.min(size.width / width, size.height / height)));
        setViewport({ k, x: size.width / 2 - ((left + right) / 2) * k, y: size.height / 2 - ((top + bottom) / 2) * k });
    }, [size.height, size.width]);

    const focusNode = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node) return;
            // 侧栏/搜索定位收起组的成员时，先展开组，否则节点是隐藏的
            const groupId = node.metadata?.groupId;
            if (groupId) {
                const group = nodesRef.current.find((item) => item.id === groupId && item.type === CanvasNodeType.Group);
                if (group?.metadata?.collapsed) setNodes((prev) => setGroupCollapsedLocal(prev, groupId, false));
            }
            setHoverPreviewNodeId(null);
            const target = focusViewportForNode(node, size, measureFocusFrame(containerRef.current, nodeId));
            setSelectedNodeIds(new Set([nodeId]));
            setSelectedConnectionId(null);
            setContextMenu(null);

            if (focusAnimRef.current) cancelAnimationFrame(focusAnimRef.current);
            const start = { ...viewportRef.current };
            const duration = 450;
            const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
            let startTime: number | null = null;
            const step = (now: number) => {
                if (startTime === null) startTime = now;
                const progress = Math.min((now - startTime) / duration, 1);
                const t = easeOutCubic(progress);
                setViewport({ x: start.x + (target.x - start.x) * t, y: start.y + (target.y - start.y) * t, k: start.k + (target.k - start.k) * t });
                focusAnimRef.current = progress < 1 ? requestAnimationFrame(step) : null;
            };
            focusAnimRef.current = requestAnimationFrame(step);
        },
        [size.height, size.width],
    );

    const focusNodeRef = useRef(focusNode);
    useEffect(() => {
        focusNodeRef.current = focusNode;
    }, [focusNode]);

    const focusSelectedNode = useCallback(() => {
        const nodeId = selectedNodeIdsRef.current.values().next().value;
        if (nodeId) focusNode(nodeId);
    }, [focusNode]);

    useEffect(() => () => void (focusAnimRef.current && cancelAnimationFrame(focusAnimRef.current)), []);

    const setZoomScale = useCallback(
        (scale: number) => {
            const nextScale = Math.min(Math.max(scale, 0.05), 5);
            setViewport((prev) => ({
                x: size.width / 2 - ((size.width / 2 - prev.x) / prev.k) * nextScale,
                y: size.height / 2 - ((size.height / 2 - prev.y) / prev.k) * nextScale,
                k: nextScale,
            }));
            setContextMenu(null);
        },
        [size.height, size.width],
    );

    const applyHistory = useCallback((entry: CanvasHistoryEntry) => {
        if (historyCommitTimerRef.current) {
            clearTimeout(historyCommitTimerRef.current);
            historyCommitTimerRef.current = null;
        }
        applyingHistoryRef.current = true;
        setNodes(entry.nodes);
        setConnections(entry.connections);
        setChatSessions(entry.chatSessions);
        setActiveChatId(entry.activeChatId);
        setBackgroundMode(entry.backgroundMode);
        setShowImageInfo(entry.showImageInfo);
        setSelectedNodeIds(new Set());
        setSelectedConnectionId(null);
        setContextMenu(null);
        setTimeout(() => {
            lastHistoryRef.current = entry;
            applyingHistoryRef.current = false;
            setHistoryState({ canUndo: historyRef.current.past.length > 0, canRedo: historyRef.current.future.length > 0 });
        });
    }, []);

    const undoCanvas = useCallback(() => {
        if (browseModeRef.current) return;
        const previous = historyRef.current.past.pop();
        const current = lastHistoryRef.current;
        if (!previous || !current) return;
        historyRef.current.future.push(current);
        applyHistory(previous);
    }, [applyHistory]);

    const redoCanvas = useCallback(() => {
        if (browseModeRef.current) return;
        const next = historyRef.current.future.pop();
        const current = lastHistoryRef.current;
        if (!next || !current) return;
        historyRef.current.past.push(current);
        applyHistory(next);
    }, [applyHistory]);

    const createAndOpenProject = useCallback(() => {
        const id = createProject(t("canvas.defaultTitle", { count: useCanvasStore.getState().projects.length + 1 }));
        navigate(`/canvas/${id}`);
    }, [createProject, navigate, t]);

    const deleteCurrentProject = useCallback(() => {
        deleteProjects([projectId]);
        cleanupAssetImages();
        navigate("/canvas");
    }, [cleanupAssetImages, deleteProjects, navigate, projectId]);

    const exportCurrentProject = useCallback(async () => {
        const project = useCanvasStore.getState().projects.find((item) => item.id === projectId);
        if (!project) return message.error(t("canvas.projectPage.notFound"));
        const hide = message.loading(t("canvas.projectPage.exporting"), 0);
        try {
            await exportCanvasProjects([project], project.title || t("canvas.title"));
            message.success(t("canvas.projectPage.exported"));
        } catch (error) {
            console.error(error);
            message.error(t("canvas.sidePanel.exportFailed"));
        } finally {
            hide();
        }
    }, [message, projectId, t]);

    const handleCanvasMouseDown = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            setContextMenu(null);
            setNodeCreatePosition(null);
            setHoveredNodeId(null);
            setToolbarNodeId(null);
            setDialogNodeId(null);
            if (pendingConnectionCreateRef.current) cancelPendingConnectionCreate();
            if (event.button !== 0) return;

            const world = screenToCanvas(event.clientX, event.clientY);
            const nextSelectionBox = {
                startWorldX: world.x,
                startWorldY: world.y,
                currentWorldX: world.x,
                currentWorldY: world.y,
                additive: event.shiftKey,
                initialSelectedNodeIds: event.shiftKey ? Array.from(selectedNodeIdsRef.current) : [],
            };
            selectionBoxRef.current = nextSelectionBox;
            setSelectionBox(nextSelectionBox);
            if (!event.shiftKey) {
                setSelectedNodeIds(new Set());
            }

            setSelectedConnectionId(null);
        },
        [cancelPendingConnectionCreate, screenToCanvas],
    );

    // Selection-only logic shared by the bubbling drag entry point and outer capture handler.
    // Returns the single target ID after the click, or null for multi-selection or deselection, to sync the toolbar.
    const selectNodeByEvent = useCallback((event: Pick<ReactMouseEvent, "shiftKey" | "metaKey" | "ctrlKey">, nodeId: string) => {
        const nextSelected = new Set(selectedNodeIdsRef.current);
        if (event.shiftKey || event.metaKey || event.ctrlKey) {
            if (nextSelected.has(nodeId)) nextSelected.delete(nodeId);
            else nextSelected.add(nodeId);
        } else if (!nextSelected.has(nodeId)) {
            nextSelected.clear();
            nextSelected.add(nodeId);
        }
        setSelectedNodeIds(nextSelected);
        const soloId = nextSelected.size === 1 && nextSelected.has(nodeId) ? nodeId : null;
        setToolbarNodeId(soloId);
        return { nextSelected, soloId };
    }, []);

    // Capture-phase selection lets any inner element, including textarea or iframe, select the node and show its toolbar.
    // It only selects; body onMouseDown still starts dragging, so text selection inside editors does not drag the node.
    // Cache the capture result for the following bubbling drag handler to avoid applying shift-selection twice.
    const pendingSelectionRef = useRef<Set<string> | null>(null);
    const handleNodeSelectCapture = useCallback(
        (event: ReactMouseEvent, nodeId: string) => {
            if (event.button !== 0) return;
            setContextMenu(null);
            setHoveredNodeId(null);
            setSelectedConnectionId(null);
            const { nextSelected } = selectNodeByEvent(event, nodeId);
            pendingSelectionRef.current = nextSelected;
        },
        [selectNodeByEvent],
    );

    const handleNodeMouseDown = useCallback((event: ReactMouseEvent, nodeId: string) => {
        // 浏览模式只允许选中/查看，不进入拖动
        if (browseModeRef.current) return;
        event.stopPropagation();
        // Capture already selected the node; this only starts dragging, with a fallback selection if capture did not run.
        const currentNodes = nodesRef.current;
        const nextSelected = pendingSelectionRef.current ?? selectNodeByEvent(event, nodeId).nextSelected;
        pendingSelectionRef.current = null;
        const dragIds = new Set(nextSelected);
        currentNodes.forEach((node) => {
            if (!nextSelected.has(node.id)) return;
            if (node.type === CanvasNodeType.Group) {
                currentNodes.forEach((child) => {
                    if (child.metadata?.groupId === node.id) dragIds.add(child.id);
                });
            }
        });
        // 组锁定：组本身和组内成员都不能拖动
        const lockedGroupIds = new Set(currentNodes.filter((node) => node.type === CanvasNodeType.Group && node.metadata?.locked).map((node) => node.id));
        let groupLockedHit = false;
        for (const id of [...dragIds]) {
            const node = currentNodes.find((item) => item.id === id);
            if (node?.type === CanvasNodeType.Group && node.metadata?.locked) {
                currentNodes.forEach((child) => {
                    if (child.metadata?.groupId === id) dragIds.delete(child.id);
                });
                dragIds.delete(id);
                groupLockedHit = true;
            } else if (node?.metadata?.groupId && lockedGroupIds.has(node.metadata.groupId)) {
                dragIds.delete(id);
                groupLockedHit = true;
            }
        }
        if (groupLockedHit) message.warning(t("canvas.node.groupLockedHint"));
        // 几何锁定只拦 UI：锁定的节点（含组内被锁成员）不加入拖动集合，但仍可选中/查看
        const lockedDragIds = new Set(currentNodes.filter((node) => dragIds.has(node.id) && node.metadata?.locked).map((node) => node.id));
        if (lockedDragIds.size) {
            for (const id of lockedDragIds) dragIds.delete(id);
            const now = Date.now();
            if (now - lockedHintAtRef.current > 2000) {
                lockedHintAtRef.current = now;
                message.warning(t("canvas.node.lockedDragHint"));
            }
        }
        if (!dragIds.size) return;
        const initialSelectedNodes = new Map(currentNodes.filter((node) => dragIds.has(node.id)).map((node): [string, { x: number; y: number }] => [node.id, { x: node.position.x, y: node.position.y }]));
        dragRef.current = {
            isDraggingNode: true,
            hasMoved: false,
            startX: event.clientX,
            startY: event.clientY,
            initialSelectedNodes,
            movedIds: new Set(initialSelectedNodes.keys()),
        };
        historyPausedRef.current = true;
        nodeDraggingRef.current = true;
        setIsNodeDragging(true);
    }, [message, t]);

    const finishNodeDrag = useCallback((clientX?: number, clientY?: number) => {
        if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        if (!dragRef.current.isDraggingNode) return;

        const wasClick = !dragRef.current.hasMoved && dragRef.current.initialSelectedNodes.size === 1;
        const clickedNodeId = dragRef.current.initialSelectedNodes.keys().next().value;
        const currentViewport = viewportRef.current;
        const dx = clientX == null ? 0 : (clientX - dragRef.current.startX) / currentViewport.k;
        const dy = clientY == null ? 0 : (clientY - dragRef.current.startY) / currentViewport.k;
        const initialPositions = dragRef.current.initialSelectedNodes;
        const movedIds = dragRef.current.movedIds;

        // 单张图片拖到白板节点上：设为底图并打开编辑器，图片本身回到原位
        let whiteboardDrop: { boardId: string; image: CanvasNodeData } | null = null;
        if (movedIds.size === 1) {
            const image = nodesRef.current.find((node) => movedIds.has(node.id) && node.type === CanvasNodeType.Image && (node.metadata?.content || node.metadata?.storageKey));
            const initial = image ? initialPositions.get(image.id) : null;
            if (image && initial) {
                const centerX = initial.x + dx + image.width / 2;
                const centerY = initial.y + dy + image.height / 2;
                const board = nodesRef.current.find(
                    (node) =>
                        node.type === CanvasNodeType.Whiteboard &&
                        !node.metadata?.locked &&
                        centerX >= node.position.x &&
                        centerX <= node.position.x + node.width &&
                        centerY >= node.position.y &&
                        centerY <= node.position.y + node.height,
                );
                if (board) whiteboardDrop = { boardId: board.id, image };
            }
        }

        historyPausedRef.current = false;
        nodeDraggingRef.current = false;
        setIsNodeDragging(false);
        setDropTargetGroupId(null);
        if (whiteboardDrop) {
            const drop = whiteboardDrop;
            setNodes((prev) =>
                prev.map((node) => {
                    if (node.id === drop.image.id) {
                        const initial = initialPositions.get(node.id);
                        return initial ? { ...node, position: { ...initial } } : node;
                    }
                    if (node.id === drop.boardId && !node.metadata?.content) {
                        return {
                            ...node,
                            metadata: {
                                ...node.metadata,
                                baseKind: "image",
                                baseNodeId: drop.image.id,
                                baseStorageKey: drop.image.metadata?.storageKey,
                                canvasWidth: Math.max(1, Math.round(drop.image.metadata?.naturalWidth || drop.image.width)),
                                canvasHeight: Math.max(1, Math.round(drop.image.metadata?.naturalHeight || drop.image.height)),
                                status: "idle",
                                errorDetails: undefined,
                            },
                        };
                    }
                    return node;
                }),
            );
            const board = nodesRef.current.find((node) => node.id === drop.boardId);
            const attachBase = () => {
                setNodes((prev) =>
                    prev.map((node) =>
                        node.id === drop.boardId
                            ? {
                                  ...node,
                                  metadata: {
                                      ...node.metadata,
                                      content: undefined,
                                      storageKey: undefined,
                                      previewStorageKey: undefined,
                                      naturalWidth: undefined,
                                      naturalHeight: undefined,
                                      baseKind: "image",
                                      baseNodeId: drop.image.id,
                                      baseStorageKey: drop.image.metadata?.storageKey,
                                      canvasWidth: Math.max(1, Math.round(drop.image.metadata?.naturalWidth || drop.image.width)),
                                      canvasHeight: Math.max(1, Math.round(drop.image.metadata?.naturalHeight || drop.image.height)),
                                      status: "idle",
                                      errorDetails: undefined,
                                  },
                              }
                            : node,
                    ),
                );
                setConnections((prev) => (prev.some((edge) => edge.fromNodeId === drop.image.id && edge.toNodeId === drop.boardId) ? prev : [...prev, { id: nanoid(), fromNodeId: drop.image.id, toNodeId: drop.boardId }]));
                requestAnimationFrame(() => openWhiteboard(drop.boardId));
            };
            if (board?.metadata?.content) {
                Modal.confirm({
                    title: t("canvas.whiteboard.replaceBaseTitle"),
                    content: t("canvas.whiteboard.replaceBaseConfirm"),
                    okText: t("common.confirm"),
                    cancelText: t("common.cancel"),
                    onOk: attachBase,
                });
            } else {
                attachBase();
            }
        } else if (dragRef.current.hasMoved && clientX != null && clientY != null) {
            setNodes((prev) => {
                const moved = prev.map((node) => {
                    const initial = initialPositions.get(node.id);
                    return initial ? { ...node, position: { x: initial.x + dx, y: initial.y + dy } } : node;
                });
                const movingGroup = prev.some((node) => movedIds.has(node.id) && node.type === CanvasNodeType.Group);
                // 拖动整个组时，成员跟着组走，不能因为收起后的组框变小而重新判断归属
                const movedGroupIds = new Set(prev.filter((node) => node.type === CanvasNodeType.Group && movedIds.has(node.id)).map((node) => node.id));
                const previousGroupIds = new Set<string>();
                for (const id of movedIds) {
                    const groupId = prev.find((node) => node.id === id)?.metadata?.groupId;
                    if (groupId) previousGroupIds.add(groupId);
                }
                const targetGroup = findGroupDropTarget(movedIds, moved);
                if (targetGroup) {
                    const withMembership = moved.map((node) =>
                        movedIds.has(node.id) && node.type !== CanvasNodeType.Group ? { ...node, metadata: { ...node.metadata, groupId: targetGroup.id } } : node,
                    );
                    let arranged = layoutGroupChildren(withMembership, targetGroup.id);
                    if (!movingGroup) for (const groupId of previousGroupIds) arranged = layoutGroupChildren(arranged, groupId);
                    return refitGroupsLocal(arranged, new Set([...previousGroupIds, targetGroup.id]));
                }
                const assignedGroupIds = new Set<string>();
                const dropped = moved.map((node) => {
                    if (!movedIds.has(node.id) || node.type === CanvasNodeType.Group) return node;
                    // 收起组拖动时成员中心不在缩小的组框内，保留原 groupId
                    if (node.metadata?.groupId && movedGroupIds.has(node.metadata.groupId)) return node;
                    const groupId = findContainingGroupId(node, moved);
                    if (node.metadata?.groupId === groupId) return node;
                    if (groupId) assignedGroupIds.add(groupId);
                    return { ...node, metadata: { ...node.metadata, groupId } };
                });
                let next = dropped;
                for (const groupId of assignedGroupIds) next = layoutGroupChildren(next, groupId);
                // 固定布局下拖动成员也要重新吸附；自由布局保持原位，只重算组框
                if (!movingGroup) for (const groupId of previousGroupIds) next = layoutGroupChildren(next, groupId);
                return refitGroupsLocal(next, new Set([...collectGroupIds(next, movedIds), ...previousGroupIds]));
            });
        }

        dragRef.current.isDraggingNode = false;
        dragRef.current.hasMoved = false;
        dragRef.current.initialSelectedNodes = new Map();
        dragRef.current.movedIds = new Set();
        setSnapGuides({ x: null, y: null });
        if (wasClick && clickedNodeId) {
            const clickedNode = nodesRef.current.find((node) => node.id === clickedNodeId);
            const clickedDefinition = clickedNode ? getNodeDefinition(clickedNode.type) : undefined;
            if (clickedDefinition?.hidePanel) {
                // Clicking a display-only plugin node selects it without opening a lower panel.
                setDialogNodeId((current) => (current === clickedNodeId ? current : null));
            } else if (clickedNode?.type !== CanvasNodeType.Group) {
                setDialogNodeId(clickedNodeId);
                if (useConfigStore.getState().config.autoFocusOnSelect) {
                    // Wait for the generation panel to render so centering accounts for it.
                    requestAnimationFrame(() => focusNodeRef.current(clickedNodeId));
                }
            }
        }
    }, [message, openWhiteboard, t]);

    const handleGlobalMouseMove = useCallback(
        (event: MouseEvent) => {
            const currentViewport = viewportRef.current;

            if (dragRef.current.isDraggingNode) {
                const dx = (event.clientX - dragRef.current.startX) / currentViewport.k;
                const dy = (event.clientY - dragRef.current.startY) / currentViewport.k;
                const initialPositions = dragRef.current.initialSelectedNodes;
                const movedIds = dragRef.current.movedIds;
                if (Math.abs(event.clientX - dragRef.current.startX) > 3 || Math.abs(event.clientY - dragRef.current.startY) > 3) {
                    dragRef.current.hasMoved = true;
                }

                // Drop-target detection and node updates both run once per frame; mousemove can fire far more often than the display refreshes.
                if (rafRef.current) cancelAnimationFrame(rafRef.current);
                rafRef.current = requestAnimationFrame(() => {
                    const snap = event.shiftKey ? null : computeSnap(nodesRef.current, movedIds, dx, dy, currentViewport.k);
                    const finalDx = snap?.dx ?? dx;
                    const finalDy = snap?.dy ?? dy;
                    setSnapGuides({ x: snap?.guideX ?? null, y: snap?.guideY ?? null });
                    const previewNodes = nodesRef.current.map((node) => {
                        const initial = initialPositions.get(node.id);
                        return initial ? { ...node, position: { x: initial.x + finalDx, y: initial.y + finalDy } } : node;
                    });
                    setDropTargetGroupId(findGroupDropTarget(movedIds, previewNodes)?.id || null);
                    setNodes((prev) =>
                        prev.map((node) => {
                            const initial = initialPositions.get(node.id);
                            return initial ? { ...node, position: { x: initial.x + finalDx, y: initial.y + finalDy } } : node;
                        }),
                    );
                    rafRef.current = null;
                });
                return;
            }

            if (connectingParamsRef.current && !pendingConnectionCreateRef.current) {
                const dropTarget = getConnectionDropTarget(event.clientX, event.clientY, connectingParamsRef.current);
                connectionTargetNodeIdRef.current = dropTarget.nodeId;
                setConnectionTargetNodeId(dropTarget.nodeId);
                setMouseWorld(screenToCanvas(event.clientX, event.clientY));
            }
        },
        [finishNodeDrag, getConnectionDropTarget, screenToCanvas],
    );

    const handleGlobalPointerMove = useCallback(
        (event: PointerEvent) => {
            const currentSelection = selectionBoxRef.current;
            if (!currentSelection) return;

            if (event.buttons === 0) {
                selectionBoxRef.current = null;
                setSelectionBox(null);
                return;
            }

            const world = screenToCanvas(event.clientX, event.clientY);
            const rectX = Math.min(currentSelection.startWorldX, world.x);
            const rectY = Math.min(currentSelection.startWorldY, world.y);
            const rectW = Math.abs(world.x - currentSelection.startWorldX);
            const rectH = Math.abs(world.y - currentSelection.startWorldY);
            const nextSelected = new Set<string>(currentSelection.additive ? currentSelection.initialSelectedNodeIds : []);

            nodesRef.current
                .forEach((node) => {
                    const intersects = rectX < node.position.x + node.width && rectX + rectW > node.position.x && rectY < node.position.y + node.height && rectY + rectH > node.position.y;

                    if (intersects) nextSelected.add(node.id);
                });

            const nextSelectionBox = { ...currentSelection, currentWorldX: world.x, currentWorldY: world.y };
            selectionBoxRef.current = nextSelectionBox;
            setSelectionBox(nextSelectionBox);
            setSelectedNodeIds(nextSelected);
        },
        [screenToCanvas],
    );

    const handleGlobalMouseUp = useCallback(
        (event: MouseEvent) => {
            finishNodeDrag(event.clientX, event.clientY);

            selectionBoxRef.current = null;
            setSelectionBox(null);

            if (pendingConnectionCreateRef.current) return;

            const currentConnection = connectingParamsRef.current;
            if (currentConnection) {
                const dropTarget = getConnectionDropTarget(event.clientX, event.clientY, currentConnection);
                if (dropTarget.nodeId) {
                    connectNodes(currentConnection, dropTarget.nodeId);
                    setConnecting(null);
                } else if (dropTarget.isNearNode) {
                    setConnecting(null);
                } else {
                    setMouseWorld(screenToCanvas(event.clientX, event.clientY));
                    setPendingConnectionCreate({ connection: currentConnection, position: screenToCanvas(event.clientX, event.clientY) });
                }
            }
        },
        [connectNodes, finishNodeDrag, getConnectionDropTarget, screenToCanvas, setConnecting],
    );

    useEffect(() => {
        const handlePointerUp = (event: PointerEvent) => finishNodeDrag(event.clientX, event.clientY);
        const cancelNodeDrag = () => finishNodeDrag();
        window.addEventListener("mousemove", handleGlobalMouseMove);
        window.addEventListener("mouseup", handleGlobalMouseUp);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", cancelNodeDrag);
        window.addEventListener("blur", cancelNodeDrag);
        window.addEventListener("pointermove", handleGlobalPointerMove);
        return () => {
            window.removeEventListener("mousemove", handleGlobalMouseMove);
            window.removeEventListener("mouseup", handleGlobalMouseUp);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", cancelNodeDrag);
            window.removeEventListener("blur", cancelNodeDrag);
            window.removeEventListener("pointermove", handleGlobalPointerMove);
        };
    }, [finishNodeDrag, handleGlobalMouseMove, handleGlobalMouseUp, handleGlobalPointerMove]);

    const createImageFileNode = useCallback(async (file: File, position: Position) => {
        const image = await uploadImage(file);
        const size = fitNodeSize(image.width, image.height);
        const id = `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const newNode: CanvasNodeData = {
            id,
            type: CanvasNodeType.Image,
            title: file.name,
            position: { x: position.x - size.width / 2, y: position.y - size.height / 2 },
            width: size.width,
            height: size.height,
            metadata: imageMetadata(image),
        };

        setNodes((prev) => [...prev, newNode]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const createVideoFileNode = useCallback(async (file: File, position: Position) => {
        const video = await uploadMediaFile(file, "video");
        const size = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
        const id = `video-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setNodes((prev) => [
            ...prev,
            {
                id,
                type: CanvasNodeType.Video,
                title: file.name,
                position: { x: position.x - size.width / 2, y: position.y - size.height / 2 },
                width: size.width,
                height: size.height,
                metadata: videoMetadata(video),
            },
        ]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const createAudioFileNode = useCallback(async (file: File, position: Position) => {
        const audio = await uploadMediaFile(file, "audio");
        const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
        const id = `audio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setNodes((prev) => [
            ...prev,
            {
                id,
                type: CanvasNodeType.Audio,
                title: file.name,
                position: { x: position.x - spec.width / 2, y: position.y - spec.height / 2 },
                width: spec.width,
                height: spec.height,
                metadata: audioMetadata(audio),
            },
        ]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
    }, []);

    const createTextNodeFromClipboard = useCallback(
        (text: string) => {
            const trimmed = text.trim();
            if (!trimmed) return false;

            const node = {
                ...createCanvasNode(CanvasNodeType.Text, getCanvasCenter(), { content: trimmed, status: NODE_STATUS_SUCCESS }),
                title: trimmed.slice(0, 32) || t("canvas.projectPage.clipboardText"),
            };

            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
            setContextMenu(null);
            setDialogNodeId(node.id);
            return true;
        },
        [getCanvasCenter, t],
    );

    const pasteSystemClipboard = useCallback(async () => {
        if (browseModeRef.current) return;
        if (!navigator.clipboard) return;

        const items = await navigator.clipboard.read();
        const imageItem = items.find((item) => item.types.some((type) => type.startsWith("image/")));
        if (imageItem) {
            const imageType = imageItem.types.find((type) => type.startsWith("image/"));
            if (!imageType) return;
            const blob = await imageItem.getType(imageType);
            const file = new File([blob], "clipboard-image.png", { type: imageType });
            void createImageFileNode(file, getCanvasCenter());
            message.success(t("canvas.projectPage.clipboardImageAdded"));
            return;
        }

        const text = await navigator.clipboard.readText();
        if (createTextNodeFromClipboard(text)) message.success(t("canvas.projectPage.clipboardTextAdded"));
    }, [createImageFileNode, createTextNodeFromClipboard, getCanvasCenter, message, t]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || target?.closest("[contenteditable='true'],[data-canvas-no-zoom],[data-canvas-shortcuts-ignore]")) return;

            const key = event.key.toLowerCase();
            if ((event.metaKey || event.ctrlKey) && !event.altKey && key === "f") {
                event.preventDefault();
                setSearchOpen((current) => !current);
                return;
            }
            if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === "l") {
                event.preventDefault();
                toggleBrowseMode();
                return;
            }
            if (browseModeRef.current) {
                if (event.key === "Escape") {
                    event.preventDefault();
                    setBrowseMode(false);
                    setSelectedNodeIds(new Set());
                    return;
                }
                const writeModifier = event.metaKey || event.ctrlKey;
                if (event.key === "Delete" || event.key === "Backspace" || (writeModifier && ["z", "y", "v", "g"].includes(key))) event.preventDefault();
                return;
            }
            const isModifierShortcut = event.metaKey || event.ctrlKey;

            if (isModifierShortcut && key === "c" && window.getSelection()?.toString()) return;

            if (isModifierShortcut && !event.altKey && key === "z") {
                event.preventDefault();
                if (event.shiftKey) redoCanvas();
                else undoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "y") {
                event.preventDefault();
                redoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "a") {
                event.preventDefault();
                setSelectedNodeIds(new Set(nodesRef.current.map((node) => node.id)));
                setSelectedConnectionId(null);
                setContextMenu(null);
                setSelectionBox(null);
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "g") {
                if (event.shiftKey) {
                    if (canUngroupSelectedNodes(selectedNodeIdsRef.current, nodesRef.current)) {
                        event.preventDefault();
                        ungroupSelection();
                    }
                    return;
                }
                if (canGroupSelectedNodes(selectedNodeIdsRef.current, nodesRef.current)) {
                    event.preventDefault();
                    groupSelection();
                }
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "c") {
                event.preventDefault();
                copySelectedNodes();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "v") {
                event.preventDefault();
                if (!pasteCopiedNodes()) void pasteSystemClipboard();
                return;
            }

            if (event.key === "Delete" || event.key === "Backspace") {
                if (selectedNodeIdsRef.current.size) {
                    deleteNodes(new Set(selectedNodeIdsRef.current));
                } else if (selectedConnectionId) {
                    deleteConnection(selectedConnectionId);
                }
            }

            if (event.key === "Escape") {
                setSelectedNodeIds(new Set());
                setSelectedConnectionId(null);
                setContextMenu(null);
                setNodeCreatePosition(null);
                setSelectionBox(null);
                setConnecting(null);
                setHoveredNodeId(null);
                setToolbarNodeId(null);
                setDialogNodeId(null);
                setInfoNodeId(null);
                setCropNodeId(null);
                setMaskEditNodeId(null);
                setPendingConnectionCreate(null);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [copySelectedNodes, deleteConnection, deleteNodes, groupSelection, pasteCopiedNodes, pasteSystemClipboard, redoCanvas, selectedConnectionId, setConnecting, undoCanvas, ungroupSelection]);

    const handleConnectStart = useCallback(
        (event: ReactMouseEvent, nodeId: string, handleType: "source" | "target") => {
            if (browseModeRef.current) return;
            event.stopPropagation();
            setMouseWorld(screenToCanvas(event.clientX, event.clientY));
            setConnecting({ nodeId, handleType });
            connectionTargetNodeIdRef.current = null;
            setConnectionTargetNodeId(null);
            setSelectedConnectionId(null);
        },
        [screenToCanvas, setConnecting],
    );

    const handleNodeResize = useCallback((nodeId: string, width: number, height: number, position?: Position) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, width, height, position: position || node.position } : node)));
    }, []);

    const handleNodeResizeStart = useCallback(() => {
        setIsNodeResizing(true);
    }, []);
    const handleNodeResizeEnd = useCallback((nodeId?: string) => {
        setIsNodeResizing(false);
        if (!nodeId) return;
        setNodes((prev) => refitGroupsLocal(prev, collectGroupIds(prev, new Set([nodeId]))));
    }, []);

    const toggleNodeFreeResize = useCallback((nodeId: string) => {
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                const freeResize = !node.metadata?.freeResize;
                if (freeResize || node.type !== CanvasNodeType.Image) return { ...node, metadata: { ...node.metadata, freeResize } };
                const ratio = (node.metadata?.naturalWidth || node.width) / (node.metadata?.naturalHeight || node.height || 1);
                const height = node.width / ratio;
                return { ...node, height, position: { x: node.position.x, y: node.position.y + node.height / 2 - height / 2 }, metadata: { ...node.metadata, freeResize } };
            }),
        );
    }, []);

    const handleNodeContentChange = useCallback((nodeId: string, content: string) => {
        setNodes((prev) =>
            prev.map((node) =>
                node.id === nodeId
                    ? { ...node, metadata: { ...node.metadata, content, texts: node.metadata?.texts?.map((text) => (text.id === node.metadata?.primaryTextId ? { ...text, content } : text)) } }
                    : node,
            ),
        );
    }, []);

    const handleNodeTitleChange = useCallback((nodeId: string, title: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, title } : node)));
    }, []);

    // 必须稳定引用：内联箭头会击穿所有 CanvasNode 的 React.memo，让每次按键都全量重渲染画布
    const handleTitleHover = useCallback((nodeId: string, active: boolean) => {
        setTitleHoverNodeId((current) => (active ? nodeId : current === nodeId ? null : current));
    }, []);

    // 逐节点几何锁：只改 metadata，UI 拦拖动/缩放/删除；MCP 写入不受影响
    const toggleNodeLock = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node) return;
            const nextLocked = !node.metadata?.locked;
            setNodes((prev) => prev.map((item) => (item.id === nodeId ? { ...item, metadata: { ...item.metadata, locked: nextLocked } } : item)));
            message.success(t(nextLocked ? "canvas.node.lockedHint" : "canvas.node.unlockedHint"));
        },
        [message, t],
    );

    const toggleBatchExpanded = useCallback((nodeId: string) => {
        setExpandedBatchNodeIds((current) => {
            const next = new Set(current);
            if (next.has(nodeId)) next.delete(nodeId);
            else next.add(nodeId);
            return next;
        });
    }, []);

    const setBatchPrimary = useCallback((nodeId: string, itemId: string) => {
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                if (node.type === CanvasNodeType.Text) {
                    const text = node.metadata?.texts?.find((item) => item.id === itemId);
                    return text?.content ? { ...node, metadata: { ...node.metadata, content: text.content, primaryTextId: text.id } } : node;
                }
                const image = node.metadata?.images?.find((item) => item.id === itemId);
                if (!image?.content) return node;
                const edge = Math.max(node.width, node.height);
                const size = node.metadata?.freeResize ? { width: node.width, height: node.height } : fitNodeSize(image.naturalWidth, image.naturalHeight, edge, edge);
                return {
                    ...node,
                    position: { x: node.position.x + node.width / 2 - size.width / 2, y: node.position.y + node.height / 2 - size.height / 2 },
                    ...size,
                    metadata: {
                        ...node.metadata,
                        content: image.content,
                        storageKey: image.storageKey,
                        naturalWidth: image.naturalWidth,
                        naturalHeight: image.naturalHeight,
                        bytes: image.bytes,
                        mimeType: image.mimeType,
                        primaryImageId: image.id,
                    },
                };
            }),
        );
    }, []);

    const duplicateBatchImage = useCallback((node: CanvasNodeData, imageId: string) => {
        const image = node.metadata?.images?.find((item) => item.id === imageId);
        if (!image?.content) return;
        const id = nanoid();
        const edge = Math.max(node.width, node.height);
        const size = fitNodeSize(image.naturalWidth, image.naturalHeight, edge, edge);
        const copy: CanvasNodeData = {
            id,
            type: CanvasNodeType.Image,
            title: node.title,
            position: { x: node.position.x + node.width * 2 + 96, y: node.position.y + node.height / 2 - size.height / 2 },
            ...size,
            metadata: {
                content: image.content,
                storageKey: image.storageKey,
                naturalWidth: image.naturalWidth,
                naturalHeight: image.naturalHeight,
                bytes: image.bytes,
                mimeType: image.mimeType,
                status: NODE_STATUS_SUCCESS,
                prompt: node.metadata?.prompt,
                generationType: node.metadata?.generationType,
                model: node.metadata?.model,
                size: node.metadata?.size,
                quality: node.metadata?.quality,
                background: node.metadata?.background,
                references: node.metadata?.references,
            },
        };
        setNodes((prev) => [...prev, copy]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const handleNodePromptChange = useCallback((nodeId: string, prompt: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, prompt } } : node)));
    }, []);

    const handleConfigNodeChange = useCallback((nodeId: string, patch: Partial<CanvasNodeData["metadata"]>) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? applyNodeConfigPatch(node, patch) : node)));
    }, []);

    const downloadNodeImage = useCallback((node: CanvasNodeData) => {
        if ((node.type !== CanvasNodeType.Image && node.type !== CanvasNodeType.Video && node.type !== CanvasNodeType.Audio) || !node.metadata?.content) return;
        saveAs(node.metadata.content, `canvas-${node.type}-${node.id}.${node.type === CanvasNodeType.Video ? "mp4" : node.type === CanvasNodeType.Audio ? audioExtension(node.metadata.mimeType) : imageExtension(node.metadata.content)}`);
    }, []);

    const downloadBatchImage = useCallback((node: CanvasNodeData, imageId: string) => {
        const image = node.metadata?.images?.find((item) => item.id === imageId);
        if (!image?.content) return;
        saveAs(image.content, `canvas-image-${node.id}-${image.id}.${imageExtension(image.content)}`);
    }, []);

    const captureVideoNodeFrame = useCallback(
        async (nodeId: string, position: VideoFramePosition) => {
            setContextMenu(null);
            const node = nodesRef.current.find((item) => item.id === nodeId);
            const video = Array.from(containerRef.current!.querySelectorAll<HTMLVideoElement>("video[data-canvas-video]")).find((item) => item.dataset.canvasVideo === nodeId);
            if (node?.type !== CanvasNodeType.Video || !node.metadata?.content || !video) return message.error(t("canvas.videoFrames.failed"));
            try {
                const image = await uploadImage(await captureVideoFrame(node.metadata.content, position, video.currentTime));
                const size = fitNodeSize(image.width, image.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                const id = nanoid();
                const x = node.position.x + node.width + 96;
                let y = node.position.y + node.height / 2 - size.height / 2;
                while (nodesRef.current.some((item) => item.id !== node.id && item.position.x < x + size.width && item.position.x + item.width > x && item.position.y < y + size.height && item.position.y + item.height > y)) y += size.height + 24;
                const child: CanvasNodeData = {
                    id,
                    type: CanvasNodeType.Image,
                    title: t(`canvas.videoFrames.${position}Title`, { name: node.title || t("assets.kinds.video") }),
                    position: { x, y },
                    ...size,
                    metadata: imageMetadata(image),
                };
                setNodes((prev) => [...prev, child]);
                setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: id }]);
                setSelectedNodeIds(new Set([id]));
                setSelectedConnectionId(null);
                setDialogNodeId(id);
                message.success(t("canvas.videoFrames.captured"));
            } catch {
                message.error(t("canvas.videoFrames.failed"));
            }
        },
        [message, t],
    );

    const saveNodeAsset = useCallback(
        async (node: CanvasNodeData) => {
            if (node.type === CanvasNodeType.Text) {
                const content = node.metadata?.content?.trim();
                if (!content) return message.error(t("canvas.projectPage.noTextToSave"));
                addAsset({ kind: "text", title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasText"), coverUrl: "", tags: [], source: "Canvas", data: { content }, metadata: { source: "canvas", nodeId: node.id } });
                message.success(t("common.addedToAssets"));
                return;
            }
            if (node.type === CanvasNodeType.Video) {
                if (!node.metadata?.content) return message.error(t("canvas.projectPage.noVideoToSave"));
                addAsset({
                    kind: "video",
                    title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasVideo"),
                    coverUrl: "",
                    tags: [],
                    source: "Canvas",
                    data: { url: node.metadata.content, storageKey: node.metadata.storageKey, width: node.width, height: node.height, bytes: node.metadata.bytes || 0, mimeType: node.metadata.mimeType || "video/mp4" },
                    metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt },
                });
                message.success(t("common.addedToAssets"));
                return;
            }
            if (!node.metadata?.content) return message.error(t("canvas.projectPage.noImageToSave"));
            const dataUrl = node.metadata.storageKey ? "" : node.metadata.content;
            addAsset({
                kind: "image",
                title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasImage"),
                coverUrl: node.metadata.content,
                tags: [],
                source: "Canvas",
                data: {
                    dataUrl,
                    storageKey: node.metadata.storageKey,
                    width: node.metadata.naturalWidth || node.width,
                    height: node.metadata.naturalHeight || node.height,
                    bytes: node.metadata.bytes || getDataUrlByteSize(dataUrl),
                    mimeType: node.metadata.mimeType || "image/png",
                },
                metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt },
            });
            message.success(t("common.addedToAssets"));
        },
        [addAsset, message, t],
    );

    const createImageReversePromptNodes = useCallback(
        async (node: CanvasNodeData) => {
            if (node.type !== CanvasNodeType.Image || !node.metadata?.content) {
                message.warning(t("canvas.projectPage.emptyReverse"));
                return;
            }

            const gap = 96;
            const textSpec = NODE_DEFAULT_SIZE[CanvasNodeType.Text];
            const centerY = node.position.y + node.height / 2;
            const preset = t("canvas.projectPage.reversePreset");
            const textNode: CanvasNodeData = {
                ...createCanvasNode(
                    CanvasNodeType.Text,
                    { x: node.position.x + node.width + gap + textSpec.width / 2, y: centerY },
                    { content: "", prompt: preset, status: NODE_STATUS_LOADING, fontSize: 14 },
                ),
                title: t("canvas.projectPage.reverseTitle"),
            };

            setNodes((prev) => [...prev, textNode]);
            setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: textNode.id }]);
            setSelectedNodeIds(new Set([textNode.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(textNode.id);
            setContextMenu(null);
            useAgentStore.getState().openPanel();

            // 本地 Agent 读图：提示词里给图片的本地路径，由 Agent 用文件工具读取
            const fileName = /^asset:[^/]+\/(.+)$/.exec(node.metadata?.storageKey || "")?.[1];
            if (!fileName) {
                const errorDetails = t("canvas.projectPage.reverseNoAsset");
                message.error(errorDetails);
                setNodes((prev) => prev.map((item) => (item.id === textNode.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails, content: preset } } : item)));
                return;
            }
            const meta = await daemonApi.getMeta().catch(() => null);
            const separator = meta?.projectsDir?.includes("\\") ? "\\" : "/";
            const projectDir = meta?.projectsDir ? `${meta.projectsDir.replace(/[\\/]+$/, "")}${separator}${projectId}` : "";
            const localPath = projectDir ? `${projectDir}${separator}assets${separator}${fileName}` : `assets/${fileName}`;
            const instruction = [
                `请为画布文本节点 ${textNode.id} 反推提示词，并调用 canvas_write_text 写入该节点。`,
                `projectId=${projectId}，nodeId=${textNode.id}。只修改这个节点，不要新建节点、不要修改其他节点。`,
                `图片本地路径：${localPath}`,
                "请先用文件工具读取这张图片，再根据图片内容反推一段可直接用于 AI 生图的提示词。",
                "要求：只输出提示词正文，不要解释。",
                "如果当前模型或文件工具无法读取图片，请调用 canvas_write_text 把具体原因写入该节点，不要编造提示词。",
            ].join("\n");
            window.dispatchEvent(new CustomEvent("canvas:agent-request", { detail: { text: instruction, nodeId: textNode.id } }));
            // Agent 没写回时兜底（正常读图反推远快于 3 分钟）
            window.setTimeout(() => {
                const current = nodesRef.current.find((item) => item.id === textNode.id);
                if (current?.metadata?.status === NODE_STATUS_LOADING) {
                    setNodes((prev) => prev.map((item) => (item.id === textNode.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: t("canvas.projectPage.reverseAgentTimeout") } } : item)));
                }
            }, 3 * 60 * 1000);
        },
        [message, projectId, t],
    );

    const cropImageNode = useCallback(async (node: CanvasNodeData, crop: CanvasImageCropRect) => {
        if (!node.metadata?.content) return;
        const cropped = await cropDataUrl(node.metadata.content, crop);
        const image = await uploadImage(cropped);
        const width = Math.min(node.width, Math.max(220, image.width));
        const childId = nanoid();
        const child: CanvasNodeData = {
            id: childId,
            type: CanvasNodeType.Image,
            title: "Cropped Image",
            position: { x: node.position.x + node.width + 96, y: node.position.y },
            width,
            height: width * (image.height / image.width),
            metadata: {
                ...imageMetadata(image),
                prompt: node.metadata?.prompt,
            },
        };
        setNodes((prev) => [...prev, child]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
        setSelectedNodeIds(new Set([childId]));
        setDialogNodeId(childId);
        setCropNodeId(null);
    }, []);

    const splitImageNode = useCallback(
        async (node: CanvasNodeData, params: CanvasImageSplitParams) => {
            if (!node.metadata?.content) return;
            setSplitNodeId(null);
            const pieces = await splitDataUrl(node.metadata.content, params);
            const gap = 16;
            const cellWidth = node.width / params.columns;
            const cellHeight = node.height / params.rows;
            const startX = node.position.x + node.width + 96;
            const startY = node.position.y;
            const childNodes = await Promise.all(
                pieces.map(async (piece) => {
                    const image = await uploadImage(piece.dataUrl);
                    const id = nanoid();
                    return {
                        id,
                        type: CanvasNodeType.Image,
                        title: t("canvas.projectPage.splitTitle", { name: node.title || t("assets.kinds.image"), row: piece.row + 1, column: piece.column + 1 }),
                        position: { x: startX + piece.column * (cellWidth + gap), y: startY + piece.row * (cellHeight + gap) },
                        width: cellWidth,
                        height: cellHeight,
                        metadata: {
                            ...imageMetadata(image),
                            prompt: node.metadata?.prompt,
                        },
                    } satisfies CanvasNodeData;
                }),
            );
            setNodes((prev) => [...prev, ...childNodes]);
            setConnections((prev) => [...prev, ...childNodes.map((child) => ({ id: nanoid(), fromNodeId: node.id, toNodeId: child.id }))]);
            setSelectedNodeIds(new Set(childNodes.map((child) => child.id)));
            setSelectedConnectionId(null);
            setDialogNodeId(null);
            message.success(t("canvas.projectPage.splitSuccess", { count: childNodes.length }));
        },
        [message, t],
    );

    // 图片编辑（蒙版局部修改、多角度等）统一走 solgrid：参考图用节点/蒙版资产的 storageKey
    const runSolgridImageEdit = useCallback(
        async ({ node, prompt, references, childId, signal, useRawBody = false, size }: { node: CanvasNodeData; prompt: string; references: string[]; childId: string; signal: AbortSignal; useRawBody?: boolean; size?: string }) => {
            const config = useConfigStore.getState().config;
            const provider = node.metadata?.provider || config.defaultImageTool?.provider;
            const endpoint = node.metadata?.endpoint || config.defaultImageTool?.endpoint;
            if (!provider || !endpoint) throw new Error("还没有默认生图模型：请到设置 → 渠道 里选一个");
            let rawBody: Record<string, unknown> | undefined;
            if (useRawBody) {
                const parsed = parseRawBodyText(node.metadata?.rawBody);
                if (parsed.error) throw new Error(parsed.error);
                rawBody = parsed.value;
            }
            const { run } = await createRun({
                projectId,
                nodeId: childId,
                provider,
                endpoint,
                // 局部编辑/重绘关闭平台改写（prompt_extend），否则提示词里的硬约束会被改写 LLM 冲掉
                params: { prompt, references: references.filter(Boolean), count: 1, size: size ?? node.metadata?.size, ...(rawBody ? { rawBody } : { prompt_extend: false }) },
            });
            solgridRunIdsRef.current.set(childId, run.id);
            try {
                const final = await waitRun(run.id, signal);
                if (final.status !== "completed") throw new Error(final.error || `生成失败（${final.status}）`);
                const output = final.outputs?.[0];
                if (!output) throw new Error("平台没有返回产物");
                const meta = await readImageMeta(output.url);
                return {
                    url: output.url,
                    storageKey: output.storageKey,
                    width: meta?.width ?? node.metadata?.naturalWidth ?? node.width,
                    height: meta?.height ?? node.metadata?.naturalHeight ?? node.height,
                    bytes: output.bytes,
                    mimeType: output.mime,
                    provider,
                    endpoint,
                };
            } finally {
                solgridRunIdsRef.current.delete(childId);
            }
        },
        [projectId],
    );

    const maskEditImageNode = useCallback(
        async (node: CanvasNodeData, payload: CanvasImageMaskEditPayload) => {
            if (!node.metadata?.content) return;
            const userPrompt = payload.prompt.trim();
            const prompt = t("canvas.projectPage.maskPrompt", { source: imageReferenceLabel(0), mask: imageReferenceLabel(1), prompt: userPrompt });
            setMaskEditNodeId(null);
            const maskImage = await uploadImage(payload.maskDataUrl);
            const maskNodeId = nanoid();
            const childId = nanoid();
            // 反馈 #6：局部重绘必须沿用原图像素尺寸，掩膜坐标才能一一对应
            const sourceMeta = (node.metadata?.naturalWidth && node.metadata?.naturalHeight ? { width: node.metadata.naturalWidth, height: node.metadata.naturalHeight } : await readImageMeta(node.metadata.content)) ?? { width: node.width, height: node.height };
            const sourceWidth = Math.round(sourceMeta.width) || Math.round(node.width);
            const sourceHeight = Math.round(sourceMeta.height) || Math.round(node.height);
            const requestedSize = `${sourceWidth}*${sourceHeight}`;
            const source = { id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey };
            const maskSource = { id: maskNodeId, name: "mask.png", type: maskImage.mimeType || "image/png", dataUrl: maskImage.url, storageKey: maskImage.storageKey };
            const references = [source, maskSource];
            const childMetadata = payload.generate ? { prompt, status: NODE_STATUS_LOADING } : { prompt };
            setNodes((prev) => [
                ...prev,
                {
                    id: maskNodeId,
                    type: CanvasNodeType.Image,
                    title: t("canvas.projectPage.maskNodeTitle"),
                    position: { x: node.position.x, y: node.position.y + node.height + 96 },
                    width: node.width,
                    height: node.height,
                    metadata: imageMetadata(maskImage),
                },
                {
                    id: childId,
                    type: CanvasNodeType.Image,
                    title: userPrompt.slice(0, 32) || t("canvas.projectPage.maskResult"),
                    position: { x: node.position.x + node.width + 96, y: node.position.y },
                    width: node.width,
                    height: node.height,
                    metadata: childMetadata,
                },
            ]);
            setConnections((prev) => [
                ...prev,
                { id: nanoid(), fromNodeId: node.id, toNodeId: childId },
                { id: nanoid(), fromNodeId: maskNodeId, toNodeId: childId },
            ]);
            setSelectedNodeIds(new Set([childId]));
            setSelectedConnectionId(null);
            setDialogNodeId(childId);
            if (!payload.generate) return;
            setRunningNodeId(childId);
            const controller = startGenerationRequest(childId, node.id, childId);
            try {
                const uploaded = await runSolgridImageEdit({
                    node,
                    prompt,
                    references: [source.storageKey, maskSource.storageKey].filter((key): key is string => Boolean(key)),
                    childId,
                    signal: controller.signal,
                    size: requestedSize,
                });
                if (uploaded.width !== sourceWidth || uploaded.height !== sourceHeight) {
                    message.warning(t("canvas.projectPage.maskSizeMismatch", { expected: `${sourceWidth}×${sourceHeight}`, actual: `${uploaded.width}×${uploaded.height}` }));
                }
                const size = fitNodeSize(uploaded.width, uploaded.height, node.width, node.height);
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === childId
                            ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...imageMetadata(uploaded), prompt, provider: uploaded.provider, endpoint: uploaded.endpoint, size: requestedSize } }
                            : item,
                    ),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.maskFailed");
                message.error(errorDetails);
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails } } : item)));
            } finally {
                finishGenerationRequest(childId, controller);
                setRunningNodeId(null);
            }
        },
        [effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, startGenerationRequest, t],
    );

    const upscaleImageNode = useCallback(async (node: CanvasNodeData, params: CanvasImageUpscaleParams) => {
        if (!node.metadata?.content) return;
        setUpscaleNodeId(null);
        const upscaled = await upscaleDataUrl(node.metadata.content, params);
        const image = await uploadImage(upscaled);
        const size = fitNodeSize(image.width, image.height);
        const childId = nanoid();
        const child: CanvasNodeData = {
            id: childId,
            type: CanvasNodeType.Image,
            title: "Upscaled Image",
            position: { x: node.position.x + node.width + 96, y: node.position.y },
            width: size.width,
            height: size.height,
            metadata: {
                ...imageMetadata(image),
                prompt: node.metadata?.prompt,
            },
        };
        setNodes((prev) => [...prev, child]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
        setSelectedNodeIds(new Set([childId]));
        setDialogNodeId(childId);
    }, []);

    const generateAngleNode = useCallback(
        async (node: CanvasNodeData, params: CanvasImageAngleParams) => {
            if (!node.metadata?.content) return;
            const childId = nanoid();
            const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
            const title = buildAngleLabel(params);
            const prompt = buildAnglePrompt(params);
            setAngleNodeId(null);
            setRunningNodeId(childId);
            setNodes((prev) => [
                ...prev,
                {
                    id: childId,
                    type: CanvasNodeType.Image,
                    title,
                    position: { x: node.position.x + node.width + 96, y: node.position.y },
                    width: imageConfig.width,
                    height: imageConfig.height,
                    metadata: { prompt, status: NODE_STATUS_LOADING },
                },
            ]);
            setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
            setSelectedNodeIds(new Set([childId]));
            setDialogNodeId(childId);
            const controller = startGenerationRequest(childId, node.id, childId);
            try {
                const uploaded = await runSolgridImageEdit({
                    node,
                    prompt,
                    references: node.metadata?.storageKey ? [node.metadata.storageKey] : [],
                    childId,
                    signal: controller.signal,
                });
                const size = fitNodeSize(uploaded.width, uploaded.height, imageConfig.width, imageConfig.height);
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === childId
                            ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...imageMetadata(uploaded), prompt, provider: uploaded.provider, endpoint: uploaded.endpoint } }
                            : item,
                    ),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails } } : item)));
            } finally {
                finishGenerationRequest(childId, controller);
                setRunningNodeId(null);
            }
        },
        [effectiveConfig, finishGenerationRequest, openConfigDialog, startGenerationRequest, t],
    );

    const handleFontSizeChange = useCallback((nodeId: string, fontSize: number) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, fontSize } } : node)));
    }, []);

    const handleUploadRequest = useCallback((nodeId?: string, position?: Position) => {
        if (browseModeRef.current) return;
        uploadTargetRef.current = { nodeId, position };
        imageInputRef.current?.click();
    }, []);

    const handleImageInputChange = useCallback(
        async (event: ReactChangeEvent<HTMLInputElement>) => {
            const files = Array.from(event.target.files || []).filter(
                (f) => f.type.startsWith("image/") || f.type.startsWith("video/") || isAudioFile(f),
            );
            if (!files.length) {
                uploadTargetRef.current = null;
                event.target.value = "";
                return;
            }

            const target = uploadTargetRef.current;
            const basePosition =
                target?.position ||
                screenToCanvas(
                    (containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2,
                    (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2,
                );
            const STAGGER = 40; // Offset between multiple imported files.

            // When replacing a target node, use the first file as the replacement and create the rest nearby.
            if (target?.nodeId) {
                const [first, ...rest] = files;

                // Replace the target node with the first file.
                if (isAudioFile(first)) {
                    const audio = await uploadMediaFile(first, "audio");
                    const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Audio,
                                      title: first.name,
                                      position: { x: node.position.x + node.width / 2 - spec.width / 2, y: node.position.y + node.height / 2 - spec.height / 2 },
                                      width: spec.width,
                                      height: spec.height,
                                      metadata: { ...node.metadata, ...audioMetadata(audio), errorDetails: undefined },
                                  }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.type.startsWith("video/")) {
                    const video = await uploadMediaFile(first, "video");
                    const nextSize = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Video,
                                      title: first.name,
                                      position: { x: node.position.x + node.width / 2 - nextSize.width / 2, y: node.position.y + node.height / 2 - nextSize.height / 2 },
                                      width: nextSize.width,
                                      height: nextSize.height,
                                      metadata: { ...node.metadata, ...videoMetadata(video), errorDetails: undefined },
                                  }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else {
                    const image = await uploadImage(first);
                    const s = fitNodeSize(image.width, image.height);
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Image,
                                      title: first.name,
                                      width: s.width,
                                      height: s.height,
                                      metadata: {
                                          ...node.metadata,
                                          ...imageMetadata(image),
                                          errorDetails: undefined,
                                          freeResize: false,
                                          images: undefined,
                                          generationType: undefined,
                                          model: undefined,
                                          size: undefined,
                                          quality: undefined,
                                          count: undefined,
                                          references: undefined,
                                          primaryImageId: undefined,
                                      },
                                  }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                }

                // Create the remaining files near the target node.
                for (let i = 0; i < rest.length; i++) {
                    const offsetPos = { x: basePosition.x + (i + 1) * STAGGER, y: basePosition.y + (i + 1) * STAGGER };
                    const f = rest[i];
                    if (isAudioFile(f)) {
                        void createAudioFileNode(f, offsetPos);
                    } else if (f.type.startsWith("video/")) {
                        void createVideoFileNode(f, offsetPos);
                    } else {
                        void createImageFileNode(f, offsetPos);
                    }
                }
            } else {
                // Without a replacement target, create all files near the canvas center.
                for (let i = 0; i < files.length; i++) {
                    const offsetPos = { x: basePosition.x + i * STAGGER, y: basePosition.y + i * STAGGER };
                    const f = files[i];
                    if (isAudioFile(f)) {
                        void createAudioFileNode(f, offsetPos);
                    } else if (f.type.startsWith("video/")) {
                        void createVideoFileNode(f, offsetPos);
                    } else {
                        void createImageFileNode(f, offsetPos);
                    }
                }
            }

            uploadTargetRef.current = null;
            event.target.value = "";
        },
        [createAudioFileNode, createImageFileNode, createVideoFileNode, screenToCanvas, size.height, size.width],
    );

    const handleDrop = useCallback(
        (event: ReactDragEvent<HTMLDivElement>) => {
            if (browseModeRef.current) return;
            event.preventDefault();
            const files = Array.from(event.dataTransfer.files).filter(
                (item) => item.type.startsWith("image/") || item.type.startsWith("video/") || isAudioFile(item),
            );
            if (!files.length) return;

            const basePos = screenToCanvas(event.clientX, event.clientY);
            const STAGGER = 40;
            for (let i = 0; i < files.length; i++) {
                const pos = { x: basePos.x + i * STAGGER, y: basePos.y + i * STAGGER };
                const f = files[i];
                if (isAudioFile(f)) {
                    void createAudioFileNode(f, pos);
                } else if (f.type.startsWith("video/")) {
                    void createVideoFileNode(f, pos);
                } else {
                    void createImageFileNode(f, pos);
                }
            }
        },
        [createAudioFileNode, createImageFileNode, createVideoFileNode, screenToCanvas],
    );

    const startTitleEditing = useCallback(() => {
        setTitleDraft(currentProject?.title || t("canvas.projectPage.untitledCanvas"));
        setTitleEditing(true);
    }, [currentProject?.title, t]);

    const finishTitleEditing = useCallback(() => {
        const nextTitle = titleDraft.trim();
        if (nextTitle) renameProject(projectId, nextTitle);
        setTitleEditing(false);
    }, [projectId, renameProject, titleDraft]);

    const preventCanvasContextMenu = useCallback((event: ReactMouseEvent) => {
        if ((event.target as HTMLElement).closest("[data-node-id]")) return;
        event.preventDefault();
        setContextMenu(null);
    }, []);

    // solgrid 生成：节点选了 {provider, endpoint} 时走这里，由 daemon 排队调用平台
    const runSolgridGeneration = useCallback(
        async (sourceNode: CanvasNodeData, mode: "image" | "video" | "audio", prompt: string, tool: { provider: string; endpoint: string }) => {
            if (browseModeRef.current) return;
            const nodeId = sourceNode.id;
            const provider = tool.provider;
            const endpoint = tool.endpoint;

            setRunningNodeId(nodeId);
            const controller = startGenerationRequest(nodeId, nodeId, nodeId);
            setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, prompt, status: NODE_STATUS_LOADING, errorDetails: undefined } } : node)));

            try {
                const context = await hydrateNodeGenerationContext(buildNodeGenerationContext(nodeId, nodesRef.current, connectionsRef.current, prompt));
                if (controller.signal.aborted) return;
                const references: string[] = [];
                for (const image of context.referenceImages || []) {
                    if (image.storageKey) references.push(image.storageKey);
                    else if (image.dataUrl) references.push(image.dataUrl);
                    else if (image.url) references.push(image.url);
                }
                const rawParsed = parseRawBodyText(sourceNode.metadata?.rawBody);
                if (rawParsed.error) {
                    message.error(rawParsed.error);
                    return;
                }
                const rawBody = rawParsed.value;
                const globalConfig = useConfigStore.getState().config;
                const params: Record<string, unknown> = {
                    prompt: context.prompt,
                    references,
                    ...(rawBody ? { rawBody } : {}),
                    size: sourceNode.metadata?.size,
                    count: Math.max(1, Number(sourceNode.metadata?.count) || 1),
                    seconds: sourceNode.metadata?.seconds ?? globalConfig.videoSeconds,
                    resolution: sourceNode.metadata?.vquality ?? globalConfig.vquality,
                    generateAudio: sourceNode.metadata?.generateAudio ?? globalConfig.videoGenerateAudio ?? "true",
                    videoMode: sourceNode.metadata?.videoMode ?? globalConfig.videoMode,
                    audioVoice: sourceNode.metadata?.audioVoice,
                    audioFormat: sourceNode.metadata?.audioFormat,
                    audioSpeed: sourceNode.metadata?.audioSpeed,
                };
                // 生成前成本预估：catalog 里带 price.rates，按参考图/输出数/时长估算
                const referenceCount = Array.isArray(params.references) ? params.references.length : 0;
                const rawInputs = rawBodyEstimateInputs(rawBody);
                const outputCount = mode === "image" ? Math.max(1, Number(rawInputs.outputs ?? params.count) || 1) : 1;
                const seconds = mode === "video" ? Number(rawInputs.seconds ?? params.seconds) || 0 : 0;
                const resolution = rawInputs.resolution || (typeof params.resolution === "string" ? params.resolution : undefined);
                const catalog = await listCatalog().catch(() => null);
                const price = findToolPrice(catalog, provider, endpoint);
                const estimated = estimateSpark(price, { outputs: outputCount, references: referenceCount, seconds, resolution });
                const confirmed = await new Promise<boolean>((resolve) => {
                    Modal.confirm({
                        title: mode === "video" ? "确认生成视频" : mode === "audio" ? "确认生成音频" : "确认生成图片",
                        content: (
                            <div className="space-y-1 text-sm">
                                <div className="font-mono text-xs opacity-70">
                                    {provider} · {endpoint}
                                </div>
                                <div className="opacity-70">
                                    {mode === "image"
                                        ? `参考图 ${referenceCount} 张 · 输出 ${outputCount} 张`
                                        : mode === "video"
                                          ? `时长 ${seconds || 5}s · ${resolution || "默认分辨率"}`
                                          : "音频生成"}
                                </div>
                                {typeof estimated === "number" ? (
                                    <div>
                                        预计费用：约 <strong>{estimated}</strong> Spark
                                    </div>
                                ) : (
                                    <div>费用以 solgrid 平台实际计费为准。</div>
                                )}
                                <div className="text-xs opacity-50">实际扣费以平台结算为准</div>
                            </div>
                        ),
                        okText: "生成",
                        cancelText: "取消",
                        onOk: () => resolve(true),
                        onCancel: () => resolve(false),
                    });
                });
                if (!confirmed) return;
                const { run } = await createRun({ projectId, nodeId, provider, endpoint, params });
                solgridRunIdsRef.current.set(nodeId, run.id);
                const final = await waitRun(run.id, controller.signal);
                if (final.status !== "completed") throw new Error(final.error || `生成失败（${final.status}）`);
                const outputs = final.outputs || [];
                if (!outputs.length) throw new Error("平台没有返回产物");
                const [output, ...extraOutputs] = outputs;
                // daemon 已经写回节点与多产物；优先用它返回的文档对齐，拉不到再走本地兜底
                const fresh = await daemonApi.getProject(projectId).catch(() => null);
                if (fresh) {
                    setNodes((prev) => {
                        const merged = mergeGeneratedNodes(prev, fresh.nodes);
                        if (mode !== "image") return merged;
                        // 合并后再按产物真实宽高比修正节点框，避免被本地 loading/success 状态覆盖
                        return merged.map((node) => {
                            if (node.id !== nodeId) return node;
                            const naturalWidth = Number(node.metadata?.naturalWidth);
                            const naturalHeight = Number(node.metadata?.naturalHeight);
                            if (!node.metadata?.content || !naturalWidth || !naturalHeight) return node;
                            const size = fitNodeSize(naturalWidth, naturalHeight, NODE_DEFAULT_SIZE[CanvasNodeType.Image].width, NODE_DEFAULT_SIZE[CanvasNodeType.Image].height);
                            if (node.width === size.width && node.height === size.height) return node;
                            const center = { x: node.position.x + node.width / 2, y: node.position.y + node.height / 2 };
                            return { ...node, position: { x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2) }, width: size.width, height: size.height };
                        });
                    });
                    setConnections(fresh.connections);
                } else {

                    if (mode === "audio") {
                        const audioMeta = await probeAudioMeta(output.url);
                        setNodes((prev) =>
                            prev.map((node) =>
                                node.id === nodeId
                                    ? {
                                          ...node,
                                          metadata: {
                                              ...node.metadata,
                                              ...audioMetadata({ url: output.url, storageKey: output.storageKey, bytes: output.bytes, mimeType: output.mime || "audio/mpeg", durationMs: audioMeta.durationMs }),
                                              prompt: context.prompt,
                                              provider,
                                              endpoint,
                                              status: NODE_STATUS_SUCCESS,
                                              errorDetails: undefined,
                                          },
                                      }
                                    : node,
                            ),
                        );
                    } else if (mode === "image") {
                        const meta = await readImageMeta(output.url);
                        const width = meta?.width ?? (Number(sourceNode.metadata?.naturalWidth) || 0);
                        const height = meta?.height ?? (Number(sourceNode.metadata?.naturalHeight) || 0);
                        setNodes((prev) =>
                            prev.map((node) =>
                                node.id === nodeId
                                    ? {
                                          ...node,
                                          metadata: {
                                              ...node.metadata,
                                              ...imageMetadata({ url: output.url, storageKey: output.storageKey, width, height, bytes: output.bytes, mimeType: output.mime }),
                                              prompt: context.prompt,
                                              provider,
                                              endpoint,
                                              status: NODE_STATUS_SUCCESS,
                                              errorDetails: undefined,
                                          },
                                      }
                                    : node,
                            ),
                        );
                    } else {
                        const videoMeta = await probeVideoMeta(output.url);
                        setNodes((prev) =>
                            prev.map((node) =>
                                node.id === nodeId
                                    ? {
                                          ...node,
                                          metadata: {
                                              ...node.metadata,
                                              ...videoMetadata({ url: output.url, storageKey: output.storageKey, bytes: output.bytes, mimeType: output.mime || "video/mp4", ...videoMeta }),
                                              prompt: context.prompt,
                                              provider,
                                              endpoint,
                                              status: NODE_STATUS_SUCCESS,
                                              errorDetails: undefined,
                                          },
                                      }
                                    : node,
                            ),
                        );
                    }
                    // 数量 N > 1 时，其余产物建成右侧节点，避免"付了 N 份钱只拿到 1 份"
                    if (extraOutputs.length) {
                        const created: CanvasNodeData[] = [];
                        for (const [index, item] of extraOutputs.entries()) {
                            let metadata;
                            if (item.mime?.startsWith("video/")) {
                                const meta = await probeVideoMeta(item.url);
                                metadata = videoMetadata({ url: item.url, storageKey: item.storageKey, bytes: item.bytes, mimeType: item.mime, ...meta });
                            } else if (item.mime?.startsWith("audio/")) {
                                const meta = await probeAudioMeta(item.url);
                                metadata = audioMetadata({ url: item.url, storageKey: item.storageKey, bytes: item.bytes, mimeType: item.mime, durationMs: meta.durationMs });
                            } else {
                                const meta = await readImageMeta(item.url);
                                metadata = imageMetadata({ url: item.url, storageKey: item.storageKey, width: meta?.width ?? 0, height: meta?.height ?? 0, bytes: item.bytes, mimeType: item.mime });
                            }
                            const type = item.mime?.startsWith("video/") ? CanvasNodeType.Video : item.mime?.startsWith("audio/") ? CanvasNodeType.Audio : CanvasNodeType.Image;
                            // 多产物节点按产物真实宽高比建节点，并带上生成参数，避免面板显示成默认 1:1
                            const width = sourceNode.width || NODE_DEFAULT_SIZE[type].width;
                            const ratio = metadata.naturalWidth && metadata.naturalHeight ? metadata.naturalWidth / metadata.naturalHeight : 1;
                            const height = Math.round(width / ratio);
                            const left = sourceNode.position.x + sourceNode.width + 320;
                            const top = sourceNode.position.y + index * (height + 32);
                            created.push({
                                ...createCanvasNode(type, { x: left + width / 2, y: top + height / 2 }, {
                                    ...metadata,
                                    ...(sourceNode.metadata?.size ? { size: sourceNode.metadata.size } : {}),
                                    count: 1,
                                    generationMode: type,
                                    prompt: context.prompt,
                                    provider,
                                    endpoint,
                                }),
                                title: `${sourceNode.title || context.prompt.slice(0, 24) || "生成结果"} -${index + 1}`,
                            });
                        }
                        if (created.length) setNodes((prev) => [...prev, ...created]);
                    }

                }
                message.success(`生成完成${outputs.length > 1 ? `（${outputs.length} 个产物）` : ""}${typeof final.costSpark === "number" ? `（${final.costSpark} Spark）` : ""}`);
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const detail = error instanceof Error ? error.message : "生成失败";
                message.error(detail);
                setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_ERROR, errorDetails: detail } } : node)));
            } finally {
                solgridRunIdsRef.current.delete(nodeId);
                finishGenerationRequest(nodeId, controller);
                setRunningNodeId((current) => (current === nodeId ? null : current));
            }
        },
        [finishGenerationRequest, message, projectId, startGenerationRequest],
    );

    const sendTextToAgent = useCallback(
        async (node: CanvasNodeData, promptText: string) => {
            const request = promptText.trim();
            if (!request) {
                message.warning("先填写文本生成要求");
                return;
            }
            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : item)));
            useAgentStore.getState().openPanel();
            const instruction = [
                `请为画布文本节点 ${node.id} 生成内容，并调用 canvas_write_text 写入该节点。`,
                `projectId=${projectId}，nodeId=${node.id}。只修改这个节点，不要新建节点、不要修改其他节点。`,
                node.title ? `节点标题：${node.title}` : "",
                node.metadata?.content ? `节点当前内容（可供改写）：\n${String(node.metadata.content).slice(0, 2000)}` : "",
                `生成要求：${request}`,
                "只输出正文内容，不要解释。",
            ]
                .filter(Boolean)
                .join("\n");
            window.dispatchEvent(new CustomEvent("canvas:agent-request", { detail: { text: instruction, nodeId: node.id } }));
            // Agent 没写回时给出兜底提示（正常文本生成远快于 3 分钟）
            window.setTimeout(() => {
                const current = nodesRef.current.find((item) => item.id === node.id);
                if (current?.metadata?.status === NODE_STATUS_LOADING) {
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: "Agent 未在 3 分钟内写回文本，请检查对话是否报错" } } : item)));
                }
            }, 3 * 60 * 1000);
        },
        [message, projectId, setNodes],
    );

    useEffect(() => {
        const onTextError = (event: Event) => {
            const detail = (event as CustomEvent<{ nodeId?: string; error?: string }>).detail;
            if (!detail?.nodeId) return;
            setNodes((prev) => prev.map((item) => (item.id === detail.nodeId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: detail.error || "文本生成失败" } } : item)));
        };
        window.addEventListener("canvas:agent-text-error", onTextError);
        return () => window.removeEventListener("canvas:agent-text-error", onTextError);
    }, [setNodes]);

    const handleGenerateNode = useCallback(
        async (nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => {
            if (browseModeRef.current) return;
            const sourceNode = nodesRef.current.find((node) => node.id === nodeId);
            // 文本节点没有 Solgrid 端点：交给本地 Agent 生成，由 Agent 通过 canvas_write_text 回写
            if (mode === "text" && sourceNode?.type === CanvasNodeType.Text) {
                // 文本节点有内容时按偏好决定覆盖还是新建；新建时 Agent 只写新节点，源节点保持原样
                let target = sourceNode;
                const hasContent = Boolean(sourceNode.metadata?.content?.trim());
                if (hasContent && effectiveConfig.nodeRegenerateBehavior !== "overwrite") {
                    const textSize = NODE_DEFAULT_SIZE[CanvasNodeType.Text];
                    const position = {
                        x: (sourceNode.position?.x || 0) + (sourceNode.width || textSize.width) + 96,
                        y: (sourceNode.position?.y || 0) + ((sourceNode.height || textSize.height) - textSize.height) / 2,
                    };
                    const created = createCanvasNode(CanvasNodeType.Text, position, { prompt, content: "", status: NODE_STATUS_LOADING });
                    target = { ...created, id: created.id, title: prompt.slice(0, 32) || "Text" };
                    setNodes((prev) => [...prev, target]);
                    setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: sourceNode.id, toNodeId: target.id }]);
                    setSelectedNodeIds(new Set([target.id]));
                }
                await sendTextToAgent(target, prompt);
                return;
            }
            // 图片/视频一律走 solgrid：节点自己选了模型就用节点的，否则用设置里的默认模型
            if (isSolgridGenerationMode(mode) && sourceNode) {
                const own = sourceNode.metadata?.provider && sourceNode.metadata?.endpoint ? { provider: sourceNode.metadata.provider, endpoint: sourceNode.metadata.endpoint } : null;
                const config = useConfigStore.getState().config;
                const fallback = mode === "video" ? config.defaultVideoTool : mode === "audio" ? config.defaultAudioTool : config.defaultImageTool;
                const tool = own ?? (fallback ? { provider: fallback.provider, endpoint: fallback.endpoint } : null);
                if (!tool) {
                    message.warning("还没有默认模型：请到设置 → 渠道 里选一个，或在节点上单独选择");
                    return;
                }
                // 「已有内容 + 新建节点」：新建一个同类型空节点承接结果，源节点继续作为参考/提示
                const overwriteExisting = effectiveConfig.nodeRegenerateBehavior === "overwrite";
                let targetNode = sourceNode;
                if (!overwriteExisting && sourceNode.metadata?.content) {
                    const outputType = mode === "image" ? CanvasNodeType.Image : mode === "video" ? CanvasNodeType.Video : CanvasNodeType.Audio;
                    const spec = NODE_DEFAULT_SIZE[outputType];
                    const { content: _content, storageKey: _storageKey, naturalWidth: _naturalWidth, naturalHeight: _naturalHeight, bytes: _bytes, mimeType: _mimeType, durationMs: _durationMs, images: _images, texts: _texts, primaryImageId: _primaryImageId, primaryTextId: _primaryTextId, videoTaskId: _videoTaskId, videoTaskProvider: _videoTaskProvider, status: _status, errorDetails: _errorDetails, references: _references, generationType: _generationType, ...configMetadata } = sourceNode.metadata || {};
                    const created = createCanvasNode(outputType, { x: sourceNode.position.x + sourceNode.width / 2 + spec.width / 2 + 96, y: sourceNode.position.y + sourceNode.height / 2 }, {
                        ...configMetadata,
                        prompt,
                        status: NODE_STATUS_LOADING,
                        errorDetails: undefined,
                    });
                    targetNode = { ...created, title: prompt.slice(0, 32) || created.title };
                    // 图片节点新建结果节点时继承上游参考连线，不连旧节点（反馈 #5）
                    const upstreamIds = mode === "image" && sourceNode.type === CanvasNodeType.Image
                        ? [...new Set(buildNodeGenerationInputs(sourceNode.id, nodesRef.current, connectionsRef.current).flatMap((input) => (input.type === "group" ? input.children.map((child) => child.nodeId) : [input.nodeId])))]
                        : [sourceNode.id];
                    const edges = upstreamIds.map((fromNodeId) => ({ id: nanoid(), fromNodeId, toNodeId: targetNode.id }));
                    // 新节点承接了新提示词，老图片节点清掉草稿，回退显示自身的 prompt（与旧图一致）
                    const sourceDraft = sourceNode.type === CanvasNodeType.Image && sourceNode.metadata?.composerContent;
                    const nodesWithClearedDraft = (nodes: CanvasNodeData[]) =>
                        sourceDraft ? nodes.map((node) => (node.id === sourceNode.id ? { ...node, metadata: { ...node.metadata, composerContent: null } } : node)) : nodes;
                    nodesRef.current = [...nodesWithClearedDraft(nodesRef.current), targetNode];
                    connectionsRef.current = [...connectionsRef.current, ...edges];
                    setNodes((prev) => [...nodesWithClearedDraft(prev), targetNode]);
                    setConnections((prev) => [...prev, ...edges]);
                    setSelectedNodeIds(new Set([targetNode.id]));
                    setDialogNodeId(targetNode.id);
                }
                await runSolgridGeneration(targetNode, mode, prompt, tool);
                return;
            }
            const generationConfig = buildGenerationConfig(effectiveConfig, sourceNode, mode);
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }

            // useBuiltinPanel.writeBackToSelf reuses built-in generation while writing the result back to the plugin node.
            // Image mode currently supports display-only nodes such as panoramas, with a useBuiltinPanel.promptPrefix.
            const builtinPanel = sourceNode ? getNodeDefinition(sourceNode.type)?.useBuiltinPanel : undefined;
            if (sourceNode && builtinPanel?.writeBackToSelf && builtinPanel.mode === "image") {
                const scene = prompt.trim();
                if (!scene) return;
                setRunningNodeId(nodeId);
                const controller = startGenerationRequest(nodeId, nodeId, nodeId);
                setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, prompt: scene, status: NODE_STATUS_LOADING, errorDetails: undefined } } : node)));
                try {
                    const fullPrompt = (builtinPanel.promptPrefix || "") + scene;
                    const context = await hydrateNodeGenerationContext(buildNodeGenerationContext(nodeId, nodesRef.current, connectionsRef.current, fullPrompt));
                    const refs = context.referenceImages;
                    const image = refs.length
                        ? await requestEdit({ ...generationConfig, count: "1" }, context.prompt, refs, { signal: controller.signal }).then((items) => items[0])
                        : await requestGeneration({ ...generationConfig, count: "1" }, context.prompt, { signal: controller.signal }).then((items) => items[0]);
                    const uploaded = await uploadImage(image.dataUrl, { signal: controller.signal });
                    setNodes((prev) =>
                        prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, ...imageMetadata(uploaded), prompt: scene, model: generationConfig.model, status: NODE_STATUS_SUCCESS, errorDetails: undefined } } : node)),
                    );
                    setDialogNodeId(null);
                } catch (error) {
                    if (!isGenerationCanceled(error)) {
                        const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                        message.error(errorDetails);
                        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_ERROR, errorDetails } } : node)));
                    }
                } finally {
                    finishGenerationRequest(nodeId, controller);
                }
                return;
            }

            setRunningNodeId(nodeId);
            const overwriteExisting = effectiveConfig.nodeRegenerateBehavior === "overwrite";
            const runController = startGenerationRequest(nodeId, nodeId, nodeId);
            const sourceTextContent = sourceNode?.type === CanvasNodeType.Text ? sourceNode.metadata?.content?.trim() || "" : "";
            const editingTextNode = mode === "text" && Boolean(sourceTextContent);
            const generationContext = await hydrateNodeGenerationContext(
                buildNodeGenerationContext(nodeId, nodesRef.current, connectionsRef.current, editingTextNode ? t("canvas.projectPage.editTextPrompt", { source: sourceTextContent, prompt }) : prompt),
            );
            const effectivePrompt = generationContext.prompt.trim();
            if (runController.signal.aborted) {
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId(null);
                return;
            }
            const markSourceStatus = sourceNode?.type !== CanvasNodeType.Image && !editingTextNode;
            const sourceStatusBefore = sourceNode?.metadata?.status;
            if (!effectivePrompt && (mode === "text" || mode === "audio")) {
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId(null);
                return;
            }
            let pendingChildIds: string[] = [];
            if (markSourceStatus) setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, ...(node.type === CanvasNodeType.Config ? {} : { prompt }), status: NODE_STATUS_LOADING, errorDetails: undefined } } : node)));

            try {
                if (mode === "image") {
                    const count = getGenerationCount(generationConfig.count);
                    const isConfigNode = sourceNode?.type === CanvasNodeType.Config;
                    const isImageNode = sourceNode?.type === CanvasNodeType.Image;
                    const isEmptyImageNode = isImageNode && !sourceNode?.metadata?.content;
                    const reuseImageNode = isImageNode && (overwriteExisting || isEmptyImageNode);
                    // 无论覆盖还是新建，都不把当前节点已生成的图作为参考图；参考只来自上游连线
                    const referenceImages = generationContext.referenceImages;
                    const generationType = referenceImages.length ? ("edit" as const) : ("generation" as const);
                    const generationMetadata = buildImageGenerationMetadata(generationType, generationConfig, count, referenceImages);
                    const parentConfig = NODE_DEFAULT_SIZE[isConfigNode ? CanvasNodeType.Config : isImageNode ? CanvasNodeType.Image : CanvasNodeType.Text];
                    const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
                    const parentPosition = sourceNode?.position || { x: 0, y: 0 };
                    const rootId = reuseImageNode ? nodeId : nanoid();
                    const imageIds = Array.from({ length: count }, () => nanoid());
                    pendingChildIds = [rootId];
                    const rootNode: CanvasNodeData = {
                        id: rootId,
                        type: CanvasNodeType.Image,
                        title: effectivePrompt.slice(0, 32) || "Generated Image",
                        position: {
                            x: reuseImageNode ? parentPosition.x : parentPosition.x + parentConfig.width + 96,
                            y: parentPosition.y + parentConfig.height / 2 - imageConfig.height / 2,
                        },
                        width: reuseImageNode ? sourceNode?.width || imageConfig.width : imageConfig.width,
                        height: reuseImageNode ? sourceNode?.height || imageConfig.height : imageConfig.height,
                        metadata: {
                            prompt: effectivePrompt,
                            status: NODE_STATUS_LOADING,
                            images: imageIds.map((id) => ({ id, status: NODE_STATUS_LOADING, content: "", naturalWidth: 0, naturalHeight: 0, bytes: 0, mimeType: "" })),
                            primaryImageId: undefined,
                            ...generationMetadata,
                        },
                    };

                    setNodes((prev) => [
                        ...prev.map((node) =>
                            node.id === nodeId
                                ? isConfigNode
                                    ? {
                                          ...node,
                                          metadata: { ...node.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined },
                                      }
                                    : reuseImageNode
                                      ? {
                                            ...node,
                                            position: rootNode.position,
                                            width: rootNode.width,
                                            height: rootNode.height,
                                            title: rootNode.title,
                                            metadata: { ...node.metadata, ...rootNode.metadata, content: undefined, storageKey: undefined, naturalWidth: undefined, naturalHeight: undefined, bytes: undefined, mimeType: undefined, errorDetails: undefined },
                                        }
                                      : isImageNode
                                        ? {
                                              ...node,
                                              metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS, errorDetails: undefined },
                                          }
                                        : {
                                              ...node,
                                              type: CanvasNodeType.Text,
                                              title: prompt.slice(0, 32) || "Prompt",
                                              width: parentConfig.width,
                                              height: parentConfig.height,
                                              metadata: { ...node.metadata, content: prompt, prompt, status: NODE_STATUS_SUCCESS, fontSize: 14, errorDetails: undefined },
                                          }
                                : node,
                        ),
                        ...(reuseImageNode ? [] : [rootNode]),
                    ]);
                    if (!reuseImageNode) {
                        // 新节点不再连旧节点：图片节点连到真正参与请求的上游参考图，保证 UI 与请求一致
                        // 图片节点：继承全部上游资源连线（图片/视频/音频/文本；组展开到成员）
                        const upstreamIds = isImageNode
                            ? [...new Set(buildNodeGenerationInputs(nodeId, nodesRef.current, connectionsRef.current).flatMap((input) => (input.type === "group" ? input.children.map((child) => child.nodeId) : [input.nodeId])))]
                            : [nodeId];
                        const fromIds = upstreamIds;
                        if (fromIds.length) setConnections((prev) => [...prev, ...fromIds.map((fromId) => ({ id: nanoid(), fromNodeId: fromId, toNodeId: rootId }))]);
                    }
                    setSelectedNodeIds(new Set([nodeId]));
                    setSelectedConnectionId(null);
                    setDialogNodeId(nodeId);

                    const controller = rootId === nodeId ? runController : startGenerationRequest(rootId, nodeId, nodeId, runController);
                    let hasSuccess = false;
                    let hasFailure = false;
                    let firstError = "";
                    await Promise.all(
                        imageIds.map(async (imageId) => {
                            try {
                                const image = referenceImages.length
                                    ? await requestEdit({ ...generationConfig, count: "1" }, effectivePrompt, referenceImages, { signal: controller.signal }).then((items) => items[0])
                                    : await requestGeneration({ ...generationConfig, count: "1" }, effectivePrompt, { signal: controller.signal }).then((items) => items[0]);
                                const uploaded = await uploadImage(image.dataUrl, { signal: controller.signal });
                                const imageSize = fitNodeSize(uploaded.width, uploaded.height, imageConfig.width, imageConfig.height);
                                const item: CanvasNodeImage = { id: imageId, status: NODE_STATUS_SUCCESS, content: uploaded.url, storageKey: uploaded.storageKey, naturalWidth: uploaded.width, naturalHeight: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType };
                                setNodes((prev) =>
                                    prev.map((node) => {
                                        if (node.id !== rootId) return node;
                                        const images = node.metadata?.images?.map((image) => (image.id === imageId ? item : image)) || [];
                                        if (node.metadata?.primaryImageId) return { ...node, metadata: { ...node.metadata, images } };
                                        const center = { x: node.position.x + node.width / 2, y: node.position.y + node.height / 2 };
                                        return {
                                            ...node,
                                            position: { x: center.x - imageSize.width / 2, y: center.y - imageSize.height / 2 },
                                            ...imageSize,
                                            metadata: {
                                                ...node.metadata,
                                                content: item.content,
                                                storageKey: item.storageKey,
                                                naturalWidth: item.naturalWidth,
                                                naturalHeight: item.naturalHeight,
                                                bytes: item.bytes,
                                                mimeType: item.mimeType,
                                                images,
                                                primaryImageId: imageId,
                                            },
                                        };
                                    }),
                                );
                                hasSuccess = true;
                                if (isConfigNode) setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS, errorDetails: undefined } } : node)));
                                return true;
                            } catch (error) {
                                if (isGenerationCanceled(error)) return false;
                                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                                if (!firstError) firstError = errorDetails;
                                hasFailure = true;
                                setNodes((prev) => prev.map((node) => (node.id === rootId ? { ...node, metadata: { ...node.metadata, images: node.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails } : image)) } } : node)));
                            }
                            return false;
                        }),
                    );
                    if (rootId !== nodeId) finishGenerationRequest(rootId, controller);
                    if (controller.signal.aborted) {
                        setNodes((prev) => prev.map((node) => (node.id === nodeId && isConfigNode && node.metadata?.status === NODE_STATUS_LOADING ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_IDLE, errorDetails: undefined } } : node)));
                        return;
                    }
                    if (hasFailure) {
                        message.error(hasSuccess ? t("canvas.projectPage.partialFailed") : firstError || t("canvas.projectPage.generationFailed"));
                    }
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === nodeId && isConfigNode
                                ? { ...node, metadata: { ...node.metadata, status: hasSuccess ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: hasSuccess ? undefined : t("canvas.projectPage.generationFailed") } }
                                : node.id === rootId
                                  ? { ...node, metadata: { ...node.metadata, status: hasSuccess ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: hasSuccess ? undefined : t("canvas.projectPage.allFailed") } }
                                    : node,
                        ),
                    );
                    return;
                }

                if (mode === "video") {
                    const spec = nodeSizeFromRatio(generationConfig.size, NODE_DEFAULT_SIZE[CanvasNodeType.Video].width, NODE_DEFAULT_SIZE[CanvasNodeType.Video].height) || NODE_DEFAULT_SIZE[CanvasNodeType.Video];
                    const isEmptyVideoNode = sourceNode?.type === CanvasNodeType.Video && !sourceNode.metadata?.content;
                    const reuseVideoNode = sourceNode?.type === CanvasNodeType.Video && (overwriteExisting || isEmptyVideoNode);
                    const videoId = reuseVideoNode ? nodeId : nanoid();
                    const parent = sourceNode?.position || { x: 0, y: 0 };
                    const videoNode: CanvasNodeData = {
                        id: videoId,
                        type: CanvasNodeType.Video,
                        title: effectivePrompt.slice(0, 32) || "Generated Video",
                        position: reuseVideoNode ? sourceNode.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y },
                        width: reuseVideoNode ? sourceNode.width : spec.width,
                        height: reuseVideoNode ? sourceNode.height : spec.height,
                        metadata: {
                            prompt: effectivePrompt,
                            status: NODE_STATUS_LOADING,
                            model: generationConfig.model,
                            size: generationConfig.size,
                            seconds: generationConfig.videoSeconds,
                            vquality: generationConfig.vquality,
                            generateAudio: generationConfig.videoGenerateAudio,
                            watermark: generationConfig.videoWatermark,
                            videoMode: generationConfig.videoMode,
                            references: generationReferenceUrls(generationContext),
                        },
                    };
                    pendingChildIds = [videoId];
                    setNodes((prev) =>
                        reuseVideoNode
                            ? prev.map((node) => (node.id === nodeId ? { ...node, ...videoNode } : node))
                            : [...prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS } } : node)), videoNode],
                    );
                    if (!reuseVideoNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: videoId }]);
                    const controller = startGenerationRequest(videoId, nodeId, nodeId, runController);
                    try {
                        await completeVideoNodeTask(videoId, generationConfig, effectivePrompt, generationContext.referenceImages, controller.signal, {
                            size: generationConfig.size,
                            seconds: generationConfig.videoSeconds,
                            vquality: generationConfig.vquality,
                            generateAudio: generationConfig.videoGenerateAudio,
                            watermark: generationConfig.videoWatermark,
                            videoMode: generationConfig.videoMode,
                            references: generationReferenceUrls(generationContext),
                        }, generationContext.referenceVideos, generationContext.referenceAudios);
                    } finally {
                        finishGenerationRequest(videoId, controller);
                    }
                    return;
                }

                if (mode === "audio") {
                    const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
                    const isEmptyAudioNode = sourceNode?.type === CanvasNodeType.Audio && !sourceNode.metadata?.content;
                    const reuseAudioNode = sourceNode?.type === CanvasNodeType.Audio && (overwriteExisting || isEmptyAudioNode);
                    const audioId = reuseAudioNode ? nodeId : nanoid();
                    const parent = sourceNode?.position || { x: 0, y: 0 };
                    const audioNode: CanvasNodeData = {
                        id: audioId,
                        type: CanvasNodeType.Audio,
                        title: effectivePrompt.slice(0, 32) || "Generated Audio",
                        position: reuseAudioNode ? sourceNode.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y + ((sourceNode?.height || spec.height) - spec.height) / 2 },
                        width: reuseAudioNode ? sourceNode.width : spec.width,
                        height: reuseAudioNode ? sourceNode.height : spec.height,
                        metadata: { prompt: effectivePrompt, status: NODE_STATUS_LOADING, ...buildAudioGenerationMetadata(generationConfig) },
                    };
                    pendingChildIds = [audioId];
                    setNodes((prev) =>
                        reuseAudioNode
                            ? prev.map((node) => (node.id === nodeId ? { ...node, ...audioNode } : node))
                            : [...prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS } } : node)), audioNode],
                    );
                    if (!reuseAudioNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: audioId }]);
                    const controller = startGenerationRequest(audioId, nodeId, nodeId, runController);
                    try {
                        const audio = await storeGeneratedAudio(await requestAudioGeneration(generationConfig, effectivePrompt, { signal: controller.signal }), generationConfig.audioFormat);
                        setNodes((prev) => prev.map((node) => (node.id === audioId ? { ...node, metadata: { ...node.metadata, ...audioMetadata(audio), prompt: effectivePrompt, ...buildAudioGenerationMetadata(generationConfig) } } : node)));
                    } finally {
                        finishGenerationRequest(audioId, controller);
                    }
                    return;
                }

                const isConfigNode = sourceNode?.type === CanvasNodeType.Config;
                const textCount = getGenerationCount(String(sourceNode?.metadata?.textCount || 1));
                const parentConfig = NODE_DEFAULT_SIZE[isConfigNode ? CanvasNodeType.Config : CanvasNodeType.Text];
                const textConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Text];
                const parentPosition = sourceNode?.position || { x: 0, y: 0 };
                const isEmptyTextNode = sourceNode?.type === CanvasNodeType.Text && !sourceTextContent;
                const reuseTextNode = sourceNode?.type === CanvasNodeType.Text && (overwriteExisting || isEmptyTextNode);
                const rootId = reuseTextNode ? nodeId : nanoid();
                const textIds = Array.from({ length: textCount }, () => nanoid());
                const rootNode: CanvasNodeData = {
                    id: rootId,
                    type: CanvasNodeType.Text,
                    title: effectivePrompt.slice(0, 32) || "Generated Text",
                    position: reuseTextNode ? sourceNode.position : { x: parentPosition.x + parentConfig.width + 96, y: parentPosition.y + parentConfig.height / 2 - textConfig.height / 2 },
                    width: reuseTextNode ? sourceNode.width : textConfig.width,
                    height: reuseTextNode ? sourceNode.height : textConfig.height,
                    metadata: {
                        prompt: effectivePrompt,
                        status: NODE_STATUS_LOADING,
                        fontSize: 14,
                        model: generationConfig.model,
                        reasoningEffort: generationConfig.reasoningEffort,
                        textCount,
                        texts: textIds.map((id) => ({ id, status: NODE_STATUS_LOADING, content: "" })),
                        primaryTextId: textIds[0],
                    },
                };
                pendingChildIds = [rootId];
                setNodes((prev) =>
                    reuseTextNode
                        ? prev.map((node) => (node.id === nodeId ? { ...node, ...rootNode } : node))
                        : [...prev.map((node) => (node.id === nodeId && isConfigNode ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : node)), rootNode],
                );
                if (!reuseTextNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: rootId }]);
                setSelectedNodeIds(new Set([nodeId]));
                setSelectedConnectionId(null);
                setDialogNodeId(nodeId);

                const controller = rootId === nodeId ? runController : startGenerationRequest(rootId, nodeId, nodeId, runController);
                const results = await Promise.all(
                    textIds.map(async (textId): Promise<CanvasNodeText | null> => {
                        let streamed = "";
                        try {
                            const answer = await requestImageQuestion(
                                generationConfig,
                                buildNodeResponseMessages({ ...generationContext, prompt: effectivePrompt }),
                                (text) => {
                                    streamed = text;
                                    setNodes((prev) =>
                                        prev.map((node) =>
                                            node.id === rootId
                                                ? {
                                                      ...node,
                                                      metadata: {
                                                          ...node.metadata,
                                                          ...(node.metadata?.primaryTextId === textId ? { content: text } : {}),
                                                          texts: node.metadata?.texts?.map((item) => (item.id === textId ? { ...item, content: text } : item)),
                                                      },
                                                  }
                                                : node,
                                        ),
                                    );
                                },
                                { signal: controller.signal },
                            );
                            const content = answer || streamed;
                            setNodes((prev) =>
                                prev.map((node) =>
                                    node.id === rootId
                                        ? {
                                              ...node,
                                              metadata: {
                                                  ...node.metadata,
                                                  ...(node.metadata?.primaryTextId === textId ? { content } : {}),
                                                  texts: node.metadata?.texts?.map((item) => (item.id === textId ? { ...item, content, status: NODE_STATUS_SUCCESS } : item)),
                                              },
                                          }
                                        : node,
                                ),
                            );
                            return { id: textId, status: NODE_STATUS_SUCCESS, content } satisfies CanvasNodeText;
                        } catch (error) {
                            if (isGenerationCanceled(error)) return null;
                            const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                            setNodes((prev) => prev.map((node) => (node.id === rootId ? { ...node, metadata: { ...node.metadata, texts: node.metadata?.texts?.map((item) => (item.id === textId ? { ...item, status: NODE_STATUS_ERROR, errorDetails } : item)) } } : node)));
                            return { id: textId, status: NODE_STATUS_ERROR, content: "", errorDetails } satisfies CanvasNodeText;
                        }
                    }),
                );
                if (rootId !== nodeId) finishGenerationRequest(rootId, controller);
                if (controller.signal.aborted) return;
                const completedTexts = results.flatMap((item) => (item?.status === NODE_STATUS_SUCCESS ? [item] : []));
                const failedTexts = results.filter((item) => item?.status === NODE_STATUS_ERROR);
                const firstText = completedTexts[0];
                if (completedTexts.length <= 1) setExpandedBatchNodeIds((current) => new Set([...current].filter((id) => id !== rootId)));
                if (failedTexts.length) message.error(firstText ? t("canvas.projectPage.partialTextFailed") : failedTexts[0]?.errorDetails || t("canvas.projectPage.generationFailed"));
                setNodes((prev) =>
                    prev.map((node) => {
                        if (node.id === rootId) {
                            const primaryText = completedTexts.find((text) => text.id === node.metadata?.primaryTextId) || firstText;
                            return {
                                ...node,
                                metadata: {
                                    ...node.metadata,
                                    content: primaryText?.content || "",
                                    texts: completedTexts,
                                    primaryTextId: primaryText?.id,
                                    status: primaryText ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                                    errorDetails: primaryText ? undefined : t("canvas.projectPage.generationFailed"),
                                },
                            };
                        }
                        return node.id === nodeId && isConfigNode ? { ...node, metadata: { ...node.metadata, status: firstText ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: firstText ? undefined : t("canvas.projectPage.generationFailed") } } : node;
                    }),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                message.error(errorDetails);
                setNodes((prev) =>
                    prev.map((node) => {
                        const isTarget = pendingChildIds.includes(node.id);
                        if (node.id === nodeId && !isTarget) {
                            // 默认「新建节点」时，源节点只负责提供提示/参考；失败不能把源节点也标成失败
                            return { ...node, metadata: { ...node.metadata, status: sourceStatusBefore || NODE_STATUS_SUCCESS, errorDetails: undefined } };
                        }
                        if (!isTarget && node.id !== nodeId) return node;
                        return {
                            ...node,
                            metadata: {
                                ...node.metadata,
                                status: NODE_STATUS_ERROR,
                                errorDetails,
                                ...(isVideoTaskFailed(error) && node.type === CanvasNodeType.Video ? { videoTaskId: undefined } : {}),
                            },
                        };
                    }),
                );
            } finally {
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId(null);
            }
        },
        [completeVideoNodeTask, effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, runSolgridGeneration, startGenerationRequest, t],
    );
    useEffect(() => {
        generateNodeRef.current = handleGenerateNode;
    }, [handleGenerateNode]);

    const handleRetryNode = useCallback(
        async (node: CanvasNodeData, imageId?: string) => {
            if (hasResumableVideoTask(node)) {
                await pollVideoNodeTask(node);
                return;
            }
            // 图片节点：有 solgrid 调用坐标时直接重跑，不再走旧渠道
            if (node.type === CanvasNodeType.Image) {
                const runtimeConfig = useConfigStore.getState().config;
                const provider = node.metadata?.provider || runtimeConfig.defaultImageTool?.provider;
                const endpoint = node.metadata?.endpoint || runtimeConfig.defaultImageTool?.endpoint;
                const retryPrompt = (node.metadata?.prompt || "").trim();
                if (provider && endpoint && retryPrompt) {
                    setRunningNodeId(node.id);
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : item)));
                    const controller = startGenerationRequest(node.id, node.id, node.id);
                    try {
                        const references = node.metadata?.generationType === "edit" && node.metadata?.storageKey ? [node.metadata.storageKey] : [];
                        const uploaded = await runSolgridImageEdit({ node, prompt: retryPrompt, references, childId: node.id, signal: controller.signal, useRawBody: true });
                        const size = fitNodeSize(uploaded.width, uploaded.height, node.width, node.height);
                        setNodes((prev) =>
                            prev.map((item) =>
                                item.id === node.id
                                    ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...imageMetadata(uploaded), prompt: retryPrompt, provider: uploaded.provider, endpoint: uploaded.endpoint } }
                                    : item,
                            ),
                        );
                    } catch (error) {
                        if (!isGenerationCanceled(error)) {
                            const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                            message.error(errorDetails);
                            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails } } : item)));
                        }
                    } finally {
                        finishGenerationRequest(node.id, controller);
                        setRunningNodeId(null);
                    }
                    return;
                }
            }
            const sourceNode = findRetrySourceNode(node.id, nodesRef.current, connectionsRef.current) || node;
            const savedImageMetadata = node.type === CanvasNodeType.Image ? node.metadata : undefined;
            const hasSavedImageMetadata = Boolean(savedImageMetadata?.generationType);
            const generationConfig =
                hasSavedImageMetadata && savedImageMetadata
                    ? {
                          ...effectiveConfig,
                          model: savedImageMetadata.model || effectiveConfig.imageModel || effectiveConfig.model,
                          quality: savedImageMetadata.quality || effectiveConfig.quality,
                          size: savedImageMetadata.size || effectiveConfig.size,
                          background: savedImageMetadata.background ?? effectiveConfig.background,
                          count: "1",
                      }
                    : { ...buildGenerationConfig(effectiveConfig, sourceNode, node.type === CanvasNodeType.Text ? "text" : node.type === CanvasNodeType.Video ? "video" : node.type === CanvasNodeType.Audio ? "audio" : "image"), count: "1" };
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }

            const context = hasSavedImageMetadata ? null : await hydrateNodeGenerationContext(buildNodeGenerationContext(sourceNode.id, nodesRef.current, connectionsRef.current, sourceNode.metadata?.prompt || node.metadata?.prompt || ""));
            const prompt = (savedImageMetadata?.prompt || context?.prompt || "").trim();
            if (!prompt) {
                message.warning(t("canvas.projectPage.retryPromptMissing"));
                return;
            }
            const generationType = savedImageMetadata?.generationType;
            const useReferenceImages = generationType ? generationType === "edit" : Boolean(context?.referenceImages.length);
            const retryReferenceImages =
                hasSavedImageMetadata && savedImageMetadata ? await resolveMetadataReferences(savedImageMetadata) : useReferenceImages ? (context?.referenceImages.length ? context.referenceImages : sourceNodeReferenceImages(sourceNode)) : [];
            if (useReferenceImages && !retryReferenceImages) {
                message.error(t("canvas.projectPage.referenceMissing"));
                setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: item.metadata?.content ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: item.metadata?.content ? undefined : t("canvas.projectPage.referenceMissing"), images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails: t("canvas.projectPage.referenceMissing") } : image)) } } : item)));
                return;
            }
            const retryImages = retryReferenceImages || [];

            setRunningNodeId(node.id);
            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined, images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_LOADING, errorDetails: undefined } : image)) } } : item)));
            const controller = startGenerationRequest(node.id, sourceNode.id, node.id);

            try {
                if (node.type === CanvasNodeType.Text) {
                    if (!context) return;
                    let streamed = "";
                    const answer = await requestImageQuestion(
                        generationConfig,
                        buildNodeResponseMessages({ ...context, prompt }),
                        (text) => {
                            streamed = text;
                            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, type: CanvasNodeType.Text, metadata: { ...item.metadata, content: text, status: NODE_STATUS_LOADING } } : item)));
                        },
                        { signal: controller.signal },
                    );
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, type: CanvasNodeType.Text, metadata: { ...item.metadata, content: answer || streamed, prompt, status: NODE_STATUS_SUCCESS } } : item)));
                    return;
                }
                if (node.type === CanvasNodeType.Video) {
                    await completeVideoNodeTask(node.id, generationConfig, prompt, retryImages, controller.signal, {
                        size: generationConfig.size,
                        seconds: generationConfig.videoSeconds,
                        vquality: generationConfig.vquality,
                        generateAudio: generationConfig.videoGenerateAudio,
                        watermark: generationConfig.videoWatermark,
                        videoMode: generationConfig.videoMode,
                    }, context?.referenceVideos || [], context?.referenceAudios || []);
                    return;
                }
                if (node.type === CanvasNodeType.Audio) {
                    const audio = await storeGeneratedAudio(await requestAudioGeneration(generationConfig, prompt, { signal: controller.signal }), generationConfig.audioFormat);
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, ...audioMetadata(audio), prompt, ...buildAudioGenerationMetadata(generationConfig) } } : item)));
                    return;
                }

                const image = useReferenceImages
                    ? await requestEdit(generationConfig, prompt, retryImages, { signal: controller.signal }).then((items) => items[0])
                    : await requestGeneration(generationConfig, prompt, { signal: controller.signal }).then((items) => items[0]);
                const uploadedImage = await uploadImage(image.dataUrl, { signal: controller.signal });
                const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
                const retryImage: CanvasNodeImage = {
                    id: imageId || node.metadata?.primaryImageId || nanoid(),
                    status: NODE_STATUS_SUCCESS,
                    content: uploadedImage.url,
                    storageKey: uploadedImage.storageKey,
                    naturalWidth: uploadedImage.width,
                    naturalHeight: uploadedImage.height,
                    bytes: uploadedImage.bytes,
                    mimeType: uploadedImage.mimeType,
                };
                const generationMetadata = savedImageMetadata?.generationType
                    ? {
                          generationType: savedImageMetadata.generationType,
                          model: generationConfig.model,
                          size: generationConfig.size,
                          quality: generationConfig.quality,
                          ...(generationConfig.background ? { background: generationConfig.background } : {}),
                          count: savedImageMetadata.count || 1,
                          references: savedImageMetadata.references,
                      }
                    : buildImageGenerationMetadata(useReferenceImages ? "edit" : "generation", generationConfig, 1, retryImages);
                setNodes((prev) =>
                    prev.map((item) => {
                        if (item.id !== node.id) return item;
                        const makePrimary = !imageId || !item.metadata?.content;
                        const edge = imageId ? Math.max(item.width, item.height) : 0;
                        const imageSize = imageId && item.metadata?.freeResize ? { width: item.width, height: item.height } : imageId ? fitNodeSize(uploadedImage.width, uploadedImage.height, edge, edge) : fitNodeSize(uploadedImage.width, uploadedImage.height, imageConfig.width, imageConfig.height);
                        return {
                            ...item,
                            type: CanvasNodeType.Image,
                            ...(makePrimary ? { width: imageSize.width, height: imageSize.height, ...(imageId ? { position: { x: item.position.x + item.width / 2 - imageSize.width / 2, y: item.position.y + item.height / 2 - imageSize.height / 2 } } : {}) } : {}),
                            metadata: {
                                ...item.metadata,
                                ...(makePrimary ? imageMetadata(uploadedImage) : { status: NODE_STATUS_SUCCESS }),
                                images: item.metadata?.images?.map((current) => (current.id === retryImage.id ? retryImage : current)),
                                primaryImageId: makePrimary ? retryImage.id : item.metadata?.primaryImageId,
                                prompt,
                                ...generationMetadata,
                            },
                        };
                    }),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                message.error(errorDetails);
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === node.id
                            ? {
                                  ...item,
                                  metadata: {
                                      ...item.metadata,
                                      status: item.metadata?.content ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                                      errorDetails: item.metadata?.content ? undefined : errorDetails,
                                      images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails } : image)),
                                      ...(isVideoTaskFailed(error) && item.type === CanvasNodeType.Video ? { videoTaskId: undefined } : {}),
                                  },
                              }
                            : item,
                    ),
                );
            } finally {
                finishGenerationRequest(node.id, controller);
                setRunningNodeId(null);
            }
        },
        [completeVideoNodeTask, effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, pollVideoNodeTask, startGenerationRequest, t],
    );

    const deleteBatchImage = useCallback((nodeId: string, imageId: string) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if ((node?.metadata?.images?.length || 0) <= 2) setExpandedBatchNodeIds((current) => new Set([...current].filter((id) => id !== nodeId)));
        setNodes((prev) =>
            prev.map((item) => {
                if (item.id !== nodeId) return item;
                const images = item.metadata?.images?.filter((image) => image.id !== imageId) || [];
                return { ...item, metadata: { ...item.metadata, images, count: images.length, primaryImageId: item.metadata?.primaryImageId === imageId ? images[0]?.id : item.metadata?.primaryImageId } };
            }),
        );
    }, []);

    const retryBatchImage = useCallback((node: CanvasNodeData, imageId: string) => void handleRetryNode(node, imageId), [handleRetryNode]);

    const generateImageFromTextNode = useCallback(
        (node: CanvasNodeData) => {
            const prompt = (node.metadata?.content || node.metadata?.prompt || "").trim();
            if (!prompt) {
                message.warning(t("canvas.projectPage.emptyTextImage"));
                return;
            }
            const sourceNode = nodesRef.current.find((item) => item.id === node.id);
            if (!sourceNode) return;
            const nodeSize = getNodeSpec(CanvasNodeType.Config);
            const configNode = createCanvasNode(
                CanvasNodeType.Config,
                {
                    x: sourceNode.position.x + sourceNode.width + 96 + nodeSize.width / 2,
                    y: sourceNode.position.y + sourceNode.height / 2,
                },
                {
                    prompt: "",
                    model: effectiveConfig.imageModel || effectiveConfig.model,
                    size: effectiveConfig.size,
                    count: getGenerationCount(effectiveConfig.canvasImageCount || effectiveConfig.count),
                },
            );
            const connection = { id: nanoid(), fromNodeId: sourceNode.id, toNodeId: configNode.id };
            const nextNodes = nodesRef.current.map((item) => (item.id === sourceNode.id ? { ...item, metadata: { ...item.metadata, content: prompt, prompt, status: NODE_STATUS_SUCCESS } } : item)).concat(configNode);
            const nextConnections = [...connectionsRef.current, connection];
            nodesRef.current = nextNodes;
            connectionsRef.current = nextConnections;
            setNodes(nextNodes);
            setConnections(nextConnections);
            setSelectedNodeIds(new Set([configNode.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(configNode.id);
        },
        [effectiveConfig.canvasImageCount, effectiveConfig.count, effectiveConfig.imageModel, effectiveConfig.model, effectiveConfig.size, message, t],
    );

    const insertAssistantImage = useCallback(
        async (image: CanvasAssistantImage) => {
            const storedImage = image.storageKey ? { url: image.dataUrl, storageKey: image.storageKey, width: 1, height: 1, bytes: 0, mimeType: "image/png" } : await uploadImage(image.dataUrl);
            await ensureImagePreview(storedImage.storageKey);
            const meta = storedImage.width === 1 && storedImage.height === 1 ? await readImageMeta(storedImage.url) : storedImage;
            const config = fitNodeSize(meta?.width || 512, meta?.height || 512);
            const center = screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
            const id = `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const node: CanvasNodeData = {
                id,
                type: CanvasNodeType.Image,
                title: image.prompt.slice(0, 32) || "Generated Image",
                position: { x: center.x - config.width / 2, y: center.y - config.height / 2 },
                width: config.width,
                height: config.height,
                metadata: { ...imageMetadata({ ...storedImage, width: meta?.width || 512, height: meta?.height || 512 }), prompt: image.prompt },
            };

            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([id]));
            setSelectedConnectionId(null);
            setDialogNodeId(id);
        },
        [screenToCanvas, size.height, size.width],
    );

    const insertAssistantText = useCallback(
        (text: string, title?: string) => {
            const center = screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
            const node = {
                ...createCanvasNode(CanvasNodeType.Text, center, { content: text, status: NODE_STATUS_SUCCESS }),
                title: title || text.slice(0, 32) || "Assistant Text",
            };

            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
        },
        [screenToCanvas, size.height, size.width],
    );

    const handleAssetInsert = useCallback(
        (payload: InsertAssetPayload) => {
            if (browseModeRef.current) return;
            if (payload.kind === "text") {
                insertAssistantText(payload.content, payload.title);
            } else if (payload.kind === "video") {
                const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Video];
                const center = screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
                const id = `video-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                const nextSize = fitNodeSize(payload.width || spec.width, payload.height || spec.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                setNodes((prev) => [
                    ...prev,
                    {
                        id,
                        type: CanvasNodeType.Video,
                        title: payload.title,
                        position: { x: center.x - nextSize.width / 2, y: center.y - nextSize.height / 2 },
                        width: nextSize.width,
                        height: nextSize.height,
                        metadata: { content: payload.url, storageKey: payload.storageKey, status: NODE_STATUS_SUCCESS, naturalWidth: payload.width, naturalHeight: payload.height },
                    },
                ]);
                setSelectedNodeIds(new Set([id]));
            } else {
                insertAssistantImage({ id: `asset-${Date.now()}`, prompt: payload.title, dataUrl: payload.dataUrl, storageKey: payload.storageKey });
            }
            setAssetPickerOpen(false);
        },
        [insertAssistantImage, insertAssistantText, screenToCanvas, size.height, size.width],
    );

    // Memoize every callback and render function passed to CanvasNode.
    // CanvasNode uses React.memo, but new prop references would invalidate it on every render and rerender every node
    // during click, hover, or viewport changes, which is especially expensive for Markdown. These useCallback values
    // and their memoized map/handler dependencies remain stable during interaction, so unchanged nodes do not rerender.
    const handleNodeHoverStart = useCallback((nodeId: string) => {
        if (nodeDraggingRef.current) return;
        setHoveredNodeId(nodeId);
    }, []);
    const handleNodeHoverEnd = useCallback((nodeId: string) => {
        setHoveredNodeId((current) => (current === nodeId ? null : current));
    }, []);
    const handleNodeViewImage = useCallback((node: CanvasNodeData, imageId?: string) => {
        setPreviewNodeId(node.id);
        setPreviewImageId(imageId || null);
    }, []);
    const handleNodeRetry = useCallback(
        (node: CanvasNodeData) => {
            if (node.type === CanvasNodeType.Text && (node.metadata?.textCount || 1) > 1) {
                void generateNodeRef.current?.(node.id, "text", node.metadata?.prompt || "");
                return;
            }
            const retryMode =
                node.type === CanvasNodeType.Image ? "image" : node.type === CanvasNodeType.Video ? "video" : node.type === CanvasNodeType.Audio ? "audio" : node.type === CanvasNodeType.Text ? "text" : null;
            const retryPrompt = node.metadata?.prompt?.trim();
            // 有内容时遵守「新建节点」偏好：重试不应把旧结果原节点覆盖掉
            if (retryMode && retryPrompt && node.metadata?.content && effectiveConfig.nodeRegenerateBehavior !== "overwrite" && generateNodeRef.current) {
                void generateNodeRef.current(node.id, retryMode, retryPrompt);
                return;
            }
            void handleRetryNode(node);
        },
        [effectiveConfig.nodeRegenerateBehavior, handleRetryNode],
    );
    const handleNodeContextMenu = useCallback((event: ReactMouseEvent, nodeId: string) => {
        event.preventDefault();
        event.stopPropagation();
        setSelectedNodeIds((current) => (current.has(nodeId) ? current : new Set([nodeId])));
        setSelectedConnectionId(null);
        setContextMenu({ type: "node", x: event.clientX, y: event.clientY, nodeId });
    }, []);

    const renderNodePanel = useCallback(
        (panelNode: CanvasNodeData) =>
            getNodeDefinition(panelNode.type)?.Panel ? (
                renderPluginPanel(panelNode)
            ) : panelNode.type === CanvasNodeType.Config ? (
                <CanvasConfigComposer
                    nodeId={panelNode.id}
                    nodes={nodes}
                    value={panelNode.metadata?.composerContent ?? panelNode.metadata?.prompt ?? ""}
                    inputs={configInputsById.get(panelNode.id) || []}
                    connectedNodes={connectedNodesByNodeId.get(panelNode.id) || []}
                    onChange={(composerContent) => handleConfigNodeChange(panelNode.id, { composerContent })}
                    onClose={() => setDialogNodeId(null)}
                    onDisconnectReference={disconnectNodeReference}
                    onStartReferenceSelection={startNodeReferenceSelection}
                />
            ) : (
                <CanvasNodePromptPanel
                    node={panelNode}
                    nodes={nodes}
                    isRunning={runningNodeId === panelNode.id}
                    mentionReferences={mentionReferencesByNodeId.get(panelNode.id) || EMPTY_REFERENCES}
                    connectedNodes={connectedNodesByNodeId.get(panelNode.id) || []}
                    onPromptChange={handleNodePromptChange}
                    onConfigChange={handleConfigNodeChange}
                    onGenerate={handleGenerateNode}
                    onStop={confirmStopGeneration}
                    onDisconnectReference={disconnectNodeReference}
                    onStartReferenceSelection={startNodeReferenceSelection}
                    onFocusNode={(nodeId) => {
                        setDialogNodeId(null);
                        focusNode(nodeId);
                    }}
                    modeOverride={getNodeDefinition(panelNode.type)?.useBuiltinPanel?.mode}
                    onImageSettingsOpenChange={(open) => {
                        setNodeImageSettingsOpen(open);
                        if (open) setToolbarNodeId(null);
                    }}
                />
            ),
        [configInputsById, confirmStopGeneration, connectedNodesByNodeId, disconnectNodeReference, focusNode, handleConfigNodeChange, handleGenerateNode, handleNodePromptChange, mentionReferencesByNodeId, nodes, renderPluginPanel, runningNodeId, startNodeReferenceSelection],
    );

    const renderNodeContentPanel = useCallback(
        (contentNode: CanvasNodeData) => (
            <CanvasConfigNodePanel
                node={contentNode}
                isRunning={runningNodeId === contentNode.id}
                inputSummary={getInputSummary(configInputsById.get(contentNode.id) || [])}
                onConfigChange={handleConfigNodeChange}
                onComposerToggle={() => setDialogNodeId((current) => (current === contentNode.id ? null : contentNode.id))}
                onStop={confirmStopGeneration}
                onGenerate={(nodeId) => {
                    const target = nodesRef.current.find((item) => item.id === nodeId);
                    void handleGenerateNode(nodeId, target?.metadata?.generationMode || "image", target?.metadata?.composerContent ?? target?.metadata?.prompt ?? "");
                }}
            />
        ),
        [configInputsById, confirmStopGeneration, handleConfigNodeChange, handleGenerateNode, runningNodeId],
    );

    const hoverPreviewNode = hoverPreviewNodeId ? nodeById.get(hoverPreviewNodeId) || null : null;
    const hoverPreviewMedia =
        hoverPreviewNode && (hoverPreviewNode.type === CanvasNodeType.Image || hoverPreviewNode.type === CanvasNodeType.Video) && hoverPreviewNode.metadata?.content
            ? {
                  video: hoverPreviewNode.type === CanvasNodeType.Video,
                  src: hoverPreviewNode.metadata.content,
                  width: hoverPreviewNode.metadata.naturalWidth || hoverPreviewNode.width,
                  height: hoverPreviewNode.metadata.naturalHeight || hoverPreviewNode.height,
              }
            : null;
    const showHoverPreview = Boolean(hoverPreviewMedia);
    const retainedPreviewRef = useRef<{ video: boolean; src: string; title: string; width: number; height: number } | null>(null);
    // Written during render on purpose: the overlay stays mounted while it fades out, so the last preview has to be
    // retained after the hovered node clears. Sizing reuses the measured container size instead of reading layout here.
    if (hoverPreviewMedia) {
        const previewSize = fitNodeSize(hoverPreviewMedia.width, hoverPreviewMedia.height, size.width * 0.9, size.height * 0.9);
        retainedPreviewRef.current = { video: hoverPreviewMedia.video, src: hoverPreviewMedia.src, title: hoverPreviewNode?.title || "", width: previewSize.width, height: previewSize.height };
    }
    const retainedPreview = retainedPreviewRef.current;

    if (!projectLoaded) return <CanvasRefreshShell />;

    return (
        <main className="flex h-full min-h-0 overflow-hidden" style={{ background: theme.canvas.background, color: theme.node.text }}>
            <CanvasSidePanel recentChanges={remoteChanges} nodes={nodes} selectedNodeIds={selectedNodeIds} onFocusNode={focusNode} onPreviewNode={setPreviewNodeId} onHoverNode={setHoverPreviewNodeId} onInsertAsset={handleAssetInsert} />
            <section className="relative min-w-0 flex-1 overflow-hidden">
                <CanvasTopBar
                    title={currentProject?.title || t("canvas.projectPage.untitledCanvas")}
                    titleDraft={titleDraft}
                    isTitleEditing={titleEditing}
                    onTitleDraftChange={setTitleDraft}
                    onStartTitleEditing={startTitleEditing}
                    onFinishTitleEditing={finishTitleEditing}
                    onCancelTitleEditing={() => setTitleEditing(false)}
                    canUndo={historyState.canUndo}
                    canRedo={historyState.canRedo}
                    onHome={() => navigate("/")}
                    onProjects={() => navigate("/canvas")}
                    onCreateProject={createAndOpenProject}
                    onDeleteProject={deleteCurrentProject}
                    onExportProject={exportCurrentProject}
                    onImportImage={() => handleUploadRequest()}
                    onOpenHistory={() => setHistoryOpen(true)}
                    onOpenLayoutCheck={() => setLayoutCheckOpen(true)}
                    onUndo={undoCanvas}
                    onRedo={redoCanvas}
                    agentOpen={agentPanelOpen}
                    compactAgentStatus={{ connected: localAgentConnected, enabled: localAgentEnabled, activity: localAgentActivity }}
                    onToggleAgent={toggleAgentPanel}
                />

                <CanvasHistoryDialog projectId={projectId} open={historyOpen} onClose={() => setHistoryOpen(false)} />
                <Modal
                    open={whiteboardAspectOpen}
                    onCancel={() => setWhiteboardAspectOpen(false)}
                    footer={null}
                    width={360}
                    title={t("canvas.whiteboard.aspectTitle")}
                >
                    <div className="grid grid-cols-3 gap-2 pt-2">
                        {[
                            { label: "1:1", width: 1024, height: 1024 },
                            { label: "16:9", width: 1280, height: 720 },
                            { label: "9:16", width: 720, height: 1280 },
                        ].map((preset) => (
                            <Button key={preset.label} onClick={() => addBlankWhiteboard(preset.width, preset.height)}>
                                <span className="flex flex-col items-center leading-tight">
                                    <span>{preset.label}</span>
                                    <span className="text-[10px] opacity-50">{preset.width}×{preset.height}</span>
                                </span>
                            </Button>
                        ))}
                    </div>
                </Modal>
                <CanvasWhiteboardDialog
                    open={Boolean(whiteboardNode)}
                    width={whiteboardWidth}
                    height={whiteboardHeight}
                    backgroundUrl={whiteboardBackgroundUrl}
                    baseUrl={whiteboardBaseNode?.metadata?.content || (whiteboardBaseNode?.metadata?.storageKey ? assetKeyToUrl(whiteboardBaseNode.metadata.storageKey) : undefined)}
                    blank={whiteboardBlank}
                    hasPreview={whiteboardHasPreview}
                    onClose={() => setWhiteboardNodeId(null)}
                    onSave={saveWhiteboard}
                />
                <CanvasLayoutCheckDialog
                    projectId={projectId}
                    open={layoutCheckOpen}
                    onClose={() => setLayoutCheckOpen(false)}
                    onFocusNodes={(nodeIds) => {
                        if (!nodeIds.length) return;
                        setSelectedNodeIds(new Set(nodeIds));
                        focusNode(nodeIds[0]);
                    }}
                />
                {searchOpen ? (
                    <CanvasSearch
                        nodes={nodes}
                        onSelect={(nodeId) => { focusNode(nodeId); }}
                        onClose={() => setSearchOpen(false)}
                    />
                ) : null}

                <CanvasErrorBoundary title={t("canvas.errorBoundary.title")} description={t("canvas.errorBoundary.description")} retryLabel={t("canvas.errorBoundary.retry")}>
                <InfiniteCanvas
                    containerRef={containerRef}
                    viewport={viewport}
                    tool={canvasTool}
                    backgroundMode={backgroundMode}
                    onViewportChange={(next) => {
                        setViewport(next);
                        setContextMenu(null);
                    }}
                    onCanvasMouseDown={(event) => {
                        if (!referencePickerNodeId) handleCanvasMouseDown(event);
                    }}
                    onCanvasDeselect={referencePickerNodeId ? undefined : deselectCanvas}
                    onCanvasDoubleClick={(event) => {
                        if (referencePickerNodeId) return;
                        setContextMenu(null);
                        setNodeCreatePosition(screenToCanvas(event.clientX, event.clientY));
                    }}
                    onContextMenu={preventCanvasContextMenu}
                    onDrop={handleDrop}
                >
                    <svg className="absolute left-0 top-0 h-[10000px] w-[10000px] overflow-visible" style={{ pointerEvents: "none", transform: "translateZ(0)", zIndex: 0 }}>
                        {visibleConnections.map(({ connection, from, to }) => (
                            <ConnectionPath
                                key={connection.id}
                                connection={connection}
                                from={from}
                                to={to}
                                active={selectedConnectionId === connection.id || relatedHighlight.connectionIds.has(connection.id)}
                                onSelect={() => {
                                    setSelectedConnectionId(connection.id);
                                    setSelectedNodeIds(new Set());
                                    setContextMenu(null);
                                }}
                                onContextMenu={(event) => {
                                    setSelectedConnectionId(connection.id);
                                    setSelectedNodeIds(new Set());
                                    setContextMenu({ type: "connection", x: event.clientX, y: event.clientY, connectionId: connection.id });
                                }}
                            />
                        ))}
                        {connectingParams ? <ActiveConnectionPath node={nodeById.get(connectingParams.nodeId)} handle={connectingParams} mouseWorld={mouseWorld} target={connectionTargetNodeId ? nodeById.get(connectionTargetNodeId) : undefined} /> : null}
                    </svg>

                    {snapGuides.x !== null ? <div className="pointer-events-none absolute w-px" style={{ left: snapGuides.x, top: -100000, height: 200000, background: "#f59e0b" }} /> : null}
                    {snapGuides.y !== null ? <div className="pointer-events-none absolute h-px" style={{ top: snapGuides.y, left: -100000, width: 200000, background: "#f59e0b" }} /> : null}
                    {visibleNodes.map((node) => (
                        <CanvasNode
                            key={node.id}
                            data={node}
                            readOnly={browseMode}
                            scale={viewport.k}
                            isSelected={selectedNodeIds.has(node.id)}
                            isRelated={relatedHighlight.nodeIds.has(node.id)}
                            isFocusRelated={activeNodeId === node.id}
                            isConnectionTarget={connectionTargetNodeId === node.id}
                            isConnecting={Boolean(connectingParams)}
                            referenceSelectionState={!referencePickerNodeId ? undefined : node.id === referencePickerNodeId ? "target" : referenceConnectedNodeIds.has(node.id) || !isCanvasReferenceNode(node, nodes) ? "disabled" : "available"}
                            showPanel={!browseMode && !isNodeResizing && dialogNodeId === node.id && !selectionBox && !getNodeDefinition(node.type)?.hidePanel}
                            groupChildCount={groupChildCountById.get(node.id) || 0}
                            isGroupDropTarget={dropTargetGroupId === node.id}
                            batchExpanded={expandedBatchNodeIds.has(node.id)}
                            showImageInfo={showImageInfo}
                            showNodeLabels={showNodeLabels}
                            remoteHighlighted={remoteHighlightIds.has(node.id)}
                            mentionReferences={mentionReferencesByNodeId.get(node.id) || EMPTY_REFERENCES}
                            pluginHost={pluginHost}
                            registryVersion={nodeRegistryVersion}
                            renderPanel={renderNodePanel}
                            renderNodeContent={renderNodeContentPanel}
                            onMouseDown={handleNodeMouseDown}
                            onSelectCapture={handleNodeSelectCapture}
                            onHoverStart={handleNodeHoverStart}
                            onHoverEnd={handleNodeHoverEnd}
                            onTitleHover={handleTitleHover}
                            onConnectStart={handleConnectStart}
                            onResizeStart={handleNodeResizeStart}
                            onResize={handleNodeResize}
                            onResizeEnd={handleNodeResizeEnd}
                            onContentChange={handleNodeContentChange}
                            onTitleChange={handleNodeTitleChange}
                            onToggleBatch={toggleBatchExpanded}
                            onSetBatchPrimary={setBatchPrimary}
                            onDuplicateBatchImage={duplicateBatchImage}
                            onDownloadBatchImage={downloadBatchImage}
                            onRetryBatchImage={retryBatchImage}
                            onDeleteBatchImage={deleteBatchImage}
                            onRetry={handleNodeRetry}
                            onViewImage={handleNodeViewImage}
                            onOpenWhiteboard={(node) => openWhiteboard(node.id)}
                            onSelectReference={selectNodeReference}
                            onContextMenu={handleNodeContextMenu}
                        />
                    ))}

                    {selectionBox ? (
                        <svg
                            className="pointer-events-none absolute z-[100] overflow-visible"
                            style={{
                                left: Math.min(selectionBox.startWorldX, selectionBox.currentWorldX),
                                top: Math.min(selectionBox.startWorldY, selectionBox.currentWorldY),
                                width: Math.abs(selectionBox.currentWorldX - selectionBox.startWorldX),
                                height: Math.abs(selectionBox.currentWorldY - selectionBox.startWorldY),
                            }}
                        >
                            <rect width="100%" height="100%" fill={theme.canvas.selectionFill} stroke={theme.canvas.selectionStroke} strokeOpacity={0.55} strokeWidth={1 / viewport.k} strokeDasharray={`${6 / viewport.k} ${4 / viewport.k}`} />
                        </svg>
                    ) : null}
                    {pendingConnectionCreate ? <ConnectionCreateMenu pending={pendingConnectionCreate} scale={viewport.k} onCreate={(type) => createConnectedNode(type, pendingConnectionCreate)} onClose={cancelPendingConnectionCreate} /> : null}
                    {nodeCreatePosition && !browseMode ? (
                        <NodeCreateMenu
                            position={nodeCreatePosition}
                            scale={viewport.k}
                            onCreate={(type) => {
                                createNode(type, nodeCreatePosition);
                                setNodeCreatePosition(null);
                            }}
                            onClose={() => setNodeCreatePosition(null)}
                        />
                    ) : null}
                </InfiniteCanvas>
                </CanvasErrorBoundary>

                {referencePickerNodeId ? <button type="button" className="absolute left-1/2 top-4 z-[90] -translate-x-1/2 rounded-full border px-4 py-2 text-sm font-medium shadow-lg backdrop-blur" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border }} onClick={exitNodeReferenceSelection}>{t("canvas.references.selectingHint")}</button> : null}

                <div
                    className="pointer-events-none absolute inset-0 z-[80] flex items-center justify-center transition-opacity duration-200 ease-out"
                    style={{ background: `color-mix(in srgb, ${theme.canvas.background} 76%, transparent)`, opacity: showHoverPreview ? 1 : 0 }}
                >
                    <div
                        className="flex flex-col overflow-hidden rounded-2xl border transition-transform duration-200 ease-out"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, boxShadow: "0 24px 60px rgba(0,0,0,.32)", transform: showHoverPreview ? "scale(1)" : "scale(0.95)" }}
                    >
                        {retainedPreview ? (
                            <>
                                <div className="max-w-full truncate px-3.5 py-2 text-sm font-medium" style={{ color: theme.node.text }}>
                                    {retainedPreview.title || t(retainedPreview.video ? "assets.kinds.video" : "assets.kinds.image")}
                                </div>
                                <div className="overflow-hidden" style={{ width: retainedPreview.width, height: retainedPreview.height }}>
                                    {retainedPreview.video ? <video src={retainedPreview.src} muted playsInline preload="metadata" className="size-full object-contain" /> : <img src={retainedPreview.src} alt={retainedPreview.title} className="size-full object-contain" />}
                                </div>
                            </>
                        ) : null}
                    </div>
                </div>

                <CanvasNodeHoverToolbar
                    node={isNodeDragging || isNodeResizing || nodeImageSettingsOpen || Boolean(referencePickerNodeId) || expandedBatchNodeIds.has(toolbarNode?.id || "") ? null : toolbarNode}
                    readOnly={browseMode}
                    viewport={viewport}
                    extraTools={toolbarNode ? buildNodeToolbarItems(toolbarNode) : undefined}
                    onKeep={keepNodeToolbar}
                    onLeave={hideNodeToolbar}
                    onInfo={(node) => setInfoNodeId(node.id)}
                    onDecreaseFont={(node) => handleFontSizeChange(node.id, Math.max(10, (node.metadata?.fontSize || 14) - 2))}
                    onIncreaseFont={(node) => handleFontSizeChange(node.id, Math.min(32, (node.metadata?.fontSize || 14) + 2))}
                    onToggleDialog={(node) => setDialogNodeId((current) => (current === node.id ? null : node.id))}
                    onGenerateImage={generateImageFromTextNode}
                    onUpload={(node) => handleUploadRequest(node.id)}
                    onDownload={downloadNodeImage}
                    onSaveAsset={(node) => void saveNodeAsset(node)}
                    onMaskEdit={(node) => setMaskEditNodeId(node.id)}
                    onSegmentEdit={(node) => setSegmentEditNodeId(node.id)}
                    onCrop={(node) => setCropNodeId(node.id)}
                    onSplit={(node) => setSplitNodeId(node.id)}
                    onUpscale={(node) => setUpscaleNodeId(node.id)}
                    onSuperResolve={(node) => setSuperResolveNodeId(node.id)}
                    onAngle={(node) => setAngleNodeId(node.id)}
                    onViewImage={handleNodeViewImage}
                    onSendToWhiteboard={(node) => createWhiteboardFromImage(node)}
                    onOpenWhiteboard={(node) => openWhiteboard(node.id)}
                    onReversePrompt={createImageReversePromptNodes}
                    onRetry={(node) => void handleRetryNode(node)}
                    onToggleFreeResize={(node) => toggleNodeFreeResize(node.id)}
                    onDelete={(node) => deleteNodes(new Set([node.id]))}
                    onUngroup={(node) => ungroupSelection(new Set([node.id]))}
                    onGroupLayoutChange={(node, layout) => changeGroupLayout(node.id, layout)}
                    onGroupColorChange={(node, color) => changeGroupColor(node.id, color)}
                    onToggleGroupCollapsed={(node) => toggleGroupCollapsed(node.id)}
                    onToggleGroupLock={(node) => toggleNodeLock(node.id)}
                />

                {hasMultipleSelectedNodes && !selectionBox ? (
                    <CanvasSelectionToolbar
                        nodes={selectedNodes}
                        viewport={viewport}
                        showToolbar={!browseMode && !isNodeDragging && !isNodeResizing}
                        canGroup={canGroupSelection}
                        canUngroup={canUngroupSelection}
                        onGroup={groupSelection}
                        onUngroup={ungroupSelection}
                        onAlign={alignSelected}
                        onDistribute={distributeSelected}
                    />
                ) : null}

                {remoteHighlightIds.size && remoteChanges[0] ? (
                    <div className="pointer-events-auto absolute left-1/2 top-4 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1.5 text-xs shadow-lg backdrop-blur" style={{ background: theme.toolbar.panel, borderColor: "#f59e0b", color: theme.node.text }}>
                        <span className="size-2 rounded-full" style={{ background: "#f59e0b" }} />
                        <span>{t("canvas.remote.updated", { count: remoteChanges[0].count })}</span>
                        <button type="button" className="rounded-full px-2 py-0.5" style={{ background: theme.toolbar.activeBg, color: theme.toolbar.activeText }} onClick={() => { const first = remoteChanges[0].nodeIds[0]; if (first) focusNode(first); }}>
                            {t("canvas.remote.locate")}
                        </button>
                    </div>
                ) : null}
                {browseMode ? (
                    <div className="pointer-events-auto absolute left-1/2 top-4 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1.5 text-xs shadow-lg backdrop-blur" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                        <Eye className="size-3.5" />
                        <span>{t("canvas.browse.active")}</span>
                        <button type="button" className="rounded-full px-2 py-0.5" style={{ background: theme.toolbar.activeBg, color: theme.toolbar.activeText }} onClick={() => setBrowseMode(false)}>
                            {t("canvas.browse.exit")}
                        </button>
                    </div>
                ) : null}
                <CanvasToolbar
                    selectedCount={selectedNodeIds.size}
                    readOnly={browseMode}
                    onToggleReadOnly={toggleBrowseMode}
                    canvasTool={canvasTool}
                    onFocusSelected={focusSelectedNode}
                    canUndo={historyState.canUndo}
                    canRedo={historyState.canRedo}
                    backgroundMode={backgroundMode}
                    showImageInfo={showImageInfo}
                    showNodeLabels={showNodeLabels}
                    onAddImage={() => createNode(CanvasNodeType.Image)}
                    onAddWhiteboard={() => setWhiteboardAspectOpen(true)}
                    onAddVideo={() => createNode(CanvasNodeType.Video)}
                    onAddAudio={() => createNode(CanvasNodeType.Audio)}
                    onAddText={() => createNode(CanvasNodeType.Text)}
                    onAddConfig={() => createNode(CanvasNodeType.Config)}
                    onAddGroup={() => createNode(CanvasNodeType.Group)}
                    onAddExtensionNode={(type) => createNode(type)}
                    onUndo={undoCanvas}
                    onRedo={redoCanvas}
                    onUpload={() => handleUploadRequest()}
                    onDelete={() => deleteNodes(new Set(selectedNodeIds))}
                    onClear={() => setClearConfirmOpen(true)}
                    onCanvasToolChange={setCanvasTool}
                    onBackgroundModeChange={setBackgroundMode}
                    onShowImageInfoChange={setShowImageInfo}
                    onShowNodeLabelsChange={setShowNodeLabels}
                />

                {isMiniMapOpen ? <Minimap nodes={nodes} viewport={viewport} viewportSize={size} onViewportChange={setViewport} /> : null}

                <RunHistoryLauncher projectId={projectId} />

                <ApprovalCenter projectId={projectId} />


                <CanvasZoomControls scale={viewport.k} onScaleChange={setZoomScale} onReset={resetViewport}
                    onFitAll={fitAllNodes} isMiniMapOpen={isMiniMapOpen} onToggleMiniMap={() => setIsMiniMapOpen((value) => !value)} />

                {contextMenu ? (
                    <CanvasNodeContextMenu
                        readOnly={browseMode}
                        menu={contextMenu}
                        canCaptureVideoFrame={contextMenuNode?.type === CanvasNodeType.Video && Boolean(contextMenuNode.metadata?.content)}
                        canGroup={contextMenu.type === "node" && canGroupSelection}
                        canUngroup={contextMenu.type === "node" && canUngroupSelection}
                        locked={contextMenu.type === "node" ? Boolean(contextMenuNode?.metadata?.locked) : false}
                        isGroupNode={contextMenuNode?.type === CanvasNodeType.Group}
                        onToggleLock={
                            contextMenu.type === "node"
                                ? () => {
                                      toggleNodeLock(contextMenu.nodeId);
                                      setContextMenu(null);
                                  }
                                : undefined
                        }
                        onSendToAgent={contextMenu.type === "node" ? () => sendNodeToAgent(contextMenu.nodeId) : undefined}
                        onClose={() => setContextMenu(null)}
                        onCaptureVideoFrame={(position) => {
                            if (contextMenu.type !== "node") return;
                            void captureVideoNodeFrame(contextMenu.nodeId, position);
                        }}
                        onDuplicate={() => {
                            if (contextMenu.type !== "node") return;
                            duplicateNode(contextMenu.nodeId);
                            setContextMenu(null);
                        }}
                        onGroup={groupSelection}
                        onUngroup={ungroupSelection}
                        onDelete={() => {
                            if (contextMenu.type === "node") {
                                deleteNodes(new Set([contextMenu.nodeId]));
                            } else {
                                deleteConnection(contextMenu.connectionId);
                            }
                            setContextMenu(null);
                        }}
                    />
                ) : null}

                <input ref={imageInputRef} type="file" multiple accept="image/*,video/*,audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav" className="hidden" onChange={handleImageInputChange} />

                <CanvasNodeInfoModal node={infoNode} open={Boolean(infoNode)} onClose={() => setInfoNodeId(null)} groupChildCount={infoNode?.type === CanvasNodeType.Group ? groupChildCountById.get(infoNode.id) || 0 : 0} />

                {cropNode?.metadata?.content ? <CanvasNodeCropDialog dataUrl={cropNode.metadata.content} open={Boolean(cropNode)} onClose={() => setCropNodeId(null)} onConfirm={(crop) => void cropImageNode(cropNode!, crop)} /> : null}

                {maskEditNode?.metadata?.content ? (
                    <CanvasNodeMaskEditDialog dataUrl={maskEditNode.metadata.content} open={Boolean(maskEditNode)} onClose={() => setMaskEditNodeId(null)} onConfirm={(payload) => void maskEditImageNode(maskEditNode!, payload)} />
                ) : null}

                {segmentEditNode ? <CanvasVideoSegmentDialog node={segmentEditNode} projectId={projectId} open={Boolean(segmentEditNode)} onClose={() => setSegmentEditNodeId(null)} /> : null}

                {splitNode?.metadata?.content ? <CanvasNodeSplitDialog dataUrl={splitNode.metadata.content} open={Boolean(splitNode)} onClose={() => setSplitNodeId(null)} onConfirm={(params) => void splitImageNode(splitNode!, params)} /> : null}

                {upscaleNode?.metadata?.content ? (
                    <CanvasNodeUpscaleDialog dataUrl={upscaleNode.metadata.content} open={Boolean(upscaleNode)} onClose={() => setUpscaleNodeId(null)} onConfirm={(params) => void upscaleImageNode(upscaleNode!, params)} />
                ) : null}

                <Modal title={t("canvas.projectPage.superResolve")} open={Boolean(superResolveNode?.metadata?.content)} centered footer={null} onCancel={() => setSuperResolveNodeId(null)}>
                    <div className="py-8 text-center text-base font-medium">{t("canvas.projectPage.notImplemented")}</div>
                </Modal>

                {angleNode?.metadata?.content ? <CanvasNodeAngleDialog dataUrl={angleNode.metadata.content} open={Boolean(angleNode)} onClose={() => setAngleNodeId(null)} onConfirm={(params) => void generateAngleNode(angleNode!, params)} /> : null}

                <Modal
                    title={previewNode?.type === CanvasNodeType.Video ? "视频详情" : t("canvas.projectPage.imageDetails")}
                    open={Boolean(previewContent)}
                    centered
                    onCancel={() => setPreviewNodeId(null)}
                    footer={null}
                    width="auto"
                    destroyOnHidden
                    styles={{ body: { padding: 0, display: "flex", justifyContent: "center", alignItems: "center", maxHeight: "80vh" } }}
                >
                    {previewContent ? (
                        previewNode?.type === CanvasNodeType.Video ? (
                            <video src={previewContent} controls autoPlay loop playsInline style={{ maxWidth: "100%", maxHeight: "80vh", objectFit: "contain" }} />
                        ) : (
                            <img src={previewContent} alt={previewNode?.title || t("assets.kinds.image")} style={{ maxWidth: "100%", maxHeight: "80vh", objectFit: "contain" }} />
                        )
                    ) : null}
                </Modal>

                <Modal
                    title={t("canvas.projectPage.clearTitle")}
                    open={clearConfirmOpen}
                    centered
                    onCancel={() => setClearConfirmOpen(false)}
                    footer={
                        <>
                            <Button onClick={() => setClearConfirmOpen(false)}>{t("common.cancel")}</Button>
                            <Button danger type="primary" onClick={clearCanvas}>
                                {t("canvas.projectPage.clear")}
                            </Button>
                        </>
                    }
                >
                    <p className="text-sm opacity-60">{t("canvas.projectPage.clearDescription")}</p>
                </Modal>

                <AssetPickerModal open={assetPickerOpen} onInsert={handleAssetInsert} onClose={() => setAssetPickerOpen(false)} />
            </section>
        </main>
    );
}
