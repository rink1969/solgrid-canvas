import { Modal, Segmented } from "antd";
import { ChevronDown, ChevronUp, Grid2x2, Lock, LockOpen, Rows3, Columns3 } from "lucide-react";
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
    onLayoutChange: (layout: "grid" | "horizontal" | "vertical") => void;
    onColorChange: (color: string | undefined) => void;
    onToggleCollapse: () => void;
    onToggleLock: () => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    if (!group) return null;
    const layout = group.metadata?.groupLayout || "grid";
    const collapsed = Boolean(group.metadata?.collapsed);
    const locked = Boolean(group.metadata?.locked);

    return (
        <Modal title={t("canvas.node.groupSettings", { defaultValue: "组设置" })} open={open} onCancel={onClose} footer={null} width={420} destroyOnHidden>
            <div className="space-y-4 pt-1 text-sm">
                <div>
                    <p className="mb-2 text-xs opacity-60">{t("canvas.node.groupLayout")}</p>
                    <Segmented
                        block
                        value={layout}
                        onChange={(value) => onLayoutChange(value as "grid" | "horizontal" | "vertical")}
                        options={[
                            { value: "grid", label: <span className="inline-flex items-center gap-1"><Grid2x2 className="size-3.5" />{t("canvas.node.layoutGrid")}</span>, disabled: collapsed || locked },
                            { value: "horizontal", label: <span className="inline-flex items-center gap-1"><Rows3 className="size-3.5" />{t("canvas.node.layoutHorizontal")}</span>, disabled: collapsed || locked },
                            { value: "vertical", label: <span className="inline-flex items-center gap-1"><Columns3 className="size-3.5" />{t("canvas.node.layoutVertical")}</span>, disabled: collapsed || locked },
                        ]}
                    />
                </div>
                <div>
                    <p className="mb-2 text-xs opacity-60">{t("canvas.node.groupColor")}</p>
                    <div className="flex items-center gap-2">
                        {COLORS.map((color) => (
                            <button
                                key={color || "none"}
                                type="button"
                                disabled={locked}
                                aria-label={color || t("canvas.node.groupColorNone")}
                                className="size-6 rounded-full border"
                                style={{ background: color || "transparent", borderColor: color || theme.node.muted, opacity: locked ? 0.4 : group.metadata?.groupColor === color ? 1 : 0.75, outline: group.metadata?.groupColor === color ? `2px solid ${theme.node.activeStroke}` : undefined, outlineOffset: 1 }}
                                onClick={() => onColorChange(color)}
                            />
                        ))}
                    </div>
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
