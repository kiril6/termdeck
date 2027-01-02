#!/usr/bin/env node
// `termdeck hooks install|uninstall` (#63; Copilot CLI #139): set up the agent hooks (docs/agent-hooks.md) without hand-editing JSON.
//   termdeck hooks install   [--agent claude|gemini|codex|copilot|all] [--limits] [--dry-run] [--yes]
//   termdeck hooks uninstall [--agent …] [--dry-run] [--yes]
// MERGES into the CLI's config (never overwrites), is idempotent, shows only OUR entries (other settings may hold
// secrets), backs the file up and writes atomically. Only ever touches the four known paths, only on this command.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// One table drives install, uninstall and the docs check (scripts/check-hooks-docs.js).
const CLIS = {
  claude: { dir: '.claude', file: 'settings.json', events: ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Notification', 'Stop', 'SubagentStop'] },
  gemini: { dir: '.gemini', file: 'settings.json', events: ['BeforeAgent', 'BeforeTool', 'AfterTool', 'Notification', 'AfterAgent'] },
  codex:  { dir: '.codex',  file: 'hooks.json',    events: ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop'] },
  // Copilot CLI (#139): its own file under ~/.copilot/hooks (every *.json there is loaded), flat entries, PascalCase keys = Claude-style payloads.
  copilot: { dir: '.copilot', file: path.join('hooks', 'termdeck.json'), flat: true, events: ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Notification', 'Stop'] },
};
const MARK = '$TD_HOOK';                                   // identifies our entries
// Guarded: outside termdeck $TD_HOOK is unset and a bare `node ""` runs node on stdin (SyntaxError, exit 1 → an error
// on every hook event in the agent). Found by running the real CLIs (#46). Fixed string — nothing user-supplied is interpolated.
const commandFor = (agent) => `[ -z "${MARK}" ] || node "${MARK}" ${agent}`;
const legacyCommandFor = (agent) => `node "${MARK}" ${agent}`;   // what earlier versions wrote; upgraded in place on install
const psCommandFor = (agent) => `if ($env:TD_HOOK) { node $env:TD_HOOK ${agent} }`;   // Copilot on Windows runs the powershell field
const isOurs = (h) => h && [h.command, h.bash].some((c) => typeof c === 'string' && c.includes(MARK));
// A PermissionRequest hook is held open until you click, so Copilot must not time it out first (our hold is ~125 s).
const flatEntry = (agent, ev) => ({ type: 'command', bash: commandFor(agent), powershell: psCommandFor(agent), timeoutSec: ev === 'PermissionRequest' ? 130 : 5 });

// Plan limits (#282, opt-in with --limits): Claude Code reports them only to its status line command, so ours goes in front of
// yours and hands the input on (td-limits.js). Outside termdeck, or when the helper is gone (an update moved it), `cat` does.
// Yours stays readable between the two fixed strings, which is also how uninstall gets it back exactly.
const LIMITS_JS = '${TD_HOOK%td-hook.js}td-limits.js';
const LINE_PRE = `if [ -n "$TD_HOOK" ] && [ -f "${LIMITS_JS}" ] && command -v node >/dev/null 2>&1; then node "${LIMITS_JS}"; else cat; fi | {\n`;
const LINE_POST = '\n}';
const NO_LINE = 'cat >/dev/null';                           // what stands in for yours when you had none
const wrapLine = (cmd) => LINE_PRE + cmd + LINE_POST;
const unwrapLine = (cmd) => (typeof cmd === 'string' && cmd.startsWith(LINE_PRE) && cmd.endsWith(LINE_POST) ? cmd.slice(LINE_PRE.length, -LINE_POST.length) : null);

class Abort extends Error {}

function parseJson(file, raw) {
  try { return JSON.parse(raw); }
  catch (e) { throw new Abort(`${file} is not valid JSON (${e.message}) — left untouched`); }
}

// Pure: returns { next, added:[event], present:[event], removed:[event], line } without mutating `obj`.
// line: what happens to the status line: 'add' | 'present' | 'remove' | 'foreign' (not a command, left alone) | undefined.
function plan(obj, agent, action, limits = false) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Abort('config is not a JSON object — left untouched');
  let next = JSON.parse(JSON.stringify(obj));
  const added = [], present = [], removed = [], updated = [];
  let line;
  if (agent === 'claude') {
    const cur = next.statusLine, yours = unwrapLine(cur?.command);
    if (action === 'uninstall' && yours !== null) {
      line = 'remove';
      if (yours === NO_LINE) delete next.statusLine; else cur.command = yours;
    } else if (action === 'install' && limits) {
      if (yours !== null) line = 'present';
      else if (cur === undefined) { line = 'add'; next.statusLine = { type: 'command', command: wrapLine(NO_LINE) }; }
      else if (cur?.type === 'command' && typeof cur.command === 'string' && cur.command.trim()) { line = 'add'; cur.command = wrapLine(cur.command); }
      else line = 'foreign';
    }
  }
  if (next.hooks !== undefined && (next.hooks === null || typeof next.hooks !== 'object' || Array.isArray(next.hooks)))
    throw new Abort('"hooks" is not an object — left untouched');
  const flat = !!CLIS[agent].flat;                           // flat: entries sit directly in the event list (Copilot); else grouped under {hooks:[…]}
  const entriesOf = (list) => (flat ? list : list.flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks : [])));
  if (action === 'install') {
    next.hooks = next.hooks || {};
    if (flat && next.version === undefined) next = { version: 1, ...next };
    for (const ev of CLIS[agent].events) {
      if (next.hooks[ev] !== undefined && !Array.isArray(next.hooks[ev])) throw new Abort(`hooks.${ev} is not a list — left untouched`);
      const groups = next.hooks[ev] = next.hooks[ev] || [];
      const ours = entriesOf(groups).filter(isOurs);
      if (ours.length) {
        const stale = ours.filter((h) => h.command === legacyCommandFor(agent));   // only our exact old string — never a hand-edited one
        stale.forEach((h) => { h.command = commandFor(agent); });
        (stale.length ? updated : present).push(ev);
        continue;
      }
      groups.push(flat ? flatEntry(agent, ev) : { hooks: [{ type: 'command', command: commandFor(agent) }] });
      added.push(ev);
    }
    return { next, added, present, removed, updated, line };
  }
  for (const ev of Object.keys(next.hooks || {})) {          // uninstall: scan every event, not just the table's
    if (!Array.isArray(next.hooks[ev])) continue;
    const before = next.hooks[ev].length;
    if (flat) next.hooks[ev] = next.hooks[ev].filter((h) => !isOurs(h));
    else next.hooks[ev] = next.hooks[ev].map((g) => {
      if (!Array.isArray(g?.hooks)) return g;
      return { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) };
    }).filter((g) => !Array.isArray(g?.hooks) || g.hooks.length > 0);
    if (next.hooks[ev].length !== before || JSON.stringify(next.hooks[ev]) !== JSON.stringify(obj.hooks[ev])) removed.push(ev);
    if (next.hooks[ev].length === 0) delete next.hooks[ev];
  }
  if (next.hooks && Object.keys(next.hooks).length === 0 && removed.length) delete next.hooks;
  return { next, added, present, removed, updated, line };
}

function serialize(obj, raw) {                              // keep the file's own indent and trailing newline
  const indent = /^([ \t]+)"/m.exec(raw || '')?.[1] || '  ';
  return JSON.stringify(obj, null, indent) + (raw === undefined || raw.endsWith('\n') ? '\n' : '');
}

function writeAtomic(target, text) {
  const real = fs.existsSync(target) ? fs.realpathSync(target) : target;   // dotfile managers symlink these
  const mode = fs.existsSync(real) ? fs.statSync(real).mode & 0o777 : 0o600;
  const tmp = `${real}.termdeck-tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, real);
}

const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);
// Backups are full copies of the settings file (which may hold API keys), so keep only the newest few. Only names this
// script writes — <file>.termdeck-bak-<14 digits> — are ever removed.
const KEEP_BACKUPS = 3;
function pruneBackups(file) {
  const dir = path.dirname(file), re = new RegExp('^' + path.basename(file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.termdeck-bak-\\d{14}$');
  let old;
  try { old = fs.readdirSync(dir).filter((f) => re.test(f)).sort().reverse().slice(KEEP_BACKUPS); } catch { return; }
  for (const f of old) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  if (old.length) console.log(`    removed ${old.length} older backup${old.length === 1 ? '' : 's'} (keeping the newest ${KEEP_BACKUPS})`);
}

async function confirm(q) {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise((r) => rl.question(q, r));
  rl.close();
  return /^y(es)?$/i.test(a.trim());
}

async function main(argv) {
  const action = argv[0];
  if (action !== 'install' && action !== 'uninstall') usage('expected "install" or "uninstall"');
  let agent = 'all', dry = false, yes = false, limits = false;
  for (let i = 1; i < argv.length; i++) {
    const [flag, inline] = argv[i].startsWith('--') ? argv[i].split(/=(.*)/s) : [argv[i]];
    if (flag === '--dry-run') dry = true;
    else if (flag === '--yes' || flag === '-y') yes = true;
    else if (flag === '--limits' && action === 'install') limits = true;
    else if (flag === '--agent') agent = inline !== undefined ? inline : argv[++i];
    else usage(`unknown argument "${argv[i]}"`);
  }
  if (agent !== 'all' && !CLIS[agent]) usage(`--agent must be claude, gemini, codex, copilot or all (got "${agent ?? ''}")`);
  if (limits && agent !== 'all' && agent !== 'claude') usage('--limits is for Claude Code only');
  if (limits && process.platform === 'win32') usage('--limits does not work on Windows yet');   // without Git Bash, Claude Code runs the status line in PowerShell: ours would break yours
  const explicit = agent !== 'all';
  const targets = explicit ? [agent] : Object.keys(CLIS);
  const home = os.homedir();
  let failed = false;
  const work = [];

  for (const a of targets) {
    const c = CLIS[a], dir = path.join(home, c.dir), file = path.join(dir, c.file);
    const label = `${a} (${file.replace(home, '~')})`;
    if (!fs.existsSync(dir) && !explicit) { console.log(`  · ${a}: not installed (no ~/${c.dir}) — skipped`); continue; }
    try {
      const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
      const obj = raw === undefined || raw.trim() === '' ? {} : parseJson(file.replace(home, '~'), raw);
      const p = plan(obj, a, action, limits);
      console.log(`\n  ${label}`);
      if (action === 'install') {
        p.added.forEach((e) => console.log(`    + ${e}  ${commandFor(a)}`));
        p.updated.forEach((e) => console.log(`    ~ ${e}  upgraded to the guarded command (silent outside termdeck)`));
        p.present.forEach((e) => console.log(`    = ${e}  already installed`));
        if (a === 'codex') console.log('    note: Codex hooks only see TD_* if ~/.codex/config.toml has  [shell_environment_policy] inherit = "all"');
        if (p.line === 'add') console.log(`    + statusLine  reads your plan limits${obj.statusLine ? '; your own status line keeps its input and output' : ' (shows nothing in Claude Code)'}`);
        if (p.line === 'present') console.log('    = statusLine  already reads your plan limits');
        if (p.line === 'foreign') console.log('    ! statusLine  is not a plain command — left untouched, plan limits stay off');
        if (!p.added.length && !p.updated.length && p.line !== 'add') { console.log('    nothing to do'); continue; }
      } else {
        p.removed.forEach((e) => console.log(`    - ${e}`));
        if (p.line) console.log(`    - statusLine  ${p.next.statusLine ? 'back to your own' : 'removed'}`);
        if (!p.removed.length && !p.line) { console.log('    nothing to remove'); continue; }
      }
      work.push({ a, file, raw, p, label });
    } catch (e) {
      if (!(e instanceof Abort)) throw e;
      console.log(`\n  ${a}: ✗ ${e.message}`); failed = true;
    }
  }

  if (!work.length) { console.log(''); process.exit(failed ? 1 : 0); }
  if (dry) { console.log('\n  --dry-run: nothing written\n'); process.exit(failed ? 1 : 0); }
  if (!yes && !(await confirm(`\n  Apply to ${work.length} file${work.length === 1 ? '' : 's'}? A timestamped backup is made first. [y/N] `))) {
    console.log(process.stdin.isTTY ? '  Cancelled — nothing written.\n' : '\n  Not a terminal — re-run with --yes to apply. Nothing written.\n');
    process.exit(1);
  }
  for (const w of work) {
    fs.mkdirSync(path.dirname(w.file), { recursive: true });
    if (w.raw !== undefined) { fs.copyFileSync(fs.realpathSync(w.file), `${w.file}.termdeck-bak-${stamp()}`); pruneBackups(w.file); }
    if (action === 'uninstall' && CLIS[w.a].flat && Object.keys(w.p.next).every((k) => k === 'version')) {   // our own file, nothing left in it
      fs.unlinkSync(fs.realpathSync(w.file));
      console.log(`  ✓ ${w.label} removed (backup kept)`);
      continue;
    }
    writeAtomic(w.file, serialize(w.p.next, w.raw));
    console.log(`  ✓ ${w.label} updated`);
  }
  console.log(action === 'install' ? '\n  Open a NEW termdeck terminal (older shells lack TD_ID) and start your agent there.\n' : '');
  process.exit(failed ? 1 : 0);
}

function usage(msg) {
  process.stderr.write(`termdeck hooks: ${msg}\n\nUsage:\n  termdeck hooks install   [--agent claude|gemini|codex|copilot|all] [--limits] [--dry-run] [--yes]\n  termdeck hooks uninstall [--agent claude|gemini|codex|copilot|all] [--dry-run] [--yes]\n\n  --limits   also show your Claude plan limits in termdeck: reads them from Claude Code's status line and keeps yours\n`);
  process.exit(2);
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error('  ✗', e.message); process.exit(1); });
module.exports = { CLIS, plan, commandFor, psCommandFor, isOurs, pruneBackups, wrapLine, NO_LINE };
