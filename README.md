# Claude Revive

Get your Claude Code and Codex sessions back after a reboot, a VS Code update or
a closed window.

You run five Claude Code sessions in VS Code terminals. VS Code updates and
restarts. The terminals are gone, and so is the list of which session ran in
which tab. Claude Revive remembers the open sessions and reopens each one in
its own bash terminal with `claude --resume <id>`.

*Unofficial. Not made by or affiliated with Anthropic.*

Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=OezbekVenturesGmbH.claude-revive).

## Features

- **Restore on startup.** When VS Code starts and sessions were killed, it
  offers to reopen them.
- **A few at a time.** With more than five killed sessions, it also offers to
  reopen only the five oldest tabs, and then the next five whenever you want.
  See [Restoring in batches](#restoring-in-batches).
- **Original order.** Tabs reopen in the order their terminals were first
  opened.
- **Live tab titles.** Each tab is a normal bash terminal, so Claude's own
  title, with its working and done symbols, shows in the tab.
- **One window only.** When several VS Code windows start at once, only the
  first one that restores gets the sessions.
- **Back to work.** A session killed in the middle of a turn is told to
  continue, and one running a `/loop` or a watch is told to re-arm it. See
  [Picking up where it stopped](#picking-up-where-it-stopped).
- **Codex too.** Codex sessions open in terminals are restored with
  `codex resume <id>`, in their place among the Claude tabs. See
  [Codex sessions](#codex-sessions).
- **Sessions without a terminal.** Sometimes `claude` keeps running after its
  tab closed, stopped and out of reach. Claude Revive finds these and offers to
  end them and reopen them in the current window. The conversation is kept.

## Requirements

- Linux, or Windows with [WSL](https://code.visualstudio.com/docs/remote/wsl).
  macOS and native Windows are not supported.
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI as
  `claude` on the `PATH` of your terminal.
- Python 3.8 or newer as `python3`.

## Getting started

1. Install the extension from the
   [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=OezbekVenturesGmbH.claude-revive).
   With WSL, install it in the WSL window.
2. Click **Add hooks** when it asks. This adds two hooks to
   `~/.claude/settings.json` and keeps the old file as
   `settings.json.claude-revive.bak`.
3. Start Claude sessions as usual. Sessions that were already running are not
   tracked; see [Limits](#limits).

From now on, VS Code offers to restore sessions after a restart.

## Commands

| Command | What it does |
|---|---|
| **Claude Revive: Restore killed sessions** | Reopens every killed session in this window. Asks first about sessions that run without a terminal. |
| **Claude Revive: Restore next 5 killed sessions** | Reopens the five oldest killed tabs that are not open yet. |
| **Claude Revive: Set up Claude hooks** | Adds the two hooks if they are missing. |
| **Claude Revive: New Claude terminal** | Opens a terminal and starts `claude` in it. Also a ✳ Claude button next to **+** in the terminal panel. |
| **Claude Revive: New Codex terminal** | The same for `codex`, with an OpenAI button beside the Claude one. |

## Restoring in batches

Fifty sessions at once can be too much for a PC. Pick **Restore oldest 5** on
startup, or run **Claude Revive: Restore next 5 killed sessions** at any time.
Each run reopens the five oldest tabs that are still missing, and the message
afterwards has a button for the next five. Sessions you have not reopened stay
registered, also through further restarts.

For another number, run the helper in a VS Code terminal:

```sh
~/.local/share/claude-revive/claude-revive 10
```

A batch does not ask about sessions that run without a terminal; VS Code asks
about those on startup, and so does **Restore killed sessions**.

## When is a session restorable?

A session is restorable when it is registered and its `claude` process is gone.

- **Registered:** the SessionStart hook registers every session when it starts.
- **Unregistered:** a deliberate end removes a session: `/exit`, Ctrl+D,
  `/clear`, logout, or closing its tab yourself. So does switching the tab to
  another session with `/resume`; the new session takes the tab's place.
- **Not restorable:** a session that ended before its first prompt. Claude has
  no conversation to resume yet, so Claude Revive drops it.

VS Code tells a tab you closed apart from one a restart or update closed, so
only the second kind comes back. If Claude or Codex ended but the tab's shell is
still running, you quit it on purpose, so it does not come back either.

## Picking up where it stopped

Before it resumes a session, the helper reads its transcript and types a
prompt after `claude --resume <id>` when the session needs one:

| The session was | It resumes with |
|---|---|
| in the middle of a turn | `Continue after interruption` |
| running a `/loop`, cron jobs, reminders or a `Monitor` watch | `Continue after interruption and re-arm loop` |
| idle, stopped with Esc, or waiting for your answer | no prompt, as before |

Loops need this because Claude Code keeps scheduled jobs and `Monitor`
watches in memory only: they end with the process, even when the conversation comes back. The session
knows from its conversation which ones to set up again.

## Codex sessions

Codex runs each session in a background service, so no hook runs in the
tab, and Codex keeps no file open that names its session. While VS Code runs,
the extension therefore looks every 30 seconds at the `codex` processes in
terminals. It learns each one's session from Codex's log, from
`codex resume <id>` on its command line, or by finding the session created in
its folder at the moment the tab started, and registers it next to the Claude
sessions.

- **Restored:** a Codex session whose tab was closed by a restart, an update or
  a closed window.
- **Unregistered:** quitting Codex while its tab stays open, or closing the tab
  yourself.
- **Not tracked:** a Codex that has not had its first prompt yet, and one
  started less than 30 seconds before VS Code went down.
- **Not followed:** a switch to another session inside the tab, with `/new` or
  `/resume`. Codex 0.179 and later no longer log it, so the tab comes back with
  the session it started with. One picked from the list of a plain
  `codex resume` is not tracked for the same reason.

## How it works

The extension ships a small Python helper and copies it to
`~/.local/share/claude-revive/claude-revive`. Claude Code calls it from the
hooks. The extension calls it to ask what to restore.

1. **Track.** On SessionStart the helper writes one JSON file per session to
   `~/.claude/open-sessions/`: session ID, folder, process ID and a sort key.
   On a deliberate SessionEnd it deletes the file.
2. **Check.** On startup the extension asks the helper for registered sessions
   whose process is gone.
3. **Claim.** When you restore, the helper marks those sessions as claimed for
   two minutes, so a second window does not open them too.
4. **Resume.** The extension opens one bash terminal per session in the
   session's folder and types `claude --resume <id>`. When Claude exits, the
   bash stays.

The sort key is the start time of the bash that ran Claude. A session keeps
its first key across resumes, so tabs keep their order through any number of
restarts.

## Command-line helper

You can run the helper yourself:

```sh
~/.local/share/claude-revive/claude-revive 5         # reopen the 5 oldest killed sessions in this window
~/.local/share/claude-revive/claude-revive list      # all sessions: alive, DEAD or ORPHN
~/.local/share/claude-revive/claude-revive add <id> <folder>   # track a session by hand
```

`claim`, `orphans` and `reap` exist for the extension.

## Files it touches

| Path | Why |
|---|---|
| `~/.claude/settings.json` | Two hooks, added only after you agree. Honors `CLAUDE_CONFIG_DIR`. |
| `~/.claude/open-sessions/` | One small JSON file per open session. |
| `~/.local/share/claude-revive/` | The helper. Honors `XDG_DATA_HOME`. |

Claude Revive makes no network requests.

## Limits

- Sessions started before the hooks were added are not tracked. Add one by hand
  with `claude-revive add <id> <folder>`, or resume it once with
  `claude --resume <id>`.
- Claude Revive opens each terminal in the folder Claude was started in, also
  for a session that later moved elsewhere with `cd`. That folder holds the
  session's transcript, `CLAUDE.md` and settings.
- The hooks track every interactive Claude session on the machine, also ones
  started outside VS Code. Headless `claude -p` runs are skipped.

## Uninstall

1. Remove the two `claude-revive hook` entries from `~/.claude/settings.json`.
2. Uninstall the extension.
3. Delete `~/.claude/open-sessions/` and `~/.local/share/claude-revive/`.

## Develop

```sh
git clone https://github.com/coezbek/claude-revive
cd claude-revive
./install.sh   # packages and installs the extension, links the helper into ~/.local/bin
```

Run it from a VS Code terminal so `code` installs into the right host. Then run
**Developer: Reload Window**.

## License

[MIT](LICENSE)
