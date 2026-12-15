import { PHASE_5_TOOLS } from '@mnela/mcp-tools';
/**
 * ProvidersService — instantiates `LLMProvider` objects from the LlmProvider
 * table (or from the built-in claude-cli sentinel) and resolves the right
 * provider for a given feature key.
 *
 * The router is intentionally tiny: read SystemConfig keys
 *   providers.<feature> → providers.default → BUILTIN_CLAUDE_CLI_ID
 * and instantiate. Builds are cheap (just constructor calls) and we don't
 * cache across requests so an admin tweak takes effect immediately.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { LlmProviderRepository, SystemConfigRepository } from '@mnela/db';
import {
  AnthropicApiProvider,
  BUILTIN_CLAUDE_CLI_ID,
  ClaudeCliProvider,
  type ClaudeCliRuntime,
  createKeystore,
  type Keystore,
  type LLMProvider,
  openProviderExtra,
  OpenAiCompatibleProvider,
  OpenAiResponsesProvider,
  type ProviderConfig,
  resolveDataDir,
  sealProviderExtra,
} from '@mnela/llm-providers';
import type { Prisma } from '@prisma/client';
import { readRegistryValue } from '@mnela/core';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { type AppEnv, claudeMcpConfigPath, claudeVaultDir, loadEnv } from '../../env.js';

export type FeatureKey = 'ask' | 'enrichment' | 'vision' | 'projectContext';

export const FEATURE_CONFIG_KEYS: Record<FeatureKey, string> = {
  ask: 'providers.ask',
  enrichment: 'providers.enrichment',
  vision: 'providers.vision',
  projectContext: 'providers.projectContext',
};

@Injectable()
export class ProvidersService implements OnModuleInit {
  private readonly logger = new Logger(ProvidersService.name);
  private keystore!: Keystore;
  private runtime!: ClaudeCliRuntime;

  constructor(
    private readonly providersRepo: LlmProviderRepository,
    private readonly systemConfig: SystemConfigRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    const env = loadEnv();
    this.keystore = await createKeystore({
      envSecret: process.env['MNELA_PROVIDER_SECRET'],
      dataDir: resolveDataDir(env.MNELA_DATA_DIR),
    });
    this.runtime = {
      bin: env.MNELA_CLAUDE_BIN,
      mcpConfig: claudeMcpConfigPath(env),
      allowedTools: PHASE_5_TOOLS.filter(({ scope }) => scope === 'read_only').map(
        (tool) => `mcp__mnela__${tool.name}`,
      ),
      addDirs: [claudeVaultDir(env)],
      timeoutMs: env.MNELA_CLAUDE_TIMEOUT_MS,
      envForward: {
        MNELA_DATA_DIR: env.MNELA_DATA_DIR,
        MNELA_LOG_LEVEL: env.MNELA_LOG_LEVEL,
      },
    };
    this.logger.log(
      `provider keystore: source=${this.keystore.source}${this.keystore.keyPath ? ` path=${this.keystore.keyPath}` : ''}`,
    );
    for (const provider of await this.providersRepo.list()) {
      const extra = provider.extra;
      if (extra && typeof extra === 'object' && !Array.isArray(extra) && 'headers' in extra) {
        await this.providersRepo.replaceExtraIfUnchanged(
          provider.id,
          extra,
          sealProviderExtra(this.keystore, extra) as Prisma.InputJsonValue,
        );
      }
    }
    await this.ensureAskMcpConfig(env);
  }

  /**
   * Write the MCP config the built-in CLI provider hands to
   * `claude --mcp-config`. The api runs the Claude CLI in-process for /ask,
   * and the CLI subprocess can't call our in-process tools — so it reaches
   * the `mcp__mnela__*` tools over the HTTP MCP server (mnela-mcp), Bearer-
   * authed with MNELA_INTERNAL_TOKEN (scope=mcp). Rewritten every boot so a
   * rotated token / moved URL self-heals. Best-effort: a failure here only
   * downgrades /ask (no brain tools) — it must never block api startup.
   */
  private async ensureAskMcpConfig(env: AppEnv): Promise<void> {
    try {
      const configPath = claudeMcpConfigPath(env);
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      await fs.mkdir(claudeVaultDir(env), { recursive: true });
      if (!env.MNELA_INTERNAL_TOKEN) {
        this.logger.warn(
          'MNELA_INTERNAL_TOKEN unset — /ask CLI will answer without brain (mcp__mnela__*) tools. ' +
            'Issue an mcp-scoped token (scripts/issue-bootstrap-token.mjs) and set MNELA_INTERNAL_TOKEN.',
        );
        await fs.rm(configPath, { force: true });
        return;
      }
      const config = {
        mcpServers: {
          mnela: {
            type: 'http',
            url: env.MNELA_MCP_HTTP_URL,
            headers: { Authorization: `Bearer ${env.MNELA_INTERNAL_TOKEN}` },
          },
        },
      };
      await fs.rm(configPath, { force: true });
      await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
      this.logger.log(`ask MCP config written: ${configPath} → ${env.MNELA_MCP_HTTP_URL}`);
    } catch (err) {
      this.logger.error(
        `failed to write ask MCP config: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Built-in always-on Claude CLI provider — never persisted. */
  builtinCliProvider(): ClaudeCliProvider {
    return new ClaudeCliProvider(this.runtime);
  }

  /** Listing for the admin UI. Includes a virtual `builtin:claude-cli` row. */
  async listAll(): Promise<{ row: ProviderConfig; builtin: boolean }[]> {
    const rows = await this.providersRepo.list();
    const out: { row: ProviderConfig; builtin: boolean }[] = [
      { row: this.builtinCliProvider().config, builtin: true },
    ];
    for (const r of rows) {
      out.push({ row: this.decode(r), builtin: false });
    }
    return out;
  }

  async findById(id: string): Promise<ProviderConfig | null> {
    if (id === BUILTIN_CLAUDE_CLI_ID) return this.builtinCliProvider().config;
    const row = await this.providersRepo.findById(id);
    return row ? this.decode(row) : null;
  }

  async getKeystore(): Promise<Keystore> {
    return this.keystore;
  }

  /**
   * Materialise a provider instance for `id`. Falls back to the built-in
   * Claude CLI if the row is missing or the dynamic import (Anthropic SDK)
   * fails — we never want a routing miss to break /ask.
   */
  async build(id: string): Promise<LLMProvider> {
    if (id === BUILTIN_CLAUDE_CLI_ID) return this.builtinCliProvider();
    const row = await this.providersRepo.findById(id);
    if (!row) {
      this.logger.warn(`provider ${id} not found — falling back to built-in claude-cli`);
      return this.builtinCliProvider();
    }
    const config = this.decode(row);
    try {
      switch (config.kind) {
        case 'claude_cli':
          return this.builtinCliProvider();
        case 'anthropic_api':
          return new AnthropicApiProvider(config);
        case 'openai_responses':
          return new OpenAiResponsesProvider(config);
        case 'openai_compat':
          return new OpenAiCompatibleProvider(config);
      }
    } catch (err) {
      this.logger.error(
        `failed to instantiate provider ${id}: ${err instanceof Error ? err.message : String(err)}; falling back to built-in claude-cli`,
      );
      return this.builtinCliProvider();
    }
  }

  /**
   * Resolve a provider for a feature. SystemConfig is consulted in order:
   *   providers.<feature> → providers.default → BUILTIN.
   * Empty / unknown / deleted ids fall back gracefully.
   */
  async resolveForFeature(feature: FeatureKey): Promise<LLMProvider> {
    const perFeature = await readRegistryValue<string>(
      this.systemConfig,
      FEATURE_CONFIG_KEYS[feature],
    );
    if (perFeature && perFeature.length > 0) {
      return this.build(perFeature);
    }
    const defaultId = await readRegistryValue<string>(this.systemConfig, 'providers.default');
    if (defaultId && defaultId.length > 0) {
      return this.build(defaultId);
    }
    return this.builtinCliProvider();
  }

  /** Map a DB row → decrypted ProviderConfig consumed by the provider classes. */
  private decode(row: {
    id: string;
    name: string;
    kind: string;
    model: string;
    baseUrl: string | null;
    /** Prisma 6 returns Bytes as Uint8Array; we widen here and wrap once below. */
    apiKeyEnc: Uint8Array | null;
    extra: unknown;
  }): ProviderConfig {
    const out: ProviderConfig = {
      id: row.id,
      name: row.name,
      kind: row.kind as ProviderConfig['kind'],
      model: row.model,
    };
    if (row.baseUrl) out.baseUrl = row.baseUrl;
    if (row.apiKeyEnc) {
      try {
        out.apiKey = this.keystore.decrypt(Buffer.from(row.apiKeyEnc));
      } catch (err) {
        this.logger.error(
          `failed to decrypt apiKey for provider ${row.id}: ${err instanceof Error ? err.message : String(err)} — provider will fail at call time`,
        );
      }
    }
    if (row.extra && typeof row.extra === 'object' && !Array.isArray(row.extra)) {
      try {
        out.extra = openProviderExtra(this.keystore, row.extra as Record<string, unknown>);
      } catch {
        this.logger.error(`Failed to decrypt headers for provider ${row.id}`);
      }
    }
    return out;
  }
}
