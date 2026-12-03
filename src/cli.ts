import { join, resolve } from "node:path";
import { XhsAdapter } from "./adapters/xhs/adapter";
import { CasStore } from "./core/cas";
import { MemeDb } from "./core/db";
import { ingestRemoteMemes } from "./core/ingest";
import {
  DEFAULT_LARK_BATCH_SIZE,
  type LarkOptions,
  type LarkReport,
  materializeLarkBatches,
} from "./core/lark";
import { type MaterializeReport, materializeLibrary } from "./core/library";
import type { PlatformAdapter } from "./types";
import { startReviewServer } from "./web/review";

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | undefined>;
}

const BOOLEAN_FLAGS = new Set(["help", "lark"]);

/**
 * 解析命令行位置参数与 --key value 选项，避免引入额外 CLI 依赖。
 */
function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | undefined> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        flags[key] = arg.slice(eqIdx + 1);
        continue;
      }

      const key = arg.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = "true";
        continue;
      }

      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = "true";
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

/**
 * 校验并解析飞书导入分包参数，避免非法数值静默回退导致分包越界。
 */
function parseLarkOpts(flags: Record<string, string | undefined>): LarkOptions {
  const rawSize = flags["lark-batch-size"];
  const enabled = flags["lark"] === "true" || rawSize !== undefined;
  if (rawSize === undefined) {
    return { enabled, batchSize: DEFAULT_LARK_BATCH_SIZE };
  }

  const batchSize = Number(rawSize);
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`--lark-batch-size 必须是大于等于 1 的整数，当前值: ${rawSize}`);
  }
  return { enabled, batchSize };
}

/**
 * 执行库视图物化，并在开启 --lark 时追加生成飞书批量导入专用分包目录。
 */
async function buildViews(
  db: MemeDb,
  cas: CasStore,
  storeRoot: string,
  libRoot: string,
  larkOpts: LarkOptions,
): Promise<{ library: MaterializeReport; lark?: LarkReport }> {
  const matRep = materializeLibrary(db, cas, storeRoot, libRoot);
  if (!larkOpts.enabled) {
    return { library: matRep };
  }
  const larkRep = await materializeLarkBatches(db, cas, storeRoot, libRoot, larkOpts.batchSize);
  return { library: matRep, lark: larkRep };
}

/**
 * 平台适配器注册表，后续新增 wechat / feishu 只需在此注册。
 */
function getAdapter(platform: string): PlatformAdapter {
  if (platform === "xhs") {
    return new XhsAdapter();
  }
  throw new Error(`暂不支持的平台: ${platform}（当前已支持: xhs）`);
}

function printHelp(): void {
  console.log(`Meme Hub CLI (跨平台表情包导出与去重工具)

用法:
  bun run src/cli.ts export xhs [--uid <uid>] [--mmkv-path <path>] [--concurrency <n>] [--dhash-threshold <n>] [--lark] [--lark-batch-size <50>]
  bun run src/cli.ts materialize [--lark] [--lark-batch-size <50>]
  bun run src/cli.ts stats
  bun run src/cli.ts review [--port <4310>] [--lark] [--lark-batch-size <50>]
`);
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const cmd = parsed.positional[0];
  if (!cmd || cmd === "help" || parsed.flags["help"]) {
    printHelp();
    return;
  }

  const larkOpts = parseLarkOpts(parsed.flags);
  const rootDir = resolve(parsed.flags["dir"] ?? process.cwd());
  const storeRoot = join(rootDir, "store");
  const libRoot = join(rootDir, "library");
  const dbPath = join(storeRoot, "meme.sqlite");

  const db = new MemeDb(dbPath);
  const cas = new CasStore(storeRoot);

  if (cmd === "export") {
    const plat = parsed.positional[1];
    if (!plat) {
      throw new Error("请指定导出平台，例如: bun run src/cli.ts export xhs");
    }
    const adapter = getAdapter(plat);
    const items = await adapter.collect(parsed.flags);
    console.log(`[${plat}] 解析到收藏表情条目: ${items.length}`);

    const concurrency = Number(parsed.flags["concurrency"] ?? 6);
    const dhashThreshold = Number(parsed.flags["dhash-threshold"] ?? 6);
    const ingestRep = await ingestRemoteMemes(db, cas, items, {
      storeRoot,
      concurrency,
      dhashThreshold,
    });

    const viewRep = await buildViews(db, cas, storeRoot, libRoot, larkOpts);
    const stats = db.getStats();

    console.log("\n=== 导出完成 ===");
    console.log(JSON.stringify({ ingest: ingestRep, ...viewRep, store: stats }, null, 2));
    db.close();
    return;
  }

  if (cmd === "materialize") {
    const viewRep = await buildViews(db, cas, storeRoot, libRoot, larkOpts);
    console.log(JSON.stringify(viewRep, null, 2));
    db.close();
    return;
  }

  if (cmd === "stats") {
    const stats = db.getStats();
    console.log(JSON.stringify(stats, null, 2));
    db.close();
    return;
  }

  if (cmd === "review") {
    const port = Number(parsed.flags["port"] ?? 4310);
    startReviewServer(db, cas, storeRoot, libRoot, port, larkOpts);
    return;
  }

  db.close();
  throw new Error(`未知命令: ${cmd}`);
}

main().catch((err) => {
  console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
