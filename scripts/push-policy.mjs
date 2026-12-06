#!/usr/bin/env node
/** push-policy.mjs — pre-push：master 只收 *.md / docs/**；功能分支名必须 <type>/<slug>。 */

import { execFileSync } from 'node:child_process';

const ZERO = /^0+$/;
const BRANCH = /^refs\/heads\/(feat|fix|docs|chore|refactor|perf)\/[a-z0-9][a-z0-9._-]*$/;
const DOC_ONLY = /(^|\/)([^/]+\.md$)|^docs\//;

function git(args, input) {
  return execFileSync('git', args, { encoding: 'utf8', input }).trim();
}

function refExists(ref) {
  try {
    git(['rev-parse', '--verify', '--quiet', ref]);
    return true;
  } catch {
    return false;
  }
}

/** 取这次 push 实际新增的提交范围；远端 ref 全 0（新分支）时退到 origin/master 或单提交。 */
function changedFiles(localSha, remoteSha) {
  if (!ZERO.test(remoteSha) && refExists(remoteSha)) {
    return git(['diff', '--name-only', remoteSha + '..' + localSha]).split(/\r?\n/).filter(Boolean);
  }
  const base = refExists('origin/master') ? 'origin/master' : localSha + '^';
  if (refExists(base)) {
    return git(['diff', '--name-only', base + '..' + localSha]).split(/\r?\n/).filter(Boolean);
  }
  return git(['show', '--pretty=format:', '--name-only', localSha]).split(/\r?\n/).filter(Boolean);
}

/** 纯判定，便于单测：返回违规字符串数组。 */
export function classifyPush({ localRef, localSha, remoteRef, files }) {
  const violations = [];
  if (ZERO.test(localSha)) return violations; // 删除分支/标签
  if (remoteRef === 'refs/heads/master' || remoteRef === 'refs/heads/main') {
    const bad = files.filter((file) => !DOC_ONLY.test(file));
    if (bad.length > 0) {
      violations.push(
        '只允许文档（*.md 或 docs/**）直推 master；本次包含 ' + bad.length + ' 个非文档文件：\n' +
          bad.slice(0, 10).map((f) => '    ' + f).join('\n') +
          (bad.length > 10 ? '\n    …' : '') +
          '\n  处置：从最新 master 建 worktree → 分支 → PR，CI 绿后等人工审核。',
      );
    }
  } else if (localRef.startsWith('refs/heads/') && !BRANCH.test(localRef)) {
    violations.push(
      '功能分支名不符合 <type>/<slug>（type = feat|fix|docs|chore|refactor|perf）：' + localRef.replace('refs/heads/', ''),
    );
  }
  return violations;
}

const input = await new Promise((resolve) => {
  let data = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => (data += chunk));
  process.stdin.on('end', () => resolve(data));
});

const lines = input.split(/\r?\n/).filter((line) => line.trim());
const violations = [];
for (const line of lines) {
  const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/);
  const files = ZERO.test(localSha) ? [] : changedFiles(localSha, remoteSha);
  violations.push(...classifyPush({ localRef, localSha, remoteRef, remoteSha, files }));
}

if (violations.length > 0) {
  console.error('✗ push-policy 拒绝本次 push（' + violations.length + ' 条）：\n');
  for (const v of violations) console.error('  ' + v + '\n');
  console.error('  仅本次可绕过：git push --no-verify；不要把它当默认路径。');
  process.exit(1);
}
console.log('✓ push-policy：文档直推 / 分支命名符合仓库规则');
