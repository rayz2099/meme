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

# Materialize Lark batch-import folders (50 items/batch by default, auto-converts HEIF/WebP to PNG/GIF)
bun run src/cli.ts materialize --lark
# Or pass --lark directly during export (override batch limit with --lark-batch-size <n>)
bun run src/cli.ts export xhs --lark --lark-batch-size 50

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
├── xhs/
│   └── <uid>/
│       ├── favorite_animated/               # Hardlinks to animated memes
│       └── favorite_static/                 # Hardlinks to static memes
└── import_lark/                             # Generated with --lark for batch importing into Lark
    ├── batch_01/                            # Max 50 items per batch by default (--lark-batch-size)
    └── batch_02/
```

## Roadmap

### Phase 1 · Core Engine & Xiaohongshu (Done)
- [x] Xiaohongshu (`xhs`) favorite custom meme exporter (pure TS MMKV + `bplist00`, zero MITM)
- [x] Content-Addressable Storage (`store/objects/`) + SQLite index (`bun:sqlite`)
- [x] Real animation frame detection (`sharp`) + cross-platform WASM HEVC/HEIF decoding (`heic-decode`)
- [x] Two-level deduplication (L1 exact ID + SHA-256; L2 static & animated dHash review queue)
- [x] Hardlink classification view (`library/<platform>/<uid>/<type>/`)
- [x] Local Dashboard (original collection order) & L2 review UI (auto-recommend & keep largest)

### Phase 2 · Cross-Platform & Export Transcoding
- [ ] Windows native auto-locator & packaging (single executable via `bun build --compile`)
- [ ] Target-platform export profiles (e.g., WeChat 1MB GIF/PNG size & dimension constraints, animated WebP → GIF without dropping frames)
- [ ] CLI batch dedup command (`meme dedup --auto-largest`) & orphan CAS garbage collection (`meme gc`)

### Phase 3 · Multi-Platform Adapters (WeChat & Feishu)
- [ ] WeChat (`wechat`) macOS & Windows favorite sticker export adapter
- [ ] Feishu / Lark (`feishu`) favorite sticker export adapter
- [ ] Cross-platform bidirectional sync & import helper (import curated `library/` subsets into WeChat / Feishu / Xiaohongshu with dedup guard)

### Phase 4 · Organization & Smart Search
- [ ] Custom tags, collections, and manual ordering in Dashboard
- [ ] Optional local OCR caption extraction to distinguish "same template, different text" memes automatically and enable full-text search

