// 产物布点：Agent 只声明"放什么"，坐标由这里算。
// 规则：图片类排成一列、文本类排成一列；从锚点右侧起排；与已有节点冲突时整体下移。
const COLUMNS = {
    image: { width: 320, gapX: 80, order: 0 },
    video: { width: 320, gapX: 80, order: 0 },
    audio: { width: 320, gapX: 80, order: 0 },
    text: { width: 360, gapX: 80, order: 1 },
};

const ROW_GAP = 48;
const ANCHOR_GAP = 120;
const MARGIN = 24;

function overlaps(a, b) {
    return a.x < b.x + b.width + MARGIN && a.x + a.width + MARGIN > b.x && a.y < b.y + b.height + MARGIN && a.y + a.height + MARGIN > b.y;
}

function defaultHeight(kind, item) {
    if (item.height) return Math.max(80, Math.round(item.height));
    if (kind === "text") {
        const chars = String(item.text || "").length;
        return Math.max(160, Math.min(520, 120 + Math.ceil(chars / 24) * 22));
    }
    if (item.width && item.height) return Math.round((item.height / item.width) * COLUMNS[kind === "video" || kind === "audio" ? "video" : "image"].width);
    return 320;
}

/**
 * @param {{anchor: {position:{x:number,y:number}, width:number, height:number}, items: Array<{kind:string, role?:string, width?:number, height?:number, text?:string}>, nodes: Array<{id:string, position:{x:number,y:number}, width:number, height:number}>}} input
 * @returns {Array<{index:number, x:number, y:number, width:number, height:number}>}
 */
export function layoutArtifacts({ anchor, items, nodes = [], layout = "auto", gap = ROW_GAP }) {
    const columns = new Map();
    const placements = [];
    const occupied = nodes.map((node) => ({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }));
    const itemBox = (item) => {
        const kind = COLUMNS[item.kind] ? item.kind : "text";
        const column = COLUMNS[kind];
        let width = item.width ? Math.max(120, Math.round(item.width)) : column.width;
        if (width > 640) width = 640;
        return { kind, width, height: defaultHeight(kind, item) };
    };
    const placeMode = (mode) => {
        const startX = anchor.position.x + anchor.width + ANCHOR_GAP;
        let cursorX = startX;
        let cursorY = anchor.position.y;
        let rowHeight = 0;
        const columnsCount = mode === "grid" ? 3 : 1;
        items.forEach((item, index) => {
            const box = itemBox(item);
            if (mode === "row") {
                placements.push({ index, x: cursorX, y: cursorY, width: box.width, height: box.height });
                cursorX += box.width + gap;
                return;
            }
            if (mode === "grid") {
                const column = index % columnsCount;
                const row = Math.floor(index / columnsCount);
                const x = startX + column * (box.width + gap);
                const y = anchor.position.y + row * (box.height + gap);
                placements.push({ index, x, y, width: box.width, height: box.height });
                return;
            }
            // column
            placements.push({ index, x: cursorX, y: cursorY, width: box.width, height: box.height });
            cursorY += box.height + gap;
        });
        return placements;
    };
    if (layout === "row" || layout === "column" || layout === "grid") return placeMode(layout);

    const baseY = anchor.position.y;
    let columnX = anchor.position.x + anchor.width + ANCHOR_GAP;

    for (const [index, item] of items.entries()) {
        const kind = COLUMNS[item.kind] ? item.kind : "text";
        const column = COLUMNS[kind];
        if (!columns.has(column.order)) columns.set(column.order, { x: columnX, cursorY: baseY, width: column.width });
        const slot = columns.get(column.order);
        let width = item.width ? Math.max(120, Math.round(item.width)) : column.width;
        if (width > 640) width = 640;
        const height = defaultHeight(kind, item);

        let placed = null;
        for (let attempt = 0; attempt < 60; attempt++) {
            const candidate = { x: slot.x, y: slot.cursorY, width, height };
            const hit = occupied.find((box) => overlaps(candidate, box));
            if (!hit) {
                placed = candidate;
                break;
            }
            slot.cursorY = hit.y + hit.height + ROW_GAP;
        }
        if (!placed) placed = { x: slot.x, y: slot.cursorY, width, height };

        occupied.push(placed);
        slot.cursorY = placed.y + height + ROW_GAP;
        placements.push({ index, ...placed });
        columnX = slot.x;
        if (column.order === 0) columns.set(1, { x: slot.x + column.width + column.gapX, cursorY: baseY, width: COLUMNS.text.width });
    }

    return placements;
}

/** 估算一组节点的包围盒，供"打组"或后续布局复用 */
export function boundsOf(nodes) {
    if (!nodes.length) return null;
    const left = Math.min(...nodes.map((node) => node.position.x));
    const top = Math.min(...nodes.map((node) => node.position.y));
    const right = Math.max(...nodes.map((node) => node.position.x + node.width));
    const bottom = Math.max(...nodes.map((node) => node.position.y + node.height));
    return { x: left, y: top, width: right - left, height: bottom - top };
}

/** 布局校验：返回可定位的问题列表（六类） */
export function validateLayout(project) {
    const nodes = project?.nodes || [];
    const issues = [];
    const groups = nodes.filter((node) => node.type === "group");
    const groupById = new Map(groups.map((node) => [node.id, node]));

    const nonInteger = nodes.filter((node) => [node.position?.x, node.position?.y, node.width, node.height].some((value) => !Number.isInteger(value)));
    if (nonInteger.length) issues.push({ type: "non_integer", nodeIds: nonInteger.map((node) => node.id), message: `${nonInteger.length} 个节点的几何不是整数` });

    const badAspect = nodes.filter((node) => {
        if (node.type !== "image" && node.type !== "video") return false;
        const width = Number(node.metadata?.naturalWidth);
        const height = Number(node.metadata?.naturalHeight);
        if (!width || !height || !node.width || !node.height) return false;
        return Math.abs(node.width / node.height / (width / height) - 1) > 0.02;
    });
    if (badAspect.length) issues.push({ type: "aspect_mismatch", nodeIds: badAspect.map((node) => node.id), message: `${badAspect.length} 个图片/视频节点的宽高比与产物不一致` });

    const outside = [];
    const orphan = [];
    for (const node of nodes) {
        const groupId = node.metadata?.groupId;
        if (!groupId || node.type === "group") continue;
        const group = groupById.get(groupId);
        if (!group) {
            orphan.push(node.id);
            continue;
        }
        const tolerance = 1;
        if (node.position.x < group.position.x - tolerance || node.position.y < group.position.y - tolerance || node.position.x + node.width > group.position.x + group.width + tolerance || node.position.y + node.height > group.position.y + group.height + tolerance) {
            outside.push(node.id);
        }
    }
    if (outside.length) issues.push({ type: "member_out_of_group", nodeIds: outside, message: `${outside.length} 个成员超出所属组框` });
    if (orphan.length) issues.push({ type: "missing_group", nodeIds: orphan, message: `${orphan.length} 个节点的 groupId 指向不存在的组` });

    const overlapArea = (a, b) => Math.max(0, Math.min(a.position.x + a.width, b.position.x + b.width) - Math.max(a.position.x, b.position.x)) * Math.max(0, Math.min(a.position.y + a.height, b.position.y + b.height) - Math.max(a.position.y, b.position.y));
    const overlappingGroups = [];
    for (let i = 0; i < groups.length; i += 1) {
        for (let j = i + 1; j < groups.length; j += 1) {
            if (overlapArea(groups[i], groups[j]) > 4) overlappingGroups.push([groups[i].id, groups[j].id]);
        }
    }
    if (overlappingGroups.length) issues.push({ type: "group_overlap", nodeIds: overlappingGroups.flat(), message: `${overlappingGroups.length} 组组框互相重叠` });

    const covering = new Set();
    for (const group of groups) {
        for (const node of nodes) {
            if (node.type === "group" || node.type === "zone" || node.metadata?.groupId === group.id) continue;
            if (overlapArea(group, node) > 8) covering.add(node.id);
        }
    }
    if (covering.size) issues.push({ type: "group_covers_non_member", nodeIds: [...covering], message: `${covering.size} 个非成员节点与组框重叠` });

    return {
        total: nodes.length,
        groups: groups.length,
        issues,
        ok: issues.length === 0,
    };
}
