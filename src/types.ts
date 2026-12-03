/**
 * 统一跨平台 Meme 资产库领域类型定义。
 * 通过平台无关的核心模型解耦数据源（小红书/微信/飞书）与底层 CAS 存储、去重及视图物化。
 */

export type Platform = "xhs" | "wechat" | "feishu";

export type MemeCategory = "favorite";

export type MemeTypeDir = "favorite_animated" | "favorite_static";

export type DedupStatus = "pending" | "merged" | "ignored";

/**
 * 平台适配器解析出的单条远端表情元数据。
 */
export interface RemoteMemeItem {
  platform: Platform;
  uid: string;
  category: MemeCategory;
  remoteId: string;
  remoteUrl: string;
  orderIndex: number;
  hintAnimated: boolean;
  hintWidth: number;
  hintHeight: number;
}

/**
 * 本地解析后的真实媒体特征（不信任远端声明，以文件头与实际帧数为准）。
 */
export interface MediaMeta {
  ext: string;
  mime: string;
  width: number;
  height: number;
  isAnimated: boolean;
  frameCount: number;
  dhashFirst: string;
  dhashMid: string | null;
}

/**
 * SQLite 中持久化的一条唯一文件资产（以 SHA-256 为主键）。
 */
export interface AssetRecord {
  sha256: string;
  ext: string;
  mime: string;
  sizeBytes: number;
  width: number;
  height: number;
  isAnimated: number;
  frameCount: number;
  dhashFirst: string;
  dhashMid: string | null;
  relPath: string;
  canonicalSha256: string | null;
  createdAt: string;
}

/**
 * 平台账号下的表情引用记录，支持同一资产被多平台/多账号共享引用。
 */
export interface SourceRefRecord {
  id: number;
  platform: Platform;
  uid: string;
  category: MemeCategory;
  memeType: MemeTypeDir;
  remoteId: string;
  remoteUrl: string;
  orderIndex: number;
  assetSha256: string;
  importedAt: string;
}

/**
 * L2 视觉疑似重复候选对，交由人工审核确认，避免误删同底图不同配文的表情。
 */
export interface DedupCandidateRecord {
  id: number;
  sha256A: string;
  sha256B: string;
  distance: number;
  status: DedupStatus;
  reason: string;
  createdAt: string;
  resolvedAt: string | null;
}

/**
 * 多平台导出适配器统一契约，后续扩展微信、飞书只需实现该接口。
 */
export interface PlatformAdapter {
  readonly platform: Platform;
  collect(opts: Record<string, string | undefined>): Promise<RemoteMemeItem[]>;
}
