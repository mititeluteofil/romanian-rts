#!/usr/bin/env node
/**
 * Antigravity PreToolUse hook for run_command.
 *
 * 1. Hard-denies any `wrangler` (or `cf`) deploy/publish/delete/rollback/secret/versions
 *    command that does NOT explicitly target `--env e2e` (`romanian-rts-e2e`), or that
 *    overrides `--name` / `-n` to anything other than `romanian-rts-e2e`.
 * 2. Forces explicit user confirmation (`force_ask`) before any `git push`
 *    that could update `milestone-1-scaffold` (which triggers CI deployment to
 *    the live `romanian-rts` Worker) or `main` (protected defense-in-depth).
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTECTED_BRANCHES = new Set(['main', 'milestone-1-scaffold']);
const E2E_WORKER_NAME = 'romanian-rts-e2e';
const LAUNCHER_WRAPPERS = new Set(['npx', 'npx.cmd', 'pnpx', 'yarn', 'bunx', 'env', '&', 'call']);
const GIT_GLOBAL_VALUE_FLAGS = new Set([
  '-c',
  '-C',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
]);
const GIT_PUSH_VALUE_FLAGS = new Set(['--repo', '--receive-pack', '--exec', '-o', '--push-option']);
const WRANGLER_SINGLE_MUTATING = new Set(['deploy', 'publish', 'delete', 'rollback']);
const WRANGLER_PAIR_MUTATING = {
  secret: new Set(['put', 'delete', 'bulk']),
  versions: new Set(['upload', 'deploy', 'secret']),
};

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

function stripQuotes(value) {
  return value.replace(/^['"]|['"]$/g, '');
}

function tokenizeArgs(input) {
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(input)) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3] ?? '');
  }
  return tokens;
}

function exeBaseName(token) {
  const base = token.split(/[\\/]/).pop() ?? '';
  return base.replace(/@[^@]+$/, '').toLowerCase();
}

/**
 * Resolve the effective executable name and its argument tokens for a shell segment,
 * skipping leading env assignments (`KEY=VAL`) and launcher wrappers (`npx`, `npm exec`, etc.).
 */
function parseCommandSegment(segment) {
  const tokens = tokenizeArgs(segment);
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
      i += 1;
      continue;
    }
    const base = exeBaseName(tok);
    if (LAUNCHER_WRAPPERS.has(base)) {
      i += 1;
      // Skip wrapper flags like `npx -y` or `npx --yes`
      while (i < tokens.length && (tokens[i].startsWith('-') || tokens[i] === '--')) {
        i += 1;
      }
      continue;
    }
    if ((base === 'npm' || base === 'npm.cmd') && tokens[i + 1]?.toLowerCase() === 'exec') {
      i += 2;
      while (i < tokens.length && (tokens[i].startsWith('-') || tokens[i] === '--')) {
        i += 1;
      }
      continue;
    }
    break;
  }

  if (i >= tokens.length) return null;
  return {
    exe: exeBaseName(tokens[i]),
    args: tokens.slice(i + 1),
  };
}

function extractFlagValues(args, names) {
  const values = [];
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const flag = tok.slice(0, eqIdx).toLowerCase();
      if (names.has(flag)) {
        values.push(stripQuotes(tok.slice(eqIdx + 1)));
      }
    } else if (names.has(tok.toLowerCase()) && i + 1 < args.length) {
      values.push(stripQuotes(args[i + 1]));
      i += 1;
    }
  }
  return values;
}

function isMutatingWranglerArgs(args) {
  const positionals = [];
  const valueFlags = new Set([
    '--env',
    '-e',
    '--name',
    '-n',
    '--config',
    '-c',
    '--outdir',
    '--cwd',
    '--compatibility-date',
    '--var',
  ]);
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === '--') break;
    if (valueFlags.has(tok.toLowerCase())) {
      i += 1;
      continue;
    }
    if (tok.startsWith('-')) continue;
    positionals.push(tok.toLowerCase());
  }

  const first = positionals[0];
  const second = positionals[1];
  if (!first) return false;
  if (WRANGLER_SINGLE_MUTATING.has(first)) return true;
  if (second && WRANGLER_PAIR_MUTATING[first]?.has(second)) return true;
  return false;
}

export function checkWranglerSegment(segment) {
  const parsed = parseCommandSegment(segment);
  if (!parsed) return null;

  const isWrangler =
    parsed.exe === 'wrangler' ||
    parsed.exe === 'wrangler.cmd' ||
    parsed.exe === 'wrangler.exe' ||
    parsed.exe === 'wrangler.ps1';
  const isCf = parsed.exe === 'cf' || parsed.exe === 'cf.exe';

  if (!isWrangler && !isCf) return null;

  const isMutating = isWrangler
    ? isMutatingWranglerArgs(parsed.args)
    : parsed.args.some((t) => !t.startsWith('-') && t.toLowerCase() === 'deploy');
  if (!isMutating) return null;

  const nameValues = extractFlagValues(parsed.args, new Set(['--name', '-n']));
  if (nameValues.some((v) => v.toLowerCase() !== E2E_WORKER_NAME)) {
    return {
      decision: 'deny',
      reason: `Blocked by deploy-safety-guard: overriding \`--name\` / \`-n\` to anything other than \`${E2E_WORKER_NAME}\` can overwrite the live \`romanian-rts\` Worker.`,
    };
  }

  const envValues = extractFlagValues(parsed.args, new Set(['--env', '-e']));
  if (envValues.length > 0 && envValues.every((v) => v === 'e2e')) {
    return null;
  }

  return {
    decision: 'deny',
    reason:
      'Blocked by deploy-safety-guard: live Worker `romanian-rts` is protected. Pass `--env e2e` (or run `npm run deploy:e2e`) to target the isolated `romanian-rts-e2e` Worker instead.',
  };
}

function normalizeRef(rawRef) {
  return stripQuotes(rawRef)
    .replace(/^\+/, '')
    .replace(/^refs\/heads\//, '');
}

function extractPushPositionalTokens(pushArgs) {
  const positional = [];
  for (let i = 0; i < pushArgs.length; i++) {
    const tok = pushArgs[i];
    if (tok === '--') {
      positional.push(...pushArgs.slice(i + 1));
      break;
    }
    if (GIT_PUSH_VALUE_FLAGS.has(tok)) {
      i += 1;
      continue;
    }
    if (tok.startsWith('-')) continue;
    positional.push(tok);
  }
  return positional;
}

export function checkGitPushSegment(segment, cwd, getBranchFn = getCurrentBranch) {
  const parsed = parseCommandSegment(segment);
  if (!parsed || (parsed.exe !== 'git' && parsed.exe !== 'git.exe')) return null;

  // Locate the git subcommand, skipping global options like `-C <dir>` or `-c key=val`.
  let i = 0;
  while (i < parsed.args.length) {
    const tok = parsed.args[i];
    if (GIT_GLOBAL_VALUE_FLAGS.has(tok)) {
      i += 2;
      continue;
    }
    if (tok.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }

  if (parsed.args[i]?.toLowerCase() !== 'push') return null;

  const pushArgs = parsed.args.slice(i + 1);
  const tokens = extractPushPositionalTokens(pushArgs);

  let cachedBranch;
  const resolveBranch = () => {
    if (cachedBranch === undefined) cachedBranch = getBranchFn(cwd);
    return cachedBranch;
  };

  let explicitBranchHit = '';
  const touchesProtectedExplicitly = tokens.some((tok) => {
    const targetRaw = tok.includes(':') ? tok.slice(tok.indexOf(':') + 1) : tok;
    let normalized = normalizeRef(targetRaw);
    if (normalized === 'HEAD') {
      normalized = resolveBranch();
    }
    if (PROTECTED_BRANCHES.has(normalized)) {
      explicitBranchHit = normalized;
      return true;
    }
    return false;
  });

  const pushesAll = pushArgs.some((t) => t === '--all' || t === '--mirror');

  // Bare `git push` or `git push origin` pushes the current branch
  const isImplicitBranchPush = tokens.length <= 1;
  const currentBranch = isImplicitBranchPush ? resolveBranch() : '';
  const touchesProtectedImplicitly =
    isImplicitBranchPush && PROTECTED_BRANCHES.has(currentBranch);

  if (touchesProtectedExplicitly || pushesAll || touchesProtectedImplicitly) {
    const branchLabel = touchesProtectedImplicitly
      ? `current branch \`${currentBranch}\``
      : explicitBranchHit
        ? `protected branch \`${explicitBranchHit}\``
        : 'a protected branch (`milestone-1-scaffold` / `main`)';
    return {
      decision: 'force_ask',
      reason: `Pushing ${branchLabel} can update protected branches (\`milestone-1-scaffold\` triggers live \`romanian-rts\` CI deployment; \`main\` is guarded as defense-in-depth). Confirm explicitly to proceed.`,
    };
  }

  return null;
}

export function evaluateCommand(cmd, cwd, getBranchFn = getCurrentBranch) {
  if (!cmd) return { decision: 'ask' };

  // Split chained or piped shell commands so each segment is checked independently.
  const segments = cmd.split(/(?:&&|\|\||[;\r\n|])/);

  for (const segment of segments) {
    const wranglerBlock = checkWranglerSegment(segment);
    if (wranglerBlock) return wranglerBlock;
  }

  for (const segment of segments) {
    const gitPushAsk = checkGitPushSegment(segment, cwd, getBranchFn);
    if (gitPushAsk) return gitPushAsk;
  }

  return { decision: 'ask' };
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

  const decision = evaluateCommand(cmd, cwd);
  process.stdout.write(`${JSON.stringify(decision)}\n`);
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)).toLowerCase() ===
    path.resolve(process.argv[1]).toLowerCase();

if (isDirectEntry) {
  main();
}
