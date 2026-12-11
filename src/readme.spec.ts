import { readFileSync } from 'node:fs';

import { formatUsd, LIMITS, scanPriceMicroUsd, STARTER_ANALYZERS } from '#vendor/shared';
import { MCP_RUN_AUDIT_WAIT_SECONDS } from '#vendor/shared-mcp-setup';
import { describe, expect, it } from 'vitest';

import { DEFAULT_POLL_INTERVAL_MS } from './server.js';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

describe('README', () => {
  it('describes the starter checks and their price from the shared profile', () => {
    const line = readme.split('\n').find((l) => l.startsWith('- `vetkit_run_audit`:'));
    expect(line).toBeDefined();
    const checks = STARTER_ANALYZERS.map((id) => `\`${id}\``);
    const listed = `${checks.slice(0, -1).join(', ')} and ${checks.at(-1)}`;
    expect(line).toContain(
      `runs the starter checks (${listed}) without media files for ${formatUsd(scanPriceMicroUsd(STARTER_ANALYZERS, true))}`,
    );
  });

  it('states the audit time limits of the worker instead of a typical duration', () => {
    const section = readme.split('### Long-running audits')[1]?.split('\n## ')[0] ?? '';
    expect(section).toContain(
      `Each run stops at the ${LIMITS.auditWallClockMs / 60_000}-minute limit; time waiting in the queue and automatic retries after a temporary error are not included.`,
    );
    expect(section).not.toMatch(/usually|most audits|typically/i);
  });

  it('quotes the default wait and the polling interval of vetkit_run_audit', () => {
    const line = readme.split('\n').find((l) => l.startsWith('- `vetkit_run_audit`:'));
    expect(line).toContain(`(\`wait\`, \`timeoutSeconds\` = ${MCP_RUN_AUDIT_WAIT_SECONDS.default})`);
    const section = readme.split('### Long-running audits')[1]?.split('\n## ')[0] ?? '';
    expect(section).toContain(`polls every ${DEFAULT_POLL_INTERVAL_MS / 1000} seconds`);
  });
});
