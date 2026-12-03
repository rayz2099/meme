import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 内容寻址存储（CAS）：全平台原文件按 SHA-256 去重归档，保证零画质损耗与跨平台单份存储。
 */
export class CasStore {
  private readonly objDir: string;

  constructor(storeRoot: string) {
    this.objDir = join(storeRoot, "objects");
    mkdirSync(this.objDir, { recursive: true });
  }

  /**
   * 计算文件内容的 SHA-256 摘要，作为全局资产唯一主键。
   */
  hashBuffer(buf: Buffer): string {
    const h = createHash("sha256");
    h.update(buf);
    return h.digest("hex");
  }

  /**
   * 计算相对 storeRoot 的逻辑路径（固定用 POSIX 风格斜杠入库，便于 macOS 与 Windows 跨平台迁移数据库）。
   */
  toRelPath(sha256: string, ext: string): string {
    const prefix = sha256.slice(0, 2);
    return `objects/${prefix}/${sha256}.${ext}`;
  }

  /**
   * 将相对路径转为当前操作系统的绝对路径。
   */
  toAbsPath(storeRoot: string, relPath: string): string {
    const parts = relPath.split("/");
    return join(storeRoot, ...parts);
  }

  /**
   * 原子写入原文件（先写临时文件再 rename），已存在则直接幂等跳过。
   */
  put(storeRoot: string, buf: Buffer, ext: string): { sha256: string; relPath: string; existed: boolean } {
    const sha256 = this.hashBuffer(buf);
    const relPath = this.toRelPath(sha256, ext);
    const absPath = this.toAbsPath(storeRoot, relPath);

    if (existsSync(absPath)) {
      return { sha256, relPath, existed: true };
    }

    mkdirSync(dirname(absPath), { recursive: true });
    const tmpPath = `${absPath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, buf);
    renameSync(tmpPath, absPath);
    return { sha256, relPath, existed: false };
  }
}
