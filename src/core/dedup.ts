import type { AssetRecord } from "../types";
import type { MemeDb } from "./db";
import { hammingDistance } from "./media";

const DEFAULT_DHASH_THRESHOLD = 6;

/**
 * L2 视觉疑似重复检测器：
 * 在 L1（平台 ID + SHA-256）强去重之外，通过 64-bit 感知哈希发现跨平台转码/压缩导致的视觉重复，
 * 并仅写入待审核队列而不自动删除，避免误杀“同底图不同配文”的表情包。
 */
export function scanVisualDuplicates(
  db: MemeDb,
  target: AssetRecord,
  threshold: number = DEFAULT_DHASH_THRESHOLD,
): number {
  const active = db.listActiveAssets();
  let found = 0;

  for (const other of active) {
    if (other.sha256 === target.sha256) {
      continue;
    }
    if (other.isAnimated !== target.isAnimated) {
      continue;
    }

    const firstDist = hammingDistance(target.dhashFirst, other.dhashFirst);
    if (firstDist > threshold) {
      continue;
    }

    if (target.isAnimated === 1 && target.dhashMid && other.dhashMid) {
      const midDist = hammingDistance(target.dhashMid, other.dhashMid);
      if (midDist > threshold) {
        continue;
      }
      const avgDist = Math.round((firstDist + midDist) / 2);
      const reason = `animated_dhash(first=${firstDist},mid=${midDist})`;
      const added = db.insertDedupCandidate(target.sha256, other.sha256, avgDist, reason);
      if (added) {
        found++;
      }
      continue;
    }

    const reason = `static_dhash(dist=${firstDist})`;
    const added = db.insertDedupCandidate(target.sha256, other.sha256, firstDist, reason);
    if (added) {
      found++;
    }
  }

  return found;
}

/**
 * 比较两份疑似重复资产，优先保留分辨率像素面积更大者，面积相同时保留文件体积更大者。
 */
export function pickLargerAsset(a: AssetRecord, b: AssetRecord): { keep: AssetRecord; drop: AssetRecord; side: "a" | "b" } {
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  if (areaA > areaB) {
    return { keep: a, drop: b, side: "a" };
  }
  if (areaB > areaA) {
    return { keep: b, drop: a, side: "b" };
  }
  if (a.sizeBytes >= b.sizeBytes) {
    return { keep: a, drop: b, side: "a" };
  }
  return { keep: b, drop: a, side: "b" };
}
