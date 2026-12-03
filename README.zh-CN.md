# Meme Hub

[English](./README.md) | 简体中文

基于 **Bun + TypeScript** 构建的跨平台（`macOS` & `Windows`）个人表情包资产中转库与批量导出工具。用于将各平台个人收藏的自定义表情统一导出、两级去重、分类归档与可视化预览（当前已支持小红书，架构已预留微信、飞书适配器扩展）。

## 核心特性

- **小红书零抓包本地导出**：纯 TypeScript 直接解析本地明文 MMKV（`localMemeKey-<uid>`）及内嵌 `NSKeyedArchiver`（`bplist00`），无需代理抓包、不碰 Cookie/Token、无需对抗接口签名。
- **两级去重机制**：
  - **L1 强去重（自动）**：按 `(platform, uid, category, remote_id)` 实现增量幂等跳过，结合 SHA-256 内容寻址存储（CAS）自动合并完全一致的原文件。
  - **L2 视觉疑似重复队列（人工确认）**：基于 64-bit 感知哈希（静图单帧 dHash，动图首帧 + 中帧 dHash）识别跨平台缩放/转码（如 WebP ↔ HEIF）导致的视觉重复，不自动删除，避免误杀“同底图不同配文”的表情包。
- **真实动图识别与跨平台 HEIF 支持**：结合 `sharp` 与纯 WASM `heic-decode` 按真实文件头与帧数区分动图/静图，在 macOS 与 Windows 上均原生支持 HEVC/HEIF 解码。
- **硬链接分类视图**：原文件在 `store/objects/` 只存一份，通过系统原生硬链接（APFS / NTFS）物化为 `library/<platform>/<uid>/<type>/<序号>_<hash>.<ext>`，零双倍磁盘占用，可直接在 Finder / 资源管理器拖拽使用。
- **本地 Dashboard 与去重审核页**：内置 `Bun.serve` 轻量 Web 服务，严格按小红书收藏列表原顺序（`order_index ASC`）展示全部表情；审核页自动对比分辨率与体积，推荐保留最大版本并一键刷新 `library/`。

## 环境要求

- [Bun](https://bun.sh/) `>= 1.1`
- macOS（自动定位 `rednote.app` 沙盒需终端具备完全磁盘访问权限）或 Windows（通过 `--mmkv-path` 指定 MMKV 文件路径）

## 快速开始

```bash
bun install

# 增量导出小红书收藏表情并刷新硬链接视图
bun run xhs:export

# 指定账号 UID，或在 Windows / 离线拷贝场景手动传入 MMKV 路径
bun run src/cli.ts export xhs --uid <uid> --mmkv-path <path-to-mmkv>

# 启动本地 Dashboard 与 L2 去重审核页（默认 http://127.0.0.1:4310）
bun run dashboard

# 查看资产库统计
bun run src/cli.ts stats

# 类型检查
bun run typecheck
```

## 目录结构

```text
store/
├── meme.sqlite                              # 资产索引、平台来源引用与 L2 疑似重复队列
└── objects/<sha256前2位>/<sha256>.<ext>      # 原文件 CAS 唯一真源（零画质损耗）

library/
└── xhs/
    └── <uid>/
        ├── favorite_animated/               # 个人收藏动图（硬链接）
        └── favorite_static/                 # 个人收藏静图（硬链接）
```

## 后续规划

- [x] 小红书（`xhs`）收藏自定义表情导出（纯 TS MMKV + bplist00）
- [x] CAS 存储 + SQLite 索引 + L1/L2 两级去重
- [x] 本地 Dashboard（按收藏原顺序）与 L2 审核页（优先保留最大）
- [ ] 按目标平台规范导出转码器（如微信 1MB GIF/PNG 限制）
- [ ] 微信（`wechat`）适配器
- [ ] 飞书（`feishu`）适配器
