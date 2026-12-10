// 视频片段重生成：裁剪 + 生成 + 拼接都在 daemon 完成
export type VideoEditJob = {
    id: string;
    projectId: string;
    mode: "flf" | "videoedit";
    status: "queued" | "running" | "completed" | "failed" | "cancelled";
    stage: string;
    error?: string;
    resultNodeId?: string;
    resultStorageKey?: string;
};

import { request } from "@/services/api/http";

export function createVideoEdit(input: { projectId: string; sourceNodeId: string; start: number; end: number; prompt: string; mode: "flf" | "videoedit"; resolution: "720P" | "1080P"; replace?: boolean }) {
    return request<{ job: VideoEditJob }>("/video-edits", { method: "POST", body: JSON.stringify(input) }).then((data) => data.job);
}

export function getVideoEdit(id: string) {
    return request<{ job: VideoEditJob }>(`/video-edits/${id}`).then((data) => data.job);
}

export function cancelVideoEdit(id: string) {
    return request<{ ok: boolean }>(`/video-edits/${id}/cancel`, { method: "POST" });
}
