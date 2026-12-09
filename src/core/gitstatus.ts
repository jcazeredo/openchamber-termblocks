// Reads the output of `git status --porcelain=v1 -b` into a few numbers for the context line above the editor. Pure: the service
// runs git (see service/gitstatus.ts), this only counts. File names are never kept or shown, only counted, and nothing is expanded.
//
//   ## main...origin/main [ahead 1, behind 2]      branch, its upstream, how far apart
//   ## main...origin/main [gone]                   the upstream branch was deleted
//   ## main                                        no upstream
//   ## No commits yet on main                      (older git: "## Initial commit on main")
//   ## HEAD (no branch)                            detached HEAD (also during a rebase)
//   XY path                                        X = index, Y = work tree; "?? path" untracked; "!! path" ignored (not counted)

export type GitInfo = {
  repo: true;
  /** the branch name, or null when HEAD is detached */
  branch: string | null;
  detached: boolean;
  /** a repository with no commit yet */
  unborn: boolean;
  upstream: string | null;
  /** the upstream is configured but its branch no longer exists */
  gone: boolean;
  ahead: number;
  behind: number;
  /** files with any change in the index or the work tree (a file changed in both counts once; conflicts are not counted here) */
  modified: number;
  untracked: number;
  /** files with an unresolved merge conflict */
  conflicts: number;
  /** git's answer was cut at the size limit, so the counts are a lower bound */
  truncated: boolean;
};
export type GitNone = { repo: false };
export type GitAnswer = GitInfo | GitNone;

const CONFLICT = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
const CHANGE = /^[MADRCT]$/;
const XY_CHAR = /^[ MADRCTU?!]$/;
// A branch name is a git ref (no spaces, no "..", no control characters); anything else in the header is not a branch name.
const REF = /^[^\s\u0000-\u001f\u007f~^:?*[\\]+$/;

/** The header line of `-b` output (without the leading "## "), or null when it is not one we understand. */
export const parseHeader = (h: string): Pick<GitInfo, 'branch' | 'detached' | 'unborn' | 'upstream' | 'gone' | 'ahead' | 'behind'> | null => {
  let rest = h;
  let unborn = false;
  const m = /^(?:No commits yet on|Initial commit on) (.+)$/.exec(rest);
  if (m) { unborn = true; rest = m[1]!; }
  let ahead = 0;
  let behind = 0;
  let gone = false;
  const tail = /^(.*?) \[([^\]]*)\]$/.exec(rest);
  if (tail) {
    rest = tail[1]!;
    for (const part of tail[2]!.split(',')) {
      const p = part.trim();
      const a = /^ahead (\d+)$/.exec(p);
      const b = /^behind (\d+)$/.exec(p);
      if (a) ahead = Number(a[1]);
      else if (b) behind = Number(b[1]);
      else if (p === 'gone') gone = true;
      else return null;
    }
  }
  if (rest === 'HEAD (no branch)') return { branch: null, detached: true, unborn, upstream: null, gone: false, ahead: 0, behind: 0 };
  const sep = rest.indexOf('...');
  const branch = sep === -1 ? rest : rest.slice(0, sep);
  const upstream = sep === -1 ? null : rest.slice(sep + 3);
  if (!REF.test(branch) || (upstream !== null && !REF.test(upstream))) return null;
  return { branch, detached: false, unborn, upstream: upstream || null, gone, ahead, behind };
};

/**
 * Counts what `git status --porcelain=v1 -b` printed. Returns `{ repo: false }` when the text is not that (no header: git said
 * "fatal: not a git repository", or printed nothing). Lines that do not look like entries are skipped, never an error.
 */
export const parseGitStatus = (text: string, truncated = false): GitAnswer => {
  if (!text.startsWith('## ')) return { repo: false };
  let modified = 0;
  let untracked = 0;
  let conflicts = 0;
  let headerEnd = text.indexOf('\n');
  if (headerEnd === -1) headerEnd = text.length;
  const header = parseHeader(text.slice(3, headerEnd).replace(/\r$/, ''));
  if (!header) return { repo: false };
  let at = headerEnd + 1;
  while (at < text.length) {
    let nl = text.indexOf('\n', at);
    if (nl === -1) nl = text.length;
    // The last line of a cut answer may be half of an entry: its XY is still right, and it is one file at most.
    if (nl - at >= 4 && text.charCodeAt(at + 2) === 0x20) {
      const x = text[at]!;
      const y = text[at + 1]!;
      if (XY_CHAR.test(x) && XY_CHAR.test(y)) {
        const xy = x + y;
        if (xy === '??') untracked++;
        else if (xy === '!!') { /* ignored: not counted */ } else if (CONFLICT.has(xy)) conflicts++;
        else if (CHANGE.test(x) || CHANGE.test(y)) modified++;
      }
    }
    at = nl + 1;
  }
  return { repo: true, ...header, modified, untracked, conflicts, truncated };
};

// ---- filter drivers: `git status` runs `filter.<name>.clean` (chosen by .gitattributes) on a file whose stat looks changed ---------------
// A repository's own .git/config and .gitattributes can therefore make `git status` run a command. `-c core.fsmonitor=false` does not cover
// that and git has no switch for it, so before the status the service asks git (`git config -z --get-regexp ^filter\.`, which runs
// nothing) which drivers exist and runs the status with each one switched off: `clean` and `process` empty, `required` false (an empty
// command means "no filter"; `required` would otherwise make the missing filter an error). The one exception is git-lfs with exactly its
// own commands (`git-lfs clean -- %f`, `git-lfs smudge -- %f`, `git-lfs filter-process`): switched off, every LFS file would look changed.
export const MAX_FILTERS = 40;
const LFS = { clean: 'git-lfs clean -- %f', smudge: 'git-lfs smudge -- %f', process: 'git-lfs filter-process' } as const;

export type FilterPlan = { env: Record<string, string>; neutralised: string[]; kept: string[] } | null;

/**
 * From the output of `git config -z --get-regexp ^filter\.` (entries `key\nvalue` ended by NUL): the environment that makes git ignore
 * every filter driver but git-lfs's own. Returns null when there are more drivers than MAX_FILTERS (the caller then does not run git).
 * Uses GIT_CONFIG_COUNT / GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n (git 2.31+), which sit above the repository's config and accept any name.
 */
export const planFilters = (configZ: string): FilterPlan => {
  const drivers = new Map<string, Map<string, string>>(); // name -> variable -> value
  for (const entry of configZ.split('\0')) {
    if (!entry.startsWith('filter.')) continue;
    const nl = entry.indexOf('\n');
    const key = nl === -1 ? entry : entry.slice(0, nl);
    const value = nl === -1 ? '' : entry.slice(nl + 1);
    const dot = key.lastIndexOf('.');
    if (dot <= 'filter.'.length) continue; // filter.<x> with no variable: not a driver setting
    const name = key.slice('filter.'.length, dot);
    const variable = key.slice(dot + 1).toLowerCase();
    let vars = drivers.get(name);
    if (!vars) { vars = new Map(); drivers.set(name, vars); }
    vars.set(variable, value); // a later line wins, as in git
  }
  if (drivers.size > MAX_FILTERS) return null;
  const env: Record<string, string> = {};
  const neutralised: string[] = [];
  const kept: string[] = [];
  let n = 0;
  const set = (k: string, v: string) => { env[`GIT_CONFIG_KEY_${n}`] = k; env[`GIT_CONFIG_VALUE_${n}`] = v; n++; };
  for (const [name, vars] of drivers) {
    const isLfs = name === 'lfs' && (vars.get('clean') ?? LFS.clean) === LFS.clean && (vars.get('smudge') ?? LFS.smudge) === LFS.smudge && (vars.get('process') ?? LFS.process) === LFS.process;
    if (isLfs) { kept.push(name); continue; }
    neutralised.push(name);
    set(`filter.${name}.clean`, '');
    set(`filter.${name}.process`, '');
    set(`filter.${name}.required`, 'false');
  }
  if (n) env.GIT_CONFIG_COUNT = String(n);
  return { env, neutralised, kept };
};

/** The few words for the context line: "main", "detached", "no commits (main)". */
export const branchLabel = (g: GitInfo): string => (g.detached ? 'detached' : g.unborn ? `${g.branch ?? '?'} (no commits)` : (g.branch ?? '?'));

/** A short tip for the line (plain text; it is put in `title`, never in HTML). */
export const gitTitle = (g: GitInfo): string => {
  const parts = [g.detached ? 'HEAD is detached' : `branch ${g.branch ?? '?'}${g.unborn ? ' (no commits yet)' : ''}`];
  if (g.upstream) parts.push(g.gone ? `upstream ${g.upstream} is gone` : `upstream ${g.upstream}`);
  const plus = g.truncated ? ' or more' : '';
  if (g.modified) parts.push(`${g.modified}${plus} modified`);
  if (g.untracked) parts.push(`${g.untracked}${plus} new`);
  if (g.conflicts) parts.push(`${g.conflicts}${plus} in conflict`);
  if (g.ahead) parts.push(`${g.ahead} ahead`);
  if (g.behind) parts.push(`${g.behind} behind`);
  if (!g.modified && !g.untracked && !g.conflicts) parts.push('clean');
  return parts.join(' · ');
};
