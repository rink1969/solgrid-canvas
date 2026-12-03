import { useEffect } from "react";
import type { ReactNode } from "react";
import { BetweenHorizontalStart, ChevronDown, ChevronUp, Columns3, GalleryHorizontalEnd, GalleryHorizontal, Grid2x2, Group, Lock, LockOpen, MessageSquarePlus, Plus, Rows3, Trash2, Ungroup } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { ContextMenuState } from "@/types/canvas";
import type { VideoFramePosition } from "@/lib/canvas/canvas-video-frame";

export function CanvasNodeContextMenu({ menu, canCaptureVideoFrame, canGroup, canUngroup, locked = false, isGroupNode = false, groupLayout = "grid", groupColor, groupCollapsed = false, onClose, onCaptureVideoFrame, onDuplicate, onGroup, onUngroup, onToggleLock, onGroupLayoutChange, onGroupColorChange, onToggleGroupCollapsed, onSendToAgent, onDelete, readOnly = false }: { menu: ContextMenuState; canCaptureVideoFrame: boolean; canGroup?: boolean; canUngroup?: boolean; locked?: boolean; isGroupNode?: boolean; groupLayout?: "grid" | "horizontal" | "vertical"; groupColor?: string; groupCollapsed?: boolean; onClose: () => void; onCaptureVideoFrame: (position: VideoFramePosition) => void; onDuplicate: () => void; onGroup?: () => void; onUngroup?: () => void; onToggleLock?: () => void; onGroupLayoutChange?: (layout: "grid" | "horizontal" | "vertical") => void; onGroupColorChange?: (color: string | undefined) => void; onToggleGroupCollapsed?: () => void; onSendToAgent?: () => void; onDelete: () => void; readOnly?: boolean }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    useEffect(() => {
        const close = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Element && target.closest(".ant-popover")) return;
            onClose();
        };
        window.addEventListener("pointerdown", close);
        return () => window.removeEventListener("pointerdown", close);
    }, [onClose]);

    return (
        <div
            className="fixed z-[80] min-w-44 overflow-hidden rounded-xl border py-1 shadow-2xl"
            style={{ left: menu.x, top: menu.y, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {canCaptureVideoFrame && !readOnly ? (
                <>
                    <MenuButton icon={<BetweenHorizontalStart className="size-4" />} label={t("canvas.videoFrames.first")} onClick={() => onCaptureVideoFrame("first")} />
                    <MenuButton icon={<GalleryHorizontalEnd className="size-4" />} label={t("canvas.videoFrames.last")} onClick={() => onCaptureVideoFrame("last")} />
                    <MenuButton icon={<GalleryHorizontal className="size-4" />} label={t("canvas.videoFrames.current")} onClick={() => onCaptureVideoFrame("current")} />
                    <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                </>
            ) : null}
            {menu.type === "node" && isGroupNode && !readOnly && onGroupLayoutChange ? (
                <>
                    <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                    <div className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide opacity-40">{t("canvas.node.groupLayout")}</div>
                    <MenuButton icon={<Grid2x2 className="size-4" />} label={`${groupLayout === "grid" ? "✓ " : ""}${t("canvas.node.layoutGrid")}`} disabled={locked || groupCollapsed} onClick={() => onGroupLayoutChange("grid")} />
                    <MenuButton icon={<Rows3 className="size-4" />} label={`${groupLayout === "horizontal" ? "✓ " : ""}${t("canvas.node.layoutHorizontal")}`} disabled={locked || groupCollapsed} onClick={() => onGroupLayoutChange("horizontal")} />
                    <MenuButton icon={<Columns3 className="size-4" />} label={`${groupLayout === "vertical" ? "✓ " : ""}${t("canvas.node.layoutVertical")}`} disabled={locked || groupCollapsed} onClick={() => onGroupLayoutChange("vertical")} />
                    {onGroupColorChange ? (
                        <div className="px-3 py-1.5">
                            <div className="pb-1 text-[10px] uppercase tracking-wide opacity-40">{t("canvas.node.groupColor")}</div>
                            <div className="flex items-center gap-1.5">
                                {[undefined, "#64748b", "#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7"].map((color) => (
                                    <button
                                        key={color || "none"}
                                        type="button"
                                        disabled={locked}
                                        aria-label={color || t("canvas.node.groupColorNone")}
                                        className="size-5 rounded-full border"
                                        style={{ background: color || "transparent", borderColor: color || theme.node.muted, opacity: locked ? 0.4 : groupColor === color ? 1 : 0.75, outline: groupColor === color ? `2px solid ${theme.node.activeStroke}` : undefined, outlineOffset: 1 }}
                                        onClick={() => onGroupColorChange(color)}
                                    />
                                ))}
                            </div>
                        </div>
                    ) : null}
                    {onToggleGroupCollapsed ? (
                        <MenuButton icon={groupCollapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />} label={groupCollapsed ? t("canvas.node.expandGroup") : t("canvas.node.collapseGroup")} disabled={locked} onClick={onToggleGroupCollapsed} />
                    ) : null}
                </>
            ) : null}
            {menu.type === "node" ? <div className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide opacity-40">{t("canvas.contextMenu.nodeOps")}</div> : null}
            {menu.type === "node" && !readOnly && canGroup ? <MenuButton icon={<Group className="size-4" />} label={t("canvas.nodeToolbar.group")} onClick={onGroup} /> : null}
            {menu.type === "node" && !readOnly && canUngroup ? <MenuButton icon={<Ungroup className="size-4" />} label={t("canvas.nodeToolbar.ungroup")} onClick={onUngroup} /> : null}
            {menu.type === "node" && !readOnly ? <MenuButton icon={<Plus className="size-4" />} label={t("canvas.controls.duplicate")} onClick={onDuplicate} /> : null}
            {menu.type === "node" && !readOnly && onToggleLock ? (
                <MenuButton icon={locked ? <LockOpen className="size-4" /> : <Lock className="size-4" />} label={t(isGroupNode ? (locked ? "canvas.node.unlockGroup" : "canvas.node.lockGroup") : locked ? "canvas.node.unlock" : "canvas.node.lock")} onClick={onToggleLock} />
            ) : null}
            {!readOnly ? <MenuButton icon={<Trash2 className="size-4" />} label={t("canvas.controls.delete")} onClick={onDelete} danger disabled={menu.type === "node" && locked} title={menu.type === "node" && locked ? t("canvas.node.lockedDeleteReason") : undefined} /> : null}
            {menu.type === "node" && onSendToAgent ? <div className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide opacity-40">{t("canvas.contextMenu.contentOps")}</div> : null}
            {menu.type === "node" && onSendToAgent ? (
                <>
                    <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                    <MenuButton icon={<MessageSquarePlus className="size-4" />} label="发送到对话" onClick={onSendToAgent} />
                </>
            ) : null}
        </div>
    );
}

function MenuButton({ icon, label, onClick, danger = false, disabled = false, title }: { icon: ReactNode; label: string; onClick?: () => void; danger?: boolean; disabled?: boolean; title?: string }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    return (
        <button
            type="button"
            disabled={disabled}
            title={title}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:opacity-80 disabled:pointer-events-none"
            style={{ color: danger ? "#f87171" : theme.node.text, opacity: disabled ? 0.4 : 1 }}
            onClick={onClick}
        >
            {icon}
            <span>{label}</span>
        </button>
    );
}
