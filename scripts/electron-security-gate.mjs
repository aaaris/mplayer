#!/usr/bin/env node
/** electron-security-gate.mjs — 主窗口 webPreferences 四项基线 + preload 单一桥的静态检查。 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(ROOT, 'src/main/main.ts'), 'utf8');
const preload = readFileSync(path.join(ROOT, 'src/main/preload.ts'), 'utf8');

const violations = [];
const block = /webPreferences\s*:\s*\{([\s\S]*?)\}/.exec(main)?.[1] ?? '';
if (!block) {
  violations.push('src/main/main.ts 找不到 webPreferences 对象');
} else {
  const expect = [
    ['contextIsolation', 'true'],
    ['nodeIntegration', 'false'],
    ['sandbox', 'false'],
    ['webSecurity', 'true'],
  ];
  for (const [key, value] of expect) {
    const re = new RegExp('\\b' + key + '\\s*:\\s*' + value + '\\b');
    if (!re.test(block)) violations.push('webPreferences.' + key + ' 必须是 ' + value);
  }
  if (!/\bpreload\s*:/.test(block)) violations.push('webPreferences.preload 必须指向 preload 产物');
}

if (!/contextBridge\.exposeInMainWorld\s*\(\s*['"]electronAPI['"]/.test(preload)) {
  violations.push('src/main/preload.ts 必须通过 contextBridge 暴露唯一的 window.electronAPI');
}
if (/exposeInMainWorld\s*\(\s*['"]electronAPI['"][\s\S]*?\bipcRenderer\b[\s\S]*?\)/.test(preload)) {
  violations.push('preload 不得把裸 ipcRenderer 直接暴露给渲染层');
}

if (violations.length > 0) {
  console.error('✗ Electron 安全基线未过（' + violations.length + ' 条）：\n');
  for (const v of violations) console.error('  ' + v);
  console.error('\n  处置：恢复安全基线；若确要变更，先改 ADR / docs/agents/architecture.md 的契约，再同步本脚本。');
  process.exit(1);
}
console.log('✓ Electron 安全基线：contextIsolation / nodeIntegration / sandbox / webSecurity + preload 单一桥');
