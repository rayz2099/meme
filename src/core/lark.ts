import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AssetRecord } from "../types";
import type { CasStore } from "./cas";
import type { MemeDb } from "./db";
import { convertAnimatedToGif, convertToPng } from "./media";

export const DEFAULT_LARK_BATCH_SIZE = 50;
export const LARK_IMPORT_DIR = "import_lark";

const LARK_DIRECT_EXTS = new Set(["jpg", "png", "gif"]);
const LARK_STATIC_EXTS = new Set(["heif", "avif", "webp", "bmp"]);
const LARK_ANIM_EXTS = new Set(["webp", "avif"]);

export interface LarkOptions {
  enabled: boolean;
  batchSize: number;
}

export interface LarkBatchInfo {
  name: string;
  count: number;
}

export interface LarkReport {
  outputDir: string;
  batchSize: number;
  totalAssets: number;
  batchCount: number;
  linkedDirect: number;
  transcodedPng: number;
  transcodedGif: number;
  batches: LarkBatchInfo[];
}

interface LarkTask {
  globalIdx: number;
  batchName: string;
  asset: AssetRecord;
}

/**
 * 收集全库去重后的规范主资产（保留平台原始收藏顺序），避免跨账号/跨平台重复导入飞书。
 */
function collectUniqueAssets(db: MemeDb): AssetRecord[] {
  const rows = db.listDashboardItems();
  const seen = new Set<string>();
  const assets: AssetRecord[] = [];

  for (const row of rows) {
    if (seen.has(row.sha256)) {
      continue;
    }
    seen.add(row.sha256);

    const asset = db.getAsset(row.sha256);
    if (!asset) {
      throw new Error(`索引引用指向缺失资产: ${row.sha256}`);
    }
    assets.push(asset);
  }
  return assets;
}

/**
 * 确定资产在飞书分包目录中的目标扩展名（不兼容格式需转码为 PNG 或 GIF）。
 */
function resolveLarkExt(asset: AssetRecord): string {
  if (LARK_DIRECT_EXTS.has(asset.ext)) {
    return asset.ext;
  }
  if (asset.isAnimated === 1) {
    if (!LARK_ANIM_EXTS.has(asset.ext)) {
      throw new Error(`暂不支持将动图 ${asset.ext} 转为飞书兼容格式: ${asset.sha256}`);
    }
    return "gif";
  }
  if (!LARK_STATIC_EXTS.has(asset.ext)) {
    throw new Error(`暂不支持将静图 ${asset.ext} 转为飞书兼容格式: ${asset.sha256}`);
  }
  return "png";
}

/**
 * 将单条资产写入目标分包目录：原生兼容格式走硬链接零拷贝，非兼容格式按动静属性转码输出。
 */
async function exportOneForLark(
  cas: CasStore,
  storeRoot: string,
  outDir: string,
  task: LarkTask,
): Promise<"linked" | "png" | "gif"> {
  const { asset, globalIdx, batchName } = task;
  const srcAbs = cas.toAbsPath(storeRoot, asset.relPath);
  if (!existsSync(srcAbs)) {
    throw new Error(`CAS 真源文件缺失: ${srcAbs}`);
  }

  const outExt = resolveLarkExt(asset);
  const seq = String(globalIdx + 1).padStart(4, "0");
  const shortSha = asset.sha256.slice(0, 8);
  const dstAbs = join(outDir, batchName, `${seq}_${shortSha}.${outExt}`);

  if (LARK_DIRECT_EXTS.has(asset.ext)) {
    linkSync(srcAbs, dstAbs);
    return "linked";
  }

  const buf = readFileSync(srcAbs);
  if (outExt === "gif") {
    const gifBuf = await convertAnimatedToGif(buf);
    writeFileSync(dstAbs, gifBuf);
    return "gif";
  }

  const pngBuf = await convertToPng(buf, asset.ext);
  writeFileSync(dstAbs, pngBuf);
  return "png";
}

/**
 * 生成飞书批量导入专用的分包目录（library/import_lark/batch_XX/），
 * 按单批上限切分并自动转换不兼容格式（HEIF/WebP -> PNG/GIF），与源平台视图目录互不干扰。
 */
export async function materializeLarkBatches(
  db: MemeDb,
  cas: CasStore,
  storeRoot: string,
  libRoot: string,
  batchSize: number = DEFAULT_LARK_BATCH_SIZE,
): Promise<LarkReport> {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`--lark-batch-size 必须是大于等于 1 的整数，当前值: ${batchSize}`);
  }

  const outDir = join(libRoot, LARK_IMPORT_DIR);
  if (existsSync(outDir)) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });

  const assets = collectUniqueAssets(db);
  const batchCount = assets.length === 0 ? 0 : Math.ceil(assets.length / batchSize);
  const padLen = Math.max(2, String(batchCount).length);

  const batches: LarkBatchInfo[] = [];
  const tasks: LarkTask[] = [];

  for (let b = 0; b < batchCount; b++) {
    const start = b * batchSize;
    const end = Math.min(start + batchSize, assets.length);
    const batchName = `batch_${String(b + 1).padStart(padLen, "0")}`;
    mkdirSync(join(outDir, batchName), { recursive: true });
    batches.push({ name: batchName, count: end - start });

    for (let idx = start; idx < end; idx++) {
      tasks.push({
        globalIdx: idx,
        batchName,
        asset: assets[idx]!,
      });
    }
  }

  let linkedDirect = 0;
  let transcodedPng = 0;
  let transcodedGif = 0;
  let cursor = 0;
  const workerLimit = Math.max(1, Math.min(4, tasks.length || 1));

  async function runWorker(): Promise<void> {
    while (cursor < tasks.length) {
      const idx = cursor;
      cursor++;
      const mode = await exportOneForLark(cas, storeRoot, outDir, tasks[idx]!);
      if (mode === "linked") {
        linkedDirect++;
      } else if (mode === "png") {
        transcodedPng++;
      } else {
        transcodedGif++;
      }
    }
  }

  const workers: Array<Promise<void>> = [];
  for (let i = 0; i < workerLimit; i++) {
    workers.push(runWorker());
  }
  await Promise.all(workers);

  return {
    outputDir: outDir,
    batchSize,
    totalAssets: assets.length,
    batchCount,
    linkedDirect,
    transcodedPng,
    transcodedGif,
    batches,
  };
}
