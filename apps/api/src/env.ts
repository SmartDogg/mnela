import path from 'node:path';

import { resolveDataDir } from '@mnela/llm-providers';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  HTTP_PORT: z.coerce.number().int().positive().default(3000),
  HTTP_HOST: z.string().default('0.0.0.0'),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  COOKIE_SECRET: z.string().min(16).default('mnela-dev-cookie-secret-change-me'),
  SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60 * 24 * 7),

  ADMIN_INITIAL_USERNAME: z.string().min(1).optional(),
  ADMIN_INITIAL_PASSWORD: z.string().min(12).optional(),

  MNELA_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  MNELA_DATA_DIR: z.string().default('./data'),
  /**
   * Where backup .tar.gz files land. In prod a named `mnela-backups`
   * volume is mounted here; in dev the resolver below points it inside
   * the resolved data dir so both CLI (`scripts/backup.sh`) and the UI
   * Backups card write to the same place.
   */
  MNELA_BACKUPS_DIR: z.string().optional(),

  /** Boot-time fallback for the global rate limit when SystemConfig is
   * not yet reachable. Live tuning lives at `api.rateLimit.global`. */
  RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().positive().default(100),

  // Ask Brain (Phase 8) — the api runs the Claude CLI in-process for /ask.
  // It needs the `claude` binary on PATH (installed in Dockerfile.api) and
  // its own MCP config (see claudeMcpConfigPath — a DISTINCT file from the
  // orchestrator's so the two never clobber each other on the shared
  // mnela-data volume). Brain tools reach the CLI over the HTTP MCP server.
  MNELA_CLAUDE_BIN: z.string().default('claude'),
  MNELA_CLAUDE_VAULT_DIR: z.string().optional(),
  MNELA_CLAUDE_MCP_CONFIG: z.string().optional(),
  // Long-form /ask answers stream for minutes; give the subprocess 30 min
  // before the hard kill (was 3 min, which truncated big answers mid-word).
  MNELA_CLAUDE_TIMEOUT_MS: z.coerce.number().int().positive().default(1_800_000),
  // HTTP MCP endpoint the CLI provider points claude at for `mcp__mnela__*`
  // tools. Bearer-authed with MNELA_INTERNAL_TOKEN (scope=mcp).
  MNELA_MCP_HTTP_URL: z.string().default('http://mcp:3010/mcp'),
  MNELA_INTERNAL_TOKEN: z.string().optional(),
  ASK_DUMB_MODE_FTS_LIMIT: z.coerce.number().int().positive().max(20).default(5),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cached: AppEnv | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}

/**
 * Resolves `MNELA_DATA_DIR` relative to the **repo root** (where
 * `pnpm-workspace.yaml` lives), not the per-process cwd. Without this,
 * `pnpm --filter @mnela/api dev` lands in `apps/api/` and `./data`
 * becomes `apps/api/data/` — a nonexistent path that breaks claude
 * subprocess MCP wiring. The walker mirrors `@mnela/llm-providers`
 * `resolveDataDir` so api/orchestrator/worker all share one data dir
 * out of the box (override with an absolute `MNELA_DATA_DIR` for prod).
 */
export function resolvedDataDir(env: AppEnv = loadEnv()): string {
  return path.isAbsolute(env.MNELA_DATA_DIR)
    ? env.MNELA_DATA_DIR
    : resolveDataDir(env.MNELA_DATA_DIR);
}

export function claudeVaultDir(env: AppEnv = loadEnv()): string {
  return env.MNELA_CLAUDE_VAULT_DIR ?? path.resolve(resolvedDataDir(env), 'vault');
}

export function claudeMcpConfigPath(env: AppEnv = loadEnv()): string {
  // NOTE: `api-claude-mcp-config.json`, NOT the orchestrator's
  // `claude-mcp-config.json`. Both apps share the mnela-data volume at
  // /data, but the orchestrator's config spawns a stdio host that only
  // exists in its image; the api uses an HTTP MCP config instead. Distinct
  // filenames keep them from overwriting each other.
  return (
    env.MNELA_CLAUDE_MCP_CONFIG ??
    path.resolve(resolvedDataDir(env), 'claude/api-claude-mcp-config.json')
  );
}

/**
 * Where the backup bundle .tar.gz files live. Mounted in prod as the
 * named `mnela-backups` volume at `/backups`; in dev it defaults to a
 * sibling of MNELA_DATA_DIR so both CLI and UI converge.
 */
export function backupsDir(env: AppEnv = loadEnv()): string {
  if (env.MNELA_BACKUPS_DIR && env.MNELA_BACKUPS_DIR.length > 0) {
    return path.isAbsolute(env.MNELA_BACKUPS_DIR)
      ? env.MNELA_BACKUPS_DIR
      : path.resolve(resolveDataDir(env.MNELA_BACKUPS_DIR));
  }
  return path.resolve(resolvedDataDir(env), '..', 'backups');
}
