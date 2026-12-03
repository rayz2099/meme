import { readFileSync } from "node:fs";
import type { CasStore } from "../core/cas";
import type { MemeDb } from "../core/db";
import { pickLargerAsset } from "../core/dedup";
import { type LarkOptions, materializeLarkBatches } from "../core/lark";
import { materializeLibrary } from "../core/library";
import { renderPreviewPng } from "../core/media";
import { DASHBOARD_HTML } from "./dashboard-html";

/**
 * 轻量本地 Dashboard 与 L2 疑似重复审核服务（基于 Bun.serve）：
 * - 按小红书原始收藏顺序预览全部表情；
 * - 对 L2 疑似重复自动推荐保留更大（高分辨率/大体积）版本，合并后即时刷新 library 硬链接视图。
 */
export function startReviewServer(
  db: MemeDb,
  cas: CasStore,
  storeRoot: string,
  libRoot: string,
  port: number,
  larkOpts?: LarkOptions,
): void {
  // 合并重复资产后统一刷新源视图与可选的飞书分包视图，保持两处接口行为一致
  async function refreshViews(): Promise<void> {
    materializeLibrary(db, cas, storeRoot, libRoot);
    if (larkOpts?.enabled) {
      await materializeLarkBatches(db, cas, storeRoot, libRoot, larkOpts.batchSize);
    }
  }

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(req) {
      const url = new URL(req.url);

      if (url.pathname === "/api/dashboard" && req.method === "GET") {
        const items = db.listDashboardItems();
        const stats = db.getStats();
        return Response.json({ items, stats });
      }

      if (url.pathname === "/api/candidates" && req.method === "GET") {
        const list = db.listDedupCandidates("pending");
        const enriched = list
          .map((c) => {
            const assetA = db.getAsset(c.sha256A);
            const assetB = db.getAsset(c.sha256B);
            if (!assetA || !assetB) {
              return null;
            }
            const picked = pickLargerAsset(assetA, assetB);
            return { ...c, assetA, assetB, recommendedKeep: picked.side };
          })
          .filter((item) => item !== null);
        return Response.json(enriched);
      }

      if (url.pathname === "/api/resolve" && req.method === "POST") {
        const body = (await req.json()) as {
          id: number;
          action: "keep_a" | "keep_b" | "ignore";
          sha256A: string;
          sha256B: string;
        };
        if (body.action === "ignore") {
          db.ignoreDedupCandidate(body.id);
        } else if (body.action === "keep_a") {
          db.mergeAssets(body.id, body.sha256A, body.sha256B);
          await refreshViews();
        } else if (body.action === "keep_b") {
          db.mergeAssets(body.id, body.sha256B, body.sha256A);
          await refreshViews();
        }
        return Response.json({ ok: true });
      }

      if (url.pathname === "/api/resolve-all-largest" && req.method === "POST") {
        const list = db.listDedupCandidates("pending");
        let merged = 0;
        for (const c of list) {
          const assetA = db.getAsset(c.sha256A);
          const assetB = db.getAsset(c.sha256B);
          if (!assetA || !assetB) {
            continue;
          }
          const picked = pickLargerAsset(assetA, assetB);
          db.mergeAssets(c.id, picked.keep.sha256, picked.drop.sha256);
          merged++;
        }
        if (merged > 0) {
          await refreshViews();
        }
        return Response.json({ ok: true, merged });
      }

      if (url.pathname.startsWith("/img/")) {
        const sha = url.pathname.slice("/img/".length);
        const asset = db.getAsset(sha);
        if (!asset) {
          return new Response("Not Found", { status: 404 });
        }
        const absPath = cas.toAbsPath(storeRoot, asset.relPath);
        const raw = readFileSync(absPath);

        // Chrome 等浏览器不原生渲染 HEIF，预览时临时转 PNG 展示，不改动 CAS 原文件
        if (asset.ext === "heif" || asset.ext === "avif") {
          const pngBuf = await renderPreviewPng(raw, asset.ext);
          return new Response(new Uint8Array(pngBuf), {
            headers: { "Content-Type": "image/png" },
          });
        }
        return new Response(new Uint8Array(raw), {
          headers: { "Content-Type": asset.mime },
        });
      }

      return new Response(DASHBOARD_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  });

  console.log(`Meme Hub Dashboard & 去重审核页已启动: http://127.0.0.1:${server.port}`);
}
