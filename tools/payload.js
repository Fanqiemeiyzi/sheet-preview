/**
 * 方案载荷编解码 —— 工作台与预览页共用同一份实现。
 *
 * 设计目标：不依赖 CompressionStream / gzip，任何手机浏览器都能解；
 * 载荷要小到能塞进二维码。
 *
 * 编码链路：JSON 字符串 → UTF-8 字节 → LZ(0xFF 转义 + 3~258 长度 / 1 字节距离)
 *          → base64url。二维码里带版本前缀，形如 `1.<base64url>`。
 */
'use strict';

const MAX_LEN = 258;
const WINDOW = 255;

function lzEnc(bytes) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    const maxLen = Math.min(MAX_LEN, bytes.length - i);
    let bestLen = 0, bestDist = 0;
    const from = Math.max(0, i - WINDOW);
    for (let j = i - 1; j >= from; j--) {
      let l = 0;
      while (l < maxLen && bytes[j + l] === bytes[i + l]) l++;
      if (l > bestLen) { bestLen = l; bestDist = i - j; if (l === maxLen) break; }
    }
    if (bestLen >= 3) {
      out.push(0xFF, bestLen, bestDist);
      i += bestLen;
    } else {
      const b = bytes[i];
      if (b === 0xFF) out.push(0xFF, 0, 0); else out.push(b);
      i++;
    }
  }
  return Uint8Array.from(out);
}

function lzDec(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const t = src[i++];
    if (t === 0xFF) {
      const len = src[i++], dist = src[i++];
      if (len === 0) { out.push(255); continue; }
      const start = out.length - dist;
      for (let k = 0; k < len; k++) out.push(out[start + k]);
    } else out.push(t);
  }
  return Uint8Array.from(out);
}

function toB64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 方案对象 → 二维码载荷字符串（不含 #） */
function encodePayload(plan) {
  const json = JSON.stringify(plan);
  const raw = new TextEncoder().encode(json);
  return '1.' + toB64u(lzEnc(raw));
}

/** 二维码载荷字符串 → 方案对象 */
function decodePayload(payload) {
  const body = payload.indexOf('.') > 0 ? payload.slice(payload.indexOf('.') + 1) : payload;
  return JSON.parse(new TextDecoder().decode(lzDec(fromB64u(body))));
}

/** 由方案生成完整预览链接 */
function buildUrl(base, plan) {
  return base.replace(/\/+$/, '') + '/#' + encodePayload(plan);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { encodePayload, decodePayload, buildUrl, lzEnc, lzDec };
}

/* CLI: node tools/payload.js <plan.json> [baseUrl] */
if (typeof require !== 'undefined' && require.main === module) {
  const fs = require('fs');
  const file = process.argv[2];
  const base = process.argv[3] || 'https://user.github.io/sheet-preview/';
  if (!file) { console.log('用法: node tools/payload.js <plan.json> [baseUrl]'); process.exit(1); }
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  const payload = encodePayload(plan);
  const url = base.replace(/\/+$/, '') + '/#' + payload;
  const back = decodePayload(payload);
  console.log('原始 JSON 字节:', Buffer.byteLength(JSON.stringify(plan)));
  console.log('载荷长度      :', payload.length, '字符');
  console.log('URL 长度      :', url.length);
  console.log('回解校验      :', JSON.stringify(back) === JSON.stringify(plan) ? 'OK' : 'FAIL');
  console.log('URL:', url);
}
