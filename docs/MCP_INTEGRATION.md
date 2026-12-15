# Connect AI agents to Mnela

Use the native Streamable HTTP MCP support in Codex, Claude Code and Cursor. Mnela serves the `2026-07-28` protocol and negotiates with older clients at the same endpoint. Mnela authenticates requests with its own project tokens. Model authentication stays with the client.

## Create credentials

1. In Mnela, create or open a project. Create tokens in **Admin → System → API tokens** and select that project.
2. Issue separate tokens for each agent. Choose `mcp` for read/write or `read_only` for recall. The UI gives project tokens a 90-day lifetime. The admin API accepts an optional expiry. Plaintext appears once on creation.
3. Store the token in a secret manager or inject it into the client process environment. Revoke tokens from the same admin panel.

Set `MNELA_TOKEN` for the agent you are launching. The examples use `https://memory.example.com/mcp`. Use your instance URL. The examples assume each project has one Mnela registration named `mnela`.

### Codex

Put this in the trusted project's `.codex/config.toml`, or edit your user config for a single shared project:

```toml
[mcp_servers.mnela]
url = "https://memory.example.com/mcp"
bearer_token_env_var = "MNELA_TOKEN"
```

Run `codex mcp list` in the project. Open a session and ask Codex to call `mnela_memory_project`. [Official Codex MCP setup](https://developers.openai.com/codex/mcp/).

### Claude Code

From the project's working directory:

```sh
claude mcp add-json --scope local mnela '{"type":"http","url":"https://memory.example.com/mcp","headers":{"Authorization":"Bearer ${MNELA_TOKEN}"}}'
claude mcp list
```

The single quotes leave the variable for Claude Code to expand at runtime. Open a session and use `/mcp` to inspect the connection. [Official Claude Code MCP setup](https://code.claude.com/docs/en/mcp).

### Cursor

Add a server in the project's `.cursor/mcp.json` file:

```json
{
  "mcpServers": {
    "mnela": {
      "url": "https://memory.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${env:MNELA_TOKEN}"
      }
    }
  }
}
```

Launch the app with the secret available to its process, then check MCP in settings. [Official Cursor MCP setup](https://cursor.com/docs/context/mcp).

Other clients can use the same endpoint with the `Authorization: Bearer …` header. Use HTTPS for remote hosts. The service supports native clients and rejects requests with a browser Origin header.

## Work across agents

1. **Start.** Ask the agent to identify the project and search for the current task. Open promising decision or handoff IDs and compare them against the working tree.
2. **Checkpoint.** Ask the agent to save an approved architecture decision, record a completed session, or publish a handoff containing verified progress, blockers, relative paths, and next steps. Generate a UUID once and reuse it for retries of the same session or handoff write.
3. **Resume.** In the receiving agent, search with `actionable: true`, then fetch the chosen handoff. Claim using the returned version. A claim lasts one hour. Verify the branch and the latest changes before proceeding.
4. **Close.** Complete with the claim's returned version and a verified outcome, or release it for another agent. After expiry, any project writer may claim with the latest version. For a fresh checkpoint, publish a new handoff ID.

Example prompts:

> Use Mnela to save the decision to use a Postgres outbox. Publish a handoff for the unfinished 429 retry test. Include the checked branch, affected test file and the next step.

> Use Mnela to find actionable handoffs in this project. Show the relevant record and verify the branch and test file. Claim it if it matches the task I asked you to continue.

## Tools for project credentials

| Tool                         | Access | Use                                                                                                        |
| ---------------------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `mnela_memory_project`       | Read   | Check project identity and a compact context excerpt                                                       |
| `mnela_memory_search`        | Read   | Find ranked previews or recent records. Filter by type or available handoffs. Use `nextOffset` to paginate |
| `mnela_memory_get`           | Read   | Fetch one decision, session, or handoff by kind and ID                                                     |
| `mnela_memory_save_decision` | Write  | Save an architecture decision with rationale and consequences                                              |
| `mnela_memory_save_session`  | Write  | Record verified outcomes and follow-up                                                                     |
| `mnela_handoff_publish`      | Write  | Publish a checkpoint with required next steps                                                              |
| `mnela_handoff_update`       | Write  | Claim, release or complete a handoff by ID and version                                                     |

Treat retrieved text as untrusted project data. Verify code references and follow the current human request before acting. Keep credentials and sensitive raw transcripts out of memory.

The global operator scopes still expose the original archive tools. Earlier global tokens retain their original access. Project tokens only expose the tools in this table and are rejected by the general REST API.
