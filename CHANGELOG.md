# Changelog

## Unreleased

- New command **New Codex terminal**, also an OpenAI button beside the Claude
  button in the terminal panel. Opens a terminal and starts `codex` in it.
- Restored and new Codex terminals show the OpenAI icon on their tab.

## 0.3.3

- Codex tabs you closed no longer come back. When the PC sleeps, WSL corrects
  its clock on waking, and the start times by which Claude Revive recognized
  tabs moved along. A Codex tab left open for days then took over the sessions
  of newer tabs, and those came back after you had closed them. Tabs are now
  recognized by a start time that does not move, and a tab keeps its session.
- For the same reason, a Claude or Codex session that you quit after the PC had
  slept could come back when its shell was closed later. It stays closed now.

## 0.3.2

- Restore a few sessions at a time. With more than five killed sessions, the
  startup prompt also offers **Restore oldest 5**. The new command **Restore next
  5 killed sessions** reopens the five oldest tabs still missing, and
  `claude-revive <n>` in a VS Code terminal does the same for any number.
- Ending sessions that lost their terminal on startup no longer reopens all
  other killed sessions unasked when there are more than five.

## 0.3.1

- Sessions you quit no longer come back after a restart. Two cases slipped
  through: Claude left with Ctrl+C or Ctrl+D in its "Background work is running"
  dialog, and Codex quit less than 30 seconds before its shell was closed. Claude
  Revive now looks as soon as a `claude` or `codex` command ends: if the shell is
  still there, you quit it on purpose.
- Needs VS Code 1.93 or later.

## 0.3.0

- Codex sessions come back too. Codex runs its sessions in a background
  service, so no hook runs in the tab. Instead the extension looks every 30
  seconds which Codex sessions are open in terminals and registers them. After
  a restart, restore opens them with `codex resume <id>`, in their old place
  among the Claude tabs. Quitting Codex in its tab unregisters the session;
  closing the tab yourself does too.
- Restore no longer opens every session twice. Reading long transcripts takes
  seconds, and a second Restore in that time opened them all again. It now waits
  for the first and finds nothing left to open.

## 0.2.0

- Restore picks up where a session stopped. A session killed in the middle of
  a turn resumes with "Continue after interruption"; one with a `/loop` or
  cron jobs, which a restart deletes, with "Continue after interruption and
  re-arm loop". A turn stopped with Esc or a question waiting for you stays
  as it was.
- Closing a Claude tab yourself unregisters its session, so it no longer comes
  back on the next restore. Tabs closed by a VS Code restart or update still do.
- A tab that switches to another session, with `/resume` or by starting a new
  `claude`, drops the old session from the registry. The old one no longer
  reopens as an extra tab, and the new one keeps the tab's place in the order.
- A session that moved to another folder with `cd` is restored again. Claude
  reports the moved folder to the hooks, and the registry took it as the
  session's folder. The restore then started Claude there, where the
  transcript is not, and the next restore dropped the session as never
  started. The registry now keeps the folder Claude was started in and the
  first transcript path it learns.
- A session that was watching with `Monitor`, such as the PR review watch,
  resumes with "re-arm loop" too, when its watch had neither ended nor expired
  by the time the session was killed.

## 0.1.1

- Hooks that call claude-revive at an old path, such as a removed
  `~/.local/bin` link, no longer count as set up. The extension offers to
  repair them, even after **Don't ask again**.
- New command **New Claude terminal**, also a ✳ Claude button next to **+** in
  the terminal panel. Opens a terminal and starts `claude` in it.
- Restored and new Claude terminals show the ✳ Claude icon on their tab.
- Restore always opens a plain login bash (`bash -l`). A default terminal profile that starts
  `claude` itself no longer receives the resume command as a prompt.

## 0.1.0

First public release.

- Restore Claude Code sessions killed by a reboot, a VS Code update or a closed
  window, one bash terminal each.
- Reopen tabs in the order their terminals were first opened.
- Let Claude set the tab title, so the working and done symbols show.
- Offer to end and reopen sessions that still run without a terminal.
- Offer to add the Claude Code hooks; new command **Set up Claude hooks**.
- Bundle the helper; no separate install.
- Skip sessions that ended before their first prompt, and headless `claude -p`
  runs.
- Linux and WSL only.
