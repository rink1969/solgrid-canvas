import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button, Modal, Tooltip } from "antd";
import { ArrowUpRight, Brush, Eraser, Redo2, RotateCcw, Square, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useImageEditorViewport } from "@/components/canvas/use-image-editor-viewport";

type Tool = "brush" | "rect" | "ellipse" | "line" | "arrow" | "eraser";
type Point = { x: number; y: number };
type Command = {
    tool: Tool;
    color: string;
    width: number;
    fill: boolean;
    points: Point[];
};

const COLORS = ["#ef4444", "#22c55e", "#3b82f6", "#eab308", "#ffffff", "#111827"];
const WIDTHS = [4, 10, 20, 40];
const MAX_HISTORY = 20;

function isShape(tool: Tool) {
    return tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow";
}

export function CanvasWhiteboardDialog({
    open,
    width,
    height,
    backgroundUrl,
    baseUrl,
    blank,
    hasPreview,
    onClose,
    onSave,
}: {
    open: boolean;
    width: number;
    height: number;
    backgroundUrl?: string;
    baseUrl?: string;
    blank: boolean;
    hasPreview: boolean;
    onClose: () => void;
    onSave: (blob: Blob, size: { width: number; height: number }) => Promise<void>;
}) {
    const { t } = useTranslation();
    const viewport = useImageEditorViewport({ width, height }, open);
    const displayRef = useRef<HTMLCanvasElement>(null);
    const baseRef = useRef<HTMLCanvasElement | null>(null);
    const annotRef = useRef<HTMLCanvasElement | null>(null);
    const commandsRef = useRef<Command[]>([]);
    const redoRef = useRef<Command[]>([]);
    const draftRef = useRef<Command | null>(null);
    const drawingRef = useRef(false);
    const [tool, setTool] = useState<Tool>("brush");
    const [color, setColor] = useState(COLORS[0]);
    const [lineWidth, setLineWidth] = useState(WIDTHS[1]);
    const [fill, setFill] = useState(true);
    const [historyVersion, setHistoryVersion] = useState(0);
    const [saving, setSaving] = useState(false);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState("");

    const redraw = useCallback(() => {
        const base = baseRef.current;
        const annot = annotRef.current;
        const display = displayRef.current;
        if (!base || !annot || !display) return;
        const actx = annot.getContext("2d");
        const dctx = display.getContext("2d");
        if (!actx || !dctx) return;
        actx.clearRect(0, 0, annot.width, annot.height);
        for (const command of commandsRef.current) drawCommand(actx, command);
        if (draftRef.current) drawCommand(actx, draftRef.current);
        dctx.clearRect(0, 0, display.width, display.height);
        dctx.drawImage(base, 0, 0);
        dctx.drawImage(annot, 0, 0);
    }, []);

    useEffect(() => {
        if (!open || !width || !height) return;
        const base = document.createElement("canvas");
        base.width = width;
        base.height = height;
        const annot = document.createElement("canvas");
        annot.width = width;
        annot.height = height;
        baseRef.current = base;
        annotRef.current = annot;
        commandsRef.current = [];
        redoRef.current = [];
        draftRef.current = null;
        drawingRef.current = false;
        setHistoryVersion((value) => value + 1);
        setError("");
        setSaving(false);
        setReady(false);
        const ctx = base.getContext("2d");
        if (!ctx) return;
        if (!backgroundUrl) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, width, height);
            setReady(true);
            redraw();
            if (!blank && !backgroundUrl) {
                setError(t("canvas.whiteboard.baseMissing"));
                setReady(false);
            }
            return;
        }
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
            ctx.drawImage(image, 0, 0, width, height);
            setReady(true);
            redraw();
        };
        image.onerror = () => {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, width, height);
            setError(t("canvas.whiteboard.loadFailed"));
            setReady(false);
            redraw();
        };
        image.src = backgroundUrl;
    }, [backgroundUrl, blank, height, open, redraw, t, width]);

    const pointFromEvent = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
        const canvas = event.currentTarget;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
            y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
        };
    };

    const startDraw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0 || saving) return;
        event.preventDefault();
        const target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        const point = pointFromEvent(event);
        draftRef.current = { tool, color, width: lineWidth, fill, points: [point] };
        drawingRef.current = true;
        redraw();
    };

    const moveDraw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const draft = draftRef.current;
        if (!drawingRef.current || !draft) return;
        const point = pointFromEvent(event);
        if (isShape(draft.tool)) draft.points[1] = point;
        else {
            const last = draft.points[draft.points.length - 1];
            if (Math.hypot(point.x - last.x, point.y - last.y) >= 1) draft.points.push(point);
        }
        redraw();
    };

    const stopDraw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const draft = draftRef.current;
        if (!drawingRef.current || !draft) return;
        drawingRef.current = false;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        draftRef.current = null;
        const meaningful = draft.tool === "brush" || draft.tool === "eraser" ? draft.points.length > 1 : draft.points.length === 2 && (Math.abs(draft.points[1].x - draft.points[0].x) > 1 || Math.abs(draft.points[1].y - draft.points[0].y) > 1);
        if (!meaningful) {
            redraw();
            return;
        }
        commandsRef.current = [...commandsRef.current, draft].slice(-MAX_HISTORY);
        redoRef.current = [];
        setHistoryVersion((value) => value + 1);
        redraw();
    };

    const undo = () => {
        if (!commandsRef.current.length) return;
        const last = commandsRef.current[commandsRef.current.length - 1];
        commandsRef.current = commandsRef.current.slice(0, -1);
        redoRef.current = [...redoRef.current, last];
        setHistoryVersion((value) => value + 1);
        redraw();
    };

    const redo = () => {
        if (!redoRef.current.length) return;
        const last = redoRef.current[redoRef.current.length - 1];
        redoRef.current = redoRef.current.slice(0, -1);
        commandsRef.current = [...commandsRef.current, last].slice(-MAX_HISTORY);
        setHistoryVersion((value) => value + 1);
        redraw();
    };

    const clearSession = () => {
        commandsRef.current = [];
        redoRef.current = [];
        draftRef.current = null;
        setHistoryVersion((value) => value + 1);
        redraw();
    };

    const resetMarks = () => {
        const base = baseRef.current;
        if (!base) return;
        const ctx = base.getContext("2d");
        if (!ctx) return;
        if (blank) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, width, height);
            commandsRef.current = [];
            redoRef.current = [];
            draftRef.current = null;
            setHistoryVersion((value) => value + 1);
            redraw();
            return;
        }
        if (!baseUrl) return;
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(image, 0, 0, width, height);
            commandsRef.current = [];
            redoRef.current = [];
            draftRef.current = null;
            setHistoryVersion((value) => value + 1);
            redraw();
        };
        image.onerror = () => setError(t("canvas.whiteboard.loadFailed"));
        image.src = baseUrl;
    };

    const save = async () => {
        const base = baseRef.current;
        const annot = annotRef.current;
        if (!base || !annot || saving || !ready) return;
        setSaving(true);
        setError("");
        try {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("canvas unavailable");
            ctx.drawImage(base, 0, 0);
            ctx.drawImage(annot, 0, 0);
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
            if (!blob) throw new Error("export failed");
            await onSave(blob, { width, height });
        } catch (saveError) {
            setError(saveError instanceof Error ? saveError.message : String(saveError));
        } finally {
            setSaving(false);
        }
    };

    const toolButtons: { id: Tool; label: string; icon: React.ReactNode }[] = [
        { id: "brush", label: t("canvas.whiteboard.brush"), icon: <Brush className="size-4" /> },
        { id: "rect", label: t("canvas.whiteboard.rect"), icon: <Square className="size-4" /> },
        { id: "ellipse", label: t("canvas.whiteboard.ellipse"), icon: <span className="block size-3.5 rounded-full border-2 border-current" /> },
        { id: "line", label: t("canvas.whiteboard.line"), icon: <span className="block h-0.5 w-4 rotate-[-35deg] bg-current" /> },
        { id: "arrow", label: t("canvas.whiteboard.arrow"), icon: <ArrowUpRight className="size-4" /> },
        { id: "eraser", label: t("canvas.whiteboard.eraser"), icon: <Eraser className="size-4" /> },
    ];

    return (
        <Modal title={t("canvas.whiteboard.title")} open={open} onCancel={onClose} footer={null} width={1120} centered destroyOnHidden transitionName="" maskTransitionName="">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]" data-canvas-no-zoom>
                <div
                    ref={viewport.viewportRef}
                    {...viewport.panHandlers}
                    className={`relative h-[min(68vh,720px)] min-h-[360px] rounded-xl border border-black/10 bg-[#0b0f14] dark:border-white/10 ${viewport.scrollClassName} ${viewport.isPanning ? "cursor-grabbing" : viewport.spacePressed ? "cursor-grab" : ""}`}
                >
                    <div className="relative" style={viewport.contentStyle}>
                        <div ref={viewport.stageRef} className="absolute isolate overflow-hidden rounded-lg bg-white select-none [backface-visibility:hidden] [contain:layout_paint] [transform:translateZ(0)]" style={viewport.stageStyle}>
                            <div className="absolute left-0 top-0 [backface-visibility:hidden]" style={viewport.mediaStyle}>
                                <canvas
                                    ref={displayRef}
                                    width={width}
                                    height={height}
                                    className="block h-full w-full touch-none"
                                    style={{ cursor: tool === "eraser" ? "cell" : "crosshair" }}
                                    onPointerDown={startDraw}
                                    onPointerMove={moveDraw}
                                    onPointerUp={stopDraw}
                                    onPointerCancel={stopDraw}
                                    onContextMenu={(event) => event.preventDefault()}
                                />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex min-w-0 flex-col gap-3">
                    <div className="flex flex-wrap gap-1">
                        {toolButtons.map((item) => (
                            <Tooltip key={item.id} title={item.label}>
                                <Button type={tool === item.id ? "primary" : "text"} aria-label={item.label} icon={item.icon} onClick={() => setTool(item.id)} />
                            </Tooltip>
                        ))}
                    </div>
                    <div className="flex gap-1">
                        <Tooltip title={t("canvas.whiteboard.undo")}>
                            <Button aria-label={t("canvas.whiteboard.undo")} icon={<Undo2 className="size-4" />} disabled={!commandsRef.current.length} onClick={undo} />
                        </Tooltip>
                        <Tooltip title={t("canvas.whiteboard.redo")}>
                            <Button aria-label={t("canvas.whiteboard.redo")} icon={<Redo2 className="size-4" />} disabled={!redoRef.current.length} onClick={redo} />
                        </Tooltip>
                        <Tooltip title={t("canvas.whiteboard.clear")}>
                            <Button aria-label={t("canvas.whiteboard.clear")} icon={<RotateCcw className="size-4" />} onClick={clearSession} />
                        </Tooltip>
                        {hasPreview && (blank || baseUrl) ? (
                            <Tooltip title={t("canvas.whiteboard.reset")}>
                                <Button danger aria-label={t("canvas.whiteboard.reset")} onClick={resetMarks}>{t("canvas.whiteboard.reset")}</Button>
                            </Tooltip>
                        ) : null}
                    </div>
                    <div>
                        <p className="mb-1 text-xs opacity-60">{t("canvas.whiteboard.color")}</p>
                        <div className="flex flex-wrap gap-1.5">
                            {COLORS.map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-label={value}
                                    className="size-6 rounded-full border"
                                    style={{ background: value, borderColor: color === value ? "#fff" : "rgba(255,255,255,.25)", outline: color === value ? "2px solid #2563eb" : undefined, outlineOffset: 1 }}
                                    onClick={() => {
                                        setColor(value);
                                        if (tool === "eraser") setTool("brush");
                                    }}
                                />
                            ))}
                        </div>
                    </div>
                    <div>
                        <p className="mb-1 text-xs opacity-60">{t("canvas.whiteboard.width")}</p>
                        <div className="flex gap-1">
                            {WIDTHS.map((value) => (
                                <Button key={value} size="small" type={lineWidth === value ? "primary" : "default"} onClick={() => setLineWidth(value)}>
                                    {value}
                                </Button>
                            ))}
                        </div>
                    </div>
                    <div className="flex gap-1">
                        <Button size="small" type={fill ? "primary" : "default"} onClick={() => setFill(true)}>{t("canvas.whiteboard.fill")}</Button>
                        <Button size="small" type={!fill ? "primary" : "default"} onClick={() => setFill(false)}>{t("canvas.whiteboard.stroke")}</Button>
                    </div>
                    {hasPreview ? <p className="text-[11px] opacity-55">{t("canvas.whiteboard.bakedHint")}</p> : null}
                    {error ? <p className="text-[11px] text-red-400">{error}</p> : null}
                    <div className="mt-auto flex gap-2">
                        <Button onClick={onClose} disabled={saving}>{t("common.cancel")}</Button>
                        <Button type="primary" loading={saving} disabled={!ready} onClick={() => void save()}>{t("canvas.whiteboard.save")}</Button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}

function drawCommand(ctx: CanvasRenderingContext2D, command: Command) {
    const { tool, color, width, fill, points } = command;
    if (!points.length) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    if (tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.lineWidth = Math.max(width, 10);
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        if (points.length === 1) {
            ctx.lineTo(points[0].x + 0.01, points[0].y);
        } else {
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
        }
        ctx.stroke();
        ctx.restore();
        return;
    }
    if (tool === "brush") {
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        if (points.length === 1) {
            ctx.lineTo(points[0].x + 0.01, points[0].y);
        } else {
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
        }
        ctx.stroke();
        ctx.restore();
        return;
    }
    const start = points[0];
    const end = points[1] || start;
    ctx.beginPath();
    if (tool === "rect") {
        ctx.rect(start.x, start.y, end.x - start.x, end.y - start.y);
    } else if (tool === "ellipse") {
        ctx.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2, Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
    } else {
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        if (tool === "arrow") {
            const angle = Math.atan2(end.y - start.y, end.x - start.x);
            const head = Math.max(12, width * 3);
            ctx.moveTo(end.x, end.y);
            ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
            ctx.moveTo(end.x, end.y);
            ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
        }
    }
    if (fill && (tool === "rect" || tool === "ellipse")) ctx.fill();
    else ctx.stroke();
    ctx.restore();
}
