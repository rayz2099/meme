import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const KV_REL_PARTS = [
  "Data",
  "Documents",
  "XYStorageCoreRoot",
  "Infra",
  "storage.infra.kvrecorder.default",
  "KVPairs",
  "specialCharacter",
  "d4284af4e5b9526484344e634558c890",
];

/**
 * 定位小红书本地收藏表情所在的 MMKV 文件。
 * 显式传入 mmkvPath 时直接生效（兼容 Windows 与离线拷贝目录）；macOS 下自动扫描沙盒容器。
 */
export function locateXhsMemeMmkv(explicitPath?: string): string {
  if (explicitPath) {
    if (!existsSync(explicitPath)) {
      throw new Error(`指定的 MMKV 文件不存在: ${explicitPath}`);
    }
    return explicitPath;
  }

  if (process.platform === "darwin") {
    const containersDir = join(homedir(), "Library", "Containers");
    if (!existsSync(containersDir)) {
      throw new Error(`未找到 macOS 沙盒容器目录: ${containersDir}`);
    }
    const entries = readdirSync(containersDir);
    for (const entry of entries) {
      const cand = join(containersDir, entry, ...KV_REL_PARTS);
      if (existsSync(cand)) {
        return cand;
      }
    }
    throw new Error(
      "未在 ~/Library/Containers 中找到小红书收藏表情 MMKV 文件；请确认已安装并登录 rednote.app 且终端具备完全磁盘访问权限，或通过 --mmkv-path 指定路径。",
    );
  }

  throw new Error(
    `当前系统 (${process.platform}) 暂不支持自动定位小红书沙盒，请通过 --mmkv-path 指定 MMKV 文件路径。`,
  );
}
