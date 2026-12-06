#!/usr/bin/env node
/** agent-doc-gate.mjs — 结构门禁：预算、活文档白名单、存档命名、skill frontmatter、指针闭合、worktree 不入库。 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

const SKIP_DIRS = new Set(['node_modules', '__tests__', '__mocks__', 'dist', '.git', 'worktrees']);

const toRel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
/** 活文档遍历：跳过依赖与生成物目录，递归取 .md。 */
function walkMarkdown(absPath, out = []) {
  if (!existsSync(absPath)) return out;
  if (statSync(absPath).isFile()) { if (absPath.endsWith('.md')) out.push(absPath); return out; }
  for (const entry of readdirSync(absPath, { withFileTypes: true })) {
    const abs = path.join(absPath, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walkMarkdown(abs, out); }
    else if (entry.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

const violations = [];
const notes = [];

// 1. 根指令预算
const AGENTS_MAX_BYTES = 3_000;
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
/**
 * 活文档白名单。`domain.md` / `triage-labels.md` / `issue-tracker.md` 的契约小节被外部 skill 读取
 * （`/setup-matt-pocock-skills` 硬编码了这三条路径），不是本仓自选的散文——别按「没人读」删。
 */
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

// 2b. skill 契约文件必须存在且保住被读取的那几节（外部 skill 按固定路径/固定字面读，删了就静默失效）
/** `/setup-matt-pocock-skills` 硬编码这三条路径；缺失 = 已安装的 skill 读不到，且不会报错。 */
const SKILL_CONTRACT_FILES = ['docs/agents/domain.md', 'docs/agents/triage-labels.md', 'docs/agents/issue-tracker.md'];
/** issue-tracker.md 里被 skill 当接口读的字面：`/triage` 读 flag，wayfinder 系列读小节标题。 */
const ISSUE_TRACKER_CONTRACT = [
  ['PRs as a request surface:', '/triage 读这行标志'],
  ['When a skill says "publish to the issue tracker"', 'skill 的「发布到 issue tracker」路由'],
  ['When a skill says "fetch the relevant ticket"', 'skill 的「取相关票」路由'],
  ['## Wayfinding operations', '/wayfinder 的操作协议'],
];
for (const rel of SKILL_CONTRACT_FILES) {
  if (!existsSync(path.join(ROOT, rel))) violations.push(rel + ' 被外部 skill 按固定路径读取，不能删');
}
if (existsSync(path.join(ROOT, 'docs/agents/issue-tracker.md'))) {
  const text = read('docs/agents/issue-tracker.md');
  for (const [needle, why] of ISSUE_TRACKER_CONTRACT) {
    if (!text.includes(needle)) violations.push('docs/agents/issue-tracker.md 缺「' + needle + '」——' + why + '；删这节等于让 skill 静默失效');
  }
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

// 5b. 活文档里点名的命令与文件必须真实存在（散文没人执行，会悄悄腐烂——实测 README 的 npm run start 已不存在）
const COMMAND_DOCS = ['AGENTS.md', 'README.md', 'README.en.md', 'GLOSSARY.md', 'CODING_STANDARDS.md', 'docs/agents', '.agents/skills'];
const NPM_RUN = /npm run ([\w:-]+)/g;
const FILE_TOKEN = /`((?:src|packages|scripts|docs|e2e|resources|public|\.agents|\.github)\/[^`\s]*\.[a-z]{1,5})`/g;
const NOT_A_REFERENCE = /不存在|别写|不要写|没有这个|未接/;
const REF_ALLOW = new Map([
  ['e2e/screenshots/', 'Playwright 运行时产物目录，不入库'],
  ['e2e/artifacts/', 'Playwright 运行时产物目录，不入库'],
  ['packages/mobile/.expo/dev/logs/start.log', 'Metro 运行时日志，不入库'],
]);

const knownScripts = new Set(Object.keys(JSON.parse(read('package.json')).scripts ?? {}));
for (const dir of ['packages/core', 'packages/mobile', 'packages/desktop']) {
  const file = dir + '/package.json';
  if (existsSync(path.join(ROOT, file))) for (const name of Object.keys(JSON.parse(read(file)).scripts ?? {})) knownScripts.add(name);
}
for (const doc of COMMAND_DOCS.flatMap((rel) => walkMarkdown(path.join(ROOT, rel)))) {
  const rel = toRel(doc);
  readFileSync(doc, 'utf8').split(/\r?\n/).forEach((line, i) => {
    if (NOT_A_REFERENCE.test(line)) return;
    for (const [, name] of line.matchAll(NPM_RUN)) {
      if (!knownScripts.has(name)) violations.push(rel + ':' + (i + 1) + '  点名了不存在的脚本：npm run ' + name);
    }
    for (const [, token] of line.matchAll(FILE_TOKEN)) {
      const ref = token.replace(/[，。；、)）:：,]+$/, '');
      if (REF_ALLOW.has(ref) || ref.includes('*') || ref.includes('{')) continue;
      if (!existsSync(path.join(ROOT, ref))) violations.push(rel + ':' + (i + 1) + '  点名了不存在的文件：' + ref);
    }
  });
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
  console.error('\n  处置：删掉重复/过时指针，或把规则做进本门禁；结构规则就写在本文件的检查项里。');
  process.exit(1);
}
console.log('✓ agent 文档门禁：' + notes.join('；') + '；活文档 ' + LIVE_WHITELIST.size + ' 份白名单，skill frontmatter 合法');
