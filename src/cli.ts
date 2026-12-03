import { join, resolve } from "node:path";
import { XhsAdapter } from "./adapters/xhs/adapter";
import { CasStore } from "./core/cas";
import { MemeDb } from "./core/db";
import { ingestRemoteMemes } from "./core/ingest";
import { materializeLibrary } from "./core/library";
import type { PlatformAdapter } from "./types";
import { startReviewServer } from "./web/review";

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | undefined>;
}

/**
 * 解析命令行位置参数与 --key value 选项，避免引入额外 CLI 依赖。
 */
function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | undefined> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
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
  bun run src/cli.ts export xhs [--uid <uid>] [--mmkv-path <path>] [--concurrency <n>] [--dhash-threshold <n>]
  bun run src/cli.ts materialize
  bun run src/cli.ts stats
  bun run src/cli.ts review [--port <4310>]
`);
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const cmd = parsed.positional[0];
  if (!cmd || cmd === "help" || parsed.flags["help"]) {
    printHelp();
    return;
  }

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
    const ingestReport = await ingestRemoteMemes(db, cas, items, {
      storeRoot,
      concurrency,
      dhashThreshold,
    });

    const matReport = materializeLibrary(db, cas, storeRoot, libRoot);
    const stats = db.getStats();

    console.log("\n=== 导出完成 ===");
    console.log(JSON.stringify({ ingest: ingestReport, library: matReport, store: stats }, null, 2));
    db.close();
    return;
  }

  if (cmd === "materialize") {
    const matReport = materializeLibrary(db, cas, storeRoot, libRoot);
    console.log(JSON.stringify(matReport, null, 2));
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
    startReviewServer(db, cas, storeRoot, libRoot, port);
    return;
  }

  db.close();
  throw new Error(`未知命令: ${cmd}`);
}

main().catch((err) => {
  console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
