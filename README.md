# Termblocks

A block terminal for [OpenChamber](https://github.com/openchamber/openchamber): every command gets its own card with the command, folder, duration, exit status and output, and a fixed editor sits at the bottom.
Copying a command or its output is one click. It runs real shells (zsh or bash) in a pty, next to OpenChamber's built-in Terminal; it does not replace it.

- Tabs and split panes, each tab with its own shell, folder and variables.
- Searchable, persistent history, Ctrl-R, a grey "ghost" suggestion and Tab completion for paths and command names.
- Saved commands with `{{parameters}}`, a git context line, command-end notices, clickable links and `file:line` paths.
- Filter, find, pin and fold blocks; send a block (or a failed one with a ready-made "explain this error" request) to OpenChamber's chat field.
- Full-screen programs (`vim`, `less`, `man`, `git log` through a pager…) in an [xterm.js](https://xtermjs.org) terminal inside the card.

Early software: it has been developed and tested against the real service and a simulated OpenChamber host, but **not yet verified in a real OpenChamber** (see [Known limitations](#known-limitations--not-yet-verified-in-a-real-openchamber)).

## Install

Requirements: OpenChamber 2.7.0 or newer; on the machine that runs the service, `bash` and `python3` 3.9+ (the pty relay is Python, no native modules). `zsh` is optional (the default on macOS). The service uses nothing else and never touches the network.

- **From a git URL:** OpenChamber → Settings → Extensions → Add → `https://github.com/jcazeredo/openchamber-termblocks`, then approve "Run a local service".
  The built files (`panel/`, `service/`) are committed, because OpenChamber never compiles an extension. A git install updates only when `version` in `package.json` is newer than the installed one.
- **From a folder (live reload):** clone the repository, `npm ci && npm run build`, then Settings → Extensions → install from folder → pick the folder. After a change: `npm run build` and reload the extension.

The extension id is `termblocks`.

## Using it

- **Run a command:** type in the editor and press `⏎`. `⇧⏎` adds a line; pasting several lines runs them as one block. While a command runs, what you type goes to the program (prompts, `read`), and `Ctrl-C` interrupts it.
- **A card per command:** click its header (or the arrow) to fold it. Hover for the actions: copy the command, the output, or both; copy as Markdown; send to chat; filter its lines; pin; put the command back in the editor; run it again.
  Output is shown with its colors and `\r` progress bars; a long block shows its last 2000 lines (the rest is one click away), and a block is capped at 1 MB.
- **Tabs and split view:** `+` opens a tab in the project folder; the folder-plus button opens one in the current tab's folder. Double-click a tab's name to rename it; `×` closes it (and asks first if something runs). Up to 8 tabs. The buttons at the end of the tab strip split the panel in two
  (side by side or one above the other; drag the divider). Each pane has its own editor and keeps its own half-typed text.
- **History:** `↑`/`↓` walk the commands you ran. **Ctrl-R** opens a fuzzy search over the commands of all tabs (Enter puts the result in the editor and never runs it). While you type, the rest of the most recent matching command shows in grey; `→` or `Tab` at the end of the line accepts it.
  Optionally (settings menu) the shell's own history file is searched too, read only.
- **Tab completion:** `Tab` completes the word under the cursor: paths (`~`, `./`, quotes, escapes), then command names, aliases, functions and builtins from the shell itself. Several candidates open a small menu above the editor.
- **Saved commands:** the bookmark button in the bar opens a palette (fuzzy search; Enter puts the command in the editor and never runs it). "Save this command…" in a block's actions saves it. Parts written `{{name}}` or `{{name=default}}` become parameters: the command goes into the editor with them highlighted,
  `Tab`/`Shift-Tab` jump between them, and `⏎` does not run the line until they are filled. Saved commands are stored by the service, never sent anywhere, and never run by themselves.
- **Git line:** above the editor, inside a repository: `⎇ main !2 ?1 ↑1 ↓2` (branch, changed files, new files, ahead/behind). Off in the settings menu.
- **Command-end notices:** a command that ran longer than a limit (10 s by default) and ended while you were not looking raises a toast and a badge on the panel's icon.
- **Links and paths:** URLs in the output open through OpenChamber; `file:line` paths are copied with `⌘`/Ctrl+click.
- **Filter, find, pin, compact:** the funnel button filters a block's lines (plain text, with optional context lines, works over the whole stored output); the magnifier in the bar finds text across all blocks of the tab; the star pins a block to a "Pinned" section; compact mode (settings menu) gives one-line headers.
- **Send to chat / Explain error:** the speech-bubble button puts `$ command` and its output in OpenChamber's chat field (it adds to what you typed and **never sends**). A failed block also has a red "Explain error" button that adds a ready-made request to explain it.
- **Full-screen programs:** when a program switches to the alternate screen (`vim`, `less`, `htop`…), the card becomes an interactive terminal; keys, paste and IME go straight to the program, and it follows the panel's size. When it ends, the card is a normal block again with what was printed before and after.
- **Persistence:** with a data directory (OpenChamber provides one), tabs and blocks survive a restart; a command that was running comes back as "interrupted".

### Keyboard

The extension binds almost no shortcuts on purpose: OpenChamber already uses many, and several obvious ones collide (`⌘W`, `⌘T`, `⌘1…9`, `⌘F`, `⌘P`; see [docs/DESIGN.md](docs/DESIGN.md#shortcut-collisions-found-nothing-is-bound)). What exists, with the focus in the panel:

| Keys | Action |
|---|---|
| `⏎` / `⇧⏎` | Run / new line |
| `↑` `↓` | Walk the history (at the start / end of the line) |
| `Ctrl-R` | Search the history |
| `→` or `Tab` | Accept the grey suggestion; otherwise `Tab` completes |
| `Ctrl-C` | Interrupt the running command (or clear the editor) |
| `⌘↑` `⌘↓` (or `Alt`) | Select the previous / next block |
| `⌘⇧C` | Copy the selected block's output |
| `⌘K` | Clear finished blocks |
| `Esc` | Close a menu or search; deselect the block |

Inside a full-screen program every key goes to the program (only `⌘` keys and Ctrl+Shift+C/V are left to the browser). Folding, tabs, splitting, saved commands, filter and find have buttons, not shortcuts.

## Configuration

The gear button in the bar opens the settings: fold long successful blocks automatically (off by default), also use the shell's history file, the command-end notice limit, show the git line, compact mode. They are kept in OpenChamber's `host.storage`.
The shell comes from the tab's shell menu (zsh or bash; only the ones installed are offered; zsh falls back to bash where it is missing).

Environment variables (set by OpenChamber, except where noted):

| Variable | Meaning |
|---|---|
| `OPENCHAMBER_SERVICE_PORT`, `OPENCHAMBER_SERVICE_TOKEN` | Required; the loopback port and bearer token the service uses. |
| `OPENCHAMBER_SERVICE_DATA_DIR` | Optional; without it nothing is written anywhere and everything stays in memory. |
| `HISTFILE`, `ZDOTDIR` | Where the shell's own history file is, for the optional history search. |
| `OC_TERMBLOCKS=1` | Set **in the shells** it starts, so your rc files can tell they run inside Termblocks. |
| `TERMBLOCKS_PERSIST_DEBOUNCE_MS` | Tests only: shortens the write throttle. |

Shells run as login shells with your rc files read as usual and `TERM=xterm-256color`, `PAGER=cat`, `GIT_PAGER=cat` (so `git log` and `man` leave their text in the block; run `less file`, or `GIT_PAGER=less LESS=R git log`, for a pager).
The hooks are sourced after your rc files; nothing in your home folder is edited.

## Security and privacy

- The service listens on `127.0.0.1` only and every request needs the bearer token OpenChamber gives it. Nothing is sent to any external service, and the extension opens no outgoing connection: xterm.js and everything else are bundled.
- **Output is written to disk** when a data directory exists: the commands, their output (up to 200 blocks / 6 MB shared by the open tabs, 1 MB per block) and the saved commands are stored **as plain text**, in `<data dir>/termblocks-state/` and `<data dir>/saved-commands/`
  (folders `0700`, files `0600`, atomic writes, never a path the panel chooses). Output can contain secrets (a token a command printed, `cat .env`). Closing a tab deletes its file; "Clear finished blocks" rewrites without them; you can delete the folders with the service stopped.
  Without a data directory nothing is written.
- Saved commands are warned about, never blocked, when they look like they hold a secret (tokens, passwords, keys): use a `{{parameter}}` for those. The service never runs, expands or interprets a saved command.
- The service never opens a path that came from the disk or the environment in a way that can block (FIFOs, sockets, devices), and a test audits that. Nothing from the output is logged.
- File and command names used for completion exist only in the answer and in the open menu: not logged, not saved. The shell's history file is read only if you turn the option on, and nothing from it is copied or stored.
- It runs shells with your own permissions; it does not widen them.

## Known limitations / not yet verified in a real OpenChamber

Everything was developed and tested with the real service (shells, pty, git, `less`, `vim`) and a **simulated host** (`node scripts/preview/run.mjs`: a browser page standing in for OpenChamber's iframe and `host`), unit tests and a smoke test.
It has **not** been checked in a real OpenChamber (desktop or server). If you try it there, the places most likely to differ:

- **Host integration:** `host.storage` as the store for tabs, layout, folds, pins and settings; `host.compose` (the text must land in the chat field without sending); `host.writeClipboard`, `host.openUrl`, `host.toast`, `host.setBadge`; service events reaching the panel
  (the "live" dot in the bar shows it; a 2 s poll covers a missed event). The SDK has no "panel is visible" signal, so notices use the iframe's own focus: typing in the chat next to the panel counts as "not looking".
- **Keys the app may intercept** before the iframe: `Tab`, `Ctrl-R`, `Enter`/`Esc` in the palette and forms, everything inside a full-screen program, `⌘`-clicks; IME (Japanese, Chinese, dead keys) in the editor and the terminal.
- **Look:** light and dark themes, narrow and split panels (the simulated host has both themes and a width test), mouse dragging of the pane divider inside the real iframe.
- **Your shell setup:** your `.zshrc`/`.bashrc` (plugins and themes such as powerlevel10k), large real repositories for the git line, a large real history file and `$PATH`: tested with test shells and synthetic data only.
- **`htop` and `claude`** as full-screen programs were not tested (`claude` did not use the alternate screen on the development machine). `vim`, `less` and `git log` through `less` were.
- **Containers:** running in a locked-down Linux container (read-only root filesystem, non-root user) was simulated with Docker only; see [docs/DESIGN.md](docs/DESIGN.md#running-in-a-linux-container-read-only-root-filesystem-non-root-user).
- **Design limits:** a program that ignores SIGHUP (`nohup`, a trap) can outlive its tab; the screen of a full-screen program is not kept after it leaves; the service sets no HTTP timeouts of its own (loopback and token only);
  two browser tabs on the same session duplicate answers to terminal queries; Tab completion knows paths and command names, not each program's options; there is no `tsc` type check (esbuild strips the types).

## Development

```sh
npm ci
npm run build                  # panel/ and service/: COMMITTED, because OpenChamber never compiles an extension; commit them with the sources
npm test                       # unit tests (Node's test runner)
node scripts/smoke.mjs zsh     # end to end against the built service, with real shells (also: bash)
node scripts/preview/run.mjs   # the panel in a browser with a simulated host, against the real service (options at the top of the file)
scripts/pod/run.sh smoke       # the smoke test in a Docker container with a read-only root filesystem and a non-root user (also: test, strict, writes)
```

`SMOKE_ONLY='part of a step name' node scripts/smoke.mjs bash` runs only some smoke steps. Layout: `src/core` (pure logic, no I/O), `src/service` (pty, blocks, HTTP, storage), `src/panel` (UI), `service/ptyrelay.py` and `service/shell/` (relay and hooks), `scripts/` (build, smoke, preview, container),
`test/`. Architecture, the service protocol, on-disk formats, per-feature behavior and limits, and the bugs that must not come back are in [docs/DESIGN.md](docs/DESIGN.md).

## License

MIT, see [LICENSE](LICENSE).
