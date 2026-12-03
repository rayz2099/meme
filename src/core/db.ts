import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AssetRecord,
  DedupCandidateRecord,
  DedupStatus,
  MemeCategory,
  MemeTypeDir,
  Platform,
  SourceRefRecord,
} from "../types";

export interface UpsertSourceRefInput {
  platform: Platform;
  uid: string;
  category: MemeCategory;
  memeType: MemeTypeDir;
  remoteId: string;
  remoteUrl: string;
  orderIndex: number;
  assetSha256: string;
}

export interface DashboardItemRow {
  refId: number;
  platform: Platform;
  uid: string;
  category: MemeCategory;
  memeType: MemeTypeDir;
  remoteId: string;
  orderIndex: number;
  sha256: string;
  ext: string;
  mime: string;
  sizeBytes: number;
  width: number;
  height: number;
  isAnimated: number;
  frameCount: number;
}

/**
 * 基于 bun:sqlite 的 Meme 资产库索引层，管理唯一文件资产、平台来源引用及 L2 疑似重复审核队列。
 */
export class MemeDb {
  private readonly db: Database;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath, { create: true });
    this.db.run("PRAGMA journal_mode = WAL;");
    this.db.run("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  /**
   * 初始化多平台统一的资产表、来源引用表与去重候选表。
   */
  private initSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS assets (
        sha256 TEXT PRIMARY KEY,
        ext TEXT NOT NULL,
        mime TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        is_animated INTEGER NOT NULL,
        frame_count INTEGER NOT NULL,
        dhash_first TEXT NOT NULL,
        dhash_mid TEXT,
        rel_path TEXT NOT NULL,
        canonical_sha256 TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS source_refs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        uid TEXT NOT NULL,
        category TEXT NOT NULL,
        meme_type TEXT NOT NULL,
        remote_id TEXT NOT NULL,
        remote_url TEXT NOT NULL,
        order_index INTEGER NOT NULL,
        asset_sha256 TEXT NOT NULL REFERENCES assets(sha256),
        imported_at TEXT NOT NULL,
        UNIQUE(platform, uid, category, remote_id)
      );

      CREATE TABLE IF NOT EXISTS dedup_candidates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sha256_a TEXT NOT NULL REFERENCES assets(sha256),
        sha256_b TEXT NOT NULL REFERENCES assets(sha256),
        distance INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        UNIQUE(sha256_a, sha256_b)
      );

      CREATE INDEX IF NOT EXISTS idx_source_refs_plat_uid ON source_refs(platform, uid, meme_type);
      CREATE INDEX IF NOT EXISTS idx_dedup_status ON dedup_candidates(status);
    `);
  }

  /**
   * 检查某平台账号下的远端表情 ID 是否已入库，实现 L1 增量幂等跳过（避免重复下载）。
   */
  findSourceRef(
    platform: Platform,
    uid: string,
    category: MemeCategory,
    remoteId: string,
  ): SourceRefRecord | null {
    const sql = `
      SELECT id, platform, uid, category, meme_type AS memeType, remote_id AS remoteId,
             remote_url AS remoteUrl, order_index AS orderIndex, asset_sha256 AS assetSha256,
             imported_at AS importedAt
      FROM source_refs
      WHERE platform = ? AND uid = ? AND category = ? AND remote_id = ?
    `;
    const stmt = this.db.query<SourceRefRecord, [string, string, string, string]>(sql);
    return stmt.get(platform, uid, category, remoteId) ?? null;
  }

  /**
   * 写入新资产记录；若相同 SHA-256 已存在则忽略（L1 内容强去重）。
   */
  insertAssetIfAbsent(asset: Omit<AssetRecord, "canonicalSha256" | "createdAt">): boolean {
    const now = new Date().toISOString();
    const sql = `
      INSERT OR IGNORE INTO assets (
        sha256, ext, mime, size_bytes, width, height, is_animated, frame_count,
        dhash_first, dhash_mid, rel_path, canonical_sha256, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    `;
    const res = this.db.run(sql, [
      asset.sha256,
      asset.ext,
      asset.mime,
      asset.sizeBytes,
      asset.width,
      asset.height,
      asset.isAnimated,
      asset.frameCount,
      asset.dhashFirst,
      asset.dhashMid,
      asset.relPath,
      now,
    ]);
    return res.changes > 0;
  }

  /**
   * 记录平台账号与底层资产的引用映射，支持更新收藏排序。
   */
  upsertSourceRef(input: UpsertSourceRefInput): void {
    const now = new Date().toISOString();
    const sql = `
      INSERT INTO source_refs (
        platform, uid, category, meme_type, remote_id, remote_url,
        order_index, asset_sha256, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(platform, uid, category, remote_id)
      DO UPDATE SET order_index = excluded.order_index,
                    meme_type = excluded.meme_type,
                    remote_url = excluded.remote_url,
                    asset_sha256 = excluded.asset_sha256
    `;
    this.db.run(sql, [
      input.platform,
      input.uid,
      input.category,
      input.memeType,
      input.remoteId,
      input.remoteUrl,
      input.orderIndex,
      input.assetSha256,
      now,
    ]);
  }

  /**
   * 查询所有未合并的主资产，供 L2 视觉感知哈希比对使用。
   */
  listActiveAssets(): AssetRecord[] {
    const sql = `
      SELECT sha256, ext, mime, size_bytes AS sizeBytes, width, height,
             is_animated AS isAnimated, frame_count AS frameCount,
             dhash_first AS dhashFirst, dhash_mid AS dhashMid,
             rel_path AS relPath, canonical_sha256 AS canonicalSha256,
             created_at AS createdAt
      FROM assets
      WHERE canonical_sha256 IS NULL
    `;
    return this.db.query<AssetRecord, []>(sql).all();
  }

  /**
   * 根据 SHA-256 查询单条资产，自动追踪到最终合并主版本（canonical）。
   */
  getAsset(sha256: string): AssetRecord | null {
    const sql = `
      SELECT sha256, ext, mime, size_bytes AS sizeBytes, width, height,
             is_animated AS isAnimated, frame_count AS frameCount,
             dhash_first AS dhashFirst, dhash_mid AS dhashMid,
             rel_path AS relPath, canonical_sha256 AS canonicalSha256,
             created_at AS createdAt
      FROM assets
      WHERE sha256 = ?
    `;
    return this.db.query<AssetRecord, [string]>(sql).get(sha256) ?? null;
  }

  /**
   * 写入一条 L2 疑似重复候选对（固定按字典序排列 pair，保证无序对唯一）。
   */
  insertDedupCandidate(shaA: string, shaB: string, distance: number, reason: string): boolean {
    const first = shaA < shaB ? shaA : shaB;
    const second = shaA < shaB ? shaB : shaA;
    const now = new Date().toISOString();
    const sql = `
      INSERT OR IGNORE INTO dedup_candidates (
        sha256_a, sha256_b, distance, status, reason, created_at, resolved_at
      ) VALUES (?, ?, ?, 'pending', ?, ?, NULL)
    `;
    const res = this.db.run(sql, [first, second, distance, reason, now]);
    return res.changes > 0;
  }

  /**
   * 按状态查询 L2 疑似重复队列。
   */
  listDedupCandidates(status: DedupStatus): DedupCandidateRecord[] {
    const sql = `
      SELECT id, sha256_a AS sha256A, sha256_b AS sha256B,
             distance, status, reason, created_at AS createdAt, resolved_at AS resolvedAt
      FROM dedup_candidates
      WHERE status = ?
      ORDER BY distance ASC, id ASC
    `;
    return this.db.query<DedupCandidateRecord, [string]>(sql).all(status);
  }

  /**
   * 人工确认合并重复资产：将淘汰资产指向保留资产，并同步重定向所有平台引用。
   */
  mergeAssets(candidateId: number, keepSha: string, dropSha: string): void {
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db.run("UPDATE assets SET canonical_sha256 = ? WHERE sha256 = ?", [keepSha, dropSha]);
      this.db.run("UPDATE source_refs SET asset_sha256 = ? WHERE asset_sha256 = ?", [keepSha, dropSha]);
      this.db.run(
        "UPDATE dedup_candidates SET status = 'merged', resolved_at = ? WHERE id = ?",
        [now, candidateId],
      );
    });
    tx();
  }

  /**
   * 人工确认非重复（例如同底图不同配文），标记忽略不再提醒。
   */
  ignoreDedupCandidate(candidateId: number): void {
    const now = new Date().toISOString();
    this.db.run(
      "UPDATE dedup_candidates SET status = 'ignored', resolved_at = ? WHERE id = ?",
      [now, candidateId],
    );
  }

  /**
   * 查询所有平台引用及其关联的最终主资产，用于物化 library/<platform>/<uid>/<type>/ 硬链接视图。
   */
  listAllSourceRefs(): SourceRefRecord[] {
    const sql = `
      SELECT id, platform, uid, category, meme_type AS memeType, remote_id AS remoteId,
             remote_url AS remoteUrl, order_index AS orderIndex, asset_sha256 AS assetSha256,
             imported_at AS importedAt
      FROM source_refs
      ORDER BY platform ASC, uid ASC, meme_type ASC, order_index ASC
    `;
    return this.db.query<SourceRefRecord, []>(sql).all();
  }

  /**
   * 按小红书/平台原始收藏顺序（order_index ASC）返回 Dashboard 展示列表，自动解析到合并后的主资产。
   */
  listDashboardItems(): DashboardItemRow[] {
    const sql = `
      SELECT r.id AS refId, r.platform, r.uid, r.category, r.meme_type AS memeType,
             r.remote_id AS remoteId, r.order_index AS orderIndex,
             a.sha256, a.ext, a.mime, a.size_bytes AS sizeBytes,
             a.width, a.height, a.is_animated AS isAnimated, a.frame_count AS frameCount
      FROM source_refs r
      JOIN assets raw_a ON raw_a.sha256 = r.asset_sha256
      JOIN assets a ON a.sha256 = COALESCE(raw_a.canonical_sha256, raw_a.sha256)
      ORDER BY r.platform ASC, r.uid ASC, r.order_index ASC
    `;
    return this.db.query<DashboardItemRow, []>(sql).all();
  }

  /**
   * 统计当前库内资产、引用和待审核重复对数量。
   */
  getStats(): { assets: number; refs: number; pendingDedup: number } {
    const aRow = this.db.query<{ c: number }, []>("SELECT COUNT(*) AS c FROM assets WHERE canonical_sha256 IS NULL").get();
    const rRow = this.db.query<{ c: number }, []>("SELECT COUNT(*) AS c FROM source_refs").get();
    const dRow = this.db.query<{ c: number }, []>("SELECT COUNT(*) AS c FROM dedup_candidates WHERE status = 'pending'").get();
    return {
      assets: aRow?.c ?? 0,
      refs: rRow?.c ?? 0,
      pendingDedup: dRow?.c ?? 0,
    };
  }

  close(): void {
    this.db.close();
  }
}
