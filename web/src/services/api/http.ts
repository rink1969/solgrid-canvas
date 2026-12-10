// daemon v1 HTTP 客户端：统一前缀、clientId、{data,meta} 解包和 {error} 抛出。
const BASE = import.meta.env.VITE_DAEMON_BASE || "/api/v1";

let clientId = "";
export function setDaemonClientId(id: string) {
    clientId = id;
}

export type DaemonApiError = Error & {
    code: string;
    details?: unknown;
    status: number;
};

function withClient(path: string) {
    if (!clientId || path.includes("client=")) return path;
    return `${path}${path.includes("?") ? "&" : "?"}client=${encodeURIComponent(clientId)}`;
}

export function apiUrl(path: string) {
    return `${BASE}${withClient(path)}`;
}

export async function request<T>(path: string, init: { method?: string; body?: string } = {}): Promise<T> {
    const response = await fetch(apiUrl(path), {
        method: init.method,
        body: init.body,
        headers: { "content-type": "application/json" },
    });
    const text = await response.text().catch(() => "");
    let payload: { data?: T; error?: { code?: string; message?: string; details?: unknown } } | null = null;
    try {
        payload = text ? JSON.parse(text) : null;
    } catch {
        /* 非 JSON 错误在下面统一处理 */
    }
    if (!response.ok) {
        const error = new Error(payload?.error?.message || `daemon ${init.method || "GET"} ${path} → ${response.status}`);
        Object.assign(error, {
            name: "DaemonApiError",
            code: payload?.error?.code || `http_${response.status}`,
            details: payload?.error?.details,
            status: response.status,
        });
        throw error;
    }
    return payload?.data as T;
}
