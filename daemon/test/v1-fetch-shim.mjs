// 测试专用：让旧冒烟脚本继续按“旧路径 + 解包后的 JSON”工作，
// 实际请求仍走 /api/v1，由服务端返回 {data}/{error} 包层。
const PATH_ALIASES = [
    ["/api/tools/catalog", "/api/v1/catalog"],
    ["/api/tools/detail", "/api/v1/tools/inspect"],
    ["/api/projects/:id/layout-check", "/api/v1/projects/:id/diagnostics/layout"],
    ["/api/projects/:id/assets/integrity", "/api/v1/projects/:id/diagnostics/assets"],
];

export function installV1FetchShim(base) {
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
        let url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        let next = url;
        if (next.startsWith(`${base}/api/`)) next = `${base}/api/v1${next.slice(`${base}/api`.length)}`;
        next = next
            .replace("/api/tools/catalog", "/api/v1/catalog")
            .replace("/api/tools/detail", "/api/v1/tools/inspect")
            .replace("/api/v1/tools/catalog", "/api/v1/catalog")
            .replace("/api/v1/tools/detail", "/api/v1/tools/inspect")
            .replace(/\/api\/v1\/projects\/([^/]+)\/layout-check/, "/api/v1/projects/$1/diagnostics/layout")
            .replace(/\/api\/v1\/projects\/([^/]+)\/assets\/integrity/, "/api/v1/projects/$1/diagnostics/assets")
            .replace(/\/api\/v1\/projects\/([^/]+)\/agent\/conversations\/([^/]+)\/prompt/, "/api/v1/projects/$1/agent/conversations/$2/messages");
        const response = await nativeFetch(next, init);
        const contentType = response.headers.get("content-type") || "";
        if (!next.includes("/api/v1/") || !contentType.includes("application/json")) return response;
        const payload = await response.clone().json().catch(() => null);
        return new Response(JSON.stringify(payload?.data ?? payload), {
            status: response.status,
            headers: response.headers,
        });
    };
    return () => {
        globalThis.fetch = nativeFetch;
    };
}
