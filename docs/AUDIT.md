# Mnela modernization audit

Baseline: `672e67c` on `main`, after v1.0.1. Reviewed December 15, 2026.

| Area               | Finding                                                                                                                                                                                     | Plan                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage            | PostgreSQL, pgvector, full-text search, project and decision tables, document ingestion and graph already work together. Projects group documents but are unrelated to token authorization. | Keep the existing archive. Bind new agent tokens to a project ID via a foreign key and allow only dedicated project tools. Preserve existing global credentials for operators.            |
| Session continuity | Conversations and daily notes are oriented around the personal archive. Task status and continuation context have no portable schema.                                                       | Store session outcomes and versioned handoffs with atomic claim, release and completion. Keep architecture decisions in the existing decision table.                                      |
| MCP                | HTTP uses the v1 SDK and per-request connections. The internal Claude stdio host is built for the same archive tools.                                                                       | Adopt the official v2 HTTP handler with legacy negotiation, test both eras, and keep internal stdio behavior.                                                                             |
| Retrieval          | Archive search already has hybrid retrieval. Project context can mix graph, documents and notes across large payloads.                                                                      | Give agents a separate concise search view with ranked previews, source IDs and explicit full-record fetch. Keep the memory path independent of any model API.                            |
| Auth and data      | Bearer tokens are hashed and checked against the DB per request. Provider keys use AES-256-GCM. Global archive tools accept cross-linked content and must never run on a project token.     | Reject project tokens at the general REST API. Filter MCP routing server-side and treat retrieved records as untrusted content. Review key storage, log redaction, and network endpoints. |
| Dependencies       | The baseline production dependency scan reported 6 critical, 90 high, 89 moderate and 20 low advisory occurrences.                                                                          | Patch the affected dependency trees and rerun the scan.                                                                                                                                   |
| Packaging          | Existing Compose and installer already cover the full stack. Tag push currently publishes a GitHub release automatically.                                                                   | Retain the install path, test ARM64 and AMD64 container packaging, and require a deliberate publication action.                                                                           |
| Website            | No standalone public landing page. The historical spec mentions `get.mnela.io`; the GitHub homepage field is empty.                                                                         | Produce a static English landing and browser-only synthetic demo deployable on the existing host.                                                                                         |
| Providers          | Optional web chat and enrichment already support Claude Code, Anthropic Messages and OpenAI-compatible Chat Completions.                                                                    | Verify current wire behavior, update direct APIs, and keep the native agents connected through MCP independently of web providers.                                                        |

Implementation order: storage and authorization, MCP delivery and client verification, providers and security checks, packaging and launch assets, release verification.

- [MCP revision and compatibility](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28)
- [Codex MCP](https://developers.openai.com/codex/mcp/)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Anthropic API migration](https://platform.claude.com/docs/en/api/migration-2026-10-21)
- [OpenAI Responses migration](https://developers.openai.com/api/docs/guides/migrate-to-responses)

## Validation

- Claude Code 2.1.347 published a synthetic handoff through native HTTP MCP. Codex CLI 0.177.4 read that record, claimed it and completed it at version 3.
- HTTP tests cover both protocol eras, project authorization, revocation, browser origin handling and concurrent claims. The provider contract tests replay tool calls against representative streaming responses.
- Both new migrations applied to a clean database and to the previous schema with an existing project row.
- The production dependency audit returned zero critical, high or moderate findings and one low finding in the web build toolchain.
- The landing demo runs entirely in Chromium using synthetic records. The marketing DNS check returned NXDOMAIN for the historical `mnela.io` and `get.mnela.io` names.
