# DeepSeek Harness Bridge for Codex

Use a local DeepSeek Harness coding agent from Codex with a clear handoff, visible task status, cancellation, and a result that Codex can independently verify.

> **Community project:** This plugin is unofficial and community-maintained. It is not affiliated with, endorsed by, or sponsored by DeepSeek, OpenAI, or the Codex project.

## What it does

DeepSeek Harness Bridge connects a Codex workspace with a locally installed DeepSeek Harness runtime. It is designed for focused, bounded tasks rather than unattended, open-ended automation.

- Delegate a coding task or workspace audit from Codex to local DeepSeek Harness.
- Start in read-only mode by default, with an explicit workspace-write option for authorized implementation work.
- Follow a task while it is running and inspect its final output when it finishes.
- Cancel an active task when the scope changes or the run is no longer needed.
- Keep the handoff bounded with workspace checks, execution time limits, and limited captured output.
- Return the result to Codex for independent review and verification.

The plugin does not silently publish changes, approve its own work, or claim that a delegated result is correct. Codex remains responsible for reviewing the workspace and deciding what to keep.

## Example prompts

The plugin is intended to work naturally with requests such as:

```text
Delegate this bounded coding task from Codex to local DeepSeek Harness and verify the result.
```

```text
Ask local DeepSeek Harness to audit this workspace in read-only mode and report risks without modifying files.
```

```text
Show the status of the current DeepSeek Harness task.
```

```text
Cancel the current DeepSeek Harness task.
```

## Requirements

- Codex with local plugin support.
- Node.js available on the machine.
- A local DeepSeek Harness checkout with its command-line runtime built and ready to run.
- A working local Harness configuration for the model/provider you intend to use.

The bridge does not bundle DeepSeek Harness, download model files, or store provider credentials in this repository. Configure the local Harness installation separately and keep API keys in your local configuration.

## Installation and configuration

1. Clone or download this repository into the local plugin location supported by your Codex installation.
2. Open `.mcp.json` and set `DEEPSEEK_HARNESS_REPO` to the absolute path of your local, built DeepSeek Harness checkout. If your plugin loader does not expand `${PLUGIN_ROOT}`, replace the script argument with the absolute path to `scripts/mcp-server.mjs` as well.
3. Restart Codex so it reloads the plugin.
4. Run a read-only workspace audit first. Only use workspace-write for a task you have explicitly authorized and intend to review.

The checked-in configuration contains placeholders on purpose. Do not commit a machine-specific path, API key, access token, or private endpoint to a public fork.

## Permission and safety model

Read-only is the default permission for a new delegated task. Workspace-write is an opt-in mode for implementation tasks. Each run is associated with one existing workspace, has a bounded lifetime, and can be cancelled from Codex. Captured output is limited so a noisy process does not grow without bound.

These controls reduce accidental changes; they are not a substitute for reviewing the workspace, understanding the delegated objective, or protecting secrets. Avoid delegating a workspace that contains sensitive material unless you understand how your local Harness configuration handles it.

## Current scope

This is an early community release focused on the Codex-to-local-Harness handoff. It intentionally keeps the user-facing surface small:

- run a bounded task;
- check its status;
- retrieve its result;
- cancel it when needed.

It does not provide hosted execution, a model marketplace, automatic Git commits, automatic GitHub publishing, or an official DeepSeek/OpenAI integration.

## Troubleshooting

If the plugin cannot start a task, check that:

1. `DEEPSEEK_HARNESS_REPO` points to the correct local checkout.
2. The DeepSeek Harness command-line runtime has already been built.
3. The local Harness configuration is usable outside Codex.
4. The selected workspace exists and is accessible to the current user.
5. Codex was restarted after `.mcp.json` was changed.

## License

Released under the [MIT License](LICENSE).

## Disclaimer

“DeepSeek”, “DeepSeek Harness”, “Codex”, and “OpenAI” are referenced only to describe compatibility and integration context. Their respective names and trademarks belong to their owners. This repository is an independent community project.
