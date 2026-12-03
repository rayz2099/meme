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

# 生成飞书（Lark）批量导入分包目录（默认 50 张/包，自动将 HEIF/WebP 转为 PNG/GIF）
bun run src/cli.ts materialize --lark
# 或在导出时直接附带 --lark（支持 --lark-batch-size <n> 自定义每包上限）
bun run src/cli.ts export xhs --lark --lark-batch-size 50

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
├── xhs/
│   └── <uid>/
│       ├── favorite_animated/               # 个人收藏动图（硬链接）
│       └── favorite_static/                 # 个人收藏静图（硬链接）
└── import_lark/                             # 开启 --lark 时生成，用于导入飞书的分包目录
    ├── batch_01/                            # 默认每包最多 50 张（支持 --lark-batch-size）
    └── batch_02/
```

## 路线图（Roadmap）

### Phase 1 · 核心引擎与小红书导出（已完成）
- [x] 小红书（`xhs`）收藏自定义表情导出（纯 TS 解析 MMKV + `bplist00`，零抓包）
- [x] 内容寻址存储（`store/objects/`）+ SQLite 索引（`bun:sqlite`）
- [x] 真实动静图帧数识别（`sharp`）+ 跨平台 WASM HEVC/HEIF 解码（`heic-decode`）
- [x] 两级去重引擎（L1 平台 ID + SHA-256 幂等；L2 静图/动图 dHash 待审核队列）
- [x] 硬链接分类视图物化（`library/<platform>/<uid>/<type>/`）
- [x] 本地 Dashboard（按收藏原顺序排列）与 L2 审核页（自动推荐并保留最大原图）

### Phase 2 · 跨平台完善与目标平台转码
- [ ] Windows 原生路径自动探测与单二进制分发（`bun build --compile`）
- [ ] 目标平台导出转码预设（如微信 1MB GIF/PNG 体积与尺寸限制、Animated WebP → GIF 保帧转码）
- [ ] CLI 批量去重（`meme dedup --auto-largest`）与 CAS 孤立对象清理（`meme gc`）

### Phase 3 · 多平台适配器（微信 / 飞书）
- [ ] 微信（`wechat`）macOS & Windows 收藏表情导出适配器
- [ ] 飞书（`feishu`）个人收藏表情导出适配器
- [ ] 跨平台去重导入助手（将精选 `library/` 子集带去重校验地导入微信 / 飞书 / 小红书）

### Phase 4 · 资产管理与智能检索
- [ ] Dashboard 支持自定义标签、分组与手动排序
- [ ] 可选本地 OCR 配文提取：自动辅助区分“同底图不同配文”表情包，并支持按文字全文搜索表情

