import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM .mjs hook script has no .d.ts declaration file
import { evaluateCommand } from '../.agents/hooks/guard-deploy.mjs';

const HOOK_PATH = path.resolve(process.cwd(), '.agents/hooks/guard-deploy.mjs');

describe('deploy-safety-guard hook (.agents/hooks/guard-deploy.mjs)', () => {
  describe('Wrangler & cf CLI deploy protection', () => {
    it('denies mutating wrangler commands without --env e2e', () => {
      const blocked = [
        'npx wrangler deploy',
        'npx wrangler@4 deploy',
        'npm exec -- wrangler deploy',
        './node_modules/.bin/wrangler.cmd deploy',
        'wrangler.cmd deploy',
        'wrangler publish',
        'wrangler delete',
        'wrangler rollback',
        'wrangler secret put API_KEY',
        'wrangler secret delete API_KEY',
        'wrangler secret bulk secrets.json',
        'wrangler versions upload',
        'wrangler versions deploy',
        'wrangler deploy --env prod',
        'wrangler deploy --env e2e --env prod',
        'echo --env e2e | npx wrangler deploy',
        'wrangler deploy --env e2e --name romanian-rts',
        'wrangler deploy --env e2e -n romanian-rts',
        'wrangler deploy --env e2e --name="romanian-rts"',
        'cf deploy',
        'cf.exe deploy',
      ];
      for (const cmd of blocked) {
        const res = evaluateCommand(cmd, process.cwd(), () => 'feat/test');
        expect(res.decision, `expected deny for: ${cmd}`).toBe('deny');
      }
    });

    it('passes through --env e2e commands and non-mutating commands', () => {
      const allowed = [
        'npx wrangler deploy --env e2e',
        'wrangler deploy --env=e2e --dry-run',
        'wrangler deploy -e e2e --name romanian-rts-e2e',
        'wrangler versions upload --env e2e',
        'wrangler whoami',
        'npm run deploy:e2e',
        'npm run verify',
        'git add .agents/hooks/guard-deploy.mjs .agents/skills/cloudflare-e2e/scripts/run-e2e-cf.mjs .github/workflows/deploy.yml',
        'git commit -m "fix wrangler deploy and cf deploy guard"',
      ];
      for (const cmd of allowed) {
        const res = evaluateCommand(cmd, process.cwd(), () => 'feat/test');
        expect(res.decision, `expected ask pass-through for: ${cmd}`).toBe('ask');
      }
    });
  });

  describe('Protected branch git push gating', () => {
    it('forces confirmation on explicit, forced, quoted, HEAD, and Windows git.exe pushes to protected branches', () => {
      const protectedCases: Array<{ cmd: string; branch: string }> = [
        { cmd: 'git push origin main', branch: 'feat/test' },
        { cmd: 'git push origin milestone-1-scaffold', branch: 'feat/test' },
        { cmd: 'git push origin +main', branch: 'feat/test' },
        { cmd: 'git push origin +milestone-1-scaffold', branch: 'feat/test' },
        { cmd: 'git push origin +refs/heads/main', branch: 'feat/test' },
        { cmd: 'git push origin "main"', branch: 'feat/test' },
        { cmd: "git push origin 'milestone-1-scaffold'", branch: 'feat/test' },
        { cmd: 'git push origin feat/x:milestone-1-scaffold', branch: 'feat/x' },
        { cmd: 'git push origin HEAD:refs/heads/main', branch: 'feat/x' },
        { cmd: 'git push origin :main', branch: 'feat/x' },
        { cmd: 'git push --delete origin main', branch: 'feat/x' },
        { cmd: 'git push --all', branch: 'feat/x' },
        { cmd: 'git push --mirror origin', branch: 'feat/x' },
        { cmd: 'git push', branch: 'milestone-1-scaffold' },
        { cmd: 'git push origin', branch: 'main' },
        { cmd: 'git push origin HEAD', branch: 'milestone-1-scaffold' },
        { cmd: 'git push -u origin HEAD', branch: 'main' },
        { cmd: 'git push origin +HEAD', branch: 'milestone-1-scaffold' },
        { cmd: 'git push origin feat/x:HEAD', branch: 'milestone-1-scaffold' },
        { cmd: 'git.exe push origin milestone-1-scaffold', branch: 'feat/x' },
        { cmd: 'git -C repo push origin main', branch: 'feat/x' },
      ];

      for (const { cmd, branch } of protectedCases) {
        const res = evaluateCommand(cmd, process.cwd(), () => branch);
        expect(res.decision, `expected force_ask for: ${cmd} (on ${branch})`).toBe('force_ask');
      }
    });

    it('passes through feature-branch pushes (including HEAD on a feature branch)', () => {
      const featureCases = [
        'git push -u origin feat/ai-workflow',
        'git push origin HEAD',
        'git push -u origin HEAD',
        'git push origin +feat/fix-1',
        'git push origin HEAD:feat/fix-1',
        'git push --force-with-lease origin fix/ai-workflow-review',
        'git status',
      ];
      for (const cmd of featureCases) {
        const res = evaluateCommand(cmd, process.cwd(), () => 'fix/ai-workflow-review');
        expect(res.decision, `expected ask pass-through for: ${cmd}`).toBe('ask');
      }
    });
  });

  describe('CLI stdin/stdout hook protocol', () => {
    it('outputs valid JSON with explicit decision when invoked as a subprocess', () => {
      const runHook = (commandLine: string) => {
        const stdout = execFileSync(process.execPath, [HOOK_PATH], {
          input: JSON.stringify({ toolCall: { args: { CommandLine: commandLine } } }),
          encoding: 'utf8',
        });
        return JSON.parse(stdout) as { decision: string; reason?: string };
      };

      expect(runHook('npx wrangler deploy').decision).toBe('deny');
      expect(runHook('npx wrangler deploy --env e2e').decision).toBe('ask');
      expect(runHook('git push origin milestone-1-scaffold').decision).toBe('force_ask');
      expect(runHook('git status').decision).toBe('ask');
    });
  });
});
