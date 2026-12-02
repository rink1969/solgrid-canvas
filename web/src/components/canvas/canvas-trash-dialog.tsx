import { useCallback, useEffect, useState } from "react";
import { App, Button, Empty, Modal, Spin } from "antd";
import { RotateCcw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { daemonApi, type TrashEntry } from "@/services/api/daemon";

// 项目回收站：删除的画布会整目录移到 ~/.solgrid-canvas/trash/，可恢复或彻底删除
export function CanvasTrashDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { message, modal } = App.useApp();
    const { t } = useTranslation();
    const [entries, setEntries] = useState<TrashEntry[]>([]);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setEntries(await daemonApi.listTrash());
        } catch {
            message.error(t("canvas.trash.loadFailed"));
        } finally {
            setLoading(false);
        }
    }, [message, t]);

    useEffect(() => {
        if (!open) return;
        void load();
    }, [load, open]);

    const restore = (entry: TrashEntry) => {
        modal.confirm({
            title: t("canvas.trash.restoreTitle", { title: entry.title }),
            content: t("canvas.trash.restoreDescription"),
            okText: t("canvas.trash.restore"),
            cancelText: t("common.cancel"),
            onOk: async () => {
                try {
                    await daemonApi.restoreTrash(entry.trashId);
                    message.success(t("canvas.trash.restored", { title: entry.title }));
                    window.location.reload();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : t("canvas.trash.restoreFailed"));
                }
            },
        });
    };

    const remove = (entry: TrashEntry) => {
        modal.confirm({
            title: t("canvas.trash.deleteTitle", { title: entry.title }),
            content: t("canvas.trash.deleteDescription"),
            okText: t("canvas.trash.deleteForever"),
            okButtonProps: { danger: true },
            cancelText: t("common.cancel"),
            onOk: async () => {
                try {
                    await daemonApi.deleteTrash(entry.trashId);
                    message.success(t("canvas.trash.deleted", { title: entry.title }));
                    await load();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : t("canvas.trash.deleteFailed"));
                }
            },
        });
    };

    return (
        <Modal title={t("canvas.trash.title")} open={open} onCancel={onClose} footer={null} width={640} destroyOnHidden>
            <p className="mb-4 text-xs text-stone-500">{t("canvas.trash.description")}</p>
            {loading ? (
                <div className="flex justify-center py-8">
                    <Spin />
                </div>
            ) : entries.length ? (
                <div className="flex max-h-[420px] flex-col gap-1 overflow-y-auto">
                    {entries.map((entry) => (
                        <div key={entry.trashId} className="flex items-center justify-between gap-3 rounded-lg border border-stone-200 px-3 py-2 dark:border-stone-800">
                            <div className="min-w-0">
                                <p className="truncate text-sm">{entry.title || entry.projectId}</p>
                                <p className="text-xs text-stone-500">{t("canvas.trash.deletedAt", { time: new Date(entry.deletedAt).toLocaleString() })}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <Button size="small" icon={<RotateCcw className="size-3.5" />} onClick={() => restore(entry)}>
                                    {t("canvas.trash.restore")}
                                </Button>
                                <Button size="small" danger icon={<Trash2 className="size-3.5" />} onClick={() => remove(entry)}>
                                    {t("canvas.trash.deleteForever")}
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <Empty description={t("canvas.trash.empty")} />
            )}
        </Modal>
    );
}
