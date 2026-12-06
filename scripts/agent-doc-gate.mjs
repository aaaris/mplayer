#!/usr/bin/env node
/** agent-doc-gate.mjs — 结构门禁：预算、活文档白名单、存档命名、skill frontmatter、指针闭合、worktree 不入库。 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

const violations = [];
const notes = [];

// 1. 根指令预算
const AGENTS_MAX_BYTES = 7_000;
const CLAUDE_MAX_BYTES = 320;
const agentsBytes = statSync(path.join(ROOT, 'AGENTS.md')).size;
if (agentsBytes > AGENTS_MAX_BYTES) {
  violations.push('AGENTS.md 为 ' + agentsBytes + ' 字节，超过预算 ' + AGENTS_MAX_BYTES + '；把细节推到按需文档');
}
const claudeBytes = statSync(path.join(ROOT, 'CLAUDE.md')).size;
if (claudeBytes > CLAUDE_MAX_BYTES) violations.push('CLAUDE.md 为 ' + claudeBytes + ' 字节；它只应保留 @AGENTS.md 导入');
if (!read('CLAUDE.md').includes('@AGENTS.md')) violations.push('CLAUDE.md 缺少 @AGENTS.md 导入');
notes.push('AGENTS.md ' + agentsBytes + ' B / CLAUDE.md ' + claudeBytes + ' B');

// 2. 活文档白名单
const LIVE_WHITELIST = new Set([
  'architecture.md',
  'domain.md',
  'git-workflow.md',
  'issue-tracker.md',
  'testing.md',
  'tier3-manifest.md',
  'triage-labels.md',
  'module-map.md',
]);
for (const name of readdirSync(path.join(ROOT, 'docs/agents')).filter((n) => n.endsWith('.md'))) {
  if (!LIVE_WHITELIST.has(name)) violations.push('docs/agents/' + name + ' 未登记为活文档；要么加白名单并长期维护，要么移入带日期的存档目录');
}

// 3. 存档命名（两个历史遗留先登记，避免改旧文件里的引用）
const ARCHIVE_ALLOW = new Set([
  'docs/specs/discovery-page-v2.md', // 2026-08-01 创建，早于命名约定；历史链接仍引用旧名
  'docs/specs/ui-refactor-guide.md', // 2026-08-24 创建，早于命名约定；ADR/规格仍引用旧名
]);
for (const dir of ['docs/adr', 'docs/specs', 'docs/research', 'docs/wayfinder']) {
  for (const name of readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.md'))) {
    const rel = dir + '/' + name;
    if (name === 'README.md' || ARCHIVE_ALLOW.has(rel)) continue;
    if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.test(name)) {
      violations.push(rel + ' 缺少 YYYY-MM-DD- 前缀（存档类命名约定）');
    }
  }
}

// 4. skill frontmatter
const skillsDir = path.join(ROOT, '.agents/skills');
for (const dir of readdirSync(skillsDir).filter((n) => statSync(path.join(skillsDir, n)).isDirectory())) {
  const file = path.join(skillsDir, dir, 'SKILL.md');
  if (!existsSync(file)) {
    violations.push('.agents/skills/' + dir + ' 缺少 SKILL.md');
    continue;
  }
  const text = readFileSync(file, 'utf8');
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!fm) {
    violations.push('.agents/skills/' + dir + '/SKILL.md 缺少 frontmatter');
    continue;
  }
  const name = /^name:\s*(.+)$/m.exec(fm[1])?.[1]?.trim();
  const description = /^description:\s*(.+)$/m.exec(fm[1])?.[1]?.trim();
  if (name !== dir) violations.push('.agents/skills/' + dir + ' 的 frontmatter name 必须与目录一致（当前：' + (name ?? '空') + '）');
  if (!description) violations.push('.agents/skills/' + dir + ' 的 description 为空');
  else if (description.length > 240) violations.push('.agents/skills/' + dir + ' 的 description 超过 240 字符（' + description.length + '）');
  if (text.replace(fm[0], '').trim().length === 0) violations.push('.agents/skills/' + dir + '/SKILL.md 正文为空');
}

// 5. AGENTS.md 的路径指针 + 活文档相对链接
const PATH_TOKEN = /`((?:docs|scripts|\.agents)\/[^`\s]+|(?:AGENTS|CLAUDE|GLOSSARY|CODING_STANDARDS|README)\.md)`/g;
let m;
while ((m = PATH_TOKEN.exec(read('AGENTS.md'))) !== null) {
  const token = m[1].replace(/[，。；、)）]+$/, '');
  if (token.includes('{') || token.includes('<')) continue;
  if (!existsSync(path.join(ROOT, token))) violations.push('AGENTS.md 指向不存在的路径：' + token);
}
const LINK_RE = /\]\(([^)]+)\)/g;
for (const name of readdirSync(path.join(ROOT, 'docs/agents')).filter((n) => n.endsWith('.md'))) {
  const rel = 'docs/agents/' + name;
  const text = read(rel);
  let link;
  while ((link = LINK_RE.exec(text)) !== null) {
    const target = link[1].trim().split('#')[0];
    if (!target || /^(https?:|mailto:|#)/.test(target)) continue;
    const abs = path.resolve(path.dirname(path.join(ROOT, rel)), target);
    if (!existsSync(abs)) violations.push(rel + ' 的相对链接不存在：' + target);
  }
}

// 6. 会话 worktree 不进入版本库
try {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  for (const file of tracked) {
    if (file === '.agents/worktrees' || file.startsWith('.agents/worktrees/') ||
        file === '.claude/worktrees' || file.startsWith('.claude/worktrees/') ||
        file === '.dsh-worktrees' || file.startsWith('.dsh-worktrees/')) {
      violations.push('会话 worktree 被跟踪：' + file);
    }
  }
  notes.push('git ls-files ' + tracked.length + ' 个路径');
} catch {
  notes.push('git ls-files 跳过（无 git）');
}

if (violations.length > 0) {
  console.error('✗ agent 文档门禁未过（' + violations.length + ' 条）：\n');
  for (const v of violations) console.error('  ' + v);
  console.error('\n  处置：删掉重复/过时指针，或把规则做进脚本/测试；结构规则见 docs/agents/domain.md。');
  process.exit(1);
}
console.log('✓ agent 文档门禁：' + notes.join('；') + '；活文档 ' + LIVE_WHITELIST.size + ' 份白名单，skill frontmatter 合法');
