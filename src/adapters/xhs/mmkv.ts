import { readFileSync } from "node:fs";

interface VarintResult {
  val: number;
  nextPos: number;
}

/**
 * 读取 Protobuf 风格的 Base-128 Varint，供 MMKV 键值长度解码使用。
 */
function readVarint(buf: Buffer, startPos: number): VarintResult {
  let result = 0;
  let shift = 0;
  let pos = startPos;

  while (pos < buf.length) {
    const byte = buf[pos]!;
    pos++;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { val: result >>> 0, nextPos: pos };
    }
    shift += 7;
    if (shift > 35) {
      throw new Error(`MMKV varint 溢出，位置: ${startPos}`);
    }
  }
  throw new Error(`MMKV varint 提前遇到 EOF，位置: ${startPos}`);
}

/**
 * 纯 TypeScript 解析明文腾讯 MMKV 文件（跨 macOS / Windows，无原生依赖）。
 * MMKV 为追加写日志结构，同一 key 多次出现时后写入的条目覆盖前值。
 */
export function parseMmkvFile(filePath: string): Map<string, Buffer> {
  const buf = readFileSync(filePath);
  if (buf.length < 8) {
    throw new Error(`MMKV 文件过小，不是合法格式: ${filePath}`);
  }

  const actualSize = buf.readUInt32LE(0);
  const end = Math.min(4 + actualSize, buf.length);
  const kvMap = new Map<string, Buffer>();
  let pos = 8;

  while (pos < end) {
    const kLenRes = readVarint(buf, pos);
    const kEnd = kLenRes.nextPos + kLenRes.val;
    if (kLenRes.val === 0 || kEnd > end) {
      throw new Error(`MMKV key 边界异常，位置: ${pos}`);
    }
    const key = buf.subarray(kLenRes.nextPos, kEnd).toString("utf8");

    const vLenRes = readVarint(buf, kEnd);
    const vEnd = vLenRes.nextPos + vLenRes.val;
    if (vEnd > end) {
      throw new Error(`MMKV value 边界异常，key: ${key}`);
    }
    const val = buf.subarray(vLenRes.nextPos, vEnd);
    kvMap.set(key, val);
    pos = vEnd;
  }

  return kvMap;
}
