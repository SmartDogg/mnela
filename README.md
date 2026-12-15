# Mnela — The Open-Source Memory Layer for AI Agents

Mnela gives Codex, Claude Code, Cursor and other MCP clients a shared, self-hosted project memory. Save the decision behind a change, record what a session verified, and hand off unfinished work with the files, branch and next steps another agent needs.

[Install](#install) · [Connect an agent](docs/MCP_INTEGRATION.md) · [Architecture and audit](docs/AUDIT.md) · [Roadmap](docs/ROADMAP.md)

![Session handoff from Codex to Claude Code in the Mnela browser demo](docs/assets/session-handoff.gif)

## What you can do

- **Switch agents mid-task.** Publish a checkpoint in one client, then claim, release or complete it through another. A version check prevents concurrent claims and an expired claim becomes available again.
- **Keep memory scoped to a project.** Issue separate read or write credentials for each client and project. Both agents can share the same project without gaining access to other projects or your personal archive.
- **Recall the useful part.** PostgreSQL ranks titles and summaries. Agents get short previews with source IDs and request details when needed. Retrieval runs without a model key, embedding service or hosted Mnela account.
- **Keep your existing archive.** Mnela still imports chats and documents, supports hybrid search and the knowledge graph, and offers optional LLM-backed enrichment and Ask. These use the existing operator interface and credentials.

## Install

On a Linux host with Docker Engine and Compose:

```bash
git clone https://github.com/SmartDogg/mnela.git
cd mnela
sudo bash scripts/install.sh --no-claude
```

The installer walks through TLS and stack setup. The release pipeline builds images for Linux AMD64 and ARM64. Use [the deployment guide](DEPLOYMENT.md) for an existing instance, a reverse proxy, or source builds.

Open the dashboard and create a project. In **Admin → System → API tokens**, choose that project and grant `mcp` or `read_only`. Start the agent in the project's working directory and configure it using [the MCP integration guide](docs/MCP_INTEGRATION.md). Use a separate token for each client.

A quick first run is to ask Codex to record an architecture decision and publish a handoff. Then ask Claude Code to list actionable handoffs, open that record, and claim it after checking the working tree. The guide includes client configuration, ready-to-use prompts and the complete tool reference.

## Develop

Use Node 22+, the pnpm version in `package.json`, Docker and Compose. See [Contributing](CONTRIBUTING.md) for the full stack.

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev:db:up postgres redis
pnpm --filter @mnela/db db:generate
pnpm --filter @mnela/db db:migrate:deploy
pnpm build
pnpm test
```

The [static landing page](site/index.html) includes a synthetic browser demo. Preview it with `python3 -m http.server 4173 --directory site`.

## Documentation

| Guide                                      | What it covers                                            |
| ------------------------------------------ | --------------------------------------------------------- |
| [MCP integration](docs/MCP_INTEGRATION.md) | Client setup, tools and handoff lifecycle                 |
| [Deployment](DEPLOYMENT.md)                | Install, upgrades, Docker and operations                  |
| [Security](SECURITY.md)                    | Trust boundaries, credentials and vulnerability reporting |
| [Audit](docs/AUDIT.md)                     | Baseline findings and implementation plan                 |
| [Release notes](docs/releases/v2.0.0.md)   | Mnela 2.0 changes and migration details                   |
| [Roadmap](docs/ROADMAP.md)                 | Planned product improvements                              |

[MIT license](LICENSE)
