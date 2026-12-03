# Meme Hub

English | [简体中文](./README.zh-CN.md)

A cross-platform (`macOS` & `Windows`) local meme asset manager and exporter built with **Bun + TypeScript**. Designed to export, deduplicate, organize, and preview your personal meme/sticker collections across platforms (Xiaohongshu / RedNote first; WeChat and Feishu adapters planned).

## Key Features

- **Zero-MITM Xiaohongshu Export**: Reads the unencrypted local MMKV (`localMemeKey-<uid>`) and embedded `NSKeyedArchiver` (`bplist00`) directly in pure TypeScript — no proxy capture, no cookies/tokens, and no API signature handling.
- **Two-Level Deduplication**:
  - **L1 Exact Dedup**: Idempotent skip by `(platform, uid, category, remote_id)` plus SHA-256 content-addressable storage (CAS).
  - **L2 Visual Dedup Queue**: 64-bit perceptual dHash (single-frame for static images; first + middle frames for animated GIF/WebP) flags cross-format/cross-resolution duplicates for human review, preventing false merges of "same template, different text" memes.
- **Real Animation & HEIF Support**: Inspects real binary headers and frame counts via `sharp` + cross-platform WASM `heic-decode` (handles HEVC/HEIF natively on both macOS and Windows).
- **Hardlink Library View**: Stores raw originals once in `store/objects/` and materializes `library/<platform>/<uid>/<type>/<seq>_<hash>.<ext>` via native hardlinks (APFS / NTFS) with zero duplicate disk usage.
- **Local Dashboard & Dedup Review UI**: Built-in `Bun.serve` web UI displaying memes strictly in original collection order (`order_index ASC`) with a side-by-side L2 review queue that recommends keeping the largest (highest-resolution / largest-size) version.

## Requirements

- [Bun](https://bun.sh/) `>= 1.1`
- macOS (for auto-locating `rednote.app` sandbox, requires Full Disk Access for your terminal) or Windows (pass `--mmkv-path`)

## Quick Start

```bash
bun install

# Export Xiaohongshu favorite custom memes and materialize library/
bun run xhs:export

# Filter by specific UID or specify MMKV path manually (Windows / offline copy)
bun run src/cli.ts export xhs --uid <uid> --mmkv-path <path-to-mmkv>

# Launch local Dashboard & L2 dedup review UI (http://127.0.0.1:4310)
bun run dashboard

# Check store statistics
bun run src/cli.ts stats

# Typecheck
bun run typecheck
```

## Directory Layout

```text
store/
├── meme.sqlite                              # Assets, source_refs, and L2 dedup_candidates
└── objects/<sha256[0..2]>/<sha256>.<ext>    # Canonical raw originals (CAS)

library/
└── xhs/
    └── <uid>/
        ├── favorite_animated/               # Hardlinks to animated memes
        └── favorite_static/                 # Hardlinks to static memes
```

## Roadmap

- [x] Xiaohongshu (`xhs`) favorite custom meme exporter (pure TS MMKV + bplist00)
- [x] CAS storage + SQLite index + L1/L2 two-level deduplication
- [x] Local Dashboard (original collection order) & L2 review UI (keep largest)
- [ ] Export transcoders for target platform limits (e.g., WeChat 1MB GIF/PNG)
- [ ] WeChat (`wechat`) adapter
- [ ] Feishu (`feishu`) adapter
