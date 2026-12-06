#!/usr/bin/env node
/** module-map.mjs — 从源码生成 docs/agents/module-map.md；--check 在 CI 拦文档漂移。 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/agents/module-map.md');
const CHECK = process.argv.includes('--check');

/** 会枚举实现的目录；新增同类目录时只改这里。 */
const ROOTS = [
  { dir: 'src/main', ext: ['.ts'] },
  { dir: 'src/renderer/services', ext: ['.ts'] },
  { dir: 'src/renderer/store', ext: ['.ts'] },
  { dir: 'packages/mobile/services', ext: ['.ts'] },
  { dir: 'packages/mobile/stores', ext: ['.ts'] },
  { dir: 'packages/mobile/hooks', ext: ['.ts'] },
  { dir: 'packages/core/src/api', ext: ['.ts'] },
  { dir: 'packages/core/src/shared', ext: ['.ts'] },
  { dir: 'packages/core/src/tier3', ext: ['.ts'] },
  { dir: 'packages/mobile/modules/native-player/android/src/main/java/expo/modules/mplayerplayer', ext: ['.kt'] },
];

const SKIP_DIRS = new Set(['node_modules', '__tests__', '__mocks__', 'dist', '.git', 'worktrees']);
const toRel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

function* walk(absDir, ext) {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const abs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(abs, ext);
      continue;
    }
    if (!ext.some((x) => entry.name.endsWith(x))) continue;
    if (entry.name.includes('.test.') || entry.name.includes('.spec.')) continue;
    yield abs;
  }
}

/** 粗粒度导出提取：命名导出 + default；不解析 TS AST，门禁只需要稳定、可复核的清单。 */
function extractExports(text, ext) {
  const names = new Set();
  const patterns = ext === '.kt'
    ? [/^\s*(?:public\s+|internal\s+)?(?:abstract\s+|open\s+)?(?:class|interface|object|fun|val|var)\s+([A-Za-z_]\w*)/gm]
    : [
        /^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm,
        /^\s*export\s*\{([^}]+)\}/gm,
      ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[1].includes(',')) {
        for (const part of m[1].split(',')) {
          const name = part.trim().split(/\s+as\s+/).pop()?.trim();
          if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
        }
      } else if (m[1] && /^[A-Za-z_$][\w$]*$/.test(m[1])) {
        names.add(m[1]);
      }
    }
  }
  if (/^\s*export\s+default\b/m.test(text)) names.add('default');
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** markdown 表格单元转义：先反斜杠再竖线，否则 `\|` 会被后续替换再吃掉一层。 */
const cell = (text) => text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

/** 文件首段 JSDoc 的首行，作为人工可读的角色提示；没有就留空。 */
function extractRole(text) {
  const m = /^\s*\/\*\*([\s\S]*?)\*\//m.exec(text);
  if (!m) return '';
  const line = m[1]
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*\*?\s?/, '').trim())
    .find(Boolean);
  return cell((line ?? '').slice(0, 120));
}

const rows = [];
for (const { dir, ext } of ROOTS) {
  const absDir = path.join(ROOT, dir);
  if (!existsSync(absDir)) {
    console.error('✗ 模块地图配置的目录不存在：' + dir);
    process.exit(1);
  }
  for (const file of walk(absDir, ext)) {
    const text = readFileSync(file, 'utf8');
    const exports = extractExports(text, path.extname(file));
    rows.push({
      file: toRel(file),
      exports: exports.length > 0 ? exports.join(', ') : '—',
      role: extractRole(text),
    });
  }
}
rows.sort((a, b) => a.file.localeCompare(b.file));

const lines = [
  '# 模块地图（生成物）',
  '',
  '> 由 node scripts/module-map.mjs 从实现文件生成；不要手改。',
  '> 增删文件或改名后跑 node scripts/module-map.mjs；static 分片的 --check 会拦漂移。',
  '> 角色列取文件首段 JSDoc 的首行，仅作导航提示；行为契约以代码、测试与 ADR 为准。',
  '',
  '| 文件 | 导出 | 角色 |',
  '| --- | --- | --- |',
  ...rows.map((r) => '| ' + r.file + ' | ' + cell(r.exports) + ' | ' + r.role + ' |'),
  '',
  '共 ' + rows.length + ' 个实现文件。',
  '',
];
const expected = lines.join('\n');

/** 检出侧换行不可控（Windows autocrlf=true 会把生成物转成 CRLF），比对前统一成 LF。 */
const normalize = (text) => text.replace(/\r\n/g, '\n');

if (CHECK) {
  const actual = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (normalize(actual) !== normalize(expected)) {
    console.error('✗ 模块地图已过期：docs/agents/module-map.md 与源码不一致。');
    console.error('  处置：node scripts/module-map.mjs，然后把生成物一起提交。');
    process.exit(1);
  }
  console.log('✓ 模块地图：' + rows.length + ' 个实现文件与源码一致');
} else {
  writeFileSync(OUT, expected, 'utf8');
  console.log('✓ 已写入 docs/agents/module-map.md（' + rows.length + ' 个实现文件）');
}
