import { existsSync } from "node:fs";
import type { MemeTypeDir, RemoteMemeItem } from "../types";
import type { CasStore } from "./cas";
import type { MemeDb } from "./db";
import { scanVisualDuplicates } from "./dedup";
import { analyzeMedia } from "./media";

export interface IngestOptions {
  storeRoot: string;
  concurrency: number;
  dhashThreshold: number;
}

export interface IngestReport {
  total: number;
  skippedL1Ref: number;
  downloaded: number;
  dedupL1Sha: number;
  newAssets: number;
  newL2Candidates: number;
  failed: Array<{ remoteId: string; url: string; error: string }>;
}

/**
 * 下载单条远端表情原文件字节流，针对 CDN 瞬断做有限次重试。
 */
async function downloadBuffer(url: string): Promise<Buffer> {
  const maxAttempts = 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const arrBuf = await res.arrayBuffer();
      return Buffer.from(arrBuf);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await Bun.sleep(300 * attempt);
      }
    }
  }
  throw lastErr;
}

/**
 * 统一入库管道：
 * 执行 L1（平台 ID 增量跳过 + SHA-256 强去重）与 L2（真实帧数感知哈希疑似重复扫描），
 * 确保重复执行导出完全幂等。
 */
export async function ingestRemoteMemes(
  db: MemeDb,
  cas: CasStore,
  items: RemoteMemeItem[],
  opts: IngestOptions,
): Promise<IngestReport> {
  const report: IngestReport = {
    total: items.length,
    skippedL1Ref: 0,
    downloaded: 0,
    dedupL1Sha: 0,
    newAssets: 0,
    newL2Candidates: 0,
    failed: [],
  };

  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor++;
      const item = items[idx]!;

      try {
        const existingRef = db.findSourceRef(item.platform, item.uid, item.category, item.remoteId);
        if (existingRef) {
          const asset = db.getAsset(existingRef.assetSha256);
          if (asset) {
            const absPath = cas.toAbsPath(opts.storeRoot, asset.relPath);
            if (existsSync(absPath)) {
              db.upsertSourceRef({
                platform: item.platform,
                uid: item.uid,
                category: item.category,
                memeType: existingRef.memeType,
                remoteId: item.remoteId,
                remoteUrl: item.remoteUrl,
                orderIndex: item.orderIndex,
                assetSha256: asset.canonicalSha256 ?? asset.sha256,
              });
              report.skippedL1Ref++;
              continue;
            }
          }
        }

        const buf = await downloadBuffer(item.remoteUrl);
        report.downloaded++;

        const media = await analyzeMedia(buf);
        const putRes = cas.put(opts.storeRoot, buf, media.ext);
        const memeType: MemeTypeDir = media.isAnimated ? "favorite_animated" : "favorite_static";

        const isNewAsset = db.insertAssetIfAbsent({
          sha256: putRes.sha256,
          ext: media.ext,
          mime: media.mime,
          sizeBytes: buf.length,
          width: media.width,
          height: media.height,
          isAnimated: media.isAnimated ? 1 : 0,
          frameCount: media.frameCount,
          dhashFirst: media.dhashFirst,
          dhashMid: media.dhashMid,
          relPath: putRes.relPath,
        });

        const storedAsset = db.getAsset(putRes.sha256);
        const targetSha = storedAsset?.canonicalSha256 ?? putRes.sha256;

        db.upsertSourceRef({
          platform: item.platform,
          uid: item.uid,
          category: item.category,
          memeType,
          remoteId: item.remoteId,
          remoteUrl: item.remoteUrl,
          orderIndex: item.orderIndex,
          assetSha256: targetSha,
        });

        if (isNewAsset && storedAsset) {
          report.newAssets++;
          const candCount = scanVisualDuplicates(db, storedAsset, opts.dhashThreshold);
          report.newL2Candidates += candCount;
        } else {
          report.dedupL1Sha++;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        report.failed.push({ remoteId: item.remoteId, url: item.remoteUrl, error: msg });
      }
    }
  }

  const workerCount = Math.max(1, Math.min(opts.concurrency, items.length || 1));
  const workers: Array<Promise<void>> = [];
  for (let i = 0; i < workerCount; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  return report;
}
