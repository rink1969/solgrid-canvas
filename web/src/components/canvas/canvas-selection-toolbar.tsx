import type { ReactNode } from "react";
import { Group, Settings2, Ungroup } from "lucide-react";
import { Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { nodeBounds } from "@/lib/canvas/canvas-node-geometry";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasNodeData, ViewportTransform } from "@/types/canvas";

const SELECTION_PAD = 14;

export function CanvasSelectionToolbar({
    nodes,
    viewport,
    showToolbar,
    canGroup,
    canUngroup,
    onGroup,
    onUngroup,
    onAlign,
    onDistribute,
    onOpenGroupSettings,
}: {
    nodes: CanvasNodeData[];
    viewport: ViewportTransform;
    showToolbar: boolean;
    canGroup: boolean;
    canUngroup: boolean;
    onGroup: () => void;
    onUngroup: () => void;
    onAlign: (mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => void;
    onDistribute: (axis: "x" | "y") => void;
    onOpenGroupSettings?: () => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    if (nodes.length < 2) return null;

    const bounds = nodeBounds(nodes);
    const left = viewport.x + bounds.left * viewport.k - SELECTION_PAD;
    const top = viewport.y + bounds.top * viewport.k - SELECTION_PAD;
    const width = (bounds.right - bounds.left) * viewport.k + SELECTION_PAD * 2;
    const height = (bounds.bottom - bounds.top) * viewport.k + SELECTION_PAD * 2;
    const showActions = showToolbar;

    return (
        <>
            <svg className="pointer-events-none absolute z-[65] overflow-visible" style={{ left, top, width, height }}>
                <rect
                    x={1}
                    y={1}
                    width={Math.max(width - 2, 0)}
                    height={Math.max(height - 2, 0)}
                    rx={16}
                    ry={16}
                    fill={theme.canvas.selectionFill}
                    stroke={theme.canvas.selectionStroke}
                    strokeOpacity={0.55}
                    strokeWidth={1.5}
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                />
            </svg>
            {showActions ? (
                <div
                    className="absolute z-[70] flex h-12 -translate-x-1/2 -translate-y-full items-center overflow-visible rounded-[18px] border border-black/10 bg-white text-[15px] text-[#242529] shadow-[0_8px_28px_rgba(15,23,42,.12)]"
                    style={{ left: left + width / 2, top: top - 8 }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    {onOpenGroupSettings ? <SelectionAction title={t("canvas.node.groupSettings")} label={t("canvas.node.groupSettings")} icon={<Settings2 className="size-4" />} onClick={onOpenGroupSettings} /> : null}
                    {canGroup ? <SelectionAction title={t("canvas.nodeToolbar.groupTitle")} label={t("canvas.nodeToolbar.group")} icon={<Group className="size-4" />} onClick={onGroup} /> : null}
                    {canUngroup ? <SelectionAction title={t("canvas.nodeToolbar.ungroupTitle")} label={t("canvas.nodeToolbar.ungroup")} icon={<Ungroup className="size-4" />} onClick={onUngroup} /> : null}
                    <span className="mx-1 h-6 w-px bg-black/10" />
                    <SelectionAction title={t("canvas.align.left")} label={t("canvas.align.left")} onClick={() => onAlign("left")} />
                    <SelectionAction title={t("canvas.align.centerX")} label={t("canvas.align.centerX")} onClick={() => onAlign("hcenter")} />
                    <SelectionAction title={t("canvas.align.right")} label={t("canvas.align.right")} onClick={() => onAlign("right")} />
                    <SelectionAction title={t("canvas.align.top")} label={t("canvas.align.top")} onClick={() => onAlign("top")} />
                    <SelectionAction title={t("canvas.align.centerY")} label={t("canvas.align.centerY")} onClick={() => onAlign("vcenter")} />
                    <SelectionAction title={t("canvas.align.bottom")} label={t("canvas.align.bottom")} onClick={() => onAlign("bottom")} />
                    <span className="mx-1 h-6 w-px bg-black/10" />
                    <SelectionAction title={t("canvas.align.horizontal")} label={t("canvas.align.horizontal")} onClick={() => onDistribute("x")} />
                    <SelectionAction title={t("canvas.align.vertical")} label={t("canvas.align.vertical")} onClick={() => onDistribute("y")} />
                </div>
            ) : null}
        </>
    );
}

function SelectionAction({ title, label, icon, onClick }: { title: string; label: string; icon?: ReactNode; onClick: () => void }) {
    return (
        <Tooltip title={title} placement="top" mouseEnterDelay={0.2} color="#ffffff" styles={{ root: { color: "#242529", boxShadow: "0 8px 24px rgba(15,23,42,.16)", fontSize: 13, fontWeight: 500 } }}>
            <button type="button" className="group relative flex h-12 items-center whitespace-nowrap px-1.5" onClick={onClick} aria-label={title}>
                <span className="flex h-9 items-center gap-2 rounded-lg px-2.5 transition group-hover:bg-[#f0f0f1]">
                    {icon}
                    <span>{label}</span>
                </span>
            </button>
        </Tooltip>
    );
}
