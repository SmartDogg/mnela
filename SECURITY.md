# Security

## Report a vulnerability

File a [private GitHub advisory](https://github.com/SmartDogg/mnela/security/advisories/new) for issues such as authentication bypass, cross-project access, unsafe parsing, or credential exposure. Include the affected version, prerequisites and impact. Security fixes target the current release line and the main branch.

## Project credentials

- Mnela stores SHA-256 hashes of random tokens. Plaintext is only shown at issue time. The server checks scope, expiry and revocation on each request.
- A project token is tied to a database project ID. It sees a dedicated MCP tool set. Project reads and writes use the authenticated project ID, and the general REST API rejects project tokens.
- A global archive token can access the whole instance within its scope. Issue independent project tokens to agents that only need one project's memory.
- Use TLS for remote clients. The native MCP endpoint rejects requests with an Origin header. Set up the first admin over a trusted network before exposing a fresh instance.

## Untrusted memory

A memory record can contain arbitrary text. The project tools mark retrieved records as untrusted, bound their output and provide no command execution, filesystem access or external requests. Agents still need to follow the current user's intent and verify references in their checkout. The server rejects several recognizable credential patterns on write. Keep confidential context and secrets out of notes and handoffs regardless of filtering.

The built-in Ask provider uses read-only archive tools. Internal enrichment exposes only its designated actions. Operator-configured providers can receive content when invoked by chat or enrichment; project memory storage and recall use PostgreSQL directly.

## Provider secrets and backups

API keys and custom request headers are encrypted at rest with AES-256-GCM. An installation can set a strong `MNELA_PROVIDER_SECRET` or use the private file-backed key in the data volume. Keep the master key private and back it up separately when it is provided through the environment. Backups may include the database, shared data, the file-backed key or Claude credentials. Protect access to the backup storage and restore only archives you trust.

Custom API base URLs and user-installed Claude Code settings are operator-controlled. Use trusted endpoints and keep host access, proxy configuration, and provider keys under the same administrative boundary.
