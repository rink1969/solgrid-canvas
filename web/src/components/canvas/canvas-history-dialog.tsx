import { useCallback, useEffect, useState } from "react";
import { App, Button, Empty, Input, Modal, Spin } from "antd";
import { RotateCcw, Save, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { daemonApi, type SnapshotEntry } from "@/services/api/daemon";

// 版本历史：自动快照（每 5 分钟 / 20 次写入）与手动快照，可回滚
export function CanvasHistoryDialog({ projectId, open, onClose }: { projectId: string; open: boolean; onClose: () => void }) {
    const { message, modal } = App.useApp();
    const { t } = useTranslation();
    const [snapshots, setSnapshots] = useState<SnapshotEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [name, setName] = useState("");
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setSnapshots(await daemonApi.listSnapshots(projectId));
        } catch {
            message.error(t("canvas.history.loadFailed"));
        } finally {
            setLoading(false);
        }
    }, [message, projectId, t]);

    useEffect(() => {
        if (!open) return;
        setSnapshots([]);
        void load();
    }, [load, open]);

    const create = async () => {
        setSaving(true);
        try {
            await daemonApi.createSnapshot(projectId, name.trim());
            setName("");
            message.success(t("canvas.history.saved"));
            await load();
        } catch {
            message.error(t("canvas.history.saveFailed"));
        } finally {
            setSaving(false);
        }
    };

    const restore = (snapshot: SnapshotEntry) => {
        modal.confirm({
            title: t("canvas.history.restoreTitle"),
            content: t("canvas.history.restoreDescription", { time: new Date(snapshot.createdAt).toLocaleString(), rev: snapshot.rev }),
            okText: t("canvas.history.restore"),
            cancelText: t("common.cancel"),
            onOk: async () => {
                try {
                    await daemonApi.restoreSnapshot(projectId, snapshot.id);
                    message.success(t("canvas.history.restored"));
                    window.location.reload();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : t("canvas.history.restoreFailed"));
                }
            },
        });
    };

    const remove = (snapshot: SnapshotEntry) => {
        modal.confirm({
            title: t("canvas.history.deleteTitle"),
            content: t("canvas.history.deleteDescription"),
            okText: t("common.delete"),
            okButtonProps: { danger: true },
            cancelText: t("common.cancel"),
            onOk: async () => {
                try {
                    await daemonApi.deleteSnapshot(projectId, snapshot.id);
                    await load();
                } catch {
                    message.error(t("canvas.history.deleteFailed"));
                }
            },
        });
    };

    const reasonLabel = (reason: string) => t(`canvas.history.reasons.${reason}`, { defaultValue: reason });

    return (
        <Modal title={t("canvas.history.title")} open={open} onCancel={onClose} footer={null} width={640} destroyOnHidden>
            <div className="mb-2 flex items-center gap-2">
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("canvas.history.namePlaceholder")} maxLength={60} onPressEnter={() => void create()} />
                <Button type="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void create()}>
                    {t("canvas.history.save")}
                </Button>
            </div>
            <p className="mb-4 text-xs text-stone-500">{t("canvas.history.hint")}</p>
            {loading ? (
                <div className="flex justify-center py-8">
                    <Spin />
                </div>
            ) : snapshots.length ? (
                <div className="flex max-h-[420px] flex-col gap-1 overflow-y-auto">
                    {snapshots.map((snapshot) => (
                        <div key={snapshot.id} className="flex items-center justify-between gap-3 rounded-lg border border-stone-200 px-3 py-2 dark:border-stone-800">
                            <div className="min-w-0">
                                <p className="truncate text-sm">
                                    {snapshot.name || reasonLabel(snapshot.reason)}
                                    <span className="ml-2 text-xs text-stone-400">rev {snapshot.rev}</span>
                                </p>
                                <p className="text-xs text-stone-500">
                                    {new Date(snapshot.createdAt).toLocaleString()} · {reasonLabel(snapshot.reason)}
                                </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <Button size="small" icon={<RotateCcw className="size-3.5" />} onClick={() => restore(snapshot)}>
                                    {t("canvas.history.restore")}
                                </Button>
                                <Button size="small" danger icon={<Trash2 className="size-3.5" />} onClick={() => remove(snapshot)}>
                                    {t("common.delete")}
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <Empty description={t("canvas.history.empty")} />
            )}
        </Modal>
    );
}
