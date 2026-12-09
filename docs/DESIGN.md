# Termblocks: design notes

How Termblocks works inside, and why. The [README](../README.md) is the user guide; this is the reference for people changing the code: architecture, the service protocol, behavior and limits of every feature, the on-disk formats, the security decisions, and the bugs that were fixed and must not come back.

"Block" means the card a command gets. Paths are relative to the repository root.

## Contents

1. [Architecture](#architecture)
2. [Service protocol](#service-protocol)
3. [Fixed bugs that must not come back](#fixed-bugs-that-must-not-come-back)
4. [Panel behavior: tabs, split panes, folding, sending to the chat](#panel-behavior-tabs-split-panes-folding-sending-to-the-chat)
5. [History search and suggestions](#history-search-and-suggestions)
6. [Tab completion](#tab-completion)
7. [Command-end notices and the git line](#command-end-notices-and-the-git-line)
8. [Links in the output and "Copy as Markdown"](#links-in-the-output-and-copy-as-markdown)
9. [Filter, find, pin and compact](#filter-find-pin-and-compact)
10. [Saved commands with parameters](#saved-commands-with-parameters)
11. [Full-screen programs with xterm.js](#full-screen-programs-with-xtermjs)
12. [Running in a Linux container (read-only root filesystem, non-root user)](#running-in-a-linux-container-read-only-root-filesystem-non-root-user)
13. [Persistence](#persistence)
14. [Shortcut collisions found (nothing is bound)](#shortcut-collisions-found-nothing-is-bound)
15. [Notes on what the service reads](#notes-on-what-the-service-reads)
16. [Not implemented](#not-implemented)
17. [Limitations and unverified areas](#limitations-and-unverified-areas)
18. [Source layout](#source-layout)

## Architecture

Termblocks has two halves that talk over HTTP on the loopback interface, plus a relay and some shell hooks.

```
OpenChamber (host)                       Termblocks service (Node, started by OpenChamber)
 └─ panel (iframe: panel/index.html) ──serviceRequest──▶ service/main.js ──▶ service/ptyrelay.py ──pty──▶ zsh | bash
      xterm.js (full-screen programs)    ◀──emit('blocks' | 'raw')──                                      └─ hooks: service/shell/init.*
```

- **Panel** (`src/panel/`, bundled to `panel/main.js` and inlined in `panel/index.html`): all UI. It never touches the disk or a shell; it asks the service for everything through `host.serviceRequest`, and keeps its own UI state
  (tab names, layout, folds, pins, settings, history) in `host.storage`.
- **Service** (`src/service/`, bundled to `service/main.js`): owns one shell per tab, cuts the output into blocks, keeps them (in memory and, with a data directory, on disk), answers the panel, runs Tab completion and the git line.
  It listens on `127.0.0.1` only, on the port OpenChamber gives it (`OPENCHAMBER_SERVICE_PORT`), and refuses any request without `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` (401).
- **Relay** (`service/ptyrelay.py`): a tiny Python program that puts the shell in a pty (no native modules; named `ptyrelay.py`, not `pty.py`, because Python would import itself). It reads the service's stdin into the pty, writes the pty's output to stdout, takes control lines on fd 3
  (`R <cols> <rows>` resizes; `T` restores the tty basics, see "Full-screen programs") and hangs up the shell and its foreground job when the service goes away.
- **Hooks** (`service/shell/init.zsh|init.bash`): sourced by the service as the shell's first input, **after** the user's own rc files (nothing in `~` is edited). They remove the prompt and turn the shell into something a block UI can drive: `OSC 133;C` before a command, `OSC 133;D;<exit>;<cwd>` after it,
  and `OSC 133;X;<base64>` with the names Tab completion may offer. The shell runs without a line editor (`zsh -o no_zle`, `bash --noediting`) with `TERM=xterm-256color`, `PAGER=cat`, `GIT_PAGER=cat`, `OC_TERMBLOCKS=1` and a UTF-8 `LANG`.
- **Events**: the service tells the panel "something changed" with `host.emit`: topic `blocks` (a block or the tab list changed; small, at most ~10 a second) and topic `raw` (a full-screen program wrote; at most ~20 a second). The panel pulls the text. A 2 s poll (0.5 s while something runs) covers a missed event.
  The host limits events to 30 a second and 64 000 characters each, which is why they carry no text.
- **Identity**: `boot` (this run of the service) and `store` (the identity of the saved state: stable while the state is restored). The panel keys its saved UI state on `store`, so tab names, layout, folds and pins survive a restart that restores the state and are dropped when the service starts empty.

## Service protocol

Every endpoint needs the bearer token. Bodies are JSON, read as bytes (limits below; over the limit: `413`). `sessionId` (query or body) selects a tab; without one the initial tab is meant.

| Endpoint | What it does |
|---|---|
| `GET /health` | `{ok:true}`; OpenChamber polls it to know the service is up. |
| `GET /sessions` | Every session with its blocks (`?outs=1` includes their text), `max` (8), `initial`, `store`, `boot`, `caps`, restore report. |
| `POST /sessions` | Opens a tab (`{cwd, shell}`); `409` at the limit of 8. |
| `POST /attach` | The panel says where it lives (`cwd`) and how wide it is (`cols`, `rows`); the first call creates the initial session; a later one starts the shells of restored tabs. |
| `GET /state` | One session's blocks (`?outs=0` without text), its state and diagnostics. |
| `GET /out?id&from` | A block's text from offset `from` (at most 2 000 000 characters per answer). |
| `POST /run` | Runs a command as a new block (`409` while one runs). |
| `POST /submit` | The editor's entry point: idle shell → a new block; busy shell → the text is stdin of the running program. The service decides, never the panel. |
| `POST /input` | Raw bytes for the running program (`data`, at most 65 536 characters; Ctrl-C is `\u0003`). Only that session's shell sees them. |
| `POST /resize` | `{cols, rows}`: the shared size of every shell; with `sessionId` only that shell; with `alt: true` the size of a full-screen program in that session only. |
| `POST /close` | Closes a tab (`409 busy` unless `force`); hangs up its shell and foreground job. |
| `POST /restart` | Restarts a tab's shell (optionally with another shell). |
| `POST /follow` | The project folder changed: the initial tab follows it only while nothing has run in it. |
| `POST /clear` | Removes finished blocks. |
| `POST /complete` | Tab completion for `{line, cursor}` in a session. |
| `GET /git` | The git context line of a session's folder. |
| `GET /histfile` | The shell's own history file, read only (opt-in in the panel). |
| `GET /raw?id&from&gen` | The raw bytes of a full-screen program, with absolute offsets, a generation and `reset`. |
| `GET /saved`, `POST /saved`, `POST /saved/delete` | Saved commands (create with `{name, command}`, update with `{id, name, command}`, delete with `{id}`). |

Body limits (bytes): 1 MB for `/input`, 64 KB for `/resize` and for saved commands, 2 MB for everything else. Environment: `OPENCHAMBER_SERVICE_PORT`, `OPENCHAMBER_SERVICE_TOKEN` (both required), `OPENCHAMBER_SERVICE_DATA_DIR` (optional; without it nothing is written anywhere),
`HISTFILE` / `ZDOTDIR` (where the shell's history file is), `TERMBLOCKS_PERSIST_DEBOUNCE_MS` (tests only: shortens the write throttle).

## Fixed bugs that must not come back

Each of these was a real failure; each has a test or a smoke step.

- **Prompt themes (powerlevel10k and friends) print the prompt after the `D` marker.** The service ignores everything between `D` and the next `C`; the hooks blank `PROMPT` last in `precmd`.
- **`#` comments need `interactive_comments` in zsh**, or a comment-only line is an error.
- **Long options of bash 3.2 (macOS) must come before the short ones** when starting `bash`.
- **`busy` is never stored in the panel.** It is derived from the blocks, and the decision "run a new block or send to the running program" is the service's (`/submit`).
- **`requestAnimationFrame` does not run in a hidden tab**, so everything that must happen in a hidden panel (flushing output, fitting a terminal) uses a timer, or a timer as a fallback.
- **An orphan relay or shell must never survive**: closing a tab hangs up the shell and the foreground job (SIGHUP, then SIGKILL after 0.5 s); stopping the service (SIGTERM, SIGINT or SIGKILL) leaves nothing, because the relay notices its pipe closing; and the relay keeps *reading* the pty while it waits for the shell to exit (a shell hanging up can have output to flush, and one nobody reads never finishes exiting).
- **An OSC that never ends must not swallow what follows** (`cat` of a truncated file, a program that printed a cut-off title or link): it is abandoned at a line break, another ESC, CAN/SUB, or its length limit, and what was held is shown as text.
- **A folder name with a line break, ESC, CAN, `;` or `%` must not break the `D` marker**: the hooks percent-encode them and the service decodes them (`src/core/cwd.ts`).
- **No file read or written by opening a path that came from the disk or the environment in a way that can block** (a FIFO, a socket, a device): reads go through `readRegularFile` (stat, `O_NONBLOCK`, `fstat`, `pread`), writes through a temp file and a rename. A test audits `src/service`.
- **A program killed in raw mode must not leave the pty raw** (Ctrl-C stops working): see "Full-screen programs".
- **`String.replace` with a string treats `$&` and `$'` in the replacement as patterns**: the build inlines the bundle with a function.


## Panel behavior: tabs, split panes, folding, sending to the chat

- zsh (default on macOS) or bash, started as a login shell, your rc files read as usual.
- Blocks via OSC 133 hooks (`service/shell/init.*`, injected after your rc files; nothing in `~` is edited).
- Copy command / output / both (`host.writeClipboard`, falls back to the browser clipboard).
- `⏎` run, `⇧⏎` new line, `↑` history, `⌘↑/⌘↓` select block, `⌘⇧C` copy selected output, `⌘K` clear, `Ctrl-C` interrupt.
- Multi-line paste runs as one block. Colors, progress bars (`\r`), 1 MB output cap per block.
- Tabs (several shells): a strip under the bar, one tab per shell, each with its own folder, variables, history of blocks and
  running command. `+` opens a tab in the project folder; the folder-plus button opens one in the current tab's folder.
  `×` on a tab closes that shell only (if something is running, an inline bar asks first: "Stop and close"). Closing the
  last tab opens a fresh one, so the panel always has a shell. Double-click a tab's name to rename it (empty = back to the
  folder name; the name and the active tab survive a reload via `host.storage`, key `tabs`). A tab spins while something
  runs in it and shows a red dot when its last finished command failed (derived from its blocks, never stored). Up to 8
  tabs: past that the service answers 409 and the panel shows "Limit of 8 sessions reached. Close a tab to open another."
- Split view: at most two panes, each showing one tab with its own block list, its own editor, selection
  and scroll. Controls at the end of the tab strip, buttons only (no keyboard shortcut): "Split to the right" / "Split
  below" (when already split they switch the arrangement) and "Undo the split" (closes nothing). The second pane gets the
  most recent tab that is not shown yet, or a new tab (in the focused tab's folder) if there is only one. Clicking a tab
  puts it in the focused pane; a tab already shown in the other pane just moves the focus there, so a tab is never in two
  panes. The focused pane (a thin ring, and a header with the tab's name and folder) is where `⌘↑/⌘↓`, `⌘⇧C`, `⌘K`, the
  bar buttons and `Ctrl-C` act; an editor always sends to ITS pane's shell, never to the other one. The divider is a
  separator you can drag, move with the arrow keys when it has focus (`Home` or a double-click: 50/50), and neither pane
  gets smaller than 120 px. In a narrow panel (under 480 px wide) side by side is shown one above the other. Closing a tab
  that is in a pane puts another tab there; with one tab left the split is undone. Layout (arrangement, ratio, which tab is
  in each pane, focus) survives a reload (`host.storage`, key `layout1`) and is dropped when the service restarts.
- Send to the chat: every block has a "Send to chat" button (the speech-bubble icon in the hover actions) that
  puts `$ command` and its output in a code block into OpenChamber's chat field with `host.compose({ text, mode: 'append' })`:
  it adds to what you already typed and NEVER sends (no `send`, no `host.prompt`, no `startSession`; a unit test scans
  the panel code for them). A block that failed also shows a red "Explain error" button in its
  header (icon only in a narrow pane). It appears for a finished command whose exit code is not 0 and not 130: so 1, 2,
  127… yes; signals other than Ctrl-C (137 = SIGKILL, 143 = SIGTERM) also show it, they are not told apart; and the 130 the
  service reports when the shell is restarted with a command still running gets no button either (it cannot be told from a
  Ctrl-C). The message is the same text as "Send to chat" with the ready-made prompt "Explain this error and suggest a fix." in
  front and the exit code and folder after. The text comes from the stored output, not the page, so it works on a folded
  block and past the 2000 lines on screen. Limits: the last 200 lines and, together with the prompt and fences, at most
  16 000 characters (the host's limit); whole lines from the end; the text says "… N lines omitted" when it cut, and
  the toast repeats it. ANSI, OSC links, cursor moves and `\r` progress bars are cleaned; the code fence is longer than any
  run of backticks in the output, and runs of more than 7 backticks get an invisible zero-width space every 7, so the fence
  is at most 8 and nothing in the output can close the block. (So a command with 8 or more backticks in a row also gets that invisible character in the chat text: copying it back out of the chat brings it along; rare, accepted.) Whatever the input (a huge command, folder or output, a
  line of 20 000 backticks), the message is always 1 to 16 000 characters and ends with the closing fence (and, for "explain",
  the intact footer) without relying on the host cutting it: the command is cut at 2 000 characters, the folder at 200, and
  a fuzz test with 2 000 seeded inputs checks it. Cuts never split an emoji or any character outside the BMP (no lone half, which would show as "�"; the same for the folded preview line); a cut can still fall inside a ZWJ emoji sequence or before a combining mark, which only costs the picture its last piece. A terminal escape cut off at the very end of the output is dropped;
  backspace is simply removed, not applied. If the host has no `compose`, or it fails, the text is copied instead and the toast
  says so (paste it into the chat yourself). No keyboard shortcuts.
- Memory is shared by the open tabs: 200 blocks / 6 MB in total, divided evenly (1 tab: 200 / 6 MB / 1 MB per block;
  8 tabs: 25 blocks / 750 000 characters each). The oldest finished blocks go first when a tab opens.
- Closing a tab hangs up its shell and the foreground program (SIGHUP, then SIGKILL after 0.5 s) through the pty relay, so
  the shell, ordinary programs and a plain background job are gone (checked with `ps` in the smoke). Limit: a program
  that ignores SIGHUP (`nohup`, a trap) can outlive its tab, as in any terminal. The same holds when the service
  itself stops with commands running in several tabs (SIGTERM, SIGINT, or SIGKILL: the relay notices its pipe closing and
  cleans up on its own). The relay keeps reading the pty while it waits for the shell to exit: a shell that is hanging up
  can have output to flush, and one that nobody reads never finishes exiting (that left relays and shells behind).
- If OpenChamber restarts the service, the panel notices (another `boot`, or no session listed) and attaches again by
  itself: it comes back with one fresh tab, no reload needed. What happens to the old service's blocks and tabs depends on persistence: see "Persistence".
- The project folder (`onDirectory`): the initial tab follows it only while nothing has ever run in it (the service decides,
  `POST /follow`): then its shell restarts in the new folder. Once a command ran, nothing moves under you; tabs you open
  afterwards use the new folder.
- `⌘↑/⌘↓`, `⌘⇧C`, `⌘K`, `Ctrl-C` and the editor act on the visible tab only; each tab keeps its own half-typed text.
- Input to a running program (`read`, prompts) goes through the same editor.
- Fold / unfold: every block starts open. Click a block's header (or the arrow left of `❯`) to fold it; a folded block
  shows its header plus one dimmed row: the first non-empty output line and "N lines". The bar button folds or unfolds all
  of them. Copy output / copy both work on a folded block (they use the stored text, not the page). A folded block does not
  draw its output (only the text is kept), so a long run folded costs nothing to render, and it keeps receiving output.
- Which blocks are folded survives a panel reload (`host.storage`, key `collapse2`, per tab). It is kept only for blocks that
  still exist (at most 200 in total) and is dropped when the service restarts, since ids start again then. The first version
  of the key (`collapse`) is ignored, not migrated.
- Optional, off by default (settings button in the bar): fold successful blocks longer than N lines (default 30) when they
  finish. It only applies to blocks that finish while the panel is open; failed or running blocks stay open and a block you
  opened or folded by hand is left alone.


## History search and suggestions

- **Ctrl-R** (with the focus in the editor of a pane; not ⌘R) opens a search above that editor: fuzzy, case-insensitive, over the
  commands of ALL tabs (also the ones restored from disk) and the commands you submitted from the panel, newest first. The letters
  you typed are underlined in each result; an exact match at the start of a word or right after the previous letter scores more,
  and equal scores go to the more recent command. Characters are matched whole (an emoji is one character, never two halves). Speed, measured in Node with 5000 synthetic commands while typing key by key (load 2.6–5.5): the cost of a keystroke GROWS with the length of the query (the scoring is dynamic programming over query × command, and the first key is the cheapest): short commands (20–140 chars) 2–4 ms for the first key and 3–9 ms at worst; long ones (480–4000 chars) 5–9 ms for the first key, 15–30 ms for the last ones, 21–30 ms at worst (up to 46 ms measured on another run). Preparing the list (once per change of the history) takes 5–6 ms / 12–23 ms. Only the first 256 characters of a command are searched (it was 512), so a word after the 256th character of a command is not found. A list of more than 1000 commands is searched once per frame (the last key wins; Enter, the arrows, Tab, Esc and Ctrl-R first bring the results up to date). `↑`/`↓` (or Ctrl-R again) move, **Enter puts the command in the editor and
  never runs it**, Esc closes and leaves the editor exactly as it was. What was already typed in the editor starts the query.
  It is a `combobox` with a `listbox` (`aria-activedescendant`).
- **Ghost suggestion**: while you type, the rest of the most recent command that starts with what you typed shows in grey after
  the cursor (exact prefix, same case first; never identical to what you typed; not for multi-line text or multi-line history
  entries). `→` or `Tab` with the cursor at the end of the line accepts it; Enter still runs only what you typed. It is not shown
  with a selection, while an IME is composing, while a command is running in the tab (what you type then goes to the program), or
  while walking the history with `↑`. It follows wrapping and scrolling, is clipped (it never makes the editor taller) and is not
  part of the text that is sent. Tab with no ghost does completion (next section).
- **The shell's history file (optional, off by default)**: the settings menu has "Also use the shell's history file for Ctrl-R and
  suggestions". When on, the service reads (read only, only the last 2 MB, at most 5000 commands) `$HISTFILE` if the service's
  environment has it, else `~/.zsh_history` (zsh, honours `ZDOTDIR`) or `~/.bash_history` (bash), through `GET /histfile`. zsh's
  extended format, its multi-line entries and its byte escaping are understood; bash timestamp lines are skipped. Those commands
  come after your own in the list. Nothing is written, copied into the saved state or logged. If the file is missing or not
  readable the option stays on but does nothing, and the menu says why. Limit: a `HISTFILE` set only inside your rc files is
  not visible to the service (it uses the default location).
- `↑` still walks only the commands submitted from the panel, as before.


## Tab completion

- **What Tab does.** In the editor, Tab completes the word under the caret. A visible ghost suggestion keeps priority: Tab
  accepts it, as before. While a command is running in the tab (what you type goes to the program) Tab does nothing, and with
  selected text it does nothing either. Nothing to complete = nothing happens: the focus stays in the editor and a Tab character is
  never typed. One candidate is written at once (a folder ends with `/`, a file or command with a space, a quote that was open is
  closed). Several candidates: the part they share is written (if it goes further than what you typed) and a small menu opens above
  the editor (it never changes the editor's height): `↑` `↓` move, `Shift-Tab` moves up, `Tab` or `Enter` accept the selected one
  (the first is selected when it opens), `Esc` closes it without touching the line, any other key closes it and does its normal
  job. At most about 8 rows show; the list scrolls. Each row has a type label (`dir` `file` `cmd` `alias` `func` `builtin`) and the
  typed part in bold. Each pane has its own menu and uses the session of its own tab. The menu is a `listbox`
  (`aria-activedescendant` on the editor).
- **Paths** (everything that is not the first word of a command, and any word with a `/`): looked up in the tab's *current* folder (the
  last one its shell reported; if that folder was removed, the project folder, then home). Understands `~`, `~/`, `./`, `../`,
  absolute paths, `$HOME` and `${HOME}` (what you typed stays as typed), backslash escapes and open or closed single and double quotes
  (a name is written back escaped the way the word was started). Hidden names only when what you typed starts with `.`. Order:
  alphabetical, ignoring case (upper case first on a tie), always the same. A symlink to a folder counts as a folder. At most 200
  candidates (the answer says `partial`), at most 20 000 entries read from one folder; names with control characters or that are not
  UTF-8 are ignored. After `./` or any path in the first word, only folders and executable files are offered.
- **Command names** (the first word of a command; also after `;` `&&` `||` `|` `&` `(` `$(`, a new line, `if` `then` `do`..., and
  after `sudo` `doas` `env` `time` `command` `exec` `nohup` `xargs` `nice` `builtin` `watch` `stdbuf` `setsid` `ionice`
  `caffeinate`, their `-options` and `VAR=value` words): the shell's aliases, functions, builtins and keywords, then the programs in
  its `$PATH` (regular files with an executable bit; each folder is listed at most once every 5 s). A name shows once, as the first of
  alias, function, builtin, program (the order a shell resolves it). Not understood: `sudo -u user cmd` (an option's value looks
  like a command), heredocs, arithmetic, `case` patterns.
- **Where the shell's own names come from.** The shell is asked, once per prompt and only when something changed, by its own prompt
  hook (`service/shell/init.zsh` and `init.bash`, the same ones that mark blocks). After the `D` marker of a prompt the hook sends
  `ESC ] 133 ; X ; <base64> BEL` with the `$PATH` and the names of aliases, functions and builtins/keywords (names only, safe
  characters only, no `_`/`+` private functions, at most 120 000 characters before base64). The service takes that sequence out of the
  output (it is never part of a block, never shown, and `D` already closed the block), keeps it in memory for that session and forgets
  it when the shell restarts. It costs, measured with 300 aliases and 300 functions: zsh ~0.3 ms per prompt when nothing changed and ~10 ms
  when it did; bash 3.2 and 5.3 ~2 ms and ~7 ms (one `$( )`; there is no way to get `compgen` output in 3.2 without a subshell).
  Why not a helper `zsh -f` / `bash --norc`: it would not see your aliases and functions, only the builtins. Aliases defined in a rc
  file show up from the first prompt; ones you define in the session show up at the next prompt. If the shell has not announced
  anything yet, the service's own `$PATH` is used and there are no aliases.
- **What it does not do.** It runs nothing of yours and never reads the content of a file (`readdir` and `stat` only, never
  `open`: a FIFO or a device among the files is just a name). It never expands `$(...)`, backticks, any `$name` but `HOME`, or
  `~user`: a word that has one is not completed (nothing is offered). It does not complete a program's options or arguments (`git
  checkout <Tab>` offers files, not branches). Matching is case sensitive. The caret in the middle of a word completes up to the caret
  and leaves the rest. In a multi-line text only the word under the caret is completed.
- **Time.** `POST /complete {line, cursor, sessionId}` answers within a budget of 400 ms for everything: what is already known comes
  back with `partial: true`. If a folder never answers (a dead network mount) two such stuck listings stop new ones from starting
  until they return, so the service's other file work is never starved. The panel drops answers that arrive after you typed something,
  moved the caret, pressed Tab again, or changed tab, and gives up after 1.2 s: typing is never held. Answer:
  `{items:[{text, kind, display?}], replaceFrom, replaceTo, common, closing, partial}` (offsets in UTF-16 units of the line; `text` is
  what replaces `line[replaceFrom..replaceTo)`; `common` is the longest shared start, already escaped; `closing` is the quote to close
  after a file or command). `400` for a `line` over 8000 characters or a `cursor` that is not an integer from 0 to the length, `401`
  without the token, `404` for an unknown session.
- **Privacy.** File and command names exist only in the answer and in the open menu: not logged, not saved in `termblocks-state`, not
  in `host.storage`. The snapshot is kept in memory only.


## Command-end notices and the git line

- **When a command ends and you are not looking.** A command that ran for more than the limit (10 s by default; the settings menu has
  "Notify when a command ends after": never, 3 s, 10 s, 30 s, 1 min, 5 min) and finished while the panel is not what you are looking at,
  or in a tab that is not shown in a pane, raises `host.toast` and puts a count on the panel's icon (`host.setBadge`, one per command not
  yet seen; the host takes 0 to 999, so a higher count is shown as 999). The count goes away when you look at the panel (it is visible and has focus) and the tab is on screen; the host
  also clears it when the panel is opened. Both a success and a failure are told: `✓ npm run build · 12 s`, `✕ exit 2 · make test · 40 s`.
  The command is cut to about 60 characters on one line (no escape sequences, never half an emoji; a lone surrogate in it becomes U+FFFD); **the output is never included**, and
  the text is only given to the local toast: nothing is logged, saved or sent anywhere (a command can hold a secret). Not told: a command
  restored from disk (it comes back as "interrupted"), one closed because its shell was restarted or ended, one that ran less than the
  limit, or any command when the setting is "never". At most one toast every 2 s: what ends meanwhile is told together ("3 commands
  finished (1 failed)"), and the badge counts all of them.
- **What "not looking" means is an approximation.** The SDK has no "the panel is visible" signal (it offers `host.toast`,
  `host.setBadge` and nothing for visibility or focus: `contract.d.ts` ToastRequest/BadgeRequest, `host.d.ts` `toast`/`setBadge`). The panel
  uses `document.visibilityState === 'visible' && document.hasFocus()` of its own frame. So typing in the chat next to the panel counts
  as "not looking at the panel" (a toast does come), and a panel the app does not keep running while hidden cannot notify at all (only the
  panel can raise a toast; the service cannot). Both are things only the real app can show: see "Known limitations / not yet verified in a real OpenChamber".
- **The git line** above the editor of each pane: `⎇ main !2 ?1 ↑1 ↓2` = branch, `!N` files changed (index or work tree; a file changed
  in both counts once), `?N` new files, `✖N` files in conflict, `↑A ↓B` commits ahead of / behind its upstream. `detached` for a detached
  HEAD, `main (no commits)` for a new repository, a `+` after a number when git printed more than the 1 MB the service reads. The tooltip
  says it in words. It appears only inside a repository and only when the answer is clean; anything else (no `git` in the service's PATH,
  not a repository, a failure, a timeout) shows nothing and no error. A branch name is shown as text, never as HTML.
- **What runs.** `GET /git` in the service runs `git --no-optional-locks -c core.fsmonitor=false -c gc.auto=0 status --porcelain=v1 -b`
  in the folder the session's shell last reported (never a folder from the request), with `GIT_OPTIONAL_LOCKS=0` (it never takes the index
  lock, so it cannot make your own git command fail), `GIT_TERMINAL_PROMPT=0`, `LC_ALL=C`, no stdin, and `GIT_DIR`, `GIT_WORK_TREE` and the
  other variables that would point somewhere else removed. `git` is looked up in the **PATH the service was started with** (not the
  shell's). It is spawned asynchronously in its own process group and killed (SIGKILL on the group) after **1 s**; the answer is cut at
  1 MB; one git at a time per session and one per folder; **the answer is kept 2 s** per folder (and dropped when a command finishes in
  that folder). The panel asks after each finished command, when the folder or the tab changes and when the panel gets focus, never
  while a command is running in the tab (a `git` of yours could be competing for locks), debounced, and an answer that is not the latest
  is dropped. It does not read files or show file names (only counts them). `ps` after a stuck git shows nothing left.
- **Security: `git status` can run commands a repository asks for.** While it compares files, git runs a repository's own
  `filter.<name>.clean` / `filter.<name>.process` (chosen by its `.gitattributes`) on a file that looks changed. Whoever controls a
  repository's `.git/config` and `.gitattributes` (a repository you just cloned, a submodule) can therefore run a command when `git status`
  runs. This is true of ANY `git status`, including the one prompts such as p10k run on their own each time you enter a folder; and this line also
  runs by itself when you `cd` into a repository. `-c core.fsmonitor=false` does not cover it and git has no switch for it. What the service
  does about it: before the status it asks git which filter drivers exist (`git config -z --get-regexp ^filter\.`, which runs nothing) and runs the
  status with every one of them switched off (`clean` and `process` empty, `required=false`, through `GIT_CONFIG_COUNT`, which sits above the
  repository's config), except git-lfs with exactly its own commands (`git-lfs clean -- %f`, `git-lfs smudge -- %f`, `git-lfs filter-process`; a
  driver called `lfs` with other commands is switched off like any other). A test uses a repository whose `filter.clean` creates a marker file: a
  plain `git status` creates it, the service's does not. **Not covered:** a filter defined only in a submodule's own config (the submodule's
  status is run by git itself), a git older than 2.31 (it ignores `GIT_CONFIG_COUNT`, so nothing is switched off), more than 40 drivers (git is not
  run at all), and anything else a repository could get `git status` to execute that git does not expose as a filter. If that is not acceptable,
  turn the line off (next item): then no git is run by the panel.
- **Turning it off.** The settings menu has "Show the git branch and state above the editor"; off means git is never run and the line
  never shows. (Stored in `host.storage`, key `git1`; the notice limit is in `notify1`.)
- **Layout.** The line lives in the strip above the editor, which also holds the "Ctrl-C interrupts" and ghost-suggestion hints. The first
  time a pane shows the line the strip grows by one line (about 16 px); after that the pane keeps that height, so going in and out of
  repositories does not move anything. (A pane that never saw a repository keeps the slim strip.)
- **Cost.** Measured on this Mac (SSD, load ~2): 20 000 files, status in ~52 ms (the filter query adds one more `git` call, a few ms); 100 000 files, ~183 ms. A repository where it takes more than
  1 s shows no line (the answer is `repo: false` and is kept 2 s so it is not asked again at once).
- **An OSC that never ends no longer hangs a block**. A program that printed `ESC ] ...` and never
  closed it (`printf 'pre-\033]133;Z;abc-after\n'`, a cut-off title or hyperlink, `cat` of a truncated file) made the output parser keep
  swallowing text, including the marker that ends the block, so the block stayed "running" and only Restart helped. Now an OSC that
  is not ended by BEL or `ESC \` is abandoned when a line break, CR, CAN/SUB, or an ESC that does not start `ESC \` arrives (so a real
  marker after it is still seen), or when it grows past the limit of its kind: 4096 characters, except OSC 52 (clipboard) 262144, OSC 8
  (hyperlink) 16384, the `133;D` marker 16384 (it carries the folder, which the hooks write up to 3 characters per byte: a 4096-byte folder is
  12288 characters, and a 4096-byte path is what Linux allows; 133;A/B/C keep 4096) and the shell's own `133;X` snapshot 200000 (those are swallowed, never shown). Past its limit an OSC is abandoned as above:
  what was held is shown as text, and the block still closes. A long OSC delivered in tiny pieces (a byte at a time) is held without copying
  (262144 characters, 1 byte per piece: 5.0 s before, 15 ms now; with real pty chunks of hundreds of bytes it was never a cost). What was held
  comes back as ordinary text (without the `ESC ]`); a CSI sequence broken in the middle (`ESC [` followed by anything but parameter and
  final bytes) and `ESC ESC` are handled the same way. Output speed (`yes | head -c 52428800` through a shell: 34.1 s before and after; the
  parser alone: plain text unchanged, colored output 220 -> 346 MB/s, a stream of short OSC 8 links 243 -> 183 MB/s, OSC 52 of 6 KB each 309 MB/s).
- **A folder name cannot hide the end of a block.** The shell reports its folder in `OSC 133;D;<exit>;<cwd>`. A name with a line break, CR, ESC,
  CAN, `;` or `%` in it would break that marker (and, with the parser rule above, leave the block "running"), so the hooks
  (`service/shell/init.zsh`, `init.bash`, bash 3.2 included) write those bytes (0x00-0x1F, 0x7F, `%`, `;`) as `%XX` in the folder only, and the
  service decodes them (`src/core/cwd.ts`): the folder comes back exactly, for the block's own folder, for the shell that restarts in it, for
  `/git` and `/complete`. A folder without those characters is sent exactly as before and a raw folder from an older hook or a forged marker is
  still accepted. The decoded folder is checked (a string, no NUL, at most 4096 UTF-16 units, well-formed); one that is not, or is longer, is ignored: the
  shell's previous folder stays, and the block closes all the same. Not handled: a folder name that is not valid UTF-8 comes back with U+FFFD in place of those bytes.


## Links in the output and "Copy as Markdown"

- **URLs are links.** An `http://` or `https://` URL in a block's output is underlined; a click asks the host to open it: `host.openUrl(url)`
  (`host.d.ts:63`; the SDK takes 1 to 2000 characters, `protocol.js:474`, and opens http(s) only: in the desktop app a local address opens in
  the browser panel beside the chat, anything else follows your setting for chat links, `API.md:154`). The link is a `<span>` with **no `href`**,
  so the iframe can never navigate by itself, and the URL is checked again at click time (`safeHttpUrl`: http/https only, at most 2000 characters,
  no whitespace, control characters, quotes, angle brackets, backticks or backslashes, a real host). Never `javascript:`, `data:`, `file:` or
  anything else; never `window.open`. If the host refuses or has no `openUrl`, the URL is copied instead and a toast says so. Dragging to select
  text that happens to include a link is not a click on it.
- **What counts as the end of a URL.** Whitespace, `< > " ' \` and the typographic quotes end it. A trailing `. , ; : ! ? …` is not part of it, and a
  closing `) ] }` is only when the URL has an opener for it: `(see https://x.org/a)` leaves the `)` out, `https://en.wikipedia.org/wiki/Foo_(bar)`
  keeps its own. **A URL split over two lines (or wrapped by a program) is not joined**: each line is looked at on its own, so the first half
  is a link to the first half. A URL of more than 2000 characters is not a link (the host would refuse it). The text of a link is always the URL
  itself: OSC 8 hyperlinks (a program's own "text that links elsewhere") are dropped by the service like every other OSC, so nothing can hide a
  different destination behind other words; their visible text is shown, not linked.
- **`file:line[:col]` paths are highlighted** (dotted underline): `src/app/main.ts:42:7`, `./a/b.py:10`, `/abs/x.go:5:1`, `~/x.sh:3`, `Makefile:12`, and a bare
  `main.go:12`. The line number is required (it is what tells `src/a.ts:12` from `12:30:45`, `example.com:443` or `10.0.0.1:80`), a bare name needs a
  known extension, and a path inside a URL is part of the URL. **⌘+click (Ctrl+click) copies it** (`path:line[:col]`, through the same clipboard path
  as the other copy buttons); a plain click does nothing. It does **not** open the file in an editor: the SDK has no simple call for that (its
  file APIs are for guests that are file editors; `openUrl` is http(s) only), so this is documented rather than attempted. Windows paths
  (`C:\dir\a.ts:3`) are not handled. Hovering a link shows what a click does.
- **Limits.** Only the first 20 000 characters of a line are searched; at most 20 links a line and 2000 in a block (the rest of a huge output
  just has none); the scan is a single pass with no regular expression that can backtrack (1 MB lines of hostile text take a few milliseconds:
  tested). Links are made when a line is drawn, from the line's text, so they work the same in the last 2000 lines, after "show all", and in a
  block that was folded and is opened again. Rendering cost: about 5 to 30 ms for 20 000 lines. The page is built from escaped text; the only
  attributes the links add are two numbers (the link's offsets in the line, from which the target is found again at click time).
- **"Copy as Markdown"** (the `M↓` button on each block): the command and its output as one block, with the language `sh`:
  ````
  ```sh
  $ npm test
  ... output without colors ...
  ```
  ````
  No ANSI, `\r` progress bars resolved to their last state, trailing blanks removed. The fence is longer than any run of backticks in the command
  or the output (a block that prints ``` gets a four-backtick fence) and nothing inside is changed, with one exception: a run of 199 or more
  backticks gets a zero-width space (U+200B) every 198, as in the chat message (otherwise a line of 200 000 backticks would need a fence of
  200 001 and could not fit the clipboard), so the fence is never longer than 199. It is made from the text the panel keeps
  for the block, not from what is on screen, so it works folded and for outputs of any length. The clipboard takes 32 000 characters: past that the
  oldest lines are left out, a line `… N lines omitted (clipboard limit)` says so, and the toast too. The result is **always
  within the 32 000**, whatever the content (100 000 lines, one line of 200 000 emoji, one of 200 000 backticks: tested): the content is cut to
  the budget first (the fence, the notice and the command are reserved) and the fence is worked out only for what stays, so it is always closed,
  and the host's `writeClipboard` is always the one used; a cut never splits an emoji.
  A command over 10 000 characters is cut. (`src/core/markdown.ts`, reusing `cleanOutput` and `fenceFor` of the chat message.) No keyboard shortcut.


## Filter, find, pin and compact

All of it is panel-side (no change to the service or to what it saves), with **no keyboard shortcut**: every control is a button, and the only keys are
inside the fields (Enter, Shift+Enter, Esc).

- **Filter a block** (funnel button in a block's actions): a bar at the top of its output with a field, `Aa` (match case), `±N` (0, 2 or 5 lines of
  context around each match, with a `⋯` between groups) and a count, "6 of 30,006 lines". Only the lines that contain the text are shown, **with their colors
  and links** (the text is matched without ANSI: "er" + a color change + "ror" matches "error"). It works on the block's **stored text**, not on the lines on
  screen: a match 28 000 lines above the 2000-line window is found. It shows the last 2000 rows; "show up to 20 000" raises that, and a line says how many
  older matches are not shown (the oldest go, because the end of an output is what a running block is about). It is **plain text, not a regular
  expression**, on purpose: JavaScript has no linear-time regex engine and a pattern such as `(a+)+$` on a long line would freeze the panel (a safe subset would be
  a feature of its own). Case-insensitive means `toLowerCase()` on both sides (no ß/SS or dotless-i folding). The query is cut to 200 characters.
  Escape (in the field) or `×` closes it. Each block has its own filter and nothing about it is saved.
- **Cost, measured** (Node, this Mac): one pass over 1 000 000 short lines 22-41 ms, two lines of 1 MB under 1 ms, choosing the rows to draw out of 1 000 000
  matches 35 ms. The scan goes in slices of ~8 ms spread over timers (`setTimeout`: `requestAnimationFrame` does not run in a hidden tab), so typing never waits. A
  block that is still running is followed **incrementally**: only from the first line that changed (a new line, a growing last line, a progress bar that redrew an
  older one: `AnsiView.touchedFrom`), never from the start, and the list is redrawn at most every 150 ms. Checked in the preview on a running block: 12 of 24, 17 of 34, 21 of 42,
  27 of 54 lines as it printed.
- **A folded block**: opening its filter **unfolds** it (you are about to read lines; the saved fold state is not changed). Folding it again hides the filter with the
  output, and it is brought up to date when the block is opened.
- **Find in blocks** (magnifier in the top bar; it acts on the pane that has the focus, and every pane has its own bar and state): plain text, case-insensitive
  unless `Aa` is on, over the stored text of **every block of that tab**, folded ones and lines outside a block's window included. Enter (in the field) goes to the next match
  **back in time**, Shift+Enter forward (the ↑ / ↓ buttons do the same); it starts at the newest match and wraps. The list is in chronological order, but it is **filled from the newest
  block backwards**, and **no block gives more than its newest 100 matches** (so one noisy block cannot hide the rest), up to 500 in all. When something was cut the label says so in
  words: "500 of 500+ · 5 blocks · newest 100 per block · 195 older blocks not searched" (a "+" only where a count was really cut; a block with exactly 100 matches is not "100+").
  A block with matches is outlined and shows "N matches" (`N+` only for a block that has more than it shows); going to a match **unfolds** its block (without changing its saved fold state),
  shows all the lines if the match is outside the window, closes that block's own filter, scrolls to the line and highlights it (the line, not the matched text). The results follow new
  output (refreshed a few times a second, without moving the view), are searched again when the pane shows another tab, and **at once when blocks go away** ("Clear finished blocks", the
  service's limit of 200 blocks, a restart), so the label and the arrows never point at blocks that are gone.
- **What the copy buttons use.** "Copy output", "Copy command + output", "Copy as Markdown" and "Send to chat" always use the block's **complete** stored output, even while its filter
  is on (the filter only changes what is drawn). Selecting text with the mouse and copying it copies what is on screen, so with a filter on, that is the filtered lines. (Left as it is on
  purpose: a filtered copy would be a separate button.)
- **⌘F is not bound.** Checked read only in the installed app (`Resources/web-dist/assets/penDragRelay-L1nMSuSP.js`): OpenChamber's default `find_in_file` is `mod+f`
  (customizable), so ⌘F/Ctrl+F collides with the app's own find. That is why the search is opened by a button.
- **Pin a block** (star in a block's actions; a ★ in its header while it is pinned, click it to unpin): the block moves to a **"Pinned"** section at the top of its tab's list (its heading counts the blocks, and the pin goes away with the block when the service drops it),
  in the order the blocks were run, and goes back where it belongs when unpinned. It keeps working like any other block (fold, filter, copy, links). Saved in `host.storage`
  under its own key `pins1`, keyed by the service's store id + session id + block id, exactly like the fold state: the service's saved state (`termblocks-state`) is
  **not changed**, older panels ignore the key, ids are dropped for blocks that no longer exist, at most 200 in all, and nothing carries over if the service started something new.
- **Compact mode** (settings menu, saved in `host.storage` key `compact1`): one-line headers (a long command is cut with "…"), less padding and spacing. The status mark and the duration stay; the folder and the whole command are in the header's tooltip. The actions live in the header, **in the flow just before
  the status** (shown on hover or when the block is selected): they make room by shortening the command, so they never cover the status, the duration or "Explain error".
  In a **narrow pane** (the width of the pane itself, by container query, below 880 px; the iframe is the panel) the header may wrap: the command keeps about 6 characters
  and is cut with "…", status, duration, "Explain error", the ★ and the "N matches" stay inside, and the actions take **a second row** of the header while they are shown (hover,
  selection or keyboard focus), so the header is taller then. When even that row is wider than the pane (about 260 px of buttons, so in panes under ~280 px, down to the divider's
  minimum of 120), the row **wraps again** (two or three lines of buttons), so every button stays reachable and nothing scrolls sideways; the search bar and the filter bar wrap
  the same way. The jump in height when the actions appear is not avoided (reserving the row would cost every block a permanent empty line): it is the price of never covering the status.
  Measured in the preview (below).
- **Layout check (preview).** The simulated host box has a **layout check** button, and `?width=360` limits the panel container to that many pixels. The check measures every block
  header with `getBoundingClientRect` at a panel width of 320, 360, 390, 480, 700, 900 and 1290 px, and with every pane forced to 120, 160, 200, 250, 280, 400 and 700 px (so the divider's
  minimum is covered), in three states (rest, selected = what `:hover` also does, keyboard focus) and fails if the command, **each action button**,
  "Explain error", the star, "N matches", the count, the duration, the status or the actions leave the header or the pane, overlap each other, if the command is under 40 px, or if
  anything scrolls sideways (the header, the list, the pane or the page). With `?width=N` it measures that one width as loaded (a script cannot make a saved split re-lay-out in a background tab). Last run, dark and light, with a failed block with a long command, a plain one, a folded one, a pinned one and a search with matches: **84 header checks each
  with one pane and 168 with a saved split (two panes), 96 at `?width=500`, 390 and 700 with the split, 0 failures in every run**; the command is never narrower than 49 px. With the container query switched off the check fails 54 times at 320 to 480 px (status, duration and "Explain error" pushed out of the pane), and with the actions row not wrapping it fails 126 times
  with a saved split at `?width=500` (buttons outside the header), so it does catch both. Two panes of 247 px with the mouse over a failed block: header 227 px wide, the 7 buttons in two rows inside it. `npm test` only holds a static check of the CSS (`test/compactcss.test.mjs`).


## Saved commands with parameters

A list of named commands, kept by the service, that you search from a palette and put in the editor with their `{{parameters}}` in view. Nothing is ever run
by choosing, filling in or saving one: the service only stores text, the panel only writes text in the editor, and you press Enter. **No keyboard shortcut is
bound**: the palette opens with the bookmark button of the bar (it acts on the pane that has the focus; each pane has its own palette), and "Save this command…"
is the bookmark button in a block's actions. Checked read only in the installed app (`Resources/web-dist/assets/penDragRelay-L1nMSuSP.js`): `mod+p` is OpenChamber's
`open_command_palette`, so ⌘P / Ctrl+P collides and is not used. Inside the palette the keys are the ordinary ones of a list in a field (↑ ↓, Enter, Esc), nothing global.

- **Palette**: a field with fuzzy search (`src/core/fuzzy.ts`, the same as Ctrl-R) over name + first line of the command, then the list: name (matched letters underlined), its
  parameters as small chips (`env=staging` shows the default), and the command on one line (line breaks as ↵). Enter or a click puts the command in the editor and closes the palette.
  Edit / Delete appear on the selected or hovered row; Delete asks first (in the row). "New" opens the form. All text goes in with `textContent`. The palette is exclusive with Ctrl-R and the
  Tab menu (opening it closes them; Esc closes it).
- **Save this command…** (bookmark in a block's actions): a small form with the name and the command (filled with the block's command; turn parts into `{{parameters}}`). Before saving
  it says which parameters it found, warns about look-alikes, and **warns when the command looks like it holds a secret** (a value after `token=`/`password=`/`--password`, a Bearer token, an
  API-key shape, a password inside a URL, a private key, and the password options of a few tools; a value that is itself a `{{parameter}}` is fine). Names with a prefix count (`GITHUB_TOKEN=`, `NPM_TOKEN=`, `DB_PASSWORD=`, `OPENAI_API_KEY=`, `AWS_SECRET_ACCESS_KEY=`, npm's `_authToken=`: the name may follow `_`, only a letter or digit before it hides it), `--author=me` / `AUTHOR=me` / `TOKEN_FILE=…` do not warn, and `-p x` is only flagged where the tool takes a password with it (`docker login`, `mysql*`, `sshpass`; `mysql -p mydb` is flagged too although `mydb` is a database name), as are `curl -u user:pass`, `redis-cli -a x` and `gh auth login --with-token`. It is a warning, never a block, and it misses plenty (`mkdir -p`, `ssh -p 22` are deliberately not flagged). The form states that the command is
  kept as plain text on disk (0600) and must not hold secrets. ⌘/Ctrl+Enter in the command field saves (plain Enter is a new line).
- **Syntax** (`src/core/params.ts`, pure, linear time, tested with 1 MB hostile inputs):
  - `{{name}}`: a parameter; name = a letter or `_`, then letters, digits, `_` or `-`, at most 32 characters.
  - `{{name=default}}`: with a default (up to 200 characters, no control characters or `{{` in it; it runs to the first `}}`; it is not trimmed).
  - `\{{`: a literal `{{`. Only the one backslash before `{{` is eaten.
  - Anything else between braces is **not** a parameter and stays as written: `{{ name }}`, `{{.Names}}`, `{{json .}}`, `{{a b}}`, unbalanced braces. So Go templates and
    `docker ps --format '{{.Names}}'` keep working. The one thing to know: `{{Names}}` (no dot) IS a parameter; write `\{{Names}}`.
  - At most 20 distinct parameters per command; a name that appears twice is one parameter (filled everywhere); with two defaults the first wins (the form says so).
  - A value is substituted once and never searched again (a value holding `{{x}}` stays text).
- **Choosing a command with parameters**: it goes into the editor **as written** (escapes `\{{` resolved, parameters left as `{{name}}` / `{{name=default}}`), the placeholders are
  highlighted behind the text (same layer trick as the grey suggestion), the first one is **selected** (so typing replaces it) and the line above the editor says `Fill in env, token, region · Tab next ·
  Esc stops`. While placeholders are left, **Tab / Shift-Tab jump between them** (going round). This is the one situation where Tab is not completion and does not accept the ghost suggestion: that line
  has neither (decided so the two never fight: with no placeholders left, or after Esc, Tab is completion again). Esc stops the mode and keeps the text. Typing a value is just typing in the editor.
  - **Enter does not run a line that still has placeholders.** With one that has no value: it selects it and says what to fill in. With only defaults left: it writes the defaults into the editor and waits for a
    second Enter, so you always see the final command first.
  - **No shell quoting is done.** What you type (or the default) is what runs: a value like `a; rm -rf ~` becomes part of the command, which is why you see the final text in the editor before Enter. Quote values
    yourself where it matters (`'{{file}}'` in the saved command).
  - **Line breaks and control characters in a value** (`checkValue`): pasting or dropping text that has a line break or control character while placeholders are being filled in is **refused** with a message (nothing
    is inserted), because it would run as a second command. Typing Shift+Enter is yours to do and visible.
  - A saved command **may be multi-line** (the editor is a multi-line field and runs it as one block like a pasted script); it is shown on one line in the palette.
  - Edge: a literal `\{{x}}` and a real `{{x}}` with the same name in one command are not told apart once in the editor (both look like the placeholder).
- **Where it is kept**: `<OPENCHAMBER_SERVICE_DATA_DIR>/saved-commands/saved.json` (folder 0700, file 0600), a **new** folder next to `termblocks-state`: the tab state's files and format are not touched. Written
  atomically by the same writer as the tab state (temp file in the folder, fsync, rename; `kill -9` leaves the old file or the new one) and read with `readRegularFile` (a FIFO named `saved.json` cannot block the
  service). Format `{"v":1,"commands":[{"id","name","command","createdAt","updatedAt"}]}`; unknown fields are ignored; an unreadable file, other version or non-JSON is renamed to `saved.json.bad` and the list starts
  empty (reported as `bad`; one damaged item among good ones is dropped, the rest kept). **Without a data folder nothing is written**: the list lives in memory, answers say `persistent: false` and the palette says
  "Not kept: … lost when it stops". A write that fails says so too (the request answers 200 with `persisted: false` and the panel tells you; the list stays in memory and the next save retries). No cloud, no
  network: the panel never sees a path.
- **Endpoints** (127.0.0.1, token like all the others, 401 without it): `GET /saved` → `{v,persistent,commands,bad}`; `POST /saved` with `{name,command}` creates, with `{id,name,command}` updates (200
  with the item, `persisted`); `POST /saved/delete` with `{id}`. Limits: 200 commands (409 beyond), name ≤ 80 characters (no control characters), command ≤ 8000 (line breaks and tabs allowed, other control characters
  refused), body ≤ 64 KB (413), types checked strictly (400), ids made by the service (`c` + 12 hex digits; a client id is only ever used to find an existing command; 404 when there is none). The panel checks every
  item of an answer again.
- **Tests**: `test/params.test.mjs` (expansion: escapes, defaults, duplicates, bad names, nesting, huge names, hostile values, 1 MB inputs in linear time, Tab stepping), `test/saved.test.mjs` (validation, file format,
  CRUD, limits, corrupt/FIFO files, memory-only mode, permissions, failed writes, `kill -9` rounds on the real writer, static audit of `src/service/saved.ts`), and a smoke step (401, validation, 413, files 0600/0700, survives a clean
  stop and a `kill -9`, corrupt file set aside, no data dir = memory). The panel's layout check also covers the extra action button and the wrapped top bar (168 header checks per theme with a split, 0 failures).
- **If the service does not answer**: every call of the palette and the form (list, save, edit, delete) is given up on after 10 s (the host's `serviceRequest` takes no abort signal, so the call is
  simply abandoned and a late answer is ignored): the form shows "service not responding" and the Save button works again, the palette shows "The service is not responding.", a delete says it could not.
  If the save did reach the service after all, the next time the palette opens it shows it (it reloads the list every time it opens).
- **What a saved command may hold, and what the service counts** (so none of it is a surprise):
  - A carriage return is refused with 400, in the name and in the command (a CR makes a line look like it ends where it does not). The form changes CRLF and a lone CR to LF before sending (`normalizeNewlines`; a
    `<textarea>` already gives LF, so this only matters for text put into it by script), so a command copied from a Windows file saves fine; a client that talks to the service directly gets the 400.
  - Lone surrogates, bidirectional controls (U+202A–U+202E, U+2066–U+2069), U+0085 and zero-width characters are **accepted as text** in names and commands: they are only ever shown with `textContent`, never interpreted,
    but a command that holds them can look different from what it does (the editor shows it before Enter; the palette shows the raw text). Only C0 controls other than line break and tab, DEL, U+2028 and U+2029 are refused.
  - The 64 KB limit of a request body counts **bytes** (the body is read as bytes and decoded as UTF-8 once, see "Full-screen programs with xterm.js": a multi-byte character split between two chunks stays whole); the limits that matter (80 / 8000 characters) are checked on the decoded text.
  - The saved-commands folder is made 0700 like `termblocks-state`: if `saved-commands` is a **symlink**, the `chmod` follows it and tightens the folder it points to (the same behaviour as the tab state's folder; the
    files in it are written with `wx` and renamed, never opened by name).
- **Limitations**: the in-editor highlight is a layer behind a plain `<textarea>` (it follows scrolling and selection, not a custom editor); no import/export and no folders for saved commands; no sync between computers (by
  design: no cloud); the palette draws at most 60 matches and says "N more — type to search" when there are more (there are at most 200 commands).


## Full-screen programs with xterm.js

When a program switches to the **alternate screen** (`ESC[?1049h`, also `?1047h` and `?47h`, alone or among other parameters such as `ESC[?25;1049h`), its block turns into an interactive terminal
drawn by [xterm.js](https://xtermjs.org) inside the card: `vim`, `less`, `man`, `git log` through a pager, `htop`… When it leaves (`ESC[?1049l`), or the command ends for any reason, the card is a normal block again,
**with the output the program printed before and after** (the screen itself is not kept: it is a screen, not text).

- **How the bytes get there.** The service's stream parser keeps doing what it did (text lines for the normal path) and, between the enter and the leave, hands the program's output **raw** (escapes kept; every OSC is dropped,
  as everywhere) to a bounded buffer (`src/core/altscreen.ts`): the newest 2 MB per session at most (cut back to about that when it passes 2.5 MB, at a screen clear / cursor-home if one is near, else at an escape, never inside an
  escape or a surrogate pair), so nothing grows without limit (8 sessions: 20 MB at the very worst). It is runtime state: **nothing of it is written to disk** (the on-disk format of the tab state is untouched; `fullscreen` was
  already saved, `alt` is not).
- **How the panel reads it.** `GET /raw?sessionId=&id=&from=` (token like all the others; 401 / 404 / 400) answers `{active, id, from, next, total, data, reset, more, cols, rows}` with **absolute offsets**: the panel asks for what came after
  the offset it holds (at most 400 000 characters per answer, paged with `more`), and `reset: true` means the part it wanted was already dropped, so it starts the terminal over (`reset`, then `ESC[?1049h`, then the data). Opening
  the panel (or reloading it) while a program is on the screen **replays** it from the buffer. The service sends an event `raw` (at most ~20 a second, leading edge) when there is more; the panel also asks twice a second while a
  terminal exists, hidden or not (one tiny request), so a missed event, or a host that sends none (the preview), never freezes a screen.
- **Keys go straight to the program.** xterm.js turns keys, **paste (bracketed paste when the program asked for it)** and **IME** text into bytes; they go to `POST /input` in order, in pieces of at most 16 KB, one request at a time (the service
  takes at most 65 536 characters per call: `400` beyond, `400` for a non-string). **Esc, Ctrl-C, Ctrl-D, Tab, arrows** are the program's. The only keys not sent are those with **⌘** (⌘C ⌘V ⌘A… belong to the browser / the app: a program has no ⌘ key)
  and Ctrl+Shift+C / V (copy / paste on Linux and Windows). While the focus is inside the terminal the panel's own keys (⌘⇧C copy output…) do nothing; **no shortcut of the app is taken outside the terminal**, and none is bound by the extension.
  Selecting text with the mouse and copying with ⌘C copies what xterm selected.
- **Size.** The terminal fits its box (the card is as tall as the list, minus its header) with the fit addon, and sends **its own size** to `POST /resize` for this session only (`alt: true`): `TIOCSWINSZ`, so the program gets `SIGWINCH` and redraws.
  While a program owns the screen the **shared size** (the one `stty size` shows and the other tabs use) is left alone and comes back, on the pty too, when it leaves; a late resize from a terminal that is already gone is ignored (200, `ignored`) and never
  becomes the shared size. Every session has its own screen and its own size; a session is never in two panes. Panes, tabs and the divider refit the terminals (a timer, not `requestAnimationFrame`).
- **A program cannot close its own block by mistake, and a dead one cannot leave the block stuck.** Inside the alternate screen only `OSC 133;D` (the shell's end-of-command marker, printed after the program is gone) has an effect: it
  **always** takes the block back to normal, even when the program was killed without `ESC[?1049l`. `133;C` (a new command) and `133;X` (the shell's snapshot) are ignored there and every other OSC is dropped, so what a program draws
  cannot start, end or rename anything. A `ESC[?1049l` while not in the alternate screen is dropped, a second `ESC[?1049h` while in it changes nothing.
- **A replay is never answered twice.** xterm.js answers the queries a program writes (device attributes `ESC[c`, cursor position `ESC[6n`, mode reports…) by emitting the answer as typed input. When the panel is opened or reloaded in the middle of a program, the stream is replayed into a fresh
  terminal, which would answer again, and the stray answers would reach the program as keys (vim with `x:wq` lost the `x`). So `/raw` also says `seen` (how far readers had already been served) and the panel (`src/panel/altfeed.ts`) **drops the terminal's automatic answers while data below `seen` is being written**
  (up to the write callback, on every page of a paged replay, and after a `reset`); data that is new is answered as usual (vim's own start-up queries are). Only automatic answers are dropped (`isAutoReply`: device attributes, cursor position, status, mode and window reports, focus events and the DCS/OSC string replies);
  a key, a paste, IME text or a mouse report always goes. One look-alike: Shift+F3 is `ESC[1;2R`, the same shape as a cursor-position report, so that single key is lost if pressed in the few milliseconds of a replay. Measured with real vim and a real xterm.js (the headless build, wired like the panel):
  reload in the middle of a session, then `x:wq`: with the gate 0 stray answers and the file ends as `ello`; without it 4 stray answers and the `x` is lost. A reset goes through the terminal's write queue (`ESC c`), so data still queued before it cannot land on the fresh screen.
- **A program that leaves and comes back between two reads** (`less` → `v` → vim). Each entry into the alternate screen is a new **generation** (`gen`): its buffer starts at offset 0 again, so an offset held from the old one means nothing. `/raw` returns `gen`; the panel sends the one it knows (`&gen=`);
  another generation, or a `from` beyond what exists, gets `reset: true` from offset 0 and the terminal starts over.
- **The pty and the terminal agree after a new entry.** Leaving the alternate screen puts the pty back to the shared size, while the panel's xterm keeps its size across generations, so after `less` → `v` → vim the program would draw for the shared size (85×30) while the terminal is 86×30 (the last line lands on the one above).
  Two things make them converge without waiting for a resize: the service remembers the last size the panel's terminal asked for **in this command** (`altSize`, runtime only, dropped when the command ends) and applies it as soon as a new entry starts; and the terminal says its size again on every new screen (first answer, new generation, reset; forced even if it did
  not change, and only once it has been fitted). `alt: true` on `/resize` is always the full-screen program's size, even if the request names no session, so it can never become the shared size. With real `less` → `v` → `vim`, asking vim for `&lines.'x'.&columns`: vim 30×86, terminal 30×86.
- **A program killed in raw mode does not leave the tty raw.** `kill -9` on vim, less or htop leaves the pty without `ICANON`/`ISIG`, so Ctrl-C stops working for the next commands. When the end marker of a command that used the alternate screen arrives, the service sends the relay a control line `T`, and the relay switches back **only** `ICANON ISIG IEXTEN`
  (local), `ICRNL IXON BRKINT` (input) and `OPOST ONLCR` (output) with `tcsetattr` on the pty (`restore_tty` in `ptyrelay.py`). It does **not** run `stty` in the shell or send anything to it, so zle, powerlevel10k and every precmd hook are unaffected; `ECHO` stays as the shell set it (off); only commands that used the full screen are touched.
  **Known limit:** a program in raw mode that does NOT use the alternate screen (a raw-mode prompt, `stty raw` by hand) and dies with `kill -9` still leaves the tty raw in zsh, and Ctrl-C stops working until the shell is restarted or something resets it (`reset`, `stty sane`). A Ctrl-C a few milliseconds after the start marker can hit the shell before it has forked, as in any terminal.
- **Request bodies are read as bytes.** Chunks are accumulated as Buffers, the limit is in **bytes** (`/input` 1 MB, `/resize` 64 KB, saved commands 64 KB, everything else 2 MB) and the text is decoded as UTF-8 once at the end, so a multi-byte character cut between two chunks stays whole. A body over the limit is read to the end and dropped (so the client sees the answer)
  and gets an explicit **413** (`body too large (at most N bytes)`), unless it keeps going past 32 MB, which is cut off. `/input` takes at most 65 536 characters (400 beyond; 32 768 emoji, which are 131 072 bytes, go through) and the panel sends pieces of 16 384.
- **`claude` and `htop` were NOT verified.** The goals for full-screen support were `vim`, `less`, `htop` and `claude`; here only `vim`, `less` and `git log` through `less` could be run for real. `htop` is not installed on this machine. `claude` (v2.1.336) **does not enter the alternate screen** here, not even with `CLAUDE_CODE_NO_FLICKER=1`: it runs as an ordinary block,
  so nothing about it was exercised and this is not claimed. Both are still to be checked in the real app.
- **No HTTP timeouts of its own.** The service sets none: it uses Node's defaults (`requestTimeout` 5 min, `headersTimeout` 1 min, no socket timeout), so a client that sends a body slowly (a body that drips) keeps its connection open as long as Node allows; only the size is limited (bytes, 413), not the time. The server listens on 127.0.0.1 only and every request needs the token, so the only client is the OpenChamber host; a hard timeout is not worth the risk of cutting a legitimate slow paste.
- **One session = one panel.** If the same session is shown by two browser tabs (or two windows) of the panel at once, both terminals answer the program's queries and both send their keys: the answers are duplicated. The extension never shows a session in two panes of one panel; opening the panel twice is not supported.
- **Theme.** The terminal uses the panel's CSS variables for its 16 colors, background, text and selection, so light and dark follow the app (re-read whenever the box is fitted).
- **No network, no CDN.** `@xterm/xterm` and `@xterm/addon-fit` are bundled into `panel/main.js` by esbuild and xterm's stylesheet is inlined in `panel/index.html` (`scripts/build.mjs`; the preview does the same). Nothing is fetched at run time.
  Pinned in `package.json` to exact versions: **`@xterm/xterm` 6.0.0** (latest stable, MIT) and **`@xterm/addon-fit` 0.11.0** (latest, MIT). Neither has an install script. The renderer is xterm's default DOM one (no WebGL, no canvas addon).
- **Bundle size** (what the panel loads: `panel/index.html`, the script and the styles inlined, not minified): **785 907 bytes, 181 608 gzipped**, before xterm.js was added 315 194 (77 181 gzipped), i.e. **+470 713 bytes (+104 427 gzipped)**; `panel/main.js` alone 746 682 (was
  283 698), `service/main.js` 93 275 (was 85 926). Almost all of it is xterm.js (about 345 KB minified by its authors).
- **`PAGER=cat` stays, on purpose**. Less, `man`, `vim` and `git` with a pager **work** (tested with real `less`, `git log` through `less` and `vim`, see below), but with the pager off `git log`, `git diff` or `man` leave their whole
  text in the block: it can be searched, filtered, folded, copied and sent to the chat, which is the point of a block. With a real pager the block would only have the screen of the moment (not kept). So `PAGER` and `GIT_PAGER` are still `cat`; run
  `less file`, `man x`, or `GIT_PAGER=less git log` (with `LESS=R`: git's default `LESS=FRX` has `-X`, which never uses the alternate screen) when you want the pager. To change it: the `env` of `startShell` in `src/service/main.ts`.
- **What was tested.** Unit (`test/altscreen.test.mjs`, `test/altfeed.test.mjs` with the real xterm.js parser (`@xterm/headless` 6.0.0, a dev dependency only: it is not bundled), `test/bundle.test.mjs`): detection of enter/leave for 1049 / 1047 / 47, h and l, mixed parameters (`?25;1049h`, `?1049;25l`, `?47;1049h`), look-alikes that are not (`?1048h`, `1049h` without `?`, `?10490h`…), a stream **split at every
  position** and one character at a time giving the same events, `C`/`X`/other OSC ignored inside, `D` recovering a program that died inside (split in every way), hostile input (1 MB of unfinished escapes), the normal path unchanged; the raw buffer (absolute
  offsets, paging, the cap with 200 MB through it, `reset`, cut points, surrogates); `pieces`; and that `alt` is never saved. Smoke (zsh and bash): `/raw` `/input` `/resize` give 401 without a token, 404 for an unknown session, 400 for bad bodies; a **test program**
  (`test/fixtures/altprog.mjs`: prints, enters the alternate screen, draws its size and the keys it receives, redraws on resize, leaves on `q`; `--die` is killed inside; `--long` keeps drawing) proves the enter, the replay from offset 0, keys arriving through `/input`, the resize reaching
  the program (`SIGWINCH`) without touching the shared size, the pty size back after, the output before and after kept and the screen not in it, `D` recovering the dead one, and a drawing program staying bounded; and, when installed, **real `less`, `git log` through `less`
  and `vim`** are entered, drawn, driven with keys and left cleanly. In the preview (real service, xterm.js in the browser, dark and light) the test program, `less` and keys typed into the terminal were checked, including reopening the panel at 700, 500, 420 and 320 px
  wide with the program on the screen (the terminal refits to its box and the program redraws at that width) and the stream replayed. **Not** run: `htop` (not installed here) and `claude` (needs an account; it does not use the alternate screen by default).
- **Cost of the normal path.** Measured before and after (`yes | head -c 52428800` through a shell and the service): **34.0 s and 33.9 s before, 33.7 s twice after**. The parser alone (Node): plain text unchanged, colored output ~250 MB/s, private-mode sequences that are not alternate-screen switches ~120 MB/s, the raw path ~250 MB/s.
- **Limitations.** The screen is not kept after the program leaves (and the block's text has no copy of it). Scrollback is off (full-screen programs have their own). One terminal per block, shown in the card (not a separate window); the card is as tall as the visible list. The preview's browser tab, when hidden, does
  not render, so xterm cannot measure and the first fit waits for the tab to be shown (a harness effect; in the app the panel is visible). The service writes to the pty with the size of the last `/resize`; a program that ignores `SIGWINCH` keeps its old size. A program that
  writes more than 2 MB faster than the panel reads loses the oldest part and the terminal restarts from the next screen clear (a flicker, never a stall). Not checked in the real app: see "Known limitations / not yet verified in a real OpenChamber".


## Running in a Linux container (read-only root filesystem, non-root user)

Termblocks is meant to also run in a locked-down container (for example an OpenChamber server in a pod: no root, read-only root filesystem, a small writable data folder). **It was only simulated locally; it was never run in a real
pod or server.** The simulation is a Docker container from the public image `node:24-bookworm` with `--user 10001:10001`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, the repository mounted read-only, and small writable tmpfs for `/tmp`,
`HOME` and the data directory. The extension opens no outgoing connection at all (xterm.js and everything else is bundled; the service listens on 127.0.0.1 only), so an egress policy does not matter to it. `scripts/pod/run.sh smoke|test|strict|writes`
repeats the simulation (needs Docker; mounts the repository read-only and sends nothing anywhere; `--network none`).

**What the image has** (measured): Node v24.23, **python3 3.11.2** (with `pty` and `termios`), **bash 5.2.15**, git 2.39.5, `script` (util-linux 2.38.1), `stty`, `ps`, base64, sed, awk. It does **not** have `zsh`, `less`, `vim`, `vi`, `htop`, `tmux`, or a `python`
(only `python3`). The user id has **no `/etc/passwd` entry** (`os.userInfo()` throws; the service copes, `HOME` comes from the environment). Only `/tmp`, `HOME` and the data directory were writable.

**The relay needs `python3`.** `service/ptyrelay.py` (a PTY relay without native modules: resize with `TIOCSWINSZ`, a control line to restore the tty, hang-up and SIGKILL of the whole process group) runs unchanged on it. `script -q /dev/null` cannot replace it (no resize, no control
channel, no foreground-group handling, no tty restore): if an image has no `python3`, a different relay would be needed (a Node-only one over `script`, or a small static binary). None exists. **Requirement: `python3` (3.9+) and `bash`;** zsh is optional.

**Verified in the simulation** (with the final code):
- `node scripts/smoke.mjs bash` inside it: all steps pass (zsh is absent, so only bash; on macOS zsh and bash each pass all of them). It also passes **without an init process** as PID 1 (zombies of orphaned jobs are then not reaped by Node; they hold nothing, and the smoke does not count a `<defunct>` entry as a leftover)
  and with **`/tmp` mounted `noexec`**, except for the one step that writes a fake `git` script into `/tmp` and runs it (the extension itself never runs anything from `/tmp`).
- `npm test` inside it: all pass; the tests that need `zsh` or a bash at `/usr/local/bin` are skipped (6).
- `scripts/pod/scenario.mjs`, **strict mode** (everything read-only except the data directory; `HOME` is a folder that does not exist; `/tmp` read-only): the service starts, the default shell is bash and only bash is offered, a tab that asks for zsh gets bash, commands, `git status` in a repository the user owns,
  big output, Tab completion, saved commands, a full-screen program (the test program: enter, keys, resize, leave, before/after output kept), a program killed with `kill -9` in raw mode (Ctrl-C still works afterwards), **`kill -9` of the service and restart** (blocks restored from the data directory, the running one "interrupted",
  saved commands still there), a clean `SIGTERM` (no relay, shell or job left): all checks ok, and **nothing was created or changed outside the data directory**, with no error about a file the service could not write. The data directory ends up with `termblocks-state/` and `saved-commands/` (0700) and 0600 files.
  **Writes mode** (`/tmp` and `HOME` writable): the service created nothing in `/tmp`, `HOME` or anywhere but the data directory (what appears in `HOME` is `.bash_history`, which **bash itself** writes when a shell ends).

**Changes made because of it:**
- **zsh asked for, not installed → bash.** A saved tab or the panel's shell menu that says zsh (the state may come from a Mac) starts bash on a machine without zsh, and the tab says bash from then on. Executables are looked up in the usual places and then in every folder of the service's `PATH` (zsh, bash, python3).
  The sessions answer has `shells` (what is installed) and the panel's shell menu offers only those.
- **`LANG`**: if the service has none, a Linux shell gets `C.UTF-8` (Debian has no `en_US.UTF-8`, so the old default silently meant plain C: non-ASCII names became `?`); macOS keeps `en_US.UTF-8`.

**Things to know in such a container:**
- **Login shells reset `PATH`.** On Debian `bash -l` reads `/etc/profile`, which replaces `PATH`: what the service was started with that is not in the shell's own startup files is gone **inside the shell**, and Tab completion (which uses the shell's PATH) will not offer it.
- **git and a folder owned by another user** (`dubious ownership`): the context line above the editor does not appear (`/git` answers `{repo:false}`), as for any git failure. Project folders should belong to the service's user.
- **HOME not writable**: the shell cannot save its own history (`~/.bash_history`); the panel keeps its own history in `host.storage`, so only Ctrl-R over the shell's history file (opt-in, read only) is empty. The extension never edits `.zshrc`/`.bashrc`.
- **No `less`/`vim`/`htop` in the image**: a full-screen program has to exist in the container. The full-screen path was tested there with the test program only; `less`, `git log` through `less` and `vim` were tested on macOS.
- **`PAGER=cat`** stays (see "Full-screen programs with xterm.js"), which also keeps `git log` and `man` from needing a pager.

**Not verified:** a real pod or server: its init process (are orphaned jobs reaped?), whether its `/tmp` and `HOME` are `noexec`, the real data directory (path, size, permissions, whether it survives a restart), the real user id, that its image has the same `python3` and `bash`, installing from a git URL there, and the real OpenChamber iframe
(keyboard, IME, clipboard in the browser).


## Persistence

When OpenChamber starts the service it gives it a data directory (`OPENCHAMBER_SERVICE_DATA_DIR`). The service keeps the tab
list and every tab's blocks there, and restores them on the next start. Without that variable (or if the directory cannot
be used) it runs from memory only, silently.

- **Where:** `<data dir>/termblocks-state/` (created `0700`): `meta.json` (the tab list: order, initial tab, id counter) and one
  `session-sN.json` per tab (its blocks with their output, its last folder, its shell). Files are `0600`. Nothing is ever
  written outside that directory, and nothing from the output is ever logged.
- **The output of your commands is written to disk** (up to the same ceilings as in memory: 200 blocks / 6 MB shared by the
  open tabs, 1 MB per block, a command is cut at 100 000 characters). Output can contain secrets (tokens printed by a
  command, `cat .env`...). It stays in that directory until you clear it: close a tab (deletes that tab's file), use "Clear
  finished blocks" (rewrites the file without them), or delete the folder `<data dir>/termblocks-state` with the service stopped.
  Uninstalling the extension in OpenChamber removes the data directory.
- **Tabs over the limit (overflow):** when more than 8 valid tab files exist, the first 8 (the ones `meta.json` lists, else by id) are
  restored and the others are the *overflow*: their files stay untouched in `termblocks-state/`, their ids are recorded in `meta.json`
  (`overflow`, an optional list, absent in older files) and the (i) diagnostics show them under `restore.ignoredIds`. They are never
  brought back as tabs afterwards, however many tabs you close; the id counter (`seq`) already counts them, so a new tab never gets one
  of those ids. To bring one back you would have to do it by hand; the files can also simply be deleted (stop the service first). Ids of
  overflow files that no longer exist are forgotten at the next start. A valid tab file that is in neither the tab list nor the
  overflow, with room left, is a tab that was just opened when the service died (its file was written, `meta.json` was not yet): it is
  *adopted* (`restore.adopted`). The panel mentions an overflow once, when it first appears. Values in the files are range-checked (a
  damaged file is set aside as `.bad`) and a command or folder is cut when loaded (100 000 / 4096 characters, never inside an emoji).
- **Restore:** same tab ids and block ids (they continue from where they stopped; block ids jump by 1000 so a block that never
  reached the disk before a crash can never share an id with a new one). A block that was running (or waiting) is restored as
  finished with an "interrupted" badge (exit 130 inside, dashed amber border; no "Explain error" for it and it does not turn
  the tab red). Each tab's shell starts again at the first panel attach, in its last folder; if that folder is gone it starts
  in the project folder, and a tab nobody had used yet starts in the project folder. More than 8 saved tabs: the first 8 come
  back, the rest is left on disk untouched and the panel says so.
- **Writes:** asynchronous and off the path of the pty output: a change only marks the file, a throttle (about 1 s) later writes
  the current state to a temp file in the same directory, `fsync`s it and renames it over the old one. A `kill -9` at any
  instant leaves the old file or the new one, never half of one. Leftover temp files are removed at start. A clean stop
  (SIGTERM/SIGINT) writes everything first (at most 2 s).
- **A file that cannot be understood** (corrupt, another version) is set aside as `<name>.bad` and ignored; the service starts
  anyway. A bad block inside a good file is dropped alone.
- **Ids:** `boot` is still "this run of the service". The new `store` field (in `/sessions` answers) is the identity of the saved
  state: it stays the same across restarts while the state is restored. The panel keys its own saved UI state (`tabs`,
  `collapse2`, `layout1` in `host.storage`; same formats as before) on `store`, so tab names, layout and folds survive a
  restart; if the saved state is lost, `store` changes and the panel starts clean as before.
- `TERMBLOCKS_PERSIST_DEBOUNCE_MS` (tests only) shortens the write throttle.


## Shortcut collisions found (nothing is bound)

Checked in the installed app (`/Applications/OpenChamber.app`, read only: its web bundle and the Electron menu strings):

- `⌘W`: COLLIDES. Electron menu item "Close" is `CmdOrCtrl+W` (`closeTabOrWindow`), and the UI also shows `mod+w` for
  closing the context-panel tab; `alt+w` is the default for `close_session_tab`.
- `⌘1…9`: COLLIDES. The default shortcut `switch_session_tab` is "mod + 1…9" (it switches the app's own session tabs).
- `⌘T`: no default binding and no Electron menu accelerator found. `⌘⇧T` is `cycle_thinking_variant`. Not confirmed: whether
  the web runtime's browser (or the Electron shell) takes `⌘T` first, and whether key events inside the panel's iframe
  reach the host before the panel (the SDK docs only say so for the file editor).
- Also taken: `mod+alt+←/→` (`switch_session_previous/next`), `mod+n` (`new_chat`), `mod+k …` (a chord), `⌘⇧E` (`expand_input`).

The only keys the extension binds ( all with the focus in the editor of a pane, none global): `Ctrl-R`, and `→` / `Tab` at the end of
the line when a ghost suggestion is visible. Checked the same way (recounted from `Resources/web-dist/assets/penDragRelay-L1nMSuSP.js`: 90 shortcut actions, of which 64 have a
default key written as a literal string and 26 are `__unassigned__`; 48 of the 64 carry `customizable` right after the key): none of those 64 is `ctrl+r`, `mod+r` or
`→`; the Electron menu has no `Cmd/Ctrl+R` accelerator (its accelerators are `,` `.` `P` `N` `B` `J` `L` `C` `W` `[` `]`,
`Cmd+Shift+F/N`, `Cmd+Alt+L/N`, plus zoom and the `menuKey` ones: none is R) and no `reload` role. The default `tab` binding
is `cycle_agent` (the OpenChamber chat); not confirmed whether key events inside the panel's iframe reach the host, but Tab was
already swallowed by the editor and only does something different while a ghost is visible. (On Windows/Linux
or in a plain browser `Ctrl-R` is "reload": the editor calls `preventDefault`, which browsers honour for this key.) Already
shipped and still colliding: `⌘↑` (select the previous block) is OpenChamber's `search_prompt_history` (`mod+arrowup`).


## Notes on what the service reads

- The shell's history file is a path from the environment (`$HISTFILE`, `$ZDOTDIR`, `$HOME`), never from a request. A **symlink** in
  its place is followed (a link to a regular file is read; a link to a FIFO or device is refused). Anything that is not a regular
  file (FIFO, socket, device, directory) is refused without being opened, and files are opened `O_NONBLOCK` and re-checked after
  opening, so such a path cannot freeze the service; the same reader is used for the saved state and the config file.
- If `seq` in `meta.json` is 1 000 000 or more (or `nextId` in a session file is over 1 000 000 000, or either is not a safe integer)
  the file is treated as damaged: **the whole `meta.json` goes to `meta.json.bad`**, so the tab names, layout and order kept there are
  lost (the sessions themselves are still found, by their files, and restored in id order).
- `config.json` (the chosen shell) is written like the saved state: a temp file, `fsync`, rename (asynchronous): never by opening the target, so a
  FIFO in its place cannot freeze the service (the rename replaces it). Nothing in the service opens a path from the disk or the environment in a
  way that can block (a test audits `src/service`).


## Not implemented

- Full-screen programs are drawn by xterm.js inside the card (see "Full-screen programs with xterm.js"); `PAGER`/`GIT_PAGER` are still `cat`, so `git log` and `man` leave their text in the block.
- AI. The shell runs without a line editor (`no_zle` / `--noediting`), so Tab completion is the panel's own (see "Tab completion"): it knows paths and command names, not each program's options or arguments.
- No keyboard shortcuts for tabs (`⌘T`, `⌘W`, `⌘1…9` are NOT bound; see "Shortcut collisions" below). Everything is by
  button, click and double-click.
- No keyboard shortcut for fold yet. `⌘E` / `⌘⇧E` were considered, but `⌘⇧E` is OpenChamber's own "expand input"
  (default binding, customizable); a key is only bound after checking it against the app. Button and header click are the way for now.
- A command that was running when the service stopped is not resumed (see "Persistence": it comes back as "interrupted"),
  and shell state is not saved: variables, aliases, functions, `cd` stacks and a program's own state are gone after a restart
  (only the last folder is kept). Without `OPENCHAMBER_SERVICE_DATA_DIR` nothing is saved at all.


## Limitations and unverified areas

Everything below was developed and tested against the real service (shells, pty, git, `less`, `vim`) with a **simulated host** (`node scripts/preview/run.mjs`, a browser page that stands in for OpenChamber's iframe and `host` object), the unit tests
and the smoke test. It has **not** been checked in a real OpenChamber (desktop or server). If you try it there, these are the places most likely to differ:

**Host integration (only the real app can show it)**
- `host.storage` as the real store for tabs, layout, folds, pins, compact mode and settings (the preview uses `localStorage`); that the keys used by the panel are accepted and survive a reload and a service restart.
- `host.compose` ("Send to chat" / "Explain error"): that the text lands in the chat field **without sending** and is appended to what was typed; the fallback (copy to the clipboard) when `compose` is missing or rejects.
- `host.writeClipboard`, `host.openUrl` (links), `host.toast` and `host.setBadge` (command-end notices). The SDK has no "panel is visible" signal: the panel uses `document.visibilityState` and `document.hasFocus()` of its own frame, so typing in the chat next to the panel counts as "not looking" (a toast does come),
  and a panel the app does not keep running while hidden cannot notify at all.
- Service events (`emit`) arriving in the panel: the "live" dot and the (i) diagnostics button show it; a 2 s poll covers a missed event.
- `onDirectory`: switching project moves the initial tab only while nothing has run in it.
- Whether the app intercepts keys before the iframe (Tab, Ctrl-R, Enter and Esc inside the palette and forms, everything inside a full-screen program, ⌘-clicks). Extension shortcuts are deliberately few; see "Shortcut collisions found".
- Light and dark themes, narrow and split panels in the real app (the preview has both themes and a width test: `?theme=light`, `?width=N`, the "layout check" button).
- IME (Japanese, Chinese, dead keys) in the editor, the Tab completion, the history search and xterm.js.
- Drag of the pane divider with the mouse inside the real iframe (pointer capture, release outside the panel).

**Shell and system**
- Your own `.zshrc`/`.bashrc` (plugins, themes such as powerlevel10k, `PATH` changes): only test shells and test hooks were used. Aliases, functions and builtins for Tab completion, the prompt staying quiet, and folders with unusual characters in their names should be checked with your setup.
- Large real repositories for the git line (monorepos, submodules, worktrees, rebase/merge states, `git-lfs`): measured here with synthetic repositories only (20 000 files ≈ 52 ms, 100 000 ≈ 183 ms). Past 1 s the line just does not appear.
- A large real history file (5 000 commands) for Ctrl-R, and a large real `$PATH` for Tab: measured with synthetic data in Node only.
- `htop` and `claude` as full-screen programs were **not** tested (`htop` is not installed on the development machine; `claude` did not use the alternate screen there, even with its flicker option, and ran as an ordinary block). `vim`, `less` and `git log` through `less` were.
- Reloading the panel in the middle of a full-screen program, a program that leaves and re-enters the alternate screen, and a program killed in raw mode: tested with real `vim`/`less` and a real xterm.js (headless build, and the preview), not in the real app.
- Running in a locked-down Linux container: simulated only (see that section).

**Known limits of the design**
- Output is capped (200 blocks / 6 MB shared by the open tabs, 1 MB per block) and written to disk when a data directory is available: it can contain secrets. See "Persistence".
- A program that ignores SIGHUP (`nohup`, a trap) can outlive its tab, as in any terminal.
- The screen of a full-screen program is not kept after it leaves; only what it printed before and after is. A program in raw mode **without** the alternate screen that dies with `kill -9` can leave the tty raw in zsh.
- The service sets no HTTP timeouts of its own (Node's defaults); it listens on 127.0.0.1 only and every request needs the token. One session is meant to be shown by one panel: two browser tabs on the same session duplicate answers to terminal queries.
- Tab completion is the panel's own (the shell runs without a line editor): paths and command names, not each program's options.
- Shortcuts are mostly not bound on purpose (OpenChamber already uses many); folding, tabs, split and saved commands are by buttons.
- The unit tests that need `zsh`, or a bash at `/usr/local/bin/bash`, are skipped where those do not exist (2 on a Mac without that bash, 6 in the Linux container).
- No `tsc` type check is run (esbuild strips the types); the TypeScript is checked only by reading and by the tests.


## Source layout

Layout: `src/service` (pty, blocks, HTTP), `service/ptyrelay.py` (pty without native modules), `service/shell/`
(hooks), `src/core/ansi.ts` (output → styled lines), `src/core/collapse.ts` (fold preview, auto-fold rule, saved state),
`src/core/altscreen.ts` (alternate-screen detection, the bounded raw buffer; pure) / `src/panel/altterm.ts` (the xterm.js terminal of a block), `src/core/params.ts` (`{{parameters}}`: parse, expand, placeholders; pure) / `src/core/saved.ts` (saved commands: validation, file format, limits, secret hints; pure) / `src/service/saved.ts` (their storage, `<data dir>/saved-commands/`) / `src/panel/savedui.ts` (the palette and the save form), `src/core/fuzzy.ts` / `src/core/suggest.ts` / `src/core/histfile.ts` (Ctrl-R search, ghost suggestion, history file parsing), `src/panel/histui.ts` (their DOM), `src/service/safefile.ts` (never-blocking file reads), `src/core/complete.ts` (Tab completion: the word under the caret, escaping, candidates, shell snapshot; pure) / `src/service/complete.ts` (listing folders under a time budget) / `src/panel/compui.ts` (the menu and the keys), `src/core/filter.ts` / `src/core/search.ts` / `src/core/pins.ts` (filter, find in blocks, pins and compact: pure) with `src/panel/filterui.ts` and `src/panel/searchui.ts` (their DOM), `src/core/links.ts` (URLs and `file:line` paths in a line of output) / `src/core/markdown.ts` ("Copy as Markdown"), `src/core/notify.ts` (end-of-command notices: decision, text, grouping) / `src/core/gitstatus.ts` (parser of `git status`) / `src/service/gitstatus.ts` (runs git under a limit), `src/core/persist.ts` (what is saved, restore plan, caps, interrupted), `src/service/store.ts` (atomic file writer), `src/core/compose.ts` (text for the chat: cut, ANSI, fence, "explain"), `src/core/layout.ts` (split view: ratios, which tab is in which pane, saved layout), `src/core/sessions.ts` (memory share per session, tab state, active tab after closing, names), `src/panel` (UI).
Every service endpoint takes a `sessionId` (query or body); without one it means the initial session. `GET /sessions` lists
all, `POST /sessions` opens one (409 at the limit), `POST /close` closes one (409 `busy` unless `force`).
The service tells the panel "block N changed" with `emit('blocks')` (small, rate-limited); the panel pulls the text.
A 2 s poll covers a missed event. Diagnostics: the (i) button in the panel.
