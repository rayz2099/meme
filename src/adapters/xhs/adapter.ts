import type { PlatformAdapter, RemoteMemeItem } from "../../types";
import { decodeKeyedArchive } from "./bplist";
import { locateXhsMemeMmkv } from "./locator";
import { parseMmkvFile } from "./mmkv";

const LOCAL_MEME_PREFIX = "localMemeKey-";

interface RawXhsMeme {
  file_id?: unknown;
  file_name?: unknown;
  type?: unknown;
  width?: unknown;
  height?: unknown;
}

/**
 * 小红书收藏自定义表情适配器：
 * 从本地明文 MMKV 中读取各账号（uid）的 localMemeKey-<uid> 列表，零抓包、零风控。
 */
export class XhsAdapter implements PlatformAdapter {
  readonly platform = "xhs" as const;

  async collect(opts: Record<string, string | undefined>): Promise<RemoteMemeItem[]> {
    const mmkvPath = locateXhsMemeMmkv(opts["mmkv-path"]);
    const targetUid = opts["uid"];
    const kvMap = parseMmkvFile(mmkvPath);
    const items: RemoteMemeItem[] = [];

    for (const [key, rawVal] of kvMap.entries()) {
      if (!key.startsWith(LOCAL_MEME_PREFIX)) {
        continue;
      }
      const uid = key.slice(LOCAL_MEME_PREFIX.length);
      if (targetUid && uid !== targetUid) {
        continue;
      }

      const decoded = decodeKeyedArchive(rawVal);
      if (!Array.isArray(decoded)) {
        throw new Error(`localMemeKey-${uid} 解析结果不是数组`);
      }

      for (let idx = 0; idx < decoded.length; idx++) {
        const raw = decoded[idx] as RawXhsMeme;
        const fileId = typeof raw.file_id === "string" ? raw.file_id : "";
        const fileName = typeof raw.file_name === "string" ? raw.file_name : "";
        if (!fileId || !fileName.startsWith("http")) {
          continue;
        }
        items.push({
          platform: "xhs",
          uid,
          category: "favorite",
          remoteId: fileId,
          remoteUrl: fileName,
          orderIndex: idx,
          hintAnimated: raw.type === 1,
          hintWidth: typeof raw.width === "number" ? raw.width : 0,
          hintHeight: typeof raw.height === "number" ? raw.height : 0,
        });
      }
    }

    return items;
  }
}
