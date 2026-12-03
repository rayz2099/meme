import { existsSync, linkSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CasStore } from "./cas";
import type { MemeDb } from "./db";

export interface MaterializeReport {
  linkedFiles: number;
  dedupedInView: number;
  groups: Record<string, number>;
}

/**
 * 将底层 CAS 真源按 <platform>/<uid>/<type>/ 结构物化为硬链接视图目录。
 * 使用硬链接（macOS APFS 与 Windows NTFS 均原生支持）兼顾零额外磁盘占用与 Finder/资源管理器直接拖拽。
 */
export function materializeLibrary(
  db: MemeDb,
  cas: CasStore,
  storeRoot: string,
  libRoot: string,
): MaterializeReport {
  if (existsSync(libRoot)) {
    rmSync(libRoot, { recursive: true, force: true });
  }
  mkdirSync(libRoot, { recursive: true });

  const refs = db.listAllSourceRefs();
  const seenPerDir = new Set<string>();
  const report: MaterializeReport = {
    linkedFiles: 0,
    dedupedInView: 0,
    groups: {},
  };

  for (const ref of refs) {
    const rawAsset = db.getAsset(ref.assetSha256);
    if (!rawAsset) {
      continue;
    }
    const finalSha = rawAsset.canonicalSha256 ?? rawAsset.sha256;
    const asset = finalSha === rawAsset.sha256 ? rawAsset : db.getAsset(finalSha);
    if (!asset) {
      continue;
    }

    const groupKey = `${ref.platform}/${ref.uid}/${ref.memeType}`;
    const viewKey = `${groupKey}::${asset.sha256}`;
    if (seenPerDir.has(viewKey)) {
      report.dedupedInView++;
      continue;
    }
    seenPerDir.add(viewKey);

    const srcAbs = cas.toAbsPath(storeRoot, asset.relPath);
    if (!existsSync(srcAbs)) {
      throw new Error(`CAS 真源文件缺失: ${srcAbs}`);
    }

    const seq = String(ref.orderIndex + 1).padStart(4, "0");
    const shortHash = asset.sha256.slice(0, 8);
    const fileName = `${seq}_${shortHash}.${asset.ext}`;
    const dstAbs = join(libRoot, ref.platform, ref.uid, ref.memeType, fileName);

    mkdirSync(dirname(dstAbs), { recursive: true });
    linkSync(srcAbs, dstAbs);

    report.linkedFiles++;
    report.groups[groupKey] = (report.groups[groupKey] ?? 0) + 1;
  }

  return report;
}
