import { createRequire as __ocCreateRequire } from 'node:module'; const require = __ocCreateRequire(import.meta.url);

// src/service/main.ts
import { spawn as spawn2 } from "node:child_process";
import { existsSync, mkdirSync as mkdirSync2, readdirSync as readdirSync2, statSync as statSync2, unlinkSync as unlinkSync2 } from "node:fs";
import { stat as statAsync } from "node:fs/promises";
import http from "node:http";
import { homedir, userInfo } from "node:os";
import { dirname, isAbsolute, join as join3 } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";

// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target2 = event.target === doc ? root : event.target;
    if (!(target2 instanceof Element))
      return;
    if (!target2.hasAttribute("data-oc-scrolling"))
      target2.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target2);
    if (pending !== void 0)
      clearTimeout(pending);
    timers.set(target2, setTimeout(() => {
      timers.delete(target2);
      target2.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 3e4;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;
var ServiceHostError = class extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
};
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token2 = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token2)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token2}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== void 0)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === void 0 ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target2, mark) => call("marks.set", { target: target2, mark })
  };
};

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// src/core/suggest.ts
var HISTORY_MAX = 5e3;
var HISTORY_ENTRY_MAX = 4e3;

// src/core/histfile.ts
var HISTFILE_TAIL_BYTES = 2 * 1024 * 1024;
var unmetafy = (bytes) => {
  const out = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 131 && i + 1 < bytes.length) out[n++] = bytes[++i] ^ 32;
    else out[n++] = b;
  }
  return out.subarray(0, n);
};
var EXTENDED = /^: \d+:\d+;/;
var parseHistfile = (bytes, shell, partial = false) => {
  const raw = shell === "zsh" ? unmetafy(bytes) : bytes;
  let text = new TextDecoder("utf-8", { fatal: false }).decode(raw);
  if (partial) {
    const nl = text.indexOf("\n");
    text = nl < 0 ? "" : text.slice(nl + 1);
  }
  const lines = text.split("\n");
  const commands = [];
  let cur = null;
  const flush = () => {
    if (cur !== null) {
      commands.push(cur);
      cur = null;
    }
  };
  for (const line0 of lines) {
    const line = line0.endsWith("\r") ? line0.slice(0, -1) : line0;
    if (shell === "bash") {
      if (/^#\d{9,}$/.test(line)) continue;
      if (line.trim()) commands.push(line);
      continue;
    }
    if (cur !== null && cur.endsWith("\\")) {
      cur = `${cur.slice(0, -1)}
${line}`;
      continue;
    }
    flush();
    cur = EXTENDED.test(line) ? line.replace(EXTENDED, "") : line;
  }
  flush();
  const seen = /* @__PURE__ */ new Set();
  const entries = [];
  let truncated = false;
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i].replace(/\s+$/, "");
    if (!c || c.length > HISTORY_ENTRY_MAX || seen.has(c)) continue;
    seen.add(c);
    entries.push(c);
    if (entries.length >= HISTORY_MAX) {
      truncated = i > 0;
      break;
    }
  }
  return { entries, truncated };
};

// src/core/sessions.ts
var MAX_SESSIONS = 8;
var TOTAL_BLOCKS = 200;
var TOTAL_CHARS = 6e6;
var BLOCK_CHARS = 1e6;
var capsFor = (sessions2) => {
  const n = Math.max(1, Math.floor(sessions2) || 1);
  const chars = Math.max(1, Math.floor(TOTAL_CHARS / n));
  return { blocks: Math.max(1, Math.floor(TOTAL_BLOCKS / n)), chars, blockChars: Math.min(BLOCK_CHARS, chars) };
};
var limitMessage = (max = MAX_SESSIONS) => `Limit of ${max} sessions reached. Close a tab to open another.`;

// src/core/text.ts
var isHigh = (c) => c >= 55296 && c <= 56319;
var isLow = (c) => c >= 56320 && c <= 57343;
var safeHead = (s, n) => {
  if (n >= s.length) return s;
  if (n <= 0) return "";
  const end = isHigh(s.charCodeAt(n - 1)) && isLow(s.charCodeAt(n)) ? n - 1 : n;
  return s.slice(0, end);
};
var LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
var wellFormed = (s) => s.replace(LONE_SURROGATE, "\uFFFD");

// src/core/persist.ts
var FORMAT = 1;
var ID_MARGIN = 1e3;
var INTERRUPTED_EXIT = 130;
var CMD_STORE_MAX = 1e5;
var SEQ_MAX = 999999;
var NEXT_ID_MAX = 1e9;
var CWD_MAX = 4096;
var META_FILE = "meta.json";
var SID = /^s\d{1,6}$/;
var SESSION_FILE = /^session-(s\d{1,6})\.json$/;
var sessionFile = (id) => `session-${id}.json`;
var sessionIdOfFile = (name) => SESSION_FILE.exec(name)?.[1] ?? null;
var isStoreFile = (name) => name === META_FILE || SESSION_FILE.test(name);
var seqOf = (id) => Number(id.slice(1));
var OVERFLOW_MAX = 256;
var isNum = (n) => typeof n === "number" && Number.isFinite(n);
var isInt = (n) => typeof n === "number" && Number.isSafeInteger(n);
var capBlocks = (blocks, caps2) => {
  const out = blocks.map((b) => b.out.length > caps2.blockChars ? { ...b, out: safeHead(b.out, caps2.blockChars), truncated: true } : b);
  let chars = out.reduce((n, b) => n + b.out.length, 0);
  let from = 0;
  while (out.length - from > 1 && (out.length - from > caps2.blocks || chars > caps2.chars)) chars -= out[from++].out.length;
  return out.slice(from);
};
var serializeSession = (s, sessionCount, savedAt) => {
  const caps2 = capsFor(sessionCount);
  const blocks = capBlocks(s.blocks.map((b) => ({
    id: b.id,
    cmd: safeHead(b.cmd, CMD_STORE_MAX),
    cwd: b.cwd,
    state: b.state,
    exit: b.exit,
    startedAt: b.startedAt,
    endedAt: b.endedAt,
    out: b.out,
    truncated: b.truncated,
    fullscreen: b.fullscreen,
    ...b.interrupted ? { interrupted: true } : {}
  })), caps2);
  const doc = { v: FORMAT, id: s.id, shell: s.shellName, cwd: s.cwd, nextId: s.nextId, ran: s.ran, savedAt, blocks };
  return JSON.stringify(doc);
};
var serializeMeta = (m) => JSON.stringify({ v: FORMAT, ...m, ...m.overflow?.length ? { overflow: m.overflow.slice(0, OVERFLOW_MAX) } : { overflow: void 0 } });
var readBlock = (raw) => {
  if (typeof raw !== "object" || raw === null) return null;
  const b = raw;
  if (!isInt(b.id) || b.id < 1 || b.id > NEXT_ID_MAX || typeof b.cmd !== "string" || typeof b.cwd !== "string" || typeof b.out !== "string") return null;
  if (b.state !== "pending" && b.state !== "running" && b.state !== "done") return null;
  if (b.exit !== null && !isInt(b.exit)) return null;
  if (!isNum(b.startedAt) || b.endedAt !== null && !isNum(b.endedAt)) return null;
  return {
    id: b.id,
    cmd: safeHead(b.cmd, CMD_STORE_MAX),
    cwd: safeHead(b.cwd, CWD_MAX),
    state: b.state,
    exit: b.exit,
    startedAt: b.startedAt,
    endedAt: b.endedAt,
    out: b.out,
    truncated: b.truncated === true,
    fullscreen: b.fullscreen === true,
    ...b.interrupted === true ? { interrupted: true } : {}
  };
};
var json = (text) => {
  try {
    const v = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
var parseSession = (text) => {
  const d = json(text);
  if (!d || d.v !== FORMAT || typeof d.id !== "string" || !SID.test(d.id) || !Array.isArray(d.blocks)) return null;
  if (d.shell !== "zsh" && d.shell !== "bash") return null;
  if (typeof d.cwd !== "string" || !isInt(d.nextId) || d.nextId < 1 || d.nextId > NEXT_ID_MAX) return null;
  const seen = /* @__PURE__ */ new Set();
  const blocks = [];
  for (const raw of d.blocks) {
    const b = readBlock(raw);
    if (b && !seen.has(b.id) && b.id < d.nextId) {
      seen.add(b.id);
      blocks.push(b);
    }
  }
  return { v: FORMAT, id: d.id, shell: d.shell, cwd: safeHead(d.cwd, CWD_MAX), nextId: d.nextId, ran: d.ran === true, savedAt: isNum(d.savedAt) ? d.savedAt : 0, blocks };
};
var parseMeta = (text) => {
  const d = json(text);
  if (!d || d.v !== FORMAT || !isInt(d.store) || !isInt(d.seq) || d.seq < 0 || d.seq > SEQ_MAX || !Array.isArray(d.order)) return null;
  const order = d.order.filter((x) => typeof x === "string" && SID.test(x));
  const overflow = Array.isArray(d.overflow) ? [...new Set(d.overflow.filter((x) => typeof x === "string" && SID.test(x)))].slice(0, OVERFLOW_MAX) : [];
  return { v: FORMAT, store: d.store, seq: d.seq, order: [...new Set(order)], ...overflow.length ? { overflow } : {}, initial: typeof d.initial === "string" && SID.test(d.initial) ? d.initial : null, savedAt: isNum(d.savedAt) ? d.savedAt : 0 };
};
var interruptBlock = (b, savedAt) => {
  if (b.state === "done") return b;
  return { ...b, state: "done", exit: INTERRUPTED_EXIT, endedAt: Math.max(b.startedAt, savedAt || b.startedAt), interrupted: true };
};
var planRestore = (meta2, found) => {
  const byId = (a, b) => seqOf(a) - seqOf(b);
  const fromMeta = (meta2?.order ?? []).filter((id) => found.has(id));
  const oldOverflow = (meta2?.overflow ?? []).filter((id) => found.has(id) && !fromMeta.includes(id));
  const adoptable = [...found.keys()].filter((id) => !fromMeta.includes(id) && !oldOverflow.includes(id)).sort(byId);
  const all = meta2 ? [...fromMeta, ...adoptable] : adoptable;
  const order = all.slice(0, MAX_SESSIONS);
  const adopted = meta2 ? order.filter((id) => !fromMeta.includes(id)) : [];
  const ignoredIds = [...found.keys()].filter((id) => !order.includes(id)).sort(byId);
  const newlyIgnored = ignoredIds.filter((id) => !oldOverflow.includes(id)).length;
  const caps2 = capsFor(order.length);
  const sessions2 = order.map((id) => {
    const st = found.get(id);
    const blocks = capBlocks(st.blocks.map((b) => interruptBlock(b, st.savedAt)), caps2);
    return { id, shell: st.shell, cwd: st.cwd, nextId: st.nextId + ID_MARGIN, ran: st.ran || st.blocks.length > 0, blocks, interrupted: st.blocks.filter((b) => b.state !== "done").length };
  });
  const seq = Math.max(meta2?.seq ?? 0, ...[...found.keys()].map(seqOf), 0);
  return { sessions: sessions2, order, initial: meta2?.initial && order.includes(meta2.initial) ? meta2.initial : order[0] ?? null, seq, store: meta2?.store ?? null, ignored: ignoredIds.length, ignoredIds, adopted, overflow: ignoredIds.slice(0, OVERFLOW_MAX), newlyIgnored };
};

// src/core/altscreen.ts
var isAltMode = (p) => p === 47 || p === 1047 || p === 1049;
var altSwitch = (seq) => {
  const n = seq.length;
  if (n < 5 || seq.charCodeAt(0) !== 27 || seq.charCodeAt(1) !== 91 || seq.charCodeAt(2) !== 63) return null;
  const fin = seq.charCodeAt(n - 1);
  if (fin !== 104 && fin !== 108) return null;
  let value = 0;
  let digits = 0;
  let hit = false;
  for (let i = 3; i < n - 1; i++) {
    const c = seq.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (digits < 6) value = value * 10 + (c - 48);
      digits++;
      continue;
    }
    if (c !== 59) return null;
    if (digits > 0 && isAltMode(value)) hit = true;
    value = 0;
    digits = 0;
  }
  if (digits > 0 && isAltMode(value)) hit = true;
  return hit ? fin === 104 ? "enter" : "leave" : null;
};
var RAW_CAP = 2e6;
var RAW_PAGE = 4e5;
var RESET_POINTS = ["\x1B[H", "\x1B[2J", "\x1B[3J", "\x1B[1;1H", "\x1Bc"];
var cutPoint = (text, keep) => {
  let cut = Math.max(0, text.length - keep);
  if (cut === 0) return 0;
  const lookahead = Math.min(text.length, cut + Math.floor(keep / 4));
  let best = -1;
  for (const r of RESET_POINTS) {
    const at = text.indexOf(r, cut);
    if (at !== -1 && at < lookahead && (best === -1 || at < best)) best = at;
  }
  if (best !== -1) return best;
  const esc = text.indexOf("\x1B", cut);
  if (esc !== -1 && esc - cut <= 4096) return esc;
  const c = text.charCodeAt(cut);
  if (c >= 56320 && c <= 57343) cut++;
  return cut;
};
var createRawBuffer = (cap = RAW_CAP) => {
  let text = "";
  let start = 0;
  const slack = Math.floor(cap / 4);
  return {
    append: (s) => {
      if (!s) return;
      text += s;
      if (text.length > cap + slack) {
        const at = cutPoint(text, cap);
        text = text.slice(at);
        start += at;
      }
    },
    total: () => start + text.length,
    start: () => start,
    length: () => text.length,
    /** What came after absolute offset `from`, at most `max` characters of it. */
    read: (from, max = RAW_PAGE) => {
      const total2 = start + text.length;
      const f = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
      const reset = f < start;
      const begin = Math.max(f, start);
      let end = Math.min(total2, begin + max);
      if (end < total2 && end > begin) {
        const c = text.charCodeAt(end - start - 1);
        if (c >= 55296 && c <= 56319) end--;
      }
      return { from: begin, data: text.slice(begin - start, end - start), next: end, total: total2, reset, more: end < total2 };
    }
  };
};
var startAlt = (gen, cap = RAW_CAP) => ({ gen, buf: createRawBuffer(cap), seen: 0 });
var readAlt = (a, from, gen, max) => {
  const total2 = a.buf.total();
  const stale = gen !== null && gen !== a.gen || from > total2;
  const slice = a.buf.read(stale ? 0 : from, max);
  if (stale) slice.reset = true;
  const before = a.seen;
  if (slice.next > a.seen) a.seen = slice.next;
  return { ...slice, gen: a.gen, seen: before };
};

// src/core/saved.ts
var SAVED_FORMAT = 1;
var SAVED_FILE = "saved.json";
var MAX_SAVED = 200;
var NAME_MAX = 80;
var COMMAND_MAX = 8e3;
var BODY_MAX = 64 * 1024;
var ID_RE = /^c[0-9a-f]{12}$/;
var CONTROL_NAME = /[\u0000-\u001f\u007f\u2028\u2029]/;
var CONTROL_COMMAND = /[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/;
var checkInput = (name, command) => {
  if (typeof name !== "string") return { ok: false, error: "name must be a string" };
  if (typeof command !== "string") return { ok: false, error: "command must be a string" };
  const n = name.trim();
  if (!n) return { ok: false, error: "name cannot be empty" };
  if (n.length > NAME_MAX) return { ok: false, error: `name can have at most ${NAME_MAX} characters` };
  if (CONTROL_NAME.test(n)) return { ok: false, error: "name cannot contain line breaks or control characters" };
  const c = command.replace(/\s+$/, "");
  if (!c.trim()) return { ok: false, error: "command cannot be empty" };
  if (c.length > COMMAND_MAX) return { ok: false, error: `command can have at most ${COMMAND_MAX} characters` };
  if (CONTROL_COMMAND.test(c)) return { ok: false, error: "command cannot contain control characters (only line breaks and tabs)" };
  return { ok: true, name: n, command: c };
};
var isSafeTime = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v < 4e15;
var parseItem = (v) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.id !== "string" || !ID_RE.test(o.id)) return null;
  const c = checkInput(o.name, o.command);
  if (!c.ok) return null;
  const createdAt = isSafeTime(o.createdAt) ? o.createdAt : 0;
  const updatedAt = isSafeTime(o.updatedAt) ? o.updatedAt : createdAt;
  return { id: o.id, name: c.name, command: c.command, createdAt, updatedAt };
};
var parseSaved = (text) => {
  if (text.length > 4 * 1024 * 1024) return null;
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v;
  if (o.v !== SAVED_FORMAT || !Array.isArray(o.commands)) return null;
  const seen = /* @__PURE__ */ new Set();
  const commands = [];
  let dropped = 0;
  for (const item of o.commands) {
    const p = parseItem(item);
    if (!p || seen.has(p.id) || commands.length >= MAX_SAVED) {
      dropped++;
      continue;
    }
    seen.add(p.id);
    commands.push(p);
  }
  return { commands, dropped };
};
var serializeSaved = (commands) => JSON.stringify({ v: SAVED_FORMAT, commands: commands.map((c) => ({ id: c.id, name: c.name, command: c.command, createdAt: c.createdAt, updatedAt: c.updatedAt })) });
var upsert = (list, input, now, makeId) => {
  const c = checkInput(input.name, input.command);
  if (!c.ok) return { ok: false, status: 400, error: c.error };
  if (input.id !== void 0) {
    if (typeof input.id !== "string" || !ID_RE.test(input.id)) return { ok: false, status: 400, error: "id is not valid" };
    const at = list.findIndex((x) => x.id === input.id);
    if (at === -1) return { ok: false, status: 404, error: "no such saved command" };
    const item2 = { ...list[at], name: c.name, command: c.command, updatedAt: now };
    const next = list.slice();
    next[at] = item2;
    return { ok: true, commands: next, item: item2 };
  }
  if (list.length >= MAX_SAVED) return { ok: false, status: 409, error: `at most ${MAX_SAVED} saved commands: delete one first` };
  let id = makeId();
  for (let k = 0; k < 8 && list.some((x) => x.id === id); k++) id = makeId();
  if (list.some((x) => x.id === id)) return { ok: false, status: 409, error: "could not make a new id" };
  const item = { id, name: c.name, command: c.command, createdAt: now, updatedAt: now };
  return { ok: true, commands: [item, ...list], item };
};
var remove = (list, id) => {
  if (typeof id !== "string" || !ID_RE.test(id)) return { ok: false, status: 400, error: "id is not valid" };
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return { ok: false, status: 404, error: "no such saved command" };
  return { ok: true, commands: next };
};
var NOT_A_VALUE = String.raw`(?!\{\{)`;
var KEY = String.raw`(?:token|secret|passw(?:or)?d|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token|authorization)`;
var SECRET_PATTERNS = [
  // GITHUB_TOKEN=x, export NPM_TOKEN=x, DB_PASSWORD=x, OPENAI_API_KEY=x, AWS_SECRET_ACCESS_KEY=x, //registry/:_authToken=x, password: x, X-Api-Key: x
  // (not TOKEN_FILE=/path, and not "Authorization: Bearer …", which has its own pattern)
  { re: new RegExp(String.raw`(?<![A-Za-z0-9])${KEY}(?![_-](?:file|path|dir|url|name)\b)[A-Za-z0-9_-]{0,20}\s*[=:]\s*(?!\{\{|Bearer\s)["']?[^\s"'{]`, "i"), what: "a value after token / secret / password / key" },
  { re: new RegExp(String.raw`--(?!no-)(?:[a-z]+-)?(?:password|passwd|pass|token|secret|api-key|apikey)(?:=|\s+)${NOT_A_VALUE}["']?[^\s"'{-]`, "i"), what: "a --password / --token style option with a value" },
  { re: /\bBearer\s+(?!\{\{)[A-Za-z0-9._~+/=-]{8,}/, what: "a Bearer token" },
  { re: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/, what: "something shaped like an API key" },
  { re: /:\/\/[^\s/:@]+:(?!\{\{)[^\s/@]+@/, what: "a password inside a URL" },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: "a private key" },
  // `-p x` alone is far too common (mkdir -p, ssh -p 22), so only where the tool is known to take a password with it.
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])(?:docker|podman|nerdctl)\s+login\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: "a password after -p (docker login)" },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])mysql(?:dump|admin|pump|sh)?\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: "a password after -p (mysql; it may be a database name: -p alone asks for the password)" },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])sshpass\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: "a password after -p (sshpass)" },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])(?:curl|wget|http|https|xh)\b[^\n]*\s(?:-u|--user|--proxy-user)(?:\s+|=)["']?[^\s:"'{]+:${NOT_A_VALUE}[^\s"']`), what: "user:password after -u / --user" },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])redis-cli\b[^\n]*\s-a\s+${NOT_A_VALUE}["']?[^\s"'{-]`), what: "a password after -a (redis-cli)" },
  { re: /(?<![A-Za-z0-9_-])gh\s+auth\s+login\b[^\n]*--with-token\b/, what: "gh auth login --with-token (the token is usually piped in: do not put it here)" }
];

// src/core/complete.ts
var MAX_LINE = 8e3;
var MAX_ITEMS = 200;
var PREFIX_COMMANDS = /* @__PURE__ */ new Set(["sudo", "doas", "env", "time", "command", "exec", "nohup", "xargs", "nice", "builtin", "watch", "stdbuf", "setsid", "ionice", "caffeinate"]);
var KEYWORDS = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "coproc"]);
var wordAt = (line, cursor, home) => {
  const end = Math.max(0, Math.min(cursor, line.length));
  let q = "";
  let w = null;
  let cmdPos = true;
  let afterPrefix = false;
  let redir = false;
  let comment = false;
  let glued = false;
  const start = (i) => {
    if (!w) {
      w = { from: i, text: "", dirEnd: -1, dirText: "", nameQuote: "", unsafe: glued, homeOnly: false, quoted: false };
      glued = false;
    }
    return w;
  };
  const lit = (ch, i) => {
    const c2 = start(i);
    c2.text += ch;
    c2.homeOnly = false;
    if (ch === "/") {
      c2.dirEnd = i + 1 - c2.from;
      c2.dirText = c2.text;
      c2.nameQuote = q;
    }
  };
  const expandHome = (i) => {
    const c2 = start(i);
    if (c2.text === "") c2.homeOnly = true;
    c2.text += home;
  };
  const finish = () => {
    const c2 = w;
    w = null;
    if (!c2) return;
    if (redir) {
      redir = false;
      return;
    }
    if (!cmdPos) return;
    if (!c2.quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(c2.text)) return;
    if (!c2.quoted && KEYWORDS.has(c2.text)) return;
    if (!c2.quoted && PREFIX_COMMANDS.has(c2.text)) {
      afterPrefix = true;
      return;
    }
    if (afterPrefix && c2.text.startsWith("-")) return;
    cmdPos = false;
    afterPrefix = false;
  };
  const separator = () => {
    finish();
    cmdPos = true;
    afterPrefix = false;
    redir = false;
  };
  for (let i = 0; i < end; i++) {
    const ch = line[i];
    if (comment) {
      if (ch === "\n") {
        comment = false;
        separator();
      }
      continue;
    }
    if (q === "'") {
      if (ch === "'") q = "";
      else lit(ch, i);
      continue;
    }
    if (q === '"') {
      if (ch === '"') q = "";
      else if (ch === "\\") {
        const n = line[i + 1];
        if (i + 1 >= end) continue;
        if (n === "$" || n === "`" || n === '"' || n === "\\") {
          lit(n, i + 1);
          i++;
        } else if (n === "\n") i++;
        else lit("\\", i);
      } else if (ch === "$") {
        const n = line[i + 1];
        if (n === "{" && line.startsWith("{HOME}", i + 1) && i + 7 <= end) {
          expandHome(i);
          i += 6;
        } else if (n !== void 0 && i + 1 < end && /[A-Za-z_{(0-9?$@*#!-]/.test(n)) {
          const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1, end))?.[0];
          if (name === "HOME") {
            expandHome(i);
            i += 4;
          } else {
            start(i).unsafe = true;
            if (name) i += name.length;
          }
        } else lit("$", i);
      } else if (ch === "`") start(i).unsafe = true;
      else lit(ch, i);
      continue;
    }
    if (ch === "\\") {
      start(i);
      if (i + 1 >= end) continue;
      const n = line[i + 1];
      if (n !== "\n") lit(n, i + 1);
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      start(i).quoted = true;
      q = ch;
      continue;
    }
    if (ch === " " || ch === "	") {
      finish();
      continue;
    }
    if (ch === "#" && !w) {
      comment = true;
      continue;
    }
    if (ch === "~" && !w) {
      const n = line[i + 1];
      if (i + 1 >= end || n === "/") expandHome(i);
      else {
        const c2 = start(i);
        c2.unsafe = true;
        c2.text = "~";
      }
      continue;
    }
    if (ch === "$") {
      const n = line[i + 1];
      if (n === "(" && i + 1 < end) continue;
      if (n === "{" && line.startsWith("{HOME}", i + 1) && i + 7 <= end) {
        expandHome(i);
        i += 6;
        continue;
      }
      if (n !== void 0 && i + 1 < end && /[A-Za-z_{0-9?$@*#!-]/.test(n)) {
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1, end))?.[0];
        if (name === "HOME") {
          expandHome(i);
          i += 4;
        } else {
          start(i).unsafe = true;
          if (name) i += name.length;
        }
        continue;
      }
      lit("$", i);
      continue;
    }
    if (ch === "`") {
      start(i).unsafe = true;
      continue;
    }
    if (ch === ">" || ch === "<") {
      if (w && !w.quoted && /^\d+$/.test(w.text)) w = null;
      else if (w) finish();
      redir = true;
      continue;
    }
    if (ch === "&" && (line[i + 1] === ">" || redir && !w)) continue;
    if (ch === ";" || ch === "&" || ch === "|" || ch === "(" || ch === ")" || ch === "\n") {
      separator();
      const n = line[i + 1];
      glued = ch === ")" && i + 1 < end && n !== void 0 && !/[\s;&|()<>]/.test(n);
      continue;
    }
    lit(ch, i);
  }
  if (comment) return null;
  const role = redir ? "redirect" : cmdPos ? "command" : "arg";
  const c = w;
  if (!c) return { from: end, to: end, raw: "", text: "", quote: q, role, dirEnd: -1, dirText: "", nameQuote: "", home: false, unsafe: false, pathy: false };
  const isHome = c.homeOnly && c.dirEnd === -1;
  return {
    from: c.from,
    to: end,
    raw: line.slice(c.from, end),
    text: c.text,
    quote: q,
    role,
    dirEnd: c.dirEnd,
    dirText: c.dirText,
    nameQuote: c.nameQuote,
    home: isHome,
    unsafe: c.unsafe,
    pathy: c.dirEnd >= 0 || isHome
  };
};
var escapeName = (name, quote) => {
  if (quote === "'") return name.replace(/'/g, "'\\''");
  if (quote === '"') return name.replace(/[\\"$`]/g, "\\$&");
  return name.replace(/[^\p{L}\p{N}\p{M}\p{So}_@%+:,./-]/gu, "\\$&");
};
var commonPrefix = (texts, nameQuote = "", head = 0) => {
  if (!texts.length) return "";
  let p = texts[0];
  for (const t of texts) {
    let i = 0;
    const n = Math.min(p.length, t.length);
    while (i < n && p.charCodeAt(i) === t.charCodeAt(i)) i++;
    p = p.slice(0, i);
    if (!p) break;
  }
  const last = p.charCodeAt(p.length - 1);
  if (last >= 55296 && last <= 56319) p = p.slice(0, -1);
  if (nameQuote === "'") {
    for (let i = head; i < p.length; i++) if (p[i] === "'") {
      if (p.startsWith("'\\''", i)) i += 3;
      else {
        p = p.slice(0, i);
        break;
      }
    }
  } else {
    let k = 0;
    while (p.length - 1 - k >= head && p[p.length - 1 - k] === "\\") k++;
    if (k % 2 === 1) p = p.slice(0, -1);
  }
  return p;
};
var validName = (n) => n.length > 0 && n.length <= 1024 && n !== "." && n !== ".." && !/[\u0000-\u001f\u007f\ufffd]/.test(n);
var SAFE_COMMAND = /^[\p{L}\p{N}_.+:@%^,-]+$/u;
var byName = (a, b) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};
var matchNames = (prefix, names) => {
  const hiddenOk = prefix.startsWith(".");
  const out = [];
  for (const n of names) if (n.startsWith(prefix) && (hiddenOk || !n.startsWith(".")) && validName(n)) out.push(n);
  if (hiddenOk && "..".startsWith(prefix) && prefix.length > 0) out.push("..");
  return out.sort(byName);
};
var pathItem = (word, name, isDir2) => ({
  text: word.raw.slice(0, Math.max(word.dirEnd, 0)) + escapeName(name, word.nameQuote) + (isDir2 ? "/" : ""),
  kind: isDir2 ? "dir" : "file",
  display: isDir2 ? `${name}/` : name
});
var SNAP_LIMITS = { aliases: 5e3, builtins: 2e3, funcs: 5e3, path: 200 };
var parseSnapshot = (text) => {
  const snap = { aliases: [], builtins: [], funcs: [], path: [] };
  let sect = "";
  for (const line of text.split("\n")) {
    if (line === "[p]") {
      sect = "p";
      continue;
    }
    if (line === "[a]") {
      sect = "a";
      continue;
    }
    if (line === "[b]") {
      sect = "b";
      continue;
    }
    if (line === "[f]") {
      sect = "f";
      continue;
    }
    if (!sect || !line) continue;
    if (sect === "p") {
      for (const d of line.split(":")) if (d.startsWith("/") && snap.path.length < SNAP_LIMITS.path && !snap.path.includes(d)) snap.path.push(d);
      continue;
    }
    if (line.length > 200 || !SAFE_COMMAND.test(line)) continue;
    if (sect !== "a" && (line.startsWith("_") || line.startsWith("+"))) continue;
    const list = sect === "a" ? snap.aliases : sect === "b" ? snap.builtins : snap.funcs;
    if (list.length < SNAP_LIMITS[sect === "a" ? "aliases" : sect === "b" ? "builtins" : "funcs"]) list.push(line);
  }
  return snap;
};
var commandItems = (prefix, groups) => {
  const seen = /* @__PURE__ */ new Set();
  const items = [];
  const add = (names, kind) => {
    for (const n of names) if (n.startsWith(prefix) && !seen.has(n)) {
      seen.add(n);
      items.push({ text: n, kind });
    }
  };
  add(groups.aliases, "alias");
  add(groups.funcs, "func");
  add(groups.builtins, "builtin");
  add(groups.path, "cmd");
  items.sort((a, b) => byName(a.text, b.text));
  const truncated = items.length > MAX_ITEMS;
  return { items: items.slice(0, MAX_ITEMS), truncated };
};
var emptyResult = (at) => ({ items: [], replaceFrom: at, replaceTo: at, common: "", closing: "", partial: false });

// src/service/complete.ts
import { readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
var realFs = {
  readdir: async (path) => (await readdir(path, { withFileTypes: true })).map((d) => {
    const known = d.isFile() || d.isDirectory() || d.isSymbolicLink() || d.isFIFO() || d.isSocket() || d.isBlockDevice() || d.isCharacterDevice();
    return { name: d.name, dir: d.isDirectory(), link: d.isSymbolicLink() || !known };
  }),
  stat: async (path) => {
    try {
      const st = await stat(path);
      return { dir: st.isDirectory(), exec: st.isFile() && (st.mode & 73) !== 0 };
    } catch {
      return null;
    }
  }
};
var decodeSnapshot = (b64) => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length > 2e5) return null;
  try {
    return parseSnapshot(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return null;
  }
};
var MAX_PATH_DIRS = 40;
var createCompleter = (opts = {}) => {
  const fs = opts.fs ?? realFs;
  const budgetMs = opts.budgetMs ?? 400;
  const ttlMs = opts.ttlMs ?? 5e3;
  const maxRead = opts.maxRead ?? 2e4;
  const maxStats = opts.maxStats ?? 400;
  const dirCache = /* @__PURE__ */ new Map();
  const statCache = /* @__PURE__ */ new Map();
  let stuck = 0;
  const guard = (run2, start, fallback) => new Promise((done) => {
    const left = run2.deadline - Date.now();
    if (left <= 0 || stuck >= 2) {
      run2.partial = true;
      run2.expired = true;
      return done(fallback);
    }
    let over = false;
    let p;
    try {
      p = start();
    } catch {
      return done(fallback);
    }
    const timer = setTimeout(() => {
      over = true;
      run2.partial = true;
      run2.expired = true;
      stuck++;
      p.then(() => {
        stuck--;
      }, () => {
        stuck--;
      });
      done(fallback);
    }, left);
    p.then((v) => {
      if (!over) {
        clearTimeout(timer);
        done(v);
      }
    }, () => {
      if (!over) {
        clearTimeout(timer);
        done(fallback);
      }
    });
  });
  const listDir = async (run2, dir) => {
    const hit = dirCache.get(dir);
    if (hit && Date.now() - hit.at < ttlMs) return hit.ents;
    const ents = await guard(run2, () => fs.readdir(dir), null);
    if (!ents) return null;
    let list = ents;
    if (list.length > maxRead) {
      list = list.slice(0, maxRead);
      run2.partial = true;
    }
    dirCache.set(dir, { at: Date.now(), ents: list });
    if (dirCache.size > 200) for (const k of dirCache.keys()) {
      dirCache.delete(k);
      break;
    }
    return list;
  };
  const statMany = async (run2, paths) => {
    const now = Date.now();
    const out = paths.map((p) => {
      const c = statCache.get(p);
      return c && now - c.at < ttlMs ? c.v : void 0;
    });
    const todo = paths.map((p, i) => ({ p, i })).filter((x) => out[x.i] === void 0);
    for (let k = 0; k < todo.length; k += 16) {
      const batch = todo.slice(k, k + 16);
      if (run2.stats + batch.length > maxStats) {
        run2.partial = true;
        run2.expired = true;
        break;
      }
      run2.stats += batch.length;
      const got = await guard(run2, () => Promise.all(batch.map((x) => fs.stat(x.p))), batch.map(() => void 0));
      batch.forEach((x, j) => {
        const v = got[j];
        if (v === void 0) return;
        out[x.i] = v;
        statCache.set(x.p, { at: Date.now(), v });
      });
      if (statCache.size > 5e3) statCache.clear();
    }
    return out.map((v) => v ?? null);
  };
  const completePath = async (run2, word, env) => {
    if (word.home) return [{ text: `${word.raw}/`, kind: "dir", display: "~/" }];
    const dir = word.dirText === "" ? env.cwd : resolve(env.cwd, word.dirText);
    const prefix = word.text.slice(word.dirText.length);
    const ents = await listDir(run2, dir);
    if (!ents) return [];
    const byName2 = new Map(ents.map((e) => [e.name, e]));
    const matches = matchNames(prefix, ents.map((e) => e.name));
    const wantExec = word.role === "command";
    const items = [];
    for (let k = 0; k < matches.length && items.length < MAX_ITEMS; k += 32) {
      const batch = matches.slice(k, k + 32);
      const need = batch.filter((n) => {
        const e = byName2.get(n);
        return e && !e.dir && (e.link || wantExec);
      });
      const infos = need.length ? await statMany(run2, need.map((n) => resolve(dir, n))) : [];
      const info = new Map(need.map((n, i) => [n, infos[i]]));
      for (const n of batch) {
        if (items.length >= MAX_ITEMS) break;
        const e = byName2.get(n);
        if (!e) {
          items.push(pathItem(word, n, true));
          continue;
        }
        const st = info.get(n);
        const isDir2 = e.dir || e.link && st?.dir === true;
        if (wantExec && !isDir2 && !(st?.exec === true)) continue;
        items.push(pathItem(word, n, isDir2));
      }
      if (run2.expired) break;
    }
    if (matches.length > MAX_ITEMS && items.length >= MAX_ITEMS) run2.partial = true;
    return items;
  };
  const completeCommand = async (run2, word, env) => {
    const prefix = word.text;
    const snap = env.snapshot;
    const own = /* @__PURE__ */ new Set([...snap?.aliases ?? [], ...snap?.funcs ?? [], ...snap?.builtins ?? []]);
    const dirs = [];
    for (const d of snap?.path.length ? snap.path : env.envPath.split(":")) if (d.startsWith("/") && !dirs.includes(d) && dirs.length < MAX_PATH_DIRS) dirs.push(d);
    const lists = await Promise.all(dirs.map((d) => listDir(run2, d)));
    const where = /* @__PURE__ */ new Map();
    dirs.forEach((d, i) => {
      for (const e of lists[i] ?? []) if (!e.dir && e.name.startsWith(prefix) && !own.has(e.name) && !where.has(e.name) && SAFE_COMMAND.test(e.name)) where.set(e.name, d);
    });
    const names = [...where.keys()].sort();
    const exec = [];
    for (let k = 0; k < names.length; k += 32) {
      const batch = names.slice(k, k + 32);
      const infos = await statMany(run2, batch.map((n) => resolve(where.get(n), n)));
      batch.forEach((n, i) => {
        if (infos[i]?.exec) exec.push(n);
      });
      if (run2.expired) break;
    }
    const r = commandItems(prefix, { aliases: snap?.aliases ?? [], funcs: snap?.funcs ?? [], builtins: snap?.builtins ?? [], path: exec });
    if (r.truncated) run2.partial = true;
    return r.items;
  };
  const complete = async (line, cursor, env) => {
    const word = wordAt(line, cursor, env.home);
    if (!word || word.unsafe) return emptyResult(cursor);
    const run2 = { deadline: Date.now() + budgetMs, partial: false, expired: false, stats: 0 };
    let items;
    let closing = word.nameQuote;
    if (word.role === "command" && !word.pathy) {
      if (word.text === "") return emptyResult(cursor);
      items = await completeCommand(run2, word, env);
      closing = "";
    } else items = await completePath(run2, word, env);
    return {
      items,
      replaceFrom: word.from,
      replaceTo: word.to,
      common: commonPrefix(items.map((i) => i.text), word.nameQuote, Math.max(word.dirEnd, 0)),
      closing,
      partial: run2.partial
    };
  };
  return { complete };
};

// src/service/gitstatus.ts
import { spawn } from "node:child_process";

// src/core/gitstatus.ts
var CONFLICT = /* @__PURE__ */ new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
var CHANGE = /^[MADRCT]$/;
var XY_CHAR = /^[ MADRCTU?!]$/;
var REF = /^[^\s\u0000-\u001f\u007f~^:?*[\\]+$/;
var parseHeader = (h) => {
  let rest = h;
  let unborn = false;
  const m = /^(?:No commits yet on|Initial commit on) (.+)$/.exec(rest);
  if (m) {
    unborn = true;
    rest = m[1];
  }
  let ahead = 0;
  let behind = 0;
  let gone = false;
  const tail = /^(.*?) \[([^\]]*)\]$/.exec(rest);
  if (tail) {
    rest = tail[1];
    for (const part of tail[2].split(",")) {
      const p = part.trim();
      const a = /^ahead (\d+)$/.exec(p);
      const b = /^behind (\d+)$/.exec(p);
      if (a) ahead = Number(a[1]);
      else if (b) behind = Number(b[1]);
      else if (p === "gone") gone = true;
      else return null;
    }
  }
  if (rest === "HEAD (no branch)") return { branch: null, detached: true, unborn, upstream: null, gone: false, ahead: 0, behind: 0 };
  const sep = rest.indexOf("...");
  const branch = sep === -1 ? rest : rest.slice(0, sep);
  const upstream = sep === -1 ? null : rest.slice(sep + 3);
  if (!REF.test(branch) || upstream !== null && !REF.test(upstream)) return null;
  return { branch, detached: false, unborn, upstream: upstream || null, gone, ahead, behind };
};
var parseGitStatus = (text, truncated = false) => {
  if (!text.startsWith("## ")) return { repo: false };
  let modified = 0;
  let untracked = 0;
  let conflicts = 0;
  let headerEnd = text.indexOf("\n");
  if (headerEnd === -1) headerEnd = text.length;
  const header = parseHeader(text.slice(3, headerEnd).replace(/\r$/, ""));
  if (!header) return { repo: false };
  let at = headerEnd + 1;
  while (at < text.length) {
    let nl = text.indexOf("\n", at);
    if (nl === -1) nl = text.length;
    if (nl - at >= 4 && text.charCodeAt(at + 2) === 32) {
      const x = text[at];
      const y = text[at + 1];
      if (XY_CHAR.test(x) && XY_CHAR.test(y)) {
        const xy = x + y;
        if (xy === "??") untracked++;
        else if (xy === "!!") {
        } else if (CONFLICT.has(xy)) conflicts++;
        else if (CHANGE.test(x) || CHANGE.test(y)) modified++;
      }
    }
    at = nl + 1;
  }
  return { repo: true, ...header, modified, untracked, conflicts, truncated };
};
var MAX_FILTERS = 40;
var LFS = { clean: "git-lfs clean -- %f", smudge: "git-lfs smudge -- %f", process: "git-lfs filter-process" };
var planFilters = (configZ) => {
  const drivers = /* @__PURE__ */ new Map();
  for (const entry of configZ.split("\0")) {
    if (!entry.startsWith("filter.")) continue;
    const nl = entry.indexOf("\n");
    const key = nl === -1 ? entry : entry.slice(0, nl);
    const value = nl === -1 ? "" : entry.slice(nl + 1);
    const dot = key.lastIndexOf(".");
    if (dot <= "filter.".length) continue;
    const name = key.slice("filter.".length, dot);
    const variable = key.slice(dot + 1).toLowerCase();
    let vars = drivers.get(name);
    if (!vars) {
      vars = /* @__PURE__ */ new Map();
      drivers.set(name, vars);
    }
    vars.set(variable, value);
  }
  if (drivers.size > MAX_FILTERS) return null;
  const env = {};
  const neutralised = [];
  const kept = [];
  let n = 0;
  const set = (k, v) => {
    env[`GIT_CONFIG_KEY_${n}`] = k;
    env[`GIT_CONFIG_VALUE_${n}`] = v;
    n++;
  };
  for (const [name, vars] of drivers) {
    const isLfs = name === "lfs" && (vars.get("clean") ?? LFS.clean) === LFS.clean && (vars.get("smudge") ?? LFS.smudge) === LFS.smudge && (vars.get("process") ?? LFS.process) === LFS.process;
    if (isLfs) {
      kept.push(name);
      continue;
    }
    neutralised.push(name);
    set(`filter.${name}.clean`, "");
    set(`filter.${name}.process`, "");
    set(`filter.${name}.required`, "false");
  }
  if (n) env.GIT_CONFIG_COUNT = String(n);
  return { env, neutralised, kept };
};

// src/service/gitstatus.ts
var GIT_TIMEOUT_MS = 1e3;
var GIT_CACHE_MS = 2e3;
var GIT_MAX_BYTES = 1024 * 1024;
var REPO_VARS = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_NAMESPACE", "GIT_PREFIX", "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS"];
var gitEnv = (base) => {
  const env = { ...base };
  for (const k of REPO_VARS) delete env[k];
  return { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", GIT_PAGER: "cat" };
};
var GIT_ARGS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "gc.auto=0", "status", "--porcelain=v1", "-b"];
var running = /* @__PURE__ */ new Set();
var killAllGit = () => {
  for (const c of running) killGroup(c);
  running.clear();
};
var killGroup = (c) => {
  if (c.pid === void 0) return;
  try {
    process.kill(-c.pid, "SIGKILL");
  } catch {
    try {
      c.kill("SIGKILL");
    } catch {
    }
  }
};
var CONFIG_ARGS = ["--no-optional-locks", "config", "-z", "--get-regexp", "^filter\\."];
var CONFIG_MAX_BYTES = 256 * 1024;
var spawnGit = (bin, args, cwd, env, timeoutMs, maxBytes) => new Promise((resolve2) => {
  let child;
  try {
    child = spawn(bin, [...args], { cwd, env, stdio: ["ignore", "pipe", "ignore"], detached: true });
  } catch {
    return resolve2({ code: null, out: "", truncated: false });
  }
  running.add(child);
  const chunks = [];
  let size = 0;
  let truncated = false;
  let done = false;
  const finish = (r) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    running.delete(child);
    resolve2(r);
  };
  const timer = setTimeout(() => {
    killGroup(child);
    finish({ code: null, out: "", truncated: false, timedOut: true });
  }, timeoutMs);
  child.stdout.on("data", (d) => {
    if (size >= maxBytes) {
      truncated = true;
      return;
    }
    const room = maxBytes - size;
    chunks.push(d.length > room ? d.subarray(0, room) : d);
    size += Math.min(d.length, room);
    if (d.length > room) truncated = true;
  });
  child.on("error", () => finish({ code: null, out: "", truncated: false }));
  child.on("close", (code) => {
    let out = Buffer.concat(chunks).toString("utf8");
    if (truncated) {
      const nl = out.lastIndexOf("\n");
      if (nl > 0) out = out.slice(0, nl + 1);
    }
    finish({ code, out, truncated });
  });
});
var gitRunner = (opts = {}) => async (cwd) => {
  const started = Date.now();
  const timeoutMs = opts.timeoutMs ?? GIT_TIMEOUT_MS;
  const bin = opts.bin ?? "git";
  const env = gitEnv(opts.env ?? process.env);
  const cfg = await spawnGit(bin, CONFIG_ARGS, cwd, env, timeoutMs, CONFIG_MAX_BYTES);
  if (cfg.timedOut) return cfg;
  if (cfg.code !== 0 && cfg.code !== 1 || cfg.truncated) return { code: cfg.code ?? null, out: "", truncated: false };
  const plan = planFilters(cfg.code === 0 ? cfg.out : "");
  if (!plan) return { code: null, out: "", truncated: false };
  const left = timeoutMs - (Date.now() - started);
  if (left < 50) return { code: null, out: "", truncated: false, timedOut: true };
  return spawnGit(bin, GIT_ARGS, cwd, { ...env, ...plan.env }, left, opts.maxBytes ?? GIT_MAX_BYTES);
};
var createGitService = (opts = {}) => {
  const run2 = opts.run ?? gitRunner();
  const ttl = opts.ttlMs ?? GIT_CACHE_MS;
  const now = opts.now ?? Date.now;
  const cache = /* @__PURE__ */ new Map();
  const inflight = /* @__PURE__ */ new Map();
  const tails = /* @__PURE__ */ new Map();
  let epoch = 0;
  const fresh = (cwd) => {
    const h = cache.get(cwd);
    return h && now() - h.at < ttl ? h.v : null;
  };
  const answer = async (cwd) => {
    const started = epoch;
    let r;
    try {
      r = await run2(cwd);
    } catch {
      r = { code: null, out: "", truncated: false };
    }
    const v = r.code === 0 && !r.timedOut ? parseGitStatus(r.out, r.truncated) : { repo: false };
    if (started === epoch) cache.set(cwd, { at: now(), v });
    if (cache.size > 64) for (const k of cache.keys()) {
      cache.delete(k);
      break;
    }
    return v;
  };
  return {
    /** The status of `cwd` for `sessionId`. Never rejects. */
    get: (sessionId, cwd) => {
      const hit = fresh(cwd);
      if (hit) return Promise.resolve(hit);
      const shared = inflight.get(cwd);
      if (shared) return shared;
      const prev = tails.get(sessionId) ?? Promise.resolve();
      const p = prev.then(() => fresh(cwd) ?? answer(cwd));
      inflight.set(cwd, p);
      tails.set(sessionId, p);
      void p.finally(() => {
        if (inflight.get(cwd) === p) inflight.delete(cwd);
        if (tails.get(sessionId) === p) tails.delete(sessionId);
      });
      return p;
    },
    /** Something may have changed in this folder (a command just finished there): the next ask runs git again. */
    invalidate: (cwd) => {
      epoch++;
      cache.delete(cwd);
    },
    forgetSession: (sessionId) => {
      tails.delete(sessionId);
    }
  };
};

// src/core/cwd.ts
var CWD_MAX2 = 4096;
var ENCODED = /%(?:[01][0-9A-Fa-f]|7[Ff]|25|3[Bb])/g;
var decodeCwd = (raw) => raw.indexOf("%") === -1 ? raw : raw.replace(ENCODED, (m) => String.fromCharCode(parseInt(m.slice(1), 16)));
var cleanCwd = (value) => {
  if (typeof value !== "string" || value === "" || value.length > CWD_MAX2 || value.includes("\0")) return null;
  return wellFormed(value);
};
var parseReportedCwd = (raw) => cleanCwd(decodeCwd(raw));

// src/service/stream.ts
var MAX_HELD = 4096;
var SNAPSHOT_PREFIX = "\x1B]133;X;";
var MAX_SNAPSHOT = 2e5;
var OSC52_PREFIX = "\x1B]52;";
var MAX_OSC52 = 262144;
var OSC8_PREFIX = "\x1B]8;";
var MAX_OSC8 = 16384;
var MARKER_D_PREFIX = "\x1B]133;D";
var MAX_MARKER_D = 16384;
var oscLimit = (s, esc) => {
  const c = s.charCodeAt(esc + 2);
  if (c === 49) return s.startsWith(SNAPSHOT_PREFIX, esc) ? MAX_SNAPSHOT : s.startsWith(MARKER_D_PREFIX, esc) ? MAX_MARKER_D : MAX_HELD;
  if (c === 53) return s.startsWith(OSC52_PREFIX, esc) ? MAX_OSC52 : MAX_HELD;
  if (c === 56) return s.startsWith(OSC8_PREFIX, esc) ? MAX_OSC8 : MAX_HELD;
  return MAX_HELD;
};
var BREAKS_OSC = /[\x07\x1b\n\r\x18\x1a]/;
var createStreamParser = (h) => {
  let held = "";
  let heldParts = null;
  let heldLen = 0;
  let heldLimit = 0;
  let heldScan = 0;
  let inFullscreen = false;
  return (chunk) => {
    if (heldLimit > 0 && held !== "") {
      if (heldLen + chunk.length <= heldLimit && !BREAKS_OSC.test(chunk)) {
        (heldParts ??= [held]).push(chunk);
        heldLen += chunk.length;
        return;
      }
      if (heldParts) {
        held = heldParts.join("");
        heldParts = null;
      }
    }
    heldLimit = 0;
    const s = held + chunk;
    const resume = heldScan;
    held = "";
    heldScan = 0;
    let i = 0;
    let plain = "";
    const flush = () => {
      if (plain) {
        if (inFullscreen) h.raw?.(plain);
        else h.output(plain);
      }
      plain = "";
    };
    while (i < s.length) {
      const esc = s.indexOf("\x1B", i);
      if (esc === -1) {
        plain += s.slice(i);
        break;
      }
      plain += s.slice(i, esc);
      i = esc;
      if (esc + 1 >= s.length) {
        held = s.slice(esc);
        break;
      }
      const kind = s[esc + 1];
      if (kind === "]") {
        const limit = oscLimit(s, esc);
        const stop = Math.min(s.length, esc + 2 + limit + 1);
        let end = -1;
        let termLen = 0;
        let abort = -1;
        let waiting = false;
        let j = esc === 0 && resume > 2 && resume <= s.length ? resume : esc + 2;
        for (; j < stop; j++) {
          const c = s.charCodeAt(j);
          if (c === 7) {
            end = j;
            termLen = 1;
            break;
          }
          if (c === 27) {
            if (j + 1 >= s.length) {
              waiting = true;
              break;
            }
            if (s[j + 1] === "\\") {
              end = j;
              termLen = 2;
              break;
            }
            abort = j;
            break;
          }
          if (c === 10 || c === 13 || c === 24 || c === 26) {
            abort = j;
            break;
          }
        }
        if (end === -1) {
          if (abort === -1 && (waiting || j >= s.length) && s.length - esc <= limit) {
            held = s.slice(esc);
            heldScan = j - esc;
            heldLen = held.length;
            heldLimit = waiting ? 0 : limit;
            break;
          }
          const upTo = abort === -1 ? Math.min(s.length, stop) : abort;
          plain += s.slice(esc + 2, upTo);
          i = upTo;
          continue;
        }
        flush();
        const body = s.slice(esc + 2, end);
        if (body === "133;C") {
          if (!inFullscreen) h.cmdStart();
        } else if (body.startsWith("133;X;")) {
          if (!inFullscreen && body.length <= MAX_SNAPSHOT) h.snapshot?.(body.slice(6));
        } else if (body.startsWith("133;D")) {
          if (inFullscreen) {
            inFullscreen = false;
            h.fullscreen(false);
          }
          const [, , code, ...cwd] = body.split(";");
          h.cmdEnd(Number.parseInt(code ?? "", 10) || 0, parseReportedCwd(cwd.join(";")) ?? "");
        }
        i = end + termLen;
        continue;
      }
      if (kind === "[") {
        let k = esc + 2;
        while (k < s.length && k - esc <= 64) {
          const c = s.charCodeAt(k);
          if (c < 32 || c > 63) break;
          k++;
        }
        const fin = k < s.length ? s.charCodeAt(k) : -1;
        if (fin === -1 && k - esc <= 64) {
          held = s.slice(esc);
          break;
        }
        if (fin < 64 || fin > 126) {
          plain += s.slice(esc, esc + 2);
          i = esc + 2;
          continue;
        }
        const seqEnd = k + 1;
        const seq = s.slice(esc, seqEnd);
        const alt = seq.charCodeAt(2) === 63 ? altSwitch(seq) : null;
        if (alt) {
          flush();
          if (alt === "enter") {
            if (!inFullscreen) {
              inFullscreen = true;
              h.fullscreen(true);
            }
            h.raw?.(seq);
          } else if (inFullscreen) {
            h.raw?.(seq);
            inFullscreen = false;
            h.fullscreen(false);
          }
        } else plain += seq;
        i = seqEnd;
        continue;
      }
      if ((kind === "(" || kind === ")") && esc + 2 >= s.length) {
        held = s.slice(esc);
        break;
      }
      if (kind === "\x1B") {
        plain += "\x1B";
        i = esc + 1;
        continue;
      }
      plain += s.slice(esc, esc + 2);
      i = esc + 2;
    }
    flush();
  };
};

// src/service/saved.ts
import { randomBytes } from "node:crypto";
import { join as join2 } from "node:path";

// src/service/store.ts
import { chmodSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { join } from "node:path";

// src/service/safefile.ts
import { closeSync, constants, fstatSync, openSync, readSync, statSync } from "node:fs";
var failFor = (e) => {
  const code = e?.code;
  return { ok: false, reason: code === "ENOENT" || code === "ENOTDIR" ? "not found" : code === "EACCES" || code === "EPERM" ? "not readable" : "could not be read" };
};
var readRegularFile = (path, maxBytes, tail = false) => {
  try {
    if (!statSync(path).isFile()) return { ok: false, reason: "not a regular file" };
  } catch (e) {
    return failFor(e);
  }
  let fd = null;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile()) return { ok: false, reason: "not a regular file" };
    if (st.size > maxBytes && !tail) return { ok: false, reason: "could not be read" };
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const n = readSync(fd, buf, got, len - got, st.size - len + got);
      if (n <= 0) break;
      got += n;
    }
    return { ok: true, bytes: buf.subarray(0, got), size: st.size, partial: st.size > len };
  } catch (e) {
    return failFor(e);
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
};

// src/service/store.ts
var realFs2 = { open: (p, f, m) => fsp.open(p, f, m), rename: (a, b) => fsp.rename(a, b), unlink: (p) => fsp.unlink(p) };
var tmpSeq = 0;
var writeFileAtomic = async (dir, name, text, fs = realFs2) => {
  const tmp = join(dir, `.${name}.${process.pid}.${++tmpSeq}.tmp`);
  let opened = false;
  try {
    const fh = await fs.open(tmp, "wx", 384);
    opened = true;
    try {
      await fh.writeFile(text);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fs.rename(tmp, join(dir, name));
  } catch (e) {
    if (opened) {
      try {
        await fs.unlink(tmp);
      } catch {
      }
    }
    throw e;
  }
};
var MAX_FILE_BYTES = 64 * 1024 * 1024;
var isTemp = (name) => name.startsWith(".") && name.endsWith(".tmp");
var openStore = (dir, opts) => {
  try {
    mkdirSync(dir, { recursive: true, mode: 448 });
    chmodSync(dir, 448);
  } catch {
    return null;
  }
  const fs = opts.fs ?? realFs2;
  const accept = opts.accept ?? isStoreFile;
  const delay = Math.max(0, Math.min(1e4, opts.debounceMs ?? 1e3));
  const dirty2 = /* @__PURE__ */ new Set();
  const removed = /* @__PURE__ */ new Set();
  const stats = { writes: 0, errors: 0, removed: 0, lastWriteAt: null, pending: 0 };
  let timer = null;
  let chain = Promise.resolve();
  const atomicWrite = (name, text) => writeFileAtomic(dir, name, text, fs);
  const runOnce = async () => {
    while (dirty2.size || removed.size) {
      for (const name of [...removed]) {
        removed.delete(name);
        try {
          await fs.unlink(join(dir, name));
          stats.removed++;
        } catch (e) {
          if (e?.code !== "ENOENT") stats.errors++;
        }
      }
      const failed = [];
      for (const name of [...dirty2]) {
        dirty2.delete(name);
        if (removed.has(name)) continue;
        let text = null;
        try {
          text = opts.produce(name);
        } catch {
          stats.errors++;
        }
        if (text === null) continue;
        try {
          await atomicWrite(name, text);
          stats.writes++;
          stats.lastWriteAt = Date.now();
        } catch {
          stats.errors++;
          failed.push(name);
        }
      }
      if (failed.length) {
        for (const n of failed) dirty2.add(n);
        schedule();
        return;
      }
    }
  };
  const drain = () => {
    chain = chain.then(runOnce, runOnce);
    return chain;
  };
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, delay);
    timer.unref();
  }
  return {
    load: () => {
      const files = /* @__PURE__ */ new Map();
      let names = [];
      try {
        names = readdirSync(dir);
      } catch {
        return files;
      }
      for (const name of names) {
        if (isTemp(name)) {
          try {
            unlinkSync(join(dir, name));
          } catch {
          }
          continue;
        }
        if (!accept(name)) continue;
        const r = readRegularFile(join(dir, name), MAX_FILE_BYTES);
        files.set(name, r.ok ? r.bytes.toString("utf8") : "");
      }
      return files;
    },
    quarantine: (name) => {
      try {
        renameSync(join(dir, name), join(dir, `${name}.bad`));
      } catch {
      }
    },
    mark: (name) => {
      removed.delete(name);
      dirty2.add(name);
      stats.pending = dirty2.size;
      schedule();
    },
    remove: (name) => {
      dirty2.delete(name);
      removed.add(name);
      schedule();
    },
    flush: async (maxMs, names) => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      for (const n of names ?? []) {
        removed.delete(n);
        dirty2.add(n);
      }
      const done = drain();
      let t;
      await Promise.race([done, new Promise((r) => {
        t = setTimeout(r, Math.max(0, maxMs));
      })]);
      clearTimeout(t);
    },
    stats: () => ({ ...stats, pending: dirty2.size + removed.size })
  };
};

// src/service/saved.ts
var createSavedService = (opts) => {
  const now = opts.now ?? Date.now;
  let commands = [];
  let bad = 0;
  const store2 = opts.dataDir ? openStore(join2(opts.dataDir, "saved-commands"), { produce: () => serializeSaved(commands), debounceMs: opts.debounceMs ?? 100, fs: opts.fs, accept: (n) => n === SAVED_FILE }) : null;
  if (store2) {
    const text = store2.load().get(SAVED_FILE);
    if (text !== void 0) {
      const parsed = text ? parseSaved(text) : null;
      if (!parsed) {
        bad = 1;
        store2.quarantine(SAVED_FILE);
      } else {
        commands = parsed.commands;
        bad = parsed.dropped;
        if (parsed.dropped) store2.mark(SAVED_FILE);
      }
    }
  }
  const makeId = () => `c${randomBytes(6).toString("hex")}`;
  const answer = () => ({ v: 1, persistent: !!store2, commands, bad });
  const persist = async () => {
    if (!store2) return false;
    store2.mark(SAVED_FILE);
    await store2.flush(3e3, [SAVED_FILE]);
    return store2.stats().pending === 0;
  };
  const apply = async (m, item) => {
    if (!m.ok) return { status: m.status, body: { error: m.error } };
    commands = m.commands;
    bad = 0;
    const persisted = await persist();
    return { status: 200, body: { ...answer(), ...item ? { item } : {}, persisted } };
  };
  return {
    list: answer,
    save: async (body) => {
      const m = upsert(commands, { id: body.id, name: body.name, command: body.command }, now(), makeId);
      return apply(m, m.ok ? m.item : void 0);
    },
    delete: async (body) => apply(remove(commands, body.id)),
    flush: async (maxMs) => {
      if (store2) await store2.flush(maxMs);
    }
    // (only what is pending: an untouched list writes nothing)
  };
};

// src/service/main.ts
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
var token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!port || !token) {
  console.error("OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required");
  process.exit(1);
}
var here = dirname(fileURLToPath(import.meta.url));
var dataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR || null;
if (dataDir) {
  try {
    mkdirSync2(dataDir, { recursive: true });
  } catch {
  }
}
if (dataDir) {
  try {
    for (const n of readdirSync2(dataDir)) if (/^\.config\.json\.\d+\.\d+\.tmp$/.test(n)) unlinkSync2(join3(dataDir, n));
  } catch {
  }
}
var INPUT_MAX = 65536;
var OUT_PAGE = 2e6;
var meta = (b) => ({
  id: b.id,
  cmd: b.cmd,
  cwd: b.cwd,
  state: b.state,
  exit: b.exit,
  startedAt: b.startedAt,
  endedAt: b.endedAt,
  len: b.out.length,
  truncated: b.truncated,
  fullscreen: b.fullscreen,
  alt: b.alt === true,
  interrupted: b.interrupted === true,
  aborted: b.aborted === true
});
var boot = Date.now();
var sessions = /* @__PURE__ */ new Map();
var sessionSeq = 0;
var initialId = null;
var cols = 100;
var rows = 30;
var configPath = dataDir ? join3(dataDir, "config.json") : null;
var readConfig = () => {
  if (!configPath) return {};
  const r = readRegularFile(configPath, 64 * 1024);
  try {
    return r.ok ? JSON.parse(r.bytes.toString("utf8")) : {};
  } catch {
    return {};
  }
};
var defaultShell = () => process.platform === "darwin" && existsSync("/bin/zsh") ? "zsh" : "bash";
var configuredShell = () => {
  const c = readConfig().shell;
  return c === "bash" ? "bash" : c === "zsh" ? "zsh" : defaultShell();
};
var which = (name, usual) => {
  for (const p of usual) if (existsSync(p)) return p;
  for (const d of (process.env.PATH ?? "").split(":")) if (d.startsWith("/") && existsSync(join3(d, name))) return join3(d, name);
  return null;
};
var findPython = () => which("python3", ["/usr/bin/python3", "/opt/homebrew/bin/python3", "/usr/local/bin/python3"]) ?? "python3";
var shellPath = (name) => which(name, [`/bin/${name}`, `/usr/bin/${name}`, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]);
var findShell = (name) => shellPath(name) ?? name;
var availableShells = () => ["zsh", "bash"].filter((n) => shellPath(n) !== null);
var usableShell = (name) => name === "zsh" && shellPath("zsh") === null && shellPath("bash") !== null ? "bash" : name;
var isDir = (p) => {
  try {
    return statSync2(p).isDirectory();
  } catch {
    return false;
  }
};
var isDirAsync = async (p) => {
  try {
    return (await statAsync(p)).isDirectory();
  } catch {
    return false;
  }
};
var completer = createCompleter();
var projectDir = "";
var git = createGitService();
var host = null;
try {
  host = createServiceHost({ env: process.env });
} catch {
  host = null;
}
var eventsSent = 0;
var eventErrors = 0;
var storeId = boot;
var overflowIds = [];
var restoreInfo = { persistence: false, restored: 0, ignored: 0, newlyIgnored: 0, ignoredIds: [], adopted: [], bad: 0, interrupted: 0 };
var produce = (name) => {
  if (name === META_FILE) return serializeMeta({ store: storeId, seq: sessionSeq, order: [...sessions.keys()], initial: initialId, savedAt: Date.now(), overflow: overflowIds });
  const id = sessionIdOfFile(name);
  const s = id ? sessions.get(id) : void 0;
  return s ? serializeSession(s, sessions.size, Date.now()) : null;
};
var store = dataDir ? openStore(join3(dataDir, "termblocks-state"), { produce, debounceMs: Number(process.env.TERMBLOCKS_PERSIST_DEBOUNCE_MS) || 1e3 }) : null;
restoreInfo.persistence = !!store;
var savedSvc = createSavedService({ dataDir, debounceMs: Number(process.env.TERMBLOCKS_PERSIST_DEBOUNCE_MS) || 100 });
var altGen = 0;
var dirty = /* @__PURE__ */ new Map();
var rawDirty = /* @__PURE__ */ new Map();
var rawTimer = null;
var sendRaw = () => {
  if (!rawDirty.size) {
    rawTimer = null;
    return;
  }
  const items = [...rawDirty].map(([sessionId, total2]) => ({ sessionId, id: sessions.get(sessionId)?.alt?.block.id ?? 0, total: total2 }));
  rawDirty.clear();
  eventsSent++;
  host?.emit("raw", { items }).catch(() => {
    eventErrors++;
  });
  rawTimer = setTimeout(sendRaw, 50);
  rawTimer.unref();
};
var notifyRaw = (s) => {
  if (!s.alt || !host) return;
  rawDirty.set(s.id, s.alt.buf.total());
  if (!rawTimer) sendRaw();
};
var listChanged = false;
var notifyTimer = null;
var rev = 0;
var notify = (s, id, list = false) => {
  rev++;
  if (s) {
    let set = dirty.get(s.id);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      dirty.set(s.id, set);
    }
    if (id !== void 0) set.add(id);
    store?.mark(sessionFile(s.id));
  }
  if (list) {
    listChanged = true;
    store?.mark(META_FILE);
  }
  if (notifyTimer || !host) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const changes = [...dirty].flatMap(([sid, ids]) => {
      const s2 = sessions.get(sid);
      if (!s2) return [];
      const changed = [...ids].map((i) => s2.blocks.find((b) => b.id === i)).filter((b) => !!b).map(meta);
      return [{ sessionId: sid, ready: s2.shellState === "ready", changed }];
    });
    const sessionsChanged = listChanged;
    dirty.clear();
    listChanged = false;
    eventsSent++;
    host.emit("blocks", { rev, boot, sessionsChanged, changes }).catch(() => {
      eventErrors++;
    });
  }, 100);
};
var total = (s) => s.blocks.reduce((n, b) => n + b.out.length, 0);
var caps = () => capsFor(sessions.size);
var trim = (s) => {
  const c = caps();
  while (s.blocks.length > c.blocks || total(s) > c.chars) {
    const i = s.blocks.findIndex((b) => b !== s.current);
    if (i === -1) break;
    s.blocks.splice(i, 1);
  }
};
var trimAll = () => {
  for (const s of sessions.values()) {
    const before = s.blocks.length;
    trim(s);
    if (s.blocks.length !== before) notify(s);
  }
};
var endAlt = (s, commandEnded = false) => {
  if (commandEnded) s.altSize = null;
  const a = s.alt;
  if (!a) return;
  s.alt = null;
  a.block.alt = false;
  if (s.size) {
    s.size = null;
    sendSize(s);
  }
  notify(s, a.block.id);
};
var closeBlock = (s, b, code, aborted = false) => {
  endAlt(s, true);
  if (aborted) b.aborted = true;
  b.state = "done";
  b.exit = code;
  b.endedAt = Date.now();
  b.out = b.out.replace(/ {20,}\r+$/, "");
  if (s.current === b) s.current = null;
  notify(s, b.id);
};
var makeParser = (s, myEpoch) => createStreamParser({
  output: (text) => {
    if (myEpoch !== s.epoch) return;
    if (s.shellState === "starting") {
      if (s.startup.length < 2e4) s.startup += text;
      return;
    }
    const b = s.current;
    if (!b || b.state !== "running") return;
    const room = caps().blockChars - b.out.length;
    if (room <= 0) {
      if (!b.truncated) {
        b.truncated = true;
        notify(s, b.id);
      }
      return;
    }
    b.out += text.length > room ? text.slice(0, room) : text;
    if (text.length > room) b.truncated = true;
    notify(s, b.id);
  },
  cmdStart: () => {
    if (myEpoch !== s.epoch || !s.current || s.current.state !== "pending") return;
    s.current.state = "running";
    s.current.startedAt = Date.now();
    notify(s, s.current.id);
  },
  cmdEnd: (code, dir) => {
    if (myEpoch !== s.epoch) return;
    if (dir) s.cwd = dir;
    git.invalidate(s.cwd);
    if (s.shellState === "starting") {
      s.shellState = "ready";
      notify(s, void 0, true);
      return;
    }
    const b = s.current;
    if (b?.fullscreen) restoreTty(s);
    if (b) closeBlock(s, b, b.state === "pending" ? 0 : code);
    notify(s, void 0, true);
  },
  snapshot: (b64) => {
    if (myEpoch !== s.epoch) return;
    const snap = decodeSnapshot(b64);
    if (snap) s.snap = snap;
  },
  fullscreen: (on) => {
    if (myEpoch !== s.epoch) return;
    const b = s.current;
    if (!on) {
      endAlt(s);
      return;
    }
    if (!b || b.state !== "running" || s.alt) return;
    b.fullscreen = true;
    b.alt = true;
    s.alt = { ...startAlt(++altGen), block: b };
    if (s.altSize) {
      s.size = { ...s.altSize };
      sendSize(s);
    }
    notify(s, b.id);
  },
  raw: (text) => {
    if (myEpoch !== s.epoch || !s.alt) return;
    s.alt.buf.append(text);
    notifyRaw(s);
  }
});
var stopShell = (s) => {
  s.epoch++;
  if (s.alt) {
    s.alt.block.alt = false;
    s.alt = null;
  }
  s.size = null;
  s.altSize = null;
  const p = s.proc;
  s.proc = null;
  if (!p) return;
  try {
    p.kill("SIGTERM");
  } catch {
  }
  const t = setTimeout(() => {
    if (p.exitCode === null && p.signalCode === null) {
      try {
        p.kill("SIGKILL");
      } catch {
      }
    }
  }, 1500);
  t.unref();
};
var startShell = (s, dir, asked) => {
  stopShell(s);
  const name = usableShell(asked);
  s.shellName = name;
  s.shellError = "";
  s.startup = "";
  s.shellState = "starting";
  s.snap = null;
  if (s.current) closeBlock(s, s.current, 130, true);
  s.cwd = dir && isDir(dir) ? dir : homedir();
  s.python = findPython();
  const myEpoch = s.epoch;
  const bin = findShell(name);
  const args = name === "zsh" ? ["-l", "-i", "-o", "no_zle"] : ["--noediting", "-l", "-i"];
  const info = (() => {
    try {
      return userInfo();
    } catch {
      return null;
    }
  })();
  const env = {
    ...process.env,
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    PAGER: "cat",
    GIT_PAGER: "cat",
    OC_TERMBLOCKS: "1",
    LANG: process.env.LANG ?? (process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8"),
    // (a Debian image has C.UTF-8 and no en_US: with a locale it lacks, the shell falls back to plain C and non-ASCII names become '?')
    SHELL: bin,
    ...info ? { USER: process.env.USER ?? info.username, LOGNAME: process.env.LOGNAME ?? info.username } : {}
  };
  const child = spawn2(s.python, [join3(here, "ptyrelay.py"), String(cols), String(rows), s.cwd, "--", bin, ...args], {
    stdio: ["pipe", "pipe", "pipe", "pipe"],
    env
  });
  s.proc = child;
  const decoder = new StringDecoder("utf8");
  const feed = makeParser(s, myEpoch);
  child.stdout.on("data", (d) => feed(decoder.write(d)));
  child.stderr.on("data", (d) => {
    if (myEpoch === s.epoch && s.startup.length < 2e4) s.startup += `[stderr] ${d}`;
  });
  child.on("error", (e) => {
    if (myEpoch !== s.epoch) return;
    s.shellState = "dead";
    s.shellError = `Cannot run ${s.python}: ${e.message}`;
    notify(s, void 0, true);
  });
  child.on("exit", (code) => {
    if (myEpoch !== s.epoch) return;
    s.shellState = "dead";
    s.shellError = s.shellError || `Shell ended (exit ${code ?? "?"})`;
    if (s.current) closeBlock(s, s.current, code ?? 1, true);
    notify(s, void 0, true);
  });
  child.stdin.write(`source '${join3(here, "shell", `init.${name}`)}'
`);
  notify(s, void 0, true);
};
var writeShell = (s, data) => {
  if (s.proc?.stdin?.writable) s.proc.stdin.write(data);
};
var clampSize = (c, r) => {
  cols = Math.max(20, Math.min(500, Math.floor(c) || cols));
  rows = Math.max(5, Math.min(200, Math.floor(r) || rows));
};
var sendSize = (s) => {
  const ctl = s.proc?.stdio[3];
  const z = s.size ?? { cols, rows };
  if (ctl?.writable) ctl.write(`R ${z.cols} ${z.rows}
`);
};
var restoreTty = (s) => {
  const ctl = s.proc?.stdio[3];
  if (ctl?.writable) ctl.write("T\n");
};
var run = (s, cmd) => {
  s.ran = true;
  const b = {
    id: s.nextId++,
    cmd,
    cwd: s.cwd,
    state: "pending",
    exit: null,
    startedAt: Date.now(),
    endedAt: null,
    out: "",
    truncated: false,
    fullscreen: false
  };
  s.blocks.push(b);
  s.current = b;
  trim(s);
  const unit = cmd.includes("\n") ? `eval "$(cat <<'__OC_EOF__'
${cmd}
__OC_EOF__
)"` : cmd;
  writeShell(s, `${unit}
`);
  notify(s, b.id);
  return b;
};
var openSession = (dir, shell) => {
  if (sessions.size >= MAX_SESSIONS) return null;
  const s = {
    id: `s${++sessionSeq}`,
    shellName: shell ?? configuredShell(),
    shellState: "none",
    shellError: "",
    proc: null,
    startup: "",
    cwd: homedir(),
    python: "",
    epoch: 0,
    blocks: [],
    nextId: 1,
    ran: false,
    current: null,
    snap: null,
    alt: null,
    size: null,
    altSize: null
  };
  sessions.set(s.id, s);
  if (initialId === null) initialId = s.id;
  trimAll();
  startShell(s, dir, s.shellName);
  return s;
};
var restoredDir = (s, panelDir) => {
  const project = typeof panelDir === "string" && isDir(panelDir) ? panelDir : homedir();
  if (!s.ran && s.id === initialId) return project;
  return isDir(s.cwd) ? s.cwd : project;
};
var defaultSession = () => (initialId ? sessions.get(initialId) : void 0) ?? sessions.values().next().value;
var closeSession = (s) => {
  const dir = s.cwd;
  stopShell(s);
  sessions.delete(s.id);
  dirty.delete(s.id);
  git.forgetSession(s.id);
  store?.remove(sessionFile(s.id));
  if (initialId === s.id) initialId = null;
  let created = null;
  if (sessions.size === 0) created = openSession(dir);
  if (initialId === null) initialId = sessions.keys().next().value ?? null;
  trimAll();
  notify(null, void 0, true);
  return created;
};
var histfilePath = (shell) => {
  const env = process.env.HISTFILE;
  if (env && isAbsolute(env)) return env;
  const zdot = process.env.ZDOTDIR && isAbsolute(process.env.ZDOTDIR) ? process.env.ZDOTDIR : homedir();
  return shell === "zsh" ? join3(zdot, ".zsh_history") : join3(homedir(), ".bash_history");
};
var HISTFILE_REPLY_CHARS = 15e5;
var readHistfile = (shell) => {
  const path = histfilePath(shell);
  const source = path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path;
  const r = readRegularFile(path, HISTFILE_TAIL_BYTES, true);
  if (!r.ok) return { available: false, reason: r.reason, source, shell, entries: [], truncated: false };
  const parsed = parseHistfile(r.bytes, shell, r.partial);
  let chars = 0;
  const entries = [];
  for (const e of parsed.entries) {
    chars += e.length + 8;
    if (chars > HISTFILE_REPLY_CHARS) break;
    entries.push(e);
  }
  return { available: true, reason: "", source, shell, entries, truncated: parsed.truncated || entries.length < parsed.entries.length || r.partial };
};
var snapshot = (s, withOut) => ({
  sessionId: s.id,
  rev,
  boot,
  shell: s.shellName,
  shells: availableShells(),
  state: s.shellState,
  error: s.shellError,
  cwd: s.cwd,
  cols,
  rows,
  busy: !!s.current,
  blocks: s.blocks.map((b) => withOut ? { ...meta(b), out: b.out } : meta(b)),
  diag: { python: s.python, startup: s.startup.slice(0, 4e3), eventsSent, eventErrors, pid: s.proc?.pid ?? null, totalChars: total(s), sessions: sessions.size, caps: caps(), restore: restoreInfo, persist: store ? { enabled: true, ...store.stats() } : { enabled: false } }
});
var everything = (withOut) => ({
  boot,
  store: storeId,
  restore: restoreInfo,
  max: MAX_SESSIONS,
  initial: defaultSession()?.id ?? null,
  caps: caps(),
  sessions: [...sessions.values()].map((s) => snapshot(s, withOut))
});
var send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
var BODY_MAX_DEFAULT = 2e6;
var BODY_MAX_INPUT = 1e6;
var BODY_MAX_RESIZE = 65536;
var DRAIN_MAX = 32 * 1024 * 1024;
var readBodyMax = (req, max) => new Promise((resolve2, reject) => {
  const chunks = [];
  let bytes = 0;
  let tooBig = false;
  req.on("data", (chunk) => {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    bytes += buf.length;
    if (tooBig) {
      if (bytes > DRAIN_MAX) req.destroy();
      return;
    }
    if (bytes > max) {
      tooBig = true;
      chunks.length = 0;
      return;
    }
    chunks.push(buf);
  });
  req.on("end", () => resolve2({ text: tooBig ? "" : Buffer.concat(chunks, bytes).toString("utf8"), tooBig }));
  req.on("error", reject);
});
var bodyLimit = (path) => path === "/input" ? BODY_MAX_INPUT : path === "/resize" ? BODY_MAX_RESIZE : BODY_MAX_DEFAULT;
var parse = (body) => {
  try {
    const v = JSON.parse(body || "{}");
    return typeof v === "object" && v !== null ? v : {};
  } catch {
    return {};
  }
};
var target = (url, body) => {
  const asked = url.searchParams.get("sessionId") ?? (typeof body.sessionId === "string" ? body.sessionId : null);
  if (asked) {
    const s = sessions.get(asked);
    return s ?? { error: `no such session: ${asked}`, status: 404 };
  }
  return defaultSession() ?? { error: "no session yet (call /attach first)", status: 404 };
};
var isFail = (x) => !x.blocks;
var shellOf = (v) => v === "bash" || v === "zsh" ? v : void 0;
var dirOf = (v) => typeof v === "string" && v ? v : homedir();
var server = http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: "unauthorized" });
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  try {
    if (url.pathname === "/health") return send(res, 200, { ok: true });
    if (url.pathname === "/saved" || url.pathname === "/saved/delete") {
      if (req.method === "GET" && url.pathname === "/saved") return send(res, 200, savedSvc.list());
      if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
      const got2 = await readBodyMax(req, BODY_MAX);
      if (got2.tooBig) return send(res, 413, { error: `body too large (at most ${BODY_MAX} bytes)` });
      const r = await (url.pathname === "/saved" ? savedSvc.save(parse(got2.text)) : savedSvc.delete(parse(got2.text)));
      return send(res, r.status, r.body);
    }
    if (req.method === "GET") {
      if (url.pathname === "/sessions") return send(res, 200, everything(url.searchParams.get("outs") === "1"));
      const t2 = target(url, {});
      if (isFail(t2)) return send(res, t2.status, { error: t2.error });
      if (url.pathname === "/state") return send(res, 200, snapshot(t2, url.searchParams.get("outs") !== "0"));
      if (url.pathname === "/git") return send(res, 200, await isDirAsync(t2.cwd) ? await git.get(t2.id, t2.cwd) : { repo: false });
      if (url.pathname === "/raw") {
        const fromQ = url.searchParams.get("from");
        const from = fromQ === null ? 0 : Number(fromQ);
        if (!Number.isSafeInteger(from) || from < 0) return send(res, 400, { error: "from must be a non-negative integer" });
        const a = t2.alt;
        const idQ = url.searchParams.get("id");
        if (idQ !== null && !(Number.isSafeInteger(Number(idQ)) && Number(idQ) >= 0)) return send(res, 400, { error: "id must be a block number" });
        const genQ = url.searchParams.get("gen");
        const gen = genQ === null || genQ === "" ? null : Number(genQ);
        if (gen !== null && !(Number.isSafeInteger(gen) && gen >= 0)) return send(res, 400, { error: "gen must be a non-negative integer" });
        if (!a || idQ !== null && Number(idQ) !== a.block.id) return send(res, 200, { active: false, id: null, gen: 0, seen: 0, from: 0, next: 0, total: 0, data: "", reset: false, more: false, cols, rows });
        const z = t2.size ?? { cols, rows };
        return send(res, 200, { active: true, id: a.block.id, ...readAlt(a, from, gen), cols: z.cols, rows: z.rows });
      }
      if (url.pathname === "/histfile") return send(res, 200, readHistfile(t2.shellName));
      if (url.pathname === "/out") {
        const b = t2.blocks.find((x) => x.id === Number(url.searchParams.get("id")));
        if (!b) return send(res, 404, { error: "no such block" });
        const from = Math.max(0, Number(url.searchParams.get("from")) || 0);
        return send(res, 200, { ...meta(b), sessionId: t2.id, from, data: b.out.slice(from, from + OUT_PAGE) });
      }
      return send(res, 404, { error: "not found" });
    }
    const got = await readBodyMax(req, bodyLimit(url.pathname));
    if (got.tooBig) return send(res, 413, { error: `body too large (at most ${bodyLimit(url.pathname)} bytes)` });
    const body = parse(got.text);
    if (url.pathname === "/attach" && req.method === "POST") {
      if (typeof body.cols === "number" && typeof body.rows === "number") {
        clampSize(body.cols, body.rows);
        for (const s of sessions.values()) sendSize(s);
      }
      const asked = typeof body.sessionId === "string" ? sessions.get(body.sessionId) : defaultSession();
      if (typeof body.sessionId === "string" && !asked) return send(res, 404, { error: `no such session: ${body.sessionId}` });
      if (typeof body.cwd === "string" && body.cwd && isDir(body.cwd)) projectDir = body.cwd;
      if (!asked) openSession(dirOf(body.cwd), shellOf(body.shell));
      else if (asked.shellState === "dead") startShell(asked, dirOf(body.cwd), shellOf(body.shell) ?? configuredShell());
      for (const r of sessions.values()) if (r.shellState === "none") startShell(r, restoredDir(r, body.cwd), r.shellName);
      return send(res, 200, everything(true));
    }
    if (url.pathname === "/sessions" && req.method === "POST") {
      if (sessions.size >= MAX_SESSIONS) return send(res, 409, { error: limitMessage(), max: MAX_SESSIONS });
      const s = openSession(dirOf(body.cwd), shellOf(body.shell));
      if (!s) return send(res, 409, { error: limitMessage(), max: MAX_SESSIONS });
      return send(res, 200, { sessionId: s.id, ...everything(false) });
    }
    if (url.pathname === "/close" && req.method === "POST") {
      const t2 = target(url, body);
      if (isFail(t2)) return send(res, t2.status, { error: t2.error });
      if (t2.current && body.force !== true) return send(res, 409, { error: "a command is still running in this session", busy: true });
      const created = closeSession(t2);
      return send(res, 200, { closed: t2.id, created: created?.id ?? null, ...everything(false) });
    }
    const t = target(url, body);
    if (isFail(t)) return send(res, t.status, { error: t.error });
    if (url.pathname === "/follow" && req.method === "POST") {
      const dir = typeof body.cwd === "string" ? body.cwd : "";
      const why = t.id !== defaultSession()?.id ? "not the initial session" : !dir || !isDir(dir) ? "not a directory" : t.ran || t.current ? "commands already ran in this session" : dir === t.cwd ? "already there" : "";
      if (why) return send(res, 200, { followed: false, reason: why, session: snapshot(t, false) });
      startShell(t, dir, t.shellName);
      return send(res, 200, { followed: true, session: snapshot(t, true) });
    }
    if (url.pathname === "/restart" && req.method === "POST") {
      const name = shellOf(body.shell) ?? t.shellName;
      if (configPath && dataDir) void writeFileAtomic(dataDir, "config.json", JSON.stringify({ shell: name })).catch(() => void 0);
      startShell(t, typeof body.cwd === "string" ? body.cwd : t.cwd, name);
      return send(res, 200, snapshot(t, true));
    }
    if (url.pathname === "/run" && req.method === "POST") {
      const cmd = typeof body.cmd === "string" ? body.cmd.replace(/\r\n/g, "\n").replace(/\n+$/, "") : "";
      if (!cmd.trim()) return send(res, 400, { error: "empty command" });
      if (t.shellState !== "ready") return send(res, 409, { error: t.shellState === "starting" ? "shell is starting" : "shell is not running" });
      if (t.current) return send(res, 409, { error: "a command is still running" });
      return send(res, 200, { ...meta(run(t, cmd)), sessionId: t.id });
    }
    if (url.pathname === "/submit" && req.method === "POST") {
      const text = typeof body.cmd === "string" ? body.cmd.replace(/\r\n/g, "\n").replace(/\n+$/, "") : "";
      if (t.shellState === "dead" || t.shellState === "none") return send(res, 409, { error: "shell is not running" });
      if (t.current) {
        writeShell(t, `${text}
`);
        return send(res, 200, { mode: "input", sessionId: t.id });
      }
      if (!text.trim()) return send(res, 400, { error: "empty command" });
      if (t.shellState !== "ready") return send(res, 409, { error: "shell is starting" });
      return send(res, 200, { mode: "run", sessionId: t.id, block: meta(run(t, text)) });
    }
    if (url.pathname === "/input" && req.method === "POST") {
      if (typeof body.data !== "string") return send(res, 400, { error: "data must be a string" });
      if (body.data.length > INPUT_MAX) return send(res, 400, { error: `data can have at most ${INPUT_MAX} characters` });
      {
        writeShell(t, body.data);
        const pending = t.current;
        if (body.data.includes("") && pending?.state === "pending") {
          setTimeout(() => {
            if (t.current === pending && pending.state === "pending") writeShell(t, "\n");
          }, 400);
        }
      }
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/resize" && req.method === "POST") {
      if (typeof body.cols !== "number" || typeof body.rows !== "number" || !Number.isFinite(body.cols) || !Number.isFinite(body.rows)) return send(res, 400, { error: "cols and rows must be numbers" });
      const only = url.searchParams.get("sessionId") ?? (typeof body.sessionId === "string" ? body.sessionId : null);
      if (body.alt === true && !t.alt) return send(res, 200, { ok: true, ignored: true, cols, rows });
      if (t.alt && (body.alt === true || only)) {
        t.size = { cols: Math.max(2, Math.min(500, Math.floor(body.cols))), rows: Math.max(2, Math.min(200, Math.floor(body.rows))) };
        t.altSize = { ...t.size };
        sendSize(t);
        return send(res, 200, { ok: true, cols: t.size.cols, rows: t.size.rows, alt: true });
      }
      clampSize(body.cols, body.rows);
      for (const s of only ? [t] : sessions.values()) sendSize(s);
      return send(res, 200, { ok: true, cols, rows });
    }
    if (url.pathname === "/complete" && req.method === "POST") {
      const { line, cursor } = body;
      if (typeof line !== "string" || line.length > MAX_LINE) return send(res, 400, { error: `line must be a string of at most ${MAX_LINE} characters` });
      if (typeof cursor !== "number" || !Number.isInteger(cursor) || cursor < 0 || cursor > line.length) return send(res, 400, { error: "cursor must be an integer from 0 to the length of line" });
      const cwd = await isDirAsync(t.cwd) ? t.cwd : projectDir && await isDirAsync(projectDir) ? projectDir : homedir();
      return send(res, 200, await completer.complete(line, cursor, { cwd, home: homedir(), snapshot: t.snap, envPath: process.env.PATH ?? "" }));
    }
    if (url.pathname === "/clear" && req.method === "POST") {
      for (let i = t.blocks.length - 1; i >= 0; i--) if (t.blocks[i] !== t.current) t.blocks.splice(i, 1);
      notify(t, void 0, true);
      return send(res, 200, snapshot(t, false));
    }
    return send(res, 404, { error: "not found" });
  } catch (error) {
    return send(res, 500, { error: String(error?.message ?? error) });
  }
});
var restoreFromDisk = () => {
  if (!store) return;
  const files = store.load();
  let bad = 0;
  let metaDoc = null;
  const rawMeta = files.get(META_FILE);
  if (rawMeta !== void 0) {
    metaDoc = parseMeta(rawMeta);
    if (!metaDoc) {
      bad++;
      store.quarantine(META_FILE);
    }
  }
  const found = /* @__PURE__ */ new Map();
  for (const [name, text] of files) {
    const id = sessionIdOfFile(name);
    if (!id) continue;
    const doc = parseSession(text);
    if (!doc || doc.id !== id) {
      bad++;
      store.quarantine(name);
      continue;
    }
    found.set(id, doc);
  }
  const plan = planRestore(metaDoc, found);
  for (const r of plan.sessions) {
    sessions.set(r.id, {
      id: r.id,
      shellName: r.shell,
      shellState: "none",
      shellError: "",
      proc: null,
      startup: "",
      cwd: r.cwd,
      python: "",
      epoch: 0,
      blocks: r.blocks.map((b) => ({ ...b })),
      nextId: r.nextId,
      ran: r.ran,
      current: null,
      snap: null,
      alt: null,
      size: null,
      altSize: null
    });
  }
  sessionSeq = plan.seq;
  overflowIds = plan.overflow;
  initialId = plan.initial;
  if (plan.store !== null) storeId = plan.store;
  restoreInfo = { persistence: true, restored: plan.sessions.length, ignored: plan.ignored, newlyIgnored: plan.newlyIgnored, ignoredIds: plan.ignoredIds, adopted: plan.adopted, bad, interrupted: plan.sessions.reduce((n, r) => n + r.interrupted, 0) };
  if (plan.ignored || bad) console.error(`blocks: restored ${plan.sessions.length} tab(s); ${plan.ignored} more than the limit left on disk; ${bad} unreadable file(s) set aside`);
  if (sessions.size || bad || !metaDoc) {
    store.mark(META_FILE);
    for (const id of sessions.keys()) store.mark(sessionFile(id));
  }
};
restoreFromDisk();
server.listen(port, "127.0.0.1");
var leaving = false;
var bye = () => {
  if (leaving) return;
  leaving = true;
  let saved = !store;
  if (store) void store.flush(2e3, [META_FILE, ...[...sessions.keys()].map(sessionFile)]).finally(() => {
    saved = true;
  });
  let savedDone = false;
  void savedSvc.flush(2e3).finally(() => {
    savedDone = true;
  });
  const procs = [...sessions.values()].map((s) => s.proc).filter((p) => !!p && p.exitCode === null && p.signalCode === null);
  for (const s of sessions.values()) stopShell(s);
  killAllGit();
  server.close();
  let waited = 0;
  const tick = setInterval(() => {
    waited += 50;
    const left = procs.filter((p) => p.exitCode === null && p.signalCode === null);
    if (waited === 2500) for (const p of left) {
      try {
        p.kill("SIGKILL");
      } catch {
      }
    }
    if (!left.length && saved && savedDone || waited >= 3e3) {
      clearInterval(tick);
      process.exit(0);
    }
  }, 50);
};
process.on("SIGTERM", bye);
process.on("SIGINT", bye);
