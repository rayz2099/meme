import bplist from "bplist-parser";

const BPLIST_MAGIC = Buffer.from("bplist00", "ascii");

interface ArchiveUid {
  UID: number;
}

function isArchiveUid(val: unknown): val is ArchiveUid {
  return typeof val === "object" && val !== null && "UID" in val && typeof (val as ArchiveUid).UID === "number";
}

/**
 * 递归还原 NSKeyedArchiver 中的 $objects 引用图（支持 NSArray / NSDictionary / 原始标量）。
 */
function resolveObj(objs: unknown[], node: unknown): unknown {
  if (isArchiveUid(node)) {
    const target = objs[node.UID];
    if (target === "$null") {
      return null;
    }
    return resolveObj(objs, target);
  }

  if (Array.isArray(node)) {
    return node.map((item) => resolveObj(objs, item));
  }

  if (typeof node === "object" && node !== null) {
    const rec = node as Record<string, unknown>;
    if (Array.isArray(rec["NS.keys"]) && Array.isArray(rec["NS.objects"])) {
      const keys = rec["NS.keys"] as unknown[];
      const vals = rec["NS.objects"] as unknown[];
      const out: Record<string, unknown> = {};
      for (let i = 0; i < keys.length; i++) {
        const k = String(resolveObj(objs, keys[i]));
        out[k] = resolveObj(objs, vals[i]);
      }
      return out;
    }
    if (Array.isArray(rec["NS.objects"])) {
      const items = rec["NS.objects"] as unknown[];
      return items.map((item) => resolveObj(objs, item));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (k === "$class") {
        continue;
      }
      out[k] = resolveObj(objs, v);
    }
    return out;
  }

  return node;
}

/**
 * 从 MMKV 原始字节块中提取内嵌的 bplist00 并还原为普通 JS 对象（跨平台，不依赖 macOS plutil）。
 */
export function decodeKeyedArchive(raw: Buffer): unknown {
  const idx = raw.indexOf(BPLIST_MAGIC);
  if (idx === -1) {
    throw new Error("未在 MMKV 值中找到 bplist00 魔数头");
  }

  const slice = raw.subarray(idx);
  const parsedList = bplist.parseBuffer(slice) as unknown[];
  const doc = parsedList[0] as Record<string, unknown> | undefined;
  if (!doc || !Array.isArray(doc["$objects"]) || typeof doc["$top"] !== "object" || doc["$top"] === null) {
    throw new Error("bplist00 缺少有效的 NSKeyedArchiver 结构");
  }

  const objs = doc["$objects"] as unknown[];
  const top = doc["$top"] as Record<string, unknown>;
  return resolveObj(objs, top["root"]);
}
