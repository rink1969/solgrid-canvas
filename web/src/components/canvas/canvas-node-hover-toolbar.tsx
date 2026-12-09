import { useEffect, useMemo, useState, type ReactNode } from "react";
import { App, Dropdown, Modal, Segmented, Tooltip } from "antd";
import { ChevronDown, ChevronUp, Columns3, Copy, Download, Ellipsis, FolderPlus, Grid2x2, Grip, Image as ImageIcon, Info, Lock, LockOpen, Maximize2, MessageSquare, Minus, Move, Music2, Palette, PenTool, Plus, RefreshCw, Rows3, Scissors, Settings2, Trash2, Ungroup, Upload, Video } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { DEFAULT_GROUP_COLOR, GROUP_COLORS } from "@/constant/canvas";
import { daemonApi } from "@/services/api/daemon";
import { getNodeDefinition } from "@/lib/canvas/node-registry";
import { formatBytes, getDataUrlByteSize } from "@/lib/image-utils";
import { useCopyText } from "@/hooks/use-copy-text";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData, type ViewportTransform } from "@/types/canvas";
import type { CanvasNodeToolbarItem } from "@/types/canvas-plugin";
import { ImageToolSettingsModal, type ImageToolbarSettingsTool } from "./canvas-image-toolbar-settings-modal";
import { IMAGE_QUICK_TOOLS_STORAGE_KEY, buildImageToolbarTools, defaultImageQuickToolIds, readImageQuickToolsConfig, type ImageQuickToolId } from "./canvas-image-toolbar-tools";

type CanvasNodeHoverToolbarProps = {
    node: CanvasNodeData | null;
    viewport: ViewportTransform;
    onKeep: (nodeId: string) => void;
    onLeave: () => void;
    onInfo: (node: CanvasNodeData) => void;
    onDecreaseFont: (node: CanvasNodeData) => void;
    onIncreaseFont: (node: CanvasNodeData) => void;
    onToggleDialog: (node: CanvasNodeData) => void;
    onGenerateImage: (node: CanvasNodeData) => void;
    onUpload: (node: CanvasNodeData) => void;
    onDownload: (node: CanvasNodeData) => void;
    onSaveAsset: (node: CanvasNodeData) => void;
    onMaskEdit: (node: CanvasNodeData) => void;
    onSegmentEdit: (node: CanvasNodeData) => void;
    onCrop: (node: CanvasNodeData) => void;
    onSplit: (node: CanvasNodeData) => void;
    onUpscale: (node: CanvasNodeData) => void;
    onSuperResolve: (node: CanvasNodeData) => void;
    onAngle: (node: CanvasNodeData) => void;
    onViewImage: (node: CanvasNodeData) => void;
    onReversePrompt: (node: CanvasNodeData) => void;
    onRetry: (node: CanvasNodeData) => void;
    onToggleFreeResize: (node: CanvasNodeData) => void;
    onDelete: (node: CanvasNodeData) => void;
    onUngroup?: (node: CanvasNodeData) => void;
    onGroupLayoutChange?: (node: CanvasNodeData, layout: "free" | "grid" | "horizontal" | "vertical") => void;
    onGroupColorChange?: (node: CanvasNodeData, color: string) => void;
    onToggleGroupCollapsed?: (node: CanvasNodeData) => void;
    onToggleGroupLock?: (node: CanvasNodeData) => void;
    onSendToWhiteboard?: (node: CanvasNodeData) => void;
    onOpenWhiteboard?: (node: CanvasNodeData) => void;
    extraTools?: CanvasNodeToolbarItem[];
    // 浏览/只读模式：只保留查看类入口
    readOnly?: boolean;
};

type ToolbarTool = {
    id: string;
    title: string;
    label: string;
    icon: ReactNode;
    onClick: () => void;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
};

export function CanvasNodeHoverToolbar({
    node,
    viewport,
    onKeep,
    onLeave,
    onInfo,
    onDecreaseFont,
    onIncreaseFont,
    onToggleDialog,
    onGenerateImage,
    onUpload,
    onDownload,
    onSaveAsset,
    onMaskEdit,
    onSegmentEdit,
    onCrop,
    onSplit,
    onUpscale,
    onSuperResolve,
    onAngle,
    onViewImage,
    onReversePrompt,
    onRetry,
    onToggleFreeResize,
    onDelete,
    onUngroup,
    onGroupLayoutChange,
    onGroupColorChange,
    onToggleGroupCollapsed,
    onToggleGroupLock,
    onSendToWhiteboard,
    onOpenWhiteboard,
    extraTools = [],
    readOnly = false,
}: CanvasNodeHoverToolbarProps) {
    const [quickImageToolIds, setQuickImageToolIds] = useState<ImageQuickToolId[]>(defaultImageQuickToolIds);
    const [showImageToolLabels, setShowImageToolLabels] = useState(false);
    const [draftImageToolIds, setDraftImageToolIds] = useState<ImageQuickToolId[]>(defaultImageQuickToolIds);
    const [draftShowImageToolLabels, setDraftShowImageToolLabels] = useState(false);
    const [imageToolSettingsOpen, setImageToolSettingsOpen] = useState(false);
    const [groupMenuOpen, setGroupMenuOpen] = useState(false);
    const { message } = App.useApp();
    const { t } = useTranslation();
    const copyText = useCopyText();

    useEffect(() => {
        try {
            const stored = window.localStorage.getItem(IMAGE_QUICK_TOOLS_STORAGE_KEY);
            if (!stored) return;
            const parsed = JSON.parse(stored) as unknown;
            const config = readImageQuickToolsConfig(parsed);
            setQuickImageToolIds(config.ids);
            setShowImageToolLabels(config.showLabels);
        } catch {
            window.localStorage.removeItem(IMAGE_QUICK_TOOLS_STORAGE_KEY);
        }
    }, []);

    useEffect(() => {
        setImageToolSettingsOpen(false);
    }, [node?.id]);

    if (!node) return null;

    const activeNode = node;
    const left = viewport.x + (node.position.x + node.width / 2) * viewport.k;
    const top = viewport.y + node.position.y * viewport.k - 14;
    const isImage = node.type === CanvasNodeType.Image;
    const isVideo = node.type === CanvasNodeType.Video;
    const isAudio = node.type === CanvasNodeType.Audio;
    const hasImage = isImage && Boolean(node.metadata?.content);
    const hasVideo = isVideo && Boolean(node.metadata?.content);
    const hasAudio = isAudio && Boolean(node.metadata?.content);
    const isText = node.type === CanvasNodeType.Text;
    const isConfig = node.type === CanvasNodeType.Config;
    const canRetry = node.metadata?.status === "error" && !(isVideo && Boolean(node.metadata?.videoTaskId) && !hasVideo);
    const canQueryVideoTask = isVideo && Boolean(node.metadata?.videoTaskId) && !hasVideo && node.metadata?.status !== "loading";
    const quickImageToolIdSet = new Set(quickImageToolIds);
    const copyImagePrompt = (target: CanvasNodeData) => {
        const prompt = target.metadata?.prompt?.trim();
        if (!prompt) {
            message.warning(t("canvas.nodeToolbar.noPrompt"));
            return;
        }
        copyText(prompt, t("common.promptCopied"));
    };
    const imageTools = buildImageToolbarTools(node, { onUpload, onToggleFreeResize, onMaskEdit, onCrop, onSplit, onUpscale, onSuperResolve, onAngle, onViewImage, onCopyPrompt: copyImagePrompt, onReversePrompt });

    function openImageToolSettings() {
        onKeep(activeNode.id);
        setDraftImageToolIds(quickImageToolIds);
        setDraftShowImageToolLabels(showImageToolLabels);
        setImageToolSettingsOpen(true);
    }

    const baseToolbarTools: ToolbarTool[] = [
        { id: "info", title: t("canvas.nodeToolbar.infoTitle"), label: t("canvas.nodeToolbar.info"), icon: <Info className="size-4" />, onClick: () => onInfo(node) },
        ...(node.type === CanvasNodeType.Whiteboard && onOpenWhiteboard ? [{ id: "editWhiteboard", title: t("canvas.node.editWhiteboard"), label: t("canvas.node.editWhiteboard"), icon: <PenTool className="size-4" />, onClick: () => onOpenWhiteboard(node) }] : []),
        ...(node.type === CanvasNodeType.Image && node.metadata?.content && onSendToWhiteboard ? [{ id: "sendWhiteboard", title: t("canvas.node.sendToWhiteboard"), label: t("canvas.node.sendToWhiteboard"), icon: <PenTool className="size-4" />, onClick: () => onSendToWhiteboard(node) }] : []),
        ...(node.type === CanvasNodeType.Group && onUngroup ? [{ id: "ungroup", title: t("canvas.nodeToolbar.ungroupTitle"), label: t("canvas.nodeToolbar.ungroup"), icon: <Ungroup className="size-4" />, onClick: () => onUngroup(node) }] : []),
        // 组的「解散组」已经会移除组框；不再重复显示删除，避免两个入口行为相同
        ...(node.type === CanvasNodeType.Group ? [] : [{ id: "delete", title: t("canvas.nodeToolbar.removeTitle"), label: t("common.delete"), icon: <Trash2 className="size-4" />, onClick: () => onDelete(node), danger: true }]),
    ];
    const nodeToolbarTools: ToolbarTool[] = [
        ...(canQueryVideoTask ? [{ id: "queryVideoTask", title: t("canvas.nodeToolbar.queryVideoTaskTitle"), label: t("canvas.nodeToolbar.queryVideoTask"), icon: <RefreshCw className="size-4" />, onClick: () => onRetry(node) }] : []),
        ...(canRetry ? [{ id: "retry", title: t("canvas.nodeToolbar.retryTitle"), label: t("canvas.node.retry"), icon: <RefreshCw className="size-4" />, onClick: () => onRetry(node) }] : []),
        ...(hasImage || hasVideo || isText ? [{ id: "saveAsset", title: t("common.addToAssets"), label: t("canvas.nodeToolbar.saveAsset"), icon: <FolderPlus className="size-4" />, onClick: () => onSaveAsset(node) }] : []),
        ...(hasImage || hasVideo || hasAudio ? [{ id: "download", title: t(hasAudio ? "canvas.nodeToolbar.downloadAudio" : hasVideo ? "canvas.nodeToolbar.downloadVideo" : "canvas.nodeToolbar.downloadImage"), label: t("common.download"), icon: <Download className="size-4" />, onClick: () => onDownload(node) }] : []),
        ...(hasVideo ? [{ id: "view", title: "查看视频", label: "查看视频", icon: <Maximize2 className="size-4" />, onClick: () => onViewImage(node) }] : []),
        ...(isVideo ? [{ id: "edit", title: t("common.edit"), label: t("common.edit"), icon: <MessageSquare className="size-4" />, onClick: () => onToggleDialog(node) }] : []),
        ...(isVideo && hasVideo ? [{ id: "segmentEdit", title: "片段重生成", label: "片段重生成", icon: <Scissors className="size-4" />, onClick: () => onSegmentEdit(node) }] : []),
        ...(isText ? [{ id: "generateImage", title: t("canvas.node.generateImage"), label: t("canvas.node.generate"), icon: <ImageIcon className="size-4" />, onClick: () => onGenerateImage(node) }] : []),
        ...(isConfig ? [{ id: "config", title: t("canvas.configNode.title"), label: t("canvas.configNode.title"), icon: <Settings2 className="size-4" />, onClick: () => onToggleDialog(node) }] : []),
        ...(isText ? [{ id: "decreaseFont", title: t("canvas.nodeToolbar.decreaseFont"), label: t("canvas.nodeToolbar.zoomOut"), icon: <Minus className="size-4" />, onClick: () => onDecreaseFont(node) }] : []),
        ...(isText ? [{ id: "increaseFont", title: t("canvas.nodeToolbar.increaseFont"), label: t("canvas.nodeToolbar.zoomIn"), icon: <Plus className="size-4" />, onClick: () => onIncreaseFont(node) }] : []),
        ...(isImage && !hasImage ? [{ id: "uploadImage", title: t("canvas.nodeToolbar.uploadImage"), label: t("canvas.nodeToolbar.uploadImage"), icon: <Upload className="size-4" />, onClick: () => onUpload(node) }] : []),
        ...(isVideo ? [{ id: "uploadVideo", title: t(hasVideo ? "canvas.nodeToolbar.replaceVideo" : "canvas.nodeToolbar.uploadVideo"), label: t(hasVideo ? "canvas.nodeToolbar.replaceVideo" : "canvas.nodeToolbar.uploadVideo"), icon: <Video className="size-4" />, onClick: () => onUpload(node) }] : []),
        ...(isAudio ? [{ id: "uploadAudio", title: t(hasAudio ? "canvas.nodeToolbar.replaceAudio" : "canvas.nodeToolbar.uploadAudio"), label: t(hasAudio ? "canvas.nodeToolbar.replaceAudio" : "canvas.nodeToolbar.uploadAudio"), icon: <Music2 className="size-4" />, onClick: () => onUpload(node) }] : []),
        ...(hasImage ? imageTools.map((tool) => ({ id: tool.id, title: tool.title, label: tool.label, icon: tool.icon, active: tool.active, onClick: tool.onClick })) : []),
    ];
    const toolbarTools = hasImage ? [...baseToolbarTools, ...nodeToolbarTools].filter((tool) => tool.id === "sendWhiteboard" || quickImageToolIdSet.has(tool.id as ImageQuickToolId)) : [...baseToolbarTools, ...nodeToolbarTools, ...extraTools];
    // 只读模式只保留「查看/信息/下载」，生成与编辑入口全部隐藏
    const visibleToolbarTools = readOnly ? toolbarTools.filter((tool) => ["info", "view", "download"].includes(String(tool.id))) : toolbarTools;
    const selectableImageToolbarTools = [...baseToolbarTools, ...nodeToolbarTools].filter((tool) => tool.id !== "retry") as ImageToolbarSettingsTool[];
    const infoToolbarTool = visibleToolbarTools.find((tool) => tool.id === "info");
    const toolbarToolsAfterInfo = visibleToolbarTools.filter((tool) => tool.id !== "info");

    const closeImageToolSettings = () => {
        setImageToolSettingsOpen(false);
        onLeave();
    };

    const setDraftImageToolVisible = (id: ImageQuickToolId, visible: boolean) => {
        setDraftImageToolIds((current) => {
            const selected = new Set(current);
            if (visible) selected.add(id);
            else selected.delete(id);
            return selectableImageToolbarTools.filter((tool) => selected.has(tool.id)).map((tool) => tool.id);
        });
    };

    const saveImageToolSettings = () => {
        const config = { ids: draftImageToolIds, showLabels: draftShowImageToolLabels };
        setQuickImageToolIds(config.ids);
        setShowImageToolLabels(config.showLabels);
        window.localStorage.setItem(IMAGE_QUICK_TOOLS_STORAGE_KEY, JSON.stringify(config));
        closeImageToolSettings();
    };

    return (
        <>
            <div
                className="absolute z-[70] flex h-12 -translate-x-1/2 -translate-y-full items-center overflow-visible rounded-[18px] border border-black/10 bg-white text-[15px] text-[#242529] shadow-[0_8px_28px_rgba(15,23,42,.12)]"
                data-node-toolbar={node.id}
                style={{ left, top }}
                onMouseEnter={() => onKeep(node.id)}
                onMouseLeave={() => {
                    if (!imageToolSettingsOpen && !groupMenuOpen) onLeave();
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                {infoToolbarTool ? <ToolbarAction {...infoToolbarTool} showLabel={isImage ? showImageToolLabels : true} /> : null}
                {!readOnly && node.type === CanvasNodeType.Group ? (
                    <>
                        {onGroupLayoutChange ? (
                            <Dropdown
                                trigger={["click"]}
                                onOpenChange={setGroupMenuOpen}
                                menu={{
                                    items: [
                                        { key: "free", label: t("canvas.node.layoutFree"), icon: <Move className="size-3.5" /> },
                                        { key: "grid", label: t("canvas.node.layoutGrid"), icon: <Grid2x2 className="size-3.5" /> },
                                        { key: "horizontal", label: t("canvas.node.layoutHorizontal"), icon: <Rows3 className="size-3.5" /> },
                                        { key: "vertical", label: t("canvas.node.layoutVertical"), icon: <Columns3 className="size-3.5" /> },
                                    ],
                                    selectable: true,
                                    selectedKeys: [node.metadata?.groupLayout || "free"],
                                    onClick: ({ key }) => onGroupLayoutChange(node, key as "free" | "grid" | "horizontal" | "vertical"),
                                }}
                            >
                                <Tooltip title={t("canvas.node.groupLayout")}>
                                    <button type="button" className="flex h-12 items-center px-1.5" disabled={node.metadata?.collapsed || node.metadata?.locked} aria-label={t("canvas.node.groupLayout")}>
                                        <span className="flex h-9 items-center gap-1.5 rounded-lg px-2 hover:bg-[#f0f0f1]">
                                            <Grip className="size-4" />
                                        </span>
                                    </button>
                                </Tooltip>
                            </Dropdown>
                        ) : null}
                        {onGroupColorChange ? (
                            <Dropdown
                                trigger={["click"]}
                                onOpenChange={setGroupMenuOpen}
                                menu={{
                                    items: GROUP_COLORS.map((color) => ({
                                        key: color,
                                        label: (
                                            <span className="flex justify-center">
                                                <span className="inline-block size-4 rounded-full border border-black/10" style={{ background: color }} />
                                            </span>
                                        ),
                                    })),
                                    selectable: true,
                                    selectedKeys: [node.metadata?.groupColor || DEFAULT_GROUP_COLOR],
                                    style: { minWidth: 48 },
                                    onClick: ({ key }) => onGroupColorChange(node, key),
                                }}
                            >
                                <Tooltip title={t("canvas.node.groupColor")}>
                                    <button type="button" className="flex h-12 items-center px-1.5" disabled={node.metadata?.locked} aria-label={t("canvas.node.groupColor")}>
                                        <span className="flex h-9 items-center gap-1 rounded-lg px-2 hover:bg-[#f0f0f1]">
                                            <Palette className="size-4" />
                                            <span className="inline-block size-2.5 rounded-full border" style={{ background: node.metadata?.groupColor || DEFAULT_GROUP_COLOR, borderColor: node.metadata?.groupColor || DEFAULT_GROUP_COLOR }} />
                                        </span>
                                    </button>
                                </Tooltip>
                            </Dropdown>
                        ) : null}
                        {onToggleGroupCollapsed ? (
                            <ToolbarAction
                                id="groupCollapse"
                                title={node.metadata?.collapsed ? t("canvas.node.expandGroup") : t("canvas.node.collapseGroup")}
                                label={node.metadata?.collapsed ? t("canvas.node.expandGroup") : t("canvas.node.collapseGroup")}
                                icon={node.metadata?.collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
                                showLabel={false}
                                disabled={Boolean(node.metadata?.locked)}
                                onClick={() => onToggleGroupCollapsed(node)}
                            />
                        ) : null}
                        {onToggleGroupLock ? (
                            <ToolbarAction
                                id="groupLock"
                                title={node.metadata?.locked ? t("canvas.node.unlockGroup") : t("canvas.node.lockGroup")}
                                label={node.metadata?.locked ? t("canvas.node.unlockGroup") : t("canvas.node.lockGroup")}
                                icon={node.metadata?.locked ? <LockOpen className="size-4" /> : <Lock className="size-4" />}
                                showLabel={false}
                                onClick={() => onToggleGroupLock(node)}
                            />
                        ) : null}
                        <span className="mx-1 h-6 w-px bg-[#e5e7eb]" />
                    </>
                ) : null}
                {toolbarToolsAfterInfo.map((tool) => (
                    <ToolbarAction key={tool.id} {...tool} showLabel={isImage ? showImageToolLabels : true} />
                ))}
                {hasImage ? <ToolbarAction id="more" title={t("canvas.imageTools.configure")} label={t("canvas.imageTools.more")} icon={<Ellipsis className="size-4" />} active={imageToolSettingsOpen} onClick={openImageToolSettings} showLabel={showImageToolLabels} /> : null}
            </div>
            {hasImage ? (
                <ImageToolSettingsModal
                    open={imageToolSettingsOpen}
                    tools={selectableImageToolbarTools}
                    selectedIds={draftImageToolIds}
                    showLabels={draftShowImageToolLabels}
                    onToggle={setDraftImageToolVisible}
                    onShowLabelsChange={setDraftShowImageToolLabels}
                    onCancel={closeImageToolSettings}
                    onSave={saveImageToolSettings}
                />
            ) : null}
        </>
    );
}

export function CanvasNodeInfoModal({ node, open, onClose, groupChildCount = 0 }: { node: CanvasNodeData | null; open: boolean; onClose: () => void; groupChildCount?: number }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { t } = useTranslation();
    const { message } = App.useApp();
    const [view, setView] = useState<"info" | "json">("info");
    const [projectsDir, setProjectsDir] = useState("");
    const [videoNaturalSize, setVideoNaturalSize] = useState<{ width: number; height: number } | null>(null);
    const imageBytes = node?.type === CanvasNodeType.Image && node.metadata?.content ? getDataUrlByteSize(node.metadata.content) : 0;

    useEffect(() => {
        if (!open || node?.type !== CanvasNodeType.Video || !node.metadata?.content) {
            setVideoNaturalSize(null);
            return;
        }
        let cancelled = false;
        setVideoNaturalSize(null);
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () => {
            if (cancelled || !video.videoWidth || !video.videoHeight) return;
            setVideoNaturalSize({ width: video.videoWidth, height: video.videoHeight });
        };
        video.onerror = () => {
            if (!cancelled) setVideoNaturalSize(null);
        };
        video.src = node.metadata.content;
        return () => {
            cancelled = true;
            video.removeAttribute("src");
            video.load();
        };
    }, [open, node?.id, node?.metadata?.content, node?.type]);

    // 信息面板显示素材真实像素尺寸，而不是画布上的显示尺寸
    const naturalWidth = Math.round(Number(node?.type === CanvasNodeType.Video ? videoNaturalSize?.width || node?.metadata?.naturalWidth : node?.metadata?.naturalWidth) || 0);
    const naturalHeight = Math.round(Number(node?.type === CanvasNodeType.Video ? videoNaturalSize?.height || node?.metadata?.naturalHeight : node?.metadata?.naturalHeight) || 0);
    const originalSize = naturalWidth > 0 && naturalHeight > 0 ? `${naturalWidth} × ${naturalHeight}` : `${Math.round(node?.width || 0)} × ${Math.round(node?.height || 0)}`;
    const batchCount = node?.type === CanvasNodeType.Image ? node.metadata?.images?.length || 0 : 0;
    const statusValue =
        node?.type === CanvasNodeType.Group
            ? [
                  groupChildCount > 0 ? t("canvas.node.groupStatusMembers", { count: groupChildCount }) : t("canvas.node.groupStatusEmpty"),
                  node.metadata?.collapsed ? t("canvas.node.groupStatusCollapsed") : t("canvas.node.groupStatusExpanded"),
                  node.metadata?.locked ? t("canvas.node.groupStatusLocked") : t("canvas.node.groupStatusUnlocked"),
              ].join(" · ")
            : node?.metadata?.status || "idle";
    const json = useMemo(() => {
        if (!node) return "";
        return JSON.stringify(
            node,
            (key, value) => {
                if (key === "content" && typeof value === "string" && value.startsWith("data:image/")) {
                    return "[base64 image]";
                }
                return value;
            },
            2,
        );
    }, [node]);

    useEffect(() => {
        if (open) setView("info");
    }, [node?.id, open]);

    useEffect(() => {
        if (!open) return;
        let alive = true;
        void daemonApi
            .getMeta()
            .then((meta) => {
                if (alive) setProjectsDir(meta.projectsDir || "");
            })
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [open]);

    const localPaths = useMemo(() => {
        if (!node || !projectsDir) return [];
        const keys = [node.metadata?.storageKey, ...(node.metadata?.images || []).map((item) => item.storageKey)];
        const unique = [...new Set(keys.filter((key): key is string => typeof key === "string" && key.startsWith("asset:")))];
        const separator = projectsDir.includes("\\") ? "\\" : "/";
        return unique.map((key) => {
            const rest = key.slice("asset:".length);
            const slash = rest.indexOf("/");
            if (slash <= 0) return "";
            const project = rest.slice(0, slash);
            const file = rest.slice(slash + 1).replace(/\//g, separator);
            return `${projectsDir.replace(/[\\/]+$/, "")}${separator}${project}${separator}assets${separator}${file}`;
        }).filter(Boolean);
    }, [node, projectsDir]);

    const copyPath = (path: string) => {
        void navigator.clipboard.writeText(path).then(
            () => message.success(t("canvas.nodeToolbar.pathCopied")),
            () => message.error(t("canvas.nodeToolbar.pathCopyFailed")),
        );
    };

    const title = (
        <div className="flex items-center justify-between gap-4 pr-12">
            <span>{t("canvas.nodeToolbar.nodeInfo")}</span>
            <Segmented
                size="small"
                value={view}
                onChange={(value) => setView(value as "info" | "json")}
                options={[
                    { label: t("canvas.nodeToolbar.info"), value: "info" },
                    { label: "JSON", value: "json" },
                ]}
            />
        </div>
    );

    return (
        <Modal className="canvas-node-info-modal" title={title} open={open && Boolean(node)} centered footer={null} onCancel={onClose}>
            {node ? (
                <div className="h-[56vh] min-h-[360px] select-text text-sm" data-canvas-shortcuts-ignore>
                    {view === "info" ? (
                        <div className="thin-scrollbar h-full space-y-3 overflow-auto pr-1">
                            <InfoRow label="ID" value={node.id} />
                            <InfoRow label={t("canvas.nodeToolbar.name")} value={node.title || t("canvas.node.untitled")} />
                            <InfoRow label={t("canvas.nodeToolbar.type")} value={node.type === CanvasNodeType.Group ? t("canvas.node.group") : node.type === CanvasNodeType.Config ? t("canvas.configNode.title") : [CanvasNodeType.Image, CanvasNodeType.Video, CanvasNodeType.Audio, CanvasNodeType.Text].includes(node.type as CanvasNodeType) ? t(`assets.kinds.${node.type}`) : getNodeDefinition(node.type)?.title || node.type} />
                            <InfoRow label={t("canvas.nodeToolbar.size")} value={originalSize} />
                            <InfoRow label={t("canvas.nodeToolbar.position")} value={`${Math.round(node.position.x)}, ${Math.round(node.position.y)}`} />
                            <InfoRow label={t("canvas.nodeToolbar.status")} value={statusValue} />
                            {batchCount > 1 ? <InfoRow label={t("canvas.nodeToolbar.imageGroup")} value={t("canvas.configNode.images", { count: batchCount })} /> : null}
                            {node.metadata?.prompt ? <InfoRow label={t("canvas.configNode.prompt")} value={node.metadata.prompt} /> : null}
                            {node.metadata?.videoTaskId ? <InfoRow label={t("canvas.nodeToolbar.videoTaskId")} value={node.metadata.videoTaskId} /> : null}
                            {imageBytes ? <InfoRow label={t("canvas.nodeToolbar.imageSize")} value={formatBytes(imageBytes)} /> : null}
                            {localPaths.length ? (
                                <InfoRow
                                    label={t("canvas.nodeToolbar.localPath")}
                                    value={
                                        <div className="space-y-1">
                                            {localPaths.map((path) => (
                                                <div key={path} className="flex items-start gap-2">
                                                    <code className="min-w-0 flex-1 break-all rounded bg-black/[.04] px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/[.06]">{path}</code>
                                                    <button type="button" className="shrink-0 opacity-60 hover:opacity-100" onClick={() => copyPath(path)} title={t("canvas.nodeToolbar.copyPath")} aria-label={t("canvas.nodeToolbar.copyPath")}>
                                                        <Copy className="size-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    }
                                />
                            ) : null}
                            {node.metadata?.errorDetails ? (
                                <div className="rounded-lg border p-3 text-red-400" style={{ borderColor: theme.node.stroke }}>
                                    {node.metadata.errorDetails}
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <pre className="thin-scrollbar h-full overflow-auto rounded-lg border p-3 text-xs leading-5" style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: theme.node.text }}>
                            {json}
                        </pre>
                    )}
                </div>
            ) : null}
        </Modal>
    );
}

function ToolbarAction({ title, label, icon, onClick, showLabel, active = false, danger = false, disabled = false }: ToolbarTool & { showLabel: boolean }) {
    const hasText = showLabel && Boolean(label);
    return (
        <Tooltip title={title} placement="top" mouseEnterDelay={0.2} color="#ffffff" styles={{ root: { color: "#242529", boxShadow: "0 8px 24px rgba(15,23,42,.16)", fontSize: 13, fontWeight: 500 } }}>
            <button type="button" disabled={disabled} className={`group relative flex h-12 items-center whitespace-nowrap px-1.5 ${danger ? "text-[#ef4444]" : ""} ${disabled ? "opacity-40" : ""}`} onClick={onClick} aria-label={title}>
                <span className={`flex h-9 items-center ${hasText ? "gap-2 px-2.5" : "justify-center px-2"} rounded-lg transition group-hover:bg-[#f0f0f1] ${active ? "bg-[#eeeeef]" : ""}`}>
                    {icon}
                    {hasText ? <span>{label}</span> : null}
                </span>
            </button>
        </Tooltip>
    );
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
    return (
        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3">
            <span className="opacity-50">{label}</span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{value}</span>
        </div>
    );
}
