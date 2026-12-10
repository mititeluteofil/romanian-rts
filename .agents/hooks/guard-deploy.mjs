#!/usr/bin/env node
/**
 * Antigravity PreToolUse hook for run_command.
 *
 * 1. Hard-denies any `wrangler` deploy/publish/delete/rollback/secret command
 *    that does NOT explicitly target `--env e2e` (`romanian-rts-e2e`).
 * 2. Forces explicit user confirmation (`force_ask`) before any `git push`
 *    that could update `main` or `milestone-1-scaffold` (which trigger CI
 *    deploys to the live `romanian-rts` Worker).
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';

const PROTECTED_BRANCHES = new Set(['main', 'milestone-1-scaffold']);

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function getCurrentBranch(cwd) {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function hasOnlyE2eEnvFlag(segment) {
  const envMatches = [...segment.matchAll(/(?:^|\s)(?:--env|-e)(?:=|\s+)([^\s;&|]+)/gi)];
  if (envMatches.length === 0) return false;
  return envMatches.every((m) => m[1]?.replace(/^['"]|['"]$/g, '') === 'e2e');
}

function checkWranglerSegment(segment) {
  if (!/\bwrangler\b/i.test(segment)) return null;

  const isMutating =
    /\bwrangler\b[\s\S]*\b(deploy|publish|delete|rollback|secret\s+(?:put|delete)|versions\s+(?:deploy|secret))\b/i.test(
      segment,
    );
  if (!isMutating) return null;

  if (hasOnlyE2eEnvFlag(segment)) return null;

  return {
    decision: 'deny',
    reason:
      'Blocked by deploy-safety-guard: live Worker `romanian-rts` is protected. Pass `--env e2e` (or run `npm run deploy:e2e`) to target the isolated `romanian-rts-e2e` Worker instead.',
  };
}

function checkGitPushSegment(segment, cwd) {
  if (!/\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+push\b/i.test(segment)) return null;

  // Inspect explicit arguments after `push`
  const afterPush = segment.replace(/^[\s\S]*?\bpush\b/i, '').trim();
  const tokens = afterPush
    .split(/\s+/)
    .filter(Boolean)
    .filter((t) => !t.startsWith('-'));

  const touchesProtectedExplicitly = tokens.some((tok) => {
    // Handle refspecs like `local:remote` or `refs/heads/main`
    const target = tok.includes(':') ? tok.split(':').pop() ?? '' : tok;
    const normalized = target.replace(/^refs\/heads\//, '');
    return PROTECTED_BRANCHES.has(normalized);
  });

  const pushesAll = /\s(--all|--mirror)\b/.test(` ${afterPush}`);

  // Bare `git push` or `git push origin` pushes the current branch
  const isImplicitBranchPush = tokens.length <= 1;
  const currentBranch = isImplicitBranchPush ? getCurrentBranch(cwd) : '';
  const touchesProtectedImplicitly =
    isImplicitBranchPush && PROTECTED_BRANCHES.has(currentBranch);

  if (touchesProtectedExplicitly || pushesAll || touchesProtectedImplicitly) {
    const branchLabel = touchesProtectedImplicitly
      ? `current branch \`${currentBranch}\``
      : 'a protected live branch (`main` / `milestone-1-scaffold`)';
    return {
      decision: 'force_ask',
      reason: `Pushing ${branchLabel} triggers GitHub Actions deployment to the live \`romanian-rts\` Worker (used by friends). Confirm explicitly to proceed.`,
    };
  }

  return null;
}

const PASS_THROUGH = JSON.stringify({ decision: 'ask' }) + '\n';

function main() {
  const raw = readStdin();
  if (!raw.trim()) {
    process.stdout.write(PASS_THROUGH);
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stdout.write(PASS_THROUGH);
    return;
  }

  const args = payload?.toolCall?.args ?? {};
  const cmd = String(args.CommandLine ?? args.commandLine ?? '');
  const cwd = payload?.cwd ?? payload?.workspacePaths?.[0];

  if (!cmd) {
    process.stdout.write(PASS_THROUGH);
    return;
  }

  // Split chained shell commands so each segment is checked independently
  const segments = cmd.split(/(?:&&|\|\||;|\r?\n)/);

  for (const segment of segments) {
    const wranglerBlock = checkWranglerSegment(segment);
    if (wranglerBlock) {
      process.stdout.write(`${JSON.stringify(wranglerBlock)}\n`);
      return;
    }
  }

  for (const segment of segments) {
    const gitPushAsk = checkGitPushSegment(segment, cwd);
    if (gitPushAsk) {
      process.stdout.write(`${JSON.stringify(gitPushAsk)}\n`);
      return;
    }
  }

  process.stdout.write(PASS_THROUGH);
}

main();
