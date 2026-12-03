import decodeHeic from "heic-decode";
import sharp from "sharp";
import type { MediaMeta } from "../types";

const FORMAT_MIME_MAP: Record<string, { ext: string; mime: string }> = {
  gif: { ext: "gif", mime: "image/gif" },
  webp: { ext: "webp", mime: "image/webp" },
  png: { ext: "png", mime: "image/png" },
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  jpg: { ext: "jpg", mime: "image/jpeg" },
  heif: { ext: "heif", mime: "image/heif" },
  avif: { ext: "avif", mime: "image/avif" },
  bmp: { ext: "bmp", mime: "image/bmp" },
};

/**
 * 从 9x8 灰度像素矩阵计算 64-bit 差异感知哈希（dHash），用于跨平台有损转码/缩放后的视觉去重。
 */
function dhashFromGray9x8(gray: Buffer): string {
  let bits = 0n;
  for (let row = 0; row < 8; row++) {
    const rowOff = row * 9;
    for (let col = 0; col < 8; col++) {
      const left = gray[rowOff + col] ?? 0;
      const right = gray[rowOff + col + 1] ?? 0;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

/**
 * 基于 sharp 单帧解码计算 64-bit dHash（适用于 GIF/WebP/PNG/JPEG/AVIF）。
 */
async function computeSharpFrameDhash(buf: Buffer, pageIdx: number): Promise<string> {
  const img = sharp(buf, { page: pageIdx, animated: false });
  const gray = await img
    .greyscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer();
  return dhashFromGray9x8(gray);
}

/**
 * 基于 WASM libheif（heic-decode）解码 HEVC/HEIF 像素并计算 dHash。
 * 原因：sharp 预编译 libvips 出于专利授权仅内置 AV1（AVIF）而不含 HEVC 解码器，WASM 方案在 macOS 与 Windows 上均开箱即用。
 */
async function computeHeifDhash(buf: Buffer): Promise<{ width: number; height: number; dhash: string }> {
  const decoded = await decodeHeic({ buffer: buf });
  const rawImg = sharp(decoded.data, {
    raw: { width: decoded.width, height: decoded.height, channels: 4 },
  });
  const gray = await rawImg
    .greyscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer();
  return {
    width: decoded.width,
    height: decoded.height,
    dhash: dhashFromGray9x8(gray),
  };
}

/**
 * 将静态非通用格式（HEIF/AVIF/WebP/BMP）转为 PNG，保留透明通道并避免二次有损压缩。
 */
export async function convertToPng(buf: Buffer, ext: string): Promise<Buffer> {
  if (ext === "heif") {
    const meta = await sharp(buf, { limitInputPixels: false }).metadata();
    if (meta.compression === "hevc") {
      const decoded = await decodeHeic({ buffer: buf });
      const rawImg = sharp(decoded.data, {
        raw: { width: decoded.width, height: decoded.height, channels: 4 },
      });
      return rawImg.png({ compressionLevel: 9 }).toBuffer();
    }
  }
  return sharp(buf, { limitInputPixels: false }).png({ compressionLevel: 9 }).toBuffer();
}

/**
 * 将动图（如 Animated WebP/AVIF）转为 GIF，保证在不支持动图 WebP 的客户端正常播放。
 */
export async function convertAnimatedToGif(buf: Buffer): Promise<Buffer> {
  return sharp(buf, { animated: true, limitInputPixels: false }).gif().toBuffer();
}

/**
 * 将 HEIF/AVIF 临时转为 PNG 供本地审核页浏览器预览（不改动 CAS 原文件）。
 */
export async function renderPreviewPng(buf: Buffer, ext: string): Promise<Buffer> {
  return convertToPng(buf, ext);
}

/**
 * 解析图片真实格式、分辨率、动静帧数与感知指纹，避免平台元数据谎报格式或遗漏动图。
 */
export async function analyzeMedia(buf: Buffer): Promise<MediaMeta> {
  const probe = sharp(buf, { animated: true, limitInputPixels: false });
  const meta = await probe.metadata();
  const fmt = meta.format;
  if (!fmt) {
    throw new Error("无法识别图片二进制格式");
  }

  const mapped = FORMAT_MIME_MAP[fmt];
  if (!mapped) {
    throw new Error(`不支持的图片格式: ${fmt}`);
  }

  // HEVC 编码的 HEIF 走跨平台 WASM 解码，AVIF 继续走 sharp 原生解码
  if (fmt === "heif" && meta.compression === "hevc") {
    const heifInfo = await computeHeifDhash(buf);
    return {
      ext: mapped.ext,
      mime: mapped.mime,
      width: heifInfo.width,
      height: heifInfo.height,
      isAnimated: false,
      frameCount: 1,
      dhashFirst: heifInfo.dhash,
      dhashMid: null,
    };
  }

  const width = meta.width ?? 0;
  const height = meta.pageHeight ?? meta.height ?? 0;
  const frameCount = meta.pages ?? 1;
  const isAnimated = frameCount > 1;

  const dhashFirst = await computeSharpFrameDhash(buf, 0);
  let dhashMid: string | null = null;
  if (isAnimated) {
    const midIdx = Math.floor(frameCount / 2);
    dhashMid = await computeSharpFrameDhash(buf, midIdx);
  }

  return {
    ext: mapped.ext,
    mime: mapped.mime,
    width,
    height,
    isAnimated,
    frameCount,
    dhashFirst,
    dhashMid,
  };
}

/**
 * 计算两个 64-bit 十六进制感知哈希的汉明距离，距离越小代表视觉越接近。
 */
export function hammingDistance(hexA: string, hexB: string): number {
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    xor &= xor - 1n;
    dist++;
  }
  return dist;
}
