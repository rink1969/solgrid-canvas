import { useEffect, useMemo, useRef, useState } from "react";
import { Input, type InputRef } from "antd";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

// 画布内搜索（Ctrl/Cmd+F）：按标题 / prompt / 内容查找节点并定位
export function CanvasSearch({ nodes, onSelect, onClose }: { nodes: CanvasNodeData[]; onSelect: (nodeId: string) => void; onClose: () => void }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [keyword, setKeyword] = useState("");
    const [activeIndex, setActiveIndex] = useState(0);
    const inputRef = useRef<InputRef>(null);

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    const results = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        if (!query) return nodes.slice(0, 8);
        return nodes
            .filter((node) => [node.title, node.metadata?.prompt, node.metadata?.content].filter(Boolean).join(" ").toLowerCase().includes(query))
            .slice(0, 12);
    }, [keyword, nodes]);

    useEffect(() => {
        setActiveIndex(0);
    }, [keyword]);

    const select = (node: CanvasNodeData) => {
        onSelect(node.id);
        onClose();
    };

    return (
        <div
            className="absolute left-1/2 top-4 z-[85] w-[min(520px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border shadow-2xl backdrop-blur"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <div className="p-2">
                <Input
                    ref={inputRef}
                    size="small"
                    allowClear
                    prefix={<Search className="size-3.5 text-stone-400" />}
                    placeholder={t("canvas.search.placeholder")}
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Escape") {
                            event.preventDefault();
                            onClose();
                            return;
                        }
                        if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0));
                            return;
                        }
                        if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setActiveIndex((index) => (results.length ? (index - 1 + results.length) % results.length : 0));
                            return;
                        }
                        if (event.key === "Enter" && results[activeIndex]) {
                            event.preventDefault();
                            select(results[activeIndex]);
                        }
                    }}
                />
            </div>
            {results.length ? (
                <div className="max-h-72 overflow-y-auto border-t" style={{ borderColor: theme.toolbar.border }}>
                    {results.map((node, index) => (
                        <button
                            key={node.id}
                            type="button"
                            onClick={() => select(node)}
                            onMouseEnter={() => setActiveIndex(index)}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition"
                            style={{ background: index === activeIndex ? theme.toolbar.activeBg : "transparent", color: index === activeIndex ? theme.toolbar.activeText : theme.node.text }}
                        >
                            <span className="shrink-0 rounded px-1 text-[10px] uppercase opacity-60" style={{ background: theme.node.stroke }}>
                                {node.type === CanvasNodeType.Image ? t("canvas.search.kinds.image") : node.type === CanvasNodeType.Video ? t("canvas.search.kinds.video") : node.type === CanvasNodeType.Text ? t("canvas.search.kinds.text") : t("canvas.search.kinds.other")}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{node.title || node.metadata?.prompt || node.id}</span>
                        </button>
                    ))}
                </div>
            ) : (
                <div className="border-t px-3 py-4 text-center text-xs opacity-50" style={{ borderColor: theme.toolbar.border }}>
                    {t("canvas.search.empty")}
                </div>
            )}
        </div>
    );
}
