export type DaemonSettings = {
    agentAutoApprove: boolean;
};

import { request } from "@/services/api/http";

export async function getDaemonSettings(): Promise<DaemonSettings> {
    const data = await request<{ settings: DaemonSettings }>("/settings");
    return data.settings;
}

export async function updateDaemonSettings(patch: Partial<DaemonSettings>): Promise<DaemonSettings> {
    const data = await request<{ settings: DaemonSettings }>("/settings", { method: "PUT", body: JSON.stringify(patch) });
    return data.settings;
}
