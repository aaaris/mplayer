#!/usr/bin/env node
/** node-test.mjs — 跑仓库里所有 node:test 套件（scripts/ 与 skill 自带判据），单个入口，见 verify.mjs 的 static 分片。 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 套件位置：仓库脚本 + 各 skill 自带的判据模块（skill 里的纯判据也要有人跑，否则同样会腐烂）。 */
const SUITE_DIRS = ['scripts/__tests__', '.agents/skills'];

function collectTests(absDir, out = []) {
  if (!existsSync(absDir)) return out;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      collectTests(abs, out);
    } else if (entry.name.endsWith('.test.js')) {
      out.push(abs);
    }
  }
  return out;
}

const files = SUITE_DIRS.flatMap((rel) => collectTests(path.join(ROOT, rel))).sort();
if (files.length === 0) {
  console.error('✗ 没有找到任何 node:test 套件（配置过期？）');
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...files], { cwd: ROOT, stdio: 'inherit' });
if (res.error) {
  console.error('✗ node --test 起不来：' + res.error.message);
  process.exit(1);
}
process.exit(res.status ?? 1);
