import { useEffect, useState } from "react";

// 读取视频素材的真实分辨率；只加载 metadata，不触发完整播放。
export function useVideoNaturalSize(src: string | undefined, enabled = true) {
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
        if (!enabled || !src) {
            setSize(null);
            return;
        }
        let cancelled = false;
        setSize(null);
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () => {
            if (cancelled || !video.videoWidth || !video.videoHeight) return;
            setSize({ width: video.videoWidth, height: video.videoHeight });
        };
        video.onerror = () => {
            if (!cancelled) setSize(null);
        };
        video.src = src;
        return () => {
            cancelled = true;
            video.removeAttribute("src");
            video.load();
        };
    }, [enabled, src]);

    return size;
}
