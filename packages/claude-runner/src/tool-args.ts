import type { RunOptions } from './types.js';

export function toolArgs(options: RunOptions): string[] {
  const args = [
    '--strict-mcp-config',
    '--no-session-persistence',
    '--setting-sources',
    'user',
    '--permission-mode',
    'dontAsk',
    '--tools',
    options.imagePath ? 'Read' : '',
  ];
  // Native Claude Code handles argument-scoped Read permissions in vision jobs.
  const allowed = [...(options.allowedTools ?? [])];
  if (options.imagePath) allowed.push(`Read(/${options.imagePath})`);
  if (allowed.length) args.push('--allowedTools', allowed.join(','));
  return args;
}

export function claudeEnv(options: RunOptions): NodeJS.ProcessEnv {
  const names = [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'LANG',
    'LC_ALL',
    'TERM',
    'TMPDIR',
    'SystemRoot',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'CLAUDE_CONFIG_DIR',
    'ANTHROPIC_API_KEY',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'NODE_EXTRA_CA_CERTS',
  ];
  const inherited = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  return { ...inherited, ...options.env, CLAUDE_CODE_MAX_RETRIES: '0' };
}
