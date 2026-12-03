import { Modal, Select } from "antd";
import { ChevronDown, ChevronUp, Grid2x2, Lock, LockOpen, Rows3, Columns3, Move } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasNodeData } from "@/types/canvas";

const COLORS = [undefined, "#64748b", "#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7"] as const;

// 组设置从右键菜单挪到组上方菜单 / 选择工具栏，统一一个入口
export function CanvasGroupSettingsDialog({
    group,
    open,
    onClose,
    onLayoutChange,
    onColorChange,
    onToggleCollapse,
    onToggleLock,
}: {
    group: CanvasNodeData | null;
    open: boolean;
    onClose: () => void;
    onLayoutChange: (layout: "free" | "grid" | "horizontal" | "vertical") => void;
    onColorChange: (color: string | undefined) => void;
    onToggleCollapse: () => void;
    onToggleLock: () => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    if (!group) return null;
    const layout = group.metadata?.groupLayout || "free";
    const collapsed = Boolean(group.metadata?.collapsed);
    const locked = Boolean(group.metadata?.locked);

    return (
        <Modal title={t("canvas.node.groupSettings", { defaultValue: "组设置" })} open={open} onCancel={onClose} footer={null} width={420} destroyOnHidden>
            <div className="space-y-4 pt-1 text-sm">
                <div>
                    <p className="mb-2 text-xs opacity-60">{t("canvas.node.groupLayout")}</p>
                    <Select
                        className="w-full"
                        value={layout}
                        disabled={collapsed || locked}
                        onChange={(value) => onLayoutChange(value as "free" | "grid" | "horizontal" | "vertical")}
                        options={[
                            { value: "free", label: <span className="inline-flex items-center gap-1.5"><Move className="size-3.5" />{t("canvas.node.layoutFree")}</span> },
                            { value: "grid", label: <span className="inline-flex items-center gap-1.5"><Grid2x2 className="size-3.5" />{t("canvas.node.layoutGrid")}</span> },
                            { value: "horizontal", label: <span className="inline-flex items-center gap-1.5"><Rows3 className="size-3.5" />{t("canvas.node.layoutHorizontal")}</span> },
                            { value: "vertical", label: <span className="inline-flex items-center gap-1.5"><Columns3 className="size-3.5" />{t("canvas.node.layoutVertical")}</span> },
                        ]}
                    />
                </div>
                <div>
                    <p className="mb-2 text-xs opacity-60">{t("canvas.node.groupColor")}</p>
                    <Select
                        className="w-full"
                        value={group.metadata?.groupColor || "none"}
                        disabled={locked}
                        onChange={(value) => onColorChange(value === "none" ? undefined : value)}
                        options={COLORS.map((color) => ({
                            value: color || "none",
                            label: (
                                <span className="inline-flex items-center gap-2">
                                    <span className="inline-block size-3.5 rounded-full border" style={{ background: color || "transparent", borderColor: color || theme.node.muted }} />
                                    {color || t("canvas.node.groupColorNone")}
                                </span>
                            ),
                        }))}
                    />
                </div>
                <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: theme.node.stroke }}>
                    <button type="button" disabled={locked} className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs disabled:opacity-40" style={{ borderColor: theme.node.stroke, color: theme.node.text }} onClick={onToggleCollapse}>
                        {collapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                        {collapsed ? t("canvas.node.expandGroup") : t("canvas.node.collapseGroup")}
                    </button>
                    <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs" style={{ borderColor: theme.node.stroke, color: theme.node.text }} onClick={onToggleLock}>
                        {locked ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />}
                        {locked ? t("canvas.node.unlockGroup") : t("canvas.node.lockGroup")}
                    </button>
                </div>
            </div>
        </Modal>
    );
}
