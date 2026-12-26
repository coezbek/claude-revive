// Reopens Claude and Codex sessions killed by a reboot.
// On startup it asks the claude-revive helper which sessions died. If any did,
// it offers to restore them: one normal bash terminal per session, with
// `claude --resume <id>` or `codex resume <id>` typed in. When it exits, the bash stays.
// Codex has no hooks that run in its tab, so a sweep every 30 s registers its sessions.
// It also asks about orphans: sessions whose terminal closed while claude kept
// running. They sit stopped with no tab, and restore skips them as alive.
const vscode = require('vscode');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The Claude hooks call the helper at this fixed path. The extension folder
// changes with every version, so activate() copies the bundled helper here.
const DATA = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const CLI = path.join(DATA, 'claude-revive', 'claude-revive');

// The ✳ Claude and the OpenAI logo. VS Code ships them as codicons; older versions show no icon.
const CLAUDE_ICON = new vscode.ThemeIcon('claude');
const CODEX_ICON = new vscode.ThemeIcon('openai');

// Adds a tab with a plain login bash: a default profile that starts claude would
// eat the command typed into it. It gets no `name`, as a fixed one blocks the
// titles Claude sets (✳ working, moon done).
const openBash = (cwd, iconPath) =>
  vscode.window.createTerminal({ cwd, shellPath: 'bash', shellArgs: ['-l'], iconPath });

function installCli(context) {
  const src = fs.readFileSync(context.asAbsolutePath(path.join('bin', 'claude-revive')));
  if (fs.existsSync(CLI) && fs.readFileSync(CLI).equals(src)) return;
  fs.mkdirSync(path.dirname(CLI), { recursive: true });
  fs.writeFileSync(CLI, src);
  fs.chmodSync(CLI, 0o755); // the .vsix zip drops the exec bit
}

function run(args) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr.trim() || err.message));
      resolve(stdout);
    });
  });
}

// Claude Code settings, where the SessionStart and SessionEnd hooks live.
const SETTINGS = path.join(
  process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
const HOOK_EVENTS = ['SessionStart', 'SessionEnd'];

function readSettings() {
  return fs.existsSync(SETTINGS) ? JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) : {};
}

// Only a hook that calls CLI counts. A hook at another path, e.g. an old
// ~/.local/bin link, may point at nothing and fail without a word.
const isOurHook = h => [`"${CLI}" hook`, `${CLI} hook`].includes((h.command || '').trim());
const isStaleHook = h => !isOurHook(h) && /claude-revive\S*"? hook\b/.test(h.command || '');

function missingHooks(settings) {
  return HOOK_EVENTS.filter(event => !(settings.hooks?.[event] || []).some(group =>
    (group.hooks || []).some(isOurHook)));
}

// Adds our hook to each event that lacks it and drops stale claude-revive hooks
// there, so no event runs two. Keeps a backup of the old file.
// Rewrites settings.json with 2-space indent.
async function setupHooks() {
  let settings;
  try {
    settings = readSettings();
  } catch (e) {
    vscode.window.showErrorMessage(`Cannot parse ${SETTINGS}: ${e.message}`);
    return vscode.window.showTextDocument(vscode.Uri.file(SETTINGS));
  }
  const missing = missingHooks(settings);
  if (!missing.length) {
    return vscode.window.showInformationMessage('Claude Revive hooks are already set up.');
  }
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, SETTINGS + '.claude-revive.bak');
  settings.hooks = settings.hooks || {};
  for (const event of missing) {
    settings.hooks[event] = (settings.hooks[event] || [])
      .map(group => ({ ...group, hooks: (group.hooks || []).filter(h => !isStaleHook(h)) }))
      .filter(group => group.hooks.length);
    settings.hooks[event].push({ hooks: [{ type: 'command', command: `"${CLI}" hook` }] });
  }
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2) + '\n');
  vscode.window.showInformationMessage(
    'Claude Revive hooks added. Claude sessions started from now on can be restored.');
}

async function offerHooks(context) {
  let missing;
  try {
    missing = missingHooks(readSettings());
  } catch (e) {
    return; // unreadable settings: setupHooks reports it when run by hand
  }
  if (!missing.length) return;
  // A broken hook loses sessions silently, so ask even after "Don't ask again".
  const stale = (readSettings().hooks?.[missing[0]] || []).some(g => (g.hooks || []).some(isStaleHook));
  if (!stale && context.globalState.get('hooksDeclined')) return;
  const choice = await vscode.window.showInformationMessage(stale
    ? `Claude Revive hooks in ${SETTINGS} call an old helper path, so sessions are not tracked. Repair them?`
    : `Claude Revive tracks open Claude sessions with two Claude Code hooks. Add them to ${SETTINGS}?`,
    stale ? 'Repair hooks' : 'Add hooks', 'Not now', "Don't ask again"
  );
  if (choice === 'Add hooks' || choice === 'Repair hooks') await setupHooks();
  if (choice === "Don't ask again") await context.globalState.update('hooksDeclined', true);
}

async function claim(...args) {
  return JSON.parse(await run(['claim', ...args]));
}

// Asks whether to end orphaned sessions. Returns true if it ended any.
async function handleOrphans() {
  const orphans = JSON.parse(await run(['orphans']));
  if (!orphans.length) return false;
  const n = orphans.length;
  const choice = await vscode.window.showWarningMessage(
    `${n} Claude session${n > 1 ? 's lost their terminal' : ' lost its terminal'} but ${n > 1 ? 'are' : 'is'} still running.`,
    {
      modal: true,
      detail: orphans.map(o => `• ${o.title}`).join('\n') +
        '\n\nEnd them and reopen them here? Any turn in progress is lost; the conversation is kept.',
    },
    'End and restore here', 'Leave running'
  );
  if (choice !== 'End and restore here') return false;
  for (const o of orphans) {
    try {
      await run(['reap', o.id]);
    } catch (e) {
      vscode.window.showErrorMessage(`Could not end "${o.title}": ${e.message}`);
    }
  }
  return true;
}

// How many sessions one step of a restore in batches opens.
const BATCH = 5;

// Restores all killed sessions, or the `limit` oldest ones and then offers the
// next batch. A batch does not ask about orphans, or each one would ask again.
async function restore(limit) {
  if (!limit) await handleOrphans();
  // Claiming hides the sessions, so a second window will not reopen them.
  const sessions = await claim(...(limit ? [String(limit)] : []));
  for (const s of sessions) {
    const codex = s.kind === 'codex';
    const term = openBash(s.cwd, codex ? CODEX_ICON : CLAUDE_ICON);
    // The helper gives a prompt when the session was mid-turn or ran a loop or cron job.
    term.sendText(codex ? `codex resume ${s.id}`
      : `claude --resume ${s.id}${s.prompt ? ' ' + quote(s.prompt) : ''}`);
  }
  if (!sessions.length) {
    vscode.window.showInformationMessage('No killed sessions to restore.');
    return;
  }
  // A full batch means there may be more.
  const more = sessions.length === limit ? [`Restore next ${limit}`] : [];
  const choice = await vscode.window.showInformationMessage(`Restored ${sessions.length} session(s).`, ...more);
  if (choice) await restore(limit);
}

const restoreOrReport = limit =>
  restore(limit).catch(e => vscode.window.showErrorMessage(`claude-revive failed: ${e.message}`));

async function offer() {
  let pending;
  try {
    const ended = await handleOrphans();
    pending = await claim('--dry-run');
    // The user already chose to restore the orphans, so skip the second prompt,
    // unless that would open many other sessions along with them.
    if (ended && pending.length <= BATCH) return await restore();
  } catch (e) {
    return; // claude-revive missing or broken: stay silent on startup
  }
  if (!pending.length) return;
  const n = pending.length;
  const choice = await vscode.window.showInformationMessage(
    `${n} session${n > 1 ? 's were' : ' was'} killed by a restart. Restore ${n > 1 ? 'them' : 'it'} as terminals?`,
    ...(n > BATCH ? ['Restore all', `Restore oldest ${BATCH}`] : ['Restore']), 'Not now'
  );
  if (choice === 'Restore' || choice === 'Restore all') await restoreOrReport();
  if (choice === `Restore oldest ${BATCH}`) await restoreOrReport(BATCH);
}

const quote = s => `'${s.replace(/'/g, `'\\''`)}'`;

// Opens login bash and starts claude in it; bash stays when claude exits.
// A prompt becomes the first message; a fork resumes a named copy of a session.
// Without focus the tab is added but not shown.
function newTerminal(cwd, prompt, focus = true, fork = null) {
  const term = openBash(cwd, CLAUDE_ICON);
  if (focus) term.show();
  if (fork) term.sendText(`claude --resume ${fork.id} --fork-session --name ${quote(fork.name)}`);
  else term.sendText(prompt ? `claude ${quote(prompt)}` : 'claude');
}

function newCodexTerminal() {
  const term = openBash(undefined, CODEX_ICON);
  term.show();
  term.sendText('codex');
}

// `claude-revive open`, `fork` and `5` drop {cwd, prompt | fork + name | restore, pids} files here,
// pids being its process ancestors. The window owning one of those shells takes the file; the
// rename is atomic, so only one window can win.
const INBOX = path.join(DATA, 'claude-revive', 'inbox');

async function takeInbox() {
  const mine = new Set(await Promise.all(vscode.window.terminals.map(t => t.processId)));
  for (const f of fs.readdirSync(INBOX).filter(f => f.endsWith('.json'))) {
    const file = path.join(INBOX, f);
    let req;
    try {
      req = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      continue; // gone already, or `open` cleans it up
    }
    if (!(req.pids || []).some(pid => mine.has(pid))) continue;
    try {
      fs.renameSync(file, file + '.taken');
    } catch (e) {
      continue;
    }
    fs.rmSync(file + '.taken', { force: true });
    if (req.restore) {
      restoreOrReport(req.restore);
      continue;
    }
    const fork = /^[0-9a-f-]{36}$/.test(req.fork || '') // typed into a shell
      ? { id: req.fork, name: String(req.name || 'fork') } : null;
    newTerminal(req.cwd && fs.existsSync(req.cwd) ? req.cwd : undefined, req.prompt, false, fork);
  }
}

function watchInbox(context) {
  fs.mkdirSync(INBOX, { recursive: true, mode: 0o700 });
  const watcher = fs.watch(INBOX, () => takeInbox().catch(() => {}));
  context.subscriptions.push({ dispose: () => watcher.close() });
}

// A tab the user closes stays closed: its sessions are unregistered. Tabs
// killed by a VS Code restart or update close with another reason and come
// back. The shell pid is noted on open, as a closed terminal may not tell it.
function watchClosedTerminals(context) {
  const shells = new Map();
  const note = t => t.processId.then(pid => pid && shells.set(t, pid), () => {});
  vscode.window.terminals.forEach(note);
  context.subscriptions.push(
    vscode.window.onDidOpenTerminal(note),
    vscode.window.onDidCloseTerminal(t => {
      const pid = shells.get(t);
      shells.delete(t);
      if (pid && t.exitStatus?.reason === vscode.TerminalExitReason.User) run(['forget', String(pid)]).catch(() => {});
    }));
}

// Registers open Codex sessions and drops sessions that were quit. Runs while VS
// Code runs, so the last sweep before a crash is at most 30 s old. It also runs as
// soon as a claude or codex command ends: quit and the shell closed right after
// would otherwise look like a tab killed by a restart, and come back.
function watchSessions(context) {
  const sweep = () => run(['sweep']).catch(() => {});
  const timer = setInterval(sweep, 30_000);
  context.subscriptions.push(
    { dispose: () => clearInterval(timer) },
    vscode.window.onDidEndTerminalShellExecution(e => {
      if (/\b(claude|codex)\b/.test(e.execution.commandLine.value)) sweep();
    }));
  sweep();
}

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('claudeRevive.newTerminal', () => newTerminal()),
    vscode.commands.registerCommand('claudeRevive.newCodexTerminal', newCodexTerminal));
  // The helper reads /proc. On macOS or native Windows it cannot work.
  if (process.platform !== 'linux') {
    const explain = () => vscode.window.showWarningMessage(
      'Claude Revive works on Linux and WSL only. On Windows, open the folder in WSL.');
    for (const id of ['claudeRevive.restore', 'claudeRevive.restoreBatch', 'claudeRevive.setupHooks']) {
      context.subscriptions.push(vscode.commands.registerCommand(id, explain));
    }
    return;
  }
  installCli(context);
  watchInbox(context);
  watchClosedTerminals(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('claudeRevive.restore', () => restoreOrReport()),
    vscode.commands.registerCommand('claudeRevive.restoreBatch', () => restoreOrReport(BATCH)),
    vscode.commands.registerCommand('claudeRevive.setupHooks', () =>
      setupHooks().catch(e => vscode.window.showErrorMessage(`claude-revive failed: ${e.message}`)))
  );
  offerHooks(context);
  watchSessions(context); // never drops a session whose tab died, so it can run before the restore
  offer();
}

function deactivate() {}

module.exports = { activate, deactivate };
