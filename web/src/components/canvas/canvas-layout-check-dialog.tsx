import { useCallback, useEffect, useState } from "react";
import { App, Button, Empty, Modal, Spin } from "antd";
import { CheckCircle2, RefreshCw, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { daemonApi, type AssetIntegrity, type LayoutCheckResult } from "@/services/api/daemon";

// 布局检查：daemon 与 MCP 共用同一套规则，这里只做展示与定位
export function CanvasLayoutCheckDialog({ projectId, open, onClose, onFocusNodes }: { projectId: string; open: boolean; onClose: () => void; onFocusNodes: (nodeIds: string[]) => void }) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const [result, setResult] = useState<LayoutCheckResult | null>(null);
    const [assets, setAssets] = useState<AssetIntegrity | null>(null);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [layout, integrity] = await Promise.all([daemonApi.getLayoutCheck(projectId), daemonApi.getAssetIntegrity(projectId)]);
            setResult(layout);
            setAssets(integrity);
        } catch {
            message.error(t("canvas.layoutCheck.loadFailed"));
        } finally {
            setLoading(false);
        }
    }, [message, projectId, t]);

    useEffect(() => {
        if (!open) return;
        setResult(null);
        setAssets(null);
        void load();
    }, [load, open]);

    return (
        <Modal
            title={t("canvas.layoutCheck.title")}
            open={open}
            onCancel={onClose}
            width={640}
            footer={
                <Button icon={<RefreshCw className="size-4" />} loading={loading} onClick={() => void load()}>
                    {t("canvas.layoutCheck.rerun")}
                </Button>
            }
        >
            {loading && !result ? (
                <div className="flex justify-center py-8">
                    <Spin />
                </div>
            ) : !result ? (
                <Empty />
            ) : (
                <div className="space-y-3">
                    {assets ? (
                        <div className="rounded-lg border border-stone-200 px-3 py-2 text-xs dark:border-stone-800">
                            <p className="mb-1 text-sm">{t("canvas.layoutCheck.assets.title")}</p>
                            <p className="text-stone-500">
                                {t("canvas.layoutCheck.assets.summary", { total: assets.total })} · {t("canvas.layoutCheck.assets.missing", { count: assets.missing.length })} · {t("canvas.layoutCheck.assets.orphans", { count: assets.orphans.length })}
                            </p>
                            {assets.missing.length ? <p className="mt-1 text-amber-600">{t("canvas.layoutCheck.assets.missingList", { list: assets.missing.slice(0, 5).join(", ") })}</p> : null}
                        </div>
                    ) : null}
                    <div className="flex items-center justify-between text-xs text-stone-500">
                        <span>{t("canvas.layoutCheck.summary", { total: result.total, groups: result.groups })}</span>
                        <span>{result.ok ? t("canvas.layoutCheck.ok") : t("canvas.layoutCheck.issueCount", { count: result.issues.length })}</span>
                    </div>
                    {result.ok ? (
                        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <CheckCircle2 className="size-4" />
                            {t("canvas.layoutCheck.okDescription")}
                        </div>
                    ) : (
                        <div className="flex max-h-[420px] flex-col gap-1 overflow-y-auto">
                            {result.issues.map((issue, index) => (
                                <button
                                    key={`${issue.type}-${index}`}
                                    type="button"
                                    onClick={() => onFocusNodes(issue.nodeIds.slice(0, 200))}
                                    className="flex items-start gap-2 rounded-lg border border-stone-200 px-3 py-2 text-left transition hover:bg-black/5 dark:border-stone-800 dark:hover:bg-white/10"
                                >
                                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm">{t(`canvas.layoutCheck.types.${issue.type}`, { defaultValue: issue.type })}</span>
                                        <span className="block text-xs text-stone-500">{issue.message}</span>
                                    </span>
                                    <span className="shrink-0 text-xs text-stone-400">{t("canvas.layoutCheck.locate", { count: issue.nodeIds.length })}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
}
