(() => {
  // node_modules/@openchamber/sdk/dist/api-version.js
  var OPENCHAMBER_SDK_CHANNEL = "openchamber.sdk";
  var OPENCHAMBER_SDK_API_VERSION = 1;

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
      const target = event.target === doc ? root : event.target;
      if (!(target instanceof Element))
        return;
      if (!target.hasAttribute("data-oc-scrolling"))
        target.setAttribute("data-oc-scrolling", "");
      const pending = timers.get(target);
      if (pending !== void 0)
        clearTimeout(pending);
      timers.set(target, setTimeout(() => {
        timers.delete(target);
        target.removeAttribute("data-oc-scrolling");
      }, 1e3));
    }, { capture: true, passive: true });
  }
  var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

  // node_modules/@openchamber/sdk/dist/workspace.js
  var GUEST_STORAGE_KEY_MAX = 128;
  var GUEST_STORAGE_VALUE_BYTES = 65536;

  // node_modules/@openchamber/sdk/dist/shells.js
  var GUEST_SHELL_ID_MAX = 128;
  var GUEST_SHELL_OUTPUT_TAIL_MAX = 65536;

  // node_modules/@openchamber/sdk/dist/microphone.js
  var GUEST_MICROPHONE_SAMPLE_RATE_MIN = 8e3;
  var GUEST_MICROPHONE_SAMPLE_RATE_MAX = 192e3;
  var GUEST_MICROPHONE_OPEN_TIMEOUT_MS = 12e4;
  var createSampleQueue = (capacity) => {
    const chunks = [];
    let offset = 0;
    let queued = 0;
    return {
      push: (samples) => {
        chunks.push(samples);
        queued += samples.length;
        while (queued - offset > capacity && chunks.length > 1) {
          const dropped = chunks.shift();
          queued -= dropped?.length ?? 0;
          offset = 0;
        }
      },
      pull: (out) => {
        let written = 0;
        while (written < out.length && chunks.length > 0) {
          const head = chunks[0];
          const count = Math.min(out.length - written, head.length - offset);
          out.set(head.subarray(offset, offset + count), written);
          written += count;
          offset += count;
          if (offset >= head.length) {
            chunks.shift();
            queued -= head.length;
            offset = 0;
          }
        }
        out.fill(0, written);
      },
      clear: () => {
        chunks.length = 0;
        offset = 0;
        queued = 0;
      },
      get size() {
        return queued - offset;
      }
    };
  };

  // node_modules/@openchamber/sdk/dist/status-controls.js
  var GUEST_STATUS_CONTROLS_MAX = 4;
  var GUEST_STATUS_CONTROL_ID = /^[a-z][a-z0-9-]{0,39}$/;
  var GUEST_STATUS_CONTROL_LABEL_MAX = 60;
  var GUEST_STATUS_CONTROL_OPTIONS_MAX = 16;
  var GUEST_STATUS_CONTROL_VALUE_MAX = 80;
  var isControlObject = (value) => Object(value) === value && !Array.isArray(value);
  var hasOnlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
  var isLabel = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_LABEL_MAX;
  var isValue = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_VALUE_MAX;
  var isGuestStatusControls = (controls) => {
    if (!Array.isArray(controls) || controls.length > GUEST_STATUS_CONTROLS_MAX)
      return false;
    const ids = /* @__PURE__ */ new Set();
    for (const control of controls) {
      if (!isControlObject(control) || !GUEST_STATUS_CONTROL_ID.test(control.id) || !isLabel(control.label))
        return false;
      if (control.disabled !== void 0 && control.disabled !== true && control.disabled !== false)
        return false;
      if (ids.has(control.id))
        return false;
      ids.add(control.id);
      if (control.kind === "button") {
        if (!hasOnlyKeys(control, ["kind", "id", "label", "disabled"]))
          return false;
        continue;
      }
      if (control.kind !== "select" || !hasOnlyKeys(control, ["kind", "id", "label", "value", "options", "disabled"]))
        return false;
      if (!isValue(control.value) || !Array.isArray(control.options) || control.options.length < 1 || control.options.length > GUEST_STATUS_CONTROL_OPTIONS_MAX)
        return false;
      const values = /* @__PURE__ */ new Set();
      for (const option of control.options) {
        if (!isControlObject(option) || !hasOnlyKeys(option, ["value", "label"]) || !isValue(option.value) || !isLabel(option.label) || values.has(option.value))
          return false;
        values.add(option.value);
      }
      if (!values.has(control.value))
        return false;
    }
    return true;
  };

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
  var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
  var MENTIONS_IDLE_MS = 10 * 6e4;

  // node_modules/@openchamber/sdk/dist/file-editor.js
  var GUEST_FILE_EDITOR_CONTENT_MAX = 2e7;
  var GUEST_FILE_EDITOR_VERSION_MAX = 256;
  var fileEditorPayloadSize = (value) => "bytes" in value ? value.bytes.byteLength : value.content.length;
  var sameFileEditorDocument = (left, right) => {
    if (left.path !== right.path || left.readOnly !== right.readOnly)
      return false;
    if (left.encoding === "text" || right.encoding === "text") {
      return left.encoding === "text" && right.encoding === "text" && left.content === right.content;
    }
    if (left.bytes.byteLength !== right.bytes.byteLength)
      return false;
    for (let index = 0; index < left.bytes.byteLength; index += 1) {
      if (left.bytes[index] !== right.bytes[index])
        return false;
    }
    return true;
  };

  // node_modules/@openchamber/sdk/dist/popover.js
  var GUEST_POPOVER_ID = /^[A-Za-z0-9_-]{1,80}$/;
  var GUEST_POPOVER_COORDINATE_MAX = 1e5;
  var GUEST_POPOVER_WIDTH_MIN = 160;
  var GUEST_POPOVER_WIDTH_MAX = 640;
  var GUEST_POPOVER_HEIGHT_MIN = 48;
  var GUEST_POPOVER_HEIGHT_MAX = 480;
  var GUEST_POPOVER_DATA_MAX = 16e3;
  var GUEST_POPOVER_DATA_DEPTH_MAX = 32;
  var GUEST_POPOVER_SIDES = ["left", "right", "top", "bottom"];
  var hasBoundedJsonTree = (value, depth = 0, budget = { remaining: GUEST_POPOVER_DATA_MAX }) => {
    if (--budget.remaining < 0 || depth >= GUEST_POPOVER_DATA_DEPTH_MAX)
      return false;
    if (value === null)
      return true;
    const children = Array.isArray(value) ? value : Object(value) === value ? Object.values(value) : [];
    for (const item of children) {
      if (!hasBoundedJsonTree(item, depth + 1, budget))
        return false;
    }
    return true;
  };
  var isFiniteJson = (value) => {
    if (value === null || value === true || value === false)
      return true;
    if (Array.isArray(value))
      return Object.keys(value).every((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length) && value.every(isFiniteJson);
    if (Object(value) === value) {
      const prototype = Object.getPrototypeOf(value);
      return (prototype === null || prototype === Object.prototype) && Object.values(value).every(isFiniteJson);
    }
    return String(value) === value || Number.isFinite(value);
  };
  var isGuestPopoverRequest = (request) => {
    try {
      if (String(request.id) !== request.id || !GUEST_POPOVER_ID.test(request.id) || !Number.isFinite(request.anchor.x) || Math.abs(request.anchor.x) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.y) || Math.abs(request.anchor.y) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.width) || !Number.isFinite(request.anchor.height) || request.anchor.width <= 0 || request.anchor.height <= 0 || request.anchor.width > GUEST_POPOVER_COORDINATE_MAX || request.anchor.height > GUEST_POPOVER_COORDINATE_MAX || !Number.isInteger(request.width) || request.width < GUEST_POPOVER_WIDTH_MIN || request.width > GUEST_POPOVER_WIDTH_MAX || !Number.isInteger(request.height) || request.height < GUEST_POPOVER_HEIGHT_MIN || request.height > GUEST_POPOVER_HEIGHT_MAX || request.side !== void 0 && !GUEST_POPOVER_SIDES.includes(request.side) || request.focus !== void 0 && request.focus !== true && request.focus !== false || !hasBoundedJsonTree(request.data) || !isFiniteJson(request.data))
        return false;
      return JSON.stringify(request.data).length <= GUEST_POPOVER_DATA_MAX;
    } catch {
      return false;
    }
  };

  // node_modules/@openchamber/sdk/dist/contract.js
  var GUEST_BLOCK_ANSWER_MAX = 2e3;
  var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
  var isStartSessionResult = (value) => Boolean(value && "sessionId" in value);
  var isPromptResult = (value) => Boolean(value && "sent" in value && !("sessionId" in value));
  var GUEST_COMMIT_SHA = /^[0-9a-f]{7,64}$/i;
  var isGuestCommitSha = (value) => GUEST_COMMIT_SHA.test(value);
  var GUEST_TOAST_MAX = 500;
  var GUEST_CLIPBOARD_TEXT_MAX = 32e3;
  var GUEST_COMPOSE_TEXT_MAX = 16e3;
  var GUEST_ATTACH_ID_MAX = 128;
  var GUEST_ATTACH_TITLE_MAX = 200;
  var GUEST_ATTACH_URL_MAX = 2e3;
  var GUEST_ATTACH_TEXT_MAX = 16e3;
  var GUEST_ATTACH_AUTHOR_MAX = 80;
  var GUEST_ATTACH_BRANCH_MAX = 200;
  var GUEST_ATTACH_DATA_MAX = 16e3;
  var GUEST_REQUEST_PATH_MAX = 2e3;
  var GUEST_REQUEST_TIMEOUT_MS = 2e4;
  var GUEST_FILE_PATH_MAX = 1024;
  var GUEST_FILE_CONTENT_MAX = 2e6;
  var GUEST_GENERATE_PROMPT_MAX = 64e3;
  var GUEST_GENERATE_SYSTEM_MAX = 8e3;
  var GUEST_GENERATE_OUTPUT_TOKENS_MAX = 4e3;
  var GUEST_GENERATE_TIMEOUT_MS = 96e4;
  var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
  var GUEST_BADGE_MAX = 999;
  var GUEST_FRAME_HEIGHT_MAX = 1e4;
  var GUEST_RESOLVE_ERROR_MAX = 500;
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
  var isHostRequestErrorCode = (value) => hostRequestErrorCodeSet.has(value);
  var resolveHostRequestErrorCode = (value) => value && isHostRequestErrorCode(value) ? value : "HOST_REJECTED";
  var isJsonValue = (value) => {
    if (value === void 0)
      return false;
    if (value === null || value === true || value === false)
      return true;
    if (String(value) === value)
      return true;
    if (Number(value) === value)
      return Number.isFinite(value);
    if (Array.isArray(value))
      return value.every(isJsonValue);
    if (Object(value) === value)
      return Object.values(value).every(isJsonValue);
    return false;
  };
  var isAttachData = (value) => isJsonValue(value) && JSON.stringify(value).length <= GUEST_ATTACH_DATA_MAX;
  var clampBranch = (value) => value?.trim().slice(0, GUEST_ATTACH_BRANCH_MAX) ?? "";
  var clampAttachRequest = (request) => {
    const id = request.id.trim().slice(0, GUEST_ATTACH_ID_MAX);
    const title = request.title.trim().slice(0, GUEST_ATTACH_TITLE_MAX);
    const url = request.url.trim().slice(0, GUEST_ATTACH_URL_MAX);
    const text = request.text?.trim().slice(0, GUEST_ATTACH_TEXT_MAX);
    const author = request.author?.trim().slice(0, GUEST_ATTACH_AUTHOR_MAX);
    const kind = request.kind === "pull" ? "pull" : "issue";
    const next = {
      providerId: request.providerId.trim(),
      id,
      title: title || id,
      url,
      kind
    };
    if (text) {
      next.text = text;
    }
    if (author) {
      next.author = author;
    }
    if (kind === "pull") {
      const head = clampBranch(request.branches?.head);
      const base = clampBranch(request.branches?.base);
      if (head && base) {
        next.branches = { head, base };
      }
    }
    if (isAttachData(request.data)) {
      next.data = request.data;
    }
    return next;
  };
  var clampStartSessionRequest = (request) => {
    const next = clampAttachRequest(request);
    if (request.projectId)
      next.projectId = request.projectId;
    if (request.navigation)
      next.navigation = request.navigation;
    if (request.worktree) {
      next.worktree = request.worktree;
    }
    return next;
  };
  var clampPromptRequest = (request) => {
    const next = {
      text: request.text.trim().slice(0, GUEST_COMPOSE_TEXT_MAX)
    };
    if (request.send) {
      next.send = true;
    }
    return next;
  };
  var clampBadgeCount = (count) => {
    if (count === null || !Number.isFinite(count))
      return null;
    return Math.min(GUEST_BADGE_MAX, Math.max(0, Math.round(count)));
  };
  var clampFrameHeight = (height) => {
    if (!Number.isFinite(height))
      return 0;
    return Math.min(GUEST_FRAME_HEIGHT_MAX, Math.max(0, Math.ceil(height)));
  };
  var isGuestFilePath = (value) => value.length > 0 && value.length <= GUEST_FILE_PATH_MAX && !value.includes("\0") && !value.includes("\\");
  var isGuestRequestPath = (value) => {
    if (!value.startsWith("/") || value.includes("\0") || value.includes("\\") || value.includes("://")) {
      return false;
    }
    if (value.length > GUEST_REQUEST_PATH_MAX) {
      return false;
    }
    const segments = value.split("/");
    return !segments.some((segment) => segment === "." || segment === "..");
  };
  var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
  var isServiceStatusResult = (value) => Boolean(value && "status" in value && serviceStatusSet.has(String(value.status)) && !("body" in value));
  var isGuestRequestResult = (value) => Boolean(value && "status" in value && "body" in value && Number.isInteger(value.status));
  var isFileReadResult = (value) => Boolean(value && "content" in value && String(value.content) === value.content);
  var isFileWriteResult = (value) => Boolean(value && "written" in value && value.written === true);
  var isFileListResult = (value) => Boolean(value && "entries" in value && Array.isArray(value.entries));
  var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
  var isFileStatResult = (value) => Boolean(value && "kind" in value && "size" in value && fileStatKindSet.has(String(value.kind)) && Number.isFinite(value.size));
  var isGenerateResult = (value) => Boolean(value && "text" in value && String(value.text) === value.text && !("status" in value));
  var HOST_PUSH_TYPES = /* @__PURE__ */ new Set([
    "workspace",
    "shells",
    "ready",
    "directory",
    "session",
    "connection",
    "settings",
    "session-lifecycle",
    "item",
    "resolve",
    "action",
    "service-event",
    "status-control-event",
    "popover-closed",
    "file-open",
    "file-snapshot",
    "file-saved",
    "generate-late",
    "microphone-audio",
    "microphone-ended"
  ]);
  var asWireRecord = (data) => Object(data) === data ? data : null;
  var isNonEmptyString = (value) => String(value) === value && value.length > 0;
  var readResultMessage = (wire) => {
    if (!isNonEmptyString(wire.id))
      return null;
    if (wire.ok === true) {
      const message = {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: true
      };
      if (Object(wire.payload) === wire.payload) {
        message.payload = wire.payload;
      }
      return message;
    }
    if (wire.ok === false && isNonEmptyString(wire.error)) {
      return {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: false,
        error: wire.error,
        code: resolveHostRequestErrorCode(isNonEmptyString(wire.code) ? wire.code : void 0)
      };
    }
    return null;
  };
  var readHostMessage = (data) => {
    const wire = asWireRecord(data);
    if (!wire || wire.channel !== OPENCHAMBER_SDK_CHANNEL || wire.v !== OPENCHAMBER_SDK_API_VERSION)
      return null;
    if (wire.type === "result")
      return readResultMessage(wire);
    if (!HOST_PUSH_TYPES.has(String(wire.type)) || Object(wire.payload) !== wire.payload)
      return null;
    return wire;
  };

  // node_modules/@openchamber/sdk/dist/host.js
  var isKeyEvent = (event) => "key" in event && "metaKey" in event && "ctrlKey" in event;
  var isSaveShortcut = (event) => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s";
  var HostRequestError = class extends Error {
    code;
    constructor(code, message) {
      super(message);
      this.name = "HostRequestError";
      this.code = code;
    }
  };
  var rejectBadPath = () => Promise.reject(new HostRequestError("BAD_PATH", 'Request path must start with "/" and stay on the declared origin.'));
  var rejectBadFilePath = () => Promise.reject(new HostRequestError("BAD_PATH", `File path must be 1 to ${GUEST_FILE_PATH_MAX} characters without NUL or backslash.`));
  var deviceStorageScope = (options) => {
    if (options === void 0)
      return void 0;
    if (Object(options) !== options || Array.isArray(options) || options.scope !== void 0 && options.scope !== "instance" && options.scope !== "device") {
      throw new HostRequestError("HOST_REJECTED", 'Storage scope must be "instance" or "device".');
    }
    return options.scope === "device" ? "device" : void 0;
  };
  var nextId = (n) => {
    n.value += 1;
    return `oc-${n.value}`;
  };
  var connectHost = (options = {}) => {
    const target = options.target ?? ("window" in globalThis ? window : null);
    if (!target) {
      throw new HostRequestError("HOST_UNAVAILABLE", "No window. connectHost runs in a browser frame.");
    }
    const acceptSource = options.acceptSource ?? ((source) => source === target.parent);
    const requestTimeoutMs = options.requestTimeoutMs ?? GUEST_REQUEST_TIMEOUT_MS;
    const readyListeners = /* @__PURE__ */ new Set();
    const directoryListeners = /* @__PURE__ */ new Set();
    const sessionListeners = /* @__PURE__ */ new Set();
    const lifecycleListeners = /* @__PURE__ */ new Set();
    const connectionListeners = /* @__PURE__ */ new Set();
    const settingsListeners = /* @__PURE__ */ new Set();
    const itemListeners = /* @__PURE__ */ new Set();
    const blockListeners = /* @__PURE__ */ new Set();
    const serviceEventListeners = /* @__PURE__ */ new Set();
    const statusControlListeners = /* @__PURE__ */ new Set();
    const popoverClosedListeners = /* @__PURE__ */ new Set();
    const lateGenerateListeners = /* @__PURE__ */ new Set();
    const unclaimedLateGenerate = [];
    let resolveHandler = null;
    let actionHandler = null;
    const fileOpenListeners = /* @__PURE__ */ new Set();
    const fileSavedListeners = /* @__PURE__ */ new Set();
    let fileSnapshotHandler = null;
    let lastFile = null;
    let saveShortcutInstalled = false;
    const pending = /* @__PURE__ */ new Map();
    const workspaceListeners = /* @__PURE__ */ new Map();
    const shellsListeners = /* @__PURE__ */ new Map();
    let disposed = false;
    const ids = { value: 0 };
    let lastReady = null;
    let lastLifecycle = null;
    let popoverPointerActive = false;
    let popoverFocusActive = false;
    let popoverActivityReported = null;
    let microphone = null;
    const lifecycleFromSession = (session) => {
      if (!session)
        return null;
      return {
        sessionId: session.id,
        phase: session.busy ? "started" : "completed"
      };
    };
    const post = (message) => {
      target.parent.postMessage(message, "*");
    };
    const listenForLateGenerate = () => {
      if (disposed || target.parent === target || lateGenerateListeners.size === 0 || lastReady?.features?.lateGenerateResults !== true)
        return;
      post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "generate-late-listen" });
    };
    const emit = (listeners, value) => {
      for (const listener of listeners) {
        try {
          listener(value);
        } catch (error) {
          console.error(error);
        }
      }
    };
    const onMessage = (event) => {
      if (!(event instanceof MessageEvent))
        return;
      if (!acceptSource(event.source))
        return;
      const message = readHostMessage(event.data);
      if (!message)
        return;
      if (message.type === "workspace") {
        const listener = workspaceListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "shells") {
        const listener = shellsListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "microphone-audio") {
        microphone?.queue.push(message.payload.samples);
        return;
      }
      if (message.type === "microphone-ended") {
        const open = microphone;
        if (!open)
          return;
        microphone = null;
        open.release();
        emit(open.endedListeners, message.payload.reason);
        return;
      }
      if (message.type === "ready") {
        lastReady = message.payload;
        lastLifecycle = lifecycleFromSession(message.payload.session);
        emit(readyListeners, message.payload);
        emit(directoryListeners, message.payload.directory);
        emit(sessionListeners, message.payload.session);
        if (lastLifecycle) {
          emit(lifecycleListeners, lastLifecycle);
        }
        emit(connectionListeners, message.payload.connection);
        emit(settingsListeners, message.payload.settings);
        emit(itemListeners, message.payload.item);
        if (message.payload.block)
          emit(blockListeners, message.payload.block);
        listenForLateGenerate();
        return;
      }
      if (message.type === "service-event") {
        emit(serviceEventListeners, message.payload);
        return;
      }
      if (message.type === "generate-late") {
        if (lateGenerateListeners.size === 0)
          unclaimedLateGenerate.push(message.payload);
        else
          emit(lateGenerateListeners, message.payload);
        return;
      }
      if (message.type === "directory") {
        if (lastReady) {
          lastReady = { ...lastReady, directory: message.payload.directory };
        }
        emit(directoryListeners, message.payload.directory);
        return;
      }
      if (message.type === "session") {
        if (lastReady) {
          lastReady = { ...lastReady, session: message.payload.session };
        }
        if (!message.payload.session) {
          lastLifecycle = null;
        } else if (lastLifecycle?.sessionId !== message.payload.session.id) {
          lastLifecycle = lifecycleFromSession(message.payload.session);
        }
        emit(sessionListeners, message.payload.session);
        return;
      }
      if (message.type === "session-lifecycle") {
        lastLifecycle = message.payload;
        emit(lifecycleListeners, message.payload);
        return;
      }
      if (message.type === "connection") {
        if (lastReady) {
          lastReady = { ...lastReady, connection: message.payload.connection };
        }
        emit(connectionListeners, message.payload.connection);
        return;
      }
      if (message.type === "settings") {
        if (lastReady) {
          lastReady = { ...lastReady, settings: message.payload.settings };
        }
        emit(settingsListeners, message.payload.settings);
        return;
      }
      if (message.type === "item") {
        if (lastReady) {
          lastReady = { ...lastReady, item: message.payload.item };
        }
        emit(itemListeners, message.payload.item);
        return;
      }
      if (message.type === "status-control-event") {
        emit(statusControlListeners, message.payload);
        return;
      }
      if (message.type === "popover-closed") {
        emit(popoverClosedListeners, message.payload);
        return;
      }
      if (message.type === "action") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "action-result",
              id: message.id,
              payload
            });
        };
        const handler = actionHandler;
        if (!handler) {
          answer({ ok: false, error: "This extension does not handle background actions." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then(() => answer({ ok: true }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ ok: false, error: (text || "Action failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      if (message.type === "file-open") {
        const next = message.payload;
        if (lastFile && sameFileEditorDocument(lastFile, next))
          return;
        lastFile = next;
        emit(fileOpenListeners, message.payload);
        return;
      }
      if (message.type === "file-saved") {
        emit(fileSavedListeners, message.payload.version);
        return;
      }
      if (message.type === "file-snapshot") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "file-snapshot-result",
              id: message.id,
              payload
            });
        };
        const fail = (text) => answer({ error: (text.trim() || "Could not read the edited file.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        const handler = fileSnapshotHandler;
        if (!handler) {
          fail("This extension does not edit files.");
          return;
        }
        Promise.resolve().then(() => handler(message.payload.purpose)).then((snapshot) => {
          if (fileEditorPayloadSize(snapshot) > GUEST_FILE_EDITOR_CONTENT_MAX) {
            fail(`The file is over ${GUEST_FILE_EDITOR_CONTENT_MAX} ${"bytes" in snapshot ? "bytes" : "characters"}.`);
            return;
          }
          if (snapshot.version.length > GUEST_FILE_EDITOR_VERSION_MAX) {
            fail(`The snapshot version is over ${GUEST_FILE_EDITOR_VERSION_MAX} characters.`);
            return;
          }
          answer({ snapshot: "bytes" in snapshot ? { bytes: snapshot.bytes, version: snapshot.version } : { content: snapshot.content, version: snapshot.version } });
        }, (error) => fail(error instanceof Error ? error.message : String(error)));
        return;
      }
      if (message.type === "resolve") {
        const answer = (payload) => {
          post({
            channel: OPENCHAMBER_SDK_CHANNEL,
            v: OPENCHAMBER_SDK_API_VERSION,
            type: "resolve-result",
            id: message.id,
            payload
          });
        };
        const handler = resolveHandler;
        if (!handler) {
          answer({ error: "This extension does not resolve commands." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then((item) => answer({ item: item ? clampAttachRequest(item) : null }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ error: (text || "Command failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      const waiter = pending.get(message.id);
      if (!waiter)
        return;
      clearTimeout(waiter.timer);
      pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.payload);
        return;
      }
      waiter.reject(new HostRequestError(message.code, message.error));
    };
    target.addEventListener("message", onMessage);
    post({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: "hello"
    });
    const send = (message, timeoutMs = requestTimeoutMs) => {
      if (disposed || target.parent === target) {
        return Promise.reject(new HostRequestError("HOST_UNAVAILABLE", "No host frame. This page is not in an iframe."));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(message.id);
          reject(new HostRequestError("HOST_TIMEOUT", "Host did not answer in time."));
        }, timeoutMs);
        pending.set(message.id, { resolve, reject, timer });
        post(message);
      });
    };
    const request = (message) => send(message).then(() => void 0);
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const notify = (message) => {
      if (!disposed && target.parent !== target)
        post(message);
    };
    const requestFileSave = () => notify({ ...envelope, type: "file-save" });
    const postMicrophoneClose = () => {
      if (!disposed && target.parent !== target)
        post({ ...envelope, type: "microphone-close", id: nextId(ids) });
    };
    const openMicrophone = async () => {
      if (microphone)
        throw new HostRequestError("HOST_REJECTED", "The microphone is already open in this frame.");
      if (lastReady?.features?.microphone !== true) {
        throw new HostRequestError("UNSUPPORTED", "This OpenChamber cannot share the microphone with extensions.");
      }
      const AudioContextCtor = globalThis.AudioContext;
      if (typeof AudioContextCtor !== "function")
        throw new HostRequestError("UNSUPPORTED", "This frame has no Web Audio.");
      const context = new AudioContextCtor();
      if (context.sampleRate < GUEST_MICROPHONE_SAMPLE_RATE_MIN || context.sampleRate > GUEST_MICROPHONE_SAMPLE_RATE_MAX) {
        void context.close().catch(() => void 0);
        throw new HostRequestError("UNSUPPORTED", `Audio at ${context.sampleRate} Hz is not supported.`);
      }
      const resumed = context.state === "suspended" ? context.resume().catch(() => void 0) : void 0;
      const queue = createSampleQueue(Math.round(context.sampleRate / 4));
      const processor = context.createScriptProcessor(1024, 1, 1);
      processor.onaudioprocess = (event) => queue.pull(event.outputBuffer.getChannelData(0));
      const destination = context.createMediaStreamDestination();
      processor.connect(destination);
      const endedListeners = /* @__PURE__ */ new Set();
      const open = {
        queue,
        endedListeners,
        release: () => {
          processor.onaudioprocess = null;
          processor.disconnect();
          queue.clear();
          for (const track of destination.stream.getTracks())
            track.stop();
          void context.close().catch(() => void 0);
        }
      };
      microphone = open;
      try {
        const result = await send({ ...envelope, type: "microphone-open", id: nextId(ids), payload: { sampleRate: context.sampleRate } }, GUEST_MICROPHONE_OPEN_TIMEOUT_MS);
        if (!result || !("opened" in result) || result.opened !== true) {
          throw new HostRequestError("HOST_REJECTED", "Host did not open the microphone.");
        }
        await resumed;
        if (microphone !== open)
          throw new HostRequestError("DISCONNECTED", "The microphone closed while it was opening.");
      } catch (error) {
        if (microphone === open)
          microphone = null;
        open.release();
        postMicrophoneClose();
        throw error;
      }
      return {
        stream: destination.stream,
        close: () => {
          if (microphone !== open)
            return;
          microphone = null;
          open.release();
          postMicrophoneClose();
        },
        onEnded: (listener) => {
          endedListeners.add(listener);
          return () => {
            endedListeners.delete(listener);
          };
        }
      };
    };
    const onSaveShortcut = (event) => {
      if (!isKeyEvent(event) || !isSaveShortcut(event))
        return;
      event.preventDefault();
      requestFileSave();
    };
    const onPopoverEscape = (event) => {
      if (!isKeyEvent(event) || event.key !== "Escape" || lastReady?.surface !== "popover" || !lastReady.popover)
        return;
      event.preventDefault();
      void closePopover(lastReady.popover.id, "escape").catch(() => void 0);
    };
    const reportPopoverActivity = () => {
      const popover = lastReady?.surface === "popover" ? lastReady.popover : void 0;
      if (!popover)
        return;
      const active2 = popoverPointerActive || popoverFocusActive;
      if (popoverActivityReported === active2)
        return;
      popoverActivityReported = active2;
      void setPopoverAnchorActive(popover.id, active2).catch(() => void 0);
    };
    const onPopoverPointerOver = () => {
      if (lastReady?.surface !== "popover" || popoverPointerActive)
        return;
      popoverPointerActive = true;
      reportPopoverActivity();
    };
    const onPopoverPointerOut = (event) => {
      if (lastReady?.surface !== "popover" || event.relatedTarget !== null || !popoverPointerActive)
        return;
      popoverPointerActive = false;
      reportPopoverActivity();
    };
    const onPopoverFocus = () => {
      if (lastReady?.surface !== "popover" || popoverFocusActive)
        return;
      popoverFocusActive = true;
      reportPopoverActivity();
    };
    const onPopoverBlur = () => {
      if (lastReady?.surface !== "popover" || !popoverFocusActive)
        return;
      popoverFocusActive = false;
      reportPopoverActivity();
    };
    const requireIdentity = (value, maximum = 1024) => {
      if (!value.trim() || value.length > maximum)
        throw new HostRequestError("HOST_REJECTED", `Identity must contain 1 to ${maximum} characters.`);
    };
    const readWorkspace = async (query) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const result = await send({ ...envelope, type: "workspace-read", id: nextId(ids), payload: query });
      if (!result || !("kind" in result) || !("state" in result) || result.kind !== query.kind) {
        throw new HostRequestError("HOST_REJECTED", "Host did not return workspace data.");
      }
      return result;
    };
    const subscribeWorkspace = async (query, listener) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const subscriptionId = nextId(ids);
      workspaceListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "workspace-subscribe", id: nextId(ids), payload: { subscriptionId, query } });
      } catch (error) {
        workspaceListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!workspaceListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const subscribeShells = async (scope, listener) => {
      if (scope.kind === "session")
        requireIdentity(scope.sessionId);
      if (scope.kind === "project")
        requireIdentity(scope.projectId);
      const subscriptionId = nextId(ids);
      shellsListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "shells-subscribe", id: nextId(ids), payload: { subscriptionId, scope } });
      } catch (error) {
        shellsListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!shellsListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const storage = async (payload) => {
      if ("key" in payload && (payload.key.length === 0 || payload.key.length > GUEST_STORAGE_KEY_MAX)) {
        throw new HostRequestError("HOST_REJECTED", "Storage key must contain 1 to 128 characters.");
      }
      if (payload.op === "set" && !isJsonValue(payload.value)) {
        throw new HostRequestError("HOST_REJECTED", "Storage values must be JSON.");
      }
      if (payload.op === "set" && new TextEncoder().encode(JSON.stringify(payload.value)).length > GUEST_STORAGE_VALUE_BYTES) {
        throw new HostRequestError("HOST_REJECTED", "Storage value exceeds 64 KiB.");
      }
      if (payload.scope === "device" && lastReady?.features?.deviceStorage !== true) {
        throw new HostRequestError("UNSUPPORTED", "This host does not support device storage.");
      }
      const result = await send({ ...envelope, type: "storage", id: nextId(ids), payload });
      if (!result || !("storage" in result) || result.op !== payload.op)
        throw new HostRequestError("HOST_REJECTED", "Host did not return storage data.");
      return result;
    };
    const closePopover = (id, reason) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-close", id: nextId(ids), payload: reason ? { id, reason } : { id } });
    const setPopoverAnchorActive = (id, active2) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-anchor", id: nextId(ids), payload: { id, active: active2 } });
    target.addEventListener("keydown", onPopoverEscape, true);
    target.addEventListener("pointerover", onPopoverPointerOver);
    target.addEventListener("pointermove", onPopoverPointerOver);
    target.addEventListener("pointerout", onPopoverPointerOut);
    target.addEventListener("focus", onPopoverFocus);
    target.addEventListener("blur", onPopoverBlur);
    return {
      onAction: (handler) => {
        actionHandler = handler;
        return () => {
          if (actionHandler === handler)
            actionHandler = null;
        };
      },
      listProjects: async () => {
        const result = await readWorkspace({ kind: "projects" });
        if (result.kind !== "projects")
          throw new HostRequestError("HOST_REJECTED", "Expected projects.");
        return result;
      },
      listWorktrees: async (projectId) => {
        const result = await readWorkspace({ kind: "worktrees", projectId });
        if (result.kind !== "worktrees")
          throw new HostRequestError("HOST_REJECTED", "Expected worktrees.");
        return result;
      },
      listSessions: async (projectId) => {
        const result = await readWorkspace({ kind: "sessions", projectId });
        if (result.kind !== "sessions")
          throw new HostRequestError("HOST_REJECTED", "Expected sessions.");
        return result;
      },
      onProjects: (listener) => subscribeWorkspace({ kind: "projects" }, (snapshot) => {
        if (snapshot.kind === "projects")
          listener(snapshot);
      }),
      onWorktrees: (projectId, listener) => subscribeWorkspace({ kind: "worktrees", projectId }, (snapshot) => {
        if (snapshot.kind === "worktrees")
          listener(snapshot);
      }),
      onSessions: (projectId, listener) => subscribeWorkspace({ kind: "sessions", projectId }, (snapshot) => {
        if (snapshot.kind === "sessions")
          listener(snapshot);
      }),
      onRunningShells: (scope, listener) => subscribeShells(scope, listener),
      readShellOutput: async (shellId, options2) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const cursor = options2?.cursor;
        if (cursor !== void 0 && (!Number.isInteger(cursor) || cursor < 0)) {
          throw new HostRequestError("HOST_REJECTED", "Shell output cursor must be a non-negative integer.");
        }
        const tailBytes = options2?.tailBytes;
        if (tailBytes !== void 0 && (!Number.isInteger(tailBytes) || tailBytes < 1 || tailBytes > GUEST_SHELL_OUTPUT_TAIL_MAX)) {
          throw new HostRequestError("HOST_REJECTED", `Shell output tailBytes must be an integer between 1 and ${GUEST_SHELL_OUTPUT_TAIL_MAX}.`);
        }
        const result = await send({ ...envelope, type: "shell-output", id: nextId(ids), payload: { shellId, cursor, tailBytes } });
        const output = result;
        if (!output || typeof output.output !== "string" || !Number.isFinite(output.cursor)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return shell output.");
        }
        return output;
      },
      stopShell: async (shellId) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const result = await send({ ...envelope, type: "shell-stop", id: nextId(ids), payload: { shellId } });
        if (result?.stopped !== true)
          throw new HostRequestError("HOST_REJECTED", "Host did not stop the shell.");
        return { stopped: true };
      },
      openSession: async (sessionId) => {
        requireIdentity(sessionId);
        await request({ ...envelope, type: "open-session", id: nextId(ids), payload: { sessionId } });
      },
      storage: {
        get: async (key, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "get", key };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          return result.op === "get" && result.found ? result.value : void 0;
        },
        set: async (key, value, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "set", key, value };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        delete: async (key, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "delete", key };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        keys: async (options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "keys" };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          if (result.op !== "keys")
            throw new HostRequestError("HOST_REJECTED", "Expected storage keys.");
          return result.keys;
        }
      },
      onReady: (listener) => {
        readyListeners.add(listener);
        if (lastReady)
          listener(lastReady);
        return () => {
          readyListeners.delete(listener);
        };
      },
      onDirectory: (listener) => {
        directoryListeners.add(listener);
        if (lastReady)
          listener(lastReady.directory);
        return () => {
          directoryListeners.delete(listener);
        };
      },
      onSession: (listener) => {
        sessionListeners.add(listener);
        if (lastReady)
          listener(lastReady.session);
        return () => {
          sessionListeners.delete(listener);
        };
      },
      onSessionLifecycle: (listener) => {
        lifecycleListeners.add(listener);
        if (lastLifecycle)
          listener(lastLifecycle);
        return () => {
          lifecycleListeners.delete(listener);
        };
      },
      onConnection: (listener) => {
        connectionListeners.add(listener);
        if (lastReady)
          listener(lastReady.connection);
        return () => {
          connectionListeners.delete(listener);
        };
      },
      onSettings: (listener) => {
        settingsListeners.add(listener);
        if (lastReady)
          listener(lastReady.settings);
        return () => {
          settingsListeners.delete(listener);
        };
      },
      onItem: (listener) => {
        itemListeners.add(listener);
        if (lastReady)
          listener(lastReady.item);
        return () => {
          itemListeners.delete(listener);
        };
      },
      onBlock: (listener) => {
        blockListeners.add(listener);
        if (lastReady?.block)
          listener(lastReady.block);
        return () => {
          blockListeners.delete(listener);
        };
      },
      onServiceEvent: (listener) => {
        serviceEventListeners.add(listener);
        return () => {
          serviceEventListeners.delete(listener);
        };
      },
      onStatusControl: (listener) => {
        statusControlListeners.add(listener);
        return () => {
          statusControlListeners.delete(listener);
        };
      },
      onPopoverClosed: (listener) => {
        popoverClosedListeners.add(listener);
        return () => {
          popoverClosedListeners.delete(listener);
        };
      },
      setStatusControls: (controls) => {
        if (lastReady?.features?.statusControls !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support status controls."));
        }
        if (!isGuestStatusControls(controls)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Status controls must have unique bounded ids and valid selected options."));
        }
        return request({ ...envelope, type: "status-controls", id: nextId(ids), payload: { controls } });
      },
      openPopover: (payload) => {
        if (lastReady?.features?.popovers !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers."));
        }
        if (!isGuestPopoverRequest(payload)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Popover requests need bounded geometry and JSON data."));
        }
        return request({ ...envelope, type: "popover-open", id: nextId(ids), payload });
      },
      closePopover,
      setPopoverAnchorActive,
      onResolve: (handler) => {
        resolveHandler = handler;
        return () => {
          if (resolveHandler === handler)
            resolveHandler = null;
        };
      },
      toast: (payload) => {
        const message = payload.message.trim();
        if (!message || message.length > GUEST_TOAST_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast message must contain 1 to ${GUEST_TOAST_MAX} characters.`));
        }
        if (payload.copy && payload.copy !== true && (!payload.copy.text.length || payload.copy.text.length > GUEST_CLIPBOARD_TEXT_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast copy text must contain 1 to ${GUEST_CLIPBOARD_TEXT_MAX} characters.`));
        }
        return request({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "toast",
          id: nextId(ids),
          payload: { ...payload, message }
        });
      },
      openUrl: (url) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-url",
        id: nextId(ids),
        payload: { url }
      }),
      openCommit: (sha) => isGuestCommitSha(sha) ? request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-commit",
        id: nextId(ids),
        payload: { sha }
      }) : Promise.reject(new HostRequestError("HOST_REJECTED", "Commit id must be 7 to 64 hex characters.")),
      answerBlock: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "block-answer",
        id: nextId(ids),
        payload: { text: text.trim().slice(0, GUEST_BLOCK_ANSWER_MAX) }
      }),
      openSurface: (surfaceId) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-surface",
        id: nextId(ids),
        payload: { surfaceId }
      }),
      writeClipboard: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "clipboard-write",
        id: nextId(ids),
        payload: { text }
      }),
      compose: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "compose",
        id: nextId(ids),
        payload
      }),
      attach: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "attach",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      startSession: async (payload) => {
        if (payload.projectId !== void 0)
          requireIdentity(payload.projectId);
        const worktree = payload.worktree;
        if (worktree && worktree !== true) {
          if (worktree.kind === "existing")
            requireIdentity(worktree.directory);
          else {
            if (worktree.name !== void 0)
              requireIdentity(worktree.name, 200);
            if (worktree.baseBranch !== void 0)
              requireIdentity(worktree.baseBranch, 200);
          }
        }
        const result = await send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "start-session",
          id: nextId(ids),
          payload: clampStartSessionRequest(payload)
        }, options.requestTimeoutMs ?? 18e4);
        if (!isStartSessionResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a session.");
        }
        return result;
      },
      prompt: (payload) => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "prompt",
        id: nextId(ids),
        payload: clampPromptRequest(payload)
      }).then((result) => {
        if (!isPromptResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a prompt result.");
        }
        return result;
      }),
      sessionLink: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "session-link",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      close: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "close",
        id: nextId(ids)
      }),
      oauthStart: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-start",
        id: nextId(ids)
      }),
      oauthDisconnect: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-disconnect",
        id: nextId(ids)
      }),
      request: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host request result was empty.");
        }
        return result;
      }),
      serviceRequest: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host service request result was empty.");
        }
        return result;
      }),
      serviceStatus: () => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-status",
        id: nextId(ids)
      }).then((result) => {
        if (!isServiceStatusResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return service status.");
        }
        return result;
      }),
      readFile: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-read",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileReadResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file content.");
        }
        return result;
      }),
      writeFile: (path, content) => {
        if (!isGuestFilePath(path)) {
          return rejectBadFilePath();
        }
        if (content.length > GUEST_FILE_CONTENT_MAX) {
          return Promise.reject(new HostRequestError("FILE_TOO_LARGE", `Content is over ${GUEST_FILE_CONTENT_MAX} characters.`));
        }
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "file-write",
          id: nextId(ids),
          payload: { path, content }
        }).then((result) => {
          if (!isFileWriteResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not confirm the write.");
          }
          return result;
        });
      },
      listDir: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-list",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileListResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return directory entries.");
        }
        return result;
      }),
      stat: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-stat",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileStatResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file status.");
        }
        return result;
      }),
      generate: (input) => {
        const prompt = input.prompt.trim();
        const system = input.system?.trim();
        if (prompt.length === 0 || prompt.length > GUEST_GENERATE_PROMPT_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Prompt must be 1 to ${GUEST_GENERATE_PROMPT_MAX} characters.`));
        }
        if (system !== void 0 && (system.length === 0 || system.length > GUEST_GENERATE_SYSTEM_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `System prompt must be 1 to ${GUEST_GENERATE_SYSTEM_MAX} characters.`));
        }
        const maxOutputTokens = input.maxOutputTokens === void 0 ? void 0 : Math.min(GUEST_GENERATE_OUTPUT_TOKENS_MAX, Math.max(1, Math.floor(input.maxOutputTokens)));
        if (maxOutputTokens !== void 0 && !Number.isFinite(maxOutputTokens)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "maxOutputTokens must be a number."));
        }
        const payload = { prompt };
        if (system !== void 0)
          payload.system = system;
        if (maxOutputTokens !== void 0)
          payload.maxOutputTokens = maxOutputTokens;
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "generate",
          id: nextId(ids),
          payload
        }, options.requestTimeoutMs ?? GUEST_GENERATE_TIMEOUT_MS).then((result) => {
          if (!isGenerateResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not return generated text.");
          }
          return result;
        });
      },
      onLateGenerateResult: (listener) => {
        lateGenerateListeners.add(listener);
        for (const result of unclaimedLateGenerate.splice(0))
          emit([listener], result);
        listenForLateGenerate();
        return () => {
          lateGenerateListeners.delete(listener);
        };
      },
      openMicrophone,
      setBadge: (count) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "badge",
        id: nextId(ids),
        payload: { count: clampBadgeCount(count) }
      }),
      setHeight: (height) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "resize",
        id: nextId(ids),
        payload: { height: clampFrameHeight(height) }
      }),
      onFileOpen: (listener) => {
        fileOpenListeners.add(listener);
        if (!saveShortcutInstalled) {
          saveShortcutInstalled = true;
          target.addEventListener("keydown", onSaveShortcut, true);
        }
        if (lastFile)
          listener(lastFile);
        return () => {
          fileOpenListeners.delete(listener);
        };
      },
      onFileSnapshot: (handler) => {
        fileSnapshotHandler = handler;
        return () => {
          if (fileSnapshotHandler === handler)
            fileSnapshotHandler = null;
        };
      },
      onFileSaved: (listener) => {
        fileSavedListeners.add(listener);
        return () => {
          fileSavedListeners.delete(listener);
        };
      },
      reportFileChange: (change) => notify({ ...envelope, type: "file-change", payload: { dirty: change.dirty, edited: change.edited } }),
      requestFileSave,
      reportFileUnsupported: () => notify({ ...envelope, type: "file-unsupported" }),
      dispose: () => {
        for (const subscriptionId of workspaceListeners.keys()) {
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        workspaceListeners.clear();
        for (const subscriptionId of shellsListeners.keys()) {
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        shellsListeners.clear();
        if (microphone) {
          postMicrophoneClose();
          microphone.release();
          microphone = null;
        }
        disposed = true;
        resolveHandler = null;
        actionHandler = null;
        fileSnapshotHandler = null;
        fileOpenListeners.clear();
        fileSavedListeners.clear();
        if (saveShortcutInstalled)
          target.removeEventListener("keydown", onSaveShortcut, true);
        target.removeEventListener("message", onMessage);
        target.removeEventListener("keydown", onPopoverEscape, true);
        target.removeEventListener("pointerover", onPopoverPointerOver);
        target.removeEventListener("pointermove", onPopoverPointerOver);
        target.removeEventListener("pointerout", onPopoverPointerOut);
        target.removeEventListener("focus", onPopoverFocus);
        target.removeEventListener("blur", onPopoverBlur);
        for (const waiter of pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(new HostRequestError("HOST_UNAVAILABLE", "Host client was disposed."));
        }
        pending.clear();
        readyListeners.clear();
        directoryListeners.clear();
        sessionListeners.clear();
        lifecycleListeners.clear();
        connectionListeners.clear();
        settingsListeners.clear();
        itemListeners.clear();
        blockListeners.clear();
        serviceEventListeners.clear();
        statusControlListeners.clear();
        popoverClosedListeners.clear();
        lateGenerateListeners.clear();
        unclaimedLateGenerate.length = 0;
      }
    };
  };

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

  // node_modules/@openchamber/sdk/dist/ui/theme.js
  var TOKEN_VARS = [
    ["--oc-bg", "background"],
    ["--oc-elevated", "elevated"],
    ["--oc-fg", "foreground"],
    ["--oc-muted", "muted"],
    ["--oc-subtle", "subtle"],
    ["--oc-border", "border"],
    ["--oc-hover", "hover"],
    ["--oc-selection", "selection"],
    ["--oc-focus", "focus"],
    ["--oc-primary", "primary"],
    ["--oc-muted-surface", "mutedSurface"],
    ["--oc-elevated-fg", "elevatedForeground"],
    ["--oc-active", "active"],
    ["--oc-selection-fg", "selectionForeground"],
    ["--oc-primary-fg", "primaryForeground"],
    ["--oc-primary-text", "primaryText"],
    ["--oc-success-text", "successText"],
    ["--oc-warning-text", "warningText"],
    ["--oc-error-text", "errorText"],
    ["--oc-info-text", "infoText"],
    ["--oc-success", "success"],
    ["--oc-warning", "warning"],
    ["--oc-error", "error"],
    ["--oc-info", "info"],
    ["--oc-font", "font"],
    ["--oc-mono", "mono"],
    ["--oc-radius", "radius"],
    ["--surface-background", "background"],
    ["--surface-elevated", "elevated"],
    ["--surface-foreground", "foreground"],
    ["--surface-muted-foreground", "muted"],
    ["--surface-subtle", "subtle"],
    ["--interactive-border", "border"],
    ["--interactive-hover", "hover"],
    ["--interactive-selection", "selection"],
    ["--interactive-focus-ring", "focus"],
    ["--primary", "primary"],
    ["--surface-muted", "mutedSurface"],
    ["--surface-elevated-foreground", "elevatedForeground"],
    ["--interactive-active", "active"],
    ["--interactive-selection-foreground", "selectionForeground"],
    ["--primary-foreground", "primaryForeground"],
    ["--primary-text", "primaryText"],
    ["--success-text", "successText"],
    ["--warning-text", "warningText"],
    ["--error-text", "errorText"],
    ["--info-text", "infoText"],
    ["--status-success", "success"],
    ["--status-warning", "warning"],
    ["--status-error", "error"],
    ["--status-info", "info"],
    ["--font-sans", "font"],
    ["--font-mono", "mono"],
    ["--radius", "radius"]
  ];
  var SYNTAX_TOKEN_VARS = [
    ["--oc-syntax-keyword", "--syntax-keyword", "syntaxKeyword"],
    ["--oc-syntax-string", "--syntax-string", "syntaxString"],
    ["--oc-syntax-number", "--syntax-number", "syntaxNumber"],
    ["--oc-syntax-function", "--syntax-function", "syntaxFunction"],
    ["--oc-syntax-type", "--syntax-type", "syntaxType"],
    ["--oc-syntax-comment", "--syntax-comment", "syntaxComment"],
    ["--oc-syntax-variable", "--syntax-variable", "syntaxVariable"],
    ["--oc-syntax-operator", "--syntax-operator", "syntaxOperator"]
  ];
  var applyHostTheme = (theme, root) => {
    root.style.colorScheme = theme.mode;
    for (const [name, key] of TOKEN_VARS) {
      root.style.setProperty(name, theme.tokens[key]);
    }
    for (const [alias, hostName, key] of SYNTAX_TOKEN_VARS) {
      const value = theme.tokens[key] ?? "";
      root.style.setProperty(alias, value);
      root.style.setProperty(hostName, value);
    }
    root.style.setProperty("font-family", theme.tokens.font);
    root.style.setProperty("font-size", theme.tokens.fontSize ?? "0.875rem");
    root.style.setProperty("line-height", "1.45");
    root.style.setProperty("color", theme.tokens.foreground);
  };
  var applyHostReady = (ctx, root) => {
    applyHostTheme(ctx.theme, root);
    if (root.dataset) {
      root.dataset.ocSurface = ctx.surface;
      root.dataset.ocTheme = ctx.theme.mode;
    }
  };

  // node_modules/@openchamber/sdk/dist/ui/style.js
  var OC_ALIAS = {
    "surface-background": "bg",
    "surface-elevated": "elevated",
    "surface-elevated-foreground": "elevated-fg",
    "surface-foreground": "fg",
    "surface-muted-foreground": "muted",
    "surface-muted": "muted-surface",
    "surface-subtle": "subtle",
    "interactive-border": "border",
    "interactive-hover": "hover",
    "interactive-active": "active",
    "interactive-selection": "selection",
    "interactive-selection-foreground": "selection-fg",
    "interactive-focus-ring": "focus",
    "primary": "primary",
    "primary-foreground": "primary-fg",
    "primary-text": "primary-text",
    "success-text": "success-text",
    "warning-text": "warning-text",
    "error-text": "error-text",
    "info-text": "info-text",
    "status-success": "success",
    "status-warning": "warning",
    "status-error": "error",
    "status-info": "info",
    "font-sans": "font",
    "font-mono": "mono",
    "radius": "radius"
  };
  var v = (name, fallback) => `var(--${name}, var(--oc-${OC_ALIAS[name]}, ${fallback}))`;
  var bg = v("surface-background", "transparent");
  var elevated = v("surface-elevated", "transparent");
  var elevatedFg = v("surface-elevated-foreground", "inherit");
  var fg = v("surface-foreground", "inherit");
  var muted = v("surface-muted-foreground", "gray");
  var secondary = v("surface-muted", "transparent");
  var border = v("interactive-border", "currentColor");
  var hover = v("interactive-hover", "transparent");
  var active = v("interactive-active", "transparent");
  var selection = v("interactive-selection", "transparent");
  var selectionFg = v("interactive-selection-foreground", "inherit");
  var primary = v("primary", "currentColor");
  var primaryText = v("primary-text", "inherit");
  var errorText = v("error-text", "inherit");
  var font = v("font-sans", "inherit");
  var mono = v("font-mono", "monospace");
  var radius = v("radius", "9px");
  var controlRadius = `calc(${radius} - 2px)`;
  var smallRadius = `calc(${radius} - 4px)`;
  var mix = (color, pct, base = "transparent") => `color-mix(in srgb, ${color} ${pct}%, ${base})`;
  var focusFill = `background-image: linear-gradient(${hover}, ${hover});`;
  var field = (edge, width = "0.5px") => `box-shadow: inset 0 0 0 ${width} ${edge}, var(--oc-sdk-field-lift);`;
  var raised = "border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);";
  var litButton = "box-shadow: var(--oc-sdk-lit);";
  var darkLift = `inset 0 0.5px 0 0 ${mix(fg, 8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`;
  var THEME_VARS = `
:root {
  --oc-sdk-edge: ${mix(fg, 16)};
  --oc-sdk-field-bg: ${elevated};
  --oc-sdk-raised-bg: ${bg};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${mix(fg, 14)};
  --oc-sdk-field-bg: ${mix(bg, 50, elevated)};
  --oc-sdk-raised-bg: ${elevated};
  --oc-sdk-field-lift: ${darkLift};
  --oc-sdk-raised-lift: ${darkLift};
  --oc-sdk-lit: ${darkLift};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`;
  var tone = (name) => {
    const color = v(`status-${name}`, "currentColor");
    return `
.oc-sdk[data-tone="${name}"], .oc-sdk [data-tone="${name}"] { --oc-sdk-tone: ${color}; --oc-sdk-tone-text: ${v(`${name}-text`, "inherit")}; }`;
  };
  var len = (px) => `calc(${px}rem / 14)`;
  var UI_SIZE_CSS = `
.oc-sdk { box-sizing: border-box; font-size: 0.875rem; line-height: 1.45; }
.oc-sdk *, .oc-sdk *::before, .oc-sdk *::after { box-sizing: border-box; }
/* :where() keeps the reset at zero specificity so every primitive class below overrides it. */
:where(.oc-sdk) :where(button, input, textarea), :where(button.oc-sdk, input.oc-sdk, textarea.oc-sdk) { font: inherit; color: inherit; margin: 0; }
:where(.oc-sdk) :where(button), :where(button.oc-sdk) { cursor: pointer; background: none; border: 0; padding: 0; }
.oc-sdk button:disabled, button.oc-sdk:disabled, .oc-sdk[aria-disabled="true"], .oc-sdk [aria-disabled="true"] { opacity: .5; pointer-events: none; }

.oc-sdk-btn { display: inline-flex; align-items: center; justify-content: center; gap: ${len(8)}; height: ${len(32)}; padding: 0 ${len(12)}; border: 1px solid transparent; font-size: 0.875rem; font-weight: 500; line-height: 1; white-space: nowrap; }
.oc-sdk-btn[data-size="sm"] { gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; font-size: 0.8125rem; }
.oc-sdk-btn[data-size="xs"] { gap: ${len(4)}; height: ${len(24)}; padding: 0 ${len(8)}; font-size: 0.75rem; }
.oc-sdk-btn[data-loading="true"] { opacity: .5; pointer-events: none; }
.oc-sdk-btn > .oc-sdk-spinner-ring { width: ${len(14)}; height: ${len(14)}; }

.oc-sdk-field { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-field-label { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-field-note { font-size: 0.75rem; }
.oc-sdk-input { display: block; width: 100%; min-width: 0; height: ${len(32)}; padding: 0 ${len(10)}; border: 0; font-size: 0.875rem; line-height: 1.45; appearance: none; }
textarea.oc-sdk-input { height: auto; padding: ${len(8)} ${len(10)}; resize: vertical; }

.oc-sdk-search { position: relative; min-width: 0; }
.oc-sdk-search .oc-sdk-input { padding-left: ${len(34)}; padding-right: ${len(34)}; }
.oc-sdk-search-icon { position: absolute; left: ${len(11)}; top: 50%; transform: translateY(-50%); pointer-events: none; }
.oc-sdk-search-clear { position: absolute; right: ${len(6)}; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: ${len(24)}; height: ${len(24)}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-clear { display: inline-flex; }

.oc-sdk-select { position: relative; display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-trigger { display: inline-flex; align-items: center; gap: ${len(6)}; align-self: flex-start; width: auto; max-width: 100%; min-width: 0; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; text-align: left; }
.oc-sdk-trigger-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-trigger-chevron { flex: 0 0 auto; }
.oc-sdk-popup { position: fixed; z-index: 50; display: flex; flex-direction: column; gap: ${len(2)}; min-width: ${len(160)}; max-width: calc(100vw - ${len(16)}); max-height: min(${len(320)}, calc(100vh - ${len(16)})); overflow: auto; padding: ${len(4)}; border: 1px solid transparent; }
.oc-sdk-popup-search { flex: 0 0 auto; padding: ${len(2)} ${len(2)} ${len(4)}; }
.oc-sdk-popup-search .oc-sdk-input { height: ${len(28)}; font-size: 0.8125rem; }
.oc-sdk-option { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; font-size: 0.8125rem; text-align: left; }
.oc-sdk-option-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-option-hint { flex: 0 0 auto; font-size: 0.75rem; }
.oc-sdk-option-check { flex: 0 0 auto; display: inline-flex; width: ${len(14)}; visibility: hidden; }
.oc-sdk-option[aria-selected="true"] > .oc-sdk-option-check { visibility: visible; }
.oc-sdk-popup-empty { padding: ${len(8)}; font-size: 0.8125rem; }

.oc-sdk-check { display: inline-flex; align-items: flex-start; gap: ${len(8)}; width: 100%; text-align: left; }
.oc-sdk-check-box { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: ${len(14)}; height: ${len(14)}; margin-top: ${len(3)}; border: 1px solid transparent; }
.oc-sdk-check-box > svg { display: none; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box > svg { display: block; }
.oc-sdk-check-thumb { flex: 0 0 auto; position: relative; width: ${len(36)}; height: ${len(20)}; --oc-sdk-thumb-travel: ${len(16)}; }
.oc-sdk-check-thumb::after { content: ""; position: absolute; top: ${len(2)}; left: ${len(2)}; width: ${len(16)}; height: ${len(16)}; }
.oc-sdk-check-text { display: flex; flex-direction: column; min-width: 0; }
.oc-sdk-check-label { font-size: 0.875rem; }
.oc-sdk-check-desc { font-size: 0.75rem; }

.oc-sdk-tabs { display: inline-flex; gap: ${len(2)}; padding: ${len(2)}; max-width: 100%; overflow: auto; }
.oc-sdk-tab { display: inline-flex; align-items: center; gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.oc-sdk-tab-count { font-size: 0.75rem; font-variant-numeric: tabular-nums; }

.oc-sdk-badge { display: inline-flex; align-items: center; padding: ${len(1)} ${len(6)}; font-size: ${len(11)}; font-weight: 500; line-height: ${len(16)}; white-space: nowrap; }

.oc-sdk-list { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.oc-sdk-row { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; text-align: left; }
.oc-sdk-row-lead { flex: 0 0 auto; width: ${len(64)}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.oc-sdk-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-row-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-meta { flex: 0 0 auto; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-list-empty { padding: ${len(16)} ${len(8)}; text-align: center; font-size: 0.8125rem; }

.oc-sdk-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${len(4)}; padding: ${len(40)} ${len(16)}; text-align: center; }
.oc-sdk-empty-title { margin: 0; font-size: 0.8125rem; font-weight: 600; }
.oc-sdk-empty-body { margin: 0; max-width: 32rem; font-size: 0.8125rem; }
.oc-sdk-empty-action { margin-top: ${len(12)}; }

@keyframes oc-sdk-spin { to { transform: rotate(360deg); } }
.oc-sdk-spinner { display: inline-flex; align-items: center; gap: ${len(8)}; font-size: 0.8125rem; }
.oc-sdk-spinner-ring { width: ${len(16)}; height: ${len(16)}; border: 2px solid transparent; animation: oc-sdk-spin .8s linear infinite; }
.oc-sdk-spinner[data-size="sm"] .oc-sdk-spinner-ring { width: ${len(12)}; height: ${len(12)}; }

.oc-sdk-banner { display: flex; align-items: flex-start; gap: ${len(12)}; padding: ${len(8)} ${len(12)}; border: 1px solid transparent; }
.oc-sdk-banner-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: ${len(2)}; }
.oc-sdk-banner-title { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-banner-body { font-size: 0.8125rem; }
.oc-sdk-banner-action { flex: 0 0 auto; }

.oc-sdk-separator { display: flex; align-items: center; gap: ${len(8)}; width: 100%; margin: ${len(8)} 0; font-size: 0.75rem; }
.oc-sdk-separator::before, .oc-sdk-separator::after { content: ""; flex: 1 1 auto; height: 1px; }
.oc-sdk-separator[data-labeled="false"]::after { display: none; }
.oc-sdk-popup > .oc-sdk-separator { margin: ${len(4)} 0; }

.oc-sdk-progress { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-progress-label { display: flex; justify-content: space-between; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-progress-track { height: ${len(6)}; overflow: hidden; }
.oc-sdk-progress-fill { height: 100%; transform-origin: left; transition: transform 200ms ease-out; }
.oc-sdk-progress-value { display: inline-flex; align-items: center; gap: ${len(2)}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { font-weight: 600; }

.oc-sdk-menu { position: relative; display: inline-flex; }

.oc-sdk-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.oc-sdk-text img { display: block; max-width: 100%; margin: ${len(8)} 0; }

/* Under a finger the controls reach the app's touch sizes: rows and options 44px like its sheets, every other
   control at least 36px. Inputs keep 16px text, below which iOS zooms the page on focus. */
@media (pointer: coarse) {
  .oc-sdk-btn, .oc-sdk-input { height: ${len(40)}; }
  .oc-sdk-btn[data-size="sm"], .oc-sdk-btn[data-size="xs"], .oc-sdk-trigger, .oc-sdk-tab, .oc-sdk-popup-search .oc-sdk-input { height: ${len(36)}; }
  .oc-sdk-input, .oc-sdk-popup-search .oc-sdk-input { font-size: max(16px, 0.875rem); }
  .oc-sdk-search-clear { width: ${len(36)}; height: ${len(36)}; right: 0; }
  .oc-sdk-row, .oc-sdk-option { min-height: ${len(44)}; }
  .oc-sdk-check { min-height: ${len(36)}; padding: ${len(8)} 0; }
}
`;
  var GUEST_UI_LOOK_CSS = `${THEME_VARS}
.oc-sdk { color: ${fg}; font-family: ${font}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${focusFill} }
.oc-sdk-mono { font-family: ${mono}; }
.oc-sdk-muted { color: ${muted}; }
${tone("success")}${tone("warning")}${tone("error")}${tone("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${primary}; --oc-sdk-tone-text: ${primaryText}; }

.oc-sdk-btn { border-radius: ${controlRadius}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${smallRadius}; }
.oc-sdk-btn[data-variant="default"] { color: ${primaryText}; background: ${mix(primary, 10, bg)}; border-color: ${mix(primary, 12)}; ${litButton} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${mix(primary, 16, bg)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${mix(primary, 22, bg)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${secondary}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${active}, ${active}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${hover}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${active}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error", "red")}; color: ${errorText}; background: ${mix("var(--oc-sdk-tone)", 7, bg)}; border-color: ${mix("var(--oc-sdk-tone)", 12)}; ${litButton} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${mix("var(--oc-sdk-tone)", 9, bg)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${mix("var(--oc-sdk-tone)", 11, bg)}; box-shadow: none; }

.oc-sdk-field-note { color: ${muted}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${errorText}; }
.oc-sdk-input { border-radius: ${controlRadius}; background: var(--oc-sdk-field-bg); color: ${elevatedFg}; ${field("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${muted}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${field(mix(fg, 26), "1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${field(v("status-error", "red"), "1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${mono}; }

.oc-sdk-search-icon { color: ${muted}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${primary}; }
.oc-sdk-search-clear { border-radius: ${smallRadius}; color: ${muted}; }
.oc-sdk-search-clear:hover { background: ${hover}; color: ${fg}; }

.oc-sdk-trigger { border-radius: ${controlRadius}; background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${muted}; }
.oc-sdk-trigger-chevron { color: ${muted}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${elevatedFg}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${elevated}; background-clip: padding-box; color: ${elevatedFg}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${hover}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-option-check { color: ${fg}; }
.oc-sdk-option[data-destructive="true"] { color: ${errorText}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${mix(v("status-error", "red"), 10)}; }
.oc-sdk-option-hint { color: ${muted}; }
.oc-sdk-popup-empty { color: ${muted}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${border}; border-radius: 4px; color: ${fg}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${mix(fg, 60, border)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${border}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${bg}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${primary}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${focusFill} }
.oc-sdk-check-desc { color: ${muted}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${mix(fg, 4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${muted}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${fg}; }
.oc-sdk-tab[aria-selected="true"] { color: ${selectionFg}; background: ${selection}; border-color: ${border}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${elevatedFg}; background: var(--oc-sdk-raised-bg); ${raised} }
.oc-sdk-tab-count { color: ${muted}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${mix(fg, 6)}; color: ${muted}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${mix("var(--oc-sdk-tone)", 15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${hover}; }
.oc-sdk-row[aria-selected="true"] { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-row-lead { font-family: ${mono}; color: ${muted}; }
.oc-sdk-row-sub { color: ${muted}; }
.oc-sdk-row-meta { color: ${muted}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${muted}; }

.oc-sdk-empty-body { color: ${muted}; }

.oc-sdk-spinner { color: ${muted}; }
.oc-sdk-spinner-ring { border-color: ${border}; border-top-color: ${primary}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${mix("var(--oc-sdk-tone)", 10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${muted}; }

.oc-sdk-separator { color: ${muted}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${mix(border, 40)}; }

.oc-sdk-progress-label { color: ${muted}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${mix(fg, 6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${primary}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success", "currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text", "inherit")}; }

.oc-sdk-text a { color: ${primaryText}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${mix(border, 60)}; }
`;
  var UI_CSS = `
${GUEST_SCROLLBAR_CSS}
${UI_SIZE_CSS}
${GUEST_UI_LOOK_CSS}`;

  // src/core/links.ts
  var MAX_URL = 2e3;
  var MAX_PATH = 1024;
  var MAX_LINE_SCAN = 2e4;
  var MAX_LINKS_PER_LINE = 20;
  var MAX_LINKS_PER_BLOCK = 2e3;
  var pathText = (l) => `${l.path}:${l.line}${l.col === null ? "" : `:${l.col}`}`;
  var safeHttpUrl = (u) => {
    if (typeof u !== "string" || u.length === 0 || u.length > MAX_URL) return null;
    if (!/^https?:\/\//i.test(u)) return null;
    if (/[\u0000-\u0020\u007f-\u009f<>"'`\\\u2028\u2029]/.test(u)) return null;
    try {
      const p = new URL(u);
      if (p.protocol !== "http:" && p.protocol !== "https:" || !p.hostname) return null;
    } catch {
      return null;
    }
    return u;
  };
  var isUrlStop = (c) => c <= 32 || c === 127 || c === 60 || c === 62 || c === 34 || c === 39 || c === 96 || c === 92 || c >= 128 && c <= 160 || c === 171 || c === 187 || c >= 8192 && c <= 8207 || c === 8216 || c === 8217 || c === 8220 || c === 8221 || c === 8232 || c === 8233 || c === 12288 || c === 65279;
  var TRAILING = /* @__PURE__ */ new Set([".", ",", ";", ":", "!", "?", "\u2026", "*"]);
  var PAIRS = { ")": "(", "]": "[", "}": "{" };
  var isAlnum = (c) => c >= 48 && c <= 57 || c >= 65 && c <= 90 || c >= 97 && c <= 122;
  var isScheme = (c) => isAlnum(c) || c === 43 || c === 45 || c === 46;
  var lower = (c) => c >= 65 && c <= 90 ? c + 32 : c;
  var scheme = (t, k) => {
    if (k >= 5 && lower(t.charCodeAt(k - 5)) === 104 && t.slice(k - 5, k).toLowerCase() === "https") return k - 5;
    if (k >= 4 && t.slice(k - 4, k).toLowerCase() === "http") return k - 4;
    return -1;
  };
  var findUrls = (t, limit, max) => {
    const out = [];
    let from = 0;
    while (out.length < max) {
      const k = t.indexOf("://", from);
      if (k === -1 || k >= limit) break;
      from = k + 3;
      const s15 = scheme(t, k);
      if (s15 === -1 || s15 > 0 && isScheme(t.charCodeAt(s15 - 1))) continue;
      const bodyStart = k + 3;
      const cap = Math.min(limit, bodyStart + MAX_URL);
      let e = bodyStart;
      while (e < cap && !isUrlStop(t.charCodeAt(e))) e++;
      if (e === cap && e < t.length && !isUrlStop(t.charCodeAt(e))) {
        from = Math.max(from, e);
        continue;
      }
      const closes = { ")": 0, "]": 0, "}": 0 };
      const opened = { "(": 0, "[": 0, "{": 0 };
      for (let i = bodyStart; i < e; i++) {
        const ch = t[i];
        if (ch in opened) opened[ch]++;
        else if (ch in closes) closes[ch]++;
      }
      while (e > bodyStart) {
        const ch = t[e - 1];
        if (TRAILING.has(ch)) {
          e--;
          continue;
        }
        const pair = PAIRS[ch];
        if (pair !== void 0 && closes[ch] > opened[pair]) {
          closes[ch]--;
          e--;
          continue;
        }
        break;
      }
      if (e <= bodyStart) continue;
      const first = t.charCodeAt(bodyStart);
      if (!(isAlnum(first) || first === 91)) continue;
      const url = safeHttpUrl(t.slice(s15, e));
      if (!url) {
        from = Math.max(from, e);
        continue;
      }
      out.push({ kind: "url", start: s15, end: e, url });
      from = Math.max(from, e);
    }
    return out;
  };
  var isPathAscii = (c) => isAlnum(c) || c === 95 || c === 46 || c === 47 || c === 126 || c === 64 || c === 43 || c === 37 || c === 45;
  var NON_WORD = /[^\p{L}\p{N}\p{M}]/u;
  var isPathChar = (t, i) => {
    const c = t.charCodeAt(i);
    return c < 128 ? isPathAscii(c) : !NON_WORD.test(t[i]);
  };
  var isDigit = (c) => c >= 48 && c <= 57;
  var KNOWN_EXT = new Set("ts tsx js jsx mjs cjs mts cts py pyi rb go rs c h cc cpp cxx hpp hh java kt kts swift cs fs php sh bash zsh fish ps1 json jsonc yaml yml toml ini cfg conf md mdx txt rst html htm css scss sass less vue svelte astro sql lua pl pm ex exs erl hrl hs ml mli scala clj cljs dart r m mm xml xsl lock log tf tfvars hcl gradle proto zig nim jl csv tsv env dockerfile makefile mk cmake bzl nix tex bib ipynb vim el".split(" "));
  var KNOWN_NAMES = /* @__PURE__ */ new Set(["Makefile", "Dockerfile", "Rakefile", "Gemfile", "Jenkinsfile", "Procfile", "Vagrantfile", "Brewfile", "Justfile", "CMakeLists.txt"]);
  var fileLike = (path) => {
    const slash = path.lastIndexOf("/");
    const name = path.slice(slash + 1);
    if (name === "" || name === "." || name === "..") return false;
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) return KNOWN_NAMES.has(name);
    const ext = name.slice(dot + 1);
    if (ext.length > 10 || !/^[A-Za-z][A-Za-z0-9_+-]*$/.test(ext)) return false;
    return slash !== -1 || KNOWN_EXT.has(ext.toLowerCase());
  };
  var findPaths = (t, limit, max, taken) => {
    const out = [];
    let from = 0;
    let ti2 = 0;
    while (out.length < max) {
      const c = t.indexOf(":", from);
      if (c === -1 || c >= limit) break;
      from = c + 1;
      if (!isDigit(t.charCodeAt(c + 1))) continue;
      while (ti2 < taken.length && taken[ti2].end <= c) ti2++;
      const inUrl = taken[ti2];
      if (inUrl && inUrl.start <= c) {
        from = Math.max(from, inUrl.end);
        continue;
      }
      let st2 = c;
      while (st2 > 0 && c - st2 < MAX_PATH && isPathChar(t, st2 - 1)) st2--;
      if (c - st2 >= MAX_PATH) continue;
      while (st2 < c && !(isAlnum(t.charCodeAt(st2)) || t[st2] === "." || t[st2] === "/" || t[st2] === "~" || t[st2] === "_" || t[st2] === "@" || t.charCodeAt(st2) >= 128)) st2++;
      if (st2 >= c) continue;
      if (st2 > 0 && t[st2 - 1] === "\\") continue;
      if (st2 >= 2 && t[st2 - 1] === ":" && /[A-Za-z]/.test(t[st2 - 2]) && (st2 < 3 || !isPathChar(t, st2 - 3))) continue;
      const path = t.slice(st2, c);
      if (!fileLike(path)) continue;
      let e = c + 1;
      let n = 0;
      while (e < t.length && n < 7 && isDigit(t.charCodeAt(e))) {
        e++;
        n++;
      }
      if (n === 0 || n >= 7 && isDigit(t.charCodeAt(e))) continue;
      const line = Number(t.slice(c + 1, e));
      let col = null;
      if (t[e] === ":" && isDigit(t.charCodeAt(e + 1))) {
        let f = e + 1;
        let m = 0;
        while (f < t.length && m < 7 && isDigit(t.charCodeAt(f))) {
          f++;
          m++;
        }
        if (!(m >= 7 && isDigit(t.charCodeAt(f)))) {
          col = Number(t.slice(e + 1, f));
          e = f;
        }
      }
      const nx = t.charCodeAt(e);
      if (e < t.length && (isAlnum(nx) || nx === 95 || nx === 46 && isDigit(t.charCodeAt(e + 1)))) continue;
      if (taken.some((l) => l.start < e && l.end > st2)) continue;
      out.push({ kind: "path", start: st2, end: e, path, line, col });
      from = e;
    }
    return out;
  };
  var findLinks = (text, max = MAX_LINKS_PER_LINE) => {
    if (text.length < 5) return [];
    const limit = Math.min(text.length, MAX_LINE_SCAN);
    const urls = text.includes("://") ? findUrls(text, limit, max) : [];
    const paths = findPaths(text, limit, max, urls);
    if (!paths.length) return urls;
    if (!urls.length) return paths;
    return [...urls, ...paths].sort((a, b2) => a.start - b2.start).slice(0, max);
  };

  // src/core/ansi.ts
  var BASE = { fg: "", bg: "", b: false, d: false, i: false, u: false, inv: false, s: false };
  var hex = (n) => n.toString(16).padStart(2, "0");
  var color256 = (n) => {
    if (n < 16) return `var(--a${n})`;
    if (n >= 232) {
      const v3 = 8 + (n - 232) * 10;
      return `#${hex(v3)}${hex(v3)}${hex(v3)}`;
    }
    const k = n - 16;
    const lv = (x) => x === 0 ? 0 : 55 + x * 40;
    return `#${hex(lv(Math.floor(k / 36)))}${hex(lv(Math.floor(k / 6) % 6))}${hex(lv(k % 6))}`;
  };
  var esc = (s15) => s15.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  var AnsiView = class {
    lines = [{ runs: [], len: 0 }];
    dirty = /* @__PURE__ */ new Set();
    /** The first line whose text changed since the filter last looked (Infinity: none). Kept apart from `dirty`, which the drawing code empties. */
    touchedFrom = Number.POSITIVE_INFINITY;
    row = 0;
    col = 0;
    cur = { ...BASE };
    styles = [{ ...BASE }];
    styleKey = /* @__PURE__ */ new Map([[JSON.stringify(BASE), 0]]);
    curId = 0;
    rest = "";
    // an escape sequence cut by the end of a chunk
    linkCount = /* @__PURE__ */ new Map();
    // links shown per line (for the per-block limit)
    linkTotal = 0;
    id() {
      const key = JSON.stringify(this.cur);
      let n = this.styleKey.get(key);
      if (n === void 0) {
        n = this.styles.length;
        this.styles.push({ ...this.cur });
        this.styleKey.set(key, n);
      }
      return n;
    }
    line() {
      while (this.lines.length <= this.row) this.lines.push({ runs: [], len: 0 });
      return this.lines[this.row];
    }
    put(text) {
      if (!text) return;
      const ln2 = this.line();
      this.dirty.add(this.row);
      if (this.row < this.touchedFrom) this.touchedFrom = this.row;
      if (this.col > ln2.len) {
        ln2.runs.push({ t: " ".repeat(this.col - ln2.len), s: 0 });
        ln2.len = this.col;
      }
      if (this.col === ln2.len) {
        const last = ln2.runs[ln2.runs.length - 1];
        if (last && last.s === this.curId) last.t += text;
        else ln2.runs.push({ t: text, s: this.curId });
        ln2.len += text.length;
        this.col += text.length;
        return;
      }
      const before = this.slice(ln2, 0, this.col);
      const after = this.slice(ln2, this.col + text.length, ln2.len);
      ln2.runs = [...before, { t: text, s: this.curId }, ...after];
      ln2.len = Math.max(ln2.len, this.col + text.length);
      this.col += text.length;
    }
    slice(ln2, from, to) {
      const out = [];
      let pos = 0;
      for (const r of ln2.runs) {
        const a = Math.max(from, pos);
        const b2 = Math.min(to, pos + r.t.length);
        if (b2 > a) out.push({ t: r.t.slice(a - pos, b2 - pos), s: r.s });
        pos += r.t.length;
        if (pos >= to) break;
      }
      return out;
    }
    eraseLine(mode) {
      const ln2 = this.line();
      this.dirty.add(this.row);
      if (this.row < this.touchedFrom) this.touchedFrom = this.row;
      if (mode === 2) {
        ln2.runs = [];
        ln2.len = 0;
        return;
      }
      if (mode === 1) {
        ln2.runs = [{ t: " ".repeat(Math.min(this.col + 1, ln2.len)), s: 0 }, ...this.slice(ln2, this.col + 1, ln2.len)];
        return;
      }
      ln2.runs = this.slice(ln2, 0, this.col);
      ln2.len = Math.min(ln2.len, this.col);
    }
    sgr(params) {
      const p = params.length ? params : [0];
      for (let i = 0; i < p.length; i++) {
        const n = p[i];
        if (n === 0) this.cur = { ...BASE };
        else if (n === 1) this.cur.b = true;
        else if (n === 2) this.cur.d = true;
        else if (n === 3) this.cur.i = true;
        else if (n === 4) this.cur.u = true;
        else if (n === 7) this.cur.inv = true;
        else if (n === 9) this.cur.s = true;
        else if (n === 22) {
          this.cur.b = false;
          this.cur.d = false;
        } else if (n === 23) this.cur.i = false;
        else if (n === 24) this.cur.u = false;
        else if (n === 27) this.cur.inv = false;
        else if (n === 29) this.cur.s = false;
        else if (n >= 30 && n <= 37) this.cur.fg = `var(--a${n - 30})`;
        else if (n >= 90 && n <= 97) this.cur.fg = `var(--a${n - 90 + 8})`;
        else if (n >= 40 && n <= 47) this.cur.bg = `var(--a${n - 40})`;
        else if (n >= 100 && n <= 107) this.cur.bg = `var(--a${n - 100 + 8})`;
        else if (n === 39) this.cur.fg = "";
        else if (n === 49) this.cur.bg = "";
        else if (n === 38 || n === 48) {
          const key = n === 38 ? "fg" : "bg";
          if (p[i + 1] === 5 && p[i + 2] !== void 0) {
            this.cur[key] = color256(p[i + 2]);
            i += 2;
          } else if (p[i + 1] === 2 && p[i + 4] !== void 0) {
            this.cur[key] = `#${hex(p[i + 2] & 255)}${hex(p[i + 3] & 255)}${hex(p[i + 4] & 255)}`;
            i += 4;
          }
        }
      }
      this.curId = this.id();
    }
    csi(params, final) {
      const nums = params.replace(/^[?>!]/, "").split(";").map((x) => x === "" ? NaN : Number(x));
      const n1 = Number.isFinite(nums[0]) ? nums[0] : 1;
      switch (final) {
        case "m":
          this.sgr(nums.map((x) => Number.isFinite(x) ? x : 0));
          break;
        case "K":
          this.eraseLine(Number.isFinite(nums[0]) ? nums[0] : 0);
          break;
        case "G":
          this.col = Math.max(0, n1 - 1);
          break;
        case "C":
          this.col += n1;
          break;
        case "D":
          this.col = Math.max(0, this.col - n1);
          break;
        case "A":
          this.row = Math.max(0, this.row - n1);
          break;
        case "B":
          this.row += n1;
          break;
        default:
          break;
      }
    }
    feed(chunk) {
      const s15 = this.rest + chunk;
      this.rest = "";
      const ctl = /[\x00-\x1f\x7f]/g;
      let i = 0;
      while (i < s15.length) {
        ctl.lastIndex = i;
        const m = ctl.exec(s15);
        const next = m ? m.index : s15.length;
        if (next > i) this.put(s15.slice(i, next));
        if (!m) break;
        const c = s15[next];
        i = next + 1;
        if (c === "\n") {
          this.row++;
          this.col = 0;
          this.line();
          this.dirty.add(this.row);
        } else if (c === "\r") this.col = 0;
        else if (c === "\b") this.col = Math.max(0, this.col - 1);
        else if (c === "	") this.put(" ".repeat(8 - this.col % 8));
        else if (c === "\x1B") {
          if (i >= s15.length) {
            this.rest = s15.slice(next);
            break;
          }
          const k = s15[i];
          if (k === "[") {
            const f = /[\x40-\x7e]/.exec(s15.slice(i + 1));
            if (!f) {
              this.rest = s15.slice(next);
              break;
            }
            this.csi(s15.slice(i + 1, i + 1 + f.index), f[0]);
            i += f.index + 2;
          } else if (k === "]") {
            const e = /\x07|\x1b\\/.exec(s15.slice(i + 1));
            if (!e) {
              this.rest = s15.slice(next);
              break;
            }
            i += 1 + e.index + e[0].length;
          } else if (k === "(" || k === ")") {
            if (i + 1 >= s15.length) {
              this.rest = s15.slice(next);
              break;
            }
            i += 2;
          } else i += 1;
        }
      }
    }
    /** Plain text, no styles: what "copy output" puts on the clipboard. */
    text() {
      const rows = this.lines.map((l) => l.runs.map((r) => r.t).join("").replace(/\s+$/, ""));
      while (rows.length && rows[rows.length - 1] === "") rows.pop();
      return rows.join("\n");
    }
    /** Plain text of one line (for the folded preview; no join of the whole output). */
    lineText(i) {
      return this.lines[i]?.runs.map((r) => r.t).join("") ?? "";
    }
    lineCount() {
      let n = this.lines.length;
      while (n > 0 && this.lines[n - 1].len === 0) n--;
      return n;
    }
    /** Links in line i (see core/links.ts), within what this block may still show: at most MAX_LINKS_PER_LINE a line and MAX_LINKS_PER_BLOCK in all. */
    linksFor(i, text) {
      const before = this.linkCount.get(i) ?? 0;
      if (text.length < 5 || text.indexOf("://") === -1 && !/:\d/.test(text)) {
        if (before) {
          this.linkTotal -= before;
          this.linkCount.delete(i);
        }
        return [];
      }
      const room = MAX_LINKS_PER_BLOCK - (this.linkTotal - before);
      const found = room > 0 ? findLinks(text, Math.min(MAX_LINKS_PER_LINE, room)) : [];
      this.linkTotal += found.length - before;
      if (found.length) this.linkCount.set(i, found.length);
      else this.linkCount.delete(i);
      return found;
    }
    runHtml(r, text) {
      const st2 = this.styles[r.s];
      if (r.s === 0) return esc(text);
      let fg2 = st2.fg;
      let bg2 = st2.bg;
      if (st2.inv) {
        const x = fg2 || "var(--oc-fg)";
        fg2 = bg2 || "var(--oc-bg)";
        bg2 = x;
      }
      const css2 = [
        fg2 && `color:${fg2}`,
        bg2 && `background:${bg2}`,
        st2.b && "font-weight:700",
        st2.d && "opacity:.6",
        st2.i && "font-style:italic",
        (st2.u || st2.s) && `text-decoration:${[st2.u && "underline", st2.s && "line-through"].filter(Boolean).join(" ")}`
      ].filter(Boolean).join(";");
      return css2 ? `<span style="${css2}">${esc(text)}</span>` : esc(text);
    }
    /**
     * HTML for one line; styles are inline so the palette follows the theme variables. A URL or a `file:line` path becomes
     * `<span class="lk u|p" data-s=".." data-e="..">`: the ONLY things in those attributes are the two offsets (numbers) of the link in the
     * line's text; everything the program printed is text, escaped as before. The link's target is looked up again from the text at click time.
     */
    lineHtml(i) {
      const ln2 = this.lines[i];
      if (!ln2 || ln2.len === 0) return "\u200B";
      const links = ln2.runs.length ? this.linksFor(i, ln2.runs.length === 1 ? ln2.runs[0].t : ln2.runs.map((r) => r.t).join("")) : [];
      if (!links.length) return ln2.runs.map((r) => this.runHtml(r, r.t)).join("");
      const out = [];
      let pos = 0;
      let li2 = 0;
      for (const r of ln2.runs) {
        const rs2 = pos;
        const re2 = pos + r.t.length;
        let cut = rs2;
        while (cut < re2) {
          while (li2 < links.length && links[li2].end <= cut) li2++;
          const l = links[li2];
          if (!l || l.start >= re2) {
            out.push(this.runHtml(r, r.t.slice(cut - rs2)));
            break;
          }
          if (l.start > cut) {
            out.push(this.runHtml(r, r.t.slice(cut - rs2, l.start - rs2)));
            cut = l.start;
          }
          const e = Math.min(re2, l.end);
          out.push(`<span class="lk ${l.kind === "url" ? "u" : "p"}" data-s="${l.start | 0}" data-e="${l.end | 0}">${this.runHtml(r, r.t.slice(cut - rs2, e - rs2))}</span>`);
          cut = e;
        }
        pos = re2;
      }
      return out.join("");
    }
  };

  // src/core/text.ts
  var isHigh = (c) => c >= 55296 && c <= 56319;
  var isLow = (c) => c >= 56320 && c <= 57343;
  var safeHead = (s15, n) => {
    if (n >= s15.length) return s15;
    if (n <= 0) return "";
    const end = isHigh(s15.charCodeAt(n - 1)) && isLow(s15.charCodeAt(n)) ? n - 1 : n;
    return s15.slice(0, end);
  };
  var safeTail = (s15, n) => {
    if (n >= s15.length) return s15;
    if (n <= 0) return "";
    const start = s15.length - n;
    return s15.slice(isLow(s15.charCodeAt(start)) && isHigh(s15.charCodeAt(start - 1)) ? start + 1 : start);
  };
  var LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
  var wellFormed = (s15) => s15.replace(LONE_SURROGATE, "\uFFFD");

  // src/core/collapse.ts
  var PREVIEW_MAX = 200;
  var MAX_KEPT = 200;
  var DEFAULT_AUTO = { enabled: false, minLines: 30 };
  var ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[@-Z\\-_]/g;
  var cleanLine = (s15) => {
    let last = s15;
    if (s15.includes("\r")) {
      last = "";
      for (const part of s15.split("\r")) if (part) last = part;
    }
    return last.replace(ANSI, "").replace(/\t/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
  };
  var clip = (s15, max) => s15.length > max ? `${safeHead(s15, Math.max(1, max - 1))}\u2026` : s15;
  var previewFromLines = (count, lineAt, max = PREVIEW_MAX) => {
    let first = "";
    for (let i = 0; i < count; i++) {
      const t = cleanLine(lineAt(i)).trim();
      if (t) {
        first = t;
        break;
      }
    }
    return { first: clip(first, max), lines: count };
  };
  var toggleDecision = (c) => {
    if (c.onFold) return "now";
    if (c.onControl || c.selectionInCmd) return "no";
    if (c.onCmdText) return c.detail > 1 ? "no" : "wait";
    return "now";
  };
  var PENDING_TOGGLE_MS = 250;
  var createPendingToggle = (setTimer, clearTimer) => {
    let handle;
    let has = false;
    const cancel = () => {
      if (!has) return;
      has = false;
      clearTimer(handle);
      handle = void 0;
    };
    return {
      schedule(fire, alive = () => true, ms2 = PENDING_TOGGLE_MS) {
        cancel();
        has = true;
        handle = setTimer(() => {
          has = false;
          handle = void 0;
          if (alive()) fire();
        }, ms2);
      },
      cancel,
      get pending() {
        return has;
      }
    };
  };
  var linesLabel = (n) => n <= 0 ? "no output" : n === 1 ? "1 line" : `${n.toLocaleString("en-US")} lines`;
  var shouldAutoCollapse = (m, lines, cfg) => cfg.enabled && m.state === "done" && m.exit === 0 && lines > cfg.minLines;
  var normalizeAuto = (raw) => {
    const r = typeof raw === "object" && raw !== null ? raw : {};
    const n = typeof r.minLines === "number" && Number.isFinite(r.minLines) ? Math.round(r.minLines) : DEFAULT_AUTO.minLines;
    return { enabled: r.enabled === true, minLines: Math.max(1, Math.min(1e5, n)) };
  };
  var parseFold = (raw, boot2) => {
    const out = /* @__PURE__ */ new Map();
    if (typeof raw !== "object" || raw === null) return out;
    const r = raw;
    if (r.boot !== boot2 || typeof r.items !== "object" || r.items === null) return out;
    for (const [k, v3] of Object.entries(r.items)) {
      const id = Number(k);
      if (Number.isInteger(id) && id > 0 && (v3 === 0 || v3 === 1)) out.set(id, v3 === 1);
    }
    return out;
  };
  var serializeFold = (fold, live, boot2) => {
    const ids = [...new Set(live)].filter((id) => fold.has(id)).sort((a, b2) => b2 - a).slice(0, MAX_KEPT);
    const items = {};
    for (const id of ids) items[String(id)] = fold.get(id) ? 1 : 0;
    return { boot: boot2, items };
  };
  var FOLD_KEY = "collapse2";
  var parseFoldAll = (raw, boot2) => {
    const out = /* @__PURE__ */ new Map();
    if (typeof raw !== "object" || raw === null) return out;
    const r = raw;
    if (r.v !== 2 || r.boot !== boot2 || typeof r.sessions !== "object" || r.sessions === null) return out;
    for (const [sid, items] of Object.entries(r.sessions)) {
      const m = parseFold({ boot: boot2, items }, boot2);
      if (/^s\d{1,6}$/.test(sid) && m.size) out.set(sid, m);
    }
    return out;
  };
  var serializeFoldAll = (folds, live, boot2) => {
    const sessions = {};
    let left = MAX_KEPT;
    for (const [sid, ids] of live) {
      const fold = folds.get(sid);
      if (!fold || left <= 0) continue;
      const kept = serializeFold(fold, ids, boot2).items;
      const keys = Object.keys(kept).sort((a, b2) => Number(b2) - Number(a)).slice(0, left);
      if (!keys.length) continue;
      sessions[sid] = Object.fromEntries(keys.map((k) => [k, kept[k]]));
      left -= keys.length;
    }
    return { v: 2, boot: boot2, sessions };
  };

  // src/core/compose.ts
  var COMPOSE_MAX_CHARS = 16e3;
  var MAX_LINES = 200;
  var CMD_MAX_CHARS = 2e3;
  var CWD_MAX_CHARS = 200;
  var EXPLAIN_PROMPT = "Explain this error and suggest a fix.";
  var ZWSP = "\u200B";
  var INTERRUPTED_EXIT = 130;
  var canExplain = (m) => m.state === "done" && !m.interrupted && m.exit !== null && m.exit !== 0 && m.exit !== INTERRUPTED_EXIT;
  var CUT_ESCAPE_AT_END = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*|[()][^\x1b]?)?$/;
  var cleanOutput = (text) => {
    let t = text;
    for (let i = 0; i < 3 && CUT_ESCAPE_AT_END.test(t); i++) t = t.replace(CUT_ESCAPE_AT_END, "");
    const lines = wellFormed(t).split("\n").map((l) => cleanLine(l).replace(/\s+$/, ""));
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines;
  };
  var breakTicks = (s15) => s15.replace(/`{8,}/g, (run2) => run2.match(/`{1,7}/g).join(ZWSP));
  var fenceFor = (content) => {
    let run2 = 0;
    for (const m of content.matchAll(/`+/g)) run2 = Math.max(run2, m[0].length);
    return "`".repeat(Math.max(3, run2 + 1));
  };
  var plural = (n, one, many) => n === 1 ? one : many;
  var notice = (omitted, cutLine) => {
    const parts = [];
    if (omitted > 0) parts.push(`${omitted} ${plural(omitted, "line omitted", "lines omitted")}`);
    if (cutLine) parts.push("the start of the last line was cut");
    return parts.length ? `\u2026 ${parts.join("; ")}` : "";
  };
  var keepEnd = (s15, max) => s15.length > max ? `\u2026${safeTail(s15, max - 1)}` : s15;
  var buildChatMessage = (input) => {
    const cmdOne = wellFormed(input.cmd).replace(/\r\n/g, "\n").replace(/\s+$/, "");
    const cmdCut = cmdOne.length > CMD_MAX_CHARS ? `${safeHead(cmdOne, CMD_MAX_CHARS)} \u2026(command cut)` : cmdOne;
    const all = cleanOutput(input.output).map(breakTicks);
    const total = all.length;
    const firstAllowed = Math.max(0, total - MAX_LINES);
    const cwd = keepEnd(breakTicks(cleanLine(wellFormed(input.cwd ?? "")).trim()), CWD_MAX_CHARS).trim();
    const exitText = input.exit === null ? "" : Number.isFinite(input.exit) ? String(Math.trunc(input.exit)) : "unknown";
    const meta = input.explain && exitText ? `Exit code: ${exitText}${cwd ? ` \xB7 folder: ${cwd}` : ""}` : "";
    const head = `$ ${breakTicks(cmdCut)}`;
    const fence = fenceFor(`${head}
${all.slice(firstAllowed).join("\n")}`);
    const assemble = (note, body2) => {
      const block = `${fence}sh
${[head, ...note ? [note] : [], ...body2].join("\n")}
${fence}`;
      return input.explain ? `${EXPLAIN_PROMPT}

${block}${meta ? `

${meta}` : ""}` : block;
    };
    const budget = COMPOSE_MAX_CHARS - assemble(notice(total, true), []).length;
    let start = total;
    let used = 0;
    for (let i = total - 1; i >= firstAllowed; i--) {
      const need = all[i].length + 1;
      if (used + need > budget) break;
      used += need;
      start = i;
    }
    let body = all.slice(start);
    let cutLine = false;
    if (total > 0 && start === total && firstAllowed < total) {
      const keep = Math.max(0, budget - 2);
      body = [`\u2026${safeTail(all[total - 1], keep)}`];
      start = total - 1;
      cutLine = true;
    }
    let text = assemble(notice(start, cutLine), body);
    while (text.length > COMPOSE_MAX_CHARS && body.length > 1) {
      body = body.slice(1);
      start++;
      text = assemble(notice(start, cutLine), body);
    }
    if (text.length > COMPOSE_MAX_CHARS) {
      body = [];
      start = total;
      text = assemble(notice(start, cutLine), body);
    }
    return { text, omittedLines: start, cutLine, shownLines: body.length, totalLines: total };
  };

  // src/core/suggest.ts
  var HISTORY_MAX = 5e3;
  var HISTORY_ENTRY_MAX = 4e3;
  var commandsNewestFirst = (blocks) => blocks.map((b2, i) => ({ cmd: b2.cmd, t: b2.startedAt, i })).sort((a, b2) => b2.t - a.t || b2.i - a.i).map((x) => x.cmd);
  var dedupeHistory = (...sources) => {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const src of sources) {
      for (const raw of src) {
        const c = raw.replace(/\s+$/, "");
        if (!c || c.length > HISTORY_ENTRY_MAX || seen.has(c)) continue;
        seen.add(c);
        out.push(c);
        if (out.length >= HISTORY_MAX) return out;
      }
    }
    return out;
  };
  var suggestFor = (text, history2) => {
    if (!text || text.includes("\n")) return null;
    const take = (h2) => ({ rest: h2.slice(text.length), from: h2 });
    for (const h2 of history2) if (h2.length > text.length && !h2.includes("\n") && h2.startsWith(text)) return take(h2);
    const lower2 = text.toLowerCase();
    if (lower2.length === text.length) {
      for (const h2 of history2) if (h2.length > text.length && !h2.includes("\n") && h2.slice(0, text.length).toLowerCase() === lower2) return take(h2);
    }
    return null;
  };
  var ghostAllowed = (c) => c.focused && !c.composing && !c.busy && !c.browsing && c.value.length > 0 && !c.value.includes("\n") && c.selectionStart === c.selectionEnd && c.selectionStart === c.value.length;
  var ghostFor = (c, history2) => ghostAllowed(c) ? suggestFor(c.value, history2) : null;
  var isAcceptKey = (e) => (e.key === "ArrowRight" || e.key === "Tab") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
  var resolveTab = (ghost) => ghost ? "accept-ghost" : "pass";
  var resolveRight = (ghost) => ghost ? "accept-ghost" : "native";

  // src/core/complete.ts
  var MAX_LINE = 8e3;
  var terminatorOf = (kind, closing) => kind === "dir" ? "" : `${closing} `;
  var applyItem = (line, from, to, item, closing) => {
    let add = terminatorOf(item.kind, closing);
    if (add.endsWith(" ") && /\s/.test(line[to] ?? "")) add = add.slice(0, -1);
    const text = item.text + add;
    return { line: line.slice(0, from) + text + line.slice(to), caret: from + text.length };
  };

  // src/panel/compui.ts
  var MODIFIER_KEYS = /* @__PURE__ */ new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);
  var KIND_LABEL = { dir: "dir", file: "file", cmd: "cmd", alias: "alias", builtin: "builtin", func: "func" };
  var typedLength = (typedRaw, name) => {
    const seg = typedRaw.slice(typedRaw.lastIndexOf("/") + 1).replace(/\\(.)/g, "$1").replace(/['"]/g, "");
    return name.startsWith(seg) ? seg.length : 0;
  };
  var attachCompletionUi = (d) => {
    const { ta: ta2 } = d;
    const menu = document.createElement("div");
    menu.className = "cm";
    menu.style.display = "none";
    const listId = `cm-list-${d.paneIndex}`;
    const list = document.createElement("ul");
    list.className = "cm-list";
    list.id = listId;
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Completions");
    menu.append(list);
    d.pane.append(menu);
    ta2.setAttribute("aria-autocomplete", "list");
    ta2.setAttribute("aria-haspopup", "listbox");
    let open = false;
    let items = [];
    let closing = "";
    let from = 0;
    let to = 0;
    let typedRaw = "";
    let sel = 0;
    let seq = 0;
    const optId = (i) => `cm-${d.paneIndex}-${i}`;
    const paint = () => {
      for (let i = 0; i < list.children.length; i++) {
        const li2 = list.children[i];
        li2.setAttribute("aria-selected", String(i === sel));
        li2.classList.toggle("on", i === sel);
      }
      list.children[sel]?.scrollIntoView({ block: "nearest" });
      ta2.setAttribute("aria-activedescendant", optId(sel));
    };
    const close = () => {
      seq++;
      if (!open) return;
      open = false;
      items = [];
      menu.style.display = "none";
      list.replaceChildren();
      ta2.setAttribute("aria-expanded", "false");
      ta2.removeAttribute("aria-controls");
      ta2.removeAttribute("aria-activedescendant");
      d.onToggle();
    };
    const apply = (item, f, t, q2) => {
      const r = applyItem(ta2.value, f, t, item, q2);
      ta2.value = r.line;
      ta2.setSelectionRange(r.caret, r.caret);
      d.onReplaced();
    };
    const accept = (i) => {
      const item = items[i];
      if (!item) return;
      const f = from;
      const t = to;
      const q2 = closing;
      close();
      apply(item, f, t, q2);
      ta2.focus();
    };
    const show = () => {
      list.replaceChildren();
      items.forEach((it, i) => {
        const li2 = document.createElement("li");
        li2.id = optId(i);
        li2.setAttribute("role", "option");
        li2.setAttribute("aria-selected", "false");
        const name = it.display ?? it.text;
        const n = typedLength(typedRaw, name);
        const label = document.createElement("span");
        label.className = "cm-name";
        if (n > 0) {
          const m = document.createElement("mark");
          m.textContent = name.slice(0, n);
          label.append(m, document.createTextNode(name.slice(n)));
        } else label.textContent = name;
        const kind = document.createElement("span");
        kind.className = `cm-kind k-${it.kind}`;
        kind.textContent = KIND_LABEL[it.kind];
        li2.append(label, kind);
        li2.addEventListener("mousedown", (e) => e.preventDefault());
        li2.addEventListener("click", () => accept(i));
        li2.addEventListener("mousemove", () => {
          if (sel !== i) {
            sel = i;
            paint();
          }
        });
        list.append(li2);
      });
      sel = 0;
      menu.style.bottom = `${d.composer.offsetHeight + 4}px`;
      menu.style.display = "";
      const was = open;
      open = true;
      ta2.setAttribute("aria-expanded", "true");
      ta2.setAttribute("aria-controls", listId);
      paint();
      if (!was) d.onToggle();
    };
    const complete = async () => {
      const sid = d.sessionId();
      const line = ta2.value;
      const caret = ta2.selectionStart ?? line.length;
      if (!sid || line.length > MAX_LINE) return;
      const mine = ++seq;
      const r = await d.request(sid, line, caret);
      if (mine !== seq || !r || ta2.value !== line || (ta2.selectionStart ?? -1) !== caret || sid !== d.sessionId() || d.isBusy()) return;
      if (!r.items.length) return;
      const first = r.items[0];
      if (r.items.length === 1) {
        apply(first, r.replaceFrom, r.replaceTo, r.closing);
        return;
      }
      let end = r.replaceTo;
      if (r.common.length > r.replaceTo - r.replaceFrom) {
        ta2.value = line.slice(0, r.replaceFrom) + r.common + line.slice(r.replaceTo);
        const c = r.replaceFrom + r.common.length;
        ta2.setSelectionRange(c, c);
        d.onReplaced();
        end = c;
      }
      items = r.items;
      closing = r.closing;
      from = r.replaceFrom;
      to = end;
      typedRaw = ta2.value.slice(from, to);
      show();
    };
    ta2.addEventListener("input", close);
    ta2.addEventListener("blur", close);
    ta2.addEventListener("mousedown", close);
    ta2.addEventListener("compositionstart", close);
    return {
      handleKeydown: (e) => {
        if (e.isComposing) return false;
        if (MODIFIER_KEYS.has(e.key)) return false;
        const k = e.key;
        if (open) {
          const move = (n) => {
            sel = (sel + n + items.length) % items.length;
            paint();
          };
          if (k === "ArrowDown" && !e.shiftKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            move(1);
            return true;
          }
          if (k === "ArrowUp" && !e.shiftKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            move(-1);
            return true;
          }
          if (k === "Tab" && e.shiftKey) {
            e.preventDefault();
            move(-1);
            return true;
          }
          if (k === "Tab" || k === "Enter" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            e.stopPropagation();
            accept(sel);
            return true;
          }
          if (k === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
            return true;
          }
          close();
          return false;
        }
        if (k !== "Tab" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) {
          if (k !== "Tab") seq++;
          return false;
        }
        if (d.isBusy() || d.blocked() || ta2.selectionStart !== ta2.selectionEnd) return false;
        e.preventDefault();
        void complete();
        return true;
      },
      close,
      isOpen: () => open
    };
  };

  // src/core/fuzzy.ts
  var SCORE_GAP_LEADING = -5e-3;
  var SCORE_GAP_TRAILING = 0;
  var SCORE_GAP_INNER = -0.01;
  var SCORE_MATCH_CONSECUTIVE = 1;
  var SCORE_MATCH_SLASH = 0.9;
  var SCORE_MATCH_WORD = 0.8;
  var SCORE_MATCH_CAPITAL = 0.7;
  var SCORE_MATCH_DOT = 0.6;
  var NEG = -Infinity;
  var MAX_MATCH_CHARS = 256;
  var MAX_QUERY_CHARS = 64;
  var CACHE_QUERIES = 24;
  var lowerCache = /* @__PURE__ */ new Map();
  var lowerCp = (cp) => {
    if (cp < 128) return cp >= 65 && cp <= 90 ? cp + 32 : cp;
    let r = lowerCache.get(cp);
    if (r === void 0) {
      const ch = String.fromCodePoint(cp);
      const l = ch.toLowerCase();
      const first = l.codePointAt(0);
      r = l === ch || l.length !== (first > 65535 ? 2 : 1) ? cp : first;
      if (lowerCache.size < 4096) lowerCache.set(cp, r);
    }
    return r;
  };
  var prepare = (s15, max) => {
    const src = s15.length > max * 2 ? s15.slice(0, max * 2) : s15;
    const cap = Math.min(src.length, max);
    const low = new Int32Array(cap);
    const orig = new Int32Array(cap);
    let starts = null;
    let n = 0;
    for (let i = 0; i < src.length && n < max; ) {
      let cp = src.charCodeAt(i);
      let w = 1;
      if (cp >= 55296 && cp <= 56319 && i + 1 < src.length) {
        const l = src.charCodeAt(i + 1);
        if (l >= 56320 && l <= 57343) {
          cp = (cp - 55296 << 10) + (l - 56320) + 65536;
          w = 2;
          if (!starts) starts = Array.from({ length: n }, (_2, k) => k);
        }
      }
      if (starts) starts.push(i);
      orig[n] = cp;
      low[n] = lowerCp(cp);
      n++;
      i += w;
    }
    return { low, orig, n, starts: starts ? Int32Array.from(starts) : null };
  };
  var bonusFor = (prev, cur) => {
    if (prev === 47) return SCORE_MATCH_SLASH;
    if (prev === 45 || prev === 95 || prev === 32 || prev === 58) return SCORE_MATCH_WORD;
    if (prev === 46) return SCORE_MATCH_DOT;
    if (prev >= 97 && prev <= 122 && cur >= 65 && cur <= 90) return SCORE_MATCH_CAPITAL;
    return 0;
  };
  var isSubsequence = (q2, t) => {
    const n = q2.length;
    if (n > t.n) return false;
    let i = 0;
    const low = t.low;
    for (let j2 = 0, m = t.n; j2 < m; j2++) if (low[j2] === q2[i]) {
      if (++i === n) return true;
    }
    return false;
  };
  var bufD = new Float64Array(0);
  var bufM = new Float64Array(0);
  var bufB = new Float64Array(0);
  var best = (q2, t) => {
    const n = q2.length;
    const low = t.low;
    let lo2 = 0;
    while (low[lo2] !== q2[0]) lo2++;
    let hi2 = t.n - 1;
    while (low[hi2] !== q2[n - 1]) hi2--;
    const w = hi2 - lo2 + 1;
    if (bufD.length < n * w) {
      bufD = new Float64Array(n * w);
      bufM = new Float64Array(n * w);
    }
    if (bufB.length < w) bufB = new Float64Array(w);
    const D2 = bufD;
    const M2 = bufM;
    for (let c = 0; c < w; c++) {
      const j2 = lo2 + c;
      bufB[c] = bonusFor(j2 === 0 ? 47 : t.orig[j2 - 1], t.orig[j2]);
    }
    for (let i = 0; i < n; i++) {
      const row = i * w;
      const prow = row - w;
      const qi2 = q2[i];
      const gap = i === n - 1 ? SCORE_GAP_TRAILING : SCORE_GAP_INNER;
      let prev = NEG;
      for (let c = 0; c < w; c++) {
        if (qi2 === low[lo2 + c]) {
          let s15 = NEG;
          if (i === 0) s15 = (lo2 + c) * SCORE_GAP_LEADING + bufB[c];
          else if (c > 0) {
            const a = M2[prow + c - 1] + bufB[c];
            const b2 = D2[prow + c - 1] + SCORE_MATCH_CONSECUTIVE;
            s15 = a > b2 ? a : b2;
          }
          D2[row + c] = s15;
          const ext = prev + gap;
          prev = s15 > ext ? s15 : ext;
        } else {
          D2[row + c] = NEG;
          prev += gap;
        }
        M2[row + c] = prev;
      }
    }
    const at2 = new Array(n);
    let required = false;
    for (let i = n - 1, c = w - 1; i >= 0; i--) {
      for (; c >= 0; c--) {
        const d = D2[i * w + c];
        if (d !== NEG && (required || d === M2[i * w + c])) {
          required = i > 0 && c > 0 && M2[i * w + c] === D2[(i - 1) * w + c - 1] + SCORE_MATCH_CONSECUTIVE;
          at2[i] = lo2 + c--;
          break;
        }
      }
    }
    return { score: M2[(n - 1) * w + w - 1], at: at2 };
  };
  var toPositions = (t, at2) => t.starts ? at2.map((k) => t.starts[k]) : at2.slice();
  var createSearcher = (items) => {
    const prepared = items.map((s15) => prepare(s15, MAX_MATCH_CHARS));
    const cache = /* @__PURE__ */ new Map();
    const search = (query, limit = 50) => {
      const q2 = prepare(query, MAX_QUERY_CHARS);
      if (q2.n === 0) return items.slice(0, limit).map((text, index) => ({ index, text, score: 0, positions: [] }));
      const qc = q2.low.subarray(0, q2.n);
      const key = String.fromCodePoint(...qc);
      let cand = null;
      let from = "";
      for (const [k, v3] of cache) if (k.length >= from.length && key.startsWith(k)) {
        cand = v3;
        from = k;
      }
      const matched = [];
      const found = [];
      const scan = (idx) => {
        const t = prepared[idx];
        if (!isSubsequence(qc, t)) return;
        matched.push(idx);
        found.push({ index: idx, score: best(qc, t).score });
      };
      if (cand) for (let k = 0; k < cand.length; k++) scan(cand[k]);
      else for (let idx = 0; idx < prepared.length; idx++) scan(idx);
      cache.delete(key);
      cache.set(key, Int32Array.from(matched));
      if (cache.size > CACHE_QUERIES) cache.delete(cache.keys().next().value);
      found.sort((a, b2) => b2.score - a.score || a.index - b2.index);
      return found.slice(0, limit).map(({ index, score }) => {
        const t = prepared[index];
        return { index, text: items[index], score, positions: toPositions(t, best(qc, t).at) };
      });
    };
    return { search, size: items.length };
  };
  var highlightParts = (text, positions) => {
    const parts = [];
    const set = new Set(positions);
    for (let i = 0; i < text.length; ) {
      const cp = text.codePointAt(i);
      const w = cp > 65535 ? 2 : 1;
      const hit = set.has(i);
      const piece = text.slice(i, i + w);
      const last = parts[parts.length - 1];
      if (last && last.hit === hit) last.text += piece;
      else parts.push({ text: piece, hit });
      i += w;
    }
    return parts;
  };

  // src/panel/histui.ts
  var MAX_SHOWN = 50;
  var IMMEDIATE_UP_TO = 1e3;
  var attachHistoryUi = (d) => {
    const { ta: ta2 } = d;
    const edit = ta2.parentElement;
    const ghost = document.createElement("div");
    ghost.className = "ghost";
    ghost.setAttribute("aria-hidden", "true");
    const typed = document.createElement("span");
    typed.className = "gt";
    const restEl = document.createElement("span");
    restEl.className = "gr";
    ghost.append(typed, restEl);
    edit.insertBefore(ghost, ta2);
    let composing = false;
    let current = null;
    const compute = () => ghostFor({
      value: ta2.value,
      selectionStart: ta2.selectionStart ?? 0,
      selectionEnd: ta2.selectionEnd ?? 0,
      composing,
      focused: document.activeElement === ta2,
      busy: d.isBusy(),
      browsing: d.isBrowsing()
    }, d.getHistory());
    const update = () => {
      current = compute();
      if (!current) {
        ghost.style.display = "none";
        typed.textContent = "";
        restEl.textContent = "";
        d.ghostHint.textContent = "";
        return;
      }
      typed.textContent = ta2.value;
      restEl.textContent = current.rest;
      ghost.style.display = "";
      ghost.scrollTop = ta2.scrollTop;
      d.ghostHint.textContent = "\u2192 or Tab accepts";
    };
    const accept = (g) => {
      ta2.value += g.rest;
      ta2.setSelectionRange(ta2.value.length, ta2.value.length);
      d.onReplaced();
      update();
    };
    ta2.addEventListener("input", update);
    ta2.addEventListener("keyup", update);
    ta2.addEventListener("click", update);
    ta2.addEventListener("focus", update);
    ta2.addEventListener("blur", update);
    ta2.addEventListener("scroll", () => {
      ghost.scrollTop = ta2.scrollTop;
    });
    ta2.addEventListener("compositionstart", () => {
      composing = true;
      update();
    });
    ta2.addEventListener("compositionend", () => {
      composing = false;
      update();
    });
    document.addEventListener("selectionchange", () => {
      if (document.activeElement === ta2) update();
    });
    const panel = document.createElement("div");
    panel.className = "hs";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Search history");
    panel.style.display = "none";
    const listId = `hs-list-${d.paneIndex}`;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "hs-q";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = "Search history\u2026";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", "Search the command history");
    input.setAttribute("aria-controls", listId);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    const list = document.createElement("ul");
    list.className = "hs-list";
    list.id = listId;
    list.setAttribute("role", "listbox");
    const foot = document.createElement("div");
    foot.className = "hs-foot";
    foot.setAttribute("role", "status");
    panel.append(input, list, foot);
    d.pane.append(panel);
    let results = [];
    let rendered = null;
    let searcher = null;
    let pending = false;
    let raf = 0;
    let timer;
    let sel = 0;
    let open = false;
    const optId = (i) => `hs-${d.paneIndex}-${i}`;
    const paintSel = () => {
      const items = list.children;
      for (let i = 0; i < items.length; i++) {
        const on2 = i === sel;
        items[i].setAttribute("aria-selected", String(on2));
        items[i].classList.toggle("on", on2);
      }
      if (results.length) {
        input.setAttribute("aria-activedescendant", optId(sel));
        items[sel]?.scrollIntoView({ block: "nearest" });
      } else input.removeAttribute("aria-activedescendant");
    };
    const choose = (i) => {
      const r = results[i];
      if (!r) return;
      close(false);
      ta2.value = r.text;
      ta2.focus();
      ta2.setSelectionRange(r.text.length, r.text.length);
      d.onReplaced();
      update();
    };
    const render = () => {
      const history2 = d.getHistory();
      if (rendered !== history2 || !searcher) searcher = createSearcher(history2);
      rendered = history2;
      results = searcher.search(input.value, MAX_SHOWN);
      sel = Math.min(sel, Math.max(0, results.length - 1));
      list.replaceChildren();
      results.forEach((r, i) => {
        const li2 = document.createElement("li");
        li2.id = optId(i);
        li2.setAttribute("role", "option");
        li2.setAttribute("aria-selected", "false");
        const nl = r.text.indexOf("\n");
        const first = nl < 0 ? r.text : r.text.slice(0, nl);
        for (const part of highlightParts(first, r.positions.filter((p) => p < first.length))) {
          if (part.hit) {
            const m = document.createElement("mark");
            m.textContent = part.text;
            li2.append(m);
          } else li2.append(document.createTextNode(part.text));
        }
        if (nl >= 0) {
          const more = document.createElement("span");
          more.className = "hs-more";
          more.textContent = ` \u23CE +${r.text.split("\n").length - 1}`;
          li2.append(more);
        }
        li2.addEventListener("mousedown", (e) => e.preventDefault());
        li2.addEventListener("click", () => choose(i));
        li2.addEventListener("mousemove", () => {
          if (sel !== i) {
            sel = i;
            paintSel();
          }
        });
        list.append(li2);
      });
      foot.textContent = history2.length === 0 ? "No commands yet." : results.length === 0 ? "No match." : `${results.length}${results.length === MAX_SHOWN ? "+" : ""} of ${history2.length.toLocaleString("en-US")} \xB7 \u2191\u2193 choose \xB7 \u23CE put in the editor \xB7 Esc close`;
      panel.classList.toggle("empty", results.length === 0);
      paintSel();
    };
    const openPanel = () => {
      if (open) return;
      d.onOpen?.();
      open = true;
      const v3 = ta2.value;
      input.value = v3 && !v3.includes("\n") ? v3 : "";
      sel = 0;
      panel.style.bottom = `${d.composer.offsetHeight + 4}px`;
      panel.style.display = "";
      input.setAttribute("aria-expanded", "true");
      render();
      input.focus();
      input.select();
    };
    function close(refocus = true) {
      if (!open) return;
      open = false;
      pending = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      panel.style.display = "none";
      input.setAttribute("aria-expanded", "false");
      if (refocus) ta2.focus();
    }
    const run2 = () => {
      if (!pending) return;
      pending = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      render();
    };
    const schedule = () => {
      if (d.getHistory().length <= IMMEDIATE_UP_TO) {
        render();
        return;
      }
      if (pending) return;
      pending = true;
      raf = requestAnimationFrame(run2);
      timer = setTimeout(run2, 80);
    };
    const flush = () => {
      if (pending) run2();
    };
    input.addEventListener("input", () => {
      sel = 0;
      schedule();
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const k = e.key;
      if (k === "Enter" || k === "ArrowUp" || k === "ArrowDown" || k === "PageUp" || k === "PageDown" || k === "Tab" || k === "Escape" || k.toLowerCase() === "r" && e.ctrlKey) flush();
      const move = (n) => {
        if (results.length) {
          sel = (sel + n + results.length) % results.length;
          paintSel();
        }
      };
      if (k === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (k === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (k === "PageDown") {
        e.preventDefault();
        move(Math.min(8, results.length - 1 - sel) || 1);
      } else if (k === "PageUp") {
        e.preventDefault();
        move(-Math.min(8, sel) || -1);
      } else if (k === "r" && e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        move(e.shiftKey ? -1 : 1);
      } else if (k === "Enter") {
        e.preventDefault();
        choose(sel);
      } else if (k === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (k === "Tab") e.preventDefault();
      else return;
      e.stopPropagation();
    });
    panel.addEventListener("focusout", (e) => {
      if (open && !panel.contains(e.relatedTarget)) close(false);
    });
    return {
      handleKeydown: (e) => {
        if (e.isComposing) return false;
        if ((e.key === "r" || e.key === "R") && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          openPanel();
          return true;
        }
        if (isAcceptKey(e)) {
          const g = compute();
          const action = e.key === "Tab" ? resolveTab(g) : resolveRight(g);
          if (action === "accept-ghost" && g) {
            e.preventDefault();
            accept(g);
            return true;
          }
        }
        return false;
      },
      update,
      refresh: () => {
        if (open && d.getHistory() !== rendered) render();
        update();
      },
      // redraw only when the history changed
      close: () => close(),
      isOpen: () => open
    };
  };

  // src/core/pins.ts
  var PINS_KEY = "pins1";
  var MAX_PINS = 200;
  var parsePins = (raw, boot2) => {
    const out = /* @__PURE__ */ new Map();
    if (typeof raw !== "object" || raw === null) return out;
    const r = raw;
    if (r.v !== 1 || r.boot !== boot2 || typeof r.sessions !== "object" || r.sessions === null) return out;
    let left = MAX_PINS;
    for (const [sid, ids] of Object.entries(r.sessions)) {
      if (!/^s\d{1,6}$/.test(sid) || !Array.isArray(ids)) continue;
      const set = /* @__PURE__ */ new Set();
      for (const id of ids) {
        if (left > 0 && Number.isInteger(id) && id > 0 && id < 1e9 && !set.has(id)) {
          set.add(id);
          left--;
        }
      }
      if (set.size) out.set(sid, set);
    }
    return out;
  };
  var serializePins = (pins, live, boot2) => {
    const sessions = {};
    let left = MAX_PINS;
    for (const [sid, ids] of live) {
      const mine = pins.get(sid);
      if (!mine || left <= 0) continue;
      const kept = [...new Set(ids)].filter((id) => mine.has(id)).sort((a, b2) => b2 - a).slice(0, left);
      if (!kept.length) continue;
      sessions[sid] = kept.reverse();
      left -= kept.length;
    }
    return { v: 1, boot: boot2, sessions };
  };
  var insertBefore = (siblings, id) => siblings.find((s15) => s15 > id) ?? null;
  var prunePins = (pins, live) => {
    const dropped = [];
    for (const id of [...pins]) if (!live.has(id)) {
      pins.delete(id);
      dropped.push(id);
    }
    return dropped;
  };
  var pinSection = (count) => ({ label: count > 0 ? `Pinned \xB7 ${count}` : "Pinned", visible: count > 0 });
  var COMPACT_KEY = "compact1";
  var parseCompact = (raw) => typeof raw === "object" && raw !== null && raw.v === 1 && raw.on === true;
  var serializeCompact = (on2) => ({ v: 1, on: on2 });

  // src/core/filter.ts
  var MAX_QUERY = 200;
  var FILTER_SHOW = 2e3;
  var FILTER_SHOW_ALL = 2e4;
  var CONTEXT_CHOICES = [0, 2, 5];
  var cleanQuery = (text) => {
    const t = wellFormed(text.replace(/[\r\n]+/g, " "));
    return t.length > MAX_QUERY ? safeHead(t, MAX_QUERY) : t;
  };
  var makeMatcher = (q2) => {
    const text = cleanQuery(q2.text);
    if (text === "") return null;
    if (q2.cs) return (line) => line.length >= text.length && line.includes(text);
    const needle = text.toLowerCase();
    if (needle === needle.toUpperCase()) return (line) => line.length >= needle.length && line.includes(needle);
    return (line) => line.toLowerCase().includes(needle);
  };
  var createScanner = (q2) => {
    const test = makeMatcher(q2);
    const matches = [];
    let scanned = 0;
    return {
      matches,
      get scanned() {
        return scanned;
      },
      rewind: (from) => {
        if (!(from < scanned)) return;
        scanned = Math.max(0, from);
        while (matches.length && matches[matches.length - 1] >= scanned) matches.pop();
      },
      run: (count, lineAt, budgetMs, now = () => Date.now()) => {
        if (!test) {
          scanned = count;
          return true;
        }
        const t0 = now();
        let i = scanned;
        let n = 0;
        for (; i < count; i++) {
          const line = lineAt(i);
          if (test(line)) matches.push(i);
          n += line.length > 2e4 ? 64 : 1;
          if (n >= 128) {
            n = 0;
            if (now() - t0 >= budgetMs) {
              i++;
              break;
            }
          }
        }
        scanned = Math.min(i, count);
        return scanned >= count;
      }
    };
  };
  var visibleRows = (matches, count, context, limit) => {
    const ctx = Math.max(0, Math.floor(context));
    const cap = Math.max(1, limit);
    if (!matches.length) return { rows: [], hidden: 0, shownMatches: 0 };
    const ranges = [];
    let used = 0;
    let kept = 0;
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      const lo2 = Math.max(0, m - ctx);
      const hi2 = Math.min(count - 1, m + ctx);
      const last = ranges[ranges.length - 1];
      let add;
      if (last && hi2 >= last[0] - 1) add = Math.max(0, last[0] - lo2);
      else add = hi2 - lo2 + 1;
      if (used + add > cap && kept > 0) break;
      if (last && hi2 >= last[0] - 1) last[0] = Math.min(last[0], lo2);
      else ranges.push([lo2, hi2]);
      used += add;
      kept++;
    }
    const mine = /* @__PURE__ */ new Set();
    for (let i = matches.length - kept; i < matches.length; i++) mine.add(matches[i]);
    const rows = [];
    for (let r = ranges.length - 1; r >= 0; r--) {
      const [lo2, hi2] = ranges[r];
      if (ctx > 0 && rows.length) rows.push({ row: -1, kind: "gap" });
      for (let k = lo2; k <= hi2; k++) rows.push({ row: k, kind: mine.has(k) ? "match" : "ctx" });
    }
    return { rows, hidden: matches.length - kept, shownMatches: kept };
  };
  var countLabel = (matched, total) => `${matched.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${total === 1 ? "line" : "lines"}`;

  // src/panel/filterui.ts
  var SLICE_MS = 8;
  var RENDER_EVERY_MS = 150;
  var TYPE_DEBOUNCE_MS = 150;
  var attachBlockFilter = (d) => {
    const bar = document.createElement("div");
    bar.className = "fbar";
    bar.style.display = "none";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "fq";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = "Filter lines\u2026";
    input.setAttribute("aria-label", "Filter the lines of this block");
    const cs2 = document.createElement("button");
    cs2.type = "button";
    cs2.className = "fb";
    cs2.textContent = "Aa";
    cs2.title = "Match case";
    cs2.setAttribute("aria-pressed", "false");
    const ctx = document.createElement("button");
    ctx.type = "button";
    ctx.className = "fb";
    const count = document.createElement("span");
    count.className = "fcount";
    count.setAttribute("role", "status");
    const x = document.createElement("button");
    x.type = "button";
    x.className = "fb fx";
    x.textContent = "\xD7";
    x.title = "Close the filter (Esc)";
    x.setAttribute("aria-label", "Close the filter");
    bar.append(input, cs2, ctx, count, x);
    for (const b2 of [cs2, ctx, x]) b2.addEventListener("mousedown", (e) => e.preventDefault());
    const flines = document.createElement("div");
    flines.className = "flines";
    const fmore = document.createElement("div");
    fmore.className = "fmore";
    fmore.style.display = "none";
    const rowsEl = document.createElement("div");
    rowsEl.className = "frows";
    flines.append(fmore, rowsEl);
    let cased = false;
    let ctxIdx = 0;
    let showAll = false;
    let query = "";
    let scanner = null;
    let sliceTimer;
    let renderTimer;
    let typeTimer;
    let lastRender = 0;
    let scanning = false;
    let disposed = false;
    const paintButtons = () => {
      cs2.setAttribute("aria-pressed", String(cased));
      cs2.classList.toggle("on", cased);
      const c = CONTEXT_CHOICES[ctxIdx];
      ctx.textContent = `\xB1${c}`;
      ctx.title = c === 0 ? "Show only the matching lines (click to add context lines around them)" : `Showing ${c} lines of context around each match (click to change)`;
      ctx.classList.toggle("on", c > 0);
    };
    paintButtons();
    const lineAt = (i) => d.view.lineText(i);
    const render = () => {
      clearTimeout(renderTimer);
      renderTimer = void 0;
      if (disposed || !scanner || d.isCollapsed()) return;
      lastRender = Date.now();
      const total = d.view.lineCount();
      const m = scanner.matches;
      const shown = visibleRows(m, total, CONTEXT_CHOICES[ctxIdx], showAll ? FILTER_SHOW_ALL : FILTER_SHOW);
      const atEnd = d.out.scrollHeight - d.out.scrollTop - d.out.clientHeight < 40;
      const frag = document.createDocumentFragment();
      for (const r of shown.rows) {
        const row = document.createElement("div");
        if (r.kind === "gap") {
          row.className = "fl gap";
          row.textContent = "\u22EF";
        } else {
          row.className = r.kind === "ctx" ? "fl ctx" : "fl";
          row.dataset.r = String(r.row);
          row.innerHTML = d.view.lineHtml(r.row);
        }
        frag.append(row);
      }
      rowsEl.replaceChildren(frag);
      count.textContent = `${countLabel(m.length, total)}${scanning ? " \xB7 searching\u2026" : ""}`;
      if (shown.hidden > 0) {
        fmore.replaceChildren();
        fmore.append(document.createTextNode(`\u2026 ${shown.hidden.toLocaleString("en-US")} earlier matching lines not shown`));
        if (!showAll && m.length > FILTER_SHOW) {
          fmore.append(document.createTextNode(" \xB7 "));
          const b2 = document.createElement("button");
          b2.type = "button";
          b2.textContent = `show up to ${FILTER_SHOW_ALL.toLocaleString("en-US")}`;
          fmore.append(b2);
        }
        fmore.style.display = "";
      } else fmore.style.display = "none";
      if (m.length === 0 && !scanning) {
        rowsEl.textContent = "";
        const none = document.createElement("div");
        none.className = "fnone";
        none.textContent = "No line matches.";
        rowsEl.append(none);
      }
      if (atEnd) d.out.scrollTop = d.out.scrollHeight;
    };
    const renderSoon = () => {
      if (renderTimer !== void 0) return;
      renderTimer = setTimeout(render, Math.max(0, RENDER_EVERY_MS - (Date.now() - lastRender)));
    };
    const step = () => {
      sliceTimer = void 0;
      if (disposed || !scanner || d.isCollapsed()) return;
      scanning = !scanner.run(d.view.lineCount(), lineAt, SLICE_MS);
      if (scanning) {
        sliceTimer = setTimeout(step, 0);
        renderSoon();
      } else render();
    };
    const kick = () => {
      if (sliceTimer === void 0) sliceTimer = setTimeout(step, 0);
    };
    const activate = (q2) => {
      query = q2;
      showAll = false;
      scanner = createScanner({ text: q2, cs: cased });
      d.view.touchedFrom = Number.POSITIVE_INFINITY;
      d.out.classList.add("filtering");
      rowsEl.replaceChildren();
      clearTimeout(sliceTimer);
      sliceTimer = void 0;
      scanning = true;
      kick();
    };
    const deactivate = () => {
      query = "";
      scanner = null;
      scanning = false;
      clearTimeout(sliceTimer);
      sliceTimer = void 0;
      clearTimeout(renderTimer);
      renderTimer = void 0;
      d.out.classList.remove("filtering");
      rowsEl.replaceChildren();
      fmore.style.display = "none";
      count.textContent = "";
    };
    const apply = () => {
      const q2 = cleanQuery(input.value);
      if (q2 === "") {
        deactivate();
        return;
      }
      activate(q2);
    };
    input.addEventListener("input", () => {
      clearTimeout(typeTimer);
      typeTimer = setTimeout(apply, TYPE_DEBOUNCE_MS);
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        api.close();
      } else if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(typeTimer);
        apply();
      }
    });
    cs2.addEventListener("click", () => {
      cased = !cased;
      paintButtons();
      if (query !== "") apply();
    });
    ctx.addEventListener("click", () => {
      ctxIdx = (ctxIdx + 1) % CONTEXT_CHOICES.length;
      paintButtons();
      if (scanner) render();
    });
    x.addEventListener("click", () => api.close());
    fmore.addEventListener("click", (e) => {
      if (e.target.closest("button")) {
        showAll = true;
        render();
      }
    });
    const api = {
      bar,
      flines,
      open: () => {
        if (d.isCollapsed()) d.expand();
        bar.style.display = "";
        input.focus();
        input.select();
      },
      close: () => {
        clearTimeout(typeTimer);
        input.value = "";
        deactivate();
        bar.style.display = "none";
      },
      isOpen: () => bar.style.display !== "none",
      isActive: () => scanner !== null,
      onOutput: () => {
        if (!scanner || d.isCollapsed()) return;
        scanner.rewind(Math.min(d.view.touchedFrom, scanner.scanned));
        d.view.touchedFrom = Number.POSITIVE_INFINITY;
        kick();
      },
      onShown: () => {
        if (scanner) {
          scanner.rewind(Math.min(d.view.touchedFrom, scanner.scanned));
          d.view.touchedFrom = Number.POSITIVE_INFINITY;
          kick();
          render();
        }
      },
      dispose: () => {
        disposed = true;
        clearTimeout(sliceTimer);
        clearTimeout(renderTimer);
        clearTimeout(typeTimer);
      }
    };
    return api;
  };

  // src/core/search.ts
  var MAX_HITS = 500;
  var MAX_PER_BLOCK = 100;
  var searchBlocks = (blocks, q2, maxHits = MAX_HITS, budgetMs = 400, now = () => Date.now(), perBlock = MAX_PER_BLOCK) => {
    const out = { hits: [], perBlock: /* @__PURE__ */ new Map(), truncated: /* @__PURE__ */ new Set(), capped: false, omittedBlocks: 0, partial: false };
    const test = makeMatcher(q2);
    if (!test) return out;
    const t0 = now();
    let n = 0;
    const newestFirst = [...blocks].sort((x, y) => y.id - x.id);
    const groups = [];
    let total = 0;
    for (let bi2 = 0; bi2 < newestFirst.length; bi2++) {
      const b2 = newestFirst[bi2];
      if (total >= maxHits) {
        out.capped = true;
        out.omittedBlocks = newestFirst.length - bi2;
        break;
      }
      const room = Math.min(perBlock, maxHits - total);
      const mine = [];
      let cut = false;
      for (let i = b2.count - 1; i >= 0; i--) {
        const line = b2.lineAt(i);
        n += line.length > 2e4 ? 64 : 1;
        if (n >= 128) {
          n = 0;
          if (now() - t0 >= budgetMs) {
            out.partial = true;
            out.omittedBlocks = newestFirst.length - bi2 - 1;
            bi2 = newestFirst.length;
            break;
          }
        }
        if (!test(line)) continue;
        if (mine.length >= room) {
          cut = true;
          break;
        }
        mine.push({ id: b2.id, row: i });
      }
      if (mine.length) {
        groups.push(mine);
        total += mine.length;
        if (cut) out.truncated.add(b2.id);
      }
      if (out.partial) break;
    }
    for (let g = groups.length - 1; g >= 0; g--) {
      out.perBlock.set(groups[g][0].id, groups[g].length);
      for (let k = groups[g].length - 1; k >= 0; k--) out.hits.push(groups[g][k]);
    }
    return out;
  };
  var startIndex = (hits) => hits.length - 1;
  var stepIndex = (cur, length, dir) => length <= 0 ? -1 : cur < 0 ? dir === 1 ? 0 : length - 1 : (cur + dir + length) % length;
  var keepIndex = (old, hits) => {
    if (!hits.length) return -1;
    if (!old) return hits.length - 1;
    const at2 = hits.findIndex((h2) => h2.id > old.id || h2.id === old.id && h2.row >= old.row);
    return at2 === -1 ? hits.length - 1 : at2;
  };
  var hitsLabel = (cur, r) => {
    if (!r.hits.length) return r.omittedBlocks > 0 ? `No match in the newest blocks \xB7 ${r.omittedBlocks} older not searched` : "No match";
    const cut = r.truncated.size > 0 || r.capped || r.partial;
    const parts = [`${cur + 1} of ${r.hits.length.toLocaleString("en-US")}${cut ? "+" : ""}`, `${r.perBlock.size} ${r.perBlock.size === 1 ? "block" : "blocks"}`];
    if (r.truncated.size > 0) parts.push(`newest ${MAX_PER_BLOCK} per block`);
    if (r.omittedBlocks > 0) parts.push(`${r.omittedBlocks} older ${r.omittedBlocks === 1 ? "block" : "blocks"} not searched`);
    return parts.join(" \xB7 ");
  };

  // src/panel/searchui.ts
  var attachPaneSearch = (d) => {
    const bar = document.createElement("div");
    bar.className = "psearch";
    bar.style.display = "none";
    bar.setAttribute("role", "search");
    const input = document.createElement("input");
    input.type = "text";
    input.className = "sq";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = "Find in blocks\u2026";
    input.setAttribute("aria-label", "Find in the output of the blocks of this tab");
    const mk = (cls, text, title) => {
      const b2 = document.createElement("button");
      b2.type = "button";
      b2.className = `fb ${cls}`;
      b2.textContent = text;
      b2.title = title;
      b2.setAttribute("aria-label", title);
      b2.addEventListener("mousedown", (e) => e.preventDefault());
      return b2;
    };
    const cs2 = mk("cs", "Aa", "Match case");
    cs2.setAttribute("aria-pressed", "false");
    const older = mk("up", "\u2191", "Older match (Enter)");
    const newer = mk("down", "\u2193", "Newer match (Shift+Enter)");
    const count = document.createElement("span");
    count.className = "fcount";
    count.setAttribute("role", "status");
    const x = mk("fx", "\xD7", "Close the search (Esc)");
    bar.append(input, cs2, older, newer, count, x);
    d.after.after(bar);
    let result = null;
    let cur = -1;
    let cased = false;
    let typeTimer;
    let freshTimer;
    let open = false;
    const label = () => {
      count.textContent = !result || input.value === "" ? "" : hitsLabel(cur, result);
      older.disabled = newer.disabled = !result || result.hits.length === 0;
    };
    const run2 = (go2) => {
      if (!open) return;
      const q2 = input.value;
      if (q2 === "") {
        result = null;
        cur = -1;
        d.show(null);
        d.goto(null);
        label();
        return;
      }
      const before = result && cur >= 0 ? result.hits[cur] : void 0;
      result = searchBlocks(d.blocks(), { text: q2, cs: cased });
      cur = go2 ? startIndex(result.hits) : keepIndex(before, result.hits);
      d.show(result);
      label();
      if (go2) d.goto(cur >= 0 ? result.hits[cur] : null);
    };
    const step = (dir) => {
      if (!result || !result.hits.length) return;
      cur = stepIndex(cur, result.hits.length, dir);
      label();
      d.goto(result.hits[cur]);
    };
    input.addEventListener("input", () => {
      clearTimeout(typeTimer);
      typeTimer = setTimeout(() => {
        typeTimer = void 0;
        run2(true);
      }, 150);
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        api.close();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (typeTimer !== void 0) {
          clearTimeout(typeTimer);
          typeTimer = void 0;
          run2(true);
        } else step(e.shiftKey ? 1 : -1);
      }
    });
    cs2.addEventListener("click", () => {
      cased = !cased;
      cs2.setAttribute("aria-pressed", String(cased));
      cs2.classList.toggle("on", cased);
      run2(true);
    });
    older.addEventListener("click", () => step(-1));
    newer.addEventListener("click", () => step(1));
    x.addEventListener("click", () => api.close());
    const api = {
      bar,
      open: () => {
        open = true;
        bar.style.display = "";
        d.onToggle?.();
        input.focus();
        input.select();
        if (input.value !== "") run2(true);
      },
      close: () => {
        clearTimeout(typeTimer);
        clearTimeout(freshTimer);
        typeTimer = freshTimer = void 0;
        open = false;
        bar.style.display = "none";
        result = null;
        cur = -1;
        d.show(null);
        d.goto(null);
        d.onToggle?.();
      },
      isOpen: () => open,
      refreshSoon: () => {
        if (!open || input.value === "") return;
        clearTimeout(freshTimer);
        freshTimer = setTimeout(() => {
          freshTimer = void 0;
          run2(false);
        }, 400);
      },
      tabChanged: () => {
        if (open && input.value !== "") run2(false);
      },
      refreshNow: () => {
        if (!open) return;
        clearTimeout(freshTimer);
        freshTimer = void 0;
        run2(false);
      }
    };
    return api;
  };

  // src/core/saved.ts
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
  var isSafeTime = (v3) => typeof v3 === "number" && Number.isSafeInteger(v3) && v3 >= 0 && v3 < 4e15;
  var parseItem = (v3) => {
    if (typeof v3 !== "object" || v3 === null || Array.isArray(v3)) return null;
    const o2 = v3;
    if (typeof o2.id !== "string" || !ID_RE.test(o2.id)) return null;
    const c = checkInput(o2.name, o2.command);
    if (!c.ok) return null;
    const createdAt = isSafeTime(o2.createdAt) ? o2.createdAt : 0;
    const updatedAt = isSafeTime(o2.updatedAt) ? o2.updatedAt : createdAt;
    return { id: o2.id, name: c.name, command: c.command, createdAt, updatedAt };
  };
  var parseSavedAnswer = (v3) => {
    if (typeof v3 !== "object" || v3 === null) return null;
    const o2 = v3;
    if (!Array.isArray(o2.commands) || typeof o2.persistent !== "boolean") return null;
    const commands = [];
    for (const item of o2.commands.slice(0, MAX_SAVED)) {
      const p = parseItem(item);
      if (p) commands.push(p);
    }
    return { commands, persistent: o2.persistent, bad: typeof o2.bad === "number" && Number.isSafeInteger(o2.bad) && o2.bad > 0 ? Math.min(o2.bad, 1e3) : 0 };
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
  var secretHints = (command) => {
    const text = command.length > COMMAND_MAX ? command.slice(0, COMMAND_MAX) : command;
    const out = [];
    for (const p of SECRET_PATTERNS) if (p.re.test(text)) out.push(p.what);
    return out;
  };
  var previewCommand = (command, max = 120) => {
    const one = command.replace(/\n/g, " \u21B5 ").replace(/\t/g, " ");
    return one.length <= max ? one : `${one.slice(0, max - 1)}\u2026`;
  };
  var normalizeNewlines = (text) => text.replace(/\r\n?/g, "\n");
  var PALETTE_MAX = 60;
  var moreLabel = (total, shown) => total > shown ? `${total - shown} more \u2014 type to search` : "";

  // src/core/params.ts
  var NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/;
  var MAX_PARAMS = 20;
  var MAX_DEFAULT = 200;
  var MAX_VALUE = 2e3;
  var WINDOW = 32 + 1 + MAX_DEFAULT + 8;
  var CONTROL = /[\u0000-\u001f\u007f]/;
  var parseTemplate = (text) => {
    const tokens = [];
    const literals = [];
    let buf = "";
    let i = 0;
    let close = -2;
    const flush = () => {
      if (buf) {
        tokens.push({ t: "text", s: buf });
        buf = "";
      }
    };
    while (i < text.length) {
      const k = text.indexOf("{{", i);
      if (k === -1) {
        buf += text.slice(i);
        break;
      }
      if (k > i && text.charCodeAt(k - 1) === 92) {
        buf += text.slice(i, k - 1) + "{{";
        i = k + 2;
        continue;
      }
      if (k > i) buf += text.slice(i, k);
      if (close !== -1 && close < k + 2) close = text.indexOf("}}", k + 2);
      if (close === -1 || close - (k + 2) > WINDOW) {
        buf += "{";
        i = k + 1;
        continue;
      }
      const inner = text.slice(k + 2, close);
      const eq = inner.indexOf("=");
      const name = eq === -1 ? inner : inner.slice(0, eq);
      const def = eq === -1 ? null : inner.slice(eq + 1);
      if (NAME_RE.test(name) && (def === null || def.length <= MAX_DEFAULT && !CONTROL.test(def) && !def.includes("{{"))) {
        flush();
        tokens.push({ t: "param", name, def, start: k, end: close + 2, raw: text.slice(k, close + 2) });
        i = close + 2;
      } else {
        if (literals.length < 20 && inner.length > 0 && !inner.includes("{{") && !CONTROL.test(inner)) literals.push(text.slice(k, close + 2));
        buf += "{";
        i = k + 1;
      }
    }
    flush();
    return { tokens, literals };
  };
  var extractParams = (text) => {
    const out = /* @__PURE__ */ new Map();
    for (const t of parseTemplate(text).tokens) {
      if (t.t !== "param") continue;
      const have = out.get(t.name);
      if (!have) out.set(t.name, { name: t.name, def: t.def });
      else if (have.def === null && t.def !== null) have.def = t.def;
    }
    return [...out.values()];
  };
  var templateIssues = (text) => {
    const { tokens, literals } = parseTemplate(text);
    const issues = [];
    const defs = /* @__PURE__ */ new Map();
    const bad = /* @__PURE__ */ new Set();
    for (const t of tokens) {
      if (t.t !== "param") continue;
      if (defs.has(t.name) && t.def !== null && defs.get(t.name) !== null && defs.get(t.name) !== t.def) bad.add(t.name);
      if (!defs.has(t.name) || defs.get(t.name) === null) defs.set(t.name, t.def);
    }
    if (defs.size > MAX_PARAMS) issues.push({ kind: "too-many", count: defs.size });
    for (const name of bad) issues.push({ kind: "conflicting-defaults", name });
    for (const l of literals) issues.push({ kind: "not-a-parameter", text: l });
    return issues;
  };
  var checkValue = (value) => {
    if (value.length > MAX_VALUE) return "too-long";
    if (value.includes("\n") || value.includes("\r") || value.includes("\u2028") || value.includes("\u2029")) return "line-break";
    if (CONTROL.test(value)) return "control";
    return null;
  };
  var valueMessage = (p) => p === "line-break" ? "A value cannot contain a line break (it would run as another command)." : p === "control" ? "A value cannot contain control characters (tabs, escapes\u2026)." : `A value can have at most ${MAX_VALUE} characters.`;
  var findPlaceholders = (text, names2) => {
    const out = [];
    for (const t of parseTemplate(text).tokens) if (t.t === "param" && names2.has(t.name)) out.push({ name: t.name, start: t.start, end: t.end });
    return out;
  };
  var toEditorText = (template) => {
    const names2 = /* @__PURE__ */ new Set();
    let text = "";
    for (const t of parseTemplate(template).tokens) {
      if (t.t === "text") text += t.s;
      else {
        text += t.raw;
        names2.add(t.name);
      }
    }
    return { text, names: names2 };
  };
  var stepPlaceholder = (list, selStart, selEnd, dir) => {
    if (!list.length) return null;
    if (dir === 1) return list.find((p) => p.start >= selEnd && !(p.start === selStart && p.end === selEnd)) ?? list[0];
    for (let i = list.length - 1; i >= 0; i--) if (list[i].end <= selStart) return list[i];
    return list[list.length - 1];
  };
  var fillDefaults = (text, names2) => {
    const open = [];
    let out = "";
    let filled = 0;
    let last = 0;
    for (const t of parseTemplate(text).tokens) {
      if (t.t === "text") continue;
      if (!names2.has(t.name)) continue;
      out += text.slice(last, t.start);
      last = t.end;
      if (t.def !== null) {
        out += t.def;
        filled++;
      } else {
        out += t.raw;
        if (!open.includes(t.name)) open.push(t.name);
      }
    }
    return { text: out + text.slice(last), open, filled };
  };

  // src/panel/savedui.ts
  var attachSavedUi = (d) => {
    const root = document.createElement("div");
    root.className = "sp";
    root.style.display = "none";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Saved commands");
    d.pane.append(root);
    let open = false;
    let mode = "list";
    let query = "";
    let sel = 0;
    let shown = [];
    let hidden = 0;
    let confirmId = null;
    let form = null;
    let searchKey = "";
    let searcher = null;
    const id = (s15) => `sp-${d.paneIndex}-${s15}`;
    const el4 = (tag, cls = "", text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== void 0) n.textContent = text;
      return n;
    };
    const button2 = (label, cls, onClick, title) => {
      const b2 = el4("button", cls, label);
      b2.type = "button";
      if (title) {
        b2.title = title;
        b2.setAttribute("aria-label", title);
      }
      b2.addEventListener("mousedown", (e) => e.preventDefault());
      b2.addEventListener("click", onClick);
      return b2;
    };
    const place = () => {
      root.style.bottom = `${d.composer.offsetHeight + 4}px`;
    };
    const close = () => {
      if (!open) return;
      open = false;
      form = null;
      confirmId = null;
      root.style.display = "none";
      root.replaceChildren();
      d.onToggle(false);
    };
    const closeAndFocus = () => {
      close();
      d.ta.focus();
    };
    const compute = () => {
      const cmds = d.state().commands;
      const key = cmds.map((c) => `${c.id}\0${c.name}\0${c.updatedAt}`).join("");
      if (key !== searchKey || !searcher) {
        searchKey = key;
        searcher = createSearcher(cmds.map((c) => `${c.name}  ${c.command.split("\n")[0].slice(0, 120)}`));
      }
      const all = searcher.search(query, cmds.length || 1);
      const r = all.slice(0, PALETTE_MAX);
      shown = r.map((x) => cmds[x.index]);
      hidden = all.length - r.length;
      return r;
    };
    const markName = (parent, name, positions) => {
      const on2 = new Set(positions.filter((p) => p < name.length));
      if (!on2.size) {
        parent.textContent = name;
        return;
      }
      let run2 = "";
      let hot = false;
      const flush = () => {
        if (!run2) return;
        if (hot) {
          const m = document.createElement("mark");
          m.textContent = run2;
          parent.append(m);
        } else parent.append(document.createTextNode(run2));
        run2 = "";
      };
      for (let i = 0; i < name.length; i++) {
        const h2 = on2.has(i);
        if (h2 !== hot) {
          flush();
          hot = h2;
        }
        run2 += name[i];
      }
      flush();
    };
    const renderList = () => {
      root.replaceChildren();
      const st2 = d.state();
      const head = el4("div", "sp-head");
      const input = el4("input", "sp-q");
      input.type = "text";
      input.placeholder = "Search saved commands\u2026";
      input.value = query;
      input.spellcheck = false;
      input.autocomplete = "off";
      input.setAttribute("aria-label", "Search saved commands");
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-expanded", "true");
      input.setAttribute("aria-controls", id("list"));
      input.setAttribute("aria-autocomplete", "list");
      head.append(input, button2("New", "sp-btn", () => openForm({ name: "", command: "" }, "list"), "Save a new command"), button2("\xD7", "sp-btn sp-x", closeAndFocus, "Close (Esc)"));
      const list = el4("ul", "sp-list");
      list.id = id("list");
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", "Saved commands");
      const results = compute();
      if (sel >= shown.length) sel = Math.max(0, shown.length - 1);
      shown.forEach((c, i) => {
        const li2 = el4("li");
        li2.id = id(`o${i}`);
        li2.setAttribute("role", "option");
        li2.setAttribute("aria-selected", String(i === sel));
        if (i === sel) li2.classList.add("on");
        if (confirmId === c.id) {
          li2.classList.add("asking");
          li2.append(el4("span", "sp-ask", `Delete \u201C${c.name.length > 40 ? `${c.name.slice(0, 39)}\u2026` : c.name}\u201D?`));
          li2.append(button2("Delete", "sp-btn sp-danger", () => {
            confirmId = null;
            void d.del(c.id).then((ok) => {
              if (!ok) toastIn("Could not delete");
            });
          }), button2("Keep", "sp-btn", () => {
            confirmId = null;
            renderList();
            input.focus();
          }));
          list.append(li2);
          return;
        }
        const main = el4("div", "sp-main");
        const name = el4("span", "sp-name");
        markName(name, c.name, results[i]?.positions ?? []);
        const params = extractParams(c.command);
        main.append(name);
        for (const p of params.slice(0, 6)) main.append(el4("span", "sp-param", p.def !== null ? `${p.name}=${p.def.length > 12 ? `${p.def.slice(0, 11)}\u2026` : p.def}` : p.name));
        if (params.length > 6) main.append(el4("span", "sp-param", `+${params.length - 6}`));
        const cmd = el4("div", "sp-cmd", previewCommand(c.command, 160));
        const acts = el4("span", "sp-acts");
        acts.append(
          button2("Edit", "sp-btn", () => openForm({ id: c.id, name: c.name, command: c.command }, "list"), `Edit \u201C${c.name}\u201D`),
          button2("Delete", "sp-btn", () => {
            confirmId = c.id;
            renderList();
          }, `Delete \u201C${c.name}\u201D`)
        );
        li2.append(main, acts, cmd);
        li2.addEventListener("mousedown", (e) => {
          if (!e.target.closest("button")) e.preventDefault();
        });
        li2.addEventListener("click", (e) => {
          if (!e.target.closest("button")) choose(i);
        });
        li2.addEventListener("mousemove", () => {
          if (sel !== i) {
            sel = i;
            paintSel();
          }
        });
        list.append(li2);
      });
      const more = moreLabel(shown.length + hidden, shown.length);
      if (more) {
        const li2 = el4("li", "sp-more", more);
        li2.setAttribute("role", "presentation");
        list.append(li2);
      }
      if (!shown.length) {
        const msg = !st2.loaded ? "Loading\u2026" : st2.error ? st2.error : st2.commands.length ? "No saved command matches." : "Nothing saved yet. Use \u201CNew\u201D, or the bookmark button of a block, to save a command. Parts like {{name}} or {{name=default}} become parameters.";
        list.append(el4("li", "sp-empty", msg));
      }
      const foot = el4("div", "sp-foot");
      foot.append(el4("span", "", "\u2191 \u2193 choose \xB7 Enter puts it in the editor (does not run it) \xB7 Esc closes"));
      if (st2.loaded && !st2.persistent) foot.append(el4("span", "sp-warn", "Not kept: the service has no data folder, so these are lost when it stops."));
      if (st2.bad > 0) foot.append(el4("span", "sp-warn", "A damaged saved-commands file was set aside (saved.json.bad); the rest was kept."));
      root.append(head, list, foot);
      input.addEventListener("input", () => {
        query = input.value;
        sel = 0;
        confirmId = null;
        renderList();
        const q2 = root.querySelector(".sp-q");
        q2.focus();
        q2.setSelectionRange(q2.value.length, q2.value.length);
      });
      input.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (shown.length) {
            sel = (sel + 1) % shown.length;
            paintSel();
          }
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          if (shown.length) {
            sel = (sel - 1 + shown.length) % shown.length;
            paintSel();
          }
          return;
        }
        if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          if (confirmId === null) choose(sel);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (confirmId !== null) {
            confirmId = null;
            renderList();
            root.querySelector(".sp-q").focus();
          } else closeAndFocus();
        }
      });
      place();
      paintSel();
    };
    const paintSel = () => {
      const list = root.querySelector(".sp-list");
      const input = root.querySelector(".sp-q");
      if (!list || !input) return;
      for (let i = 0; i < list.children.length; i++) {
        const li2 = list.children[i];
        if (li2.getAttribute("role") !== "option") continue;
        li2.setAttribute("aria-selected", String(i === sel));
        li2.classList.toggle("on", i === sel);
      }
      list.children[sel]?.scrollIntoView({ block: "nearest" });
      if (shown.length) input.setAttribute("aria-activedescendant", id(`o${sel}`));
      else input.removeAttribute("aria-activedescendant");
    };
    const choose = (i) => {
      const c = shown[i];
      if (!c) return;
      closeAndFocus();
      d.choose(c);
    };
    const toastIn = (text) => {
      const n = root.querySelector(".sp-foot");
      if (n) n.append(el4("span", "sp-warn", text));
    };
    const renderForm = () => {
      const f = form;
      if (!f) return;
      root.replaceChildren();
      const title = el4("div", "sp-title", f.id ? "Edit saved command" : "Save a command");
      const nameIn = el4("input", "sp-in");
      nameIn.type = "text";
      nameIn.maxLength = NAME_MAX + 20;
      nameIn.value = f.name;
      nameIn.placeholder = "Name (e.g. \u201CDeploy to staging\u201D)";
      nameIn.setAttribute("aria-label", "Name");
      nameIn.spellcheck = false;
      const cmdIn = el4("textarea", "sp-ta");
      cmdIn.rows = Math.min(6, Math.max(2, f.command.split("\n").length));
      cmdIn.value = f.command;
      cmdIn.placeholder = "Command. Write {{name}} or {{name=default}} where a value goes; \\{{ is a literal {{";
      cmdIn.spellcheck = false;
      cmdIn.setAttribute("aria-label", "Command");
      cmdIn.setAttribute("autocapitalize", "off");
      const info = el4("div", "sp-info");
      const warn = el4("div", "sp-warn sp-secret");
      const err = el4("div", "sp-err");
      err.setAttribute("role", "alert");
      const note = el4("div", "sp-note", "Kept as plain text on this computer (a file in the service\u2019s data folder, readable only by you), never sent anywhere. Do not put passwords, tokens or keys in it: use a {{parameter}} for them. A saved command is never run by itself: choosing it only puts it in the editor.");
      const save = button2(f.id ? "Save changes" : "Save", "sp-btn sp-primary", () => void submit2());
      const cancel = button2("Cancel", "sp-btn", () => {
        if (f.from === "list") {
          form = null;
          mode = "list";
          renderList();
          root.querySelector(".sp-q").focus();
        } else closeAndFocus();
      });
      const row = el4("div", "sp-row");
      row.append(save, cancel);
      root.append(title, nameIn, cmdIn, info, warn, err, note, row);
      const check = () => {
        f.name = nameIn.value;
        f.command = normalizeNewlines(cmdIn.value);
        const c = checkInput(f.name, f.command);
        const params = c.ok ? extractParams(c.command) : [];
        const issues = c.ok ? templateIssues(c.command) : [];
        const bits = [];
        if (c.ok) {
          bits.push(params.length ? `Parameters: ${params.map((p) => p.def !== null ? `${p.name} (default \u201C${p.def}\u201D)` : p.name).join(", ")}` : "No parameters.");
          for (const i of issues) {
            if (i.kind === "too-many") bits.push(`Too many parameters (${i.count}; at most ${MAX_PARAMS}).`);
            else if (i.kind === "conflicting-defaults") bits.push(`\u201C${i.name}\u201D has two different defaults; the first is used.`);
            else bits.push(`${i.text} is not a parameter and stays as written (write \\{{ to be explicit).`);
          }
        }
        info.textContent = bits.join(" ");
        const hints = c.ok ? secretHints(c.command) : [];
        warn.textContent = hints.length ? `This looks like it holds ${hints.join("; ")}. It would be stored as plain text: use a {{parameter}} instead.` : "";
        warn.style.display = hints.length ? "" : "none";
        const tooMany = issues.some((i) => i.kind === "too-many");
        const msg = !c.ok ? c.error : tooMany ? "Too many parameters." : "";
        err.textContent = f.error || (f.name || f.command ? msg : "");
        save.disabled = !c.ok || tooMany || f.busy;
        if (f.command.length > COMMAND_MAX - 200 && c.ok) info.textContent += ` (${f.command.length}/${COMMAND_MAX} characters)`;
      };
      const submit2 = async () => {
        check();
        const c = checkInput(f.name, f.command);
        if (!c.ok || save.disabled) return;
        f.busy = true;
        f.error = "";
        save.disabled = true;
        save.textContent = "Saving\u2026";
        const r = await d.save(f.id, c.name, c.command);
        if (!open || form !== f) return;
        f.busy = false;
        if (!r.ok) {
          f.error = r.error ?? "Could not save";
          save.textContent = f.id ? "Save changes" : "Save";
          check();
          return;
        }
        query = "";
        sel = 0;
        form = null;
        if (f.from === "direct") closeAndFocus();
        else {
          mode = "list";
          renderList();
          root.querySelector(".sp-q").focus();
        }
      };
      for (const x of [nameIn, cmdIn]) x.addEventListener("input", () => {
        f.error = "";
        check();
      });
      nameIn.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          cmdIn.focus();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel.click();
        }
      });
      cmdIn.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void submit2();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel.click();
        }
      });
      check();
      place();
      (f.name ? cmdIn : nameIn).focus();
    };
    const openForm = (init, from) => {
      const was = open;
      open = true;
      mode = "form";
      form = { ...init, command: normalizeNewlines(init.command), from, error: "", busy: false };
      root.style.display = "";
      renderForm();
      if (!was) d.onToggle(true);
    };
    document.addEventListener("mousedown", (e) => {
      if (open && !root.contains(e.target) && !e.target?.closest?.("[data-saved-open]")) close();
    });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && open) {
        e.preventDefault();
        closeAndFocus();
      }
    });
    const refresh2 = () => {
      if (!open || mode !== "list" || confirmId) return;
      const i = root.querySelector(".sp-q");
      const had = !!i && document.activeElement === i;
      if (i) query = i.value;
      renderList();
      if (had) {
        const n = root.querySelector(".sp-q");
        n.focus();
        n.setSelectionRange(n.value.length, n.value.length);
      }
    };
    return {
      openList: () => {
        if (open && mode === "list") {
          closeAndFocus();
          return;
        }
        const was = open;
        open = true;
        mode = "list";
        form = null;
        query = "";
        sel = 0;
        confirmId = null;
        root.style.display = "";
        renderList();
        if (!was) d.onToggle(true);
        root.querySelector(".sp-q").focus();
        void d.reload().then(refresh2);
      },
      openForm: (init) => openForm(init, "direct"),
      close,
      isOpen: () => open,
      refresh: refresh2
    };
  };

  // node_modules/@xterm/addon-fit/lib/addon-fit.mjs
  var h = 2;
  var _ = 1;
  var o = class {
    activate(e) {
      this._terminal = e;
    }
    dispose() {
    }
    fit() {
      let e = this.proposeDimensions();
      if (!e || !this._terminal || isNaN(e.cols) || isNaN(e.rows)) return;
      let t = this._terminal._core;
      (this._terminal.rows !== e.rows || this._terminal.cols !== e.cols) && (t._renderService.clear(), this._terminal.resize(e.cols, e.rows));
    }
    proposeDimensions() {
      if (!this._terminal || !this._terminal.element || !this._terminal.element.parentElement) return;
      let t = this._terminal._core._renderService.dimensions;
      if (t.css.cell.width === 0 || t.css.cell.height === 0) return;
      let s15 = this._terminal.options.scrollback === 0 ? 0 : this._terminal.options.overviewRuler?.width || 14, r = window.getComputedStyle(this._terminal.element.parentElement), l = parseInt(r.getPropertyValue("height")), a = Math.max(0, parseInt(r.getPropertyValue("width"))), i = window.getComputedStyle(this._terminal.element), n = { top: parseInt(i.getPropertyValue("padding-top")), bottom: parseInt(i.getPropertyValue("padding-bottom")), right: parseInt(i.getPropertyValue("padding-right")), left: parseInt(i.getPropertyValue("padding-left")) }, m = n.top + n.bottom, d = n.right + n.left, c = l - m, p = a - d - s15;
      return { cols: Math.max(h, Math.floor(p / t.css.cell.width)), rows: Math.max(_, Math.floor(c / t.css.cell.height)) };
    }
  };

  // node_modules/@xterm/xterm/lib/xterm.mjs
  var zs = Object.defineProperty;
  var Rl = Object.getOwnPropertyDescriptor;
  var Ll = (s15, t) => {
    for (var e in t) zs(s15, e, { get: t[e], enumerable: true });
  };
  var M = (s15, t, e, i) => {
    for (var r = i > 1 ? void 0 : i ? Rl(t, e) : t, n = s15.length - 1, o2; n >= 0; n--) (o2 = s15[n]) && (r = (i ? o2(t, e, r) : o2(r)) || r);
    return i && r && zs(t, e, r), r;
  };
  var S = (s15, t) => (e, i) => t(e, i, s15);
  var Gs = "Terminal input";
  var mi = { get: () => Gs, set: (s15) => Gs = s15 };
  var $s = "Too much output to announce, navigate to rows manually to read";
  var _i = { get: () => $s, set: (s15) => $s = s15 };
  function Al(s15) {
    return s15.replace(/\r?\n/g, "\r");
  }
  function kl(s15, t) {
    return t ? "\x1B[200~" + s15 + "\x1B[201~" : s15;
  }
  function Vs(s15, t) {
    s15.clipboardData && s15.clipboardData.setData("text/plain", t.selectionText), s15.preventDefault();
  }
  function qs(s15, t, e, i) {
    if (s15.stopPropagation(), s15.clipboardData) {
      let r = s15.clipboardData.getData("text/plain");
      Cn(r, t, e, i);
    }
  }
  function Cn(s15, t, e, i) {
    s15 = Al(s15), s15 = kl(s15, e.decPrivateModes.bracketedPasteMode && i.rawOptions.ignoreBracketedPasteMode !== true), e.triggerDataEvent(s15, true), t.value = "";
  }
  function Mn(s15, t, e) {
    let i = e.getBoundingClientRect(), r = s15.clientX - i.left - 10, n = s15.clientY - i.top - 10;
    t.style.width = "20px", t.style.height = "20px", t.style.left = `${r}px`, t.style.top = `${n}px`, t.style.zIndex = "1000", t.focus();
  }
  function Pn(s15, t, e, i, r) {
    Mn(s15, t, e), r && i.rightClickSelect(s15), t.value = i.selectionText, t.select();
  }
  function Ce(s15) {
    return s15 > 65535 ? (s15 -= 65536, String.fromCharCode((s15 >> 10) + 55296) + String.fromCharCode(s15 % 1024 + 56320)) : String.fromCharCode(s15);
  }
  function It(s15, t = 0, e = s15.length) {
    let i = "";
    for (let r = t; r < e; ++r) {
      let n = s15[r];
      n > 65535 ? (n -= 65536, i += String.fromCharCode((n >> 10) + 55296) + String.fromCharCode(n % 1024 + 56320)) : i += String.fromCharCode(n);
    }
    return i;
  }
  var er = class {
    constructor() {
      this._interim = 0;
    }
    clear() {
      this._interim = 0;
    }
    decode(t, e) {
      let i = t.length;
      if (!i) return 0;
      let r = 0, n = 0;
      if (this._interim) {
        let o2 = t.charCodeAt(n++);
        56320 <= o2 && o2 <= 57343 ? e[r++] = (this._interim - 55296) * 1024 + o2 - 56320 + 65536 : (e[r++] = this._interim, e[r++] = o2), this._interim = 0;
      }
      for (let o2 = n; o2 < i; ++o2) {
        let l = t.charCodeAt(o2);
        if (55296 <= l && l <= 56319) {
          if (++o2 >= i) return this._interim = l, r;
          let a = t.charCodeAt(o2);
          56320 <= a && a <= 57343 ? e[r++] = (l - 55296) * 1024 + a - 56320 + 65536 : (e[r++] = l, e[r++] = a);
          continue;
        }
        l !== 65279 && (e[r++] = l);
      }
      return r;
    }
  };
  var tr = class {
    constructor() {
      this.interim = new Uint8Array(3);
    }
    clear() {
      this.interim.fill(0);
    }
    decode(t, e) {
      let i = t.length;
      if (!i) return 0;
      let r = 0, n, o2, l, a, u = 0, h2 = 0;
      if (this.interim[0]) {
        let _2 = false, p = this.interim[0];
        p &= (p & 224) === 192 ? 31 : (p & 240) === 224 ? 15 : 7;
        let m = 0, f;
        for (; (f = this.interim[++m] & 63) && m < 4; ) p <<= 6, p |= f;
        let A = (this.interim[0] & 224) === 192 ? 2 : (this.interim[0] & 240) === 224 ? 3 : 4, R = A - m;
        for (; h2 < R; ) {
          if (h2 >= i) return 0;
          if (f = t[h2++], (f & 192) !== 128) {
            h2--, _2 = true;
            break;
          } else this.interim[m++] = f, p <<= 6, p |= f & 63;
        }
        _2 || (A === 2 ? p < 128 ? h2-- : e[r++] = p : A === 3 ? p < 2048 || p >= 55296 && p <= 57343 || p === 65279 || (e[r++] = p) : p < 65536 || p > 1114111 || (e[r++] = p)), this.interim.fill(0);
      }
      let c = i - 4, d = h2;
      for (; d < i; ) {
        for (; d < c && !((n = t[d]) & 128) && !((o2 = t[d + 1]) & 128) && !((l = t[d + 2]) & 128) && !((a = t[d + 3]) & 128); ) e[r++] = n, e[r++] = o2, e[r++] = l, e[r++] = a, d += 4;
        if (n = t[d++], n < 128) e[r++] = n;
        else if ((n & 224) === 192) {
          if (d >= i) return this.interim[0] = n, r;
          if (o2 = t[d++], (o2 & 192) !== 128) {
            d--;
            continue;
          }
          if (u = (n & 31) << 6 | o2 & 63, u < 128) {
            d--;
            continue;
          }
          e[r++] = u;
        } else if ((n & 240) === 224) {
          if (d >= i) return this.interim[0] = n, r;
          if (o2 = t[d++], (o2 & 192) !== 128) {
            d--;
            continue;
          }
          if (d >= i) return this.interim[0] = n, this.interim[1] = o2, r;
          if (l = t[d++], (l & 192) !== 128) {
            d--;
            continue;
          }
          if (u = (n & 15) << 12 | (o2 & 63) << 6 | l & 63, u < 2048 || u >= 55296 && u <= 57343 || u === 65279) continue;
          e[r++] = u;
        } else if ((n & 248) === 240) {
          if (d >= i) return this.interim[0] = n, r;
          if (o2 = t[d++], (o2 & 192) !== 128) {
            d--;
            continue;
          }
          if (d >= i) return this.interim[0] = n, this.interim[1] = o2, r;
          if (l = t[d++], (l & 192) !== 128) {
            d--;
            continue;
          }
          if (d >= i) return this.interim[0] = n, this.interim[1] = o2, this.interim[2] = l, r;
          if (a = t[d++], (a & 192) !== 128) {
            d--;
            continue;
          }
          if (u = (n & 7) << 18 | (o2 & 63) << 12 | (l & 63) << 6 | a & 63, u < 65536 || u > 1114111) continue;
          e[r++] = u;
        }
      }
      return r;
    }
  };
  var ir = "";
  var we = " ";
  var De = class s {
    constructor() {
      this.fg = 0;
      this.bg = 0;
      this.extended = new rt();
    }
    static toColorRGB(t) {
      return [t >>> 16 & 255, t >>> 8 & 255, t & 255];
    }
    static fromColorRGB(t) {
      return (t[0] & 255) << 16 | (t[1] & 255) << 8 | t[2] & 255;
    }
    clone() {
      let t = new s();
      return t.fg = this.fg, t.bg = this.bg, t.extended = this.extended.clone(), t;
    }
    isInverse() {
      return this.fg & 67108864;
    }
    isBold() {
      return this.fg & 134217728;
    }
    isUnderline() {
      return this.hasExtendedAttrs() && this.extended.underlineStyle !== 0 ? 1 : this.fg & 268435456;
    }
    isBlink() {
      return this.fg & 536870912;
    }
    isInvisible() {
      return this.fg & 1073741824;
    }
    isItalic() {
      return this.bg & 67108864;
    }
    isDim() {
      return this.bg & 134217728;
    }
    isStrikethrough() {
      return this.fg & 2147483648;
    }
    isProtected() {
      return this.bg & 536870912;
    }
    isOverline() {
      return this.bg & 1073741824;
    }
    getFgColorMode() {
      return this.fg & 50331648;
    }
    getBgColorMode() {
      return this.bg & 50331648;
    }
    isFgRGB() {
      return (this.fg & 50331648) === 50331648;
    }
    isBgRGB() {
      return (this.bg & 50331648) === 50331648;
    }
    isFgPalette() {
      return (this.fg & 50331648) === 16777216 || (this.fg & 50331648) === 33554432;
    }
    isBgPalette() {
      return (this.bg & 50331648) === 16777216 || (this.bg & 50331648) === 33554432;
    }
    isFgDefault() {
      return (this.fg & 50331648) === 0;
    }
    isBgDefault() {
      return (this.bg & 50331648) === 0;
    }
    isAttributeDefault() {
      return this.fg === 0 && this.bg === 0;
    }
    getFgColor() {
      switch (this.fg & 50331648) {
        case 16777216:
        case 33554432:
          return this.fg & 255;
        case 50331648:
          return this.fg & 16777215;
        default:
          return -1;
      }
    }
    getBgColor() {
      switch (this.bg & 50331648) {
        case 16777216:
        case 33554432:
          return this.bg & 255;
        case 50331648:
          return this.bg & 16777215;
        default:
          return -1;
      }
    }
    hasExtendedAttrs() {
      return this.bg & 268435456;
    }
    updateExtended() {
      this.extended.isEmpty() ? this.bg &= -268435457 : this.bg |= 268435456;
    }
    getUnderlineColor() {
      if (this.bg & 268435456 && ~this.extended.underlineColor) switch (this.extended.underlineColor & 50331648) {
        case 16777216:
        case 33554432:
          return this.extended.underlineColor & 255;
        case 50331648:
          return this.extended.underlineColor & 16777215;
        default:
          return this.getFgColor();
      }
      return this.getFgColor();
    }
    getUnderlineColorMode() {
      return this.bg & 268435456 && ~this.extended.underlineColor ? this.extended.underlineColor & 50331648 : this.getFgColorMode();
    }
    isUnderlineColorRGB() {
      return this.bg & 268435456 && ~this.extended.underlineColor ? (this.extended.underlineColor & 50331648) === 50331648 : this.isFgRGB();
    }
    isUnderlineColorPalette() {
      return this.bg & 268435456 && ~this.extended.underlineColor ? (this.extended.underlineColor & 50331648) === 16777216 || (this.extended.underlineColor & 50331648) === 33554432 : this.isFgPalette();
    }
    isUnderlineColorDefault() {
      return this.bg & 268435456 && ~this.extended.underlineColor ? (this.extended.underlineColor & 50331648) === 0 : this.isFgDefault();
    }
    getUnderlineStyle() {
      return this.fg & 268435456 ? this.bg & 268435456 ? this.extended.underlineStyle : 1 : 0;
    }
    getUnderlineVariantOffset() {
      return this.extended.underlineVariantOffset;
    }
  };
  var rt = class s2 {
    constructor(t = 0, e = 0) {
      this._ext = 0;
      this._urlId = 0;
      this._ext = t, this._urlId = e;
    }
    get ext() {
      return this._urlId ? this._ext & -469762049 | this.underlineStyle << 26 : this._ext;
    }
    set ext(t) {
      this._ext = t;
    }
    get underlineStyle() {
      return this._urlId ? 5 : (this._ext & 469762048) >> 26;
    }
    set underlineStyle(t) {
      this._ext &= -469762049, this._ext |= t << 26 & 469762048;
    }
    get underlineColor() {
      return this._ext & 67108863;
    }
    set underlineColor(t) {
      this._ext &= -67108864, this._ext |= t & 67108863;
    }
    get urlId() {
      return this._urlId;
    }
    set urlId(t) {
      this._urlId = t;
    }
    get underlineVariantOffset() {
      let t = (this._ext & 3758096384) >> 29;
      return t < 0 ? t ^ 4294967288 : t;
    }
    set underlineVariantOffset(t) {
      this._ext &= 536870911, this._ext |= t << 29 & 3758096384;
    }
    clone() {
      return new s2(this._ext, this._urlId);
    }
    isEmpty() {
      return this.underlineStyle === 0 && this._urlId === 0;
    }
  };
  var q = class s3 extends De {
    constructor() {
      super(...arguments);
      this.content = 0;
      this.fg = 0;
      this.bg = 0;
      this.extended = new rt();
      this.combinedData = "";
    }
    static fromCharData(e) {
      let i = new s3();
      return i.setFromCharData(e), i;
    }
    isCombined() {
      return this.content & 2097152;
    }
    getWidth() {
      return this.content >> 22;
    }
    getChars() {
      return this.content & 2097152 ? this.combinedData : this.content & 2097151 ? Ce(this.content & 2097151) : "";
    }
    getCode() {
      return this.isCombined() ? this.combinedData.charCodeAt(this.combinedData.length - 1) : this.content & 2097151;
    }
    setFromCharData(e) {
      this.fg = e[0], this.bg = 0;
      let i = false;
      if (e[1].length > 2) i = true;
      else if (e[1].length === 2) {
        let r = e[1].charCodeAt(0);
        if (55296 <= r && r <= 56319) {
          let n = e[1].charCodeAt(1);
          56320 <= n && n <= 57343 ? this.content = (r - 55296) * 1024 + n - 56320 + 65536 | e[2] << 22 : i = true;
        } else i = true;
      } else this.content = e[1].charCodeAt(0) | e[2] << 22;
      i && (this.combinedData = e[1], this.content = 2097152 | e[2] << 22);
    }
    getAsCharData() {
      return [this.fg, this.getChars(), this.getWidth(), this.getCode()];
    }
  };
  var js = "di$target";
  var Hn = "di$dependencies";
  var Fn = /* @__PURE__ */ new Map();
  function Xs(s15) {
    return s15[Hn] || [];
  }
  function ie(s15) {
    if (Fn.has(s15)) return Fn.get(s15);
    let t = function(e, i, r) {
      if (arguments.length !== 3) throw new Error("@IServiceName-decorator can only be used to decorate a parameter");
      Pl(t, e, r);
    };
    return t._id = s15, Fn.set(s15, t), t;
  }
  function Pl(s15, t, e) {
    t[js] === t ? t[Hn].push({ id: s15, index: e }) : (t[Hn] = [{ id: s15, index: e }], t[js] = t);
  }
  var F = ie("BufferService");
  var rr = ie("CoreMouseService");
  var ge = ie("CoreService");
  var Zs = ie("CharsetService");
  var xt = ie("InstantiationService");
  var nr = ie("LogService");
  var H = ie("OptionsService");
  var sr = ie("OscLinkService");
  var Js = ie("UnicodeService");
  var Be = ie("DecorationService");
  var wt = class {
    constructor(t, e, i) {
      this._bufferService = t;
      this._optionsService = e;
      this._oscLinkService = i;
    }
    provideLinks(t, e) {
      let i = this._bufferService.buffer.lines.get(t - 1);
      if (!i) {
        e(void 0);
        return;
      }
      let r = [], n = this._optionsService.rawOptions.linkHandler, o2 = new q(), l = i.getTrimmedLength(), a = -1, u = -1, h2 = false;
      for (let c = 0; c < l; c++) if (!(u === -1 && !i.hasContent(c))) {
        if (i.loadCell(c, o2), o2.hasExtendedAttrs() && o2.extended.urlId) if (u === -1) {
          u = c, a = o2.extended.urlId;
          continue;
        } else h2 = o2.extended.urlId !== a;
        else u !== -1 && (h2 = true);
        if (h2 || u !== -1 && c === l - 1) {
          let d = this._oscLinkService.getLinkData(a)?.uri;
          if (d) {
            let _2 = { start: { x: u + 1, y: t }, end: { x: c + (!h2 && c === l - 1 ? 1 : 0), y: t } }, p = false;
            if (!n?.allowNonHttpProtocols) try {
              let m = new URL(d);
              ["http:", "https:"].includes(m.protocol) || (p = true);
            } catch {
              p = true;
            }
            p || r.push({ text: d, range: _2, activate: (m, f) => n ? n.activate(m, f, _2) : Ol(m, f), hover: (m, f) => n?.hover?.(m, f, _2), leave: (m, f) => n?.leave?.(m, f, _2) });
          }
          h2 = false, o2.hasExtendedAttrs() && o2.extended.urlId ? (u = c, a = o2.extended.urlId) : (u = -1, a = -1);
        }
      }
      e(r);
    }
  };
  wt = M([S(0, F), S(1, H), S(2, sr)], wt);
  function Ol(s15, t) {
    if (confirm(`Do you want to navigate to ${t}?

WARNING: This link could potentially be dangerous`)) {
      let i = window.open();
      if (i) {
        try {
          i.opener = null;
        } catch {
        }
        i.location.href = t;
      } else console.warn("Opening link blocked as opener could not be cleared");
    }
  }
  var nt = ie("CharSizeService");
  var ae = ie("CoreBrowserService");
  var Dt = ie("MouseService");
  var ce = ie("RenderService");
  var Qs = ie("SelectionService");
  var or = ie("CharacterJoinerService");
  var Re = ie("ThemeService");
  var lr = ie("LinkProviderService");
  var Wn = class {
    constructor() {
      this.listeners = [], this.unexpectedErrorHandler = function(t) {
        setTimeout(() => {
          throw t.stack ? ar.isErrorNoTelemetry(t) ? new ar(t.message + `

` + t.stack) : new Error(t.message + `

` + t.stack) : t;
        }, 0);
      };
    }
    addListener(t) {
      return this.listeners.push(t), () => {
        this._removeListener(t);
      };
    }
    emit(t) {
      this.listeners.forEach((e) => {
        e(t);
      });
    }
    _removeListener(t) {
      this.listeners.splice(this.listeners.indexOf(t), 1);
    }
    setUnexpectedErrorHandler(t) {
      this.unexpectedErrorHandler = t;
    }
    getUnexpectedErrorHandler() {
      return this.unexpectedErrorHandler;
    }
    onUnexpectedError(t) {
      this.unexpectedErrorHandler(t), this.emit(t);
    }
    onUnexpectedExternalError(t) {
      this.unexpectedErrorHandler(t);
    }
  };
  var Bl = new Wn();
  function Lt(s15) {
    Nl(s15) || Bl.onUnexpectedError(s15);
  }
  var Un = "Canceled";
  function Nl(s15) {
    return s15 instanceof bi ? true : s15 instanceof Error && s15.name === Un && s15.message === Un;
  }
  var bi = class extends Error {
    constructor() {
      super(Un), this.name = this.message;
    }
  };
  function eo(s15) {
    return s15 ? new Error(`Illegal argument: ${s15}`) : new Error("Illegal argument");
  }
  var ar = class s4 extends Error {
    constructor(t) {
      super(t), this.name = "CodeExpectedError";
    }
    static fromError(t) {
      if (t instanceof s4) return t;
      let e = new s4();
      return e.message = t.message, e.stack = t.stack, e;
    }
    static isErrorNoTelemetry(t) {
      return t.name === "CodeExpectedError";
    }
  };
  var Rt = class s5 extends Error {
    constructor(t) {
      super(t || "An unexpected bug occurred."), Object.setPrototypeOf(this, s5.prototype);
    }
  };
  function Fl(s15, t, e = 0, i = s15.length) {
    let r = e, n = i;
    for (; r < n; ) {
      let o2 = Math.floor((r + n) / 2);
      t(s15[o2]) ? r = o2 + 1 : n = o2;
    }
    return r - 1;
  }
  var cr = class cr2 {
    constructor(t) {
      this._array = t;
      this._findLastMonotonousLastIdx = 0;
    }
    findLastMonotonous(t) {
      if (cr2.assertInvariants) {
        if (this._prevFindLastPredicate) {
          for (let i of this._array) if (this._prevFindLastPredicate(i) && !t(i)) throw new Error("MonotonousArray: current predicate must be weaker than (or equal to) the previous predicate.");
        }
        this._prevFindLastPredicate = t;
      }
      let e = Fl(this._array, t, this._findLastMonotonousLastIdx);
      return this._findLastMonotonousLastIdx = e + 1, e === -1 ? void 0 : this._array[e];
    }
  };
  cr.assertInvariants = false;
  function Se(s15, t = 0) {
    return s15[s15.length - (1 + t)];
  }
  var ro;
  ((l) => {
    function s15(a) {
      return a < 0;
    }
    l.isLessThan = s15;
    function t(a) {
      return a <= 0;
    }
    l.isLessThanOrEqual = t;
    function e(a) {
      return a > 0;
    }
    l.isGreaterThan = e;
    function i(a) {
      return a === 0;
    }
    l.isNeitherLessOrGreaterThan = i, l.greaterThan = 1, l.lessThan = -1, l.neitherLessOrGreaterThan = 0;
  })(ro ||= {});
  function no(s15, t) {
    return (e, i) => t(s15(e), s15(i));
  }
  var so = (s15, t) => s15 - t;
  var At = class At2 {
    constructor(t) {
      this.iterate = t;
    }
    forEach(t) {
      this.iterate((e) => (t(e), true));
    }
    toArray() {
      let t = [];
      return this.iterate((e) => (t.push(e), true)), t;
    }
    filter(t) {
      return new At2((e) => this.iterate((i) => t(i) ? e(i) : true));
    }
    map(t) {
      return new At2((e) => this.iterate((i) => e(t(i))));
    }
    some(t) {
      let e = false;
      return this.iterate((i) => (e = t(i), !e)), e;
    }
    findFirst(t) {
      let e;
      return this.iterate((i) => t(i) ? (e = i, false) : true), e;
    }
    findLast(t) {
      let e;
      return this.iterate((i) => (t(i) && (e = i), true)), e;
    }
    findLastMaxBy(t) {
      let e, i = true;
      return this.iterate((r) => ((i || ro.isGreaterThan(t(r, e))) && (i = false, e = r), true)), e;
    }
  };
  At.empty = new At((t) => {
  });
  function co(s15, t) {
    let e = /* @__PURE__ */ Object.create(null);
    for (let i of s15) {
      let r = t(i), n = e[r];
      n || (n = e[r] = []), n.push(i);
    }
    return e;
  }
  var lo;
  var ao;
  var oo = class {
    constructor(t, e) {
      this.toKey = e;
      this._map = /* @__PURE__ */ new Map();
      this[lo] = "SetWithKey";
      for (let i of t) this.add(i);
    }
    get size() {
      return this._map.size;
    }
    add(t) {
      let e = this.toKey(t);
      return this._map.set(e, t), this;
    }
    delete(t) {
      return this._map.delete(this.toKey(t));
    }
    has(t) {
      return this._map.has(this.toKey(t));
    }
    *entries() {
      for (let t of this._map.values()) yield [t, t];
    }
    keys() {
      return this.values();
    }
    *values() {
      for (let t of this._map.values()) yield t;
    }
    clear() {
      this._map.clear();
    }
    forEach(t, e) {
      this._map.forEach((i) => t.call(e, i, i, this));
    }
    [(ao = Symbol.iterator, lo = Symbol.toStringTag, ao)]() {
      return this.values();
    }
  };
  var ur = class {
    constructor() {
      this.map = /* @__PURE__ */ new Map();
    }
    add(t, e) {
      let i = this.map.get(t);
      i || (i = /* @__PURE__ */ new Set(), this.map.set(t, i)), i.add(e);
    }
    delete(t, e) {
      let i = this.map.get(t);
      i && (i.delete(e), i.size === 0 && this.map.delete(t));
    }
    forEach(t, e) {
      let i = this.map.get(t);
      i && i.forEach(e);
    }
    get(t) {
      let e = this.map.get(t);
      return e || /* @__PURE__ */ new Set();
    }
  };
  function Kn(s15, t) {
    let e = this, i = false, r;
    return function() {
      if (i) return r;
      if (i = true, t) try {
        r = s15.apply(e, arguments);
      } finally {
        t();
      }
      else r = s15.apply(e, arguments);
      return r;
    };
  }
  var zn;
  ((O) => {
    function s15(I) {
      return I && typeof I == "object" && typeof I[Symbol.iterator] == "function";
    }
    O.is = s15;
    let t = Object.freeze([]);
    function e() {
      return t;
    }
    O.empty = e;
    function* i(I) {
      yield I;
    }
    O.single = i;
    function r(I) {
      return s15(I) ? I : i(I);
    }
    O.wrap = r;
    function n(I) {
      return I || t;
    }
    O.from = n;
    function* o2(I) {
      for (let k = I.length - 1; k >= 0; k--) yield I[k];
    }
    O.reverse = o2;
    function l(I) {
      return !I || I[Symbol.iterator]().next().done === true;
    }
    O.isEmpty = l;
    function a(I) {
      return I[Symbol.iterator]().next().value;
    }
    O.first = a;
    function u(I, k) {
      let P = 0;
      for (let oe of I) if (k(oe, P++)) return true;
      return false;
    }
    O.some = u;
    function h2(I, k) {
      for (let P of I) if (k(P)) return P;
    }
    O.find = h2;
    function* c(I, k) {
      for (let P of I) k(P) && (yield P);
    }
    O.filter = c;
    function* d(I, k) {
      let P = 0;
      for (let oe of I) yield k(oe, P++);
    }
    O.map = d;
    function* _2(I, k) {
      let P = 0;
      for (let oe of I) yield* k(oe, P++);
    }
    O.flatMap = _2;
    function* p(...I) {
      for (let k of I) yield* k;
    }
    O.concat = p;
    function m(I, k, P) {
      let oe = P;
      for (let Me of I) oe = k(oe, Me);
      return oe;
    }
    O.reduce = m;
    function* f(I, k, P = I.length) {
      for (k < 0 && (k += I.length), P < 0 ? P += I.length : P > I.length && (P = I.length); k < P; k++) yield I[k];
    }
    O.slice = f;
    function A(I, k = Number.POSITIVE_INFINITY) {
      let P = [];
      if (k === 0) return [P, I];
      let oe = I[Symbol.iterator]();
      for (let Me = 0; Me < k; Me++) {
        let Pe = oe.next();
        if (Pe.done) return [P, O.empty()];
        P.push(Pe.value);
      }
      return [P, { [Symbol.iterator]() {
        return oe;
      } }];
    }
    O.consume = A;
    async function R(I) {
      let k = [];
      for await (let P of I) k.push(P);
      return Promise.resolve(k);
    }
    O.asyncToArray = R;
  })(zn ||= {});
  var Wl = false;
  var dt = null;
  var hr = class hr2 {
    constructor() {
      this.livingDisposables = /* @__PURE__ */ new Map();
    }
    getDisposableData(t) {
      let e = this.livingDisposables.get(t);
      return e || (e = { parent: null, source: null, isSingleton: false, value: t, idx: hr2.idx++ }, this.livingDisposables.set(t, e)), e;
    }
    trackDisposable(t) {
      let e = this.getDisposableData(t);
      e.source || (e.source = new Error().stack);
    }
    setParent(t, e) {
      let i = this.getDisposableData(t);
      i.parent = e;
    }
    markAsDisposed(t) {
      this.livingDisposables.delete(t);
    }
    markAsSingleton(t) {
      this.getDisposableData(t).isSingleton = true;
    }
    getRootParent(t, e) {
      let i = e.get(t);
      if (i) return i;
      let r = t.parent ? this.getRootParent(this.getDisposableData(t.parent), e) : t;
      return e.set(t, r), r;
    }
    getTrackedDisposables() {
      let t = /* @__PURE__ */ new Map();
      return [...this.livingDisposables.entries()].filter(([, i]) => i.source !== null && !this.getRootParent(i, t).isSingleton).flatMap(([i]) => i);
    }
    computeLeakingDisposables(t = 10, e) {
      let i;
      if (e) i = e;
      else {
        let a = /* @__PURE__ */ new Map(), u = [...this.livingDisposables.values()].filter((c) => c.source !== null && !this.getRootParent(c, a).isSingleton);
        if (u.length === 0) return;
        let h2 = new Set(u.map((c) => c.value));
        if (i = u.filter((c) => !(c.parent && h2.has(c.parent))), i.length === 0) throw new Error("There are cyclic diposable chains!");
      }
      if (!i) return;
      function r(a) {
        function u(c, d) {
          for (; c.length > 0 && d.some((_2) => typeof _2 == "string" ? _2 === c[0] : c[0].match(_2)); ) c.shift();
        }
        let h2 = a.source.split(`
`).map((c) => c.trim().replace("at ", "")).filter((c) => c !== "");
        return u(h2, ["Error", /^trackDisposable \(.*\)$/, /^DisposableTracker.trackDisposable \(.*\)$/]), h2.reverse();
      }
      let n = new ur();
      for (let a of i) {
        let u = r(a);
        for (let h2 = 0; h2 <= u.length; h2++) n.add(u.slice(0, h2).join(`
`), a);
      }
      i.sort(no((a) => a.idx, so));
      let o2 = "", l = 0;
      for (let a of i.slice(0, t)) {
        l++;
        let u = r(a), h2 = [];
        for (let c = 0; c < u.length; c++) {
          let d = u[c];
          d = `(shared with ${n.get(u.slice(0, c + 1).join(`
`)).size}/${i.length} leaks) at ${d}`;
          let p = n.get(u.slice(0, c).join(`
`)), m = co([...p].map((f) => r(f)[c]), (f) => f);
          delete m[u[c]];
          for (let [f, A] of Object.entries(m)) h2.unshift(`    - stacktraces of ${A.length} other leaks continue with ${f}`);
          h2.unshift(d);
        }
        o2 += `


==================== Leaking disposable ${l}/${i.length}: ${a.value.constructor.name} ====================
${h2.join(`
`)}
============================================================

`;
      }
      return i.length > t && (o2 += `


... and ${i.length - t} more leaking disposables

`), { leaks: i, details: o2 };
    }
  };
  hr.idx = 0;
  function Ul(s15) {
    dt = s15;
  }
  if (Wl) {
    let s15 = "__is_disposable_tracked__";
    Ul(new class {
      trackDisposable(t) {
        let e = new Error("Potentially leaked disposable").stack;
        setTimeout(() => {
          t[s15] || console.log(e);
        }, 3e3);
      }
      setParent(t, e) {
        if (t && t !== D.None) try {
          t[s15] = true;
        } catch {
        }
      }
      markAsDisposed(t) {
        if (t && t !== D.None) try {
          t[s15] = true;
        } catch {
        }
      }
      markAsSingleton(t) {
      }
    }());
  }
  function fr(s15) {
    return dt?.trackDisposable(s15), s15;
  }
  function pr(s15) {
    dt?.markAsDisposed(s15);
  }
  function vi(s15, t) {
    dt?.setParent(s15, t);
  }
  function Kl(s15, t) {
    if (dt) for (let e of s15) dt.setParent(e, t);
  }
  function Gn(s15) {
    return dt?.markAsSingleton(s15), s15;
  }
  function Ne(s15) {
    if (zn.is(s15)) {
      let t = [];
      for (let e of s15) if (e) try {
        e.dispose();
      } catch (i) {
        t.push(i);
      }
      if (t.length === 1) throw t[0];
      if (t.length > 1) throw new AggregateError(t, "Encountered errors while disposing of store");
      return Array.isArray(s15) ? [] : s15;
    } else if (s15) return s15.dispose(), s15;
  }
  function ho(...s15) {
    let t = C(() => Ne(s15));
    return Kl(s15, t), t;
  }
  function C(s15) {
    let t = fr({ dispose: Kn(() => {
      pr(t), s15();
    }) });
    return t;
  }
  var dr = class dr2 {
    constructor() {
      this._toDispose = /* @__PURE__ */ new Set();
      this._isDisposed = false;
      fr(this);
    }
    dispose() {
      this._isDisposed || (pr(this), this._isDisposed = true, this.clear());
    }
    get isDisposed() {
      return this._isDisposed;
    }
    clear() {
      if (this._toDispose.size !== 0) try {
        Ne(this._toDispose);
      } finally {
        this._toDispose.clear();
      }
    }
    add(t) {
      if (!t) return t;
      if (t === this) throw new Error("Cannot register a disposable on itself!");
      return vi(t, this), this._isDisposed ? dr2.DISABLE_DISPOSED_WARNING || console.warn(new Error("Trying to add a disposable to a DisposableStore that has already been disposed of. The added object will be leaked!").stack) : this._toDispose.add(t), t;
    }
    delete(t) {
      if (t) {
        if (t === this) throw new Error("Cannot dispose a disposable on itself!");
        this._toDispose.delete(t), t.dispose();
      }
    }
    deleteAndLeak(t) {
      t && this._toDispose.has(t) && (this._toDispose.delete(t), vi(t, null));
    }
  };
  dr.DISABLE_DISPOSED_WARNING = false;
  var Ee = dr;
  var D = class {
    constructor() {
      this._store = new Ee();
      fr(this), vi(this._store, this);
    }
    dispose() {
      pr(this), this._store.dispose();
    }
    _register(t) {
      if (t === this) throw new Error("Cannot register a disposable on itself!");
      return this._store.add(t);
    }
  };
  D.None = Object.freeze({ dispose() {
  } });
  var ye = class {
    constructor() {
      this._isDisposed = false;
      fr(this);
    }
    get value() {
      return this._isDisposed ? void 0 : this._value;
    }
    set value(t) {
      this._isDisposed || t === this._value || (this._value?.dispose(), t && vi(t, this), this._value = t);
    }
    clear() {
      this.value = void 0;
    }
    dispose() {
      this._isDisposed = true, pr(this), this._value?.dispose(), this._value = void 0;
    }
    clearAndLeak() {
      let t = this._value;
      return this._value = void 0, t && vi(t, null), t;
    }
  };
  var fe = typeof window == "object" ? window : globalThis;
  var kt = class kt2 {
    constructor(t) {
      this.element = t, this.next = kt2.Undefined, this.prev = kt2.Undefined;
    }
  };
  kt.Undefined = new kt(void 0);
  var G = kt;
  var Ct = class {
    constructor() {
      this._first = G.Undefined;
      this._last = G.Undefined;
      this._size = 0;
    }
    get size() {
      return this._size;
    }
    isEmpty() {
      return this._first === G.Undefined;
    }
    clear() {
      let t = this._first;
      for (; t !== G.Undefined; ) {
        let e = t.next;
        t.prev = G.Undefined, t.next = G.Undefined, t = e;
      }
      this._first = G.Undefined, this._last = G.Undefined, this._size = 0;
    }
    unshift(t) {
      return this._insert(t, false);
    }
    push(t) {
      return this._insert(t, true);
    }
    _insert(t, e) {
      let i = new G(t);
      if (this._first === G.Undefined) this._first = i, this._last = i;
      else if (e) {
        let n = this._last;
        this._last = i, i.prev = n, n.next = i;
      } else {
        let n = this._first;
        this._first = i, i.next = n, n.prev = i;
      }
      this._size += 1;
      let r = false;
      return () => {
        r || (r = true, this._remove(i));
      };
    }
    shift() {
      if (this._first !== G.Undefined) {
        let t = this._first.element;
        return this._remove(this._first), t;
      }
    }
    pop() {
      if (this._last !== G.Undefined) {
        let t = this._last.element;
        return this._remove(this._last), t;
      }
    }
    _remove(t) {
      if (t.prev !== G.Undefined && t.next !== G.Undefined) {
        let e = t.prev;
        e.next = t.next, t.next.prev = e;
      } else t.prev === G.Undefined && t.next === G.Undefined ? (this._first = G.Undefined, this._last = G.Undefined) : t.next === G.Undefined ? (this._last = this._last.prev, this._last.next = G.Undefined) : t.prev === G.Undefined && (this._first = this._first.next, this._first.prev = G.Undefined);
      this._size -= 1;
    }
    *[Symbol.iterator]() {
      let t = this._first;
      for (; t !== G.Undefined; ) yield t.element, t = t.next;
    }
  };
  var zl = globalThis.performance && typeof globalThis.performance.now == "function";
  var mr = class s6 {
    static create(t) {
      return new s6(t);
    }
    constructor(t) {
      this._now = zl && t === false ? Date.now : globalThis.performance.now.bind(globalThis.performance), this._startTime = this._now(), this._stopTime = -1;
    }
    stop() {
      this._stopTime = this._now();
    }
    reset() {
      this._startTime = this._now(), this._stopTime = -1;
    }
    elapsed() {
      return this._stopTime !== -1 ? this._stopTime - this._startTime : this._now() - this._startTime;
    }
  };
  var Gl = false;
  var fo = false;
  var $l = false;
  var $;
  ((Qe) => {
    Qe.None = () => D.None;
    function t(y) {
      if ($l) {
        let { onDidAddListener: T } = y, g = gi.create(), w = 0;
        y.onDidAddListener = () => {
          ++w === 2 && (console.warn("snapshotted emitter LIKELY used public and SHOULD HAVE BEEN created with DisposableStore. snapshotted here"), g.print()), T?.();
        };
      }
    }
    function e(y, T) {
      return d(y, () => {
      }, 0, void 0, true, void 0, T);
    }
    Qe.defer = e;
    function i(y) {
      return (T, g = null, w) => {
        let E = false, x;
        return x = y((N) => {
          if (!E) return x ? x.dispose() : E = true, T.call(g, N);
        }, null, w), E && x.dispose(), x;
      };
    }
    Qe.once = i;
    function r(y, T, g) {
      return h2((w, E = null, x) => y((N) => w.call(E, T(N)), null, x), g);
    }
    Qe.map = r;
    function n(y, T, g) {
      return h2((w, E = null, x) => y((N) => {
        T(N), w.call(E, N);
      }, null, x), g);
    }
    Qe.forEach = n;
    function o2(y, T, g) {
      return h2((w, E = null, x) => y((N) => T(N) && w.call(E, N), null, x), g);
    }
    Qe.filter = o2;
    function l(y) {
      return y;
    }
    Qe.signal = l;
    function a(...y) {
      return (T, g = null, w) => {
        let E = ho(...y.map((x) => x((N) => T.call(g, N))));
        return c(E, w);
      };
    }
    Qe.any = a;
    function u(y, T, g, w) {
      let E = g;
      return r(y, (x) => (E = T(E, x), E), w);
    }
    Qe.reduce = u;
    function h2(y, T) {
      let g, w = { onWillAddFirstListener() {
        g = y(E.fire, E);
      }, onDidRemoveLastListener() {
        g?.dispose();
      } };
      T || t(w);
      let E = new v2(w);
      return T?.add(E), E.event;
    }
    function c(y, T) {
      return T instanceof Array ? T.push(y) : T && T.add(y), y;
    }
    function d(y, T, g = 100, w = false, E = false, x, N) {
      let Z, te, Oe, ze = 0, le, et = { leakWarningThreshold: x, onWillAddFirstListener() {
        Z = y((ht) => {
          ze++, te = T(te, ht), w && !Oe && (me.fire(te), te = void 0), le = () => {
            let fi = te;
            te = void 0, Oe = void 0, (!w || ze > 1) && me.fire(fi), ze = 0;
          }, typeof g == "number" ? (clearTimeout(Oe), Oe = setTimeout(le, g)) : Oe === void 0 && (Oe = 0, queueMicrotask(le));
        });
      }, onWillRemoveListener() {
        E && ze > 0 && le?.();
      }, onDidRemoveLastListener() {
        le = void 0, Z.dispose();
      } };
      N || t(et);
      let me = new v2(et);
      return N?.add(me), me.event;
    }
    Qe.debounce = d;
    function _2(y, T = 0, g) {
      return Qe.debounce(y, (w, E) => w ? (w.push(E), w) : [E], T, void 0, true, void 0, g);
    }
    Qe.accumulate = _2;
    function p(y, T = (w, E) => w === E, g) {
      let w = true, E;
      return o2(y, (x) => {
        let N = w || !T(x, E);
        return w = false, E = x, N;
      }, g);
    }
    Qe.latch = p;
    function m(y, T, g) {
      return [Qe.filter(y, T, g), Qe.filter(y, (w) => !T(w), g)];
    }
    Qe.split = m;
    function f(y, T = false, g = [], w) {
      let E = g.slice(), x = y((te) => {
        E ? E.push(te) : Z.fire(te);
      });
      w && w.add(x);
      let N = () => {
        E?.forEach((te) => Z.fire(te)), E = null;
      }, Z = new v2({ onWillAddFirstListener() {
        x || (x = y((te) => Z.fire(te)), w && w.add(x));
      }, onDidAddFirstListener() {
        E && (T ? setTimeout(N) : N());
      }, onDidRemoveLastListener() {
        x && x.dispose(), x = null;
      } });
      return w && w.add(Z), Z.event;
    }
    Qe.buffer = f;
    function A(y, T) {
      return (w, E, x) => {
        let N = T(new O());
        return y(function(Z) {
          let te = N.evaluate(Z);
          te !== R && w.call(E, te);
        }, void 0, x);
      };
    }
    Qe.chain = A;
    let R = /* @__PURE__ */ Symbol("HaltChainable");
    class O {
      constructor() {
        this.steps = [];
      }
      map(T) {
        return this.steps.push(T), this;
      }
      forEach(T) {
        return this.steps.push((g) => (T(g), g)), this;
      }
      filter(T) {
        return this.steps.push((g) => T(g) ? g : R), this;
      }
      reduce(T, g) {
        let w = g;
        return this.steps.push((E) => (w = T(w, E), w)), this;
      }
      latch(T = (g, w) => g === w) {
        let g = true, w;
        return this.steps.push((E) => {
          let x = g || !T(E, w);
          return g = false, w = E, x ? E : R;
        }), this;
      }
      evaluate(T) {
        for (let g of this.steps) if (T = g(T), T === R) break;
        return T;
      }
    }
    function I(y, T, g = (w) => w) {
      let w = (...Z) => N.fire(g(...Z)), E = () => y.on(T, w), x = () => y.removeListener(T, w), N = new v2({ onWillAddFirstListener: E, onDidRemoveLastListener: x });
      return N.event;
    }
    Qe.fromNodeEventEmitter = I;
    function k(y, T, g = (w) => w) {
      let w = (...Z) => N.fire(g(...Z)), E = () => y.addEventListener(T, w), x = () => y.removeEventListener(T, w), N = new v2({ onWillAddFirstListener: E, onDidRemoveLastListener: x });
      return N.event;
    }
    Qe.fromDOMEventEmitter = k;
    function P(y) {
      return new Promise((T) => i(y)(T));
    }
    Qe.toPromise = P;
    function oe(y) {
      let T = new v2();
      return y.then((g) => {
        T.fire(g);
      }, () => {
        T.fire(void 0);
      }).finally(() => {
        T.dispose();
      }), T.event;
    }
    Qe.fromPromise = oe;
    function Me(y, T) {
      return y((g) => T.fire(g));
    }
    Qe.forward = Me;
    function Pe(y, T, g) {
      return T(g), y((w) => T(w));
    }
    Qe.runAndSubscribe = Pe;
    class Ke {
      constructor(T, g) {
        this._observable = T;
        this._counter = 0;
        this._hasChanged = false;
        let w = { onWillAddFirstListener: () => {
          T.addObserver(this);
        }, onDidRemoveLastListener: () => {
          T.removeObserver(this);
        } };
        g || t(w), this.emitter = new v2(w), g && g.add(this.emitter);
      }
      beginUpdate(T) {
        this._counter++;
      }
      handlePossibleChange(T) {
      }
      handleChange(T, g) {
        this._hasChanged = true;
      }
      endUpdate(T) {
        this._counter--, this._counter === 0 && (this._observable.reportChanges(), this._hasChanged && (this._hasChanged = false, this.emitter.fire(this._observable.get())));
      }
    }
    function di(y, T) {
      return new Ke(y, T).emitter.event;
    }
    Qe.fromObservable = di;
    function V(y) {
      return (T, g, w) => {
        let E = 0, x = false, N = { beginUpdate() {
          E++;
        }, endUpdate() {
          E--, E === 0 && (y.reportChanges(), x && (x = false, T.call(g)));
        }, handlePossibleChange() {
        }, handleChange() {
          x = true;
        } };
        y.addObserver(N), y.reportChanges();
        let Z = { dispose() {
          y.removeObserver(N);
        } };
        return w instanceof Ee ? w.add(Z) : Array.isArray(w) && w.push(Z), Z;
      };
    }
    Qe.fromObservableLight = V;
  })($ ||= {});
  var Mt = class Mt2 {
    constructor(t) {
      this.listenerCount = 0;
      this.invocationCount = 0;
      this.elapsedOverall = 0;
      this.durations = [];
      this.name = `${t}_${Mt2._idPool++}`, Mt2.all.add(this);
    }
    start(t) {
      this._stopWatch = new mr(), this.listenerCount = t;
    }
    stop() {
      if (this._stopWatch) {
        let t = this._stopWatch.elapsed();
        this.durations.push(t), this.elapsedOverall += t, this.invocationCount += 1, this._stopWatch = void 0;
      }
    }
  };
  Mt.all = /* @__PURE__ */ new Set(), Mt._idPool = 0;
  var $n = Mt;
  var po = -1;
  var br = class br2 {
    constructor(t, e, i = (br2._idPool++).toString(16).padStart(3, "0")) {
      this._errorHandler = t;
      this.threshold = e;
      this.name = i;
      this._warnCountdown = 0;
    }
    dispose() {
      this._stacks?.clear();
    }
    check(t, e) {
      let i = this.threshold;
      if (i <= 0 || e < i) return;
      this._stacks || (this._stacks = /* @__PURE__ */ new Map());
      let r = this._stacks.get(t.value) || 0;
      if (this._stacks.set(t.value, r + 1), this._warnCountdown -= 1, this._warnCountdown <= 0) {
        this._warnCountdown = i * 0.5;
        let [n, o2] = this.getMostFrequentStack(), l = `[${this.name}] potential listener LEAK detected, having ${e} listeners already. MOST frequent listener (${o2}):`;
        console.warn(l), console.warn(n);
        let a = new qn(l, n);
        this._errorHandler(a);
      }
      return () => {
        let n = this._stacks.get(t.value) || 0;
        this._stacks.set(t.value, n - 1);
      };
    }
    getMostFrequentStack() {
      if (!this._stacks) return;
      let t, e = 0;
      for (let [i, r] of this._stacks) (!t || e < r) && (t = [i, r], e = r);
      return t;
    }
  };
  br._idPool = 1;
  var Vn = br;
  var gi = class s7 {
    constructor(t) {
      this.value = t;
    }
    static create() {
      let t = new Error();
      return new s7(t.stack ?? "");
    }
    print() {
      console.warn(this.value.split(`
`).slice(2).join(`
`));
    }
  };
  var qn = class extends Error {
    constructor(t, e) {
      super(t), this.name = "ListenerLeakError", this.stack = e;
    }
  };
  var Yn = class extends Error {
    constructor(t, e) {
      super(t), this.name = "ListenerRefusalError", this.stack = e;
    }
  };
  var Vl = 0;
  var Pt = class {
    constructor(t) {
      this.value = t;
      this.id = Vl++;
    }
  };
  var ql = 2;
  var Yl = (s15, t) => {
    if (s15 instanceof Pt) t(s15);
    else for (let e = 0; e < s15.length; e++) {
      let i = s15[e];
      i && t(i);
    }
  };
  var _r;
  if (Gl) {
    let s15 = [];
    setInterval(() => {
      s15.length !== 0 && (console.warn("[LEAKING LISTENERS] GC'ed these listeners that were NOT yet disposed:"), console.warn(s15.join(`
`)), s15.length = 0);
    }, 3e3), _r = new FinalizationRegistry((t) => {
      typeof t == "string" && s15.push(t);
    });
  }
  var v2 = class {
    constructor(t) {
      this._size = 0;
      this._options = t, this._leakageMon = po > 0 || this._options?.leakWarningThreshold ? new Vn(t?.onListenerError ?? Lt, this._options?.leakWarningThreshold ?? po) : void 0, this._perfMon = this._options?._profName ? new $n(this._options._profName) : void 0, this._deliveryQueue = this._options?.deliveryQueue;
    }
    dispose() {
      if (!this._disposed) {
        if (this._disposed = true, this._deliveryQueue?.current === this && this._deliveryQueue.reset(), this._listeners) {
          if (fo) {
            let t = this._listeners;
            queueMicrotask(() => {
              Yl(t, (e) => e.stack?.print());
            });
          }
          this._listeners = void 0, this._size = 0;
        }
        this._options?.onDidRemoveLastListener?.(), this._leakageMon?.dispose();
      }
    }
    get event() {
      return this._event ??= (t, e, i) => {
        if (this._leakageMon && this._size > this._leakageMon.threshold ** 2) {
          let a = `[${this._leakageMon.name}] REFUSES to accept new listeners because it exceeded its threshold by far (${this._size} vs ${this._leakageMon.threshold})`;
          console.warn(a);
          let u = this._leakageMon.getMostFrequentStack() ?? ["UNKNOWN stack", -1], h2 = new Yn(`${a}. HINT: Stack shows most frequent listener (${u[1]}-times)`, u[0]);
          return (this._options?.onListenerError || Lt)(h2), D.None;
        }
        if (this._disposed) return D.None;
        e && (t = t.bind(e));
        let r = new Pt(t), n, o2;
        this._leakageMon && this._size >= Math.ceil(this._leakageMon.threshold * 0.2) && (r.stack = gi.create(), n = this._leakageMon.check(r.stack, this._size + 1)), fo && (r.stack = o2 ?? gi.create()), this._listeners ? this._listeners instanceof Pt ? (this._deliveryQueue ??= new jn(), this._listeners = [this._listeners, r]) : this._listeners.push(r) : (this._options?.onWillAddFirstListener?.(this), this._listeners = r, this._options?.onDidAddFirstListener?.(this)), this._size++;
        let l = C(() => {
          _r?.unregister(l), n?.(), this._removeListener(r);
        });
        if (i instanceof Ee ? i.add(l) : Array.isArray(i) && i.push(l), _r) {
          let a = new Error().stack.split(`
`).slice(2, 3).join(`
`).trim(), u = /(file:|vscode-file:\/\/vscode-app)?(\/[^:]*:\d+:\d+)/.exec(a);
          _r.register(l, u?.[2] ?? a, l);
        }
        return l;
      }, this._event;
    }
    _removeListener(t) {
      if (this._options?.onWillRemoveListener?.(this), !this._listeners) return;
      if (this._size === 1) {
        this._listeners = void 0, this._options?.onDidRemoveLastListener?.(this), this._size = 0;
        return;
      }
      let e = this._listeners, i = e.indexOf(t);
      if (i === -1) throw console.log("disposed?", this._disposed), console.log("size?", this._size), console.log("arr?", JSON.stringify(this._listeners)), new Error("Attempted to dispose unknown listener");
      this._size--, e[i] = void 0;
      let r = this._deliveryQueue.current === this;
      if (this._size * ql <= e.length) {
        let n = 0;
        for (let o2 = 0; o2 < e.length; o2++) e[o2] ? e[n++] = e[o2] : r && (this._deliveryQueue.end--, n < this._deliveryQueue.i && this._deliveryQueue.i--);
        e.length = n;
      }
    }
    _deliver(t, e) {
      if (!t) return;
      let i = this._options?.onListenerError || Lt;
      if (!i) {
        t.value(e);
        return;
      }
      try {
        t.value(e);
      } catch (r) {
        i(r);
      }
    }
    _deliverQueue(t) {
      let e = t.current._listeners;
      for (; t.i < t.end; ) this._deliver(e[t.i++], t.value);
      t.reset();
    }
    fire(t) {
      if (this._deliveryQueue?.current && (this._deliverQueue(this._deliveryQueue), this._perfMon?.stop()), this._perfMon?.start(this._size), this._listeners) if (this._listeners instanceof Pt) this._deliver(this._listeners, t);
      else {
        let e = this._deliveryQueue;
        e.enqueue(this, t, this._listeners.length), this._deliverQueue(e);
      }
      this._perfMon?.stop();
    }
    hasListeners() {
      return this._size > 0;
    }
  };
  var jn = class {
    constructor() {
      this.i = -1;
      this.end = 0;
    }
    enqueue(t, e, i) {
      this.i = 0, this.end = i, this.current = t, this.value = e;
    }
    reset() {
      this.i = this.end, this.current = void 0, this.value = void 0;
    }
  };
  var gr = class gr2 {
    constructor() {
      this.mapWindowIdToZoomLevel = /* @__PURE__ */ new Map();
      this._onDidChangeZoomLevel = new v2();
      this.onDidChangeZoomLevel = this._onDidChangeZoomLevel.event;
      this.mapWindowIdToZoomFactor = /* @__PURE__ */ new Map();
      this._onDidChangeFullscreen = new v2();
      this.onDidChangeFullscreen = this._onDidChangeFullscreen.event;
      this.mapWindowIdToFullScreen = /* @__PURE__ */ new Map();
    }
    getZoomLevel(t) {
      return this.mapWindowIdToZoomLevel.get(this.getWindowId(t)) ?? 0;
    }
    setZoomLevel(t, e) {
      if (this.getZoomLevel(e) === t) return;
      let i = this.getWindowId(e);
      this.mapWindowIdToZoomLevel.set(i, t), this._onDidChangeZoomLevel.fire(i);
    }
    getZoomFactor(t) {
      return this.mapWindowIdToZoomFactor.get(this.getWindowId(t)) ?? 1;
    }
    setZoomFactor(t, e) {
      this.mapWindowIdToZoomFactor.set(this.getWindowId(e), t);
    }
    setFullscreen(t, e) {
      if (this.isFullscreen(e) === t) return;
      let i = this.getWindowId(e);
      this.mapWindowIdToFullScreen.set(i, t), this._onDidChangeFullscreen.fire(i);
    }
    isFullscreen(t) {
      return !!this.mapWindowIdToFullScreen.get(this.getWindowId(t));
    }
    getWindowId(t) {
      return t.vscodeWindowId;
    }
  };
  gr.INSTANCE = new gr();
  var Si = gr;
  function Xl(s15, t, e) {
    typeof t == "string" && (t = s15.matchMedia(t)), t.addEventListener("change", e);
  }
  var Eu = Si.INSTANCE.onDidChangeZoomLevel;
  function mo(s15) {
    return Si.INSTANCE.getZoomFactor(s15);
  }
  var Tu = Si.INSTANCE.onDidChangeFullscreen;
  var Ot = typeof navigator == "object" ? navigator.userAgent : "";
  var Ei = Ot.indexOf("Firefox") >= 0;
  var Bt = Ot.indexOf("AppleWebKit") >= 0;
  var Ti = Ot.indexOf("Chrome") >= 0;
  var Sr = !Ti && Ot.indexOf("Safari") >= 0;
  var Iu = Ot.indexOf("Electron/") >= 0;
  var yu = Ot.indexOf("Android") >= 0;
  var vr = false;
  if (typeof fe.matchMedia == "function") {
    let s15 = fe.matchMedia("(display-mode: standalone) or (display-mode: window-controls-overlay)"), t = fe.matchMedia("(display-mode: fullscreen)");
    vr = s15.matches, Xl(fe, s15, ({ matches: e }) => {
      vr && t.matches || (vr = e);
    });
  }
  function _o() {
    return vr;
  }
  var Nt = "en";
  var yr = false;
  var xr = false;
  var Ii = false;
  var Zl = false;
  var vo = false;
  var go = false;
  var Jl = false;
  var Ql = false;
  var ea = false;
  var ta = false;
  var Tr;
  var Ir = Nt;
  var bo = Nt;
  var ia;
  var $e;
  var Ve = globalThis;
  var xe;
  typeof Ve.vscode < "u" && typeof Ve.vscode.process < "u" ? xe = Ve.vscode.process : typeof process < "u" && typeof process?.versions?.node == "string" && (xe = process);
  var So = typeof xe?.versions?.electron == "string";
  var ra = So && xe?.type === "renderer";
  if (typeof xe == "object") {
    yr = xe.platform === "win32", xr = xe.platform === "darwin", Ii = xe.platform === "linux", Zl = Ii && !!xe.env.SNAP && !!xe.env.SNAP_REVISION, Jl = So, ea = !!xe.env.CI || !!xe.env.BUILD_ARTIFACTSTAGINGDIRECTORY, Tr = Nt, Ir = Nt;
    let s15 = xe.env.VSCODE_NLS_CONFIG;
    if (s15) try {
      let t = JSON.parse(s15);
      Tr = t.userLocale, bo = t.osLocale, Ir = t.resolvedLanguage || Nt, ia = t.languagePack?.translationsConfigFile;
    } catch {
    }
    vo = true;
  } else typeof navigator == "object" && !ra ? ($e = navigator.userAgent, yr = $e.indexOf("Windows") >= 0, xr = $e.indexOf("Macintosh") >= 0, Ql = ($e.indexOf("Macintosh") >= 0 || $e.indexOf("iPad") >= 0 || $e.indexOf("iPhone") >= 0) && !!navigator.maxTouchPoints && navigator.maxTouchPoints > 0, Ii = $e.indexOf("Linux") >= 0, ta = $e?.indexOf("Mobi") >= 0, go = true, Ir = globalThis._VSCODE_NLS_LANGUAGE || Nt, Tr = navigator.language.toLowerCase(), bo = Tr) : console.error("Unable to resolve platform.");
  var Xn = 0;
  xr ? Xn = 1 : yr ? Xn = 3 : Ii && (Xn = 2);
  var wr = yr;
  var Te = xr;
  var Zn = Ii;
  var Dr = vo;
  var na = go && typeof Ve.importScripts == "function";
  var xu = na ? Ve.origin : void 0;
  var Fe = $e;
  var st = Ir;
  var sa;
  ((i) => {
    function s15() {
      return st;
    }
    i.value = s15;
    function t() {
      return st.length === 2 ? st === "en" : st.length >= 3 ? st[0] === "e" && st[1] === "n" && st[2] === "-" : false;
    }
    i.isDefaultVariant = t;
    function e() {
      return st === "en";
    }
    i.isDefault = e;
  })(sa ||= {});
  var oa = typeof Ve.postMessage == "function" && !Ve.importScripts;
  var Eo = (() => {
    if (oa) {
      let s15 = [];
      Ve.addEventListener("message", (e) => {
        if (e.data && e.data.vscodeScheduleAsyncWork) for (let i = 0, r = s15.length; i < r; i++) {
          let n = s15[i];
          if (n.id === e.data.vscodeScheduleAsyncWork) {
            s15.splice(i, 1), n.callback();
            return;
          }
        }
      });
      let t = 0;
      return (e) => {
        let i = ++t;
        s15.push({ id: i, callback: e }), Ve.postMessage({ vscodeScheduleAsyncWork: i }, "*");
      };
    }
    return (s15) => setTimeout(s15);
  })();
  var la = !!(Fe && Fe.indexOf("Chrome") >= 0);
  var wu = !!(Fe && Fe.indexOf("Firefox") >= 0);
  var Du = !!(!la && Fe && Fe.indexOf("Safari") >= 0);
  var Ru = !!(Fe && Fe.indexOf("Edg/") >= 0);
  var Lu = !!(Fe && Fe.indexOf("Android") >= 0);
  var ot = typeof navigator == "object" ? navigator : {};
  var aa = { clipboard: { writeText: Dr || document.queryCommandSupported && document.queryCommandSupported("copy") || !!(ot && ot.clipboard && ot.clipboard.writeText), readText: Dr || !!(ot && ot.clipboard && ot.clipboard.readText) }, keyboard: Dr || _o() ? 0 : ot.keyboard || Sr ? 1 : 2, touch: "ontouchstart" in fe || ot.maxTouchPoints > 0, pointerEvents: fe.PointerEvent && ("ontouchstart" in fe || navigator.maxTouchPoints > 0) };
  var yi = class {
    constructor() {
      this._keyCodeToStr = [], this._strToKeyCode = /* @__PURE__ */ Object.create(null);
    }
    define(t, e) {
      this._keyCodeToStr[t] = e, this._strToKeyCode[e.toLowerCase()] = t;
    }
    keyCodeToStr(t) {
      return this._keyCodeToStr[t];
    }
    strToKeyCode(t) {
      return this._strToKeyCode[t.toLowerCase()] || 0;
    }
  };
  var Jn = new yi();
  var To = new yi();
  var Io = new yi();
  var yo = new Array(230);
  var Qn;
  ((o2) => {
    function s15(l) {
      return Jn.keyCodeToStr(l);
    }
    o2.toString = s15;
    function t(l) {
      return Jn.strToKeyCode(l);
    }
    o2.fromString = t;
    function e(l) {
      return To.keyCodeToStr(l);
    }
    o2.toUserSettingsUS = e;
    function i(l) {
      return Io.keyCodeToStr(l);
    }
    o2.toUserSettingsGeneral = i;
    function r(l) {
      return To.strToKeyCode(l) || Io.strToKeyCode(l);
    }
    o2.fromUserSettings = r;
    function n(l) {
      if (l >= 98 && l <= 113) return null;
      switch (l) {
        case 16:
          return "Up";
        case 18:
          return "Down";
        case 15:
          return "Left";
        case 17:
          return "Right";
      }
      return Jn.keyCodeToStr(l);
    }
    o2.toElectronAccelerator = n;
  })(Qn ||= {});
  var Rr = class s8 {
    constructor(t, e, i, r, n) {
      this.ctrlKey = t;
      this.shiftKey = e;
      this.altKey = i;
      this.metaKey = r;
      this.keyCode = n;
    }
    equals(t) {
      return t instanceof s8 && this.ctrlKey === t.ctrlKey && this.shiftKey === t.shiftKey && this.altKey === t.altKey && this.metaKey === t.metaKey && this.keyCode === t.keyCode;
    }
    getHashCode() {
      let t = this.ctrlKey ? "1" : "0", e = this.shiftKey ? "1" : "0", i = this.altKey ? "1" : "0", r = this.metaKey ? "1" : "0";
      return `K${t}${e}${i}${r}${this.keyCode}`;
    }
    isModifierKey() {
      return this.keyCode === 0 || this.keyCode === 5 || this.keyCode === 57 || this.keyCode === 6 || this.keyCode === 4;
    }
    toKeybinding() {
      return new es([this]);
    }
    isDuplicateModifierCase() {
      return this.ctrlKey && this.keyCode === 5 || this.shiftKey && this.keyCode === 4 || this.altKey && this.keyCode === 6 || this.metaKey && this.keyCode === 57;
    }
  };
  var es = class {
    constructor(t) {
      if (t.length === 0) throw eo("chords");
      this.chords = t;
    }
    getHashCode() {
      let t = "";
      for (let e = 0, i = this.chords.length; e < i; e++) e !== 0 && (t += ";"), t += this.chords[e].getHashCode();
      return t;
    }
    equals(t) {
      if (t === null || this.chords.length !== t.chords.length) return false;
      for (let e = 0; e < this.chords.length; e++) if (!this.chords[e].equals(t.chords[e])) return false;
      return true;
    }
  };
  function ca(s15) {
    if (s15.charCode) {
      let e = String.fromCharCode(s15.charCode).toUpperCase();
      return Qn.fromString(e);
    }
    let t = s15.keyCode;
    if (t === 3) return 7;
    if (Ei) switch (t) {
      case 59:
        return 85;
      case 60:
        if (Zn) return 97;
        break;
      case 61:
        return 86;
      case 107:
        return 109;
      case 109:
        return 111;
      case 173:
        return 88;
      case 224:
        if (Te) return 57;
        break;
    }
    else if (Bt) {
      if (Te && t === 93) return 57;
      if (!Te && t === 92) return 57;
    }
    return yo[t] || 0;
  }
  var ua = Te ? 256 : 2048;
  var ha = 512;
  var da = 1024;
  var fa = Te ? 2048 : 256;
  var ft = class {
    constructor(t) {
      this._standardKeyboardEventBrand = true;
      let e = t;
      this.browserEvent = e, this.target = e.target, this.ctrlKey = e.ctrlKey, this.shiftKey = e.shiftKey, this.altKey = e.altKey, this.metaKey = e.metaKey, this.altGraphKey = e.getModifierState?.("AltGraph"), this.keyCode = ca(e), this.code = e.code, this.ctrlKey = this.ctrlKey || this.keyCode === 5, this.altKey = this.altKey || this.keyCode === 6, this.shiftKey = this.shiftKey || this.keyCode === 4, this.metaKey = this.metaKey || this.keyCode === 57, this._asKeybinding = this._computeKeybinding(), this._asKeyCodeChord = this._computeKeyCodeChord();
    }
    preventDefault() {
      this.browserEvent && this.browserEvent.preventDefault && this.browserEvent.preventDefault();
    }
    stopPropagation() {
      this.browserEvent && this.browserEvent.stopPropagation && this.browserEvent.stopPropagation();
    }
    toKeyCodeChord() {
      return this._asKeyCodeChord;
    }
    equals(t) {
      return this._asKeybinding === t;
    }
    _computeKeybinding() {
      let t = 0;
      this.keyCode !== 5 && this.keyCode !== 4 && this.keyCode !== 6 && this.keyCode !== 57 && (t = this.keyCode);
      let e = 0;
      return this.ctrlKey && (e |= ua), this.altKey && (e |= ha), this.shiftKey && (e |= da), this.metaKey && (e |= fa), e |= t, e;
    }
    _computeKeyCodeChord() {
      let t = 0;
      return this.keyCode !== 5 && this.keyCode !== 4 && this.keyCode !== 6 && this.keyCode !== 57 && (t = this.keyCode), new Rr(this.ctrlKey, this.shiftKey, this.altKey, this.metaKey, t);
    }
  };
  var wo = /* @__PURE__ */ new WeakMap();
  function pa(s15) {
    if (!s15.parent || s15.parent === s15) return null;
    try {
      let t = s15.location, e = s15.parent.location;
      if (t.origin !== "null" && e.origin !== "null" && t.origin !== e.origin) return null;
    } catch {
      return null;
    }
    return s15.parent;
  }
  var Lr = class {
    static getSameOriginWindowChain(t) {
      let e = wo.get(t);
      if (!e) {
        e = [], wo.set(t, e);
        let i = t, r;
        do
          r = pa(i), r ? e.push({ window: new WeakRef(i), iframeElement: i.frameElement || null }) : e.push({ window: new WeakRef(i), iframeElement: null }), i = r;
        while (i);
      }
      return e.slice(0);
    }
    static getPositionOfChildWindowRelativeToAncestorWindow(t, e) {
      if (!e || t === e) return { top: 0, left: 0 };
      let i = 0, r = 0, n = this.getSameOriginWindowChain(t);
      for (let o2 of n) {
        let l = o2.window.deref();
        if (i += l?.scrollY ?? 0, r += l?.scrollX ?? 0, l === e || !o2.iframeElement) break;
        let a = o2.iframeElement.getBoundingClientRect();
        i += a.top, r += a.left;
      }
      return { top: i, left: r };
    }
  };
  var qe = class {
    constructor(t, e) {
      this.timestamp = Date.now(), this.browserEvent = e, this.leftButton = e.button === 0, this.middleButton = e.button === 1, this.rightButton = e.button === 2, this.buttons = e.buttons, this.target = e.target, this.detail = e.detail || 1, e.type === "dblclick" && (this.detail = 2), this.ctrlKey = e.ctrlKey, this.shiftKey = e.shiftKey, this.altKey = e.altKey, this.metaKey = e.metaKey, typeof e.pageX == "number" ? (this.posx = e.pageX, this.posy = e.pageY) : (this.posx = e.clientX + this.target.ownerDocument.body.scrollLeft + this.target.ownerDocument.documentElement.scrollLeft, this.posy = e.clientY + this.target.ownerDocument.body.scrollTop + this.target.ownerDocument.documentElement.scrollTop);
      let i = Lr.getPositionOfChildWindowRelativeToAncestorWindow(t, e.view);
      this.posx -= i.left, this.posy -= i.top;
    }
    preventDefault() {
      this.browserEvent.preventDefault();
    }
    stopPropagation() {
      this.browserEvent.stopPropagation();
    }
  };
  var xi = class {
    constructor(t, e = 0, i = 0) {
      this.browserEvent = t || null, this.target = t ? t.target || t.targetNode || t.srcElement : null, this.deltaY = i, this.deltaX = e;
      let r = false;
      if (Ti) {
        let n = navigator.userAgent.match(/Chrome\/(\d+)/);
        r = (n ? parseInt(n[1]) : 123) <= 122;
      }
      if (t) {
        let n = t, o2 = t, l = t.view?.devicePixelRatio || 1;
        if (typeof n.wheelDeltaY < "u") r ? this.deltaY = n.wheelDeltaY / (120 * l) : this.deltaY = n.wheelDeltaY / 120;
        else if (typeof o2.VERTICAL_AXIS < "u" && o2.axis === o2.VERTICAL_AXIS) this.deltaY = -o2.detail / 3;
        else if (t.type === "wheel") {
          let a = t;
          a.deltaMode === a.DOM_DELTA_LINE ? Ei && !Te ? this.deltaY = -t.deltaY / 3 : this.deltaY = -t.deltaY : this.deltaY = -t.deltaY / 40;
        }
        if (typeof n.wheelDeltaX < "u") Sr && wr ? this.deltaX = -(n.wheelDeltaX / 120) : r ? this.deltaX = n.wheelDeltaX / (120 * l) : this.deltaX = n.wheelDeltaX / 120;
        else if (typeof o2.HORIZONTAL_AXIS < "u" && o2.axis === o2.HORIZONTAL_AXIS) this.deltaX = -t.detail / 3;
        else if (t.type === "wheel") {
          let a = t;
          a.deltaMode === a.DOM_DELTA_LINE ? Ei && !Te ? this.deltaX = -t.deltaX / 3 : this.deltaX = -t.deltaX : this.deltaX = -t.deltaX / 40;
        }
        this.deltaY === 0 && this.deltaX === 0 && t.wheelDelta && (r ? this.deltaY = t.wheelDelta / (120 * l) : this.deltaY = t.wheelDelta / 120);
      }
    }
    preventDefault() {
      this.browserEvent?.preventDefault();
    }
    stopPropagation() {
      this.browserEvent?.stopPropagation();
    }
  };
  var Do = Object.freeze(function(s15, t) {
    let e = setTimeout(s15.bind(t), 0);
    return { dispose() {
      clearTimeout(e);
    } };
  });
  var ma;
  ((i) => {
    function s15(r) {
      return r === i.None || r === i.Cancelled || r instanceof ts ? true : !r || typeof r != "object" ? false : typeof r.isCancellationRequested == "boolean" && typeof r.onCancellationRequested == "function";
    }
    i.isCancellationToken = s15, i.None = Object.freeze({ isCancellationRequested: false, onCancellationRequested: $.None }), i.Cancelled = Object.freeze({ isCancellationRequested: true, onCancellationRequested: Do });
  })(ma ||= {});
  var ts = class {
    constructor() {
      this._isCancelled = false;
      this._emitter = null;
    }
    cancel() {
      this._isCancelled || (this._isCancelled = true, this._emitter && (this._emitter.fire(void 0), this.dispose()));
    }
    get isCancellationRequested() {
      return this._isCancelled;
    }
    get onCancellationRequested() {
      return this._isCancelled ? Do : (this._emitter || (this._emitter = new v2()), this._emitter.event);
    }
    dispose() {
      this._emitter && (this._emitter.dispose(), this._emitter = null);
    }
  };
  var Ye = class {
    constructor(t, e) {
      this._isDisposed = false;
      this._token = -1, typeof t == "function" && typeof e == "number" && this.setIfNotSet(t, e);
    }
    dispose() {
      this.cancel(), this._isDisposed = true;
    }
    cancel() {
      this._token !== -1 && (clearTimeout(this._token), this._token = -1);
    }
    cancelAndSet(t, e) {
      if (this._isDisposed) throw new Rt("Calling 'cancelAndSet' on a disposed TimeoutTimer");
      this.cancel(), this._token = setTimeout(() => {
        this._token = -1, t();
      }, e);
    }
    setIfNotSet(t, e) {
      if (this._isDisposed) throw new Rt("Calling 'setIfNotSet' on a disposed TimeoutTimer");
      this._token === -1 && (this._token = setTimeout(() => {
        this._token = -1, t();
      }, e));
    }
  };
  var kr = class {
    constructor() {
      this.disposable = void 0;
      this.isDisposed = false;
    }
    cancel() {
      this.disposable?.dispose(), this.disposable = void 0;
    }
    cancelAndSet(t, e, i = globalThis) {
      if (this.isDisposed) throw new Rt("Calling 'cancelAndSet' on a disposed IntervalTimer");
      this.cancel();
      let r = i.setInterval(() => {
        t();
      }, e);
      this.disposable = C(() => {
        i.clearInterval(r), this.disposable = void 0;
      });
    }
    dispose() {
      this.cancel(), this.isDisposed = true;
    }
  };
  var ba;
  var Ar;
  (function() {
    typeof globalThis.requestIdleCallback != "function" || typeof globalThis.cancelIdleCallback != "function" ? Ar = (s15, t) => {
      Eo(() => {
        if (e) return;
        let i = Date.now() + 15;
        t(Object.freeze({ didTimeout: true, timeRemaining() {
          return Math.max(0, i - Date.now());
        } }));
      });
      let e = false;
      return { dispose() {
        e || (e = true);
      } };
    } : Ar = (s15, t, e) => {
      let i = s15.requestIdleCallback(t, typeof e == "number" ? { timeout: e } : void 0), r = false;
      return { dispose() {
        r || (r = true, s15.cancelIdleCallback(i));
      } };
    }, ba = (s15) => Ar(globalThis, s15);
  })();
  var va;
  ((e) => {
    async function s15(i) {
      let r, n = await Promise.all(i.map((o2) => o2.then((l) => l, (l) => {
        r || (r = l);
      })));
      if (typeof r < "u") throw r;
      return n;
    }
    e.settled = s15;
    function t(i) {
      return new Promise(async (r, n) => {
        try {
          await i(r, n);
        } catch (o2) {
          n(o2);
        }
      });
    }
    e.withAsyncBody = t;
  })(va ||= {});
  var _e = class _e2 {
    static fromArray(t) {
      return new _e2((e) => {
        e.emitMany(t);
      });
    }
    static fromPromise(t) {
      return new _e2(async (e) => {
        e.emitMany(await t);
      });
    }
    static fromPromises(t) {
      return new _e2(async (e) => {
        await Promise.all(t.map(async (i) => e.emitOne(await i)));
      });
    }
    static merge(t) {
      return new _e2(async (e) => {
        await Promise.all(t.map(async (i) => {
          for await (let r of i) e.emitOne(r);
        }));
      });
    }
    constructor(t, e) {
      this._state = 0, this._results = [], this._error = null, this._onReturn = e, this._onStateChanged = new v2(), queueMicrotask(async () => {
        let i = { emitOne: (r) => this.emitOne(r), emitMany: (r) => this.emitMany(r), reject: (r) => this.reject(r) };
        try {
          await Promise.resolve(t(i)), this.resolve();
        } catch (r) {
          this.reject(r);
        } finally {
          i.emitOne = void 0, i.emitMany = void 0, i.reject = void 0;
        }
      });
    }
    [Symbol.asyncIterator]() {
      let t = 0;
      return { next: async () => {
        do {
          if (this._state === 2) throw this._error;
          if (t < this._results.length) return { done: false, value: this._results[t++] };
          if (this._state === 1) return { done: true, value: void 0 };
          await $.toPromise(this._onStateChanged.event);
        } while (true);
      }, return: async () => (this._onReturn?.(), { done: true, value: void 0 }) };
    }
    static map(t, e) {
      return new _e2(async (i) => {
        for await (let r of t) i.emitOne(e(r));
      });
    }
    map(t) {
      return _e2.map(this, t);
    }
    static filter(t, e) {
      return new _e2(async (i) => {
        for await (let r of t) e(r) && i.emitOne(r);
      });
    }
    filter(t) {
      return _e2.filter(this, t);
    }
    static coalesce(t) {
      return _e2.filter(t, (e) => !!e);
    }
    coalesce() {
      return _e2.coalesce(this);
    }
    static async toPromise(t) {
      let e = [];
      for await (let i of t) e.push(i);
      return e;
    }
    toPromise() {
      return _e2.toPromise(this);
    }
    emitOne(t) {
      this._state === 0 && (this._results.push(t), this._onStateChanged.fire());
    }
    emitMany(t) {
      this._state === 0 && (this._results = this._results.concat(t), this._onStateChanged.fire());
    }
    resolve() {
      this._state === 0 && (this._state = 1, this._onStateChanged.fire());
    }
    reject(t) {
      this._state === 0 && (this._state = 2, this._error = t, this._onStateChanged.fire());
    }
  };
  _e.EMPTY = _e.fromArray([]);
  function Lo(s15) {
    return 55296 <= s15 && s15 <= 56319;
  }
  function is(s15) {
    return 56320 <= s15 && s15 <= 57343;
  }
  function Ao(s15, t) {
    return (s15 - 55296 << 10) + (t - 56320) + 65536;
  }
  function Mo(s15) {
    return ns(s15, 0);
  }
  function ns(s15, t) {
    switch (typeof s15) {
      case "object":
        return s15 === null ? je(349, t) : Array.isArray(s15) ? Ea(s15, t) : Ta(s15, t);
      case "string":
        return Po(s15, t);
      case "boolean":
        return Sa(s15, t);
      case "number":
        return je(s15, t);
      case "undefined":
        return je(937, t);
      default:
        return je(617, t);
    }
  }
  function je(s15, t) {
    return (t << 5) - t + s15 | 0;
  }
  function Sa(s15, t) {
    return je(s15 ? 433 : 863, t);
  }
  function Po(s15, t) {
    t = je(149417, t);
    for (let e = 0, i = s15.length; e < i; e++) t = je(s15.charCodeAt(e), t);
    return t;
  }
  function Ea(s15, t) {
    return t = je(104579, t), s15.reduce((e, i) => ns(i, e), t);
  }
  function Ta(s15, t) {
    return t = je(181387, t), Object.keys(s15).sort().reduce((e, i) => (e = Po(i, e), ns(s15[i], e)), t);
  }
  function rs(s15, t, e = 32) {
    let i = e - t, r = ~((1 << i) - 1);
    return (s15 << t | (r & s15) >>> i) >>> 0;
  }
  function ko(s15, t = 0, e = s15.byteLength, i = 0) {
    for (let r = 0; r < e; r++) s15[t + r] = i;
  }
  function Ia(s15, t, e = "0") {
    for (; s15.length < t; ) s15 = e + s15;
    return s15;
  }
  function wi(s15, t = 32) {
    return s15 instanceof ArrayBuffer ? Array.from(new Uint8Array(s15)).map((e) => e.toString(16).padStart(2, "0")).join("") : Ia((s15 >>> 0).toString(16), t / 4);
  }
  var Cr = class Cr2 {
    constructor() {
      this._h0 = 1732584193;
      this._h1 = 4023233417;
      this._h2 = 2562383102;
      this._h3 = 271733878;
      this._h4 = 3285377520;
      this._buff = new Uint8Array(67), this._buffDV = new DataView(this._buff.buffer), this._buffLen = 0, this._totalLen = 0, this._leftoverHighSurrogate = 0, this._finished = false;
    }
    update(t) {
      let e = t.length;
      if (e === 0) return;
      let i = this._buff, r = this._buffLen, n = this._leftoverHighSurrogate, o2, l;
      for (n !== 0 ? (o2 = n, l = -1, n = 0) : (o2 = t.charCodeAt(0), l = 0); ; ) {
        let a = o2;
        if (Lo(o2)) if (l + 1 < e) {
          let u = t.charCodeAt(l + 1);
          is(u) ? (l++, a = Ao(o2, u)) : a = 65533;
        } else {
          n = o2;
          break;
        }
        else is(o2) && (a = 65533);
        if (r = this._push(i, r, a), l++, l < e) o2 = t.charCodeAt(l);
        else break;
      }
      this._buffLen = r, this._leftoverHighSurrogate = n;
    }
    _push(t, e, i) {
      return i < 128 ? t[e++] = i : i < 2048 ? (t[e++] = 192 | (i & 1984) >>> 6, t[e++] = 128 | (i & 63) >>> 0) : i < 65536 ? (t[e++] = 224 | (i & 61440) >>> 12, t[e++] = 128 | (i & 4032) >>> 6, t[e++] = 128 | (i & 63) >>> 0) : (t[e++] = 240 | (i & 1835008) >>> 18, t[e++] = 128 | (i & 258048) >>> 12, t[e++] = 128 | (i & 4032) >>> 6, t[e++] = 128 | (i & 63) >>> 0), e >= 64 && (this._step(), e -= 64, this._totalLen += 64, t[0] = t[64], t[1] = t[65], t[2] = t[66]), e;
    }
    digest() {
      return this._finished || (this._finished = true, this._leftoverHighSurrogate && (this._leftoverHighSurrogate = 0, this._buffLen = this._push(this._buff, this._buffLen, 65533)), this._totalLen += this._buffLen, this._wrapUp()), wi(this._h0) + wi(this._h1) + wi(this._h2) + wi(this._h3) + wi(this._h4);
    }
    _wrapUp() {
      this._buff[this._buffLen++] = 128, ko(this._buff, this._buffLen), this._buffLen > 56 && (this._step(), ko(this._buff));
      let t = 8 * this._totalLen;
      this._buffDV.setUint32(56, Math.floor(t / 4294967296), false), this._buffDV.setUint32(60, t % 4294967296, false), this._step();
    }
    _step() {
      let t = Cr2._bigBlock32, e = this._buffDV;
      for (let c = 0; c < 64; c += 4) t.setUint32(c, e.getUint32(c, false), false);
      for (let c = 64; c < 320; c += 4) t.setUint32(c, rs(t.getUint32(c - 12, false) ^ t.getUint32(c - 32, false) ^ t.getUint32(c - 56, false) ^ t.getUint32(c - 64, false), 1), false);
      let i = this._h0, r = this._h1, n = this._h2, o2 = this._h3, l = this._h4, a, u, h2;
      for (let c = 0; c < 80; c++) c < 20 ? (a = r & n | ~r & o2, u = 1518500249) : c < 40 ? (a = r ^ n ^ o2, u = 1859775393) : c < 60 ? (a = r & n | r & o2 | n & o2, u = 2400959708) : (a = r ^ n ^ o2, u = 3395469782), h2 = rs(i, 5) + a + l + u + t.getUint32(c * 4, false) & 4294967295, l = o2, o2 = n, n = rs(r, 30), r = i, i = h2;
      this._h0 = this._h0 + i & 4294967295, this._h1 = this._h1 + r & 4294967295, this._h2 = this._h2 + n & 4294967295, this._h3 = this._h3 + o2 & 4294967295, this._h4 = this._h4 + l & 4294967295;
    }
  };
  Cr._bigBlock32 = new DataView(new ArrayBuffer(320));
  var { registerWindow: Bh, getWindow: be, getDocument: Nh, getWindows: Fh, getWindowsCount: Hh, getWindowId: Oo, getWindowById: Wh, hasWindow: Uh, onDidRegisterWindow: No, onWillUnregisterWindow: Kh, onDidUnregisterWindow: zh } = (function() {
    let s15 = /* @__PURE__ */ new Map();
    fe;
    let t = { window: fe, disposables: new Ee() };
    s15.set(fe.vscodeWindowId, t);
    let e = new v2(), i = new v2(), r = new v2();
    function n(o2, l) {
      return (typeof o2 == "number" ? s15.get(o2) : void 0) ?? (l ? t : void 0);
    }
    return { onDidRegisterWindow: e.event, onWillUnregisterWindow: r.event, onDidUnregisterWindow: i.event, registerWindow(o2) {
      if (s15.has(o2.vscodeWindowId)) return D.None;
      let l = new Ee(), a = { window: o2, disposables: l.add(new Ee()) };
      return s15.set(o2.vscodeWindowId, a), l.add(C(() => {
        s15.delete(o2.vscodeWindowId), i.fire(o2);
      })), l.add(L(o2, Y.BEFORE_UNLOAD, () => {
        r.fire(o2);
      })), e.fire(a), l;
    }, getWindows() {
      return s15.values();
    }, getWindowsCount() {
      return s15.size;
    }, getWindowId(o2) {
      return o2.vscodeWindowId;
    }, hasWindow(o2) {
      return s15.has(o2);
    }, getWindowById: n, getWindow(o2) {
      let l = o2;
      if (l?.ownerDocument?.defaultView) return l.ownerDocument.defaultView.window;
      let a = o2;
      return a?.view ? a.view.window : fe;
    }, getDocument(o2) {
      return be(o2).document;
    } };
  })();
  var ss = class {
    constructor(t, e, i, r) {
      this._node = t, this._type = e, this._handler = i, this._options = r || false, this._node.addEventListener(this._type, this._handler, this._options);
    }
    dispose() {
      this._handler && (this._node.removeEventListener(this._type, this._handler, this._options), this._node = null, this._handler = null);
    }
  };
  function L(s15, t, e, i) {
    return new ss(s15, t, e, i);
  }
  function ya(s15, t) {
    return function(e) {
      return t(new qe(s15, e));
    };
  }
  function xa(s15) {
    return function(t) {
      return s15(new ft(t));
    };
  }
  var os = function(t, e, i, r) {
    let n = i;
    return e === "click" || e === "mousedown" || e === "contextmenu" ? n = ya(be(t), i) : (e === "keydown" || e === "keypress" || e === "keyup") && (n = xa(i)), L(t, e, n, r);
  };
  var wa;
  var mt;
  var Mr = class extends kr {
    constructor(t) {
      super(), this.defaultTarget = t && be(t);
    }
    cancelAndSet(t, e, i) {
      return super.cancelAndSet(t, e, i ?? this.defaultTarget);
    }
  };
  var Di = class {
    constructor(t, e = 0) {
      this._runner = t, this.priority = e, this._canceled = false;
    }
    dispose() {
      this._canceled = true;
    }
    execute() {
      if (!this._canceled) try {
        this._runner();
      } catch (t) {
        Lt(t);
      }
    }
    static sort(t, e) {
      return e.priority - t.priority;
    }
  };
  (function() {
    let s15 = /* @__PURE__ */ new Map(), t = /* @__PURE__ */ new Map(), e = /* @__PURE__ */ new Map(), i = /* @__PURE__ */ new Map(), r = (n) => {
      e.set(n, false);
      let o2 = s15.get(n) ?? [];
      for (t.set(n, o2), s15.set(n, []), i.set(n, true); o2.length > 0; ) o2.sort(Di.sort), o2.shift().execute();
      i.set(n, false);
    };
    mt = (n, o2, l = 0) => {
      let a = Oo(n), u = new Di(o2, l), h2 = s15.get(a);
      return h2 || (h2 = [], s15.set(a, h2)), h2.push(u), e.get(a) || (e.set(a, true), n.requestAnimationFrame(() => r(a))), u;
    }, wa = (n, o2, l) => {
      let a = Oo(n);
      if (i.get(a)) {
        let u = new Di(o2, l), h2 = t.get(a);
        return h2 || (h2 = [], t.set(a, h2)), h2.push(u), u;
      } else return mt(n, o2, l);
    };
  })();
  var pt = class pt2 {
    constructor(t, e) {
      this.width = t;
      this.height = e;
    }
    with(t = this.width, e = this.height) {
      return t !== this.width || e !== this.height ? new pt2(t, e) : this;
    }
    static is(t) {
      return typeof t == "object" && typeof t.height == "number" && typeof t.width == "number";
    }
    static lift(t) {
      return t instanceof pt2 ? t : new pt2(t.width, t.height);
    }
    static equals(t, e) {
      return t === e ? true : !t || !e ? false : t.width === e.width && t.height === e.height;
    }
  };
  pt.None = new pt(0, 0);
  function Fo(s15) {
    let t = s15.getBoundingClientRect(), e = be(s15);
    return { left: t.left + e.scrollX, top: t.top + e.scrollY, width: t.width, height: t.height };
  }
  var Gh = new class {
    constructor() {
      this.mutationObservers = /* @__PURE__ */ new Map();
    }
    observe(s15, t, e) {
      let i = this.mutationObservers.get(s15);
      i || (i = /* @__PURE__ */ new Map(), this.mutationObservers.set(s15, i));
      let r = Mo(e), n = i.get(r);
      if (n) n.users += 1;
      else {
        let o2 = new v2(), l = new MutationObserver((u) => o2.fire(u));
        l.observe(s15, e);
        let a = n = { users: 1, observer: l, onDidMutate: o2.event };
        t.add(C(() => {
          a.users -= 1, a.users === 0 && (o2.dispose(), l.disconnect(), i?.delete(r), i?.size === 0 && this.mutationObservers.delete(s15));
        })), i.set(r, n);
      }
      return n.onDidMutate;
    }
  }();
  var Y = { CLICK: "click", AUXCLICK: "auxclick", DBLCLICK: "dblclick", MOUSE_UP: "mouseup", MOUSE_DOWN: "mousedown", MOUSE_OVER: "mouseover", MOUSE_MOVE: "mousemove", MOUSE_OUT: "mouseout", MOUSE_ENTER: "mouseenter", MOUSE_LEAVE: "mouseleave", MOUSE_WHEEL: "wheel", POINTER_UP: "pointerup", POINTER_DOWN: "pointerdown", POINTER_MOVE: "pointermove", POINTER_LEAVE: "pointerleave", CONTEXT_MENU: "contextmenu", WHEEL: "wheel", KEY_DOWN: "keydown", KEY_PRESS: "keypress", KEY_UP: "keyup", LOAD: "load", BEFORE_UNLOAD: "beforeunload", UNLOAD: "unload", PAGE_SHOW: "pageshow", PAGE_HIDE: "pagehide", PASTE: "paste", ABORT: "abort", ERROR: "error", RESIZE: "resize", SCROLL: "scroll", FULLSCREEN_CHANGE: "fullscreenchange", WK_FULLSCREEN_CHANGE: "webkitfullscreenchange", SELECT: "select", CHANGE: "change", SUBMIT: "submit", RESET: "reset", FOCUS: "focus", FOCUS_IN: "focusin", FOCUS_OUT: "focusout", BLUR: "blur", INPUT: "input", STORAGE: "storage", DRAG_START: "dragstart", DRAG: "drag", DRAG_ENTER: "dragenter", DRAG_LEAVE: "dragleave", DRAG_OVER: "dragover", DROP: "drop", DRAG_END: "dragend", ANIMATION_START: Bt ? "webkitAnimationStart" : "animationstart", ANIMATION_END: Bt ? "webkitAnimationEnd" : "animationend", ANIMATION_ITERATION: Bt ? "webkitAnimationIteration" : "animationiteration" };
  var Da = /([\w\-]+)?(#([\w\-]+))?((\.([\w\-]+))*)/;
  function Ho(s15, t, e, ...i) {
    let r = Da.exec(t);
    if (!r) throw new Error("Bad use of emmet");
    let n = r[1] || "div", o2;
    return s15 !== "http://www.w3.org/1999/xhtml" ? o2 = document.createElementNS(s15, n) : o2 = document.createElement(n), r[3] && (o2.id = r[3]), r[4] && (o2.className = r[4].replace(/\./g, " ").trim()), e && Object.entries(e).forEach(([l, a]) => {
      typeof a > "u" || (/^on\w+$/.test(l) ? o2[l] = a : l === "selected" ? a && o2.setAttribute(l, "true") : o2.setAttribute(l, a));
    }), o2.append(...i), o2;
  }
  function Ra(s15, t, ...e) {
    return Ho("http://www.w3.org/1999/xhtml", s15, t, ...e);
  }
  Ra.SVG = function(s15, t, ...e) {
    return Ho("http://www.w3.org/2000/svg", s15, t, ...e);
  };
  var ls = class {
    constructor(t) {
      this.domNode = t;
      this._maxWidth = "";
      this._width = "";
      this._height = "";
      this._top = "";
      this._left = "";
      this._bottom = "";
      this._right = "";
      this._paddingTop = "";
      this._paddingLeft = "";
      this._paddingBottom = "";
      this._paddingRight = "";
      this._fontFamily = "";
      this._fontWeight = "";
      this._fontSize = "";
      this._fontStyle = "";
      this._fontFeatureSettings = "";
      this._fontVariationSettings = "";
      this._textDecoration = "";
      this._lineHeight = "";
      this._letterSpacing = "";
      this._className = "";
      this._display = "";
      this._position = "";
      this._visibility = "";
      this._color = "";
      this._backgroundColor = "";
      this._layerHint = false;
      this._contain = "none";
      this._boxShadow = "";
    }
    setMaxWidth(t) {
      let e = Ie(t);
      this._maxWidth !== e && (this._maxWidth = e, this.domNode.style.maxWidth = this._maxWidth);
    }
    setWidth(t) {
      let e = Ie(t);
      this._width !== e && (this._width = e, this.domNode.style.width = this._width);
    }
    setHeight(t) {
      let e = Ie(t);
      this._height !== e && (this._height = e, this.domNode.style.height = this._height);
    }
    setTop(t) {
      let e = Ie(t);
      this._top !== e && (this._top = e, this.domNode.style.top = this._top);
    }
    setLeft(t) {
      let e = Ie(t);
      this._left !== e && (this._left = e, this.domNode.style.left = this._left);
    }
    setBottom(t) {
      let e = Ie(t);
      this._bottom !== e && (this._bottom = e, this.domNode.style.bottom = this._bottom);
    }
    setRight(t) {
      let e = Ie(t);
      this._right !== e && (this._right = e, this.domNode.style.right = this._right);
    }
    setPaddingTop(t) {
      let e = Ie(t);
      this._paddingTop !== e && (this._paddingTop = e, this.domNode.style.paddingTop = this._paddingTop);
    }
    setPaddingLeft(t) {
      let e = Ie(t);
      this._paddingLeft !== e && (this._paddingLeft = e, this.domNode.style.paddingLeft = this._paddingLeft);
    }
    setPaddingBottom(t) {
      let e = Ie(t);
      this._paddingBottom !== e && (this._paddingBottom = e, this.domNode.style.paddingBottom = this._paddingBottom);
    }
    setPaddingRight(t) {
      let e = Ie(t);
      this._paddingRight !== e && (this._paddingRight = e, this.domNode.style.paddingRight = this._paddingRight);
    }
    setFontFamily(t) {
      this._fontFamily !== t && (this._fontFamily = t, this.domNode.style.fontFamily = this._fontFamily);
    }
    setFontWeight(t) {
      this._fontWeight !== t && (this._fontWeight = t, this.domNode.style.fontWeight = this._fontWeight);
    }
    setFontSize(t) {
      let e = Ie(t);
      this._fontSize !== e && (this._fontSize = e, this.domNode.style.fontSize = this._fontSize);
    }
    setFontStyle(t) {
      this._fontStyle !== t && (this._fontStyle = t, this.domNode.style.fontStyle = this._fontStyle);
    }
    setFontFeatureSettings(t) {
      this._fontFeatureSettings !== t && (this._fontFeatureSettings = t, this.domNode.style.fontFeatureSettings = this._fontFeatureSettings);
    }
    setFontVariationSettings(t) {
      this._fontVariationSettings !== t && (this._fontVariationSettings = t, this.domNode.style.fontVariationSettings = this._fontVariationSettings);
    }
    setTextDecoration(t) {
      this._textDecoration !== t && (this._textDecoration = t, this.domNode.style.textDecoration = this._textDecoration);
    }
    setLineHeight(t) {
      let e = Ie(t);
      this._lineHeight !== e && (this._lineHeight = e, this.domNode.style.lineHeight = this._lineHeight);
    }
    setLetterSpacing(t) {
      let e = Ie(t);
      this._letterSpacing !== e && (this._letterSpacing = e, this.domNode.style.letterSpacing = this._letterSpacing);
    }
    setClassName(t) {
      this._className !== t && (this._className = t, this.domNode.className = this._className);
    }
    toggleClassName(t, e) {
      this.domNode.classList.toggle(t, e), this._className = this.domNode.className;
    }
    setDisplay(t) {
      this._display !== t && (this._display = t, this.domNode.style.display = this._display);
    }
    setPosition(t) {
      this._position !== t && (this._position = t, this.domNode.style.position = this._position);
    }
    setVisibility(t) {
      this._visibility !== t && (this._visibility = t, this.domNode.style.visibility = this._visibility);
    }
    setColor(t) {
      this._color !== t && (this._color = t, this.domNode.style.color = this._color);
    }
    setBackgroundColor(t) {
      this._backgroundColor !== t && (this._backgroundColor = t, this.domNode.style.backgroundColor = this._backgroundColor);
    }
    setLayerHinting(t) {
      this._layerHint !== t && (this._layerHint = t, this.domNode.style.transform = this._layerHint ? "translate3d(0px, 0px, 0px)" : "");
    }
    setBoxShadow(t) {
      this._boxShadow !== t && (this._boxShadow = t, this.domNode.style.boxShadow = t);
    }
    setContain(t) {
      this._contain !== t && (this._contain = t, this.domNode.style.contain = this._contain);
    }
    setAttribute(t, e) {
      this.domNode.setAttribute(t, e);
    }
    removeAttribute(t) {
      this.domNode.removeAttribute(t);
    }
    appendChild(t) {
      this.domNode.appendChild(t.domNode);
    }
    removeChild(t) {
      this.domNode.removeChild(t.domNode);
    }
  };
  function Ie(s15) {
    return typeof s15 == "number" ? `${s15}px` : s15;
  }
  function _t(s15) {
    return new ls(s15);
  }
  var Wt = class {
    constructor() {
      this._hooks = new Ee();
      this._pointerMoveCallback = null;
      this._onStopCallback = null;
    }
    dispose() {
      this.stopMonitoring(false), this._hooks.dispose();
    }
    stopMonitoring(t, e) {
      if (!this.isMonitoring()) return;
      this._hooks.clear(), this._pointerMoveCallback = null;
      let i = this._onStopCallback;
      this._onStopCallback = null, t && i && i(e);
    }
    isMonitoring() {
      return !!this._pointerMoveCallback;
    }
    startMonitoring(t, e, i, r, n) {
      this.isMonitoring() && this.stopMonitoring(false), this._pointerMoveCallback = r, this._onStopCallback = n;
      let o2 = t;
      try {
        t.setPointerCapture(e), this._hooks.add(C(() => {
          try {
            t.releasePointerCapture(e);
          } catch {
          }
        }));
      } catch {
        o2 = be(t);
      }
      this._hooks.add(L(o2, Y.POINTER_MOVE, (l) => {
        if (l.buttons !== i) {
          this.stopMonitoring(true);
          return;
        }
        l.preventDefault(), this._pointerMoveCallback(l);
      })), this._hooks.add(L(o2, Y.POINTER_UP, (l) => this.stopMonitoring(true)));
    }
  };
  function Wo(s15, t, e) {
    let i = null, r = null;
    if (typeof e.value == "function" ? (i = "value", r = e.value, r.length !== 0 && console.warn("Memoize should only be used in functions with zero parameters")) : typeof e.get == "function" && (i = "get", r = e.get), !r) throw new Error("not supported");
    let n = `$memoize$${t}`;
    e[i] = function(...o2) {
      return this.hasOwnProperty(n) || Object.defineProperty(this, n, { configurable: false, enumerable: false, writable: false, value: r.apply(this, o2) }), this[n];
    };
  }
  var He;
  ((n) => (n.Tap = "-xterm-gesturetap", n.Change = "-xterm-gesturechange", n.Start = "-xterm-gesturestart", n.End = "-xterm-gesturesend", n.Contextmenu = "-xterm-gesturecontextmenu"))(He ||= {});
  var Q = class Q2 extends D {
    constructor() {
      super();
      this.dispatched = false;
      this.targets = new Ct();
      this.ignoreTargets = new Ct();
      this.activeTouches = {}, this.handle = null, this._lastSetTapCountTime = 0, this._register($.runAndSubscribe(No, ({ window: e, disposables: i }) => {
        i.add(L(e.document, "touchstart", (r) => this.onTouchStart(r), { passive: false })), i.add(L(e.document, "touchend", (r) => this.onTouchEnd(e, r))), i.add(L(e.document, "touchmove", (r) => this.onTouchMove(r), { passive: false }));
      }, { window: fe, disposables: this._store }));
    }
    static addTarget(e) {
      if (!Q2.isTouchDevice()) return D.None;
      Q2.INSTANCE || (Q2.INSTANCE = Gn(new Q2()));
      let i = Q2.INSTANCE.targets.push(e);
      return C(i);
    }
    static ignoreTarget(e) {
      if (!Q2.isTouchDevice()) return D.None;
      Q2.INSTANCE || (Q2.INSTANCE = Gn(new Q2()));
      let i = Q2.INSTANCE.ignoreTargets.push(e);
      return C(i);
    }
    static isTouchDevice() {
      return "ontouchstart" in fe || navigator.maxTouchPoints > 0;
    }
    dispose() {
      this.handle && (this.handle.dispose(), this.handle = null), super.dispose();
    }
    onTouchStart(e) {
      let i = Date.now();
      this.handle && (this.handle.dispose(), this.handle = null);
      for (let r = 0, n = e.targetTouches.length; r < n; r++) {
        let o2 = e.targetTouches.item(r);
        this.activeTouches[o2.identifier] = { id: o2.identifier, initialTarget: o2.target, initialTimeStamp: i, initialPageX: o2.pageX, initialPageY: o2.pageY, rollingTimestamps: [i], rollingPageX: [o2.pageX], rollingPageY: [o2.pageY] };
        let l = this.newGestureEvent(He.Start, o2.target);
        l.pageX = o2.pageX, l.pageY = o2.pageY, this.dispatchEvent(l);
      }
      this.dispatched && (e.preventDefault(), e.stopPropagation(), this.dispatched = false);
    }
    onTouchEnd(e, i) {
      let r = Date.now(), n = Object.keys(this.activeTouches).length;
      for (let o2 = 0, l = i.changedTouches.length; o2 < l; o2++) {
        let a = i.changedTouches.item(o2);
        if (!this.activeTouches.hasOwnProperty(String(a.identifier))) {
          console.warn("move of an UNKNOWN touch", a);
          continue;
        }
        let u = this.activeTouches[a.identifier], h2 = Date.now() - u.initialTimeStamp;
        if (h2 < Q2.HOLD_DELAY && Math.abs(u.initialPageX - Se(u.rollingPageX)) < 30 && Math.abs(u.initialPageY - Se(u.rollingPageY)) < 30) {
          let c = this.newGestureEvent(He.Tap, u.initialTarget);
          c.pageX = Se(u.rollingPageX), c.pageY = Se(u.rollingPageY), this.dispatchEvent(c);
        } else if (h2 >= Q2.HOLD_DELAY && Math.abs(u.initialPageX - Se(u.rollingPageX)) < 30 && Math.abs(u.initialPageY - Se(u.rollingPageY)) < 30) {
          let c = this.newGestureEvent(He.Contextmenu, u.initialTarget);
          c.pageX = Se(u.rollingPageX), c.pageY = Se(u.rollingPageY), this.dispatchEvent(c);
        } else if (n === 1) {
          let c = Se(u.rollingPageX), d = Se(u.rollingPageY), _2 = Se(u.rollingTimestamps) - u.rollingTimestamps[0], p = c - u.rollingPageX[0], m = d - u.rollingPageY[0], f = [...this.targets].filter((A) => u.initialTarget instanceof Node && A.contains(u.initialTarget));
          this.inertia(e, f, r, Math.abs(p) / _2, p > 0 ? 1 : -1, c, Math.abs(m) / _2, m > 0 ? 1 : -1, d);
        }
        this.dispatchEvent(this.newGestureEvent(He.End, u.initialTarget)), delete this.activeTouches[a.identifier];
      }
      this.dispatched && (i.preventDefault(), i.stopPropagation(), this.dispatched = false);
    }
    newGestureEvent(e, i) {
      let r = document.createEvent("CustomEvent");
      return r.initEvent(e, false, true), r.initialTarget = i, r.tapCount = 0, r;
    }
    dispatchEvent(e) {
      if (e.type === He.Tap) {
        let i = (/* @__PURE__ */ new Date()).getTime(), r = 0;
        i - this._lastSetTapCountTime > Q2.CLEAR_TAP_COUNT_TIME ? r = 1 : r = 2, this._lastSetTapCountTime = i, e.tapCount = r;
      } else (e.type === He.Change || e.type === He.Contextmenu) && (this._lastSetTapCountTime = 0);
      if (e.initialTarget instanceof Node) {
        for (let r of this.ignoreTargets) if (r.contains(e.initialTarget)) return;
        let i = [];
        for (let r of this.targets) if (r.contains(e.initialTarget)) {
          let n = 0, o2 = e.initialTarget;
          for (; o2 && o2 !== r; ) n++, o2 = o2.parentElement;
          i.push([n, r]);
        }
        i.sort((r, n) => r[0] - n[0]);
        for (let [r, n] of i) n.dispatchEvent(e), this.dispatched = true;
      }
    }
    inertia(e, i, r, n, o2, l, a, u, h2) {
      this.handle = mt(e, () => {
        let c = Date.now(), d = c - r, _2 = 0, p = 0, m = true;
        n += Q2.SCROLL_FRICTION * d, a += Q2.SCROLL_FRICTION * d, n > 0 && (m = false, _2 = o2 * n * d), a > 0 && (m = false, p = u * a * d);
        let f = this.newGestureEvent(He.Change);
        f.translationX = _2, f.translationY = p, i.forEach((A) => A.dispatchEvent(f)), m || this.inertia(e, i, c, n, o2, l + _2, a, u, h2 + p);
      });
    }
    onTouchMove(e) {
      let i = Date.now();
      for (let r = 0, n = e.changedTouches.length; r < n; r++) {
        let o2 = e.changedTouches.item(r);
        if (!this.activeTouches.hasOwnProperty(String(o2.identifier))) {
          console.warn("end of an UNKNOWN touch", o2);
          continue;
        }
        let l = this.activeTouches[o2.identifier], a = this.newGestureEvent(He.Change, l.initialTarget);
        a.translationX = o2.pageX - Se(l.rollingPageX), a.translationY = o2.pageY - Se(l.rollingPageY), a.pageX = o2.pageX, a.pageY = o2.pageY, this.dispatchEvent(a), l.rollingPageX.length > 3 && (l.rollingPageX.shift(), l.rollingPageY.shift(), l.rollingTimestamps.shift()), l.rollingPageX.push(o2.pageX), l.rollingPageY.push(o2.pageY), l.rollingTimestamps.push(i);
      }
      this.dispatched && (e.preventDefault(), e.stopPropagation(), this.dispatched = false);
    }
  };
  Q.SCROLL_FRICTION = -5e-3, Q.HOLD_DELAY = 700, Q.CLEAR_TAP_COUNT_TIME = 400, M([Wo], Q, "isTouchDevice", 1);
  var Pr = Q;
  var lt = class extends D {
    onclick(t, e) {
      this._register(L(t, Y.CLICK, (i) => e(new qe(be(t), i))));
    }
    onmousedown(t, e) {
      this._register(L(t, Y.MOUSE_DOWN, (i) => e(new qe(be(t), i))));
    }
    onmouseover(t, e) {
      this._register(L(t, Y.MOUSE_OVER, (i) => e(new qe(be(t), i))));
    }
    onmouseleave(t, e) {
      this._register(L(t, Y.MOUSE_LEAVE, (i) => e(new qe(be(t), i))));
    }
    onkeydown(t, e) {
      this._register(L(t, Y.KEY_DOWN, (i) => e(new ft(i))));
    }
    onkeyup(t, e) {
      this._register(L(t, Y.KEY_UP, (i) => e(new ft(i))));
    }
    oninput(t, e) {
      this._register(L(t, Y.INPUT, e));
    }
    onblur(t, e) {
      this._register(L(t, Y.BLUR, e));
    }
    onfocus(t, e) {
      this._register(L(t, Y.FOCUS, e));
    }
    onchange(t, e) {
      this._register(L(t, Y.CHANGE, e));
    }
    ignoreGesture(t) {
      return Pr.ignoreTarget(t);
    }
  };
  var Uo = 11;
  var Or = class extends lt {
    constructor(t) {
      super(), this._onActivate = t.onActivate, this.bgDomNode = document.createElement("div"), this.bgDomNode.className = "arrow-background", this.bgDomNode.style.position = "absolute", this.bgDomNode.style.width = t.bgWidth + "px", this.bgDomNode.style.height = t.bgHeight + "px", typeof t.top < "u" && (this.bgDomNode.style.top = "0px"), typeof t.left < "u" && (this.bgDomNode.style.left = "0px"), typeof t.bottom < "u" && (this.bgDomNode.style.bottom = "0px"), typeof t.right < "u" && (this.bgDomNode.style.right = "0px"), this.domNode = document.createElement("div"), this.domNode.className = t.className, this.domNode.style.position = "absolute", this.domNode.style.width = Uo + "px", this.domNode.style.height = Uo + "px", typeof t.top < "u" && (this.domNode.style.top = t.top + "px"), typeof t.left < "u" && (this.domNode.style.left = t.left + "px"), typeof t.bottom < "u" && (this.domNode.style.bottom = t.bottom + "px"), typeof t.right < "u" && (this.domNode.style.right = t.right + "px"), this._pointerMoveMonitor = this._register(new Wt()), this._register(os(this.bgDomNode, Y.POINTER_DOWN, (e) => this._arrowPointerDown(e))), this._register(os(this.domNode, Y.POINTER_DOWN, (e) => this._arrowPointerDown(e))), this._pointerdownRepeatTimer = this._register(new Mr()), this._pointerdownScheduleRepeatTimer = this._register(new Ye());
    }
    _arrowPointerDown(t) {
      if (!t.target || !(t.target instanceof Element)) return;
      let e = () => {
        this._pointerdownRepeatTimer.cancelAndSet(() => this._onActivate(), 1e3 / 24, be(t));
      };
      this._onActivate(), this._pointerdownRepeatTimer.cancel(), this._pointerdownScheduleRepeatTimer.cancelAndSet(e, 200), this._pointerMoveMonitor.startMonitoring(t.target, t.pointerId, t.buttons, (i) => {
      }, () => {
        this._pointerdownRepeatTimer.cancel(), this._pointerdownScheduleRepeatTimer.cancel();
      }), t.preventDefault();
    }
  };
  var cs = class s9 {
    constructor(t, e, i, r, n, o2, l) {
      this._forceIntegerValues = t;
      this._scrollStateBrand = void 0;
      this._forceIntegerValues && (e = e | 0, i = i | 0, r = r | 0, n = n | 0, o2 = o2 | 0, l = l | 0), this.rawScrollLeft = r, this.rawScrollTop = l, e < 0 && (e = 0), r + e > i && (r = i - e), r < 0 && (r = 0), n < 0 && (n = 0), l + n > o2 && (l = o2 - n), l < 0 && (l = 0), this.width = e, this.scrollWidth = i, this.scrollLeft = r, this.height = n, this.scrollHeight = o2, this.scrollTop = l;
    }
    equals(t) {
      return this.rawScrollLeft === t.rawScrollLeft && this.rawScrollTop === t.rawScrollTop && this.width === t.width && this.scrollWidth === t.scrollWidth && this.scrollLeft === t.scrollLeft && this.height === t.height && this.scrollHeight === t.scrollHeight && this.scrollTop === t.scrollTop;
    }
    withScrollDimensions(t, e) {
      return new s9(this._forceIntegerValues, typeof t.width < "u" ? t.width : this.width, typeof t.scrollWidth < "u" ? t.scrollWidth : this.scrollWidth, e ? this.rawScrollLeft : this.scrollLeft, typeof t.height < "u" ? t.height : this.height, typeof t.scrollHeight < "u" ? t.scrollHeight : this.scrollHeight, e ? this.rawScrollTop : this.scrollTop);
    }
    withScrollPosition(t) {
      return new s9(this._forceIntegerValues, this.width, this.scrollWidth, typeof t.scrollLeft < "u" ? t.scrollLeft : this.rawScrollLeft, this.height, this.scrollHeight, typeof t.scrollTop < "u" ? t.scrollTop : this.rawScrollTop);
    }
    createScrollEvent(t, e) {
      let i = this.width !== t.width, r = this.scrollWidth !== t.scrollWidth, n = this.scrollLeft !== t.scrollLeft, o2 = this.height !== t.height, l = this.scrollHeight !== t.scrollHeight, a = this.scrollTop !== t.scrollTop;
      return { inSmoothScrolling: e, oldWidth: t.width, oldScrollWidth: t.scrollWidth, oldScrollLeft: t.scrollLeft, width: this.width, scrollWidth: this.scrollWidth, scrollLeft: this.scrollLeft, oldHeight: t.height, oldScrollHeight: t.scrollHeight, oldScrollTop: t.scrollTop, height: this.height, scrollHeight: this.scrollHeight, scrollTop: this.scrollTop, widthChanged: i, scrollWidthChanged: r, scrollLeftChanged: n, heightChanged: o2, scrollHeightChanged: l, scrollTopChanged: a };
    }
  };
  var Ri = class extends D {
    constructor(e) {
      super();
      this._scrollableBrand = void 0;
      this._onScroll = this._register(new v2());
      this.onScroll = this._onScroll.event;
      this._smoothScrollDuration = e.smoothScrollDuration, this._scheduleAtNextAnimationFrame = e.scheduleAtNextAnimationFrame, this._state = new cs(e.forceIntegerValues, 0, 0, 0, 0, 0, 0), this._smoothScrolling = null;
    }
    dispose() {
      this._smoothScrolling && (this._smoothScrolling.dispose(), this._smoothScrolling = null), super.dispose();
    }
    setSmoothScrollDuration(e) {
      this._smoothScrollDuration = e;
    }
    validateScrollPosition(e) {
      return this._state.withScrollPosition(e);
    }
    getScrollDimensions() {
      return this._state;
    }
    setScrollDimensions(e, i) {
      let r = this._state.withScrollDimensions(e, i);
      this._setState(r, !!this._smoothScrolling), this._smoothScrolling?.acceptScrollDimensions(this._state);
    }
    getFutureScrollPosition() {
      return this._smoothScrolling ? this._smoothScrolling.to : this._state;
    }
    getCurrentScrollPosition() {
      return this._state;
    }
    setScrollPositionNow(e) {
      let i = this._state.withScrollPosition(e);
      this._smoothScrolling && (this._smoothScrolling.dispose(), this._smoothScrolling = null), this._setState(i, false);
    }
    setScrollPositionSmooth(e, i) {
      if (this._smoothScrollDuration === 0) return this.setScrollPositionNow(e);
      if (this._smoothScrolling) {
        e = { scrollLeft: typeof e.scrollLeft > "u" ? this._smoothScrolling.to.scrollLeft : e.scrollLeft, scrollTop: typeof e.scrollTop > "u" ? this._smoothScrolling.to.scrollTop : e.scrollTop };
        let r = this._state.withScrollPosition(e);
        if (this._smoothScrolling.to.scrollLeft === r.scrollLeft && this._smoothScrolling.to.scrollTop === r.scrollTop) return;
        let n;
        i ? n = new Nr(this._smoothScrolling.from, r, this._smoothScrolling.startTime, this._smoothScrolling.duration) : n = this._smoothScrolling.combine(this._state, r, this._smoothScrollDuration), this._smoothScrolling.dispose(), this._smoothScrolling = n;
      } else {
        let r = this._state.withScrollPosition(e);
        this._smoothScrolling = Nr.start(this._state, r, this._smoothScrollDuration);
      }
      this._smoothScrolling.animationFrameDisposable = this._scheduleAtNextAnimationFrame(() => {
        this._smoothScrolling && (this._smoothScrolling.animationFrameDisposable = null, this._performSmoothScrolling());
      });
    }
    hasPendingScrollAnimation() {
      return !!this._smoothScrolling;
    }
    _performSmoothScrolling() {
      if (!this._smoothScrolling) return;
      let e = this._smoothScrolling.tick(), i = this._state.withScrollPosition(e);
      if (this._setState(i, true), !!this._smoothScrolling) {
        if (e.isDone) {
          this._smoothScrolling.dispose(), this._smoothScrolling = null;
          return;
        }
        this._smoothScrolling.animationFrameDisposable = this._scheduleAtNextAnimationFrame(() => {
          this._smoothScrolling && (this._smoothScrolling.animationFrameDisposable = null, this._performSmoothScrolling());
        });
      }
    }
    _setState(e, i) {
      let r = this._state;
      r.equals(e) || (this._state = e, this._onScroll.fire(this._state.createScrollEvent(r, i)));
    }
  };
  var Br = class {
    constructor(t, e, i) {
      this.scrollLeft = t, this.scrollTop = e, this.isDone = i;
    }
  };
  function as(s15, t) {
    let e = t - s15;
    return function(i) {
      return s15 + e * ka(i);
    };
  }
  function La(s15, t, e) {
    return function(i) {
      return i < e ? s15(i / e) : t((i - e) / (1 - e));
    };
  }
  var Nr = class s10 {
    constructor(t, e, i, r) {
      this.from = t, this.to = e, this.duration = r, this.startTime = i, this.animationFrameDisposable = null, this._initAnimations();
    }
    _initAnimations() {
      this.scrollLeft = this._initAnimation(this.from.scrollLeft, this.to.scrollLeft, this.to.width), this.scrollTop = this._initAnimation(this.from.scrollTop, this.to.scrollTop, this.to.height);
    }
    _initAnimation(t, e, i) {
      if (Math.abs(t - e) > 2.5 * i) {
        let n, o2;
        return t < e ? (n = t + 0.75 * i, o2 = e - 0.75 * i) : (n = t - 0.75 * i, o2 = e + 0.75 * i), La(as(t, n), as(o2, e), 0.33);
      }
      return as(t, e);
    }
    dispose() {
      this.animationFrameDisposable !== null && (this.animationFrameDisposable.dispose(), this.animationFrameDisposable = null);
    }
    acceptScrollDimensions(t) {
      this.to = t.withScrollPosition(this.to), this._initAnimations();
    }
    tick() {
      return this._tick(Date.now());
    }
    _tick(t) {
      let e = (t - this.startTime) / this.duration;
      if (e < 1) {
        let i = this.scrollLeft(e), r = this.scrollTop(e);
        return new Br(i, r, false);
      }
      return new Br(this.to.scrollLeft, this.to.scrollTop, true);
    }
    combine(t, e, i) {
      return s10.start(t, e, i);
    }
    static start(t, e, i) {
      i = i + 10;
      let r = Date.now() - 10;
      return new s10(t, e, r, i);
    }
  };
  function Aa(s15) {
    return Math.pow(s15, 3);
  }
  function ka(s15) {
    return 1 - Aa(1 - s15);
  }
  var Fr = class extends D {
    constructor(t, e, i) {
      super(), this._visibility = t, this._visibleClassName = e, this._invisibleClassName = i, this._domNode = null, this._isVisible = false, this._isNeeded = false, this._rawShouldBeVisible = false, this._shouldBeVisible = false, this._revealTimer = this._register(new Ye());
    }
    setVisibility(t) {
      this._visibility !== t && (this._visibility = t, this._updateShouldBeVisible());
    }
    setShouldBeVisible(t) {
      this._rawShouldBeVisible = t, this._updateShouldBeVisible();
    }
    _applyVisibilitySetting() {
      return this._visibility === 2 ? false : this._visibility === 3 ? true : this._rawShouldBeVisible;
    }
    _updateShouldBeVisible() {
      let t = this._applyVisibilitySetting();
      this._shouldBeVisible !== t && (this._shouldBeVisible = t, this.ensureVisibility());
    }
    setIsNeeded(t) {
      this._isNeeded !== t && (this._isNeeded = t, this.ensureVisibility());
    }
    setDomNode(t) {
      this._domNode = t, this._domNode.setClassName(this._invisibleClassName), this.setShouldBeVisible(false);
    }
    ensureVisibility() {
      if (!this._isNeeded) {
        this._hide(false);
        return;
      }
      this._shouldBeVisible ? this._reveal() : this._hide(true);
    }
    _reveal() {
      this._isVisible || (this._isVisible = true, this._revealTimer.setIfNotSet(() => {
        this._domNode?.setClassName(this._visibleClassName);
      }, 0));
    }
    _hide(t) {
      this._revealTimer.cancel(), this._isVisible && (this._isVisible = false, this._domNode?.setClassName(this._invisibleClassName + (t ? " fade" : "")));
    }
  };
  var Ca = 140;
  var Ut = class extends lt {
    constructor(t) {
      super(), this._lazyRender = t.lazyRender, this._host = t.host, this._scrollable = t.scrollable, this._scrollByPage = t.scrollByPage, this._scrollbarState = t.scrollbarState, this._visibilityController = this._register(new Fr(t.visibility, "visible scrollbar " + t.extraScrollbarClassName, "invisible scrollbar " + t.extraScrollbarClassName)), this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded()), this._pointerMoveMonitor = this._register(new Wt()), this._shouldRender = true, this.domNode = _t(document.createElement("div")), this.domNode.setAttribute("role", "presentation"), this.domNode.setAttribute("aria-hidden", "true"), this._visibilityController.setDomNode(this.domNode), this.domNode.setPosition("absolute"), this._register(L(this.domNode.domNode, Y.POINTER_DOWN, (e) => this._domNodePointerDown(e)));
    }
    _createArrow(t) {
      let e = this._register(new Or(t));
      this.domNode.domNode.appendChild(e.bgDomNode), this.domNode.domNode.appendChild(e.domNode);
    }
    _createSlider(t, e, i, r) {
      this.slider = _t(document.createElement("div")), this.slider.setClassName("slider"), this.slider.setPosition("absolute"), this.slider.setTop(t), this.slider.setLeft(e), typeof i == "number" && this.slider.setWidth(i), typeof r == "number" && this.slider.setHeight(r), this.slider.setLayerHinting(true), this.slider.setContain("strict"), this.domNode.domNode.appendChild(this.slider.domNode), this._register(L(this.slider.domNode, Y.POINTER_DOWN, (n) => {
        n.button === 0 && (n.preventDefault(), this._sliderPointerDown(n));
      })), this.onclick(this.slider.domNode, (n) => {
        n.leftButton && n.stopPropagation();
      });
    }
    _onElementSize(t) {
      return this._scrollbarState.setVisibleSize(t) && (this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded()), this._shouldRender = true, this._lazyRender || this.render()), this._shouldRender;
    }
    _onElementScrollSize(t) {
      return this._scrollbarState.setScrollSize(t) && (this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded()), this._shouldRender = true, this._lazyRender || this.render()), this._shouldRender;
    }
    _onElementScrollPosition(t) {
      return this._scrollbarState.setScrollPosition(t) && (this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded()), this._shouldRender = true, this._lazyRender || this.render()), this._shouldRender;
    }
    beginReveal() {
      this._visibilityController.setShouldBeVisible(true);
    }
    beginHide() {
      this._visibilityController.setShouldBeVisible(false);
    }
    render() {
      this._shouldRender && (this._shouldRender = false, this._renderDomNode(this._scrollbarState.getRectangleLargeSize(), this._scrollbarState.getRectangleSmallSize()), this._updateSlider(this._scrollbarState.getSliderSize(), this._scrollbarState.getArrowSize() + this._scrollbarState.getSliderPosition()));
    }
    _domNodePointerDown(t) {
      t.target === this.domNode.domNode && this._onPointerDown(t);
    }
    delegatePointerDown(t) {
      let e = this.domNode.domNode.getClientRects()[0].top, i = e + this._scrollbarState.getSliderPosition(), r = e + this._scrollbarState.getSliderPosition() + this._scrollbarState.getSliderSize(), n = this._sliderPointerPosition(t);
      i <= n && n <= r ? t.button === 0 && (t.preventDefault(), this._sliderPointerDown(t)) : this._onPointerDown(t);
    }
    _onPointerDown(t) {
      let e, i;
      if (t.target === this.domNode.domNode && typeof t.offsetX == "number" && typeof t.offsetY == "number") e = t.offsetX, i = t.offsetY;
      else {
        let n = Fo(this.domNode.domNode);
        e = t.pageX - n.left, i = t.pageY - n.top;
      }
      let r = this._pointerDownRelativePosition(e, i);
      this._setDesiredScrollPositionNow(this._scrollByPage ? this._scrollbarState.getDesiredScrollPositionFromOffsetPaged(r) : this._scrollbarState.getDesiredScrollPositionFromOffset(r)), t.button === 0 && (t.preventDefault(), this._sliderPointerDown(t));
    }
    _sliderPointerDown(t) {
      if (!t.target || !(t.target instanceof Element)) return;
      let e = this._sliderPointerPosition(t), i = this._sliderOrthogonalPointerPosition(t), r = this._scrollbarState.clone();
      this.slider.toggleClassName("active", true), this._pointerMoveMonitor.startMonitoring(t.target, t.pointerId, t.buttons, (n) => {
        let o2 = this._sliderOrthogonalPointerPosition(n), l = Math.abs(o2 - i);
        if (wr && l > Ca) {
          this._setDesiredScrollPositionNow(r.getScrollPosition());
          return;
        }
        let u = this._sliderPointerPosition(n) - e;
        this._setDesiredScrollPositionNow(r.getDesiredScrollPositionFromDelta(u));
      }, () => {
        this.slider.toggleClassName("active", false), this._host.onDragEnd();
      }), this._host.onDragStart();
    }
    _setDesiredScrollPositionNow(t) {
      let e = {};
      this.writeScrollPosition(e, t), this._scrollable.setScrollPositionNow(e);
    }
    updateScrollbarSize(t) {
      this._updateScrollbarSize(t), this._scrollbarState.setScrollbarSize(t), this._shouldRender = true, this._lazyRender || this.render();
    }
    isNeeded() {
      return this._scrollbarState.isNeeded();
    }
  };
  var Kt = class s11 {
    constructor(t, e, i, r, n, o2) {
      this._scrollbarSize = Math.round(e), this._oppositeScrollbarSize = Math.round(i), this._arrowSize = Math.round(t), this._visibleSize = r, this._scrollSize = n, this._scrollPosition = o2, this._computedAvailableSize = 0, this._computedIsNeeded = false, this._computedSliderSize = 0, this._computedSliderRatio = 0, this._computedSliderPosition = 0, this._refreshComputedValues();
    }
    clone() {
      return new s11(this._arrowSize, this._scrollbarSize, this._oppositeScrollbarSize, this._visibleSize, this._scrollSize, this._scrollPosition);
    }
    setVisibleSize(t) {
      let e = Math.round(t);
      return this._visibleSize !== e ? (this._visibleSize = e, this._refreshComputedValues(), true) : false;
    }
    setScrollSize(t) {
      let e = Math.round(t);
      return this._scrollSize !== e ? (this._scrollSize = e, this._refreshComputedValues(), true) : false;
    }
    setScrollPosition(t) {
      let e = Math.round(t);
      return this._scrollPosition !== e ? (this._scrollPosition = e, this._refreshComputedValues(), true) : false;
    }
    setScrollbarSize(t) {
      this._scrollbarSize = Math.round(t);
    }
    setOppositeScrollbarSize(t) {
      this._oppositeScrollbarSize = Math.round(t);
    }
    static _computeValues(t, e, i, r, n) {
      let o2 = Math.max(0, i - t), l = Math.max(0, o2 - 2 * e), a = r > 0 && r > i;
      if (!a) return { computedAvailableSize: Math.round(o2), computedIsNeeded: a, computedSliderSize: Math.round(l), computedSliderRatio: 0, computedSliderPosition: 0 };
      let u = Math.round(Math.max(20, Math.floor(i * l / r))), h2 = (l - u) / (r - i), c = n * h2;
      return { computedAvailableSize: Math.round(o2), computedIsNeeded: a, computedSliderSize: Math.round(u), computedSliderRatio: h2, computedSliderPosition: Math.round(c) };
    }
    _refreshComputedValues() {
      let t = s11._computeValues(this._oppositeScrollbarSize, this._arrowSize, this._visibleSize, this._scrollSize, this._scrollPosition);
      this._computedAvailableSize = t.computedAvailableSize, this._computedIsNeeded = t.computedIsNeeded, this._computedSliderSize = t.computedSliderSize, this._computedSliderRatio = t.computedSliderRatio, this._computedSliderPosition = t.computedSliderPosition;
    }
    getArrowSize() {
      return this._arrowSize;
    }
    getScrollPosition() {
      return this._scrollPosition;
    }
    getRectangleLargeSize() {
      return this._computedAvailableSize;
    }
    getRectangleSmallSize() {
      return this._scrollbarSize;
    }
    isNeeded() {
      return this._computedIsNeeded;
    }
    getSliderSize() {
      return this._computedSliderSize;
    }
    getSliderPosition() {
      return this._computedSliderPosition;
    }
    getDesiredScrollPositionFromOffset(t) {
      if (!this._computedIsNeeded) return 0;
      let e = t - this._arrowSize - this._computedSliderSize / 2;
      return Math.round(e / this._computedSliderRatio);
    }
    getDesiredScrollPositionFromOffsetPaged(t) {
      if (!this._computedIsNeeded) return 0;
      let e = t - this._arrowSize, i = this._scrollPosition;
      return e < this._computedSliderPosition ? i -= this._visibleSize : i += this._visibleSize, i;
    }
    getDesiredScrollPositionFromDelta(t) {
      if (!this._computedIsNeeded) return 0;
      let e = this._computedSliderPosition + t;
      return Math.round(e / this._computedSliderRatio);
    }
  };
  var Wr = class extends Ut {
    constructor(t, e, i) {
      let r = t.getScrollDimensions(), n = t.getCurrentScrollPosition();
      if (super({ lazyRender: e.lazyRender, host: i, scrollbarState: new Kt(e.horizontalHasArrows ? e.arrowSize : 0, e.horizontal === 2 ? 0 : e.horizontalScrollbarSize, e.vertical === 2 ? 0 : e.verticalScrollbarSize, r.width, r.scrollWidth, n.scrollLeft), visibility: e.horizontal, extraScrollbarClassName: "horizontal", scrollable: t, scrollByPage: e.scrollByPage }), e.horizontalHasArrows) throw new Error("horizontalHasArrows is not supported in xterm.js");
      this._createSlider(Math.floor((e.horizontalScrollbarSize - e.horizontalSliderSize) / 2), 0, void 0, e.horizontalSliderSize);
    }
    _updateSlider(t, e) {
      this.slider.setWidth(t), this.slider.setLeft(e);
    }
    _renderDomNode(t, e) {
      this.domNode.setWidth(t), this.domNode.setHeight(e), this.domNode.setLeft(0), this.domNode.setBottom(0);
    }
    onDidScroll(t) {
      return this._shouldRender = this._onElementScrollSize(t.scrollWidth) || this._shouldRender, this._shouldRender = this._onElementScrollPosition(t.scrollLeft) || this._shouldRender, this._shouldRender = this._onElementSize(t.width) || this._shouldRender, this._shouldRender;
    }
    _pointerDownRelativePosition(t, e) {
      return t;
    }
    _sliderPointerPosition(t) {
      return t.pageX;
    }
    _sliderOrthogonalPointerPosition(t) {
      return t.pageY;
    }
    _updateScrollbarSize(t) {
      this.slider.setHeight(t);
    }
    writeScrollPosition(t, e) {
      t.scrollLeft = e;
    }
    updateOptions(t) {
      this.updateScrollbarSize(t.horizontal === 2 ? 0 : t.horizontalScrollbarSize), this._scrollbarState.setOppositeScrollbarSize(t.vertical === 2 ? 0 : t.verticalScrollbarSize), this._visibilityController.setVisibility(t.horizontal), this._scrollByPage = t.scrollByPage;
    }
  };
  var Ur = class extends Ut {
    constructor(t, e, i) {
      let r = t.getScrollDimensions(), n = t.getCurrentScrollPosition();
      if (super({ lazyRender: e.lazyRender, host: i, scrollbarState: new Kt(e.verticalHasArrows ? e.arrowSize : 0, e.vertical === 2 ? 0 : e.verticalScrollbarSize, 0, r.height, r.scrollHeight, n.scrollTop), visibility: e.vertical, extraScrollbarClassName: "vertical", scrollable: t, scrollByPage: e.scrollByPage }), e.verticalHasArrows) throw new Error("horizontalHasArrows is not supported in xterm.js");
      this._createSlider(0, Math.floor((e.verticalScrollbarSize - e.verticalSliderSize) / 2), e.verticalSliderSize, void 0);
    }
    _updateSlider(t, e) {
      this.slider.setHeight(t), this.slider.setTop(e);
    }
    _renderDomNode(t, e) {
      this.domNode.setWidth(e), this.domNode.setHeight(t), this.domNode.setRight(0), this.domNode.setTop(0);
    }
    onDidScroll(t) {
      return this._shouldRender = this._onElementScrollSize(t.scrollHeight) || this._shouldRender, this._shouldRender = this._onElementScrollPosition(t.scrollTop) || this._shouldRender, this._shouldRender = this._onElementSize(t.height) || this._shouldRender, this._shouldRender;
    }
    _pointerDownRelativePosition(t, e) {
      return e;
    }
    _sliderPointerPosition(t) {
      return t.pageY;
    }
    _sliderOrthogonalPointerPosition(t) {
      return t.pageX;
    }
    _updateScrollbarSize(t) {
      this.slider.setWidth(t);
    }
    writeScrollPosition(t, e) {
      t.scrollTop = e;
    }
    updateOptions(t) {
      this.updateScrollbarSize(t.vertical === 2 ? 0 : t.verticalScrollbarSize), this._scrollbarState.setOppositeScrollbarSize(0), this._visibilityController.setVisibility(t.vertical), this._scrollByPage = t.scrollByPage;
    }
  };
  var Ma = 500;
  var Ko = 50;
  var zo = true;
  var us = class {
    constructor(t, e, i) {
      this.timestamp = t, this.deltaX = e, this.deltaY = i, this.score = 0;
    }
  };
  var zr = class zr2 {
    constructor() {
      this._capacity = 5, this._memory = [], this._front = -1, this._rear = -1;
    }
    isPhysicalMouseWheel() {
      if (this._front === -1 && this._rear === -1) return false;
      let t = 1, e = 0, i = 1, r = this._rear;
      do {
        let n = r === this._front ? t : Math.pow(2, -i);
        if (t -= n, e += this._memory[r].score * n, r === this._front) break;
        r = (this._capacity + r - 1) % this._capacity, i++;
      } while (true);
      return e <= 0.5;
    }
    acceptStandardWheelEvent(t) {
      if (Ti) {
        let e = be(t.browserEvent), i = mo(e);
        this.accept(Date.now(), t.deltaX * i, t.deltaY * i);
      } else this.accept(Date.now(), t.deltaX, t.deltaY);
    }
    accept(t, e, i) {
      let r = null, n = new us(t, e, i);
      this._front === -1 && this._rear === -1 ? (this._memory[0] = n, this._front = 0, this._rear = 0) : (r = this._memory[this._rear], this._rear = (this._rear + 1) % this._capacity, this._rear === this._front && (this._front = (this._front + 1) % this._capacity), this._memory[this._rear] = n), n.score = this._computeScore(n, r);
    }
    _computeScore(t, e) {
      if (Math.abs(t.deltaX) > 0 && Math.abs(t.deltaY) > 0) return 1;
      let i = 0.5;
      if ((!this._isAlmostInt(t.deltaX) || !this._isAlmostInt(t.deltaY)) && (i += 0.25), e) {
        let r = Math.abs(t.deltaX), n = Math.abs(t.deltaY), o2 = Math.abs(e.deltaX), l = Math.abs(e.deltaY), a = Math.max(Math.min(r, o2), 1), u = Math.max(Math.min(n, l), 1), h2 = Math.max(r, o2), c = Math.max(n, l);
        h2 % a === 0 && c % u === 0 && (i -= 0.5);
      }
      return Math.min(Math.max(i, 0), 1);
    }
    _isAlmostInt(t) {
      return Math.abs(Math.round(t) - t) < 0.01;
    }
  };
  zr.INSTANCE = new zr();
  var hs = zr;
  var ds = class extends lt {
    constructor(e, i, r) {
      super();
      this._onScroll = this._register(new v2());
      this.onScroll = this._onScroll.event;
      this._onWillScroll = this._register(new v2());
      this.onWillScroll = this._onWillScroll.event;
      this._options = Pa(i), this._scrollable = r, this._register(this._scrollable.onScroll((o2) => {
        this._onWillScroll.fire(o2), this._onDidScroll(o2), this._onScroll.fire(o2);
      }));
      let n = { onMouseWheel: (o2) => this._onMouseWheel(o2), onDragStart: () => this._onDragStart(), onDragEnd: () => this._onDragEnd() };
      this._verticalScrollbar = this._register(new Ur(this._scrollable, this._options, n)), this._horizontalScrollbar = this._register(new Wr(this._scrollable, this._options, n)), this._domNode = document.createElement("div"), this._domNode.className = "xterm-scrollable-element " + this._options.className, this._domNode.setAttribute("role", "presentation"), this._domNode.style.position = "relative", this._domNode.appendChild(e), this._domNode.appendChild(this._horizontalScrollbar.domNode.domNode), this._domNode.appendChild(this._verticalScrollbar.domNode.domNode), this._options.useShadows ? (this._leftShadowDomNode = _t(document.createElement("div")), this._leftShadowDomNode.setClassName("shadow"), this._domNode.appendChild(this._leftShadowDomNode.domNode), this._topShadowDomNode = _t(document.createElement("div")), this._topShadowDomNode.setClassName("shadow"), this._domNode.appendChild(this._topShadowDomNode.domNode), this._topLeftShadowDomNode = _t(document.createElement("div")), this._topLeftShadowDomNode.setClassName("shadow"), this._domNode.appendChild(this._topLeftShadowDomNode.domNode)) : (this._leftShadowDomNode = null, this._topShadowDomNode = null, this._topLeftShadowDomNode = null), this._listenOnDomNode = this._options.listenOnDomNode || this._domNode, this._mouseWheelToDispose = [], this._setListeningToMouseWheel(this._options.handleMouseWheel), this.onmouseover(this._listenOnDomNode, (o2) => this._onMouseOver(o2)), this.onmouseleave(this._listenOnDomNode, (o2) => this._onMouseLeave(o2)), this._hideTimeout = this._register(new Ye()), this._isDragging = false, this._mouseIsOver = false, this._shouldRender = true, this._revealOnScroll = true;
    }
    get options() {
      return this._options;
    }
    dispose() {
      this._mouseWheelToDispose = Ne(this._mouseWheelToDispose), super.dispose();
    }
    getDomNode() {
      return this._domNode;
    }
    getOverviewRulerLayoutInfo() {
      return { parent: this._domNode, insertBefore: this._verticalScrollbar.domNode.domNode };
    }
    delegateVerticalScrollbarPointerDown(e) {
      this._verticalScrollbar.delegatePointerDown(e);
    }
    getScrollDimensions() {
      return this._scrollable.getScrollDimensions();
    }
    setScrollDimensions(e) {
      this._scrollable.setScrollDimensions(e, false);
    }
    updateClassName(e) {
      this._options.className = e, Te && (this._options.className += " mac"), this._domNode.className = "xterm-scrollable-element " + this._options.className;
    }
    updateOptions(e) {
      typeof e.handleMouseWheel < "u" && (this._options.handleMouseWheel = e.handleMouseWheel, this._setListeningToMouseWheel(this._options.handleMouseWheel)), typeof e.mouseWheelScrollSensitivity < "u" && (this._options.mouseWheelScrollSensitivity = e.mouseWheelScrollSensitivity), typeof e.fastScrollSensitivity < "u" && (this._options.fastScrollSensitivity = e.fastScrollSensitivity), typeof e.scrollPredominantAxis < "u" && (this._options.scrollPredominantAxis = e.scrollPredominantAxis), typeof e.horizontal < "u" && (this._options.horizontal = e.horizontal), typeof e.vertical < "u" && (this._options.vertical = e.vertical), typeof e.horizontalScrollbarSize < "u" && (this._options.horizontalScrollbarSize = e.horizontalScrollbarSize), typeof e.verticalScrollbarSize < "u" && (this._options.verticalScrollbarSize = e.verticalScrollbarSize), typeof e.scrollByPage < "u" && (this._options.scrollByPage = e.scrollByPage), this._horizontalScrollbar.updateOptions(this._options), this._verticalScrollbar.updateOptions(this._options), this._options.lazyRender || this._render();
    }
    setRevealOnScroll(e) {
      this._revealOnScroll = e;
    }
    delegateScrollFromMouseWheelEvent(e) {
      this._onMouseWheel(new xi(e));
    }
    _setListeningToMouseWheel(e) {
      if (this._mouseWheelToDispose.length > 0 !== e && (this._mouseWheelToDispose = Ne(this._mouseWheelToDispose), e)) {
        let r = (n) => {
          this._onMouseWheel(new xi(n));
        };
        this._mouseWheelToDispose.push(L(this._listenOnDomNode, Y.MOUSE_WHEEL, r, { passive: false }));
      }
    }
    _onMouseWheel(e) {
      if (e.browserEvent?.defaultPrevented) return;
      let i = hs.INSTANCE;
      zo && i.acceptStandardWheelEvent(e);
      let r = false;
      if (e.deltaY || e.deltaX) {
        let o2 = e.deltaY * this._options.mouseWheelScrollSensitivity, l = e.deltaX * this._options.mouseWheelScrollSensitivity;
        this._options.scrollPredominantAxis && (this._options.scrollYToX && l + o2 === 0 ? l = o2 = 0 : Math.abs(o2) >= Math.abs(l) ? l = 0 : o2 = 0), this._options.flipAxes && ([o2, l] = [l, o2]);
        let a = !Te && e.browserEvent && e.browserEvent.shiftKey;
        (this._options.scrollYToX || a) && !l && (l = o2, o2 = 0), e.browserEvent && e.browserEvent.altKey && (l = l * this._options.fastScrollSensitivity, o2 = o2 * this._options.fastScrollSensitivity);
        let u = this._scrollable.getFutureScrollPosition(), h2 = {};
        if (o2) {
          let c = Ko * o2, d = u.scrollTop - (c < 0 ? Math.floor(c) : Math.ceil(c));
          this._verticalScrollbar.writeScrollPosition(h2, d);
        }
        if (l) {
          let c = Ko * l, d = u.scrollLeft - (c < 0 ? Math.floor(c) : Math.ceil(c));
          this._horizontalScrollbar.writeScrollPosition(h2, d);
        }
        h2 = this._scrollable.validateScrollPosition(h2), (u.scrollLeft !== h2.scrollLeft || u.scrollTop !== h2.scrollTop) && (zo && this._options.mouseWheelSmoothScroll && i.isPhysicalMouseWheel() ? this._scrollable.setScrollPositionSmooth(h2) : this._scrollable.setScrollPositionNow(h2), r = true);
      }
      let n = r;
      !n && this._options.alwaysConsumeMouseWheel && (n = true), !n && this._options.consumeMouseWheelIfScrollbarIsNeeded && (this._verticalScrollbar.isNeeded() || this._horizontalScrollbar.isNeeded()) && (n = true), n && (e.preventDefault(), e.stopPropagation());
    }
    _onDidScroll(e) {
      this._shouldRender = this._horizontalScrollbar.onDidScroll(e) || this._shouldRender, this._shouldRender = this._verticalScrollbar.onDidScroll(e) || this._shouldRender, this._options.useShadows && (this._shouldRender = true), this._revealOnScroll && this._reveal(), this._options.lazyRender || this._render();
    }
    renderNow() {
      if (!this._options.lazyRender) throw new Error("Please use `lazyRender` together with `renderNow`!");
      this._render();
    }
    _render() {
      if (this._shouldRender && (this._shouldRender = false, this._horizontalScrollbar.render(), this._verticalScrollbar.render(), this._options.useShadows)) {
        let e = this._scrollable.getCurrentScrollPosition(), i = e.scrollTop > 0, r = e.scrollLeft > 0, n = r ? " left" : "", o2 = i ? " top" : "", l = r || i ? " top-left-corner" : "";
        this._leftShadowDomNode.setClassName(`shadow${n}`), this._topShadowDomNode.setClassName(`shadow${o2}`), this._topLeftShadowDomNode.setClassName(`shadow${l}${o2}${n}`);
      }
    }
    _onDragStart() {
      this._isDragging = true, this._reveal();
    }
    _onDragEnd() {
      this._isDragging = false, this._hide();
    }
    _onMouseLeave(e) {
      this._mouseIsOver = false, this._hide();
    }
    _onMouseOver(e) {
      this._mouseIsOver = true, this._reveal();
    }
    _reveal() {
      this._verticalScrollbar.beginReveal(), this._horizontalScrollbar.beginReveal(), this._scheduleHide();
    }
    _hide() {
      !this._mouseIsOver && !this._isDragging && (this._verticalScrollbar.beginHide(), this._horizontalScrollbar.beginHide());
    }
    _scheduleHide() {
      !this._mouseIsOver && !this._isDragging && this._hideTimeout.cancelAndSet(() => this._hide(), Ma);
    }
  };
  var Kr = class extends ds {
    constructor(t, e, i) {
      super(t, e, i);
    }
    setScrollPosition(t) {
      t.reuseAnimation ? this._scrollable.setScrollPositionSmooth(t, t.reuseAnimation) : this._scrollable.setScrollPositionNow(t);
    }
    getScrollPosition() {
      return this._scrollable.getCurrentScrollPosition();
    }
  };
  function Pa(s15) {
    let t = { lazyRender: typeof s15.lazyRender < "u" ? s15.lazyRender : false, className: typeof s15.className < "u" ? s15.className : "", useShadows: typeof s15.useShadows < "u" ? s15.useShadows : true, handleMouseWheel: typeof s15.handleMouseWheel < "u" ? s15.handleMouseWheel : true, flipAxes: typeof s15.flipAxes < "u" ? s15.flipAxes : false, consumeMouseWheelIfScrollbarIsNeeded: typeof s15.consumeMouseWheelIfScrollbarIsNeeded < "u" ? s15.consumeMouseWheelIfScrollbarIsNeeded : false, alwaysConsumeMouseWheel: typeof s15.alwaysConsumeMouseWheel < "u" ? s15.alwaysConsumeMouseWheel : false, scrollYToX: typeof s15.scrollYToX < "u" ? s15.scrollYToX : false, mouseWheelScrollSensitivity: typeof s15.mouseWheelScrollSensitivity < "u" ? s15.mouseWheelScrollSensitivity : 1, fastScrollSensitivity: typeof s15.fastScrollSensitivity < "u" ? s15.fastScrollSensitivity : 5, scrollPredominantAxis: typeof s15.scrollPredominantAxis < "u" ? s15.scrollPredominantAxis : true, mouseWheelSmoothScroll: typeof s15.mouseWheelSmoothScroll < "u" ? s15.mouseWheelSmoothScroll : true, arrowSize: typeof s15.arrowSize < "u" ? s15.arrowSize : 11, listenOnDomNode: typeof s15.listenOnDomNode < "u" ? s15.listenOnDomNode : null, horizontal: typeof s15.horizontal < "u" ? s15.horizontal : 1, horizontalScrollbarSize: typeof s15.horizontalScrollbarSize < "u" ? s15.horizontalScrollbarSize : 10, horizontalSliderSize: typeof s15.horizontalSliderSize < "u" ? s15.horizontalSliderSize : 0, horizontalHasArrows: typeof s15.horizontalHasArrows < "u" ? s15.horizontalHasArrows : false, vertical: typeof s15.vertical < "u" ? s15.vertical : 1, verticalScrollbarSize: typeof s15.verticalScrollbarSize < "u" ? s15.verticalScrollbarSize : 10, verticalHasArrows: typeof s15.verticalHasArrows < "u" ? s15.verticalHasArrows : false, verticalSliderSize: typeof s15.verticalSliderSize < "u" ? s15.verticalSliderSize : 0, scrollByPage: typeof s15.scrollByPage < "u" ? s15.scrollByPage : false };
    return t.horizontalSliderSize = typeof s15.horizontalSliderSize < "u" ? s15.horizontalSliderSize : t.horizontalScrollbarSize, t.verticalSliderSize = typeof s15.verticalSliderSize < "u" ? s15.verticalSliderSize : t.verticalScrollbarSize, Te && (t.className += " mac"), t;
  }
  var zt = class extends D {
    constructor(e, i, r, n, o2, l, a, u) {
      super();
      this._bufferService = r;
      this._optionsService = a;
      this._renderService = u;
      this._onRequestScrollLines = this._register(new v2());
      this.onRequestScrollLines = this._onRequestScrollLines.event;
      this._isSyncing = false;
      this._isHandlingScroll = false;
      this._suppressOnScrollHandler = false;
      let h2 = this._register(new Ri({ forceIntegerValues: false, smoothScrollDuration: this._optionsService.rawOptions.smoothScrollDuration, scheduleAtNextAnimationFrame: (c) => mt(n.window, c) }));
      this._register(this._optionsService.onSpecificOptionChange("smoothScrollDuration", () => {
        h2.setSmoothScrollDuration(this._optionsService.rawOptions.smoothScrollDuration);
      })), this._scrollableElement = this._register(new Kr(i, { vertical: 1, horizontal: 2, useShadows: false, mouseWheelSmoothScroll: true, ...this._getChangeOptions() }, h2)), this._register(this._optionsService.onMultipleOptionChange(["scrollSensitivity", "fastScrollSensitivity", "overviewRuler"], () => this._scrollableElement.updateOptions(this._getChangeOptions()))), this._register(o2.onProtocolChange((c) => {
        this._scrollableElement.updateOptions({ handleMouseWheel: !(c & 16) });
      })), this._scrollableElement.setScrollDimensions({ height: 0, scrollHeight: 0 }), this._register($.runAndSubscribe(l.onChangeColors, () => {
        this._scrollableElement.getDomNode().style.backgroundColor = l.colors.background.css;
      })), e.appendChild(this._scrollableElement.getDomNode()), this._register(C(() => this._scrollableElement.getDomNode().remove())), this._styleElement = n.mainDocument.createElement("style"), i.appendChild(this._styleElement), this._register(C(() => this._styleElement.remove())), this._register($.runAndSubscribe(l.onChangeColors, () => {
        this._styleElement.textContent = [".xterm .xterm-scrollable-element > .scrollbar > .slider {", `  background: ${l.colors.scrollbarSliderBackground.css};`, "}", ".xterm .xterm-scrollable-element > .scrollbar > .slider:hover {", `  background: ${l.colors.scrollbarSliderHoverBackground.css};`, "}", ".xterm .xterm-scrollable-element > .scrollbar > .slider.active {", `  background: ${l.colors.scrollbarSliderActiveBackground.css};`, "}"].join(`
`);
      })), this._register(this._bufferService.onResize(() => this.queueSync())), this._register(this._bufferService.buffers.onBufferActivate(() => {
        this._latestYDisp = void 0, this.queueSync();
      })), this._register(this._bufferService.onScroll(() => this._sync())), this._register(this._scrollableElement.onScroll((c) => this._handleScroll(c)));
    }
    scrollLines(e) {
      let i = this._scrollableElement.getScrollPosition();
      this._scrollableElement.setScrollPosition({ reuseAnimation: true, scrollTop: i.scrollTop + e * this._renderService.dimensions.css.cell.height });
    }
    scrollToLine(e, i) {
      i && (this._latestYDisp = e), this._scrollableElement.setScrollPosition({ reuseAnimation: !i, scrollTop: e * this._renderService.dimensions.css.cell.height });
    }
    _getChangeOptions() {
      return { mouseWheelScrollSensitivity: this._optionsService.rawOptions.scrollSensitivity, fastScrollSensitivity: this._optionsService.rawOptions.fastScrollSensitivity, verticalScrollbarSize: this._optionsService.rawOptions.overviewRuler?.width || 14 };
    }
    queueSync(e) {
      e !== void 0 && (this._latestYDisp = e), this._queuedAnimationFrame === void 0 && (this._queuedAnimationFrame = this._renderService.addRefreshCallback(() => {
        this._queuedAnimationFrame = void 0, this._sync(this._latestYDisp);
      }));
    }
    _sync(e = this._bufferService.buffer.ydisp) {
      !this._renderService || this._isSyncing || (this._isSyncing = true, this._suppressOnScrollHandler = true, this._scrollableElement.setScrollDimensions({ height: this._renderService.dimensions.css.canvas.height, scrollHeight: this._renderService.dimensions.css.cell.height * this._bufferService.buffer.lines.length }), this._suppressOnScrollHandler = false, e !== this._latestYDisp && this._scrollableElement.setScrollPosition({ scrollTop: e * this._renderService.dimensions.css.cell.height }), this._isSyncing = false);
    }
    _handleScroll(e) {
      if (!this._renderService || this._isHandlingScroll || this._suppressOnScrollHandler) return;
      this._isHandlingScroll = true;
      let i = Math.round(e.scrollTop / this._renderService.dimensions.css.cell.height), r = i - this._bufferService.buffer.ydisp;
      r !== 0 && (this._latestYDisp = i, this._onRequestScrollLines.fire(r)), this._isHandlingScroll = false;
    }
  };
  zt = M([S(2, F), S(3, ae), S(4, rr), S(5, Re), S(6, H), S(7, ce)], zt);
  var Gt = class extends D {
    constructor(e, i, r, n, o2) {
      super();
      this._screenElement = e;
      this._bufferService = i;
      this._coreBrowserService = r;
      this._decorationService = n;
      this._renderService = o2;
      this._decorationElements = /* @__PURE__ */ new Map();
      this._altBufferIsActive = false;
      this._dimensionsChanged = false;
      this._container = document.createElement("div"), this._container.classList.add("xterm-decoration-container"), this._screenElement.appendChild(this._container), this._register(this._renderService.onRenderedViewportChange(() => this._doRefreshDecorations())), this._register(this._renderService.onDimensionsChange(() => {
        this._dimensionsChanged = true, this._queueRefresh();
      })), this._register(this._coreBrowserService.onDprChange(() => this._queueRefresh())), this._register(this._bufferService.buffers.onBufferActivate(() => {
        this._altBufferIsActive = this._bufferService.buffer === this._bufferService.buffers.alt;
      })), this._register(this._decorationService.onDecorationRegistered(() => this._queueRefresh())), this._register(this._decorationService.onDecorationRemoved((l) => this._removeDecoration(l))), this._register(C(() => {
        this._container.remove(), this._decorationElements.clear();
      }));
    }
    _queueRefresh() {
      this._animationFrame === void 0 && (this._animationFrame = this._renderService.addRefreshCallback(() => {
        this._doRefreshDecorations(), this._animationFrame = void 0;
      }));
    }
    _doRefreshDecorations() {
      for (let e of this._decorationService.decorations) this._renderDecoration(e);
      this._dimensionsChanged = false;
    }
    _renderDecoration(e) {
      this._refreshStyle(e), this._dimensionsChanged && this._refreshXPosition(e);
    }
    _createElement(e) {
      let i = this._coreBrowserService.mainDocument.createElement("div");
      i.classList.add("xterm-decoration"), i.classList.toggle("xterm-decoration-top-layer", e?.options?.layer === "top"), i.style.width = `${Math.round((e.options.width || 1) * this._renderService.dimensions.css.cell.width)}px`, i.style.height = `${(e.options.height || 1) * this._renderService.dimensions.css.cell.height}px`, i.style.top = `${(e.marker.line - this._bufferService.buffers.active.ydisp) * this._renderService.dimensions.css.cell.height}px`, i.style.lineHeight = `${this._renderService.dimensions.css.cell.height}px`;
      let r = e.options.x ?? 0;
      return r && r > this._bufferService.cols && (i.style.display = "none"), this._refreshXPosition(e, i), i;
    }
    _refreshStyle(e) {
      let i = e.marker.line - this._bufferService.buffers.active.ydisp;
      if (i < 0 || i >= this._bufferService.rows) e.element && (e.element.style.display = "none", e.onRenderEmitter.fire(e.element));
      else {
        let r = this._decorationElements.get(e);
        r || (r = this._createElement(e), e.element = r, this._decorationElements.set(e, r), this._container.appendChild(r), e.onDispose(() => {
          this._decorationElements.delete(e), r.remove();
        })), r.style.display = this._altBufferIsActive ? "none" : "block", this._altBufferIsActive || (r.style.width = `${Math.round((e.options.width || 1) * this._renderService.dimensions.css.cell.width)}px`, r.style.height = `${(e.options.height || 1) * this._renderService.dimensions.css.cell.height}px`, r.style.top = `${i * this._renderService.dimensions.css.cell.height}px`, r.style.lineHeight = `${this._renderService.dimensions.css.cell.height}px`), e.onRenderEmitter.fire(r);
      }
    }
    _refreshXPosition(e, i = e.element) {
      if (!i) return;
      let r = e.options.x ?? 0;
      (e.options.anchor || "left") === "right" ? i.style.right = r ? `${r * this._renderService.dimensions.css.cell.width}px` : "" : i.style.left = r ? `${r * this._renderService.dimensions.css.cell.width}px` : "";
    }
    _removeDecoration(e) {
      this._decorationElements.get(e)?.remove(), this._decorationElements.delete(e), e.dispose();
    }
  };
  Gt = M([S(1, F), S(2, ae), S(3, Be), S(4, ce)], Gt);
  var Gr = class {
    constructor() {
      this._zones = [];
      this._zonePool = [];
      this._zonePoolIndex = 0;
      this._linePadding = { full: 0, left: 0, center: 0, right: 0 };
    }
    get zones() {
      return this._zonePool.length = Math.min(this._zonePool.length, this._zones.length), this._zones;
    }
    clear() {
      this._zones.length = 0, this._zonePoolIndex = 0;
    }
    addDecoration(t) {
      if (t.options.overviewRulerOptions) {
        for (let e of this._zones) if (e.color === t.options.overviewRulerOptions.color && e.position === t.options.overviewRulerOptions.position) {
          if (this._lineIntersectsZone(e, t.marker.line)) return;
          if (this._lineAdjacentToZone(e, t.marker.line, t.options.overviewRulerOptions.position)) {
            this._addLineToZone(e, t.marker.line);
            return;
          }
        }
        if (this._zonePoolIndex < this._zonePool.length) {
          this._zonePool[this._zonePoolIndex].color = t.options.overviewRulerOptions.color, this._zonePool[this._zonePoolIndex].position = t.options.overviewRulerOptions.position, this._zonePool[this._zonePoolIndex].startBufferLine = t.marker.line, this._zonePool[this._zonePoolIndex].endBufferLine = t.marker.line, this._zones.push(this._zonePool[this._zonePoolIndex++]);
          return;
        }
        this._zones.push({ color: t.options.overviewRulerOptions.color, position: t.options.overviewRulerOptions.position, startBufferLine: t.marker.line, endBufferLine: t.marker.line }), this._zonePool.push(this._zones[this._zones.length - 1]), this._zonePoolIndex++;
      }
    }
    setPadding(t) {
      this._linePadding = t;
    }
    _lineIntersectsZone(t, e) {
      return e >= t.startBufferLine && e <= t.endBufferLine;
    }
    _lineAdjacentToZone(t, e, i) {
      return e >= t.startBufferLine - this._linePadding[i || "full"] && e <= t.endBufferLine + this._linePadding[i || "full"];
    }
    _addLineToZone(t, e) {
      t.startBufferLine = Math.min(t.startBufferLine, e), t.endBufferLine = Math.max(t.endBufferLine, e);
    }
  };
  var We = { full: 0, left: 0, center: 0, right: 0 };
  var at = { full: 0, left: 0, center: 0, right: 0 };
  var Li = { full: 0, left: 0, center: 0, right: 0 };
  var bt = class extends D {
    constructor(e, i, r, n, o2, l, a, u) {
      super();
      this._viewportElement = e;
      this._screenElement = i;
      this._bufferService = r;
      this._decorationService = n;
      this._renderService = o2;
      this._optionsService = l;
      this._themeService = a;
      this._coreBrowserService = u;
      this._colorZoneStore = new Gr();
      this._shouldUpdateDimensions = true;
      this._shouldUpdateAnchor = true;
      this._lastKnownBufferLength = 0;
      this._canvas = this._coreBrowserService.mainDocument.createElement("canvas"), this._canvas.classList.add("xterm-decoration-overview-ruler"), this._refreshCanvasDimensions(), this._viewportElement.parentElement?.insertBefore(this._canvas, this._viewportElement), this._register(C(() => this._canvas?.remove()));
      let h2 = this._canvas.getContext("2d");
      if (h2) this._ctx = h2;
      else throw new Error("Ctx cannot be null");
      this._register(this._decorationService.onDecorationRegistered(() => this._queueRefresh(void 0, true))), this._register(this._decorationService.onDecorationRemoved(() => this._queueRefresh(void 0, true))), this._register(this._renderService.onRenderedViewportChange(() => this._queueRefresh())), this._register(this._bufferService.buffers.onBufferActivate(() => {
        this._canvas.style.display = this._bufferService.buffer === this._bufferService.buffers.alt ? "none" : "block";
      })), this._register(this._bufferService.onScroll(() => {
        this._lastKnownBufferLength !== this._bufferService.buffers.normal.lines.length && (this._refreshDrawHeightConstants(), this._refreshColorZonePadding());
      })), this._register(this._renderService.onRender(() => {
        (!this._containerHeight || this._containerHeight !== this._screenElement.clientHeight) && (this._queueRefresh(true), this._containerHeight = this._screenElement.clientHeight);
      })), this._register(this._coreBrowserService.onDprChange(() => this._queueRefresh(true))), this._register(this._optionsService.onSpecificOptionChange("overviewRuler", () => this._queueRefresh(true))), this._register(this._themeService.onChangeColors(() => this._queueRefresh())), this._queueRefresh(true);
    }
    get _width() {
      return this._optionsService.options.overviewRuler?.width || 0;
    }
    _refreshDrawConstants() {
      let e = Math.floor((this._canvas.width - 1) / 3), i = Math.ceil((this._canvas.width - 1) / 3);
      at.full = this._canvas.width, at.left = e, at.center = i, at.right = e, this._refreshDrawHeightConstants(), Li.full = 1, Li.left = 1, Li.center = 1 + at.left, Li.right = 1 + at.left + at.center;
    }
    _refreshDrawHeightConstants() {
      We.full = Math.round(2 * this._coreBrowserService.dpr);
      let e = this._canvas.height / this._bufferService.buffer.lines.length, i = Math.round(Math.max(Math.min(e, 12), 6) * this._coreBrowserService.dpr);
      We.left = i, We.center = i, We.right = i;
    }
    _refreshColorZonePadding() {
      this._colorZoneStore.setPadding({ full: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * We.full), left: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * We.left), center: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * We.center), right: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * We.right) }), this._lastKnownBufferLength = this._bufferService.buffers.normal.lines.length;
    }
    _refreshCanvasDimensions() {
      this._canvas.style.width = `${this._width}px`, this._canvas.width = Math.round(this._width * this._coreBrowserService.dpr), this._canvas.style.height = `${this._screenElement.clientHeight}px`, this._canvas.height = Math.round(this._screenElement.clientHeight * this._coreBrowserService.dpr), this._refreshDrawConstants(), this._refreshColorZonePadding();
    }
    _refreshDecorations() {
      this._shouldUpdateDimensions && this._refreshCanvasDimensions(), this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height), this._colorZoneStore.clear();
      for (let i of this._decorationService.decorations) this._colorZoneStore.addDecoration(i);
      this._ctx.lineWidth = 1, this._renderRulerOutline();
      let e = this._colorZoneStore.zones;
      for (let i of e) i.position !== "full" && this._renderColorZone(i);
      for (let i of e) i.position === "full" && this._renderColorZone(i);
      this._shouldUpdateDimensions = false, this._shouldUpdateAnchor = false;
    }
    _renderRulerOutline() {
      this._ctx.fillStyle = this._themeService.colors.overviewRulerBorder.css, this._ctx.fillRect(0, 0, 1, this._canvas.height), this._optionsService.rawOptions.overviewRuler.showTopBorder && this._ctx.fillRect(1, 0, this._canvas.width - 1, 1), this._optionsService.rawOptions.overviewRuler.showBottomBorder && this._ctx.fillRect(1, this._canvas.height - 1, this._canvas.width - 1, this._canvas.height);
    }
    _renderColorZone(e) {
      this._ctx.fillStyle = e.color, this._ctx.fillRect(Li[e.position || "full"], Math.round((this._canvas.height - 1) * (e.startBufferLine / this._bufferService.buffers.active.lines.length) - We[e.position || "full"] / 2), at[e.position || "full"], Math.round((this._canvas.height - 1) * ((e.endBufferLine - e.startBufferLine) / this._bufferService.buffers.active.lines.length) + We[e.position || "full"]));
    }
    _queueRefresh(e, i) {
      this._shouldUpdateDimensions = e || this._shouldUpdateDimensions, this._shouldUpdateAnchor = i || this._shouldUpdateAnchor, this._animationFrame === void 0 && (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame(() => {
        this._refreshDecorations(), this._animationFrame = void 0;
      }));
    }
  };
  bt = M([S(2, F), S(3, Be), S(4, ce), S(5, H), S(6, Re), S(7, ae)], bt);
  var b;
  ((E) => (E.NUL = "\0", E.SOH = "", E.STX = "", E.ETX = "", E.EOT = "", E.ENQ = "", E.ACK = "", E.BEL = "\x07", E.BS = "\b", E.HT = "	", E.LF = `
`, E.VT = "\v", E.FF = "\f", E.CR = "\r", E.SO = "", E.SI = "", E.DLE = "", E.DC1 = "", E.DC2 = "", E.DC3 = "", E.DC4 = "", E.NAK = "", E.SYN = "", E.ETB = "", E.CAN = "", E.EM = "", E.SUB = "", E.ESC = "\x1B", E.FS = "", E.GS = "", E.RS = "", E.US = "", E.SP = " ", E.DEL = "\x7F"))(b ||= {});
  var Ai;
  ((g) => (g.PAD = "\x80", g.HOP = "\x81", g.BPH = "\x82", g.NBH = "\x83", g.IND = "\x84", g.NEL = "\x85", g.SSA = "\x86", g.ESA = "\x87", g.HTS = "\x88", g.HTJ = "\x89", g.VTS = "\x8A", g.PLD = "\x8B", g.PLU = "\x8C", g.RI = "\x8D", g.SS2 = "\x8E", g.SS3 = "\x8F", g.DCS = "\x90", g.PU1 = "\x91", g.PU2 = "\x92", g.STS = "\x93", g.CCH = "\x94", g.MW = "\x95", g.SPA = "\x96", g.EPA = "\x97", g.SOS = "\x98", g.SGCI = "\x99", g.SCI = "\x9A", g.CSI = "\x9B", g.ST = "\x9C", g.OSC = "\x9D", g.PM = "\x9E", g.APC = "\x9F"))(Ai ||= {});
  var fs;
  ((t) => t.ST = `${b.ESC}\\`)(fs ||= {});
  var $t = class {
    constructor(t, e, i, r, n, o2) {
      this._textarea = t;
      this._compositionView = e;
      this._bufferService = i;
      this._optionsService = r;
      this._coreService = n;
      this._renderService = o2;
      this._isComposing = false, this._isSendingComposition = false, this._compositionPosition = { start: 0, end: 0 }, this._dataAlreadySent = "";
    }
    get isComposing() {
      return this._isComposing;
    }
    compositionstart() {
      this._isComposing = true, this._compositionPosition.start = this._textarea.value.length, this._compositionView.textContent = "", this._dataAlreadySent = "", this._compositionView.classList.add("active");
    }
    compositionupdate(t) {
      this._compositionView.textContent = t.data, this.updateCompositionElements(), setTimeout(() => {
        this._compositionPosition.end = this._textarea.value.length;
      }, 0);
    }
    compositionend() {
      this._finalizeComposition(true);
    }
    keydown(t) {
      if (this._isComposing || this._isSendingComposition) {
        if (t.keyCode === 20 || t.keyCode === 229 || t.keyCode === 16 || t.keyCode === 17 || t.keyCode === 18) return false;
        this._finalizeComposition(false);
      }
      return t.keyCode === 229 ? (this._handleAnyTextareaChanges(), false) : true;
    }
    _finalizeComposition(t) {
      if (this._compositionView.classList.remove("active"), this._isComposing = false, t) {
        let e = { start: this._compositionPosition.start, end: this._compositionPosition.end };
        this._isSendingComposition = true, setTimeout(() => {
          if (this._isSendingComposition) {
            this._isSendingComposition = false;
            let i;
            e.start += this._dataAlreadySent.length, this._isComposing ? i = this._textarea.value.substring(e.start, this._compositionPosition.start) : i = this._textarea.value.substring(e.start), i.length > 0 && this._coreService.triggerDataEvent(i, true);
          }
        }, 0);
      } else {
        this._isSendingComposition = false;
        let e = this._textarea.value.substring(this._compositionPosition.start, this._compositionPosition.end);
        this._coreService.triggerDataEvent(e, true);
      }
    }
    _handleAnyTextareaChanges() {
      let t = this._textarea.value;
      setTimeout(() => {
        if (!this._isComposing) {
          let e = this._textarea.value, i = e.replace(t, "");
          this._dataAlreadySent = i, e.length > t.length ? this._coreService.triggerDataEvent(i, true) : e.length < t.length ? this._coreService.triggerDataEvent(`${b.DEL}`, true) : e.length === t.length && e !== t && this._coreService.triggerDataEvent(e, true);
        }
      }, 0);
    }
    updateCompositionElements(t) {
      if (this._isComposing) {
        if (this._bufferService.buffer.isCursorInViewport) {
          let e = Math.min(this._bufferService.buffer.x, this._bufferService.cols - 1), i = this._renderService.dimensions.css.cell.height, r = this._bufferService.buffer.y * this._renderService.dimensions.css.cell.height, n = e * this._renderService.dimensions.css.cell.width;
          this._compositionView.style.left = n + "px", this._compositionView.style.top = r + "px", this._compositionView.style.height = i + "px", this._compositionView.style.lineHeight = i + "px", this._compositionView.style.fontFamily = this._optionsService.rawOptions.fontFamily, this._compositionView.style.fontSize = this._optionsService.rawOptions.fontSize + "px";
          let o2 = this._compositionView.getBoundingClientRect();
          this._textarea.style.left = n + "px", this._textarea.style.top = r + "px", this._textarea.style.width = Math.max(o2.width, 1) + "px", this._textarea.style.height = Math.max(o2.height, 1) + "px", this._textarea.style.lineHeight = o2.height + "px";
        }
        t || setTimeout(() => this.updateCompositionElements(true), 0);
      }
    }
  };
  $t = M([S(2, F), S(3, H), S(4, ge), S(5, ce)], $t);
  var ue = 0;
  var he = 0;
  var de = 0;
  var J = 0;
  var ps = { css: "#00000000", rgba: 0 };
  var j;
  ((i) => {
    function s15(r, n, o2, l) {
      return l !== void 0 ? `#${vt(r)}${vt(n)}${vt(o2)}${vt(l)}` : `#${vt(r)}${vt(n)}${vt(o2)}`;
    }
    i.toCss = s15;
    function t(r, n, o2, l = 255) {
      return (r << 24 | n << 16 | o2 << 8 | l) >>> 0;
    }
    i.toRgba = t;
    function e(r, n, o2, l) {
      return { css: i.toCss(r, n, o2, l), rgba: i.toRgba(r, n, o2, l) };
    }
    i.toColor = e;
  })(j ||= {});
  var U;
  ((l) => {
    function s15(a, u) {
      if (J = (u.rgba & 255) / 255, J === 1) return { css: u.css, rgba: u.rgba };
      let h2 = u.rgba >> 24 & 255, c = u.rgba >> 16 & 255, d = u.rgba >> 8 & 255, _2 = a.rgba >> 24 & 255, p = a.rgba >> 16 & 255, m = a.rgba >> 8 & 255;
      ue = _2 + Math.round((h2 - _2) * J), he = p + Math.round((c - p) * J), de = m + Math.round((d - m) * J);
      let f = j.toCss(ue, he, de), A = j.toRgba(ue, he, de);
      return { css: f, rgba: A };
    }
    l.blend = s15;
    function t(a) {
      return (a.rgba & 255) === 255;
    }
    l.isOpaque = t;
    function e(a, u, h2) {
      let c = $r.ensureContrastRatio(a.rgba, u.rgba, h2);
      if (c) return j.toColor(c >> 24 & 255, c >> 16 & 255, c >> 8 & 255);
    }
    l.ensureContrastRatio = e;
    function i(a) {
      let u = (a.rgba | 255) >>> 0;
      return [ue, he, de] = $r.toChannels(u), { css: j.toCss(ue, he, de), rgba: u };
    }
    l.opaque = i;
    function r(a, u) {
      return J = Math.round(u * 255), [ue, he, de] = $r.toChannels(a.rgba), { css: j.toCss(ue, he, de, J), rgba: j.toRgba(ue, he, de, J) };
    }
    l.opacity = r;
    function n(a, u) {
      return J = a.rgba & 255, r(a, J * u / 255);
    }
    l.multiplyOpacity = n;
    function o2(a) {
      return [a.rgba >> 24 & 255, a.rgba >> 16 & 255, a.rgba >> 8 & 255];
    }
    l.toColorRGB = o2;
  })(U ||= {});
  var z;
  ((i) => {
    let s15, t;
    try {
      let r = document.createElement("canvas");
      r.width = 1, r.height = 1;
      let n = r.getContext("2d", { willReadFrequently: true });
      n && (s15 = n, s15.globalCompositeOperation = "copy", t = s15.createLinearGradient(0, 0, 1, 1));
    } catch {
    }
    function e(r) {
      if (r.match(/#[\da-f]{3,8}/i)) switch (r.length) {
        case 4:
          return ue = parseInt(r.slice(1, 2).repeat(2), 16), he = parseInt(r.slice(2, 3).repeat(2), 16), de = parseInt(r.slice(3, 4).repeat(2), 16), j.toColor(ue, he, de);
        case 5:
          return ue = parseInt(r.slice(1, 2).repeat(2), 16), he = parseInt(r.slice(2, 3).repeat(2), 16), de = parseInt(r.slice(3, 4).repeat(2), 16), J = parseInt(r.slice(4, 5).repeat(2), 16), j.toColor(ue, he, de, J);
        case 7:
          return { css: r, rgba: (parseInt(r.slice(1), 16) << 8 | 255) >>> 0 };
        case 9:
          return { css: r, rgba: parseInt(r.slice(1), 16) >>> 0 };
      }
      let n = r.match(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*(0|1|\d?\.(\d+))\s*)?\)/);
      if (n) return ue = parseInt(n[1]), he = parseInt(n[2]), de = parseInt(n[3]), J = Math.round((n[5] === void 0 ? 1 : parseFloat(n[5])) * 255), j.toColor(ue, he, de, J);
      if (!s15 || !t) throw new Error("css.toColor: Unsupported css format");
      if (s15.fillStyle = t, s15.fillStyle = r, typeof s15.fillStyle != "string") throw new Error("css.toColor: Unsupported css format");
      if (s15.fillRect(0, 0, 1, 1), [ue, he, de, J] = s15.getImageData(0, 0, 1, 1).data, J !== 255) throw new Error("css.toColor: Unsupported css format");
      return { rgba: j.toRgba(ue, he, de, J), css: r };
    }
    i.toColor = e;
  })(z ||= {});
  var ve;
  ((e) => {
    function s15(i) {
      return t(i >> 16 & 255, i >> 8 & 255, i & 255);
    }
    e.relativeLuminance = s15;
    function t(i, r, n) {
      let o2 = i / 255, l = r / 255, a = n / 255, u = o2 <= 0.03928 ? o2 / 12.92 : Math.pow((o2 + 0.055) / 1.055, 2.4), h2 = l <= 0.03928 ? l / 12.92 : Math.pow((l + 0.055) / 1.055, 2.4), c = a <= 0.03928 ? a / 12.92 : Math.pow((a + 0.055) / 1.055, 2.4);
      return u * 0.2126 + h2 * 0.7152 + c * 0.0722;
    }
    e.relativeLuminance2 = t;
  })(ve ||= {});
  var $r;
  ((n) => {
    function s15(o2, l) {
      if (J = (l & 255) / 255, J === 1) return l;
      let a = l >> 24 & 255, u = l >> 16 & 255, h2 = l >> 8 & 255, c = o2 >> 24 & 255, d = o2 >> 16 & 255, _2 = o2 >> 8 & 255;
      return ue = c + Math.round((a - c) * J), he = d + Math.round((u - d) * J), de = _2 + Math.round((h2 - _2) * J), j.toRgba(ue, he, de);
    }
    n.blend = s15;
    function t(o2, l, a) {
      let u = ve.relativeLuminance(o2 >> 8), h2 = ve.relativeLuminance(l >> 8);
      if (Xe(u, h2) < a) {
        if (h2 < u) {
          let p = e(o2, l, a), m = Xe(u, ve.relativeLuminance(p >> 8));
          if (m < a) {
            let f = i(o2, l, a), A = Xe(u, ve.relativeLuminance(f >> 8));
            return m > A ? p : f;
          }
          return p;
        }
        let d = i(o2, l, a), _2 = Xe(u, ve.relativeLuminance(d >> 8));
        if (_2 < a) {
          let p = e(o2, l, a), m = Xe(u, ve.relativeLuminance(p >> 8));
          return _2 > m ? d : p;
        }
        return d;
      }
    }
    n.ensureContrastRatio = t;
    function e(o2, l, a) {
      let u = o2 >> 24 & 255, h2 = o2 >> 16 & 255, c = o2 >> 8 & 255, d = l >> 24 & 255, _2 = l >> 16 & 255, p = l >> 8 & 255, m = Xe(ve.relativeLuminance2(d, _2, p), ve.relativeLuminance2(u, h2, c));
      for (; m < a && (d > 0 || _2 > 0 || p > 0); ) d -= Math.max(0, Math.ceil(d * 0.1)), _2 -= Math.max(0, Math.ceil(_2 * 0.1)), p -= Math.max(0, Math.ceil(p * 0.1)), m = Xe(ve.relativeLuminance2(d, _2, p), ve.relativeLuminance2(u, h2, c));
      return (d << 24 | _2 << 16 | p << 8 | 255) >>> 0;
    }
    n.reduceLuminance = e;
    function i(o2, l, a) {
      let u = o2 >> 24 & 255, h2 = o2 >> 16 & 255, c = o2 >> 8 & 255, d = l >> 24 & 255, _2 = l >> 16 & 255, p = l >> 8 & 255, m = Xe(ve.relativeLuminance2(d, _2, p), ve.relativeLuminance2(u, h2, c));
      for (; m < a && (d < 255 || _2 < 255 || p < 255); ) d = Math.min(255, d + Math.ceil((255 - d) * 0.1)), _2 = Math.min(255, _2 + Math.ceil((255 - _2) * 0.1)), p = Math.min(255, p + Math.ceil((255 - p) * 0.1)), m = Xe(ve.relativeLuminance2(d, _2, p), ve.relativeLuminance2(u, h2, c));
      return (d << 24 | _2 << 16 | p << 8 | 255) >>> 0;
    }
    n.increaseLuminance = i;
    function r(o2) {
      return [o2 >> 24 & 255, o2 >> 16 & 255, o2 >> 8 & 255, o2 & 255];
    }
    n.toChannels = r;
  })($r ||= {});
  function vt(s15) {
    let t = s15.toString(16);
    return t.length < 2 ? "0" + t : t;
  }
  function Xe(s15, t) {
    return s15 < t ? (t + 0.05) / (s15 + 0.05) : (s15 + 0.05) / (t + 0.05);
  }
  var Vr = class extends De {
    constructor(e, i, r) {
      super();
      this.content = 0;
      this.combinedData = "";
      this.fg = e.fg, this.bg = e.bg, this.combinedData = i, this._width = r;
    }
    isCombined() {
      return 2097152;
    }
    getWidth() {
      return this._width;
    }
    getChars() {
      return this.combinedData;
    }
    getCode() {
      return 2097151;
    }
    setFromCharData(e) {
      throw new Error("not implemented");
    }
    getAsCharData() {
      return [this.fg, this.getChars(), this.getWidth(), this.getCode()];
    }
  };
  var ct = class {
    constructor(t) {
      this._bufferService = t;
      this._characterJoiners = [];
      this._nextCharacterJoinerId = 0;
      this._workCell = new q();
    }
    register(t) {
      let e = { id: this._nextCharacterJoinerId++, handler: t };
      return this._characterJoiners.push(e), e.id;
    }
    deregister(t) {
      for (let e = 0; e < this._characterJoiners.length; e++) if (this._characterJoiners[e].id === t) return this._characterJoiners.splice(e, 1), true;
      return false;
    }
    getJoinedCharacters(t) {
      if (this._characterJoiners.length === 0) return [];
      let e = this._bufferService.buffer.lines.get(t);
      if (!e || e.length === 0) return [];
      let i = [], r = e.translateToString(true), n = 0, o2 = 0, l = 0, a = e.getFg(0), u = e.getBg(0);
      for (let h2 = 0; h2 < e.getTrimmedLength(); h2++) if (e.loadCell(h2, this._workCell), this._workCell.getWidth() !== 0) {
        if (this._workCell.fg !== a || this._workCell.bg !== u) {
          if (h2 - n > 1) {
            let c = this._getJoinedRanges(r, l, o2, e, n);
            for (let d = 0; d < c.length; d++) i.push(c[d]);
          }
          n = h2, l = o2, a = this._workCell.fg, u = this._workCell.bg;
        }
        o2 += this._workCell.getChars().length || we.length;
      }
      if (this._bufferService.cols - n > 1) {
        let h2 = this._getJoinedRanges(r, l, o2, e, n);
        for (let c = 0; c < h2.length; c++) i.push(h2[c]);
      }
      return i;
    }
    _getJoinedRanges(t, e, i, r, n) {
      let o2 = t.substring(e, i), l = [];
      try {
        l = this._characterJoiners[0].handler(o2);
      } catch (a) {
        console.error(a);
      }
      for (let a = 1; a < this._characterJoiners.length; a++) try {
        let u = this._characterJoiners[a].handler(o2);
        for (let h2 = 0; h2 < u.length; h2++) ct._mergeRanges(l, u[h2]);
      } catch (u) {
        console.error(u);
      }
      return this._stringRangesToCellRanges(l, r, n), l;
    }
    _stringRangesToCellRanges(t, e, i) {
      let r = 0, n = false, o2 = 0, l = t[r];
      if (l) {
        for (let a = i; a < this._bufferService.cols; a++) {
          let u = e.getWidth(a), h2 = e.getString(a).length || we.length;
          if (u !== 0) {
            if (!n && l[0] <= o2 && (l[0] = a, n = true), l[1] <= o2) {
              if (l[1] = a, l = t[++r], !l) break;
              l[0] <= o2 ? (l[0] = a, n = true) : n = false;
            }
            o2 += h2;
          }
        }
        l && (l[1] = this._bufferService.cols);
      }
    }
    static _mergeRanges(t, e) {
      let i = false;
      for (let r = 0; r < t.length; r++) {
        let n = t[r];
        if (i) {
          if (e[1] <= n[0]) return t[r - 1][1] = e[1], t;
          if (e[1] <= n[1]) return t[r - 1][1] = Math.max(e[1], n[1]), t.splice(r, 1), t;
          t.splice(r, 1), r--;
        } else {
          if (e[1] <= n[0]) return t.splice(r, 0, e), t;
          if (e[1] <= n[1]) return n[0] = Math.min(e[0], n[0]), t;
          e[0] < n[1] && (n[0] = Math.min(e[0], n[0]), i = true);
          continue;
        }
      }
      return i ? t[t.length - 1][1] = e[1] : t.push(e), t;
    }
  };
  ct = M([S(0, F)], ct);
  function Oa(s15) {
    return 57508 <= s15 && s15 <= 57558;
  }
  function Ba(s15) {
    return 9472 <= s15 && s15 <= 9631;
  }
  function $o(s15) {
    return Oa(s15) || Ba(s15);
  }
  function Vo() {
    return { css: { canvas: qr(), cell: qr() }, device: { canvas: qr(), cell: qr(), char: { width: 0, height: 0, left: 0, top: 0 } } };
  }
  function qr() {
    return { width: 0, height: 0 };
  }
  var Vt = class {
    constructor(t, e, i, r, n, o2, l) {
      this._document = t;
      this._characterJoinerService = e;
      this._optionsService = i;
      this._coreBrowserService = r;
      this._coreService = n;
      this._decorationService = o2;
      this._themeService = l;
      this._workCell = new q();
      this._columnSelectMode = false;
      this.defaultSpacing = 0;
    }
    handleSelectionChanged(t, e, i) {
      this._selectionStart = t, this._selectionEnd = e, this._columnSelectMode = i;
    }
    createRow(t, e, i, r, n, o2, l, a, u, h2, c) {
      let d = [], _2 = this._characterJoinerService.getJoinedCharacters(e), p = this._themeService.colors, m = t.getNoBgTrimmedLength();
      i && m < o2 + 1 && (m = o2 + 1);
      let f, A = 0, R = "", O = 0, I = 0, k = 0, P = 0, oe = false, Me = 0, Pe = false, Ke = 0, di = 0, V = [], Qe = h2 !== -1 && c !== -1;
      for (let y = 0; y < m; y++) {
        t.loadCell(y, this._workCell);
        let T = this._workCell.getWidth();
        if (T === 0) continue;
        let g = false, w = y >= di, E = y, x = this._workCell;
        if (_2.length > 0 && y === _2[0][0] && w) {
          let W = _2.shift(), An = this._isCellInSelection(W[0], e);
          for (O = W[0] + 1; O < W[1]; O++) w &&= An === this._isCellInSelection(O, e);
          w &&= !i || o2 < W[0] || o2 >= W[1], w ? (g = true, x = new Vr(this._workCell, t.translateToString(true, W[0], W[1]), W[1] - W[0]), E = W[1] - 1, T = x.getWidth()) : di = W[1];
        }
        let N = this._isCellInSelection(y, e), Z = i && y === o2, te = Qe && y >= h2 && y <= c, Oe = false;
        this._decorationService.forEachDecorationAtCell(y, e, void 0, (W) => {
          Oe = true;
        });
        let ze = x.getChars() || we;
        if (ze === " " && (x.isUnderline() || x.isOverline()) && (ze = "\xA0"), Ke = T * a - u.get(ze, x.isBold(), x.isItalic()), !f) f = this._document.createElement("span");
        else if (A && (N && Pe || !N && !Pe && x.bg === I) && (N && Pe && p.selectionForeground || x.fg === k) && x.extended.ext === P && te === oe && Ke === Me && !Z && !g && !Oe && w) {
          x.isInvisible() ? R += we : R += ze, A++;
          continue;
        } else A && (f.textContent = R), f = this._document.createElement("span"), A = 0, R = "";
        if (I = x.bg, k = x.fg, P = x.extended.ext, oe = te, Me = Ke, Pe = N, g && o2 >= y && o2 <= E && (o2 = y), !this._coreService.isCursorHidden && Z && this._coreService.isCursorInitialized) {
          if (V.push("xterm-cursor"), this._coreBrowserService.isFocused) l && V.push("xterm-cursor-blink"), V.push(r === "bar" ? "xterm-cursor-bar" : r === "underline" ? "xterm-cursor-underline" : "xterm-cursor-block");
          else if (n) switch (n) {
            case "outline":
              V.push("xterm-cursor-outline");
              break;
            case "block":
              V.push("xterm-cursor-block");
              break;
            case "bar":
              V.push("xterm-cursor-bar");
              break;
            case "underline":
              V.push("xterm-cursor-underline");
              break;
            default:
              break;
          }
        }
        if (x.isBold() && V.push("xterm-bold"), x.isItalic() && V.push("xterm-italic"), x.isDim() && V.push("xterm-dim"), x.isInvisible() ? R = we : R = x.getChars() || we, x.isUnderline() && (V.push(`xterm-underline-${x.extended.underlineStyle}`), R === " " && (R = "\xA0"), !x.isUnderlineColorDefault())) if (x.isUnderlineColorRGB()) f.style.textDecorationColor = `rgb(${De.toColorRGB(x.getUnderlineColor()).join(",")})`;
        else {
          let W = x.getUnderlineColor();
          this._optionsService.rawOptions.drawBoldTextInBrightColors && x.isBold() && W < 8 && (W += 8), f.style.textDecorationColor = p.ansi[W].css;
        }
        x.isOverline() && (V.push("xterm-overline"), R === " " && (R = "\xA0")), x.isStrikethrough() && V.push("xterm-strikethrough"), te && (f.style.textDecoration = "underline");
        let le = x.getFgColor(), et = x.getFgColorMode(), me = x.getBgColor(), ht = x.getBgColorMode(), fi = !!x.isInverse();
        if (fi) {
          let W = le;
          le = me, me = W;
          let An = et;
          et = ht, ht = An;
        }
        let tt, Qi, pi = false;
        this._decorationService.forEachDecorationAtCell(y, e, void 0, (W) => {
          W.options.layer !== "top" && pi || (W.backgroundColorRGB && (ht = 50331648, me = W.backgroundColorRGB.rgba >> 8 & 16777215, tt = W.backgroundColorRGB), W.foregroundColorRGB && (et = 50331648, le = W.foregroundColorRGB.rgba >> 8 & 16777215, Qi = W.foregroundColorRGB), pi = W.options.layer === "top");
        }), !pi && N && (tt = this._coreBrowserService.isFocused ? p.selectionBackgroundOpaque : p.selectionInactiveBackgroundOpaque, me = tt.rgba >> 8 & 16777215, ht = 50331648, pi = true, p.selectionForeground && (et = 50331648, le = p.selectionForeground.rgba >> 8 & 16777215, Qi = p.selectionForeground)), pi && V.push("xterm-decoration-top");
        let it;
        switch (ht) {
          case 16777216:
          case 33554432:
            it = p.ansi[me], V.push(`xterm-bg-${me}`);
            break;
          case 50331648:
            it = j.toColor(me >> 16, me >> 8 & 255, me & 255), this._addStyle(f, `background-color:#${qo((me >>> 0).toString(16), "0", 6)}`);
            break;
          case 0:
          default:
            fi ? (it = p.foreground, V.push(`xterm-bg-${257}`)) : it = p.background;
        }
        switch (tt || x.isDim() && (tt = U.multiplyOpacity(it, 0.5)), et) {
          case 16777216:
          case 33554432:
            x.isBold() && le < 8 && this._optionsService.rawOptions.drawBoldTextInBrightColors && (le += 8), this._applyMinimumContrast(f, it, p.ansi[le], x, tt, void 0) || V.push(`xterm-fg-${le}`);
            break;
          case 50331648:
            let W = j.toColor(le >> 16 & 255, le >> 8 & 255, le & 255);
            this._applyMinimumContrast(f, it, W, x, tt, Qi) || this._addStyle(f, `color:#${qo(le.toString(16), "0", 6)}`);
            break;
          case 0:
          default:
            this._applyMinimumContrast(f, it, p.foreground, x, tt, Qi) || fi && V.push(`xterm-fg-${257}`);
        }
        V.length && (f.className = V.join(" "), V.length = 0), !Z && !g && !Oe && w ? A++ : f.textContent = R, Ke !== this.defaultSpacing && (f.style.letterSpacing = `${Ke}px`), d.push(f), y = E;
      }
      return f && A && (f.textContent = R), d;
    }
    _applyMinimumContrast(t, e, i, r, n, o2) {
      if (this._optionsService.rawOptions.minimumContrastRatio === 1 || $o(r.getCode())) return false;
      let l = this._getContrastCache(r), a;
      if (!n && !o2 && (a = l.getColor(e.rgba, i.rgba)), a === void 0) {
        let u = this._optionsService.rawOptions.minimumContrastRatio / (r.isDim() ? 2 : 1);
        a = U.ensureContrastRatio(n || e, o2 || i, u), l.setColor((n || e).rgba, (o2 || i).rgba, a ?? null);
      }
      return a ? (this._addStyle(t, `color:${a.css}`), true) : false;
    }
    _getContrastCache(t) {
      return t.isDim() ? this._themeService.colors.halfContrastCache : this._themeService.colors.contrastCache;
    }
    _addStyle(t, e) {
      t.setAttribute("style", `${t.getAttribute("style") || ""}${e};`);
    }
    _isCellInSelection(t, e) {
      let i = this._selectionStart, r = this._selectionEnd;
      return !i || !r ? false : this._columnSelectMode ? i[0] <= r[0] ? t >= i[0] && e >= i[1] && t < r[0] && e <= r[1] : t < i[0] && e >= i[1] && t >= r[0] && e <= r[1] : e > i[1] && e < r[1] || i[1] === r[1] && e === i[1] && t >= i[0] && t < r[0] || i[1] < r[1] && e === r[1] && t < r[0] || i[1] < r[1] && e === i[1] && t >= i[0];
    }
  };
  Vt = M([S(1, or), S(2, H), S(3, ae), S(4, ge), S(5, Be), S(6, Re)], Vt);
  function qo(s15, t, e) {
    for (; s15.length < e; ) s15 = t + s15;
    return s15;
  }
  var Yr = class {
    constructor(t, e) {
      this._flat = new Float32Array(256);
      this._font = "";
      this._fontSize = 0;
      this._weight = "normal";
      this._weightBold = "bold";
      this._measureElements = [];
      this._container = t.createElement("div"), this._container.classList.add("xterm-width-cache-measure-container"), this._container.setAttribute("aria-hidden", "true"), this._container.style.whiteSpace = "pre", this._container.style.fontKerning = "none";
      let i = t.createElement("span");
      i.classList.add("xterm-char-measure-element");
      let r = t.createElement("span");
      r.classList.add("xterm-char-measure-element"), r.style.fontWeight = "bold";
      let n = t.createElement("span");
      n.classList.add("xterm-char-measure-element"), n.style.fontStyle = "italic";
      let o2 = t.createElement("span");
      o2.classList.add("xterm-char-measure-element"), o2.style.fontWeight = "bold", o2.style.fontStyle = "italic", this._measureElements = [i, r, n, o2], this._container.appendChild(i), this._container.appendChild(r), this._container.appendChild(n), this._container.appendChild(o2), e.appendChild(this._container), this.clear();
    }
    dispose() {
      this._container.remove(), this._measureElements.length = 0, this._holey = void 0;
    }
    clear() {
      this._flat.fill(-9999), this._holey = /* @__PURE__ */ new Map();
    }
    setFont(t, e, i, r) {
      t === this._font && e === this._fontSize && i === this._weight && r === this._weightBold || (this._font = t, this._fontSize = e, this._weight = i, this._weightBold = r, this._container.style.fontFamily = this._font, this._container.style.fontSize = `${this._fontSize}px`, this._measureElements[0].style.fontWeight = `${i}`, this._measureElements[1].style.fontWeight = `${r}`, this._measureElements[2].style.fontWeight = `${i}`, this._measureElements[3].style.fontWeight = `${r}`, this.clear());
    }
    get(t, e, i) {
      let r = 0;
      if (!e && !i && t.length === 1 && (r = t.charCodeAt(0)) < 256) {
        if (this._flat[r] !== -9999) return this._flat[r];
        let l = this._measure(t, 0);
        return l > 0 && (this._flat[r] = l), l;
      }
      let n = t;
      e && (n += "B"), i && (n += "I");
      let o2 = this._holey.get(n);
      if (o2 === void 0) {
        let l = 0;
        e && (l |= 1), i && (l |= 2), o2 = this._measure(t, l), o2 > 0 && this._holey.set(n, o2);
      }
      return o2;
    }
    _measure(t, e) {
      let i = this._measureElements[e];
      return i.textContent = t.repeat(32), i.offsetWidth / 32;
    }
  };
  var ms = class {
    constructor() {
      this.clear();
    }
    clear() {
      this.hasSelection = false, this.columnSelectMode = false, this.viewportStartRow = 0, this.viewportEndRow = 0, this.viewportCappedStartRow = 0, this.viewportCappedEndRow = 0, this.startCol = 0, this.endCol = 0, this.selectionStart = void 0, this.selectionEnd = void 0;
    }
    update(t, e, i, r = false) {
      if (this.selectionStart = e, this.selectionEnd = i, !e || !i || e[0] === i[0] && e[1] === i[1]) {
        this.clear();
        return;
      }
      let n = t.buffers.active.ydisp, o2 = e[1] - n, l = i[1] - n, a = Math.max(o2, 0), u = Math.min(l, t.rows - 1);
      if (a >= t.rows || u < 0) {
        this.clear();
        return;
      }
      this.hasSelection = true, this.columnSelectMode = r, this.viewportStartRow = o2, this.viewportEndRow = l, this.viewportCappedStartRow = a, this.viewportCappedEndRow = u, this.startCol = e[0], this.endCol = i[0];
    }
    isCellSelected(t, e, i) {
      return this.hasSelection ? (i -= t.buffer.active.viewportY, this.columnSelectMode ? this.startCol <= this.endCol ? e >= this.startCol && i >= this.viewportCappedStartRow && e < this.endCol && i <= this.viewportCappedEndRow : e < this.startCol && i >= this.viewportCappedStartRow && e >= this.endCol && i <= this.viewportCappedEndRow : i > this.viewportStartRow && i < this.viewportEndRow || this.viewportStartRow === this.viewportEndRow && i === this.viewportStartRow && e >= this.startCol && e < this.endCol || this.viewportStartRow < this.viewportEndRow && i === this.viewportEndRow && e < this.endCol || this.viewportStartRow < this.viewportEndRow && i === this.viewportStartRow && e >= this.startCol) : false;
    }
  };
  function Yo() {
    return new ms();
  }
  var _s = "xterm-dom-renderer-owner-";
  var Le = "xterm-rows";
  var jr = "xterm-fg-";
  var jo = "xterm-bg-";
  var ki = "xterm-focus";
  var Xr = "xterm-selection";
  var Na = 1;
  var Yt = class extends D {
    constructor(e, i, r, n, o2, l, a, u, h2, c, d, _2, p, m) {
      super();
      this._terminal = e;
      this._document = i;
      this._element = r;
      this._screenElement = n;
      this._viewportElement = o2;
      this._helperContainer = l;
      this._linkifier2 = a;
      this._charSizeService = h2;
      this._optionsService = c;
      this._bufferService = d;
      this._coreService = _2;
      this._coreBrowserService = p;
      this._themeService = m;
      this._terminalClass = Na++;
      this._rowElements = [];
      this._selectionRenderModel = Yo();
      this.onRequestRedraw = this._register(new v2()).event;
      this._rowContainer = this._document.createElement("div"), this._rowContainer.classList.add(Le), this._rowContainer.style.lineHeight = "normal", this._rowContainer.setAttribute("aria-hidden", "true"), this._refreshRowElements(this._bufferService.cols, this._bufferService.rows), this._selectionContainer = this._document.createElement("div"), this._selectionContainer.classList.add(Xr), this._selectionContainer.setAttribute("aria-hidden", "true"), this.dimensions = Vo(), this._updateDimensions(), this._register(this._optionsService.onOptionChange(() => this._handleOptionsChanged())), this._register(this._themeService.onChangeColors((f) => this._injectCss(f))), this._injectCss(this._themeService.colors), this._rowFactory = u.createInstance(Vt, document), this._element.classList.add(_s + this._terminalClass), this._screenElement.appendChild(this._rowContainer), this._screenElement.appendChild(this._selectionContainer), this._register(this._linkifier2.onShowLinkUnderline((f) => this._handleLinkHover(f))), this._register(this._linkifier2.onHideLinkUnderline((f) => this._handleLinkLeave(f))), this._register(C(() => {
        this._element.classList.remove(_s + this._terminalClass), this._rowContainer.remove(), this._selectionContainer.remove(), this._widthCache.dispose(), this._themeStyleElement.remove(), this._dimensionsStyleElement.remove();
      })), this._widthCache = new Yr(this._document, this._helperContainer), this._widthCache.setFont(this._optionsService.rawOptions.fontFamily, this._optionsService.rawOptions.fontSize, this._optionsService.rawOptions.fontWeight, this._optionsService.rawOptions.fontWeightBold), this._setDefaultSpacing();
    }
    _updateDimensions() {
      let e = this._coreBrowserService.dpr;
      this.dimensions.device.char.width = this._charSizeService.width * e, this.dimensions.device.char.height = Math.ceil(this._charSizeService.height * e), this.dimensions.device.cell.width = this.dimensions.device.char.width + Math.round(this._optionsService.rawOptions.letterSpacing), this.dimensions.device.cell.height = Math.floor(this.dimensions.device.char.height * this._optionsService.rawOptions.lineHeight), this.dimensions.device.char.left = 0, this.dimensions.device.char.top = 0, this.dimensions.device.canvas.width = this.dimensions.device.cell.width * this._bufferService.cols, this.dimensions.device.canvas.height = this.dimensions.device.cell.height * this._bufferService.rows, this.dimensions.css.canvas.width = Math.round(this.dimensions.device.canvas.width / e), this.dimensions.css.canvas.height = Math.round(this.dimensions.device.canvas.height / e), this.dimensions.css.cell.width = this.dimensions.css.canvas.width / this._bufferService.cols, this.dimensions.css.cell.height = this.dimensions.css.canvas.height / this._bufferService.rows;
      for (let r of this._rowElements) r.style.width = `${this.dimensions.css.canvas.width}px`, r.style.height = `${this.dimensions.css.cell.height}px`, r.style.lineHeight = `${this.dimensions.css.cell.height}px`, r.style.overflow = "hidden";
      this._dimensionsStyleElement || (this._dimensionsStyleElement = this._document.createElement("style"), this._screenElement.appendChild(this._dimensionsStyleElement));
      let i = `${this._terminalSelector} .${Le} span { display: inline-block; height: 100%; vertical-align: top;}`;
      this._dimensionsStyleElement.textContent = i, this._selectionContainer.style.height = this._viewportElement.style.height, this._screenElement.style.width = `${this.dimensions.css.canvas.width}px`, this._screenElement.style.height = `${this.dimensions.css.canvas.height}px`;
    }
    _injectCss(e) {
      this._themeStyleElement || (this._themeStyleElement = this._document.createElement("style"), this._screenElement.appendChild(this._themeStyleElement));
      let i = `${this._terminalSelector} .${Le} { pointer-events: none; color: ${e.foreground.css}; font-family: ${this._optionsService.rawOptions.fontFamily}; font-size: ${this._optionsService.rawOptions.fontSize}px; font-kerning: none; white-space: pre}`;
      i += `${this._terminalSelector} .${Le} .xterm-dim { color: ${U.multiplyOpacity(e.foreground, 0.5).css};}`, i += `${this._terminalSelector} span:not(.xterm-bold) { font-weight: ${this._optionsService.rawOptions.fontWeight};}${this._terminalSelector} span.xterm-bold { font-weight: ${this._optionsService.rawOptions.fontWeightBold};}${this._terminalSelector} span.xterm-italic { font-style: italic;}`;
      let r = `blink_underline_${this._terminalClass}`, n = `blink_bar_${this._terminalClass}`, o2 = `blink_block_${this._terminalClass}`;
      i += `@keyframes ${r} { 50% {  border-bottom-style: hidden; }}`, i += `@keyframes ${n} { 50% {  box-shadow: none; }}`, i += `@keyframes ${o2} { 0% {  background-color: ${e.cursor.css};  color: ${e.cursorAccent.css}; } 50% {  background-color: inherit;  color: ${e.cursor.css}; }}`, i += `${this._terminalSelector} .${Le}.${ki} .xterm-cursor.xterm-cursor-blink.xterm-cursor-underline { animation: ${r} 1s step-end infinite;}${this._terminalSelector} .${Le}.${ki} .xterm-cursor.xterm-cursor-blink.xterm-cursor-bar { animation: ${n} 1s step-end infinite;}${this._terminalSelector} .${Le}.${ki} .xterm-cursor.xterm-cursor-blink.xterm-cursor-block { animation: ${o2} 1s step-end infinite;}${this._terminalSelector} .${Le} .xterm-cursor.xterm-cursor-block { background-color: ${e.cursor.css}; color: ${e.cursorAccent.css};}${this._terminalSelector} .${Le} .xterm-cursor.xterm-cursor-block:not(.xterm-cursor-blink) { background-color: ${e.cursor.css} !important; color: ${e.cursorAccent.css} !important;}${this._terminalSelector} .${Le} .xterm-cursor.xterm-cursor-outline { outline: 1px solid ${e.cursor.css}; outline-offset: -1px;}${this._terminalSelector} .${Le} .xterm-cursor.xterm-cursor-bar { box-shadow: ${this._optionsService.rawOptions.cursorWidth}px 0 0 ${e.cursor.css} inset;}${this._terminalSelector} .${Le} .xterm-cursor.xterm-cursor-underline { border-bottom: 1px ${e.cursor.css}; border-bottom-style: solid; height: calc(100% - 1px);}`, i += `${this._terminalSelector} .${Xr} { position: absolute; top: 0; left: 0; z-index: 1; pointer-events: none;}${this._terminalSelector}.focus .${Xr} div { position: absolute; background-color: ${e.selectionBackgroundOpaque.css};}${this._terminalSelector} .${Xr} div { position: absolute; background-color: ${e.selectionInactiveBackgroundOpaque.css};}`;
      for (let [l, a] of e.ansi.entries()) i += `${this._terminalSelector} .${jr}${l} { color: ${a.css}; }${this._terminalSelector} .${jr}${l}.xterm-dim { color: ${U.multiplyOpacity(a, 0.5).css}; }${this._terminalSelector} .${jo}${l} { background-color: ${a.css}; }`;
      i += `${this._terminalSelector} .${jr}${257} { color: ${U.opaque(e.background).css}; }${this._terminalSelector} .${jr}${257}.xterm-dim { color: ${U.multiplyOpacity(U.opaque(e.background), 0.5).css}; }${this._terminalSelector} .${jo}${257} { background-color: ${e.foreground.css}; }`, this._themeStyleElement.textContent = i;
    }
    _setDefaultSpacing() {
      let e = this.dimensions.css.cell.width - this._widthCache.get("W", false, false);
      this._rowContainer.style.letterSpacing = `${e}px`, this._rowFactory.defaultSpacing = e;
    }
    handleDevicePixelRatioChange() {
      this._updateDimensions(), this._widthCache.clear(), this._setDefaultSpacing();
    }
    _refreshRowElements(e, i) {
      for (let r = this._rowElements.length; r <= i; r++) {
        let n = this._document.createElement("div");
        this._rowContainer.appendChild(n), this._rowElements.push(n);
      }
      for (; this._rowElements.length > i; ) this._rowContainer.removeChild(this._rowElements.pop());
    }
    handleResize(e, i) {
      this._refreshRowElements(e, i), this._updateDimensions(), this.handleSelectionChanged(this._selectionRenderModel.selectionStart, this._selectionRenderModel.selectionEnd, this._selectionRenderModel.columnSelectMode);
    }
    handleCharSizeChanged() {
      this._updateDimensions(), this._widthCache.clear(), this._setDefaultSpacing();
    }
    handleBlur() {
      this._rowContainer.classList.remove(ki), this.renderRows(0, this._bufferService.rows - 1);
    }
    handleFocus() {
      this._rowContainer.classList.add(ki), this.renderRows(this._bufferService.buffer.y, this._bufferService.buffer.y);
    }
    handleSelectionChanged(e, i, r) {
      if (this._selectionContainer.replaceChildren(), this._rowFactory.handleSelectionChanged(e, i, r), this.renderRows(0, this._bufferService.rows - 1), !e || !i || (this._selectionRenderModel.update(this._terminal, e, i, r), !this._selectionRenderModel.hasSelection)) return;
      let n = this._selectionRenderModel.viewportStartRow, o2 = this._selectionRenderModel.viewportEndRow, l = this._selectionRenderModel.viewportCappedStartRow, a = this._selectionRenderModel.viewportCappedEndRow, u = this._document.createDocumentFragment();
      if (r) {
        let h2 = e[0] > i[0];
        u.appendChild(this._createSelectionElement(l, h2 ? i[0] : e[0], h2 ? e[0] : i[0], a - l + 1));
      } else {
        let h2 = n === l ? e[0] : 0, c = l === o2 ? i[0] : this._bufferService.cols;
        u.appendChild(this._createSelectionElement(l, h2, c));
        let d = a - l - 1;
        if (u.appendChild(this._createSelectionElement(l + 1, 0, this._bufferService.cols, d)), l !== a) {
          let _2 = o2 === a ? i[0] : this._bufferService.cols;
          u.appendChild(this._createSelectionElement(a, 0, _2));
        }
      }
      this._selectionContainer.appendChild(u);
    }
    _createSelectionElement(e, i, r, n = 1) {
      let o2 = this._document.createElement("div"), l = i * this.dimensions.css.cell.width, a = this.dimensions.css.cell.width * (r - i);
      return l + a > this.dimensions.css.canvas.width && (a = this.dimensions.css.canvas.width - l), o2.style.height = `${n * this.dimensions.css.cell.height}px`, o2.style.top = `${e * this.dimensions.css.cell.height}px`, o2.style.left = `${l}px`, o2.style.width = `${a}px`, o2;
    }
    handleCursorMove() {
    }
    _handleOptionsChanged() {
      this._updateDimensions(), this._injectCss(this._themeService.colors), this._widthCache.setFont(this._optionsService.rawOptions.fontFamily, this._optionsService.rawOptions.fontSize, this._optionsService.rawOptions.fontWeight, this._optionsService.rawOptions.fontWeightBold), this._setDefaultSpacing();
    }
    clear() {
      for (let e of this._rowElements) e.replaceChildren();
    }
    renderRows(e, i) {
      let r = this._bufferService.buffer, n = r.ybase + r.y, o2 = Math.min(r.x, this._bufferService.cols - 1), l = this._coreService.decPrivateModes.cursorBlink ?? this._optionsService.rawOptions.cursorBlink, a = this._coreService.decPrivateModes.cursorStyle ?? this._optionsService.rawOptions.cursorStyle, u = this._optionsService.rawOptions.cursorInactiveStyle;
      for (let h2 = e; h2 <= i; h2++) {
        let c = h2 + r.ydisp, d = this._rowElements[h2], _2 = r.lines.get(c);
        if (!d || !_2) break;
        d.replaceChildren(...this._rowFactory.createRow(_2, c, c === n, a, u, o2, l, this.dimensions.css.cell.width, this._widthCache, -1, -1));
      }
    }
    get _terminalSelector() {
      return `.${_s}${this._terminalClass}`;
    }
    _handleLinkHover(e) {
      this._setCellUnderline(e.x1, e.x2, e.y1, e.y2, e.cols, true);
    }
    _handleLinkLeave(e) {
      this._setCellUnderline(e.x1, e.x2, e.y1, e.y2, e.cols, false);
    }
    _setCellUnderline(e, i, r, n, o2, l) {
      r < 0 && (e = 0), n < 0 && (i = 0);
      let a = this._bufferService.rows - 1;
      r = Math.max(Math.min(r, a), 0), n = Math.max(Math.min(n, a), 0), o2 = Math.min(o2, this._bufferService.cols);
      let u = this._bufferService.buffer, h2 = u.ybase + u.y, c = Math.min(u.x, o2 - 1), d = this._optionsService.rawOptions.cursorBlink, _2 = this._optionsService.rawOptions.cursorStyle, p = this._optionsService.rawOptions.cursorInactiveStyle;
      for (let m = r; m <= n; ++m) {
        let f = m + u.ydisp, A = this._rowElements[m], R = u.lines.get(f);
        if (!A || !R) break;
        A.replaceChildren(...this._rowFactory.createRow(R, f, f === h2, _2, p, c, d, this.dimensions.css.cell.width, this._widthCache, l ? m === r ? e : 0 : -1, l ? (m === n ? i : o2) - 1 : -1));
      }
    }
  };
  Yt = M([S(7, xt), S(8, nt), S(9, H), S(10, F), S(11, ge), S(12, ae), S(13, Re)], Yt);
  var jt = class extends D {
    constructor(e, i, r) {
      super();
      this._optionsService = r;
      this.width = 0;
      this.height = 0;
      this._onCharSizeChange = this._register(new v2());
      this.onCharSizeChange = this._onCharSizeChange.event;
      try {
        this._measureStrategy = this._register(new vs(this._optionsService));
      } catch {
        this._measureStrategy = this._register(new bs(e, i, this._optionsService));
      }
      this._register(this._optionsService.onMultipleOptionChange(["fontFamily", "fontSize"], () => this.measure()));
    }
    get hasValidSize() {
      return this.width > 0 && this.height > 0;
    }
    measure() {
      let e = this._measureStrategy.measure();
      (e.width !== this.width || e.height !== this.height) && (this.width = e.width, this.height = e.height, this._onCharSizeChange.fire());
    }
  };
  jt = M([S(2, H)], jt);
  var Zr = class extends D {
    constructor() {
      super(...arguments);
      this._result = { width: 0, height: 0 };
    }
    _validateAndSet(e, i) {
      e !== void 0 && e > 0 && i !== void 0 && i > 0 && (this._result.width = e, this._result.height = i);
    }
  };
  var bs = class extends Zr {
    constructor(e, i, r) {
      super();
      this._document = e;
      this._parentElement = i;
      this._optionsService = r;
      this._measureElement = this._document.createElement("span"), this._measureElement.classList.add("xterm-char-measure-element"), this._measureElement.textContent = "W".repeat(32), this._measureElement.setAttribute("aria-hidden", "true"), this._measureElement.style.whiteSpace = "pre", this._measureElement.style.fontKerning = "none", this._parentElement.appendChild(this._measureElement);
    }
    measure() {
      return this._measureElement.style.fontFamily = this._optionsService.rawOptions.fontFamily, this._measureElement.style.fontSize = `${this._optionsService.rawOptions.fontSize}px`, this._validateAndSet(Number(this._measureElement.offsetWidth) / 32, Number(this._measureElement.offsetHeight)), this._result;
    }
  };
  var vs = class extends Zr {
    constructor(e) {
      super();
      this._optionsService = e;
      this._canvas = new OffscreenCanvas(100, 100), this._ctx = this._canvas.getContext("2d");
      let i = this._ctx.measureText("W");
      if (!("width" in i && "fontBoundingBoxAscent" in i && "fontBoundingBoxDescent" in i)) throw new Error("Required font metrics not supported");
    }
    measure() {
      this._ctx.font = `${this._optionsService.rawOptions.fontSize}px ${this._optionsService.rawOptions.fontFamily}`;
      let e = this._ctx.measureText("W");
      return this._validateAndSet(e.width, e.fontBoundingBoxAscent + e.fontBoundingBoxDescent), this._result;
    }
  };
  var Jr = class extends D {
    constructor(e, i, r) {
      super();
      this._textarea = e;
      this._window = i;
      this.mainDocument = r;
      this._isFocused = false;
      this._cachedIsFocused = void 0;
      this._screenDprMonitor = this._register(new gs(this._window));
      this._onDprChange = this._register(new v2());
      this.onDprChange = this._onDprChange.event;
      this._onWindowChange = this._register(new v2());
      this.onWindowChange = this._onWindowChange.event;
      this._register(this.onWindowChange((n) => this._screenDprMonitor.setWindow(n))), this._register($.forward(this._screenDprMonitor.onDprChange, this._onDprChange)), this._register(L(this._textarea, "focus", () => this._isFocused = true)), this._register(L(this._textarea, "blur", () => this._isFocused = false));
    }
    get window() {
      return this._window;
    }
    set window(e) {
      this._window !== e && (this._window = e, this._onWindowChange.fire(this._window));
    }
    get dpr() {
      return this.window.devicePixelRatio;
    }
    get isFocused() {
      return this._cachedIsFocused === void 0 && (this._cachedIsFocused = this._isFocused && this._textarea.ownerDocument.hasFocus(), queueMicrotask(() => this._cachedIsFocused = void 0)), this._cachedIsFocused;
    }
  };
  var gs = class extends D {
    constructor(e) {
      super();
      this._parentWindow = e;
      this._windowResizeListener = this._register(new ye());
      this._onDprChange = this._register(new v2());
      this.onDprChange = this._onDprChange.event;
      this._outerListener = () => this._setDprAndFireIfDiffers(), this._currentDevicePixelRatio = this._parentWindow.devicePixelRatio, this._updateDpr(), this._setWindowResizeListener(), this._register(C(() => this.clearListener()));
    }
    setWindow(e) {
      this._parentWindow = e, this._setWindowResizeListener(), this._setDprAndFireIfDiffers();
    }
    _setWindowResizeListener() {
      this._windowResizeListener.value = L(this._parentWindow, "resize", () => this._setDprAndFireIfDiffers());
    }
    _setDprAndFireIfDiffers() {
      this._parentWindow.devicePixelRatio !== this._currentDevicePixelRatio && this._onDprChange.fire(this._parentWindow.devicePixelRatio), this._updateDpr();
    }
    _updateDpr() {
      this._outerListener && (this._resolutionMediaMatchList?.removeListener(this._outerListener), this._currentDevicePixelRatio = this._parentWindow.devicePixelRatio, this._resolutionMediaMatchList = this._parentWindow.matchMedia(`screen and (resolution: ${this._parentWindow.devicePixelRatio}dppx)`), this._resolutionMediaMatchList.addListener(this._outerListener));
    }
    clearListener() {
      !this._resolutionMediaMatchList || !this._outerListener || (this._resolutionMediaMatchList.removeListener(this._outerListener), this._resolutionMediaMatchList = void 0, this._outerListener = void 0);
    }
  };
  var Qr = class extends D {
    constructor() {
      super();
      this.linkProviders = [];
      this._register(C(() => this.linkProviders.length = 0));
    }
    registerLinkProvider(e) {
      return this.linkProviders.push(e), { dispose: () => {
        let i = this.linkProviders.indexOf(e);
        i !== -1 && this.linkProviders.splice(i, 1);
      } };
    }
  };
  function Ci(s15, t, e) {
    let i = e.getBoundingClientRect(), r = s15.getComputedStyle(e), n = parseInt(r.getPropertyValue("padding-left")), o2 = parseInt(r.getPropertyValue("padding-top"));
    return [t.clientX - i.left - n, t.clientY - i.top - o2];
  }
  function Xo(s15, t, e, i, r, n, o2, l, a) {
    if (!n) return;
    let u = Ci(s15, t, e);
    if (u) return u[0] = Math.ceil((u[0] + (a ? o2 / 2 : 0)) / o2), u[1] = Math.ceil(u[1] / l), u[0] = Math.min(Math.max(u[0], 1), i + (a ? 1 : 0)), u[1] = Math.min(Math.max(u[1], 1), r), u;
  }
  var Xt = class {
    constructor(t, e) {
      this._renderService = t;
      this._charSizeService = e;
    }
    getCoords(t, e, i, r, n) {
      return Xo(window, t, e, i, r, this._charSizeService.hasValidSize, this._renderService.dimensions.css.cell.width, this._renderService.dimensions.css.cell.height, n);
    }
    getMouseReportCoords(t, e) {
      let i = Ci(window, t, e);
      if (this._charSizeService.hasValidSize) return i[0] = Math.min(Math.max(i[0], 0), this._renderService.dimensions.css.canvas.width - 1), i[1] = Math.min(Math.max(i[1], 0), this._renderService.dimensions.css.canvas.height - 1), { col: Math.floor(i[0] / this._renderService.dimensions.css.cell.width), row: Math.floor(i[1] / this._renderService.dimensions.css.cell.height), x: Math.floor(i[0]), y: Math.floor(i[1]) };
    }
  };
  Xt = M([S(0, ce), S(1, nt)], Xt);
  var en = class {
    constructor(t, e) {
      this._renderCallback = t;
      this._coreBrowserService = e;
      this._refreshCallbacks = [];
    }
    dispose() {
      this._animationFrame && (this._coreBrowserService.window.cancelAnimationFrame(this._animationFrame), this._animationFrame = void 0);
    }
    addRefreshCallback(t) {
      return this._refreshCallbacks.push(t), this._animationFrame || (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame(() => this._innerRefresh())), this._animationFrame;
    }
    refresh(t, e, i) {
      this._rowCount = i, t = t !== void 0 ? t : 0, e = e !== void 0 ? e : this._rowCount - 1, this._rowStart = this._rowStart !== void 0 ? Math.min(this._rowStart, t) : t, this._rowEnd = this._rowEnd !== void 0 ? Math.max(this._rowEnd, e) : e, !this._animationFrame && (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame(() => this._innerRefresh()));
    }
    _innerRefresh() {
      if (this._animationFrame = void 0, this._rowStart === void 0 || this._rowEnd === void 0 || this._rowCount === void 0) {
        this._runRefreshCallbacks();
        return;
      }
      let t = Math.max(this._rowStart, 0), e = Math.min(this._rowEnd, this._rowCount - 1);
      this._rowStart = void 0, this._rowEnd = void 0, this._renderCallback(t, e), this._runRefreshCallbacks();
    }
    _runRefreshCallbacks() {
      for (let t of this._refreshCallbacks) t(0);
      this._refreshCallbacks = [];
    }
  };
  var tn = {};
  Ll(tn, { getSafariVersion: () => Ha, isChromeOS: () => Ts, isFirefox: () => Ss, isIpad: () => Wa, isIphone: () => Ua, isLegacyEdge: () => Fa, isLinux: () => Bi, isMac: () => Zt, isNode: () => Mi, isSafari: () => Zo, isWindows: () => Es });
  var Mi = typeof process < "u" && "title" in process;
  var Pi = Mi ? "node" : navigator.userAgent;
  var Oi = Mi ? "node" : navigator.platform;
  var Ss = Pi.includes("Firefox");
  var Fa = Pi.includes("Edge");
  var Zo = /^((?!chrome|android).)*safari/i.test(Pi);
  function Ha() {
    if (!Zo) return 0;
    let s15 = Pi.match(/Version\/(\d+)/);
    return s15 === null || s15.length < 2 ? 0 : parseInt(s15[1]);
  }
  var Zt = ["Macintosh", "MacIntel", "MacPPC", "Mac68K"].includes(Oi);
  var Wa = Oi === "iPad";
  var Ua = Oi === "iPhone";
  var Es = ["Windows", "Win16", "Win32", "WinCE"].includes(Oi);
  var Bi = Oi.indexOf("Linux") >= 0;
  var Ts = /\bCrOS\b/.test(Pi);
  var rn = class {
    constructor() {
      this._tasks = [];
      this._i = 0;
    }
    enqueue(t) {
      this._tasks.push(t), this._start();
    }
    flush() {
      for (; this._i < this._tasks.length; ) this._tasks[this._i]() || this._i++;
      this.clear();
    }
    clear() {
      this._idleCallback && (this._cancelCallback(this._idleCallback), this._idleCallback = void 0), this._i = 0, this._tasks.length = 0;
    }
    _start() {
      this._idleCallback || (this._idleCallback = this._requestCallback(this._process.bind(this)));
    }
    _process(t) {
      this._idleCallback = void 0;
      let e = 0, i = 0, r = t.timeRemaining(), n = 0;
      for (; this._i < this._tasks.length; ) {
        if (e = performance.now(), this._tasks[this._i]() || this._i++, e = Math.max(1, performance.now() - e), i = Math.max(e, i), n = t.timeRemaining(), i * 1.5 > n) {
          r - e < -20 && console.warn(`task queue exceeded allotted deadline by ${Math.abs(Math.round(r - e))}ms`), this._start();
          return;
        }
        r = n;
      }
      this.clear();
    }
  };
  var Is = class extends rn {
    _requestCallback(t) {
      return setTimeout(() => t(this._createDeadline(16)));
    }
    _cancelCallback(t) {
      clearTimeout(t);
    }
    _createDeadline(t) {
      let e = performance.now() + t;
      return { timeRemaining: () => Math.max(0, e - performance.now()) };
    }
  };
  var ys = class extends rn {
    _requestCallback(t) {
      return requestIdleCallback(t);
    }
    _cancelCallback(t) {
      cancelIdleCallback(t);
    }
  };
  var Jt = !Mi && "requestIdleCallback" in window ? ys : Is;
  var nn = class {
    constructor() {
      this._queue = new Jt();
    }
    set(t) {
      this._queue.clear(), this._queue.enqueue(t);
    }
    flush() {
      this._queue.flush();
    }
  };
  var Qt = class extends D {
    constructor(e, i, r, n, o2, l, a, u, h2) {
      super();
      this._rowCount = e;
      this._optionsService = r;
      this._charSizeService = n;
      this._coreService = o2;
      this._coreBrowserService = u;
      this._renderer = this._register(new ye());
      this._pausedResizeTask = new nn();
      this._observerDisposable = this._register(new ye());
      this._isPaused = false;
      this._needsFullRefresh = false;
      this._isNextRenderRedrawOnly = true;
      this._needsSelectionRefresh = false;
      this._canvasWidth = 0;
      this._canvasHeight = 0;
      this._selectionState = { start: void 0, end: void 0, columnSelectMode: false };
      this._onDimensionsChange = this._register(new v2());
      this.onDimensionsChange = this._onDimensionsChange.event;
      this._onRenderedViewportChange = this._register(new v2());
      this.onRenderedViewportChange = this._onRenderedViewportChange.event;
      this._onRender = this._register(new v2());
      this.onRender = this._onRender.event;
      this._onRefreshRequest = this._register(new v2());
      this.onRefreshRequest = this._onRefreshRequest.event;
      this._renderDebouncer = new en((c, d) => this._renderRows(c, d), this._coreBrowserService), this._register(this._renderDebouncer), this._syncOutputHandler = new xs(this._coreBrowserService, this._coreService, () => this._fullRefresh()), this._register(C(() => this._syncOutputHandler.dispose())), this._register(this._coreBrowserService.onDprChange(() => this.handleDevicePixelRatioChange())), this._register(a.onResize(() => this._fullRefresh())), this._register(a.buffers.onBufferActivate(() => this._renderer.value?.clear())), this._register(this._optionsService.onOptionChange(() => this._handleOptionsChanged())), this._register(this._charSizeService.onCharSizeChange(() => this.handleCharSizeChanged())), this._register(l.onDecorationRegistered(() => this._fullRefresh())), this._register(l.onDecorationRemoved(() => this._fullRefresh())), this._register(this._optionsService.onMultipleOptionChange(["customGlyphs", "drawBoldTextInBrightColors", "letterSpacing", "lineHeight", "fontFamily", "fontSize", "fontWeight", "fontWeightBold", "minimumContrastRatio", "rescaleOverlappingGlyphs"], () => {
        this.clear(), this.handleResize(a.cols, a.rows), this._fullRefresh();
      })), this._register(this._optionsService.onMultipleOptionChange(["cursorBlink", "cursorStyle"], () => this.refreshRows(a.buffer.y, a.buffer.y, true))), this._register(h2.onChangeColors(() => this._fullRefresh())), this._registerIntersectionObserver(this._coreBrowserService.window, i), this._register(this._coreBrowserService.onWindowChange((c) => this._registerIntersectionObserver(c, i)));
    }
    get dimensions() {
      return this._renderer.value.dimensions;
    }
    _registerIntersectionObserver(e, i) {
      if ("IntersectionObserver" in e) {
        let r = new e.IntersectionObserver((n) => this._handleIntersectionChange(n[n.length - 1]), { threshold: 0 });
        r.observe(i), this._observerDisposable.value = C(() => r.disconnect());
      }
    }
    _handleIntersectionChange(e) {
      this._isPaused = e.isIntersecting === void 0 ? e.intersectionRatio === 0 : !e.isIntersecting, !this._isPaused && !this._charSizeService.hasValidSize && this._charSizeService.measure(), !this._isPaused && this._needsFullRefresh && (this._pausedResizeTask.flush(), this.refreshRows(0, this._rowCount - 1), this._needsFullRefresh = false);
    }
    refreshRows(e, i, r = false) {
      if (this._isPaused) {
        this._needsFullRefresh = true;
        return;
      }
      if (this._coreService.decPrivateModes.synchronizedOutput) {
        this._syncOutputHandler.bufferRows(e, i);
        return;
      }
      let n = this._syncOutputHandler.flush();
      n && (e = Math.min(e, n.start), i = Math.max(i, n.end)), r || (this._isNextRenderRedrawOnly = false), this._renderDebouncer.refresh(e, i, this._rowCount);
    }
    _renderRows(e, i) {
      if (this._renderer.value) {
        if (this._coreService.decPrivateModes.synchronizedOutput) {
          this._syncOutputHandler.bufferRows(e, i);
          return;
        }
        e = Math.min(e, this._rowCount - 1), i = Math.min(i, this._rowCount - 1), this._renderer.value.renderRows(e, i), this._needsSelectionRefresh && (this._renderer.value.handleSelectionChanged(this._selectionState.start, this._selectionState.end, this._selectionState.columnSelectMode), this._needsSelectionRefresh = false), this._isNextRenderRedrawOnly || this._onRenderedViewportChange.fire({ start: e, end: i }), this._onRender.fire({ start: e, end: i }), this._isNextRenderRedrawOnly = true;
      }
    }
    resize(e, i) {
      this._rowCount = i, this._fireOnCanvasResize();
    }
    _handleOptionsChanged() {
      this._renderer.value && (this.refreshRows(0, this._rowCount - 1), this._fireOnCanvasResize());
    }
    _fireOnCanvasResize() {
      this._renderer.value && (this._renderer.value.dimensions.css.canvas.width === this._canvasWidth && this._renderer.value.dimensions.css.canvas.height === this._canvasHeight || this._onDimensionsChange.fire(this._renderer.value.dimensions));
    }
    hasRenderer() {
      return !!this._renderer.value;
    }
    setRenderer(e) {
      this._renderer.value = e, this._renderer.value && (this._renderer.value.onRequestRedraw((i) => this.refreshRows(i.start, i.end, true)), this._needsSelectionRefresh = true, this._fullRefresh());
    }
    addRefreshCallback(e) {
      return this._renderDebouncer.addRefreshCallback(e);
    }
    _fullRefresh() {
      this._isPaused ? this._needsFullRefresh = true : this.refreshRows(0, this._rowCount - 1);
    }
    clearTextureAtlas() {
      this._renderer.value && (this._renderer.value.clearTextureAtlas?.(), this._fullRefresh());
    }
    handleDevicePixelRatioChange() {
      this._charSizeService.measure(), this._renderer.value && (this._renderer.value.handleDevicePixelRatioChange(), this.refreshRows(0, this._rowCount - 1));
    }
    handleResize(e, i) {
      this._renderer.value && (this._isPaused ? this._pausedResizeTask.set(() => this._renderer.value?.handleResize(e, i)) : this._renderer.value.handleResize(e, i), this._fullRefresh());
    }
    handleCharSizeChanged() {
      this._renderer.value?.handleCharSizeChanged();
    }
    handleBlur() {
      this._renderer.value?.handleBlur();
    }
    handleFocus() {
      this._renderer.value?.handleFocus();
    }
    handleSelectionChanged(e, i, r) {
      this._selectionState.start = e, this._selectionState.end = i, this._selectionState.columnSelectMode = r, this._renderer.value?.handleSelectionChanged(e, i, r);
    }
    handleCursorMove() {
      this._renderer.value?.handleCursorMove();
    }
    clear() {
      this._renderer.value?.clear();
    }
  };
  Qt = M([S(2, H), S(3, nt), S(4, ge), S(5, Be), S(6, F), S(7, ae), S(8, Re)], Qt);
  var xs = class {
    constructor(t, e, i) {
      this._coreBrowserService = t;
      this._coreService = e;
      this._onTimeout = i;
      this._start = 0;
      this._end = 0;
      this._isBuffering = false;
    }
    bufferRows(t, e) {
      this._isBuffering ? (this._start = Math.min(this._start, t), this._end = Math.max(this._end, e)) : (this._start = t, this._end = e, this._isBuffering = true), this._timeout === void 0 && (this._timeout = this._coreBrowserService.window.setTimeout(() => {
        this._timeout = void 0, this._coreService.decPrivateModes.synchronizedOutput = false, this._onTimeout();
      }, 1e3));
    }
    flush() {
      if (this._timeout !== void 0 && (this._coreBrowserService.window.clearTimeout(this._timeout), this._timeout = void 0), !this._isBuffering) return;
      let t = { start: this._start, end: this._end };
      return this._isBuffering = false, t;
    }
    dispose() {
      this._timeout !== void 0 && (this._coreBrowserService.window.clearTimeout(this._timeout), this._timeout = void 0);
    }
  };
  function Jo(s15, t, e, i) {
    let r = e.buffer.x, n = e.buffer.y;
    if (!e.buffer.hasScrollback) return Ga(r, n, s15, t, e, i) + sn(n, t, e, i) + $a(r, n, s15, t, e, i);
    let o2;
    if (n === t) return o2 = r > s15 ? "D" : "C", Fi(Math.abs(r - s15), Ni(o2, i));
    o2 = n > t ? "D" : "C";
    let l = Math.abs(n - t), a = za(n > t ? s15 : r, e) + (l - 1) * e.cols + 1 + Ka(n > t ? r : s15, e);
    return Fi(a, Ni(o2, i));
  }
  function Ka(s15, t) {
    return s15 - 1;
  }
  function za(s15, t) {
    return t.cols - s15;
  }
  function Ga(s15, t, e, i, r, n) {
    return sn(t, i, r, n).length === 0 ? "" : Fi(el2(s15, t, s15, t - gt(t, r), false, r).length, Ni("D", n));
  }
  function sn(s15, t, e, i) {
    let r = s15 - gt(s15, e), n = t - gt(t, e), o2 = Math.abs(r - n) - Va(s15, t, e);
    return Fi(o2, Ni(Qo(s15, t), i));
  }
  function $a(s15, t, e, i, r, n) {
    let o2;
    sn(t, i, r, n).length > 0 ? o2 = i - gt(i, r) : o2 = t;
    let l = i, a = qa(s15, t, e, i, r, n);
    return Fi(el2(s15, o2, e, l, a === "C", r).length, Ni(a, n));
  }
  function Va(s15, t, e) {
    let i = 0, r = s15 - gt(s15, e), n = t - gt(t, e);
    for (let o2 = 0; o2 < Math.abs(r - n); o2++) {
      let l = Qo(s15, t) === "A" ? -1 : 1;
      e.buffer.lines.get(r + l * o2)?.isWrapped && i++;
    }
    return i;
  }
  function gt(s15, t) {
    let e = 0, i = t.buffer.lines.get(s15), r = i?.isWrapped;
    for (; r && s15 >= 0 && s15 < t.rows; ) e++, i = t.buffer.lines.get(--s15), r = i?.isWrapped;
    return e;
  }
  function qa(s15, t, e, i, r, n) {
    let o2;
    return sn(e, i, r, n).length > 0 ? o2 = i - gt(i, r) : o2 = t, s15 < e && o2 <= i || s15 >= e && o2 < i ? "C" : "D";
  }
  function Qo(s15, t) {
    return s15 > t ? "A" : "B";
  }
  function el2(s15, t, e, i, r, n) {
    let o2 = s15, l = t, a = "";
    for (; (o2 !== e || l !== i) && l >= 0 && l < n.buffer.lines.length; ) o2 += r ? 1 : -1, r && o2 > n.cols - 1 ? (a += n.buffer.translateBufferLineToString(l, false, s15, o2), o2 = 0, s15 = 0, l++) : !r && o2 < 0 && (a += n.buffer.translateBufferLineToString(l, false, 0, s15 + 1), o2 = n.cols - 1, s15 = o2, l--);
    return a + n.buffer.translateBufferLineToString(l, false, s15, o2);
  }
  function Ni(s15, t) {
    let e = t ? "O" : "[";
    return b.ESC + e + s15;
  }
  function Fi(s15, t) {
    s15 = Math.floor(s15);
    let e = "";
    for (let i = 0; i < s15; i++) e += t;
    return e;
  }
  var on = class {
    constructor(t) {
      this._bufferService = t;
      this.isSelectAllActive = false;
      this.selectionStartLength = 0;
    }
    clearSelection() {
      this.selectionStart = void 0, this.selectionEnd = void 0, this.isSelectAllActive = false, this.selectionStartLength = 0;
    }
    get finalSelectionStart() {
      return this.isSelectAllActive ? [0, 0] : !this.selectionEnd || !this.selectionStart ? this.selectionStart : this.areSelectionValuesReversed() ? this.selectionEnd : this.selectionStart;
    }
    get finalSelectionEnd() {
      if (this.isSelectAllActive) return [this._bufferService.cols, this._bufferService.buffer.ybase + this._bufferService.rows - 1];
      if (this.selectionStart) {
        if (!this.selectionEnd || this.areSelectionValuesReversed()) {
          let t = this.selectionStart[0] + this.selectionStartLength;
          return t > this._bufferService.cols ? t % this._bufferService.cols === 0 ? [this._bufferService.cols, this.selectionStart[1] + Math.floor(t / this._bufferService.cols) - 1] : [t % this._bufferService.cols, this.selectionStart[1] + Math.floor(t / this._bufferService.cols)] : [t, this.selectionStart[1]];
        }
        if (this.selectionStartLength && this.selectionEnd[1] === this.selectionStart[1]) {
          let t = this.selectionStart[0] + this.selectionStartLength;
          return t > this._bufferService.cols ? [t % this._bufferService.cols, this.selectionStart[1] + Math.floor(t / this._bufferService.cols)] : [Math.max(t, this.selectionEnd[0]), this.selectionEnd[1]];
        }
        return this.selectionEnd;
      }
    }
    areSelectionValuesReversed() {
      let t = this.selectionStart, e = this.selectionEnd;
      return !t || !e ? false : t[1] > e[1] || t[1] === e[1] && t[0] > e[0];
    }
    handleTrim(t) {
      return this.selectionStart && (this.selectionStart[1] -= t), this.selectionEnd && (this.selectionEnd[1] -= t), this.selectionEnd && this.selectionEnd[1] < 0 ? (this.clearSelection(), true) : (this.selectionStart && this.selectionStart[1] < 0 && (this.selectionStart[1] = 0), false);
    }
  };
  function ws(s15, t) {
    if (s15.start.y > s15.end.y) throw new Error(`Buffer range end (${s15.end.x}, ${s15.end.y}) cannot be before start (${s15.start.x}, ${s15.start.y})`);
    return t * (s15.end.y - s15.start.y) + (s15.end.x - s15.start.x + 1);
  }
  var Ds = 50;
  var Ya = 15;
  var ja = 50;
  var Xa = 500;
  var Za = "\xA0";
  var Ja = new RegExp(Za, "g");
  var ei = class extends D {
    constructor(e, i, r, n, o2, l, a, u, h2) {
      super();
      this._element = e;
      this._screenElement = i;
      this._linkifier = r;
      this._bufferService = n;
      this._coreService = o2;
      this._mouseService = l;
      this._optionsService = a;
      this._renderService = u;
      this._coreBrowserService = h2;
      this._dragScrollAmount = 0;
      this._enabled = true;
      this._workCell = new q();
      this._mouseDownTimeStamp = 0;
      this._oldHasSelection = false;
      this._oldSelectionStart = void 0;
      this._oldSelectionEnd = void 0;
      this._onLinuxMouseSelection = this._register(new v2());
      this.onLinuxMouseSelection = this._onLinuxMouseSelection.event;
      this._onRedrawRequest = this._register(new v2());
      this.onRequestRedraw = this._onRedrawRequest.event;
      this._onSelectionChange = this._register(new v2());
      this.onSelectionChange = this._onSelectionChange.event;
      this._onRequestScrollLines = this._register(new v2());
      this.onRequestScrollLines = this._onRequestScrollLines.event;
      this._mouseMoveListener = (c) => this._handleMouseMove(c), this._mouseUpListener = (c) => this._handleMouseUp(c), this._coreService.onUserInput(() => {
        this.hasSelection && this.clearSelection();
      }), this._trimListener = this._bufferService.buffer.lines.onTrim((c) => this._handleTrim(c)), this._register(this._bufferService.buffers.onBufferActivate((c) => this._handleBufferActivate(c))), this.enable(), this._model = new on(this._bufferService), this._activeSelectionMode = 0, this._register(C(() => {
        this._removeMouseDownListeners();
      })), this._register(this._bufferService.onResize((c) => {
        c.rowsChanged && this.clearSelection();
      }));
    }
    reset() {
      this.clearSelection();
    }
    disable() {
      this.clearSelection(), this._enabled = false;
    }
    enable() {
      this._enabled = true;
    }
    get selectionStart() {
      return this._model.finalSelectionStart;
    }
    get selectionEnd() {
      return this._model.finalSelectionEnd;
    }
    get hasSelection() {
      let e = this._model.finalSelectionStart, i = this._model.finalSelectionEnd;
      return !e || !i ? false : e[0] !== i[0] || e[1] !== i[1];
    }
    get selectionText() {
      let e = this._model.finalSelectionStart, i = this._model.finalSelectionEnd;
      if (!e || !i) return "";
      let r = this._bufferService.buffer, n = [];
      if (this._activeSelectionMode === 3) {
        if (e[0] === i[0]) return "";
        let l = e[0] < i[0] ? e[0] : i[0], a = e[0] < i[0] ? i[0] : e[0];
        for (let u = e[1]; u <= i[1]; u++) {
          let h2 = r.translateBufferLineToString(u, true, l, a);
          n.push(h2);
        }
      } else {
        let l = e[1] === i[1] ? i[0] : void 0;
        n.push(r.translateBufferLineToString(e[1], true, e[0], l));
        for (let a = e[1] + 1; a <= i[1] - 1; a++) {
          let u = r.lines.get(a), h2 = r.translateBufferLineToString(a, true);
          u?.isWrapped ? n[n.length - 1] += h2 : n.push(h2);
        }
        if (e[1] !== i[1]) {
          let a = r.lines.get(i[1]), u = r.translateBufferLineToString(i[1], true, 0, i[0]);
          a && a.isWrapped ? n[n.length - 1] += u : n.push(u);
        }
      }
      return n.map((l) => l.replace(Ja, " ")).join(Es ? `\r
` : `
`);
    }
    clearSelection() {
      this._model.clearSelection(), this._removeMouseDownListeners(), this.refresh(), this._onSelectionChange.fire();
    }
    refresh(e) {
      this._refreshAnimationFrame || (this._refreshAnimationFrame = this._coreBrowserService.window.requestAnimationFrame(() => this._refresh())), Bi && e && this.selectionText.length && this._onLinuxMouseSelection.fire(this.selectionText);
    }
    _refresh() {
      this._refreshAnimationFrame = void 0, this._onRedrawRequest.fire({ start: this._model.finalSelectionStart, end: this._model.finalSelectionEnd, columnSelectMode: this._activeSelectionMode === 3 });
    }
    _isClickInSelection(e) {
      let i = this._getMouseBufferCoords(e), r = this._model.finalSelectionStart, n = this._model.finalSelectionEnd;
      return !r || !n || !i ? false : this._areCoordsInSelection(i, r, n);
    }
    isCellInSelection(e, i) {
      let r = this._model.finalSelectionStart, n = this._model.finalSelectionEnd;
      return !r || !n ? false : this._areCoordsInSelection([e, i], r, n);
    }
    _areCoordsInSelection(e, i, r) {
      return e[1] > i[1] && e[1] < r[1] || i[1] === r[1] && e[1] === i[1] && e[0] >= i[0] && e[0] < r[0] || i[1] < r[1] && e[1] === r[1] && e[0] < r[0] || i[1] < r[1] && e[1] === i[1] && e[0] >= i[0];
    }
    _selectWordAtCursor(e, i) {
      let r = this._linkifier.currentLink?.link?.range;
      if (r) return this._model.selectionStart = [r.start.x - 1, r.start.y - 1], this._model.selectionStartLength = ws(r, this._bufferService.cols), this._model.selectionEnd = void 0, true;
      let n = this._getMouseBufferCoords(e);
      return n ? (this._selectWordAt(n, i), this._model.selectionEnd = void 0, true) : false;
    }
    selectAll() {
      this._model.isSelectAllActive = true, this.refresh(), this._onSelectionChange.fire();
    }
    selectLines(e, i) {
      this._model.clearSelection(), e = Math.max(e, 0), i = Math.min(i, this._bufferService.buffer.lines.length - 1), this._model.selectionStart = [0, e], this._model.selectionEnd = [this._bufferService.cols, i], this.refresh(), this._onSelectionChange.fire();
    }
    _handleTrim(e) {
      this._model.handleTrim(e) && this.refresh();
    }
    _getMouseBufferCoords(e) {
      let i = this._mouseService.getCoords(e, this._screenElement, this._bufferService.cols, this._bufferService.rows, true);
      if (i) return i[0]--, i[1]--, i[1] += this._bufferService.buffer.ydisp, i;
    }
    _getMouseEventScrollAmount(e) {
      let i = Ci(this._coreBrowserService.window, e, this._screenElement)[1], r = this._renderService.dimensions.css.canvas.height;
      return i >= 0 && i <= r ? 0 : (i > r && (i -= r), i = Math.min(Math.max(i, -Ds), Ds), i /= Ds, i / Math.abs(i) + Math.round(i * (Ya - 1)));
    }
    shouldForceSelection(e) {
      return Zt ? e.altKey && this._optionsService.rawOptions.macOptionClickForcesSelection : e.shiftKey;
    }
    handleMouseDown(e) {
      if (this._mouseDownTimeStamp = e.timeStamp, !(e.button === 2 && this.hasSelection) && e.button === 0) {
        if (!this._enabled) {
          if (!this.shouldForceSelection(e)) return;
          e.stopPropagation();
        }
        e.preventDefault(), this._dragScrollAmount = 0, this._enabled && e.shiftKey ? this._handleIncrementalClick(e) : e.detail === 1 ? this._handleSingleClick(e) : e.detail === 2 ? this._handleDoubleClick(e) : e.detail === 3 && this._handleTripleClick(e), this._addMouseDownListeners(), this.refresh(true);
      }
    }
    _addMouseDownListeners() {
      this._screenElement.ownerDocument && (this._screenElement.ownerDocument.addEventListener("mousemove", this._mouseMoveListener), this._screenElement.ownerDocument.addEventListener("mouseup", this._mouseUpListener)), this._dragScrollIntervalTimer = this._coreBrowserService.window.setInterval(() => this._dragScroll(), ja);
    }
    _removeMouseDownListeners() {
      this._screenElement.ownerDocument && (this._screenElement.ownerDocument.removeEventListener("mousemove", this._mouseMoveListener), this._screenElement.ownerDocument.removeEventListener("mouseup", this._mouseUpListener)), this._coreBrowserService.window.clearInterval(this._dragScrollIntervalTimer), this._dragScrollIntervalTimer = void 0;
    }
    _handleIncrementalClick(e) {
      this._model.selectionStart && (this._model.selectionEnd = this._getMouseBufferCoords(e));
    }
    _handleSingleClick(e) {
      if (this._model.selectionStartLength = 0, this._model.isSelectAllActive = false, this._activeSelectionMode = this.shouldColumnSelect(e) ? 3 : 0, this._model.selectionStart = this._getMouseBufferCoords(e), !this._model.selectionStart) return;
      this._model.selectionEnd = void 0;
      let i = this._bufferService.buffer.lines.get(this._model.selectionStart[1]);
      i && i.length !== this._model.selectionStart[0] && i.hasWidth(this._model.selectionStart[0]) === 0 && this._model.selectionStart[0]++;
    }
    _handleDoubleClick(e) {
      this._selectWordAtCursor(e, true) && (this._activeSelectionMode = 1);
    }
    _handleTripleClick(e) {
      let i = this._getMouseBufferCoords(e);
      i && (this._activeSelectionMode = 2, this._selectLineAt(i[1]));
    }
    shouldColumnSelect(e) {
      return e.altKey && !(Zt && this._optionsService.rawOptions.macOptionClickForcesSelection);
    }
    _handleMouseMove(e) {
      if (e.stopImmediatePropagation(), !this._model.selectionStart) return;
      let i = this._model.selectionEnd ? [this._model.selectionEnd[0], this._model.selectionEnd[1]] : null;
      if (this._model.selectionEnd = this._getMouseBufferCoords(e), !this._model.selectionEnd) {
        this.refresh(true);
        return;
      }
      this._activeSelectionMode === 2 ? this._model.selectionEnd[1] < this._model.selectionStart[1] ? this._model.selectionEnd[0] = 0 : this._model.selectionEnd[0] = this._bufferService.cols : this._activeSelectionMode === 1 && this._selectToWordAt(this._model.selectionEnd), this._dragScrollAmount = this._getMouseEventScrollAmount(e), this._activeSelectionMode !== 3 && (this._dragScrollAmount > 0 ? this._model.selectionEnd[0] = this._bufferService.cols : this._dragScrollAmount < 0 && (this._model.selectionEnd[0] = 0));
      let r = this._bufferService.buffer;
      if (this._model.selectionEnd[1] < r.lines.length) {
        let n = r.lines.get(this._model.selectionEnd[1]);
        n && n.hasWidth(this._model.selectionEnd[0]) === 0 && this._model.selectionEnd[0] < this._bufferService.cols && this._model.selectionEnd[0]++;
      }
      (!i || i[0] !== this._model.selectionEnd[0] || i[1] !== this._model.selectionEnd[1]) && this.refresh(true);
    }
    _dragScroll() {
      if (!(!this._model.selectionEnd || !this._model.selectionStart) && this._dragScrollAmount) {
        this._onRequestScrollLines.fire({ amount: this._dragScrollAmount, suppressScrollEvent: false });
        let e = this._bufferService.buffer;
        this._dragScrollAmount > 0 ? (this._activeSelectionMode !== 3 && (this._model.selectionEnd[0] = this._bufferService.cols), this._model.selectionEnd[1] = Math.min(e.ydisp + this._bufferService.rows, e.lines.length - 1)) : (this._activeSelectionMode !== 3 && (this._model.selectionEnd[0] = 0), this._model.selectionEnd[1] = e.ydisp), this.refresh();
      }
    }
    _handleMouseUp(e) {
      let i = e.timeStamp - this._mouseDownTimeStamp;
      if (this._removeMouseDownListeners(), this.selectionText.length <= 1 && i < Xa && e.altKey && this._optionsService.rawOptions.altClickMovesCursor) {
        if (this._bufferService.buffer.ybase === this._bufferService.buffer.ydisp) {
          let r = this._mouseService.getCoords(e, this._element, this._bufferService.cols, this._bufferService.rows, false);
          if (r && r[0] !== void 0 && r[1] !== void 0) {
            let n = Jo(r[0] - 1, r[1] - 1, this._bufferService, this._coreService.decPrivateModes.applicationCursorKeys);
            this._coreService.triggerDataEvent(n, true);
          }
        }
      } else this._fireEventIfSelectionChanged();
    }
    _fireEventIfSelectionChanged() {
      let e = this._model.finalSelectionStart, i = this._model.finalSelectionEnd, r = !!e && !!i && (e[0] !== i[0] || e[1] !== i[1]);
      if (!r) {
        this._oldHasSelection && this._fireOnSelectionChange(e, i, r);
        return;
      }
      !e || !i || (!this._oldSelectionStart || !this._oldSelectionEnd || e[0] !== this._oldSelectionStart[0] || e[1] !== this._oldSelectionStart[1] || i[0] !== this._oldSelectionEnd[0] || i[1] !== this._oldSelectionEnd[1]) && this._fireOnSelectionChange(e, i, r);
    }
    _fireOnSelectionChange(e, i, r) {
      this._oldSelectionStart = e, this._oldSelectionEnd = i, this._oldHasSelection = r, this._onSelectionChange.fire();
    }
    _handleBufferActivate(e) {
      this.clearSelection(), this._trimListener.dispose(), this._trimListener = e.activeBuffer.lines.onTrim((i) => this._handleTrim(i));
    }
    _convertViewportColToCharacterIndex(e, i) {
      let r = i;
      for (let n = 0; i >= n; n++) {
        let o2 = e.loadCell(n, this._workCell).getChars().length;
        this._workCell.getWidth() === 0 ? r-- : o2 > 1 && i !== n && (r += o2 - 1);
      }
      return r;
    }
    setSelection(e, i, r) {
      this._model.clearSelection(), this._removeMouseDownListeners(), this._model.selectionStart = [e, i], this._model.selectionStartLength = r, this.refresh(), this._fireEventIfSelectionChanged();
    }
    rightClickSelect(e) {
      this._isClickInSelection(e) || (this._selectWordAtCursor(e, false) && this.refresh(true), this._fireEventIfSelectionChanged());
    }
    _getWordAt(e, i, r = true, n = true) {
      if (e[0] >= this._bufferService.cols) return;
      let o2 = this._bufferService.buffer, l = o2.lines.get(e[1]);
      if (!l) return;
      let a = o2.translateBufferLineToString(e[1], false), u = this._convertViewportColToCharacterIndex(l, e[0]), h2 = u, c = e[0] - u, d = 0, _2 = 0, p = 0, m = 0;
      if (a.charAt(u) === " ") {
        for (; u > 0 && a.charAt(u - 1) === " "; ) u--;
        for (; h2 < a.length && a.charAt(h2 + 1) === " "; ) h2++;
      } else {
        let R = e[0], O = e[0];
        l.getWidth(R) === 0 && (d++, R--), l.getWidth(O) === 2 && (_2++, O++);
        let I = l.getString(O).length;
        for (I > 1 && (m += I - 1, h2 += I - 1); R > 0 && u > 0 && !this._isCharWordSeparator(l.loadCell(R - 1, this._workCell)); ) {
          l.loadCell(R - 1, this._workCell);
          let k = this._workCell.getChars().length;
          this._workCell.getWidth() === 0 ? (d++, R--) : k > 1 && (p += k - 1, u -= k - 1), u--, R--;
        }
        for (; O < l.length && h2 + 1 < a.length && !this._isCharWordSeparator(l.loadCell(O + 1, this._workCell)); ) {
          l.loadCell(O + 1, this._workCell);
          let k = this._workCell.getChars().length;
          this._workCell.getWidth() === 2 ? (_2++, O++) : k > 1 && (m += k - 1, h2 += k - 1), h2++, O++;
        }
      }
      h2++;
      let f = u + c - d + p, A = Math.min(this._bufferService.cols, h2 - u + d + _2 - p - m);
      if (!(!i && a.slice(u, h2).trim() === "")) {
        if (r && f === 0 && l.getCodePoint(0) !== 32) {
          let R = o2.lines.get(e[1] - 1);
          if (R && l.isWrapped && R.getCodePoint(this._bufferService.cols - 1) !== 32) {
            let O = this._getWordAt([this._bufferService.cols - 1, e[1] - 1], false, true, false);
            if (O) {
              let I = this._bufferService.cols - O.start;
              f -= I, A += I;
            }
          }
        }
        if (n && f + A === this._bufferService.cols && l.getCodePoint(this._bufferService.cols - 1) !== 32) {
          let R = o2.lines.get(e[1] + 1);
          if (R?.isWrapped && R.getCodePoint(0) !== 32) {
            let O = this._getWordAt([0, e[1] + 1], false, false, true);
            O && (A += O.length);
          }
        }
        return { start: f, length: A };
      }
    }
    _selectWordAt(e, i) {
      let r = this._getWordAt(e, i);
      if (r) {
        for (; r.start < 0; ) r.start += this._bufferService.cols, e[1]--;
        this._model.selectionStart = [r.start, e[1]], this._model.selectionStartLength = r.length;
      }
    }
    _selectToWordAt(e) {
      let i = this._getWordAt(e, true);
      if (i) {
        let r = e[1];
        for (; i.start < 0; ) i.start += this._bufferService.cols, r--;
        if (!this._model.areSelectionValuesReversed()) for (; i.start + i.length > this._bufferService.cols; ) i.length -= this._bufferService.cols, r++;
        this._model.selectionEnd = [this._model.areSelectionValuesReversed() ? i.start : i.start + i.length, r];
      }
    }
    _isCharWordSeparator(e) {
      return e.getWidth() === 0 ? false : this._optionsService.rawOptions.wordSeparator.indexOf(e.getChars()) >= 0;
    }
    _selectLineAt(e) {
      let i = this._bufferService.buffer.getWrappedRangeForLine(e), r = { start: { x: 0, y: i.first }, end: { x: this._bufferService.cols - 1, y: i.last } };
      this._model.selectionStart = [0, i.first], this._model.selectionEnd = void 0, this._model.selectionStartLength = ws(r, this._bufferService.cols);
    }
  };
  ei = M([S(3, F), S(4, ge), S(5, Dt), S(6, H), S(7, ce), S(8, ae)], ei);
  var Hi = class {
    constructor() {
      this._data = {};
    }
    set(t, e, i) {
      this._data[t] || (this._data[t] = {}), this._data[t][e] = i;
    }
    get(t, e) {
      return this._data[t] ? this._data[t][e] : void 0;
    }
    clear() {
      this._data = {};
    }
  };
  var Wi = class {
    constructor() {
      this._color = new Hi();
      this._css = new Hi();
    }
    setCss(t, e, i) {
      this._css.set(t, e, i);
    }
    getCss(t, e) {
      return this._css.get(t, e);
    }
    setColor(t, e, i) {
      this._color.set(t, e, i);
    }
    getColor(t, e) {
      return this._color.get(t, e);
    }
    clear() {
      this._color.clear(), this._css.clear();
    }
  };
  var re = Object.freeze((() => {
    let s15 = [z.toColor("#2e3436"), z.toColor("#cc0000"), z.toColor("#4e9a06"), z.toColor("#c4a000"), z.toColor("#3465a4"), z.toColor("#75507b"), z.toColor("#06989a"), z.toColor("#d3d7cf"), z.toColor("#555753"), z.toColor("#ef2929"), z.toColor("#8ae234"), z.toColor("#fce94f"), z.toColor("#729fcf"), z.toColor("#ad7fa8"), z.toColor("#34e2e2"), z.toColor("#eeeeec")], t = [0, 95, 135, 175, 215, 255];
    for (let e = 0; e < 216; e++) {
      let i = t[e / 36 % 6 | 0], r = t[e / 6 % 6 | 0], n = t[e % 6];
      s15.push({ css: j.toCss(i, r, n), rgba: j.toRgba(i, r, n) });
    }
    for (let e = 0; e < 24; e++) {
      let i = 8 + e * 10;
      s15.push({ css: j.toCss(i, i, i), rgba: j.toRgba(i, i, i) });
    }
    return s15;
  })());
  var St = z.toColor("#ffffff");
  var Ki = z.toColor("#000000");
  var tl = z.toColor("#ffffff");
  var il = Ki;
  var Ui = { css: "rgba(255, 255, 255, 0.3)", rgba: 4294967117 };
  var Qa = St;
  var ti = class extends D {
    constructor(e) {
      super();
      this._optionsService = e;
      this._contrastCache = new Wi();
      this._halfContrastCache = new Wi();
      this._onChangeColors = this._register(new v2());
      this.onChangeColors = this._onChangeColors.event;
      this._colors = { foreground: St, background: Ki, cursor: tl, cursorAccent: il, selectionForeground: void 0, selectionBackgroundTransparent: Ui, selectionBackgroundOpaque: U.blend(Ki, Ui), selectionInactiveBackgroundTransparent: Ui, selectionInactiveBackgroundOpaque: U.blend(Ki, Ui), scrollbarSliderBackground: U.opacity(St, 0.2), scrollbarSliderHoverBackground: U.opacity(St, 0.4), scrollbarSliderActiveBackground: U.opacity(St, 0.5), overviewRulerBorder: St, ansi: re.slice(), contrastCache: this._contrastCache, halfContrastCache: this._halfContrastCache }, this._updateRestoreColors(), this._setTheme(this._optionsService.rawOptions.theme), this._register(this._optionsService.onSpecificOptionChange("minimumContrastRatio", () => this._contrastCache.clear())), this._register(this._optionsService.onSpecificOptionChange("theme", () => this._setTheme(this._optionsService.rawOptions.theme)));
    }
    get colors() {
      return this._colors;
    }
    _setTheme(e = {}) {
      let i = this._colors;
      if (i.foreground = K(e.foreground, St), i.background = K(e.background, Ki), i.cursor = U.blend(i.background, K(e.cursor, tl)), i.cursorAccent = U.blend(i.background, K(e.cursorAccent, il)), i.selectionBackgroundTransparent = K(e.selectionBackground, Ui), i.selectionBackgroundOpaque = U.blend(i.background, i.selectionBackgroundTransparent), i.selectionInactiveBackgroundTransparent = K(e.selectionInactiveBackground, i.selectionBackgroundTransparent), i.selectionInactiveBackgroundOpaque = U.blend(i.background, i.selectionInactiveBackgroundTransparent), i.selectionForeground = e.selectionForeground ? K(e.selectionForeground, ps) : void 0, i.selectionForeground === ps && (i.selectionForeground = void 0), U.isOpaque(i.selectionBackgroundTransparent) && (i.selectionBackgroundTransparent = U.opacity(i.selectionBackgroundTransparent, 0.3)), U.isOpaque(i.selectionInactiveBackgroundTransparent) && (i.selectionInactiveBackgroundTransparent = U.opacity(i.selectionInactiveBackgroundTransparent, 0.3)), i.scrollbarSliderBackground = K(e.scrollbarSliderBackground, U.opacity(i.foreground, 0.2)), i.scrollbarSliderHoverBackground = K(e.scrollbarSliderHoverBackground, U.opacity(i.foreground, 0.4)), i.scrollbarSliderActiveBackground = K(e.scrollbarSliderActiveBackground, U.opacity(i.foreground, 0.5)), i.overviewRulerBorder = K(e.overviewRulerBorder, Qa), i.ansi = re.slice(), i.ansi[0] = K(e.black, re[0]), i.ansi[1] = K(e.red, re[1]), i.ansi[2] = K(e.green, re[2]), i.ansi[3] = K(e.yellow, re[3]), i.ansi[4] = K(e.blue, re[4]), i.ansi[5] = K(e.magenta, re[5]), i.ansi[6] = K(e.cyan, re[6]), i.ansi[7] = K(e.white, re[7]), i.ansi[8] = K(e.brightBlack, re[8]), i.ansi[9] = K(e.brightRed, re[9]), i.ansi[10] = K(e.brightGreen, re[10]), i.ansi[11] = K(e.brightYellow, re[11]), i.ansi[12] = K(e.brightBlue, re[12]), i.ansi[13] = K(e.brightMagenta, re[13]), i.ansi[14] = K(e.brightCyan, re[14]), i.ansi[15] = K(e.brightWhite, re[15]), e.extendedAnsi) {
        let r = Math.min(i.ansi.length - 16, e.extendedAnsi.length);
        for (let n = 0; n < r; n++) i.ansi[n + 16] = K(e.extendedAnsi[n], re[n + 16]);
      }
      this._contrastCache.clear(), this._halfContrastCache.clear(), this._updateRestoreColors(), this._onChangeColors.fire(this.colors);
    }
    restoreColor(e) {
      this._restoreColor(e), this._onChangeColors.fire(this.colors);
    }
    _restoreColor(e) {
      if (e === void 0) {
        for (let i = 0; i < this._restoreColors.ansi.length; ++i) this._colors.ansi[i] = this._restoreColors.ansi[i];
        return;
      }
      switch (e) {
        case 256:
          this._colors.foreground = this._restoreColors.foreground;
          break;
        case 257:
          this._colors.background = this._restoreColors.background;
          break;
        case 258:
          this._colors.cursor = this._restoreColors.cursor;
          break;
        default:
          this._colors.ansi[e] = this._restoreColors.ansi[e];
      }
    }
    modifyColors(e) {
      e(this._colors), this._onChangeColors.fire(this.colors);
    }
    _updateRestoreColors() {
      this._restoreColors = { foreground: this._colors.foreground, background: this._colors.background, cursor: this._colors.cursor, ansi: this._colors.ansi.slice() };
    }
  };
  ti = M([S(0, H)], ti);
  function K(s15, t) {
    if (s15 !== void 0) try {
      return z.toColor(s15);
    } catch {
    }
    return t;
  }
  var Rs = class {
    constructor(...t) {
      this._entries = /* @__PURE__ */ new Map();
      for (let [e, i] of t) this.set(e, i);
    }
    set(t, e) {
      let i = this._entries.get(t);
      return this._entries.set(t, e), i;
    }
    forEach(t) {
      for (let [e, i] of this._entries.entries()) t(e, i);
    }
    has(t) {
      return this._entries.has(t);
    }
    get(t) {
      return this._entries.get(t);
    }
  };
  var ln = class {
    constructor() {
      this._services = new Rs();
      this._services.set(xt, this);
    }
    setService(t, e) {
      this._services.set(t, e);
    }
    getService(t) {
      return this._services.get(t);
    }
    createInstance(t, ...e) {
      let i = Xs(t).sort((o2, l) => o2.index - l.index), r = [];
      for (let o2 of i) {
        let l = this._services.get(o2.id);
        if (!l) throw new Error(`[createInstance] ${t.name} depends on UNKNOWN service ${o2.id._id}.`);
        r.push(l);
      }
      let n = i.length > 0 ? i[0].index : e.length;
      if (e.length !== n) throw new Error(`[createInstance] First service dependency of ${t.name} at position ${n + 1} conflicts with ${e.length} static arguments`);
      return new t(...e, ...r);
    }
  };
  var ec = { trace: 0, debug: 1, info: 2, warn: 3, error: 4, off: 5 };
  var tc = "xterm.js: ";
  var ii = class extends D {
    constructor(e) {
      super();
      this._optionsService = e;
      this._logLevel = 5;
      this._updateLogLevel(), this._register(this._optionsService.onSpecificOptionChange("logLevel", () => this._updateLogLevel())), ic = this;
    }
    get logLevel() {
      return this._logLevel;
    }
    _updateLogLevel() {
      this._logLevel = ec[this._optionsService.rawOptions.logLevel];
    }
    _evalLazyOptionalParams(e) {
      for (let i = 0; i < e.length; i++) typeof e[i] == "function" && (e[i] = e[i]());
    }
    _log(e, i, r) {
      this._evalLazyOptionalParams(r), e.call(console, (this._optionsService.options.logger ? "" : tc) + i, ...r);
    }
    trace(e, ...i) {
      this._logLevel <= 0 && this._log(this._optionsService.options.logger?.trace.bind(this._optionsService.options.logger) ?? console.log, e, i);
    }
    debug(e, ...i) {
      this._logLevel <= 1 && this._log(this._optionsService.options.logger?.debug.bind(this._optionsService.options.logger) ?? console.log, e, i);
    }
    info(e, ...i) {
      this._logLevel <= 2 && this._log(this._optionsService.options.logger?.info.bind(this._optionsService.options.logger) ?? console.info, e, i);
    }
    warn(e, ...i) {
      this._logLevel <= 3 && this._log(this._optionsService.options.logger?.warn.bind(this._optionsService.options.logger) ?? console.warn, e, i);
    }
    error(e, ...i) {
      this._logLevel <= 4 && this._log(this._optionsService.options.logger?.error.bind(this._optionsService.options.logger) ?? console.error, e, i);
    }
  };
  ii = M([S(0, H)], ii);
  var ic;
  var zi = class extends D {
    constructor(e) {
      super();
      this._maxLength = e;
      this.onDeleteEmitter = this._register(new v2());
      this.onDelete = this.onDeleteEmitter.event;
      this.onInsertEmitter = this._register(new v2());
      this.onInsert = this.onInsertEmitter.event;
      this.onTrimEmitter = this._register(new v2());
      this.onTrim = this.onTrimEmitter.event;
      this._array = new Array(this._maxLength), this._startIndex = 0, this._length = 0;
    }
    get maxLength() {
      return this._maxLength;
    }
    set maxLength(e) {
      if (this._maxLength === e) return;
      let i = new Array(e);
      for (let r = 0; r < Math.min(e, this.length); r++) i[r] = this._array[this._getCyclicIndex(r)];
      this._array = i, this._maxLength = e, this._startIndex = 0;
    }
    get length() {
      return this._length;
    }
    set length(e) {
      if (e > this._length) for (let i = this._length; i < e; i++) this._array[i] = void 0;
      this._length = e;
    }
    get(e) {
      return this._array[this._getCyclicIndex(e)];
    }
    set(e, i) {
      this._array[this._getCyclicIndex(e)] = i;
    }
    push(e) {
      this._array[this._getCyclicIndex(this._length)] = e, this._length === this._maxLength ? (this._startIndex = ++this._startIndex % this._maxLength, this.onTrimEmitter.fire(1)) : this._length++;
    }
    recycle() {
      if (this._length !== this._maxLength) throw new Error("Can only recycle when the buffer is full");
      return this._startIndex = ++this._startIndex % this._maxLength, this.onTrimEmitter.fire(1), this._array[this._getCyclicIndex(this._length - 1)];
    }
    get isFull() {
      return this._length === this._maxLength;
    }
    pop() {
      return this._array[this._getCyclicIndex(this._length-- - 1)];
    }
    splice(e, i, ...r) {
      if (i) {
        for (let n = e; n < this._length - i; n++) this._array[this._getCyclicIndex(n)] = this._array[this._getCyclicIndex(n + i)];
        this._length -= i, this.onDeleteEmitter.fire({ index: e, amount: i });
      }
      for (let n = this._length - 1; n >= e; n--) this._array[this._getCyclicIndex(n + r.length)] = this._array[this._getCyclicIndex(n)];
      for (let n = 0; n < r.length; n++) this._array[this._getCyclicIndex(e + n)] = r[n];
      if (r.length && this.onInsertEmitter.fire({ index: e, amount: r.length }), this._length + r.length > this._maxLength) {
        let n = this._length + r.length - this._maxLength;
        this._startIndex += n, this._length = this._maxLength, this.onTrimEmitter.fire(n);
      } else this._length += r.length;
    }
    trimStart(e) {
      e > this._length && (e = this._length), this._startIndex += e, this._length -= e, this.onTrimEmitter.fire(e);
    }
    shiftElements(e, i, r) {
      if (!(i <= 0)) {
        if (e < 0 || e >= this._length) throw new Error("start argument out of range");
        if (e + r < 0) throw new Error("Cannot shift elements in list beyond index 0");
        if (r > 0) {
          for (let o2 = i - 1; o2 >= 0; o2--) this.set(e + o2 + r, this.get(e + o2));
          let n = e + i + r - this._length;
          if (n > 0) for (this._length += n; this._length > this._maxLength; ) this._length--, this._startIndex++, this.onTrimEmitter.fire(1);
        } else for (let n = 0; n < i; n++) this.set(e + n + r, this.get(e + n));
      }
    }
    _getCyclicIndex(e) {
      return (this._startIndex + e) % this._maxLength;
    }
  };
  var B = 3;
  var X = Object.freeze(new De());
  var an = 0;
  var Ls = 2;
  var Ze = class s12 {
    constructor(t, e, i = false) {
      this.isWrapped = i;
      this._combined = {};
      this._extendedAttrs = {};
      this._data = new Uint32Array(t * B);
      let r = e || q.fromCharData([0, ir, 1, 0]);
      for (let n = 0; n < t; ++n) this.setCell(n, r);
      this.length = t;
    }
    get(t) {
      let e = this._data[t * B + 0], i = e & 2097151;
      return [this._data[t * B + 1], e & 2097152 ? this._combined[t] : i ? Ce(i) : "", e >> 22, e & 2097152 ? this._combined[t].charCodeAt(this._combined[t].length - 1) : i];
    }
    set(t, e) {
      this._data[t * B + 1] = e[0], e[1].length > 1 ? (this._combined[t] = e[1], this._data[t * B + 0] = t | 2097152 | e[2] << 22) : this._data[t * B + 0] = e[1].charCodeAt(0) | e[2] << 22;
    }
    getWidth(t) {
      return this._data[t * B + 0] >> 22;
    }
    hasWidth(t) {
      return this._data[t * B + 0] & 12582912;
    }
    getFg(t) {
      return this._data[t * B + 1];
    }
    getBg(t) {
      return this._data[t * B + 2];
    }
    hasContent(t) {
      return this._data[t * B + 0] & 4194303;
    }
    getCodePoint(t) {
      let e = this._data[t * B + 0];
      return e & 2097152 ? this._combined[t].charCodeAt(this._combined[t].length - 1) : e & 2097151;
    }
    isCombined(t) {
      return this._data[t * B + 0] & 2097152;
    }
    getString(t) {
      let e = this._data[t * B + 0];
      return e & 2097152 ? this._combined[t] : e & 2097151 ? Ce(e & 2097151) : "";
    }
    isProtected(t) {
      return this._data[t * B + 2] & 536870912;
    }
    loadCell(t, e) {
      return an = t * B, e.content = this._data[an + 0], e.fg = this._data[an + 1], e.bg = this._data[an + 2], e.content & 2097152 && (e.combinedData = this._combined[t]), e.bg & 268435456 && (e.extended = this._extendedAttrs[t]), e;
    }
    setCell(t, e) {
      e.content & 2097152 && (this._combined[t] = e.combinedData), e.bg & 268435456 && (this._extendedAttrs[t] = e.extended), this._data[t * B + 0] = e.content, this._data[t * B + 1] = e.fg, this._data[t * B + 2] = e.bg;
    }
    setCellFromCodepoint(t, e, i, r) {
      r.bg & 268435456 && (this._extendedAttrs[t] = r.extended), this._data[t * B + 0] = e | i << 22, this._data[t * B + 1] = r.fg, this._data[t * B + 2] = r.bg;
    }
    addCodepointToCell(t, e, i) {
      let r = this._data[t * B + 0];
      r & 2097152 ? this._combined[t] += Ce(e) : r & 2097151 ? (this._combined[t] = Ce(r & 2097151) + Ce(e), r &= -2097152, r |= 2097152) : r = e | 1 << 22, i && (r &= -12582913, r |= i << 22), this._data[t * B + 0] = r;
    }
    insertCells(t, e, i) {
      if (t %= this.length, t && this.getWidth(t - 1) === 2 && this.setCellFromCodepoint(t - 1, 0, 1, i), e < this.length - t) {
        let r = new q();
        for (let n = this.length - t - e - 1; n >= 0; --n) this.setCell(t + e + n, this.loadCell(t + n, r));
        for (let n = 0; n < e; ++n) this.setCell(t + n, i);
      } else for (let r = t; r < this.length; ++r) this.setCell(r, i);
      this.getWidth(this.length - 1) === 2 && this.setCellFromCodepoint(this.length - 1, 0, 1, i);
    }
    deleteCells(t, e, i) {
      if (t %= this.length, e < this.length - t) {
        let r = new q();
        for (let n = 0; n < this.length - t - e; ++n) this.setCell(t + n, this.loadCell(t + e + n, r));
        for (let n = this.length - e; n < this.length; ++n) this.setCell(n, i);
      } else for (let r = t; r < this.length; ++r) this.setCell(r, i);
      t && this.getWidth(t - 1) === 2 && this.setCellFromCodepoint(t - 1, 0, 1, i), this.getWidth(t) === 0 && !this.hasContent(t) && this.setCellFromCodepoint(t, 0, 1, i);
    }
    replaceCells(t, e, i, r = false) {
      if (r) {
        for (t && this.getWidth(t - 1) === 2 && !this.isProtected(t - 1) && this.setCellFromCodepoint(t - 1, 0, 1, i), e < this.length && this.getWidth(e - 1) === 2 && !this.isProtected(e) && this.setCellFromCodepoint(e, 0, 1, i); t < e && t < this.length; ) this.isProtected(t) || this.setCell(t, i), t++;
        return;
      }
      for (t && this.getWidth(t - 1) === 2 && this.setCellFromCodepoint(t - 1, 0, 1, i), e < this.length && this.getWidth(e - 1) === 2 && this.setCellFromCodepoint(e, 0, 1, i); t < e && t < this.length; ) this.setCell(t++, i);
    }
    resize(t, e) {
      if (t === this.length) return this._data.length * 4 * Ls < this._data.buffer.byteLength;
      let i = t * B;
      if (t > this.length) {
        if (this._data.buffer.byteLength >= i * 4) this._data = new Uint32Array(this._data.buffer, 0, i);
        else {
          let r = new Uint32Array(i);
          r.set(this._data), this._data = r;
        }
        for (let r = this.length; r < t; ++r) this.setCell(r, e);
      } else {
        this._data = this._data.subarray(0, i);
        let r = Object.keys(this._combined);
        for (let o2 = 0; o2 < r.length; o2++) {
          let l = parseInt(r[o2], 10);
          l >= t && delete this._combined[l];
        }
        let n = Object.keys(this._extendedAttrs);
        for (let o2 = 0; o2 < n.length; o2++) {
          let l = parseInt(n[o2], 10);
          l >= t && delete this._extendedAttrs[l];
        }
      }
      return this.length = t, i * 4 * Ls < this._data.buffer.byteLength;
    }
    cleanupMemory() {
      if (this._data.length * 4 * Ls < this._data.buffer.byteLength) {
        let t = new Uint32Array(this._data.length);
        return t.set(this._data), this._data = t, 1;
      }
      return 0;
    }
    fill(t, e = false) {
      if (e) {
        for (let i = 0; i < this.length; ++i) this.isProtected(i) || this.setCell(i, t);
        return;
      }
      this._combined = {}, this._extendedAttrs = {};
      for (let i = 0; i < this.length; ++i) this.setCell(i, t);
    }
    copyFrom(t) {
      this.length !== t.length ? this._data = new Uint32Array(t._data) : this._data.set(t._data), this.length = t.length, this._combined = {};
      for (let e in t._combined) this._combined[e] = t._combined[e];
      this._extendedAttrs = {};
      for (let e in t._extendedAttrs) this._extendedAttrs[e] = t._extendedAttrs[e];
      this.isWrapped = t.isWrapped;
    }
    clone() {
      let t = new s12(0);
      t._data = new Uint32Array(this._data), t.length = this.length;
      for (let e in this._combined) t._combined[e] = this._combined[e];
      for (let e in this._extendedAttrs) t._extendedAttrs[e] = this._extendedAttrs[e];
      return t.isWrapped = this.isWrapped, t;
    }
    getTrimmedLength() {
      for (let t = this.length - 1; t >= 0; --t) if (this._data[t * B + 0] & 4194303) return t + (this._data[t * B + 0] >> 22);
      return 0;
    }
    getNoBgTrimmedLength() {
      for (let t = this.length - 1; t >= 0; --t) if (this._data[t * B + 0] & 4194303 || this._data[t * B + 2] & 50331648) return t + (this._data[t * B + 0] >> 22);
      return 0;
    }
    copyCellsFrom(t, e, i, r, n) {
      let o2 = t._data;
      if (n) for (let a = r - 1; a >= 0; a--) {
        for (let u = 0; u < B; u++) this._data[(i + a) * B + u] = o2[(e + a) * B + u];
        o2[(e + a) * B + 2] & 268435456 && (this._extendedAttrs[i + a] = t._extendedAttrs[e + a]);
      }
      else for (let a = 0; a < r; a++) {
        for (let u = 0; u < B; u++) this._data[(i + a) * B + u] = o2[(e + a) * B + u];
        o2[(e + a) * B + 2] & 268435456 && (this._extendedAttrs[i + a] = t._extendedAttrs[e + a]);
      }
      let l = Object.keys(t._combined);
      for (let a = 0; a < l.length; a++) {
        let u = parseInt(l[a], 10);
        u >= e && (this._combined[u - e + i] = t._combined[u]);
      }
    }
    translateToString(t, e, i, r) {
      e = e ?? 0, i = i ?? this.length, t && (i = Math.min(i, this.getTrimmedLength())), r && (r.length = 0);
      let n = "";
      for (; e < i; ) {
        let o2 = this._data[e * B + 0], l = o2 & 2097151, a = o2 & 2097152 ? this._combined[e] : l ? Ce(l) : we;
        if (n += a, r) for (let u = 0; u < a.length; ++u) r.push(e);
        e += o2 >> 22 || 1;
      }
      return r && r.push(e), n;
    }
  };
  function sl(s15, t, e, i, r, n) {
    let o2 = [];
    for (let l = 0; l < s15.length - 1; l++) {
      let a = l, u = s15.get(++a);
      if (!u.isWrapped) continue;
      let h2 = [s15.get(l)];
      for (; a < s15.length && u.isWrapped; ) h2.push(u), u = s15.get(++a);
      if (!n && i >= l && i < a) {
        l += h2.length - 1;
        continue;
      }
      let c = 0, d = ri(h2, c, t), _2 = 1, p = 0;
      for (; _2 < h2.length; ) {
        let f = ri(h2, _2, t), A = f - p, R = e - d, O = Math.min(A, R);
        h2[c].copyCellsFrom(h2[_2], p, d, O, false), d += O, d === e && (c++, d = 0), p += O, p === f && (_2++, p = 0), d === 0 && c !== 0 && h2[c - 1].getWidth(e - 1) === 2 && (h2[c].copyCellsFrom(h2[c - 1], e - 1, d++, 1, false), h2[c - 1].setCell(e - 1, r));
      }
      h2[c].replaceCells(d, e, r);
      let m = 0;
      for (let f = h2.length - 1; f > 0 && (f > c || h2[f].getTrimmedLength() === 0); f--) m++;
      m > 0 && (o2.push(l + h2.length - m), o2.push(m)), l += h2.length - 1;
    }
    return o2;
  }
  function ol(s15, t) {
    let e = [], i = 0, r = t[i], n = 0;
    for (let o2 = 0; o2 < s15.length; o2++) if (r === o2) {
      let l = t[++i];
      s15.onDeleteEmitter.fire({ index: o2 - n, amount: l }), o2 += l - 1, n += l, r = t[++i];
    } else e.push(o2);
    return { layout: e, countRemoved: n };
  }
  function ll(s15, t) {
    let e = [];
    for (let i = 0; i < t.length; i++) e.push(s15.get(t[i]));
    for (let i = 0; i < e.length; i++) s15.set(i, e[i]);
    s15.length = t.length;
  }
  function al(s15, t, e) {
    let i = [], r = s15.map((a, u) => ri(s15, u, t)).reduce((a, u) => a + u), n = 0, o2 = 0, l = 0;
    for (; l < r; ) {
      if (r - l < e) {
        i.push(r - l);
        break;
      }
      n += e;
      let a = ri(s15, o2, t);
      n > a && (n -= a, o2++);
      let u = s15[o2].getWidth(n - 1) === 2;
      u && n--;
      let h2 = u ? e - 1 : e;
      i.push(h2), l += h2;
    }
    return i;
  }
  function ri(s15, t, e) {
    if (t === s15.length - 1) return s15[t].getTrimmedLength();
    let i = !s15[t].hasContent(e - 1) && s15[t].getWidth(e - 1) === 1, r = s15[t + 1].getWidth(0) === 2;
    return i && r ? e - 1 : e;
  }
  var un = class un2 {
    constructor(t) {
      this.line = t;
      this.isDisposed = false;
      this._disposables = [];
      this._id = un2._nextId++;
      this._onDispose = this.register(new v2());
      this.onDispose = this._onDispose.event;
    }
    get id() {
      return this._id;
    }
    dispose() {
      this.isDisposed || (this.isDisposed = true, this.line = -1, this._onDispose.fire(), Ne(this._disposables), this._disposables.length = 0);
    }
    register(t) {
      return this._disposables.push(t), t;
    }
  };
  un._nextId = 1;
  var cn = un;
  var ne = {};
  var Je = ne.B;
  ne[0] = { "`": "\u25C6", a: "\u2592", b: "\u2409", c: "\u240C", d: "\u240D", e: "\u240A", f: "\xB0", g: "\xB1", h: "\u2424", i: "\u240B", j: "\u2518", k: "\u2510", l: "\u250C", m: "\u2514", n: "\u253C", o: "\u23BA", p: "\u23BB", q: "\u2500", r: "\u23BC", s: "\u23BD", t: "\u251C", u: "\u2524", v: "\u2534", w: "\u252C", x: "\u2502", y: "\u2264", z: "\u2265", "{": "\u03C0", "|": "\u2260", "}": "\xA3", "~": "\xB7" };
  ne.A = { "#": "\xA3" };
  ne.B = void 0;
  ne[4] = { "#": "\xA3", "@": "\xBE", "[": "ij", "\\": "\xBD", "]": "|", "{": "\xA8", "|": "f", "}": "\xBC", "~": "\xB4" };
  ne.C = ne[5] = { "[": "\xC4", "\\": "\xD6", "]": "\xC5", "^": "\xDC", "`": "\xE9", "{": "\xE4", "|": "\xF6", "}": "\xE5", "~": "\xFC" };
  ne.R = { "#": "\xA3", "@": "\xE0", "[": "\xB0", "\\": "\xE7", "]": "\xA7", "{": "\xE9", "|": "\xF9", "}": "\xE8", "~": "\xA8" };
  ne.Q = { "@": "\xE0", "[": "\xE2", "\\": "\xE7", "]": "\xEA", "^": "\xEE", "`": "\xF4", "{": "\xE9", "|": "\xF9", "}": "\xE8", "~": "\xFB" };
  ne.K = { "@": "\xA7", "[": "\xC4", "\\": "\xD6", "]": "\xDC", "{": "\xE4", "|": "\xF6", "}": "\xFC", "~": "\xDF" };
  ne.Y = { "#": "\xA3", "@": "\xA7", "[": "\xB0", "\\": "\xE7", "]": "\xE9", "`": "\xF9", "{": "\xE0", "|": "\xF2", "}": "\xE8", "~": "\xEC" };
  ne.E = ne[6] = { "@": "\xC4", "[": "\xC6", "\\": "\xD8", "]": "\xC5", "^": "\xDC", "`": "\xE4", "{": "\xE6", "|": "\xF8", "}": "\xE5", "~": "\xFC" };
  ne.Z = { "#": "\xA3", "@": "\xA7", "[": "\xA1", "\\": "\xD1", "]": "\xBF", "{": "\xB0", "|": "\xF1", "}": "\xE7" };
  ne.H = ne[7] = { "@": "\xC9", "[": "\xC4", "\\": "\xD6", "]": "\xC5", "^": "\xDC", "`": "\xE9", "{": "\xE4", "|": "\xF6", "}": "\xE5", "~": "\xFC" };
  ne["="] = { "#": "\xF9", "@": "\xE0", "[": "\xE9", "\\": "\xE7", "]": "\xEA", "^": "\xEE", _: "\xE8", "`": "\xF4", "{": "\xE4", "|": "\xF6", "}": "\xFC", "~": "\xFB" };
  var cl = 4294967295;
  var $i = class {
    constructor(t, e, i) {
      this._hasScrollback = t;
      this._optionsService = e;
      this._bufferService = i;
      this.ydisp = 0;
      this.ybase = 0;
      this.y = 0;
      this.x = 0;
      this.tabs = {};
      this.savedY = 0;
      this.savedX = 0;
      this.savedCurAttrData = X.clone();
      this.savedCharset = Je;
      this.markers = [];
      this._nullCell = q.fromCharData([0, ir, 1, 0]);
      this._whitespaceCell = q.fromCharData([0, we, 1, 32]);
      this._isClearing = false;
      this._memoryCleanupQueue = new Jt();
      this._memoryCleanupPosition = 0;
      this._cols = this._bufferService.cols, this._rows = this._bufferService.rows, this.lines = new zi(this._getCorrectBufferLength(this._rows)), this.scrollTop = 0, this.scrollBottom = this._rows - 1, this.setupTabStops();
    }
    getNullCell(t) {
      return t ? (this._nullCell.fg = t.fg, this._nullCell.bg = t.bg, this._nullCell.extended = t.extended) : (this._nullCell.fg = 0, this._nullCell.bg = 0, this._nullCell.extended = new rt()), this._nullCell;
    }
    getWhitespaceCell(t) {
      return t ? (this._whitespaceCell.fg = t.fg, this._whitespaceCell.bg = t.bg, this._whitespaceCell.extended = t.extended) : (this._whitespaceCell.fg = 0, this._whitespaceCell.bg = 0, this._whitespaceCell.extended = new rt()), this._whitespaceCell;
    }
    getBlankLine(t, e) {
      return new Ze(this._bufferService.cols, this.getNullCell(t), e);
    }
    get hasScrollback() {
      return this._hasScrollback && this.lines.maxLength > this._rows;
    }
    get isCursorInViewport() {
      let e = this.ybase + this.y - this.ydisp;
      return e >= 0 && e < this._rows;
    }
    _getCorrectBufferLength(t) {
      if (!this._hasScrollback) return t;
      let e = t + this._optionsService.rawOptions.scrollback;
      return e > cl ? cl : e;
    }
    fillViewportRows(t) {
      if (this.lines.length === 0) {
        t === void 0 && (t = X);
        let e = this._rows;
        for (; e--; ) this.lines.push(this.getBlankLine(t));
      }
    }
    clear() {
      this.ydisp = 0, this.ybase = 0, this.y = 0, this.x = 0, this.lines = new zi(this._getCorrectBufferLength(this._rows)), this.scrollTop = 0, this.scrollBottom = this._rows - 1, this.setupTabStops();
    }
    resize(t, e) {
      let i = this.getNullCell(X), r = 0, n = this._getCorrectBufferLength(e);
      if (n > this.lines.maxLength && (this.lines.maxLength = n), this.lines.length > 0) {
        if (this._cols < t) for (let l = 0; l < this.lines.length; l++) r += +this.lines.get(l).resize(t, i);
        let o2 = 0;
        if (this._rows < e) for (let l = this._rows; l < e; l++) this.lines.length < e + this.ybase && (this._optionsService.rawOptions.windowsMode || this._optionsService.rawOptions.windowsPty.backend !== void 0 || this._optionsService.rawOptions.windowsPty.buildNumber !== void 0 ? this.lines.push(new Ze(t, i)) : this.ybase > 0 && this.lines.length <= this.ybase + this.y + o2 + 1 ? (this.ybase--, o2++, this.ydisp > 0 && this.ydisp--) : this.lines.push(new Ze(t, i)));
        else for (let l = this._rows; l > e; l--) this.lines.length > e + this.ybase && (this.lines.length > this.ybase + this.y + 1 ? this.lines.pop() : (this.ybase++, this.ydisp++));
        if (n < this.lines.maxLength) {
          let l = this.lines.length - n;
          l > 0 && (this.lines.trimStart(l), this.ybase = Math.max(this.ybase - l, 0), this.ydisp = Math.max(this.ydisp - l, 0), this.savedY = Math.max(this.savedY - l, 0)), this.lines.maxLength = n;
        }
        this.x = Math.min(this.x, t - 1), this.y = Math.min(this.y, e - 1), o2 && (this.y += o2), this.savedX = Math.min(this.savedX, t - 1), this.scrollTop = 0;
      }
      if (this.scrollBottom = e - 1, this._isReflowEnabled && (this._reflow(t, e), this._cols > t)) for (let o2 = 0; o2 < this.lines.length; o2++) r += +this.lines.get(o2).resize(t, i);
      this._cols = t, this._rows = e, this._memoryCleanupQueue.clear(), r > 0.1 * this.lines.length && (this._memoryCleanupPosition = 0, this._memoryCleanupQueue.enqueue(() => this._batchedMemoryCleanup()));
    }
    _batchedMemoryCleanup() {
      let t = true;
      this._memoryCleanupPosition >= this.lines.length && (this._memoryCleanupPosition = 0, t = false);
      let e = 0;
      for (; this._memoryCleanupPosition < this.lines.length; ) if (e += this.lines.get(this._memoryCleanupPosition++).cleanupMemory(), e > 100) return true;
      return t;
    }
    get _isReflowEnabled() {
      let t = this._optionsService.rawOptions.windowsPty;
      return t && t.buildNumber ? this._hasScrollback && t.backend === "conpty" && t.buildNumber >= 21376 : this._hasScrollback && !this._optionsService.rawOptions.windowsMode;
    }
    _reflow(t, e) {
      this._cols !== t && (t > this._cols ? this._reflowLarger(t, e) : this._reflowSmaller(t, e));
    }
    _reflowLarger(t, e) {
      let i = this._optionsService.rawOptions.reflowCursorLine, r = sl(this.lines, this._cols, t, this.ybase + this.y, this.getNullCell(X), i);
      if (r.length > 0) {
        let n = ol(this.lines, r);
        ll(this.lines, n.layout), this._reflowLargerAdjustViewport(t, e, n.countRemoved);
      }
    }
    _reflowLargerAdjustViewport(t, e, i) {
      let r = this.getNullCell(X), n = i;
      for (; n-- > 0; ) this.ybase === 0 ? (this.y > 0 && this.y--, this.lines.length < e && this.lines.push(new Ze(t, r))) : (this.ydisp === this.ybase && this.ydisp--, this.ybase--);
      this.savedY = Math.max(this.savedY - i, 0);
    }
    _reflowSmaller(t, e) {
      let i = this._optionsService.rawOptions.reflowCursorLine, r = this.getNullCell(X), n = [], o2 = 0;
      for (let l = this.lines.length - 1; l >= 0; l--) {
        let a = this.lines.get(l);
        if (!a || !a.isWrapped && a.getTrimmedLength() <= t) continue;
        let u = [a];
        for (; a.isWrapped && l > 0; ) a = this.lines.get(--l), u.unshift(a);
        if (!i) {
          let I = this.ybase + this.y;
          if (I >= l && I < l + u.length) continue;
        }
        let h2 = u[u.length - 1].getTrimmedLength(), c = al(u, this._cols, t), d = c.length - u.length, _2;
        this.ybase === 0 && this.y !== this.lines.length - 1 ? _2 = Math.max(0, this.y - this.lines.maxLength + d) : _2 = Math.max(0, this.lines.length - this.lines.maxLength + d);
        let p = [];
        for (let I = 0; I < d; I++) {
          let k = this.getBlankLine(X, true);
          p.push(k);
        }
        p.length > 0 && (n.push({ start: l + u.length + o2, newLines: p }), o2 += p.length), u.push(...p);
        let m = c.length - 1, f = c[m];
        f === 0 && (m--, f = c[m]);
        let A = u.length - d - 1, R = h2;
        for (; A >= 0; ) {
          let I = Math.min(R, f);
          if (u[m] === void 0) break;
          if (u[m].copyCellsFrom(u[A], R - I, f - I, I, true), f -= I, f === 0 && (m--, f = c[m]), R -= I, R === 0) {
            A--;
            let k = Math.max(A, 0);
            R = ri(u, k, this._cols);
          }
        }
        for (let I = 0; I < u.length; I++) c[I] < t && u[I].setCell(c[I], r);
        let O = d - _2;
        for (; O-- > 0; ) this.ybase === 0 ? this.y < e - 1 ? (this.y++, this.lines.pop()) : (this.ybase++, this.ydisp++) : this.ybase < Math.min(this.lines.maxLength, this.lines.length + o2) - e && (this.ybase === this.ydisp && this.ydisp++, this.ybase++);
        this.savedY = Math.min(this.savedY + d, this.ybase + e - 1);
      }
      if (n.length > 0) {
        let l = [], a = [];
        for (let f = 0; f < this.lines.length; f++) a.push(this.lines.get(f));
        let u = this.lines.length, h2 = u - 1, c = 0, d = n[c];
        this.lines.length = Math.min(this.lines.maxLength, this.lines.length + o2);
        let _2 = 0;
        for (let f = Math.min(this.lines.maxLength - 1, u + o2 - 1); f >= 0; f--) if (d && d.start > h2 + _2) {
          for (let A = d.newLines.length - 1; A >= 0; A--) this.lines.set(f--, d.newLines[A]);
          f++, l.push({ index: h2 + 1, amount: d.newLines.length }), _2 += d.newLines.length, d = n[++c];
        } else this.lines.set(f, a[h2--]);
        let p = 0;
        for (let f = l.length - 1; f >= 0; f--) l[f].index += p, this.lines.onInsertEmitter.fire(l[f]), p += l[f].amount;
        let m = Math.max(0, u + o2 - this.lines.maxLength);
        m > 0 && this.lines.onTrimEmitter.fire(m);
      }
    }
    translateBufferLineToString(t, e, i = 0, r) {
      let n = this.lines.get(t);
      return n ? n.translateToString(e, i, r) : "";
    }
    getWrappedRangeForLine(t) {
      let e = t, i = t;
      for (; e > 0 && this.lines.get(e).isWrapped; ) e--;
      for (; i + 1 < this.lines.length && this.lines.get(i + 1).isWrapped; ) i++;
      return { first: e, last: i };
    }
    setupTabStops(t) {
      for (t != null ? this.tabs[t] || (t = this.prevStop(t)) : (this.tabs = {}, t = 0); t < this._cols; t += this._optionsService.rawOptions.tabStopWidth) this.tabs[t] = true;
    }
    prevStop(t) {
      for (t == null && (t = this.x); !this.tabs[--t] && t > 0; ) ;
      return t >= this._cols ? this._cols - 1 : t < 0 ? 0 : t;
    }
    nextStop(t) {
      for (t == null && (t = this.x); !this.tabs[++t] && t < this._cols; ) ;
      return t >= this._cols ? this._cols - 1 : t < 0 ? 0 : t;
    }
    clearMarkers(t) {
      this._isClearing = true;
      for (let e = 0; e < this.markers.length; e++) this.markers[e].line === t && (this.markers[e].dispose(), this.markers.splice(e--, 1));
      this._isClearing = false;
    }
    clearAllMarkers() {
      this._isClearing = true;
      for (let t = 0; t < this.markers.length; t++) this.markers[t].dispose();
      this.markers.length = 0, this._isClearing = false;
    }
    addMarker(t) {
      let e = new cn(t);
      return this.markers.push(e), e.register(this.lines.onTrim((i) => {
        e.line -= i, e.line < 0 && e.dispose();
      })), e.register(this.lines.onInsert((i) => {
        e.line >= i.index && (e.line += i.amount);
      })), e.register(this.lines.onDelete((i) => {
        e.line >= i.index && e.line < i.index + i.amount && e.dispose(), e.line > i.index && (e.line -= i.amount);
      })), e.register(e.onDispose(() => this._removeMarker(e))), e;
    }
    _removeMarker(t) {
      this._isClearing || this.markers.splice(this.markers.indexOf(t), 1);
    }
  };
  var hn = class extends D {
    constructor(e, i) {
      super();
      this._optionsService = e;
      this._bufferService = i;
      this._onBufferActivate = this._register(new v2());
      this.onBufferActivate = this._onBufferActivate.event;
      this.reset(), this._register(this._optionsService.onSpecificOptionChange("scrollback", () => this.resize(this._bufferService.cols, this._bufferService.rows))), this._register(this._optionsService.onSpecificOptionChange("tabStopWidth", () => this.setupTabStops()));
    }
    reset() {
      this._normal = new $i(true, this._optionsService, this._bufferService), this._normal.fillViewportRows(), this._alt = new $i(false, this._optionsService, this._bufferService), this._activeBuffer = this._normal, this._onBufferActivate.fire({ activeBuffer: this._normal, inactiveBuffer: this._alt }), this.setupTabStops();
    }
    get alt() {
      return this._alt;
    }
    get active() {
      return this._activeBuffer;
    }
    get normal() {
      return this._normal;
    }
    activateNormalBuffer() {
      this._activeBuffer !== this._normal && (this._normal.x = this._alt.x, this._normal.y = this._alt.y, this._alt.clearAllMarkers(), this._alt.clear(), this._activeBuffer = this._normal, this._onBufferActivate.fire({ activeBuffer: this._normal, inactiveBuffer: this._alt }));
    }
    activateAltBuffer(e) {
      this._activeBuffer !== this._alt && (this._alt.fillViewportRows(e), this._alt.x = this._normal.x, this._alt.y = this._normal.y, this._activeBuffer = this._alt, this._onBufferActivate.fire({ activeBuffer: this._alt, inactiveBuffer: this._normal }));
    }
    resize(e, i) {
      this._normal.resize(e, i), this._alt.resize(e, i), this.setupTabStops(e);
    }
    setupTabStops(e) {
      this._normal.setupTabStops(e), this._alt.setupTabStops(e);
    }
  };
  var ks = 2;
  var Cs = 1;
  var ni = class extends D {
    constructor(e) {
      super();
      this.isUserScrolling = false;
      this._onResize = this._register(new v2());
      this.onResize = this._onResize.event;
      this._onScroll = this._register(new v2());
      this.onScroll = this._onScroll.event;
      this.cols = Math.max(e.rawOptions.cols || 0, ks), this.rows = Math.max(e.rawOptions.rows || 0, Cs), this.buffers = this._register(new hn(e, this)), this._register(this.buffers.onBufferActivate((i) => {
        this._onScroll.fire(i.activeBuffer.ydisp);
      }));
    }
    get buffer() {
      return this.buffers.active;
    }
    resize(e, i) {
      let r = this.cols !== e, n = this.rows !== i;
      this.cols = e, this.rows = i, this.buffers.resize(e, i), this._onResize.fire({ cols: e, rows: i, colsChanged: r, rowsChanged: n });
    }
    reset() {
      this.buffers.reset(), this.isUserScrolling = false;
    }
    scroll(e, i = false) {
      let r = this.buffer, n;
      n = this._cachedBlankLine, (!n || n.length !== this.cols || n.getFg(0) !== e.fg || n.getBg(0) !== e.bg) && (n = r.getBlankLine(e, i), this._cachedBlankLine = n), n.isWrapped = i;
      let o2 = r.ybase + r.scrollTop, l = r.ybase + r.scrollBottom;
      if (r.scrollTop === 0) {
        let a = r.lines.isFull;
        l === r.lines.length - 1 ? a ? r.lines.recycle().copyFrom(n) : r.lines.push(n.clone()) : r.lines.splice(l + 1, 0, n.clone()), a ? this.isUserScrolling && (r.ydisp = Math.max(r.ydisp - 1, 0)) : (r.ybase++, this.isUserScrolling || r.ydisp++);
      } else {
        let a = l - o2 + 1;
        r.lines.shiftElements(o2 + 1, a - 1, -1), r.lines.set(l, n.clone());
      }
      this.isUserScrolling || (r.ydisp = r.ybase), this._onScroll.fire(r.ydisp);
    }
    scrollLines(e, i) {
      let r = this.buffer;
      if (e < 0) {
        if (r.ydisp === 0) return;
        this.isUserScrolling = true;
      } else e + r.ydisp >= r.ybase && (this.isUserScrolling = false);
      let n = r.ydisp;
      r.ydisp = Math.max(Math.min(r.ydisp + e, r.ybase), 0), n !== r.ydisp && (i || this._onScroll.fire(r.ydisp));
    }
  };
  ni = M([S(0, H)], ni);
  var si = { cols: 80, rows: 24, cursorBlink: false, cursorStyle: "block", cursorWidth: 1, cursorInactiveStyle: "outline", customGlyphs: true, drawBoldTextInBrightColors: true, documentOverride: null, fastScrollModifier: "alt", fastScrollSensitivity: 5, fontFamily: "monospace", fontSize: 15, fontWeight: "normal", fontWeightBold: "bold", ignoreBracketedPasteMode: false, lineHeight: 1, letterSpacing: 0, linkHandler: null, logLevel: "info", logger: null, scrollback: 1e3, scrollOnEraseInDisplay: false, scrollOnUserInput: true, scrollSensitivity: 1, screenReaderMode: false, smoothScrollDuration: 0, macOptionIsMeta: false, macOptionClickForcesSelection: false, minimumContrastRatio: 1, disableStdin: false, allowProposedApi: false, allowTransparency: false, tabStopWidth: 8, theme: {}, reflowCursorLine: false, rescaleOverlappingGlyphs: false, rightClickSelectsWord: Zt, windowOptions: {}, windowsMode: false, windowsPty: {}, wordSeparator: " ()[]{}',\"`", altClickMovesCursor: true, convertEol: false, termName: "xterm", cancelEvents: false, overviewRuler: {} };
  var nc = ["normal", "bold", "100", "200", "300", "400", "500", "600", "700", "800", "900"];
  var dn = class extends D {
    constructor(e) {
      super();
      this._onOptionChange = this._register(new v2());
      this.onOptionChange = this._onOptionChange.event;
      let i = { ...si };
      for (let r in e) if (r in i) try {
        let n = e[r];
        i[r] = this._sanitizeAndValidateOption(r, n);
      } catch (n) {
        console.error(n);
      }
      this.rawOptions = i, this.options = { ...i }, this._setupOptions(), this._register(C(() => {
        this.rawOptions.linkHandler = null, this.rawOptions.documentOverride = null;
      }));
    }
    onSpecificOptionChange(e, i) {
      return this.onOptionChange((r) => {
        r === e && i(this.rawOptions[e]);
      });
    }
    onMultipleOptionChange(e, i) {
      return this.onOptionChange((r) => {
        e.indexOf(r) !== -1 && i();
      });
    }
    _setupOptions() {
      let e = (r) => {
        if (!(r in si)) throw new Error(`No option with key "${r}"`);
        return this.rawOptions[r];
      }, i = (r, n) => {
        if (!(r in si)) throw new Error(`No option with key "${r}"`);
        n = this._sanitizeAndValidateOption(r, n), this.rawOptions[r] !== n && (this.rawOptions[r] = n, this._onOptionChange.fire(r));
      };
      for (let r in this.rawOptions) {
        let n = { get: e.bind(this, r), set: i.bind(this, r) };
        Object.defineProperty(this.options, r, n);
      }
    }
    _sanitizeAndValidateOption(e, i) {
      switch (e) {
        case "cursorStyle":
          if (i || (i = si[e]), !sc(i)) throw new Error(`"${i}" is not a valid value for ${e}`);
          break;
        case "wordSeparator":
          i || (i = si[e]);
          break;
        case "fontWeight":
        case "fontWeightBold":
          if (typeof i == "number" && 1 <= i && i <= 1e3) break;
          i = nc.includes(i) ? i : si[e];
          break;
        case "cursorWidth":
          i = Math.floor(i);
        case "lineHeight":
        case "tabStopWidth":
          if (i < 1) throw new Error(`${e} cannot be less than 1, value: ${i}`);
          break;
        case "minimumContrastRatio":
          i = Math.max(1, Math.min(21, Math.round(i * 10) / 10));
          break;
        case "scrollback":
          if (i = Math.min(i, 4294967295), i < 0) throw new Error(`${e} cannot be less than 0, value: ${i}`);
          break;
        case "fastScrollSensitivity":
        case "scrollSensitivity":
          if (i <= 0) throw new Error(`${e} cannot be less than or equal to 0, value: ${i}`);
          break;
        case "rows":
        case "cols":
          if (!i && i !== 0) throw new Error(`${e} must be numeric, value: ${i}`);
          break;
        case "windowsPty":
          i = i ?? {};
          break;
      }
      return i;
    }
  };
  function sc(s15) {
    return s15 === "block" || s15 === "underline" || s15 === "bar";
  }
  function oi(s15, t = 5) {
    if (typeof s15 != "object") return s15;
    let e = Array.isArray(s15) ? [] : {};
    for (let i in s15) e[i] = t <= 1 ? s15[i] : s15[i] && oi(s15[i], t - 1);
    return e;
  }
  var ul = Object.freeze({ insertMode: false });
  var hl = Object.freeze({ applicationCursorKeys: false, applicationKeypad: false, bracketedPasteMode: false, cursorBlink: void 0, cursorStyle: void 0, origin: false, reverseWraparound: false, sendFocus: false, synchronizedOutput: false, wraparound: true });
  var li = class extends D {
    constructor(e, i, r) {
      super();
      this._bufferService = e;
      this._logService = i;
      this._optionsService = r;
      this.isCursorInitialized = false;
      this.isCursorHidden = false;
      this._onData = this._register(new v2());
      this.onData = this._onData.event;
      this._onUserInput = this._register(new v2());
      this.onUserInput = this._onUserInput.event;
      this._onBinary = this._register(new v2());
      this.onBinary = this._onBinary.event;
      this._onRequestScrollToBottom = this._register(new v2());
      this.onRequestScrollToBottom = this._onRequestScrollToBottom.event;
      this.modes = oi(ul), this.decPrivateModes = oi(hl);
    }
    reset() {
      this.modes = oi(ul), this.decPrivateModes = oi(hl);
    }
    triggerDataEvent(e, i = false) {
      if (this._optionsService.rawOptions.disableStdin) return;
      let r = this._bufferService.buffer;
      i && this._optionsService.rawOptions.scrollOnUserInput && r.ybase !== r.ydisp && this._onRequestScrollToBottom.fire(), i && this._onUserInput.fire(), this._logService.debug(`sending data "${e}"`), this._logService.trace("sending data (codes)", () => e.split("").map((n) => n.charCodeAt(0))), this._onData.fire(e);
    }
    triggerBinaryEvent(e) {
      this._optionsService.rawOptions.disableStdin || (this._logService.debug(`sending binary "${e}"`), this._logService.trace("sending binary (codes)", () => e.split("").map((i) => i.charCodeAt(0))), this._onBinary.fire(e));
    }
  };
  li = M([S(0, F), S(1, nr), S(2, H)], li);
  var dl = { NONE: { events: 0, restrict: () => false }, X10: { events: 1, restrict: (s15) => s15.button === 4 || s15.action !== 1 ? false : (s15.ctrl = false, s15.alt = false, s15.shift = false, true) }, VT200: { events: 19, restrict: (s15) => s15.action !== 32 }, DRAG: { events: 23, restrict: (s15) => !(s15.action === 32 && s15.button === 3) }, ANY: { events: 31, restrict: (s15) => true } };
  function Ms(s15, t) {
    let e = (s15.ctrl ? 16 : 0) | (s15.shift ? 4 : 0) | (s15.alt ? 8 : 0);
    return s15.button === 4 ? (e |= 64, e |= s15.action) : (e |= s15.button & 3, s15.button & 4 && (e |= 64), s15.button & 8 && (e |= 128), s15.action === 32 ? e |= 32 : s15.action === 0 && !t && (e |= 3)), e;
  }
  var Ps = String.fromCharCode;
  var fl = { DEFAULT: (s15) => {
    let t = [Ms(s15, false) + 32, s15.col + 32, s15.row + 32];
    return t[0] > 255 || t[1] > 255 || t[2] > 255 ? "" : `\x1B[M${Ps(t[0])}${Ps(t[1])}${Ps(t[2])}`;
  }, SGR: (s15) => {
    let t = s15.action === 0 && s15.button !== 4 ? "m" : "M";
    return `\x1B[<${Ms(s15, true)};${s15.col};${s15.row}${t}`;
  }, SGR_PIXELS: (s15) => {
    let t = s15.action === 0 && s15.button !== 4 ? "m" : "M";
    return `\x1B[<${Ms(s15, true)};${s15.x};${s15.y}${t}`;
  } };
  var ai = class extends D {
    constructor(e, i, r) {
      super();
      this._bufferService = e;
      this._coreService = i;
      this._optionsService = r;
      this._protocols = {};
      this._encodings = {};
      this._activeProtocol = "";
      this._activeEncoding = "";
      this._lastEvent = null;
      this._wheelPartialScroll = 0;
      this._onProtocolChange = this._register(new v2());
      this.onProtocolChange = this._onProtocolChange.event;
      for (let n of Object.keys(dl)) this.addProtocol(n, dl[n]);
      for (let n of Object.keys(fl)) this.addEncoding(n, fl[n]);
      this.reset();
    }
    addProtocol(e, i) {
      this._protocols[e] = i;
    }
    addEncoding(e, i) {
      this._encodings[e] = i;
    }
    get activeProtocol() {
      return this._activeProtocol;
    }
    get areMouseEventsActive() {
      return this._protocols[this._activeProtocol].events !== 0;
    }
    set activeProtocol(e) {
      if (!this._protocols[e]) throw new Error(`unknown protocol "${e}"`);
      this._activeProtocol = e, this._onProtocolChange.fire(this._protocols[e].events);
    }
    get activeEncoding() {
      return this._activeEncoding;
    }
    set activeEncoding(e) {
      if (!this._encodings[e]) throw new Error(`unknown encoding "${e}"`);
      this._activeEncoding = e;
    }
    reset() {
      this.activeProtocol = "NONE", this.activeEncoding = "DEFAULT", this._lastEvent = null, this._wheelPartialScroll = 0;
    }
    consumeWheelEvent(e, i, r) {
      if (e.deltaY === 0 || e.shiftKey || i === void 0 || r === void 0) return 0;
      let n = i / r, o2 = this._applyScrollModifier(e.deltaY, e);
      return e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? (o2 /= n + 0, Math.abs(e.deltaY) < 50 && (o2 *= 0.3), this._wheelPartialScroll += o2, o2 = Math.floor(Math.abs(this._wheelPartialScroll)) * (this._wheelPartialScroll > 0 ? 1 : -1), this._wheelPartialScroll %= 1) : e.deltaMode === WheelEvent.DOM_DELTA_PAGE && (o2 *= this._bufferService.rows), o2;
    }
    _applyScrollModifier(e, i) {
      return i.altKey || i.ctrlKey || i.shiftKey ? e * this._optionsService.rawOptions.fastScrollSensitivity * this._optionsService.rawOptions.scrollSensitivity : e * this._optionsService.rawOptions.scrollSensitivity;
    }
    triggerMouseEvent(e) {
      if (e.col < 0 || e.col >= this._bufferService.cols || e.row < 0 || e.row >= this._bufferService.rows || e.button === 4 && e.action === 32 || e.button === 3 && e.action !== 32 || e.button !== 4 && (e.action === 2 || e.action === 3) || (e.col++, e.row++, e.action === 32 && this._lastEvent && this._equalEvents(this._lastEvent, e, this._activeEncoding === "SGR_PIXELS")) || !this._protocols[this._activeProtocol].restrict(e)) return false;
      let i = this._encodings[this._activeEncoding](e);
      return i && (this._activeEncoding === "DEFAULT" ? this._coreService.triggerBinaryEvent(i) : this._coreService.triggerDataEvent(i, true)), this._lastEvent = e, true;
    }
    explainEvents(e) {
      return { down: !!(e & 1), up: !!(e & 2), drag: !!(e & 4), move: !!(e & 8), wheel: !!(e & 16) };
    }
    _equalEvents(e, i, r) {
      if (r) {
        if (e.x !== i.x || e.y !== i.y) return false;
      } else if (e.col !== i.col || e.row !== i.row) return false;
      return !(e.button !== i.button || e.action !== i.action || e.ctrl !== i.ctrl || e.alt !== i.alt || e.shift !== i.shift);
    }
  };
  ai = M([S(0, F), S(1, ge), S(2, H)], ai);
  var Os = [[768, 879], [1155, 1158], [1160, 1161], [1425, 1469], [1471, 1471], [1473, 1474], [1476, 1477], [1479, 1479], [1536, 1539], [1552, 1557], [1611, 1630], [1648, 1648], [1750, 1764], [1767, 1768], [1770, 1773], [1807, 1807], [1809, 1809], [1840, 1866], [1958, 1968], [2027, 2035], [2305, 2306], [2364, 2364], [2369, 2376], [2381, 2381], [2385, 2388], [2402, 2403], [2433, 2433], [2492, 2492], [2497, 2500], [2509, 2509], [2530, 2531], [2561, 2562], [2620, 2620], [2625, 2626], [2631, 2632], [2635, 2637], [2672, 2673], [2689, 2690], [2748, 2748], [2753, 2757], [2759, 2760], [2765, 2765], [2786, 2787], [2817, 2817], [2876, 2876], [2879, 2879], [2881, 2883], [2893, 2893], [2902, 2902], [2946, 2946], [3008, 3008], [3021, 3021], [3134, 3136], [3142, 3144], [3146, 3149], [3157, 3158], [3260, 3260], [3263, 3263], [3270, 3270], [3276, 3277], [3298, 3299], [3393, 3395], [3405, 3405], [3530, 3530], [3538, 3540], [3542, 3542], [3633, 3633], [3636, 3642], [3655, 3662], [3761, 3761], [3764, 3769], [3771, 3772], [3784, 3789], [3864, 3865], [3893, 3893], [3895, 3895], [3897, 3897], [3953, 3966], [3968, 3972], [3974, 3975], [3984, 3991], [3993, 4028], [4038, 4038], [4141, 4144], [4146, 4146], [4150, 4151], [4153, 4153], [4184, 4185], [4448, 4607], [4959, 4959], [5906, 5908], [5938, 5940], [5970, 5971], [6002, 6003], [6068, 6069], [6071, 6077], [6086, 6086], [6089, 6099], [6109, 6109], [6155, 6157], [6313, 6313], [6432, 6434], [6439, 6440], [6450, 6450], [6457, 6459], [6679, 6680], [6912, 6915], [6964, 6964], [6966, 6970], [6972, 6972], [6978, 6978], [7019, 7027], [7616, 7626], [7678, 7679], [8203, 8207], [8234, 8238], [8288, 8291], [8298, 8303], [8400, 8431], [12330, 12335], [12441, 12442], [43014, 43014], [43019, 43019], [43045, 43046], [64286, 64286], [65024, 65039], [65056, 65059], [65279, 65279], [65529, 65531]];
  var ac = [[68097, 68099], [68101, 68102], [68108, 68111], [68152, 68154], [68159, 68159], [119143, 119145], [119155, 119170], [119173, 119179], [119210, 119213], [119362, 119364], [917505, 917505], [917536, 917631], [917760, 917999]];
  var se;
  function cc(s15, t) {
    let e = 0, i = t.length - 1, r;
    if (s15 < t[0][0] || s15 > t[i][1]) return false;
    for (; i >= e; ) if (r = e + i >> 1, s15 > t[r][1]) e = r + 1;
    else if (s15 < t[r][0]) i = r - 1;
    else return true;
    return false;
  }
  var fn = class {
    constructor() {
      this.version = "6";
      if (!se) {
        se = new Uint8Array(65536), se.fill(1), se[0] = 0, se.fill(0, 1, 32), se.fill(0, 127, 160), se.fill(2, 4352, 4448), se[9001] = 2, se[9002] = 2, se.fill(2, 11904, 42192), se[12351] = 1, se.fill(2, 44032, 55204), se.fill(2, 63744, 64256), se.fill(2, 65040, 65050), se.fill(2, 65072, 65136), se.fill(2, 65280, 65377), se.fill(2, 65504, 65511);
        for (let t = 0; t < Os.length; ++t) se.fill(0, Os[t][0], Os[t][1] + 1);
      }
    }
    wcwidth(t) {
      return t < 32 ? 0 : t < 127 ? 1 : t < 65536 ? se[t] : cc(t, ac) ? 0 : t >= 131072 && t <= 196605 || t >= 196608 && t <= 262141 ? 2 : 1;
    }
    charProperties(t, e) {
      let i = this.wcwidth(t), r = i === 0 && e !== 0;
      if (r) {
        let n = Ae.extractWidth(e);
        n === 0 ? r = false : n > i && (i = n);
      }
      return Ae.createPropertyValue(0, i, r);
    }
  };
  var Ae = class s13 {
    constructor() {
      this._providers = /* @__PURE__ */ Object.create(null);
      this._active = "";
      this._onChange = new v2();
      this.onChange = this._onChange.event;
      let t = new fn();
      this.register(t), this._active = t.version, this._activeProvider = t;
    }
    static extractShouldJoin(t) {
      return (t & 1) !== 0;
    }
    static extractWidth(t) {
      return t >> 1 & 3;
    }
    static extractCharKind(t) {
      return t >> 3;
    }
    static createPropertyValue(t, e, i = false) {
      return (t & 16777215) << 3 | (e & 3) << 1 | (i ? 1 : 0);
    }
    dispose() {
      this._onChange.dispose();
    }
    get versions() {
      return Object.keys(this._providers);
    }
    get activeVersion() {
      return this._active;
    }
    set activeVersion(t) {
      if (!this._providers[t]) throw new Error(`unknown Unicode version "${t}"`);
      this._active = t, this._activeProvider = this._providers[t], this._onChange.fire(t);
    }
    register(t) {
      this._providers[t.version] = t;
    }
    wcwidth(t) {
      return this._activeProvider.wcwidth(t);
    }
    getStringCellWidth(t) {
      let e = 0, i = 0, r = t.length;
      for (let n = 0; n < r; ++n) {
        let o2 = t.charCodeAt(n);
        if (55296 <= o2 && o2 <= 56319) {
          if (++n >= r) return e + this.wcwidth(o2);
          let u = t.charCodeAt(n);
          56320 <= u && u <= 57343 ? o2 = (o2 - 55296) * 1024 + u - 56320 + 65536 : e += this.wcwidth(u);
        }
        let l = this.charProperties(o2, i), a = s13.extractWidth(l);
        s13.extractShouldJoin(l) && (a -= s13.extractWidth(i)), e += a, i = l;
      }
      return e;
    }
    charProperties(t, e) {
      return this._activeProvider.charProperties(t, e);
    }
  };
  var pn = class {
    constructor() {
      this.glevel = 0;
      this._charsets = [];
    }
    reset() {
      this.charset = void 0, this._charsets = [], this.glevel = 0;
    }
    setgLevel(t) {
      this.glevel = t, this.charset = this._charsets[t];
    }
    setgCharset(t, e) {
      this._charsets[t] = e, this.glevel === t && (this.charset = e);
    }
  };
  function Bs(s15) {
    let e = s15.buffer.lines.get(s15.buffer.ybase + s15.buffer.y - 1)?.get(s15.cols - 1), i = s15.buffer.lines.get(s15.buffer.ybase + s15.buffer.y);
    i && e && (i.isWrapped = e[3] !== 0 && e[3] !== 32);
  }
  var Vi = 2147483647;
  var uc = 256;
  var ci = class s14 {
    constructor(t = 32, e = 32) {
      this.maxLength = t;
      this.maxSubParamsLength = e;
      if (e > uc) throw new Error("maxSubParamsLength must not be greater than 256");
      this.params = new Int32Array(t), this.length = 0, this._subParams = new Int32Array(e), this._subParamsLength = 0, this._subParamsIdx = new Uint16Array(t), this._rejectDigits = false, this._rejectSubDigits = false, this._digitIsSub = false;
    }
    static fromArray(t) {
      let e = new s14();
      if (!t.length) return e;
      for (let i = Array.isArray(t[0]) ? 1 : 0; i < t.length; ++i) {
        let r = t[i];
        if (Array.isArray(r)) for (let n = 0; n < r.length; ++n) e.addSubParam(r[n]);
        else e.addParam(r);
      }
      return e;
    }
    clone() {
      let t = new s14(this.maxLength, this.maxSubParamsLength);
      return t.params.set(this.params), t.length = this.length, t._subParams.set(this._subParams), t._subParamsLength = this._subParamsLength, t._subParamsIdx.set(this._subParamsIdx), t._rejectDigits = this._rejectDigits, t._rejectSubDigits = this._rejectSubDigits, t._digitIsSub = this._digitIsSub, t;
    }
    toArray() {
      let t = [];
      for (let e = 0; e < this.length; ++e) {
        t.push(this.params[e]);
        let i = this._subParamsIdx[e] >> 8, r = this._subParamsIdx[e] & 255;
        r - i > 0 && t.push(Array.prototype.slice.call(this._subParams, i, r));
      }
      return t;
    }
    reset() {
      this.length = 0, this._subParamsLength = 0, this._rejectDigits = false, this._rejectSubDigits = false, this._digitIsSub = false;
    }
    addParam(t) {
      if (this._digitIsSub = false, this.length >= this.maxLength) {
        this._rejectDigits = true;
        return;
      }
      if (t < -1) throw new Error("values lesser than -1 are not allowed");
      this._subParamsIdx[this.length] = this._subParamsLength << 8 | this._subParamsLength, this.params[this.length++] = t > Vi ? Vi : t;
    }
    addSubParam(t) {
      if (this._digitIsSub = true, !!this.length) {
        if (this._rejectDigits || this._subParamsLength >= this.maxSubParamsLength) {
          this._rejectSubDigits = true;
          return;
        }
        if (t < -1) throw new Error("values lesser than -1 are not allowed");
        this._subParams[this._subParamsLength++] = t > Vi ? Vi : t, this._subParamsIdx[this.length - 1]++;
      }
    }
    hasSubParams(t) {
      return (this._subParamsIdx[t] & 255) - (this._subParamsIdx[t] >> 8) > 0;
    }
    getSubParams(t) {
      let e = this._subParamsIdx[t] >> 8, i = this._subParamsIdx[t] & 255;
      return i - e > 0 ? this._subParams.subarray(e, i) : null;
    }
    getSubParamsAll() {
      let t = {};
      for (let e = 0; e < this.length; ++e) {
        let i = this._subParamsIdx[e] >> 8, r = this._subParamsIdx[e] & 255;
        r - i > 0 && (t[e] = this._subParams.slice(i, r));
      }
      return t;
    }
    addDigit(t) {
      let e;
      if (this._rejectDigits || !(e = this._digitIsSub ? this._subParamsLength : this.length) || this._digitIsSub && this._rejectSubDigits) return;
      let i = this._digitIsSub ? this._subParams : this.params, r = i[e - 1];
      i[e - 1] = ~r ? Math.min(r * 10 + t, Vi) : t;
    }
  };
  var qi = [];
  var mn = class {
    constructor() {
      this._state = 0;
      this._active = qi;
      this._id = -1;
      this._handlers = /* @__PURE__ */ Object.create(null);
      this._handlerFb = () => {
      };
      this._stack = { paused: false, loopPosition: 0, fallThrough: false };
    }
    registerHandler(t, e) {
      this._handlers[t] === void 0 && (this._handlers[t] = []);
      let i = this._handlers[t];
      return i.push(e), { dispose: () => {
        let r = i.indexOf(e);
        r !== -1 && i.splice(r, 1);
      } };
    }
    clearHandler(t) {
      this._handlers[t] && delete this._handlers[t];
    }
    setHandlerFallback(t) {
      this._handlerFb = t;
    }
    dispose() {
      this._handlers = /* @__PURE__ */ Object.create(null), this._handlerFb = () => {
      }, this._active = qi;
    }
    reset() {
      if (this._state === 2) for (let t = this._stack.paused ? this._stack.loopPosition - 1 : this._active.length - 1; t >= 0; --t) this._active[t].end(false);
      this._stack.paused = false, this._active = qi, this._id = -1, this._state = 0;
    }
    _start() {
      if (this._active = this._handlers[this._id] || qi, !this._active.length) this._handlerFb(this._id, "START");
      else for (let t = this._active.length - 1; t >= 0; t--) this._active[t].start();
    }
    _put(t, e, i) {
      if (!this._active.length) this._handlerFb(this._id, "PUT", It(t, e, i));
      else for (let r = this._active.length - 1; r >= 0; r--) this._active[r].put(t, e, i);
    }
    start() {
      this.reset(), this._state = 1;
    }
    put(t, e, i) {
      if (this._state !== 3) {
        if (this._state === 1) for (; e < i; ) {
          let r = t[e++];
          if (r === 59) {
            this._state = 2, this._start();
            break;
          }
          if (r < 48 || 57 < r) {
            this._state = 3;
            return;
          }
          this._id === -1 && (this._id = 0), this._id = this._id * 10 + r - 48;
        }
        this._state === 2 && i - e > 0 && this._put(t, e, i);
      }
    }
    end(t, e = true) {
      if (this._state !== 0) {
        if (this._state !== 3) if (this._state === 1 && this._start(), !this._active.length) this._handlerFb(this._id, "END", t);
        else {
          let i = false, r = this._active.length - 1, n = false;
          if (this._stack.paused && (r = this._stack.loopPosition - 1, i = e, n = this._stack.fallThrough, this._stack.paused = false), !n && i === false) {
            for (; r >= 0 && (i = this._active[r].end(t), i !== true); r--) if (i instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = r, this._stack.fallThrough = false, i;
            r--;
          }
          for (; r >= 0; r--) if (i = this._active[r].end(false), i instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = r, this._stack.fallThrough = true, i;
        }
        this._active = qi, this._id = -1, this._state = 0;
      }
    }
  };
  var pe = class {
    constructor(t) {
      this._handler = t;
      this._data = "";
      this._hitLimit = false;
    }
    start() {
      this._data = "", this._hitLimit = false;
    }
    put(t, e, i) {
      this._hitLimit || (this._data += It(t, e, i), this._data.length > 1e7 && (this._data = "", this._hitLimit = true));
    }
    end(t) {
      let e = false;
      if (this._hitLimit) e = false;
      else if (t && (e = this._handler(this._data), e instanceof Promise)) return e.then((i) => (this._data = "", this._hitLimit = false, i));
      return this._data = "", this._hitLimit = false, e;
    }
  };
  var Yi = [];
  var _n = class {
    constructor() {
      this._handlers = /* @__PURE__ */ Object.create(null);
      this._active = Yi;
      this._ident = 0;
      this._handlerFb = () => {
      };
      this._stack = { paused: false, loopPosition: 0, fallThrough: false };
    }
    dispose() {
      this._handlers = /* @__PURE__ */ Object.create(null), this._handlerFb = () => {
      }, this._active = Yi;
    }
    registerHandler(t, e) {
      this._handlers[t] === void 0 && (this._handlers[t] = []);
      let i = this._handlers[t];
      return i.push(e), { dispose: () => {
        let r = i.indexOf(e);
        r !== -1 && i.splice(r, 1);
      } };
    }
    clearHandler(t) {
      this._handlers[t] && delete this._handlers[t];
    }
    setHandlerFallback(t) {
      this._handlerFb = t;
    }
    reset() {
      if (this._active.length) for (let t = this._stack.paused ? this._stack.loopPosition - 1 : this._active.length - 1; t >= 0; --t) this._active[t].unhook(false);
      this._stack.paused = false, this._active = Yi, this._ident = 0;
    }
    hook(t, e) {
      if (this.reset(), this._ident = t, this._active = this._handlers[t] || Yi, !this._active.length) this._handlerFb(this._ident, "HOOK", e);
      else for (let i = this._active.length - 1; i >= 0; i--) this._active[i].hook(e);
    }
    put(t, e, i) {
      if (!this._active.length) this._handlerFb(this._ident, "PUT", It(t, e, i));
      else for (let r = this._active.length - 1; r >= 0; r--) this._active[r].put(t, e, i);
    }
    unhook(t, e = true) {
      if (!this._active.length) this._handlerFb(this._ident, "UNHOOK", t);
      else {
        let i = false, r = this._active.length - 1, n = false;
        if (this._stack.paused && (r = this._stack.loopPosition - 1, i = e, n = this._stack.fallThrough, this._stack.paused = false), !n && i === false) {
          for (; r >= 0 && (i = this._active[r].unhook(t), i !== true); r--) if (i instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = r, this._stack.fallThrough = false, i;
          r--;
        }
        for (; r >= 0; r--) if (i = this._active[r].unhook(false), i instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = r, this._stack.fallThrough = true, i;
      }
      this._active = Yi, this._ident = 0;
    }
  };
  var ji = new ci();
  ji.addParam(0);
  var Xi = class {
    constructor(t) {
      this._handler = t;
      this._data = "";
      this._params = ji;
      this._hitLimit = false;
    }
    hook(t) {
      this._params = t.length > 1 || t.params[0] ? t.clone() : ji, this._data = "", this._hitLimit = false;
    }
    put(t, e, i) {
      this._hitLimit || (this._data += It(t, e, i), this._data.length > 1e7 && (this._data = "", this._hitLimit = true));
    }
    unhook(t) {
      let e = false;
      if (this._hitLimit) e = false;
      else if (t && (e = this._handler(this._data, this._params), e instanceof Promise)) return e.then((i) => (this._params = ji, this._data = "", this._hitLimit = false, i));
      return this._params = ji, this._data = "", this._hitLimit = false, e;
    }
  };
  var Fs = class {
    constructor(t) {
      this.table = new Uint8Array(t);
    }
    setDefault(t, e) {
      this.table.fill(t << 4 | e);
    }
    add(t, e, i, r) {
      this.table[e << 8 | t] = i << 4 | r;
    }
    addMany(t, e, i, r) {
      for (let n = 0; n < t.length; n++) this.table[e << 8 | t[n]] = i << 4 | r;
    }
  };
  var ke = 160;
  var hc = (function() {
    let s15 = new Fs(4095), e = Array.apply(null, Array(256)).map((a, u) => u), i = (a, u) => e.slice(a, u), r = i(32, 127), n = i(0, 24);
    n.push(25), n.push.apply(n, i(28, 32));
    let o2 = i(0, 14), l;
    s15.setDefault(1, 0), s15.addMany(r, 0, 2, 0);
    for (l in o2) s15.addMany([24, 26, 153, 154], l, 3, 0), s15.addMany(i(128, 144), l, 3, 0), s15.addMany(i(144, 152), l, 3, 0), s15.add(156, l, 0, 0), s15.add(27, l, 11, 1), s15.add(157, l, 4, 8), s15.addMany([152, 158, 159], l, 0, 7), s15.add(155, l, 11, 3), s15.add(144, l, 11, 9);
    return s15.addMany(n, 0, 3, 0), s15.addMany(n, 1, 3, 1), s15.add(127, 1, 0, 1), s15.addMany(n, 8, 0, 8), s15.addMany(n, 3, 3, 3), s15.add(127, 3, 0, 3), s15.addMany(n, 4, 3, 4), s15.add(127, 4, 0, 4), s15.addMany(n, 6, 3, 6), s15.addMany(n, 5, 3, 5), s15.add(127, 5, 0, 5), s15.addMany(n, 2, 3, 2), s15.add(127, 2, 0, 2), s15.add(93, 1, 4, 8), s15.addMany(r, 8, 5, 8), s15.add(127, 8, 5, 8), s15.addMany([156, 27, 24, 26, 7], 8, 6, 0), s15.addMany(i(28, 32), 8, 0, 8), s15.addMany([88, 94, 95], 1, 0, 7), s15.addMany(r, 7, 0, 7), s15.addMany(n, 7, 0, 7), s15.add(156, 7, 0, 0), s15.add(127, 7, 0, 7), s15.add(91, 1, 11, 3), s15.addMany(i(64, 127), 3, 7, 0), s15.addMany(i(48, 60), 3, 8, 4), s15.addMany([60, 61, 62, 63], 3, 9, 4), s15.addMany(i(48, 60), 4, 8, 4), s15.addMany(i(64, 127), 4, 7, 0), s15.addMany([60, 61, 62, 63], 4, 0, 6), s15.addMany(i(32, 64), 6, 0, 6), s15.add(127, 6, 0, 6), s15.addMany(i(64, 127), 6, 0, 0), s15.addMany(i(32, 48), 3, 9, 5), s15.addMany(i(32, 48), 5, 9, 5), s15.addMany(i(48, 64), 5, 0, 6), s15.addMany(i(64, 127), 5, 7, 0), s15.addMany(i(32, 48), 4, 9, 5), s15.addMany(i(32, 48), 1, 9, 2), s15.addMany(i(32, 48), 2, 9, 2), s15.addMany(i(48, 127), 2, 10, 0), s15.addMany(i(48, 80), 1, 10, 0), s15.addMany(i(81, 88), 1, 10, 0), s15.addMany([89, 90, 92], 1, 10, 0), s15.addMany(i(96, 127), 1, 10, 0), s15.add(80, 1, 11, 9), s15.addMany(n, 9, 0, 9), s15.add(127, 9, 0, 9), s15.addMany(i(28, 32), 9, 0, 9), s15.addMany(i(32, 48), 9, 9, 12), s15.addMany(i(48, 60), 9, 8, 10), s15.addMany([60, 61, 62, 63], 9, 9, 10), s15.addMany(n, 11, 0, 11), s15.addMany(i(32, 128), 11, 0, 11), s15.addMany(i(28, 32), 11, 0, 11), s15.addMany(n, 10, 0, 10), s15.add(127, 10, 0, 10), s15.addMany(i(28, 32), 10, 0, 10), s15.addMany(i(48, 60), 10, 8, 10), s15.addMany([60, 61, 62, 63], 10, 0, 11), s15.addMany(i(32, 48), 10, 9, 12), s15.addMany(n, 12, 0, 12), s15.add(127, 12, 0, 12), s15.addMany(i(28, 32), 12, 0, 12), s15.addMany(i(32, 48), 12, 9, 12), s15.addMany(i(48, 64), 12, 0, 11), s15.addMany(i(64, 127), 12, 12, 13), s15.addMany(i(64, 127), 10, 12, 13), s15.addMany(i(64, 127), 9, 12, 13), s15.addMany(n, 13, 13, 13), s15.addMany(r, 13, 13, 13), s15.add(127, 13, 0, 13), s15.addMany([27, 156, 24, 26], 13, 14, 0), s15.add(ke, 0, 2, 0), s15.add(ke, 8, 5, 8), s15.add(ke, 6, 0, 6), s15.add(ke, 11, 0, 11), s15.add(ke, 13, 13, 13), s15;
  })();
  var bn = class extends D {
    constructor(e = hc) {
      super();
      this._transitions = e;
      this._parseStack = { state: 0, handlers: [], handlerPos: 0, transition: 0, chunkPos: 0 };
      this.initialState = 0, this.currentState = this.initialState, this._params = new ci(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0, this._printHandlerFb = (i, r, n) => {
      }, this._executeHandlerFb = (i) => {
      }, this._csiHandlerFb = (i, r) => {
      }, this._escHandlerFb = (i) => {
      }, this._errorHandlerFb = (i) => i, this._printHandler = this._printHandlerFb, this._executeHandlers = /* @__PURE__ */ Object.create(null), this._csiHandlers = /* @__PURE__ */ Object.create(null), this._escHandlers = /* @__PURE__ */ Object.create(null), this._register(C(() => {
        this._csiHandlers = /* @__PURE__ */ Object.create(null), this._executeHandlers = /* @__PURE__ */ Object.create(null), this._escHandlers = /* @__PURE__ */ Object.create(null);
      })), this._oscParser = this._register(new mn()), this._dcsParser = this._register(new _n()), this._errorHandler = this._errorHandlerFb, this.registerEscHandler({ final: "\\" }, () => true);
    }
    _identifier(e, i = [64, 126]) {
      let r = 0;
      if (e.prefix) {
        if (e.prefix.length > 1) throw new Error("only one byte as prefix supported");
        if (r = e.prefix.charCodeAt(0), r && 60 > r || r > 63) throw new Error("prefix must be in range 0x3c .. 0x3f");
      }
      if (e.intermediates) {
        if (e.intermediates.length > 2) throw new Error("only two bytes as intermediates are supported");
        for (let o2 = 0; o2 < e.intermediates.length; ++o2) {
          let l = e.intermediates.charCodeAt(o2);
          if (32 > l || l > 47) throw new Error("intermediate must be in range 0x20 .. 0x2f");
          r <<= 8, r |= l;
        }
      }
      if (e.final.length !== 1) throw new Error("final must be a single byte");
      let n = e.final.charCodeAt(0);
      if (i[0] > n || n > i[1]) throw new Error(`final must be in range ${i[0]} .. ${i[1]}`);
      return r <<= 8, r |= n, r;
    }
    identToString(e) {
      let i = [];
      for (; e; ) i.push(String.fromCharCode(e & 255)), e >>= 8;
      return i.reverse().join("");
    }
    setPrintHandler(e) {
      this._printHandler = e;
    }
    clearPrintHandler() {
      this._printHandler = this._printHandlerFb;
    }
    registerEscHandler(e, i) {
      let r = this._identifier(e, [48, 126]);
      this._escHandlers[r] === void 0 && (this._escHandlers[r] = []);
      let n = this._escHandlers[r];
      return n.push(i), { dispose: () => {
        let o2 = n.indexOf(i);
        o2 !== -1 && n.splice(o2, 1);
      } };
    }
    clearEscHandler(e) {
      this._escHandlers[this._identifier(e, [48, 126])] && delete this._escHandlers[this._identifier(e, [48, 126])];
    }
    setEscHandlerFallback(e) {
      this._escHandlerFb = e;
    }
    setExecuteHandler(e, i) {
      this._executeHandlers[e.charCodeAt(0)] = i;
    }
    clearExecuteHandler(e) {
      this._executeHandlers[e.charCodeAt(0)] && delete this._executeHandlers[e.charCodeAt(0)];
    }
    setExecuteHandlerFallback(e) {
      this._executeHandlerFb = e;
    }
    registerCsiHandler(e, i) {
      let r = this._identifier(e);
      this._csiHandlers[r] === void 0 && (this._csiHandlers[r] = []);
      let n = this._csiHandlers[r];
      return n.push(i), { dispose: () => {
        let o2 = n.indexOf(i);
        o2 !== -1 && n.splice(o2, 1);
      } };
    }
    clearCsiHandler(e) {
      this._csiHandlers[this._identifier(e)] && delete this._csiHandlers[this._identifier(e)];
    }
    setCsiHandlerFallback(e) {
      this._csiHandlerFb = e;
    }
    registerDcsHandler(e, i) {
      return this._dcsParser.registerHandler(this._identifier(e), i);
    }
    clearDcsHandler(e) {
      this._dcsParser.clearHandler(this._identifier(e));
    }
    setDcsHandlerFallback(e) {
      this._dcsParser.setHandlerFallback(e);
    }
    registerOscHandler(e, i) {
      return this._oscParser.registerHandler(e, i);
    }
    clearOscHandler(e) {
      this._oscParser.clearHandler(e);
    }
    setOscHandlerFallback(e) {
      this._oscParser.setHandlerFallback(e);
    }
    setErrorHandler(e) {
      this._errorHandler = e;
    }
    clearErrorHandler() {
      this._errorHandler = this._errorHandlerFb;
    }
    reset() {
      this.currentState = this.initialState, this._oscParser.reset(), this._dcsParser.reset(), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0, this._parseStack.state !== 0 && (this._parseStack.state = 2, this._parseStack.handlers = []);
    }
    _preserveStack(e, i, r, n, o2) {
      this._parseStack.state = e, this._parseStack.handlers = i, this._parseStack.handlerPos = r, this._parseStack.transition = n, this._parseStack.chunkPos = o2;
    }
    parse(e, i, r) {
      let n = 0, o2 = 0, l = 0, a;
      if (this._parseStack.state) if (this._parseStack.state === 2) this._parseStack.state = 0, l = this._parseStack.chunkPos + 1;
      else {
        if (r === void 0 || this._parseStack.state === 1) throw this._parseStack.state = 1, new Error("improper continuation due to previous async handler, giving up parsing");
        let u = this._parseStack.handlers, h2 = this._parseStack.handlerPos - 1;
        switch (this._parseStack.state) {
          case 3:
            if (r === false && h2 > -1) {
              for (; h2 >= 0 && (a = u[h2](this._params), a !== true); h2--) if (a instanceof Promise) return this._parseStack.handlerPos = h2, a;
            }
            this._parseStack.handlers = [];
            break;
          case 4:
            if (r === false && h2 > -1) {
              for (; h2 >= 0 && (a = u[h2](), a !== true); h2--) if (a instanceof Promise) return this._parseStack.handlerPos = h2, a;
            }
            this._parseStack.handlers = [];
            break;
          case 6:
            if (n = e[this._parseStack.chunkPos], a = this._dcsParser.unhook(n !== 24 && n !== 26, r), a) return a;
            n === 27 && (this._parseStack.transition |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0;
            break;
          case 5:
            if (n = e[this._parseStack.chunkPos], a = this._oscParser.end(n !== 24 && n !== 26, r), a) return a;
            n === 27 && (this._parseStack.transition |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0;
            break;
        }
        this._parseStack.state = 0, l = this._parseStack.chunkPos + 1, this.precedingJoinState = 0, this.currentState = this._parseStack.transition & 15;
      }
      for (let u = l; u < i; ++u) {
        switch (n = e[u], o2 = this._transitions.table[this.currentState << 8 | (n < 160 ? n : ke)], o2 >> 4) {
          case 2:
            for (let m = u + 1; ; ++m) {
              if (m >= i || (n = e[m]) < 32 || n > 126 && n < ke) {
                this._printHandler(e, u, m), u = m - 1;
                break;
              }
              if (++m >= i || (n = e[m]) < 32 || n > 126 && n < ke) {
                this._printHandler(e, u, m), u = m - 1;
                break;
              }
              if (++m >= i || (n = e[m]) < 32 || n > 126 && n < ke) {
                this._printHandler(e, u, m), u = m - 1;
                break;
              }
              if (++m >= i || (n = e[m]) < 32 || n > 126 && n < ke) {
                this._printHandler(e, u, m), u = m - 1;
                break;
              }
            }
            break;
          case 3:
            this._executeHandlers[n] ? this._executeHandlers[n]() : this._executeHandlerFb(n), this.precedingJoinState = 0;
            break;
          case 0:
            break;
          case 1:
            if (this._errorHandler({ position: u, code: n, currentState: this.currentState, collect: this._collect, params: this._params, abort: false }).abort) return;
            break;
          case 7:
            let c = this._csiHandlers[this._collect << 8 | n], d = c ? c.length - 1 : -1;
            for (; d >= 0 && (a = c[d](this._params), a !== true); d--) if (a instanceof Promise) return this._preserveStack(3, c, d, o2, u), a;
            d < 0 && this._csiHandlerFb(this._collect << 8 | n, this._params), this.precedingJoinState = 0;
            break;
          case 8:
            do
              switch (n) {
                case 59:
                  this._params.addParam(0);
                  break;
                case 58:
                  this._params.addSubParam(-1);
                  break;
                default:
                  this._params.addDigit(n - 48);
              }
            while (++u < i && (n = e[u]) > 47 && n < 60);
            u--;
            break;
          case 9:
            this._collect <<= 8, this._collect |= n;
            break;
          case 10:
            let _2 = this._escHandlers[this._collect << 8 | n], p = _2 ? _2.length - 1 : -1;
            for (; p >= 0 && (a = _2[p](), a !== true); p--) if (a instanceof Promise) return this._preserveStack(4, _2, p, o2, u), a;
            p < 0 && this._escHandlerFb(this._collect << 8 | n), this.precedingJoinState = 0;
            break;
          case 11:
            this._params.reset(), this._params.addParam(0), this._collect = 0;
            break;
          case 12:
            this._dcsParser.hook(this._collect << 8 | n, this._params);
            break;
          case 13:
            for (let m = u + 1; ; ++m) if (m >= i || (n = e[m]) === 24 || n === 26 || n === 27 || n > 127 && n < ke) {
              this._dcsParser.put(e, u, m), u = m - 1;
              break;
            }
            break;
          case 14:
            if (a = this._dcsParser.unhook(n !== 24 && n !== 26), a) return this._preserveStack(6, [], 0, o2, u), a;
            n === 27 && (o2 |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0;
            break;
          case 4:
            this._oscParser.start();
            break;
          case 5:
            for (let m = u + 1; ; m++) if (m >= i || (n = e[m]) < 32 || n > 127 && n < ke) {
              this._oscParser.put(e, u, m), u = m - 1;
              break;
            }
            break;
          case 6:
            if (a = this._oscParser.end(n !== 24 && n !== 26), a) return this._preserveStack(5, [], 0, o2, u), a;
            n === 27 && (o2 |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0;
            break;
        }
        this.currentState = o2 & 15;
      }
    }
  };
  var dc = /^([\da-f])\/([\da-f])\/([\da-f])$|^([\da-f]{2})\/([\da-f]{2})\/([\da-f]{2})$|^([\da-f]{3})\/([\da-f]{3})\/([\da-f]{3})$|^([\da-f]{4})\/([\da-f]{4})\/([\da-f]{4})$/;
  var fc = /^[\da-f]+$/;
  function Ws(s15) {
    if (!s15) return;
    let t = s15.toLowerCase();
    if (t.indexOf("rgb:") === 0) {
      t = t.slice(4);
      let e = dc.exec(t);
      if (e) {
        let i = e[1] ? 15 : e[4] ? 255 : e[7] ? 4095 : 65535;
        return [Math.round(parseInt(e[1] || e[4] || e[7] || e[10], 16) / i * 255), Math.round(parseInt(e[2] || e[5] || e[8] || e[11], 16) / i * 255), Math.round(parseInt(e[3] || e[6] || e[9] || e[12], 16) / i * 255)];
      }
    } else if (t.indexOf("#") === 0 && (t = t.slice(1), fc.exec(t) && [3, 6, 9, 12].includes(t.length))) {
      let e = t.length / 3, i = [0, 0, 0];
      for (let r = 0; r < 3; ++r) {
        let n = parseInt(t.slice(e * r, e * r + e), 16);
        i[r] = e === 1 ? n << 4 : e === 2 ? n : e === 3 ? n >> 4 : n >> 8;
      }
      return i;
    }
  }
  function Hs(s15, t) {
    let e = s15.toString(16), i = e.length < 2 ? "0" + e : e;
    switch (t) {
      case 4:
        return e[0];
      case 8:
        return i;
      case 12:
        return (i + i).slice(0, 3);
      default:
        return i + i;
    }
  }
  function ml(s15, t = 16) {
    let [e, i, r] = s15;
    return `rgb:${Hs(e, t)}/${Hs(i, t)}/${Hs(r, t)}`;
  }
  var mc = { "(": 0, ")": 1, "*": 2, "+": 3, "-": 1, ".": 2 };
  var ut = 131072;
  var _l = 10;
  function bl(s15, t) {
    if (s15 > 24) return t.setWinLines || false;
    switch (s15) {
      case 1:
        return !!t.restoreWin;
      case 2:
        return !!t.minimizeWin;
      case 3:
        return !!t.setWinPosition;
      case 4:
        return !!t.setWinSizePixels;
      case 5:
        return !!t.raiseWin;
      case 6:
        return !!t.lowerWin;
      case 7:
        return !!t.refreshWin;
      case 8:
        return !!t.setWinSizeChars;
      case 9:
        return !!t.maximizeWin;
      case 10:
        return !!t.fullscreenWin;
      case 11:
        return !!t.getWinState;
      case 13:
        return !!t.getWinPosition;
      case 14:
        return !!t.getWinSizePixels;
      case 15:
        return !!t.getScreenSizePixels;
      case 16:
        return !!t.getCellSizePixels;
      case 18:
        return !!t.getWinSizeChars;
      case 19:
        return !!t.getScreenSizeChars;
      case 20:
        return !!t.getIconTitle;
      case 21:
        return !!t.getWinTitle;
      case 22:
        return !!t.pushTitle;
      case 23:
        return !!t.popTitle;
      case 24:
        return !!t.setWinLines;
    }
    return false;
  }
  var vl = 5e3;
  var gl = 0;
  var vn = class extends D {
    constructor(e, i, r, n, o2, l, a, u, h2 = new bn()) {
      super();
      this._bufferService = e;
      this._charsetService = i;
      this._coreService = r;
      this._logService = n;
      this._optionsService = o2;
      this._oscLinkService = l;
      this._coreMouseService = a;
      this._unicodeService = u;
      this._parser = h2;
      this._parseBuffer = new Uint32Array(4096);
      this._stringDecoder = new er();
      this._utf8Decoder = new tr();
      this._windowTitle = "";
      this._iconName = "";
      this._windowTitleStack = [];
      this._iconNameStack = [];
      this._curAttrData = X.clone();
      this._eraseAttrDataInternal = X.clone();
      this._onRequestBell = this._register(new v2());
      this.onRequestBell = this._onRequestBell.event;
      this._onRequestRefreshRows = this._register(new v2());
      this.onRequestRefreshRows = this._onRequestRefreshRows.event;
      this._onRequestReset = this._register(new v2());
      this.onRequestReset = this._onRequestReset.event;
      this._onRequestSendFocus = this._register(new v2());
      this.onRequestSendFocus = this._onRequestSendFocus.event;
      this._onRequestSyncScrollBar = this._register(new v2());
      this.onRequestSyncScrollBar = this._onRequestSyncScrollBar.event;
      this._onRequestWindowsOptionsReport = this._register(new v2());
      this.onRequestWindowsOptionsReport = this._onRequestWindowsOptionsReport.event;
      this._onA11yChar = this._register(new v2());
      this.onA11yChar = this._onA11yChar.event;
      this._onA11yTab = this._register(new v2());
      this.onA11yTab = this._onA11yTab.event;
      this._onCursorMove = this._register(new v2());
      this.onCursorMove = this._onCursorMove.event;
      this._onLineFeed = this._register(new v2());
      this.onLineFeed = this._onLineFeed.event;
      this._onScroll = this._register(new v2());
      this.onScroll = this._onScroll.event;
      this._onTitleChange = this._register(new v2());
      this.onTitleChange = this._onTitleChange.event;
      this._onColor = this._register(new v2());
      this.onColor = this._onColor.event;
      this._parseStack = { paused: false, cursorStartX: 0, cursorStartY: 0, decodedLength: 0, position: 0 };
      this._specialColors = [256, 257, 258];
      this._register(this._parser), this._dirtyRowTracker = new Zi(this._bufferService), this._activeBuffer = this._bufferService.buffer, this._register(this._bufferService.buffers.onBufferActivate((c) => this._activeBuffer = c.activeBuffer)), this._parser.setCsiHandlerFallback((c, d) => {
        this._logService.debug("Unknown CSI code: ", { identifier: this._parser.identToString(c), params: d.toArray() });
      }), this._parser.setEscHandlerFallback((c) => {
        this._logService.debug("Unknown ESC code: ", { identifier: this._parser.identToString(c) });
      }), this._parser.setExecuteHandlerFallback((c) => {
        this._logService.debug("Unknown EXECUTE code: ", { code: c });
      }), this._parser.setOscHandlerFallback((c, d, _2) => {
        this._logService.debug("Unknown OSC code: ", { identifier: c, action: d, data: _2 });
      }), this._parser.setDcsHandlerFallback((c, d, _2) => {
        d === "HOOK" && (_2 = _2.toArray()), this._logService.debug("Unknown DCS code: ", { identifier: this._parser.identToString(c), action: d, payload: _2 });
      }), this._parser.setPrintHandler((c, d, _2) => this.print(c, d, _2)), this._parser.registerCsiHandler({ final: "@" }, (c) => this.insertChars(c)), this._parser.registerCsiHandler({ intermediates: " ", final: "@" }, (c) => this.scrollLeft(c)), this._parser.registerCsiHandler({ final: "A" }, (c) => this.cursorUp(c)), this._parser.registerCsiHandler({ intermediates: " ", final: "A" }, (c) => this.scrollRight(c)), this._parser.registerCsiHandler({ final: "B" }, (c) => this.cursorDown(c)), this._parser.registerCsiHandler({ final: "C" }, (c) => this.cursorForward(c)), this._parser.registerCsiHandler({ final: "D" }, (c) => this.cursorBackward(c)), this._parser.registerCsiHandler({ final: "E" }, (c) => this.cursorNextLine(c)), this._parser.registerCsiHandler({ final: "F" }, (c) => this.cursorPrecedingLine(c)), this._parser.registerCsiHandler({ final: "G" }, (c) => this.cursorCharAbsolute(c)), this._parser.registerCsiHandler({ final: "H" }, (c) => this.cursorPosition(c)), this._parser.registerCsiHandler({ final: "I" }, (c) => this.cursorForwardTab(c)), this._parser.registerCsiHandler({ final: "J" }, (c) => this.eraseInDisplay(c, false)), this._parser.registerCsiHandler({ prefix: "?", final: "J" }, (c) => this.eraseInDisplay(c, true)), this._parser.registerCsiHandler({ final: "K" }, (c) => this.eraseInLine(c, false)), this._parser.registerCsiHandler({ prefix: "?", final: "K" }, (c) => this.eraseInLine(c, true)), this._parser.registerCsiHandler({ final: "L" }, (c) => this.insertLines(c)), this._parser.registerCsiHandler({ final: "M" }, (c) => this.deleteLines(c)), this._parser.registerCsiHandler({ final: "P" }, (c) => this.deleteChars(c)), this._parser.registerCsiHandler({ final: "S" }, (c) => this.scrollUp(c)), this._parser.registerCsiHandler({ final: "T" }, (c) => this.scrollDown(c)), this._parser.registerCsiHandler({ final: "X" }, (c) => this.eraseChars(c)), this._parser.registerCsiHandler({ final: "Z" }, (c) => this.cursorBackwardTab(c)), this._parser.registerCsiHandler({ final: "`" }, (c) => this.charPosAbsolute(c)), this._parser.registerCsiHandler({ final: "a" }, (c) => this.hPositionRelative(c)), this._parser.registerCsiHandler({ final: "b" }, (c) => this.repeatPrecedingCharacter(c)), this._parser.registerCsiHandler({ final: "c" }, (c) => this.sendDeviceAttributesPrimary(c)), this._parser.registerCsiHandler({ prefix: ">", final: "c" }, (c) => this.sendDeviceAttributesSecondary(c)), this._parser.registerCsiHandler({ final: "d" }, (c) => this.linePosAbsolute(c)), this._parser.registerCsiHandler({ final: "e" }, (c) => this.vPositionRelative(c)), this._parser.registerCsiHandler({ final: "f" }, (c) => this.hVPosition(c)), this._parser.registerCsiHandler({ final: "g" }, (c) => this.tabClear(c)), this._parser.registerCsiHandler({ final: "h" }, (c) => this.setMode(c)), this._parser.registerCsiHandler({ prefix: "?", final: "h" }, (c) => this.setModePrivate(c)), this._parser.registerCsiHandler({ final: "l" }, (c) => this.resetMode(c)), this._parser.registerCsiHandler({ prefix: "?", final: "l" }, (c) => this.resetModePrivate(c)), this._parser.registerCsiHandler({ final: "m" }, (c) => this.charAttributes(c)), this._parser.registerCsiHandler({ final: "n" }, (c) => this.deviceStatus(c)), this._parser.registerCsiHandler({ prefix: "?", final: "n" }, (c) => this.deviceStatusPrivate(c)), this._parser.registerCsiHandler({ intermediates: "!", final: "p" }, (c) => this.softReset(c)), this._parser.registerCsiHandler({ intermediates: " ", final: "q" }, (c) => this.setCursorStyle(c)), this._parser.registerCsiHandler({ final: "r" }, (c) => this.setScrollRegion(c)), this._parser.registerCsiHandler({ final: "s" }, (c) => this.saveCursor(c)), this._parser.registerCsiHandler({ final: "t" }, (c) => this.windowOptions(c)), this._parser.registerCsiHandler({ final: "u" }, (c) => this.restoreCursor(c)), this._parser.registerCsiHandler({ intermediates: "'", final: "}" }, (c) => this.insertColumns(c)), this._parser.registerCsiHandler({ intermediates: "'", final: "~" }, (c) => this.deleteColumns(c)), this._parser.registerCsiHandler({ intermediates: '"', final: "q" }, (c) => this.selectProtected(c)), this._parser.registerCsiHandler({ intermediates: "$", final: "p" }, (c) => this.requestMode(c, true)), this._parser.registerCsiHandler({ prefix: "?", intermediates: "$", final: "p" }, (c) => this.requestMode(c, false)), this._parser.setExecuteHandler(b.BEL, () => this.bell()), this._parser.setExecuteHandler(b.LF, () => this.lineFeed()), this._parser.setExecuteHandler(b.VT, () => this.lineFeed()), this._parser.setExecuteHandler(b.FF, () => this.lineFeed()), this._parser.setExecuteHandler(b.CR, () => this.carriageReturn()), this._parser.setExecuteHandler(b.BS, () => this.backspace()), this._parser.setExecuteHandler(b.HT, () => this.tab()), this._parser.setExecuteHandler(b.SO, () => this.shiftOut()), this._parser.setExecuteHandler(b.SI, () => this.shiftIn()), this._parser.setExecuteHandler(Ai.IND, () => this.index()), this._parser.setExecuteHandler(Ai.NEL, () => this.nextLine()), this._parser.setExecuteHandler(Ai.HTS, () => this.tabSet()), this._parser.registerOscHandler(0, new pe((c) => (this.setTitle(c), this.setIconName(c), true))), this._parser.registerOscHandler(1, new pe((c) => this.setIconName(c))), this._parser.registerOscHandler(2, new pe((c) => this.setTitle(c))), this._parser.registerOscHandler(4, new pe((c) => this.setOrReportIndexedColor(c))), this._parser.registerOscHandler(8, new pe((c) => this.setHyperlink(c))), this._parser.registerOscHandler(10, new pe((c) => this.setOrReportFgColor(c))), this._parser.registerOscHandler(11, new pe((c) => this.setOrReportBgColor(c))), this._parser.registerOscHandler(12, new pe((c) => this.setOrReportCursorColor(c))), this._parser.registerOscHandler(104, new pe((c) => this.restoreIndexedColor(c))), this._parser.registerOscHandler(110, new pe((c) => this.restoreFgColor(c))), this._parser.registerOscHandler(111, new pe((c) => this.restoreBgColor(c))), this._parser.registerOscHandler(112, new pe((c) => this.restoreCursorColor(c))), this._parser.registerEscHandler({ final: "7" }, () => this.saveCursor()), this._parser.registerEscHandler({ final: "8" }, () => this.restoreCursor()), this._parser.registerEscHandler({ final: "D" }, () => this.index()), this._parser.registerEscHandler({ final: "E" }, () => this.nextLine()), this._parser.registerEscHandler({ final: "H" }, () => this.tabSet()), this._parser.registerEscHandler({ final: "M" }, () => this.reverseIndex()), this._parser.registerEscHandler({ final: "=" }, () => this.keypadApplicationMode()), this._parser.registerEscHandler({ final: ">" }, () => this.keypadNumericMode()), this._parser.registerEscHandler({ final: "c" }, () => this.fullReset()), this._parser.registerEscHandler({ final: "n" }, () => this.setgLevel(2)), this._parser.registerEscHandler({ final: "o" }, () => this.setgLevel(3)), this._parser.registerEscHandler({ final: "|" }, () => this.setgLevel(3)), this._parser.registerEscHandler({ final: "}" }, () => this.setgLevel(2)), this._parser.registerEscHandler({ final: "~" }, () => this.setgLevel(1)), this._parser.registerEscHandler({ intermediates: "%", final: "@" }, () => this.selectDefaultCharset()), this._parser.registerEscHandler({ intermediates: "%", final: "G" }, () => this.selectDefaultCharset());
      for (let c in ne) this._parser.registerEscHandler({ intermediates: "(", final: c }, () => this.selectCharset("(" + c)), this._parser.registerEscHandler({ intermediates: ")", final: c }, () => this.selectCharset(")" + c)), this._parser.registerEscHandler({ intermediates: "*", final: c }, () => this.selectCharset("*" + c)), this._parser.registerEscHandler({ intermediates: "+", final: c }, () => this.selectCharset("+" + c)), this._parser.registerEscHandler({ intermediates: "-", final: c }, () => this.selectCharset("-" + c)), this._parser.registerEscHandler({ intermediates: ".", final: c }, () => this.selectCharset("." + c)), this._parser.registerEscHandler({ intermediates: "/", final: c }, () => this.selectCharset("/" + c));
      this._parser.registerEscHandler({ intermediates: "#", final: "8" }, () => this.screenAlignmentPattern()), this._parser.setErrorHandler((c) => (this._logService.error("Parsing error: ", c), c)), this._parser.registerDcsHandler({ intermediates: "$", final: "q" }, new Xi((c, d) => this.requestStatusString(c, d)));
    }
    getAttrData() {
      return this._curAttrData;
    }
    _preserveStack(e, i, r, n) {
      this._parseStack.paused = true, this._parseStack.cursorStartX = e, this._parseStack.cursorStartY = i, this._parseStack.decodedLength = r, this._parseStack.position = n;
    }
    _logSlowResolvingAsync(e) {
      this._logService.logLevel <= 3 && Promise.race([e, new Promise((i, r) => setTimeout(() => r("#SLOW_TIMEOUT"), vl))]).catch((i) => {
        if (i !== "#SLOW_TIMEOUT") throw i;
        console.warn(`async parser handler taking longer than ${vl} ms`);
      });
    }
    _getCurrentLinkId() {
      return this._curAttrData.extended.urlId;
    }
    parse(e, i) {
      let r, n = this._activeBuffer.x, o2 = this._activeBuffer.y, l = 0, a = this._parseStack.paused;
      if (a) {
        if (r = this._parser.parse(this._parseBuffer, this._parseStack.decodedLength, i)) return this._logSlowResolvingAsync(r), r;
        n = this._parseStack.cursorStartX, o2 = this._parseStack.cursorStartY, this._parseStack.paused = false, e.length > ut && (l = this._parseStack.position + ut);
      }
      if (this._logService.logLevel <= 1 && this._logService.debug(`parsing data ${typeof e == "string" ? ` "${e}"` : ` "${Array.prototype.map.call(e, (c) => String.fromCharCode(c)).join("")}"`}`), this._logService.logLevel === 0 && this._logService.trace("parsing data (codes)", typeof e == "string" ? e.split("").map((c) => c.charCodeAt(0)) : e), this._parseBuffer.length < e.length && this._parseBuffer.length < ut && (this._parseBuffer = new Uint32Array(Math.min(e.length, ut))), a || this._dirtyRowTracker.clearRange(), e.length > ut) for (let c = l; c < e.length; c += ut) {
        let d = c + ut < e.length ? c + ut : e.length, _2 = typeof e == "string" ? this._stringDecoder.decode(e.substring(c, d), this._parseBuffer) : this._utf8Decoder.decode(e.subarray(c, d), this._parseBuffer);
        if (r = this._parser.parse(this._parseBuffer, _2)) return this._preserveStack(n, o2, _2, c), this._logSlowResolvingAsync(r), r;
      }
      else if (!a) {
        let c = typeof e == "string" ? this._stringDecoder.decode(e, this._parseBuffer) : this._utf8Decoder.decode(e, this._parseBuffer);
        if (r = this._parser.parse(this._parseBuffer, c)) return this._preserveStack(n, o2, c, 0), this._logSlowResolvingAsync(r), r;
      }
      (this._activeBuffer.x !== n || this._activeBuffer.y !== o2) && this._onCursorMove.fire();
      let u = this._dirtyRowTracker.end + (this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp), h2 = this._dirtyRowTracker.start + (this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp);
      h2 < this._bufferService.rows && this._onRequestRefreshRows.fire({ start: Math.min(h2, this._bufferService.rows - 1), end: Math.min(u, this._bufferService.rows - 1) });
    }
    print(e, i, r) {
      let n, o2, l = this._charsetService.charset, a = this._optionsService.rawOptions.screenReaderMode, u = this._bufferService.cols, h2 = this._coreService.decPrivateModes.wraparound, c = this._coreService.modes.insertMode, d = this._curAttrData, _2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
      this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._activeBuffer.x && r - i > 0 && _2.getWidth(this._activeBuffer.x - 1) === 2 && _2.setCellFromCodepoint(this._activeBuffer.x - 1, 0, 1, d);
      let p = this._parser.precedingJoinState;
      for (let m = i; m < r; ++m) {
        if (n = e[m], n < 127 && l) {
          let O = l[String.fromCharCode(n)];
          O && (n = O.charCodeAt(0));
        }
        let f = this._unicodeService.charProperties(n, p);
        o2 = Ae.extractWidth(f);
        let A = Ae.extractShouldJoin(f), R = A ? Ae.extractWidth(p) : 0;
        if (p = f, a && this._onA11yChar.fire(Ce(n)), this._getCurrentLinkId() && this._oscLinkService.addLineToLink(this._getCurrentLinkId(), this._activeBuffer.ybase + this._activeBuffer.y), this._activeBuffer.x + o2 - R > u) {
          if (h2) {
            let O = _2, I = this._activeBuffer.x - R;
            for (this._activeBuffer.x = R, this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData(), true)) : (this._activeBuffer.y >= this._bufferService.rows && (this._activeBuffer.y = this._bufferService.rows - 1), this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = true), _2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y), R > 0 && _2 instanceof Ze && _2.copyCellsFrom(O, I, 0, R, false); I < u; ) O.setCellFromCodepoint(I++, 0, 1, d);
          } else if (this._activeBuffer.x = u - 1, o2 === 2) continue;
        }
        if (A && this._activeBuffer.x) {
          let O = _2.getWidth(this._activeBuffer.x - 1) ? 1 : 2;
          _2.addCodepointToCell(this._activeBuffer.x - O, n, o2);
          for (let I = o2 - R; --I >= 0; ) _2.setCellFromCodepoint(this._activeBuffer.x++, 0, 0, d);
          continue;
        }
        if (c && (_2.insertCells(this._activeBuffer.x, o2 - R, this._activeBuffer.getNullCell(d)), _2.getWidth(u - 1) === 2 && _2.setCellFromCodepoint(u - 1, 0, 1, d)), _2.setCellFromCodepoint(this._activeBuffer.x++, n, o2, d), o2 > 0) for (; --o2; ) _2.setCellFromCodepoint(this._activeBuffer.x++, 0, 0, d);
      }
      this._parser.precedingJoinState = p, this._activeBuffer.x < u && r - i > 0 && _2.getWidth(this._activeBuffer.x) === 0 && !_2.hasContent(this._activeBuffer.x) && _2.setCellFromCodepoint(this._activeBuffer.x, 0, 1, d), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
    }
    registerCsiHandler(e, i) {
      return e.final === "t" && !e.prefix && !e.intermediates ? this._parser.registerCsiHandler(e, (r) => bl(r.params[0], this._optionsService.rawOptions.windowOptions) ? i(r) : true) : this._parser.registerCsiHandler(e, i);
    }
    registerDcsHandler(e, i) {
      return this._parser.registerDcsHandler(e, new Xi(i));
    }
    registerEscHandler(e, i) {
      return this._parser.registerEscHandler(e, i);
    }
    registerOscHandler(e, i) {
      return this._parser.registerOscHandler(e, new pe(i));
    }
    bell() {
      return this._onRequestBell.fire(), true;
    }
    lineFeed() {
      return this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._optionsService.rawOptions.convertEol && (this._activeBuffer.x = 0), this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData())) : this._activeBuffer.y >= this._bufferService.rows ? this._activeBuffer.y = this._bufferService.rows - 1 : this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = false, this._activeBuffer.x >= this._bufferService.cols && this._activeBuffer.x--, this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._onLineFeed.fire(), true;
    }
    carriageReturn() {
      return this._activeBuffer.x = 0, true;
    }
    backspace() {
      if (!this._coreService.decPrivateModes.reverseWraparound) return this._restrictCursor(), this._activeBuffer.x > 0 && this._activeBuffer.x--, true;
      if (this._restrictCursor(this._bufferService.cols), this._activeBuffer.x > 0) this._activeBuffer.x--;
      else if (this._activeBuffer.x === 0 && this._activeBuffer.y > this._activeBuffer.scrollTop && this._activeBuffer.y <= this._activeBuffer.scrollBottom && this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y)?.isWrapped) {
        this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = false, this._activeBuffer.y--, this._activeBuffer.x = this._bufferService.cols - 1;
        let e = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
        e.hasWidth(this._activeBuffer.x) && !e.hasContent(this._activeBuffer.x) && this._activeBuffer.x--;
      }
      return this._restrictCursor(), true;
    }
    tab() {
      if (this._activeBuffer.x >= this._bufferService.cols) return true;
      let e = this._activeBuffer.x;
      return this._activeBuffer.x = this._activeBuffer.nextStop(), this._optionsService.rawOptions.screenReaderMode && this._onA11yTab.fire(this._activeBuffer.x - e), true;
    }
    shiftOut() {
      return this._charsetService.setgLevel(1), true;
    }
    shiftIn() {
      return this._charsetService.setgLevel(0), true;
    }
    _restrictCursor(e = this._bufferService.cols - 1) {
      this._activeBuffer.x = Math.min(e, Math.max(0, this._activeBuffer.x)), this._activeBuffer.y = this._coreService.decPrivateModes.origin ? Math.min(this._activeBuffer.scrollBottom, Math.max(this._activeBuffer.scrollTop, this._activeBuffer.y)) : Math.min(this._bufferService.rows - 1, Math.max(0, this._activeBuffer.y)), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
    }
    _setCursor(e, i) {
      this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._coreService.decPrivateModes.origin ? (this._activeBuffer.x = e, this._activeBuffer.y = this._activeBuffer.scrollTop + i) : (this._activeBuffer.x = e, this._activeBuffer.y = i), this._restrictCursor(), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
    }
    _moveCursor(e, i) {
      this._restrictCursor(), this._setCursor(this._activeBuffer.x + e, this._activeBuffer.y + i);
    }
    cursorUp(e) {
      let i = this._activeBuffer.y - this._activeBuffer.scrollTop;
      return i >= 0 ? this._moveCursor(0, -Math.min(i, e.params[0] || 1)) : this._moveCursor(0, -(e.params[0] || 1)), true;
    }
    cursorDown(e) {
      let i = this._activeBuffer.scrollBottom - this._activeBuffer.y;
      return i >= 0 ? this._moveCursor(0, Math.min(i, e.params[0] || 1)) : this._moveCursor(0, e.params[0] || 1), true;
    }
    cursorForward(e) {
      return this._moveCursor(e.params[0] || 1, 0), true;
    }
    cursorBackward(e) {
      return this._moveCursor(-(e.params[0] || 1), 0), true;
    }
    cursorNextLine(e) {
      return this.cursorDown(e), this._activeBuffer.x = 0, true;
    }
    cursorPrecedingLine(e) {
      return this.cursorUp(e), this._activeBuffer.x = 0, true;
    }
    cursorCharAbsolute(e) {
      return this._setCursor((e.params[0] || 1) - 1, this._activeBuffer.y), true;
    }
    cursorPosition(e) {
      return this._setCursor(e.length >= 2 ? (e.params[1] || 1) - 1 : 0, (e.params[0] || 1) - 1), true;
    }
    charPosAbsolute(e) {
      return this._setCursor((e.params[0] || 1) - 1, this._activeBuffer.y), true;
    }
    hPositionRelative(e) {
      return this._moveCursor(e.params[0] || 1, 0), true;
    }
    linePosAbsolute(e) {
      return this._setCursor(this._activeBuffer.x, (e.params[0] || 1) - 1), true;
    }
    vPositionRelative(e) {
      return this._moveCursor(0, e.params[0] || 1), true;
    }
    hVPosition(e) {
      return this.cursorPosition(e), true;
    }
    tabClear(e) {
      let i = e.params[0];
      return i === 0 ? delete this._activeBuffer.tabs[this._activeBuffer.x] : i === 3 && (this._activeBuffer.tabs = {}), true;
    }
    cursorForwardTab(e) {
      if (this._activeBuffer.x >= this._bufferService.cols) return true;
      let i = e.params[0] || 1;
      for (; i--; ) this._activeBuffer.x = this._activeBuffer.nextStop();
      return true;
    }
    cursorBackwardTab(e) {
      if (this._activeBuffer.x >= this._bufferService.cols) return true;
      let i = e.params[0] || 1;
      for (; i--; ) this._activeBuffer.x = this._activeBuffer.prevStop();
      return true;
    }
    selectProtected(e) {
      let i = e.params[0];
      return i === 1 && (this._curAttrData.bg |= 536870912), (i === 2 || i === 0) && (this._curAttrData.bg &= -536870913), true;
    }
    _eraseInBufferLine(e, i, r, n = false, o2 = false) {
      let l = this._activeBuffer.lines.get(this._activeBuffer.ybase + e);
      l.replaceCells(i, r, this._activeBuffer.getNullCell(this._eraseAttrData()), o2), n && (l.isWrapped = false);
    }
    _resetBufferLine(e, i = false) {
      let r = this._activeBuffer.lines.get(this._activeBuffer.ybase + e);
      r && (r.fill(this._activeBuffer.getNullCell(this._eraseAttrData()), i), this._bufferService.buffer.clearMarkers(this._activeBuffer.ybase + e), r.isWrapped = false);
    }
    eraseInDisplay(e, i = false) {
      this._restrictCursor(this._bufferService.cols);
      let r;
      switch (e.params[0]) {
        case 0:
          for (r = this._activeBuffer.y, this._dirtyRowTracker.markDirty(r), this._eraseInBufferLine(r++, this._activeBuffer.x, this._bufferService.cols, this._activeBuffer.x === 0, i); r < this._bufferService.rows; r++) this._resetBufferLine(r, i);
          this._dirtyRowTracker.markDirty(r);
          break;
        case 1:
          for (r = this._activeBuffer.y, this._dirtyRowTracker.markDirty(r), this._eraseInBufferLine(r, 0, this._activeBuffer.x + 1, true, i), this._activeBuffer.x + 1 >= this._bufferService.cols && (this._activeBuffer.lines.get(r + 1).isWrapped = false); r--; ) this._resetBufferLine(r, i);
          this._dirtyRowTracker.markDirty(0);
          break;
        case 2:
          if (this._optionsService.rawOptions.scrollOnEraseInDisplay) {
            for (r = this._bufferService.rows, this._dirtyRowTracker.markRangeDirty(0, r - 1); r-- && !this._activeBuffer.lines.get(this._activeBuffer.ybase + r)?.getTrimmedLength(); ) ;
            for (; r >= 0; r--) this._bufferService.scroll(this._eraseAttrData());
          } else {
            for (r = this._bufferService.rows, this._dirtyRowTracker.markDirty(r - 1); r--; ) this._resetBufferLine(r, i);
            this._dirtyRowTracker.markDirty(0);
          }
          break;
        case 3:
          let n = this._activeBuffer.lines.length - this._bufferService.rows;
          n > 0 && (this._activeBuffer.lines.trimStart(n), this._activeBuffer.ybase = Math.max(this._activeBuffer.ybase - n, 0), this._activeBuffer.ydisp = Math.max(this._activeBuffer.ydisp - n, 0), this._onScroll.fire(0));
          break;
      }
      return true;
    }
    eraseInLine(e, i = false) {
      switch (this._restrictCursor(this._bufferService.cols), e.params[0]) {
        case 0:
          this._eraseInBufferLine(this._activeBuffer.y, this._activeBuffer.x, this._bufferService.cols, this._activeBuffer.x === 0, i);
          break;
        case 1:
          this._eraseInBufferLine(this._activeBuffer.y, 0, this._activeBuffer.x + 1, false, i);
          break;
        case 2:
          this._eraseInBufferLine(this._activeBuffer.y, 0, this._bufferService.cols, true, i);
          break;
      }
      return this._dirtyRowTracker.markDirty(this._activeBuffer.y), true;
    }
    insertLines(e) {
      this._restrictCursor();
      let i = e.params[0] || 1;
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let r = this._activeBuffer.ybase + this._activeBuffer.y, n = this._bufferService.rows - 1 - this._activeBuffer.scrollBottom, o2 = this._bufferService.rows - 1 + this._activeBuffer.ybase - n + 1;
      for (; i--; ) this._activeBuffer.lines.splice(o2 - 1, 1), this._activeBuffer.lines.splice(r, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.y, this._activeBuffer.scrollBottom), this._activeBuffer.x = 0, true;
    }
    deleteLines(e) {
      this._restrictCursor();
      let i = e.params[0] || 1;
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let r = this._activeBuffer.ybase + this._activeBuffer.y, n;
      for (n = this._bufferService.rows - 1 - this._activeBuffer.scrollBottom, n = this._bufferService.rows - 1 + this._activeBuffer.ybase - n; i--; ) this._activeBuffer.lines.splice(r, 1), this._activeBuffer.lines.splice(n, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.y, this._activeBuffer.scrollBottom), this._activeBuffer.x = 0, true;
    }
    insertChars(e) {
      this._restrictCursor();
      let i = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
      return i && (i.insertCells(this._activeBuffer.x, e.params[0] || 1, this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
    }
    deleteChars(e) {
      this._restrictCursor();
      let i = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
      return i && (i.deleteCells(this._activeBuffer.x, e.params[0] || 1, this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
    }
    scrollUp(e) {
      let i = e.params[0] || 1;
      for (; i--; ) this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollTop, 1), this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollBottom, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    scrollDown(e) {
      let i = e.params[0] || 1;
      for (; i--; ) this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollBottom, 1), this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollTop, 0, this._activeBuffer.getBlankLine(X));
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    scrollLeft(e) {
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let i = e.params[0] || 1;
      for (let r = this._activeBuffer.scrollTop; r <= this._activeBuffer.scrollBottom; ++r) {
        let n = this._activeBuffer.lines.get(this._activeBuffer.ybase + r);
        n.deleteCells(0, i, this._activeBuffer.getNullCell(this._eraseAttrData())), n.isWrapped = false;
      }
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    scrollRight(e) {
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let i = e.params[0] || 1;
      for (let r = this._activeBuffer.scrollTop; r <= this._activeBuffer.scrollBottom; ++r) {
        let n = this._activeBuffer.lines.get(this._activeBuffer.ybase + r);
        n.insertCells(0, i, this._activeBuffer.getNullCell(this._eraseAttrData())), n.isWrapped = false;
      }
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    insertColumns(e) {
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let i = e.params[0] || 1;
      for (let r = this._activeBuffer.scrollTop; r <= this._activeBuffer.scrollBottom; ++r) {
        let n = this._activeBuffer.lines.get(this._activeBuffer.ybase + r);
        n.insertCells(this._activeBuffer.x, i, this._activeBuffer.getNullCell(this._eraseAttrData())), n.isWrapped = false;
      }
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    deleteColumns(e) {
      if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
      let i = e.params[0] || 1;
      for (let r = this._activeBuffer.scrollTop; r <= this._activeBuffer.scrollBottom; ++r) {
        let n = this._activeBuffer.lines.get(this._activeBuffer.ybase + r);
        n.deleteCells(this._activeBuffer.x, i, this._activeBuffer.getNullCell(this._eraseAttrData())), n.isWrapped = false;
      }
      return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
    }
    eraseChars(e) {
      this._restrictCursor();
      let i = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
      return i && (i.replaceCells(this._activeBuffer.x, this._activeBuffer.x + (e.params[0] || 1), this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
    }
    repeatPrecedingCharacter(e) {
      let i = this._parser.precedingJoinState;
      if (!i) return true;
      let r = e.params[0] || 1, n = Ae.extractWidth(i), o2 = this._activeBuffer.x - n, a = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).getString(o2), u = new Uint32Array(a.length * r), h2 = 0;
      for (let d = 0; d < a.length; ) {
        let _2 = a.codePointAt(d) || 0;
        u[h2++] = _2, d += _2 > 65535 ? 2 : 1;
      }
      let c = h2;
      for (let d = 1; d < r; ++d) u.copyWithin(c, 0, h2), c += h2;
      return this.print(u, 0, c), true;
    }
    sendDeviceAttributesPrimary(e) {
      return e.params[0] > 0 || (this._is("xterm") || this._is("rxvt-unicode") || this._is("screen") ? this._coreService.triggerDataEvent(b.ESC + "[?1;2c") : this._is("linux") && this._coreService.triggerDataEvent(b.ESC + "[?6c")), true;
    }
    sendDeviceAttributesSecondary(e) {
      return e.params[0] > 0 || (this._is("xterm") ? this._coreService.triggerDataEvent(b.ESC + "[>0;276;0c") : this._is("rxvt-unicode") ? this._coreService.triggerDataEvent(b.ESC + "[>85;95;0c") : this._is("linux") ? this._coreService.triggerDataEvent(e.params[0] + "c") : this._is("screen") && this._coreService.triggerDataEvent(b.ESC + "[>83;40003;0c")), true;
    }
    _is(e) {
      return (this._optionsService.rawOptions.termName + "").indexOf(e) === 0;
    }
    setMode(e) {
      for (let i = 0; i < e.length; i++) switch (e.params[i]) {
        case 4:
          this._coreService.modes.insertMode = true;
          break;
        case 20:
          this._optionsService.options.convertEol = true;
          break;
      }
      return true;
    }
    setModePrivate(e) {
      for (let i = 0; i < e.length; i++) switch (e.params[i]) {
        case 1:
          this._coreService.decPrivateModes.applicationCursorKeys = true;
          break;
        case 2:
          this._charsetService.setgCharset(0, Je), this._charsetService.setgCharset(1, Je), this._charsetService.setgCharset(2, Je), this._charsetService.setgCharset(3, Je);
          break;
        case 3:
          this._optionsService.rawOptions.windowOptions.setWinLines && (this._bufferService.resize(132, this._bufferService.rows), this._onRequestReset.fire());
          break;
        case 6:
          this._coreService.decPrivateModes.origin = true, this._setCursor(0, 0);
          break;
        case 7:
          this._coreService.decPrivateModes.wraparound = true;
          break;
        case 12:
          this._optionsService.options.cursorBlink = true;
          break;
        case 45:
          this._coreService.decPrivateModes.reverseWraparound = true;
          break;
        case 66:
          this._logService.debug("Serial port requested application keypad."), this._coreService.decPrivateModes.applicationKeypad = true, this._onRequestSyncScrollBar.fire();
          break;
        case 9:
          this._coreMouseService.activeProtocol = "X10";
          break;
        case 1e3:
          this._coreMouseService.activeProtocol = "VT200";
          break;
        case 1002:
          this._coreMouseService.activeProtocol = "DRAG";
          break;
        case 1003:
          this._coreMouseService.activeProtocol = "ANY";
          break;
        case 1004:
          this._coreService.decPrivateModes.sendFocus = true, this._onRequestSendFocus.fire();
          break;
        case 1005:
          this._logService.debug("DECSET 1005 not supported (see #2507)");
          break;
        case 1006:
          this._coreMouseService.activeEncoding = "SGR";
          break;
        case 1015:
          this._logService.debug("DECSET 1015 not supported (see #2507)");
          break;
        case 1016:
          this._coreMouseService.activeEncoding = "SGR_PIXELS";
          break;
        case 25:
          this._coreService.isCursorHidden = false;
          break;
        case 1048:
          this.saveCursor();
          break;
        case 1049:
          this.saveCursor();
        case 47:
        case 1047:
          this._bufferService.buffers.activateAltBuffer(this._eraseAttrData()), this._coreService.isCursorInitialized = true, this._onRequestRefreshRows.fire(void 0), this._onRequestSyncScrollBar.fire();
          break;
        case 2004:
          this._coreService.decPrivateModes.bracketedPasteMode = true;
          break;
        case 2026:
          this._coreService.decPrivateModes.synchronizedOutput = true;
          break;
      }
      return true;
    }
    resetMode(e) {
      for (let i = 0; i < e.length; i++) switch (e.params[i]) {
        case 4:
          this._coreService.modes.insertMode = false;
          break;
        case 20:
          this._optionsService.options.convertEol = false;
          break;
      }
      return true;
    }
    resetModePrivate(e) {
      for (let i = 0; i < e.length; i++) switch (e.params[i]) {
        case 1:
          this._coreService.decPrivateModes.applicationCursorKeys = false;
          break;
        case 3:
          this._optionsService.rawOptions.windowOptions.setWinLines && (this._bufferService.resize(80, this._bufferService.rows), this._onRequestReset.fire());
          break;
        case 6:
          this._coreService.decPrivateModes.origin = false, this._setCursor(0, 0);
          break;
        case 7:
          this._coreService.decPrivateModes.wraparound = false;
          break;
        case 12:
          this._optionsService.options.cursorBlink = false;
          break;
        case 45:
          this._coreService.decPrivateModes.reverseWraparound = false;
          break;
        case 66:
          this._logService.debug("Switching back to normal keypad."), this._coreService.decPrivateModes.applicationKeypad = false, this._onRequestSyncScrollBar.fire();
          break;
        case 9:
        case 1e3:
        case 1002:
        case 1003:
          this._coreMouseService.activeProtocol = "NONE";
          break;
        case 1004:
          this._coreService.decPrivateModes.sendFocus = false;
          break;
        case 1005:
          this._logService.debug("DECRST 1005 not supported (see #2507)");
          break;
        case 1006:
          this._coreMouseService.activeEncoding = "DEFAULT";
          break;
        case 1015:
          this._logService.debug("DECRST 1015 not supported (see #2507)");
          break;
        case 1016:
          this._coreMouseService.activeEncoding = "DEFAULT";
          break;
        case 25:
          this._coreService.isCursorHidden = true;
          break;
        case 1048:
          this.restoreCursor();
          break;
        case 1049:
        case 47:
        case 1047:
          this._bufferService.buffers.activateNormalBuffer(), e.params[i] === 1049 && this.restoreCursor(), this._coreService.isCursorInitialized = true, this._onRequestRefreshRows.fire(void 0), this._onRequestSyncScrollBar.fire();
          break;
        case 2004:
          this._coreService.decPrivateModes.bracketedPasteMode = false;
          break;
        case 2026:
          this._coreService.decPrivateModes.synchronizedOutput = false, this._onRequestRefreshRows.fire(void 0);
          break;
      }
      return true;
    }
    requestMode(e, i) {
      let r;
      ((P) => (P[P.NOT_RECOGNIZED = 0] = "NOT_RECOGNIZED", P[P.SET = 1] = "SET", P[P.RESET = 2] = "RESET", P[P.PERMANENTLY_SET = 3] = "PERMANENTLY_SET", P[P.PERMANENTLY_RESET = 4] = "PERMANENTLY_RESET"))(r ||= {});
      let n = this._coreService.decPrivateModes, { activeProtocol: o2, activeEncoding: l } = this._coreMouseService, a = this._coreService, { buffers: u, cols: h2 } = this._bufferService, { active: c, alt: d } = u, _2 = this._optionsService.rawOptions, p = (A, R) => (a.triggerDataEvent(`${b.ESC}[${i ? "" : "?"}${A};${R}$y`), true), m = (A) => A ? 1 : 2, f = e.params[0];
      return i ? f === 2 ? p(f, 4) : f === 4 ? p(f, m(a.modes.insertMode)) : f === 12 ? p(f, 3) : f === 20 ? p(f, m(_2.convertEol)) : p(f, 0) : f === 1 ? p(f, m(n.applicationCursorKeys)) : f === 3 ? p(f, _2.windowOptions.setWinLines ? h2 === 80 ? 2 : h2 === 132 ? 1 : 0 : 0) : f === 6 ? p(f, m(n.origin)) : f === 7 ? p(f, m(n.wraparound)) : f === 8 ? p(f, 3) : f === 9 ? p(f, m(o2 === "X10")) : f === 12 ? p(f, m(_2.cursorBlink)) : f === 25 ? p(f, m(!a.isCursorHidden)) : f === 45 ? p(f, m(n.reverseWraparound)) : f === 66 ? p(f, m(n.applicationKeypad)) : f === 67 ? p(f, 4) : f === 1e3 ? p(f, m(o2 === "VT200")) : f === 1002 ? p(f, m(o2 === "DRAG")) : f === 1003 ? p(f, m(o2 === "ANY")) : f === 1004 ? p(f, m(n.sendFocus)) : f === 1005 ? p(f, 4) : f === 1006 ? p(f, m(l === "SGR")) : f === 1015 ? p(f, 4) : f === 1016 ? p(f, m(l === "SGR_PIXELS")) : f === 1048 ? p(f, 1) : f === 47 || f === 1047 || f === 1049 ? p(f, m(c === d)) : f === 2004 ? p(f, m(n.bracketedPasteMode)) : f === 2026 ? p(f, m(n.synchronizedOutput)) : p(f, 0);
    }
    _updateAttrColor(e, i, r, n, o2) {
      return i === 2 ? (e |= 50331648, e &= -16777216, e |= De.fromColorRGB([r, n, o2])) : i === 5 && (e &= -50331904, e |= 33554432 | r & 255), e;
    }
    _extractColor(e, i, r) {
      let n = [0, 0, -1, 0, 0, 0], o2 = 0, l = 0;
      do {
        if (n[l + o2] = e.params[i + l], e.hasSubParams(i + l)) {
          let a = e.getSubParams(i + l), u = 0;
          do
            n[1] === 5 && (o2 = 1), n[l + u + 1 + o2] = a[u];
          while (++u < a.length && u + l + 1 + o2 < n.length);
          break;
        }
        if (n[1] === 5 && l + o2 >= 2 || n[1] === 2 && l + o2 >= 5) break;
        n[1] && (o2 = 1);
      } while (++l + i < e.length && l + o2 < n.length);
      for (let a = 2; a < n.length; ++a) n[a] === -1 && (n[a] = 0);
      switch (n[0]) {
        case 38:
          r.fg = this._updateAttrColor(r.fg, n[1], n[3], n[4], n[5]);
          break;
        case 48:
          r.bg = this._updateAttrColor(r.bg, n[1], n[3], n[4], n[5]);
          break;
        case 58:
          r.extended = r.extended.clone(), r.extended.underlineColor = this._updateAttrColor(r.extended.underlineColor, n[1], n[3], n[4], n[5]);
      }
      return l;
    }
    _processUnderline(e, i) {
      i.extended = i.extended.clone(), (!~e || e > 5) && (e = 1), i.extended.underlineStyle = e, i.fg |= 268435456, e === 0 && (i.fg &= -268435457), i.updateExtended();
    }
    _processSGR0(e) {
      e.fg = X.fg, e.bg = X.bg, e.extended = e.extended.clone(), e.extended.underlineStyle = 0, e.extended.underlineColor &= -67108864, e.updateExtended();
    }
    charAttributes(e) {
      if (e.length === 1 && e.params[0] === 0) return this._processSGR0(this._curAttrData), true;
      let i = e.length, r, n = this._curAttrData;
      for (let o2 = 0; o2 < i; o2++) r = e.params[o2], r >= 30 && r <= 37 ? (n.fg &= -50331904, n.fg |= 16777216 | r - 30) : r >= 40 && r <= 47 ? (n.bg &= -50331904, n.bg |= 16777216 | r - 40) : r >= 90 && r <= 97 ? (n.fg &= -50331904, n.fg |= 16777216 | r - 90 | 8) : r >= 100 && r <= 107 ? (n.bg &= -50331904, n.bg |= 16777216 | r - 100 | 8) : r === 0 ? this._processSGR0(n) : r === 1 ? n.fg |= 134217728 : r === 3 ? n.bg |= 67108864 : r === 4 ? (n.fg |= 268435456, this._processUnderline(e.hasSubParams(o2) ? e.getSubParams(o2)[0] : 1, n)) : r === 5 ? n.fg |= 536870912 : r === 7 ? n.fg |= 67108864 : r === 8 ? n.fg |= 1073741824 : r === 9 ? n.fg |= 2147483648 : r === 2 ? n.bg |= 134217728 : r === 21 ? this._processUnderline(2, n) : r === 22 ? (n.fg &= -134217729, n.bg &= -134217729) : r === 23 ? n.bg &= -67108865 : r === 24 ? (n.fg &= -268435457, this._processUnderline(0, n)) : r === 25 ? n.fg &= -536870913 : r === 27 ? n.fg &= -67108865 : r === 28 ? n.fg &= -1073741825 : r === 29 ? n.fg &= 2147483647 : r === 39 ? (n.fg &= -67108864, n.fg |= X.fg & 16777215) : r === 49 ? (n.bg &= -67108864, n.bg |= X.bg & 16777215) : r === 38 || r === 48 || r === 58 ? o2 += this._extractColor(e, o2, n) : r === 53 ? n.bg |= 1073741824 : r === 55 ? n.bg &= -1073741825 : r === 59 ? (n.extended = n.extended.clone(), n.extended.underlineColor = -1, n.updateExtended()) : r === 100 ? (n.fg &= -67108864, n.fg |= X.fg & 16777215, n.bg &= -67108864, n.bg |= X.bg & 16777215) : this._logService.debug("Unknown SGR attribute: %d.", r);
      return true;
    }
    deviceStatus(e) {
      switch (e.params[0]) {
        case 5:
          this._coreService.triggerDataEvent(`${b.ESC}[0n`);
          break;
        case 6:
          let i = this._activeBuffer.y + 1, r = this._activeBuffer.x + 1;
          this._coreService.triggerDataEvent(`${b.ESC}[${i};${r}R`);
          break;
      }
      return true;
    }
    deviceStatusPrivate(e) {
      switch (e.params[0]) {
        case 6:
          let i = this._activeBuffer.y + 1, r = this._activeBuffer.x + 1;
          this._coreService.triggerDataEvent(`${b.ESC}[?${i};${r}R`);
          break;
        case 15:
          break;
        case 25:
          break;
        case 26:
          break;
        case 53:
          break;
      }
      return true;
    }
    softReset(e) {
      return this._coreService.isCursorHidden = false, this._onRequestSyncScrollBar.fire(), this._activeBuffer.scrollTop = 0, this._activeBuffer.scrollBottom = this._bufferService.rows - 1, this._curAttrData = X.clone(), this._coreService.reset(), this._charsetService.reset(), this._activeBuffer.savedX = 0, this._activeBuffer.savedY = this._activeBuffer.ybase, this._activeBuffer.savedCurAttrData.fg = this._curAttrData.fg, this._activeBuffer.savedCurAttrData.bg = this._curAttrData.bg, this._activeBuffer.savedCharset = this._charsetService.charset, this._coreService.decPrivateModes.origin = false, true;
    }
    setCursorStyle(e) {
      let i = e.length === 0 ? 1 : e.params[0];
      if (i === 0) this._coreService.decPrivateModes.cursorStyle = void 0, this._coreService.decPrivateModes.cursorBlink = void 0;
      else {
        switch (i) {
          case 1:
          case 2:
            this._coreService.decPrivateModes.cursorStyle = "block";
            break;
          case 3:
          case 4:
            this._coreService.decPrivateModes.cursorStyle = "underline";
            break;
          case 5:
          case 6:
            this._coreService.decPrivateModes.cursorStyle = "bar";
            break;
        }
        let r = i % 2 === 1;
        this._coreService.decPrivateModes.cursorBlink = r;
      }
      return true;
    }
    setScrollRegion(e) {
      let i = e.params[0] || 1, r;
      return (e.length < 2 || (r = e.params[1]) > this._bufferService.rows || r === 0) && (r = this._bufferService.rows), r > i && (this._activeBuffer.scrollTop = i - 1, this._activeBuffer.scrollBottom = r - 1, this._setCursor(0, 0)), true;
    }
    windowOptions(e) {
      if (!bl(e.params[0], this._optionsService.rawOptions.windowOptions)) return true;
      let i = e.length > 1 ? e.params[1] : 0;
      switch (e.params[0]) {
        case 14:
          i !== 2 && this._onRequestWindowsOptionsReport.fire(0);
          break;
        case 16:
          this._onRequestWindowsOptionsReport.fire(1);
          break;
        case 18:
          this._bufferService && this._coreService.triggerDataEvent(`${b.ESC}[8;${this._bufferService.rows};${this._bufferService.cols}t`);
          break;
        case 22:
          (i === 0 || i === 2) && (this._windowTitleStack.push(this._windowTitle), this._windowTitleStack.length > _l && this._windowTitleStack.shift()), (i === 0 || i === 1) && (this._iconNameStack.push(this._iconName), this._iconNameStack.length > _l && this._iconNameStack.shift());
          break;
        case 23:
          (i === 0 || i === 2) && this._windowTitleStack.length && this.setTitle(this._windowTitleStack.pop()), (i === 0 || i === 1) && this._iconNameStack.length && this.setIconName(this._iconNameStack.pop());
          break;
      }
      return true;
    }
    saveCursor(e) {
      return this._activeBuffer.savedX = this._activeBuffer.x, this._activeBuffer.savedY = this._activeBuffer.ybase + this._activeBuffer.y, this._activeBuffer.savedCurAttrData.fg = this._curAttrData.fg, this._activeBuffer.savedCurAttrData.bg = this._curAttrData.bg, this._activeBuffer.savedCharset = this._charsetService.charset, true;
    }
    restoreCursor(e) {
      return this._activeBuffer.x = this._activeBuffer.savedX || 0, this._activeBuffer.y = Math.max(this._activeBuffer.savedY - this._activeBuffer.ybase, 0), this._curAttrData.fg = this._activeBuffer.savedCurAttrData.fg, this._curAttrData.bg = this._activeBuffer.savedCurAttrData.bg, this._charsetService.charset = this._savedCharset, this._activeBuffer.savedCharset && (this._charsetService.charset = this._activeBuffer.savedCharset), this._restrictCursor(), true;
    }
    setTitle(e) {
      return this._windowTitle = e, this._onTitleChange.fire(e), true;
    }
    setIconName(e) {
      return this._iconName = e, true;
    }
    setOrReportIndexedColor(e) {
      let i = [], r = e.split(";");
      for (; r.length > 1; ) {
        let n = r.shift(), o2 = r.shift();
        if (/^\d+$/.exec(n)) {
          let l = parseInt(n);
          if (Sl(l)) if (o2 === "?") i.push({ type: 0, index: l });
          else {
            let a = Ws(o2);
            a && i.push({ type: 1, index: l, color: a });
          }
        }
      }
      return i.length && this._onColor.fire(i), true;
    }
    setHyperlink(e) {
      let i = e.indexOf(";");
      if (i === -1) return true;
      let r = e.slice(0, i).trim(), n = e.slice(i + 1);
      return n ? this._createHyperlink(r, n) : r.trim() ? false : this._finishHyperlink();
    }
    _createHyperlink(e, i) {
      this._getCurrentLinkId() && this._finishHyperlink();
      let r = e.split(":"), n, o2 = r.findIndex((l) => l.startsWith("id="));
      return o2 !== -1 && (n = r[o2].slice(3) || void 0), this._curAttrData.extended = this._curAttrData.extended.clone(), this._curAttrData.extended.urlId = this._oscLinkService.registerLink({ id: n, uri: i }), this._curAttrData.updateExtended(), true;
    }
    _finishHyperlink() {
      return this._curAttrData.extended = this._curAttrData.extended.clone(), this._curAttrData.extended.urlId = 0, this._curAttrData.updateExtended(), true;
    }
    _setOrReportSpecialColor(e, i) {
      let r = e.split(";");
      for (let n = 0; n < r.length && !(i >= this._specialColors.length); ++n, ++i) if (r[n] === "?") this._onColor.fire([{ type: 0, index: this._specialColors[i] }]);
      else {
        let o2 = Ws(r[n]);
        o2 && this._onColor.fire([{ type: 1, index: this._specialColors[i], color: o2 }]);
      }
      return true;
    }
    setOrReportFgColor(e) {
      return this._setOrReportSpecialColor(e, 0);
    }
    setOrReportBgColor(e) {
      return this._setOrReportSpecialColor(e, 1);
    }
    setOrReportCursorColor(e) {
      return this._setOrReportSpecialColor(e, 2);
    }
    restoreIndexedColor(e) {
      if (!e) return this._onColor.fire([{ type: 2 }]), true;
      let i = [], r = e.split(";");
      for (let n = 0; n < r.length; ++n) if (/^\d+$/.exec(r[n])) {
        let o2 = parseInt(r[n]);
        Sl(o2) && i.push({ type: 2, index: o2 });
      }
      return i.length && this._onColor.fire(i), true;
    }
    restoreFgColor(e) {
      return this._onColor.fire([{ type: 2, index: 256 }]), true;
    }
    restoreBgColor(e) {
      return this._onColor.fire([{ type: 2, index: 257 }]), true;
    }
    restoreCursorColor(e) {
      return this._onColor.fire([{ type: 2, index: 258 }]), true;
    }
    nextLine() {
      return this._activeBuffer.x = 0, this.index(), true;
    }
    keypadApplicationMode() {
      return this._logService.debug("Serial port requested application keypad."), this._coreService.decPrivateModes.applicationKeypad = true, this._onRequestSyncScrollBar.fire(), true;
    }
    keypadNumericMode() {
      return this._logService.debug("Switching back to normal keypad."), this._coreService.decPrivateModes.applicationKeypad = false, this._onRequestSyncScrollBar.fire(), true;
    }
    selectDefaultCharset() {
      return this._charsetService.setgLevel(0), this._charsetService.setgCharset(0, Je), true;
    }
    selectCharset(e) {
      return e.length !== 2 ? (this.selectDefaultCharset(), true) : (e[0] === "/" || this._charsetService.setgCharset(mc[e[0]], ne[e[1]] || Je), true);
    }
    index() {
      return this._restrictCursor(), this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData())) : this._activeBuffer.y >= this._bufferService.rows && (this._activeBuffer.y = this._bufferService.rows - 1), this._restrictCursor(), true;
    }
    tabSet() {
      return this._activeBuffer.tabs[this._activeBuffer.x] = true, true;
    }
    reverseIndex() {
      if (this._restrictCursor(), this._activeBuffer.y === this._activeBuffer.scrollTop) {
        let e = this._activeBuffer.scrollBottom - this._activeBuffer.scrollTop;
        this._activeBuffer.lines.shiftElements(this._activeBuffer.ybase + this._activeBuffer.y, e, 1), this._activeBuffer.lines.set(this._activeBuffer.ybase + this._activeBuffer.y, this._activeBuffer.getBlankLine(this._eraseAttrData())), this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom);
      } else this._activeBuffer.y--, this._restrictCursor();
      return true;
    }
    fullReset() {
      return this._parser.reset(), this._onRequestReset.fire(), true;
    }
    reset() {
      this._curAttrData = X.clone(), this._eraseAttrDataInternal = X.clone();
    }
    _eraseAttrData() {
      return this._eraseAttrDataInternal.bg &= -67108864, this._eraseAttrDataInternal.bg |= this._curAttrData.bg & 67108863, this._eraseAttrDataInternal;
    }
    setgLevel(e) {
      return this._charsetService.setgLevel(e), true;
    }
    screenAlignmentPattern() {
      let e = new q();
      e.content = 1 << 22 | 69, e.fg = this._curAttrData.fg, e.bg = this._curAttrData.bg, this._setCursor(0, 0);
      for (let i = 0; i < this._bufferService.rows; ++i) {
        let r = this._activeBuffer.ybase + this._activeBuffer.y + i, n = this._activeBuffer.lines.get(r);
        n && (n.fill(e), n.isWrapped = false);
      }
      return this._dirtyRowTracker.markAllDirty(), this._setCursor(0, 0), true;
    }
    requestStatusString(e, i) {
      let r = (a) => (this._coreService.triggerDataEvent(`${b.ESC}${a}${b.ESC}\\`), true), n = this._bufferService.buffer, o2 = this._optionsService.rawOptions, l = { block: 2, underline: 4, bar: 6 };
      return r(e === '"q' ? `P1$r${this._curAttrData.isProtected() ? 1 : 0}"q` : e === '"p' ? 'P1$r61;1"p' : e === "r" ? `P1$r${n.scrollTop + 1};${n.scrollBottom + 1}r` : e === "m" ? "P1$r0m" : e === " q" ? `P1$r${l[o2.cursorStyle] - (o2.cursorBlink ? 1 : 0)} q` : "P0$r");
    }
    markRangeDirty(e, i) {
      this._dirtyRowTracker.markRangeDirty(e, i);
    }
  };
  var Zi = class {
    constructor(t) {
      this._bufferService = t;
      this.clearRange();
    }
    clearRange() {
      this.start = this._bufferService.buffer.y, this.end = this._bufferService.buffer.y;
    }
    markDirty(t) {
      t < this.start ? this.start = t : t > this.end && (this.end = t);
    }
    markRangeDirty(t, e) {
      t > e && (gl = t, t = e, e = gl), t < this.start && (this.start = t), e > this.end && (this.end = e);
    }
    markAllDirty() {
      this.markRangeDirty(0, this._bufferService.rows - 1);
    }
  };
  Zi = M([S(0, F)], Zi);
  function Sl(s15) {
    return 0 <= s15 && s15 < 256;
  }
  var _c = 5e7;
  var El = 12;
  var bc = 50;
  var gn = class extends D {
    constructor(e) {
      super();
      this._action = e;
      this._writeBuffer = [];
      this._callbacks = [];
      this._pendingData = 0;
      this._bufferOffset = 0;
      this._isSyncWriting = false;
      this._syncCalls = 0;
      this._didUserInput = false;
      this._onWriteParsed = this._register(new v2());
      this.onWriteParsed = this._onWriteParsed.event;
    }
    handleUserInput() {
      this._didUserInput = true;
    }
    writeSync(e, i) {
      if (i !== void 0 && this._syncCalls > i) {
        this._syncCalls = 0;
        return;
      }
      if (this._pendingData += e.length, this._writeBuffer.push(e), this._callbacks.push(void 0), this._syncCalls++, this._isSyncWriting) return;
      this._isSyncWriting = true;
      let r;
      for (; r = this._writeBuffer.shift(); ) {
        this._action(r);
        let n = this._callbacks.shift();
        n && n();
      }
      this._pendingData = 0, this._bufferOffset = 2147483647, this._isSyncWriting = false, this._syncCalls = 0;
    }
    write(e, i) {
      if (this._pendingData > _c) throw new Error("write data discarded, use flow control to avoid losing data");
      if (!this._writeBuffer.length) {
        if (this._bufferOffset = 0, this._didUserInput) {
          this._didUserInput = false, this._pendingData += e.length, this._writeBuffer.push(e), this._callbacks.push(i), this._innerWrite();
          return;
        }
        setTimeout(() => this._innerWrite());
      }
      this._pendingData += e.length, this._writeBuffer.push(e), this._callbacks.push(i);
    }
    _innerWrite(e = 0, i = true) {
      let r = e || performance.now();
      for (; this._writeBuffer.length > this._bufferOffset; ) {
        let n = this._writeBuffer[this._bufferOffset], o2 = this._action(n, i);
        if (o2) {
          let a = (u) => performance.now() - r >= El ? setTimeout(() => this._innerWrite(0, u)) : this._innerWrite(r, u);
          o2.catch((u) => (queueMicrotask(() => {
            throw u;
          }), Promise.resolve(false))).then(a);
          return;
        }
        let l = this._callbacks[this._bufferOffset];
        if (l && l(), this._bufferOffset++, this._pendingData -= n.length, performance.now() - r >= El) break;
      }
      this._writeBuffer.length > this._bufferOffset ? (this._bufferOffset > bc && (this._writeBuffer = this._writeBuffer.slice(this._bufferOffset), this._callbacks = this._callbacks.slice(this._bufferOffset), this._bufferOffset = 0), setTimeout(() => this._innerWrite())) : (this._writeBuffer.length = 0, this._callbacks.length = 0, this._pendingData = 0, this._bufferOffset = 0), this._onWriteParsed.fire();
    }
  };
  var ui = class {
    constructor(t) {
      this._bufferService = t;
      this._nextId = 1;
      this._entriesWithId = /* @__PURE__ */ new Map();
      this._dataByLinkId = /* @__PURE__ */ new Map();
    }
    registerLink(t) {
      let e = this._bufferService.buffer;
      if (t.id === void 0) {
        let a = e.addMarker(e.ybase + e.y), u = { data: t, id: this._nextId++, lines: [a] };
        return a.onDispose(() => this._removeMarkerFromLink(u, a)), this._dataByLinkId.set(u.id, u), u.id;
      }
      let i = t, r = this._getEntryIdKey(i), n = this._entriesWithId.get(r);
      if (n) return this.addLineToLink(n.id, e.ybase + e.y), n.id;
      let o2 = e.addMarker(e.ybase + e.y), l = { id: this._nextId++, key: this._getEntryIdKey(i), data: i, lines: [o2] };
      return o2.onDispose(() => this._removeMarkerFromLink(l, o2)), this._entriesWithId.set(l.key, l), this._dataByLinkId.set(l.id, l), l.id;
    }
    addLineToLink(t, e) {
      let i = this._dataByLinkId.get(t);
      if (i && i.lines.every((r) => r.line !== e)) {
        let r = this._bufferService.buffer.addMarker(e);
        i.lines.push(r), r.onDispose(() => this._removeMarkerFromLink(i, r));
      }
    }
    getLinkData(t) {
      return this._dataByLinkId.get(t)?.data;
    }
    _getEntryIdKey(t) {
      return `${t.id};;${t.uri}`;
    }
    _removeMarkerFromLink(t, e) {
      let i = t.lines.indexOf(e);
      i !== -1 && (t.lines.splice(i, 1), t.lines.length === 0 && (t.data.id !== void 0 && this._entriesWithId.delete(t.key), this._dataByLinkId.delete(t.id)));
    }
  };
  ui = M([S(0, F)], ui);
  var Tl = false;
  var Sn = class extends D {
    constructor(e) {
      super();
      this._windowsWrappingHeuristics = this._register(new ye());
      this._onBinary = this._register(new v2());
      this.onBinary = this._onBinary.event;
      this._onData = this._register(new v2());
      this.onData = this._onData.event;
      this._onLineFeed = this._register(new v2());
      this.onLineFeed = this._onLineFeed.event;
      this._onResize = this._register(new v2());
      this.onResize = this._onResize.event;
      this._onWriteParsed = this._register(new v2());
      this.onWriteParsed = this._onWriteParsed.event;
      this._onScroll = this._register(new v2());
      this._instantiationService = new ln(), this.optionsService = this._register(new dn(e)), this._instantiationService.setService(H, this.optionsService), this._bufferService = this._register(this._instantiationService.createInstance(ni)), this._instantiationService.setService(F, this._bufferService), this._logService = this._register(this._instantiationService.createInstance(ii)), this._instantiationService.setService(nr, this._logService), this.coreService = this._register(this._instantiationService.createInstance(li)), this._instantiationService.setService(ge, this.coreService), this.coreMouseService = this._register(this._instantiationService.createInstance(ai)), this._instantiationService.setService(rr, this.coreMouseService), this.unicodeService = this._register(this._instantiationService.createInstance(Ae)), this._instantiationService.setService(Js, this.unicodeService), this._charsetService = this._instantiationService.createInstance(pn), this._instantiationService.setService(Zs, this._charsetService), this._oscLinkService = this._instantiationService.createInstance(ui), this._instantiationService.setService(sr, this._oscLinkService), this._inputHandler = this._register(new vn(this._bufferService, this._charsetService, this.coreService, this._logService, this.optionsService, this._oscLinkService, this.coreMouseService, this.unicodeService)), this._register($.forward(this._inputHandler.onLineFeed, this._onLineFeed)), this._register(this._inputHandler), this._register($.forward(this._bufferService.onResize, this._onResize)), this._register($.forward(this.coreService.onData, this._onData)), this._register($.forward(this.coreService.onBinary, this._onBinary)), this._register(this.coreService.onRequestScrollToBottom(() => this.scrollToBottom(true))), this._register(this.coreService.onUserInput(() => this._writeBuffer.handleUserInput())), this._register(this.optionsService.onMultipleOptionChange(["windowsMode", "windowsPty"], () => this._handleWindowsPtyOptionChange())), this._register(this._bufferService.onScroll(() => {
        this._onScroll.fire({ position: this._bufferService.buffer.ydisp }), this._inputHandler.markRangeDirty(this._bufferService.buffer.scrollTop, this._bufferService.buffer.scrollBottom);
      })), this._writeBuffer = this._register(new gn((i, r) => this._inputHandler.parse(i, r))), this._register($.forward(this._writeBuffer.onWriteParsed, this._onWriteParsed));
    }
    get onScroll() {
      return this._onScrollApi || (this._onScrollApi = this._register(new v2()), this._onScroll.event((e) => {
        this._onScrollApi?.fire(e.position);
      })), this._onScrollApi.event;
    }
    get cols() {
      return this._bufferService.cols;
    }
    get rows() {
      return this._bufferService.rows;
    }
    get buffers() {
      return this._bufferService.buffers;
    }
    get options() {
      return this.optionsService.options;
    }
    set options(e) {
      for (let i in e) this.optionsService.options[i] = e[i];
    }
    write(e, i) {
      this._writeBuffer.write(e, i);
    }
    writeSync(e, i) {
      this._logService.logLevel <= 3 && !Tl && (this._logService.warn("writeSync is unreliable and will be removed soon."), Tl = true), this._writeBuffer.writeSync(e, i);
    }
    input(e, i = true) {
      this.coreService.triggerDataEvent(e, i);
    }
    resize(e, i) {
      isNaN(e) || isNaN(i) || (e = Math.max(e, ks), i = Math.max(i, Cs), this._bufferService.resize(e, i));
    }
    scroll(e, i = false) {
      this._bufferService.scroll(e, i);
    }
    scrollLines(e, i) {
      this._bufferService.scrollLines(e, i);
    }
    scrollPages(e) {
      this.scrollLines(e * (this.rows - 1));
    }
    scrollToTop() {
      this.scrollLines(-this._bufferService.buffer.ydisp);
    }
    scrollToBottom(e) {
      this.scrollLines(this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp);
    }
    scrollToLine(e) {
      let i = e - this._bufferService.buffer.ydisp;
      i !== 0 && this.scrollLines(i);
    }
    registerEscHandler(e, i) {
      return this._inputHandler.registerEscHandler(e, i);
    }
    registerDcsHandler(e, i) {
      return this._inputHandler.registerDcsHandler(e, i);
    }
    registerCsiHandler(e, i) {
      return this._inputHandler.registerCsiHandler(e, i);
    }
    registerOscHandler(e, i) {
      return this._inputHandler.registerOscHandler(e, i);
    }
    _setup() {
      this._handleWindowsPtyOptionChange();
    }
    reset() {
      this._inputHandler.reset(), this._bufferService.reset(), this._charsetService.reset(), this.coreService.reset(), this.coreMouseService.reset();
    }
    _handleWindowsPtyOptionChange() {
      let e = false, i = this.optionsService.rawOptions.windowsPty;
      i && i.buildNumber !== void 0 && i.buildNumber !== void 0 ? e = i.backend === "conpty" && i.buildNumber < 21376 : this.optionsService.rawOptions.windowsMode && (e = true), e ? this._enableWindowsWrappingHeuristics() : this._windowsWrappingHeuristics.clear();
    }
    _enableWindowsWrappingHeuristics() {
      if (!this._windowsWrappingHeuristics.value) {
        let e = [];
        e.push(this.onLineFeed(Bs.bind(null, this._bufferService))), e.push(this.registerCsiHandler({ final: "H" }, () => (Bs(this._bufferService), false))), this._windowsWrappingHeuristics.value = C(() => {
          for (let i of e) i.dispose();
        });
      }
    }
  };
  var gc = { 48: ["0", ")"], 49: ["1", "!"], 50: ["2", "@"], 51: ["3", "#"], 52: ["4", "$"], 53: ["5", "%"], 54: ["6", "^"], 55: ["7", "&"], 56: ["8", "*"], 57: ["9", "("], 186: [";", ":"], 187: ["=", "+"], 188: [",", "<"], 189: ["-", "_"], 190: [".", ">"], 191: ["/", "?"], 192: ["`", "~"], 219: ["[", "{"], 220: ["\\", "|"], 221: ["]", "}"], 222: ["'", '"'] };
  function Il(s15, t, e, i) {
    let r = { type: 0, cancel: false, key: void 0 }, n = (s15.shiftKey ? 1 : 0) | (s15.altKey ? 2 : 0) | (s15.ctrlKey ? 4 : 0) | (s15.metaKey ? 8 : 0);
    switch (s15.keyCode) {
      case 0:
        s15.key === "UIKeyInputUpArrow" ? t ? r.key = b.ESC + "OA" : r.key = b.ESC + "[A" : s15.key === "UIKeyInputLeftArrow" ? t ? r.key = b.ESC + "OD" : r.key = b.ESC + "[D" : s15.key === "UIKeyInputRightArrow" ? t ? r.key = b.ESC + "OC" : r.key = b.ESC + "[C" : s15.key === "UIKeyInputDownArrow" && (t ? r.key = b.ESC + "OB" : r.key = b.ESC + "[B");
        break;
      case 8:
        r.key = s15.ctrlKey ? "\b" : b.DEL, s15.altKey && (r.key = b.ESC + r.key);
        break;
      case 9:
        if (s15.shiftKey) {
          r.key = b.ESC + "[Z";
          break;
        }
        r.key = b.HT, r.cancel = true;
        break;
      case 13:
        r.key = s15.altKey ? b.ESC + b.CR : b.CR, r.cancel = true;
        break;
      case 27:
        r.key = b.ESC, s15.altKey && (r.key = b.ESC + b.ESC), r.cancel = true;
        break;
      case 37:
        if (s15.metaKey) break;
        n ? r.key = b.ESC + "[1;" + (n + 1) + "D" : t ? r.key = b.ESC + "OD" : r.key = b.ESC + "[D";
        break;
      case 39:
        if (s15.metaKey) break;
        n ? r.key = b.ESC + "[1;" + (n + 1) + "C" : t ? r.key = b.ESC + "OC" : r.key = b.ESC + "[C";
        break;
      case 38:
        if (s15.metaKey) break;
        n ? r.key = b.ESC + "[1;" + (n + 1) + "A" : t ? r.key = b.ESC + "OA" : r.key = b.ESC + "[A";
        break;
      case 40:
        if (s15.metaKey) break;
        n ? r.key = b.ESC + "[1;" + (n + 1) + "B" : t ? r.key = b.ESC + "OB" : r.key = b.ESC + "[B";
        break;
      case 45:
        !s15.shiftKey && !s15.ctrlKey && (r.key = b.ESC + "[2~");
        break;
      case 46:
        n ? r.key = b.ESC + "[3;" + (n + 1) + "~" : r.key = b.ESC + "[3~";
        break;
      case 36:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "H" : t ? r.key = b.ESC + "OH" : r.key = b.ESC + "[H";
        break;
      case 35:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "F" : t ? r.key = b.ESC + "OF" : r.key = b.ESC + "[F";
        break;
      case 33:
        s15.shiftKey ? r.type = 2 : s15.ctrlKey ? r.key = b.ESC + "[5;" + (n + 1) + "~" : r.key = b.ESC + "[5~";
        break;
      case 34:
        s15.shiftKey ? r.type = 3 : s15.ctrlKey ? r.key = b.ESC + "[6;" + (n + 1) + "~" : r.key = b.ESC + "[6~";
        break;
      case 112:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "P" : r.key = b.ESC + "OP";
        break;
      case 113:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "Q" : r.key = b.ESC + "OQ";
        break;
      case 114:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "R" : r.key = b.ESC + "OR";
        break;
      case 115:
        n ? r.key = b.ESC + "[1;" + (n + 1) + "S" : r.key = b.ESC + "OS";
        break;
      case 116:
        n ? r.key = b.ESC + "[15;" + (n + 1) + "~" : r.key = b.ESC + "[15~";
        break;
      case 117:
        n ? r.key = b.ESC + "[17;" + (n + 1) + "~" : r.key = b.ESC + "[17~";
        break;
      case 118:
        n ? r.key = b.ESC + "[18;" + (n + 1) + "~" : r.key = b.ESC + "[18~";
        break;
      case 119:
        n ? r.key = b.ESC + "[19;" + (n + 1) + "~" : r.key = b.ESC + "[19~";
        break;
      case 120:
        n ? r.key = b.ESC + "[20;" + (n + 1) + "~" : r.key = b.ESC + "[20~";
        break;
      case 121:
        n ? r.key = b.ESC + "[21;" + (n + 1) + "~" : r.key = b.ESC + "[21~";
        break;
      case 122:
        n ? r.key = b.ESC + "[23;" + (n + 1) + "~" : r.key = b.ESC + "[23~";
        break;
      case 123:
        n ? r.key = b.ESC + "[24;" + (n + 1) + "~" : r.key = b.ESC + "[24~";
        break;
      default:
        if (s15.ctrlKey && !s15.shiftKey && !s15.altKey && !s15.metaKey) s15.keyCode >= 65 && s15.keyCode <= 90 ? r.key = String.fromCharCode(s15.keyCode - 64) : s15.keyCode === 32 ? r.key = b.NUL : s15.keyCode >= 51 && s15.keyCode <= 55 ? r.key = String.fromCharCode(s15.keyCode - 51 + 27) : s15.keyCode === 56 ? r.key = b.DEL : s15.keyCode === 219 ? r.key = b.ESC : s15.keyCode === 220 ? r.key = b.FS : s15.keyCode === 221 && (r.key = b.GS);
        else if ((!e || i) && s15.altKey && !s15.metaKey) {
          let l = gc[s15.keyCode]?.[s15.shiftKey ? 1 : 0];
          if (l) r.key = b.ESC + l;
          else if (s15.keyCode >= 65 && s15.keyCode <= 90) {
            let a = s15.ctrlKey ? s15.keyCode - 64 : s15.keyCode + 32, u = String.fromCharCode(a);
            s15.shiftKey && (u = u.toUpperCase()), r.key = b.ESC + u;
          } else if (s15.keyCode === 32) r.key = b.ESC + (s15.ctrlKey ? b.NUL : " ");
          else if (s15.key === "Dead" && s15.code.startsWith("Key")) {
            let a = s15.code.slice(3, 4);
            s15.shiftKey || (a = a.toLowerCase()), r.key = b.ESC + a, r.cancel = true;
          }
        } else e && !s15.altKey && !s15.ctrlKey && !s15.shiftKey && s15.metaKey ? s15.keyCode === 65 && (r.type = 1) : s15.key && !s15.ctrlKey && !s15.altKey && !s15.metaKey && s15.keyCode >= 48 && s15.key.length === 1 ? r.key = s15.key : s15.key && s15.ctrlKey && (s15.key === "_" && (r.key = b.US), s15.key === "@" && (r.key = b.NUL));
        break;
    }
    return r;
  }
  var ee = 0;
  var En = class {
    constructor(t) {
      this._getKey = t;
      this._array = [];
      this._insertedValues = [];
      this._flushInsertedTask = new Jt();
      this._isFlushingInserted = false;
      this._deletedIndices = [];
      this._flushDeletedTask = new Jt();
      this._isFlushingDeleted = false;
    }
    clear() {
      this._array.length = 0, this._insertedValues.length = 0, this._flushInsertedTask.clear(), this._isFlushingInserted = false, this._deletedIndices.length = 0, this._flushDeletedTask.clear(), this._isFlushingDeleted = false;
    }
    insert(t) {
      this._flushCleanupDeleted(), this._insertedValues.length === 0 && this._flushInsertedTask.enqueue(() => this._flushInserted()), this._insertedValues.push(t);
    }
    _flushInserted() {
      let t = this._insertedValues.sort((n, o2) => this._getKey(n) - this._getKey(o2)), e = 0, i = 0, r = new Array(this._array.length + this._insertedValues.length);
      for (let n = 0; n < r.length; n++) i >= this._array.length || this._getKey(t[e]) <= this._getKey(this._array[i]) ? (r[n] = t[e], e++) : r[n] = this._array[i++];
      this._array = r, this._insertedValues.length = 0;
    }
    _flushCleanupInserted() {
      !this._isFlushingInserted && this._insertedValues.length > 0 && this._flushInsertedTask.flush();
    }
    delete(t) {
      if (this._flushCleanupInserted(), this._array.length === 0) return false;
      let e = this._getKey(t);
      if (e === void 0 || (ee = this._search(e), ee === -1) || this._getKey(this._array[ee]) !== e) return false;
      do
        if (this._array[ee] === t) return this._deletedIndices.length === 0 && this._flushDeletedTask.enqueue(() => this._flushDeleted()), this._deletedIndices.push(ee), true;
      while (++ee < this._array.length && this._getKey(this._array[ee]) === e);
      return false;
    }
    _flushDeleted() {
      this._isFlushingDeleted = true;
      let t = this._deletedIndices.sort((n, o2) => n - o2), e = 0, i = new Array(this._array.length - t.length), r = 0;
      for (let n = 0; n < this._array.length; n++) t[e] === n ? e++ : i[r++] = this._array[n];
      this._array = i, this._deletedIndices.length = 0, this._isFlushingDeleted = false;
    }
    _flushCleanupDeleted() {
      !this._isFlushingDeleted && this._deletedIndices.length > 0 && this._flushDeletedTask.flush();
    }
    *getKeyIterator(t) {
      if (this._flushCleanupInserted(), this._flushCleanupDeleted(), this._array.length !== 0 && (ee = this._search(t), !(ee < 0 || ee >= this._array.length) && this._getKey(this._array[ee]) === t)) do
        yield this._array[ee];
      while (++ee < this._array.length && this._getKey(this._array[ee]) === t);
    }
    forEachByKey(t, e) {
      if (this._flushCleanupInserted(), this._flushCleanupDeleted(), this._array.length !== 0 && (ee = this._search(t), !(ee < 0 || ee >= this._array.length) && this._getKey(this._array[ee]) === t)) do
        e(this._array[ee]);
      while (++ee < this._array.length && this._getKey(this._array[ee]) === t);
    }
    values() {
      return this._flushCleanupInserted(), this._flushCleanupDeleted(), [...this._array].values();
    }
    _search(t) {
      let e = 0, i = this._array.length - 1;
      for (; i >= e; ) {
        let r = e + i >> 1, n = this._getKey(this._array[r]);
        if (n > t) i = r - 1;
        else if (n < t) e = r + 1;
        else {
          for (; r > 0 && this._getKey(this._array[r - 1]) === t; ) r--;
          return r;
        }
      }
      return e;
    }
  };
  var Us = 0;
  var yl = 0;
  var Tn = class extends D {
    constructor() {
      super();
      this._decorations = new En((e) => e?.marker.line);
      this._onDecorationRegistered = this._register(new v2());
      this.onDecorationRegistered = this._onDecorationRegistered.event;
      this._onDecorationRemoved = this._register(new v2());
      this.onDecorationRemoved = this._onDecorationRemoved.event;
      this._register(C(() => this.reset()));
    }
    get decorations() {
      return this._decorations.values();
    }
    registerDecoration(e) {
      if (e.marker.isDisposed) return;
      let i = new Ks(e);
      if (i) {
        let r = i.marker.onDispose(() => i.dispose()), n = i.onDispose(() => {
          n.dispose(), i && (this._decorations.delete(i) && this._onDecorationRemoved.fire(i), r.dispose());
        });
        this._decorations.insert(i), this._onDecorationRegistered.fire(i);
      }
      return i;
    }
    reset() {
      for (let e of this._decorations.values()) e.dispose();
      this._decorations.clear();
    }
    *getDecorationsAtCell(e, i, r) {
      let n = 0, o2 = 0;
      for (let l of this._decorations.getKeyIterator(i)) n = l.options.x ?? 0, o2 = n + (l.options.width ?? 1), e >= n && e < o2 && (!r || (l.options.layer ?? "bottom") === r) && (yield l);
    }
    forEachDecorationAtCell(e, i, r, n) {
      this._decorations.forEachByKey(i, (o2) => {
        Us = o2.options.x ?? 0, yl = Us + (o2.options.width ?? 1), e >= Us && e < yl && (!r || (o2.options.layer ?? "bottom") === r) && n(o2);
      });
    }
  };
  var Ks = class extends Ee {
    constructor(e) {
      super();
      this.options = e;
      this.onRenderEmitter = this.add(new v2());
      this.onRender = this.onRenderEmitter.event;
      this._onDispose = this.add(new v2());
      this.onDispose = this._onDispose.event;
      this._cachedBg = null;
      this._cachedFg = null;
      this.marker = e.marker, this.options.overviewRulerOptions && !this.options.overviewRulerOptions.position && (this.options.overviewRulerOptions.position = "full");
    }
    get backgroundColorRGB() {
      return this._cachedBg === null && (this.options.backgroundColor ? this._cachedBg = z.toColor(this.options.backgroundColor) : this._cachedBg = void 0), this._cachedBg;
    }
    get foregroundColorRGB() {
      return this._cachedFg === null && (this.options.foregroundColor ? this._cachedFg = z.toColor(this.options.foregroundColor) : this._cachedFg = void 0), this._cachedFg;
    }
    dispose() {
      this._onDispose.fire(), super.dispose();
    }
  };
  var Sc = 1e3;
  var In = class {
    constructor(t, e = Sc) {
      this._renderCallback = t;
      this._debounceThresholdMS = e;
      this._lastRefreshMs = 0;
      this._additionalRefreshRequested = false;
    }
    dispose() {
      this._refreshTimeoutID && clearTimeout(this._refreshTimeoutID);
    }
    refresh(t, e, i) {
      this._rowCount = i, t = t !== void 0 ? t : 0, e = e !== void 0 ? e : this._rowCount - 1, this._rowStart = this._rowStart !== void 0 ? Math.min(this._rowStart, t) : t, this._rowEnd = this._rowEnd !== void 0 ? Math.max(this._rowEnd, e) : e;
      let r = performance.now();
      if (r - this._lastRefreshMs >= this._debounceThresholdMS) this._lastRefreshMs = r, this._innerRefresh();
      else if (!this._additionalRefreshRequested) {
        let n = r - this._lastRefreshMs, o2 = this._debounceThresholdMS - n;
        this._additionalRefreshRequested = true, this._refreshTimeoutID = window.setTimeout(() => {
          this._lastRefreshMs = performance.now(), this._innerRefresh(), this._additionalRefreshRequested = false, this._refreshTimeoutID = void 0;
        }, o2);
      }
    }
    _innerRefresh() {
      if (this._rowStart === void 0 || this._rowEnd === void 0 || this._rowCount === void 0) return;
      let t = Math.max(this._rowStart, 0), e = Math.min(this._rowEnd, this._rowCount - 1);
      this._rowStart = void 0, this._rowEnd = void 0, this._renderCallback(t, e);
    }
  };
  var xl = 20;
  var wl = false;
  var Tt = class extends D {
    constructor(e, i, r, n) {
      super();
      this._terminal = e;
      this._coreBrowserService = r;
      this._renderService = n;
      this._rowColumns = /* @__PURE__ */ new WeakMap();
      this._liveRegionLineCount = 0;
      this._charsToConsume = [];
      this._charsToAnnounce = "";
      let o2 = this._coreBrowserService.mainDocument;
      this._accessibilityContainer = o2.createElement("div"), this._accessibilityContainer.classList.add("xterm-accessibility"), this._rowContainer = o2.createElement("div"), this._rowContainer.setAttribute("role", "list"), this._rowContainer.classList.add("xterm-accessibility-tree"), this._rowElements = [];
      for (let l = 0; l < this._terminal.rows; l++) this._rowElements[l] = this._createAccessibilityTreeNode(), this._rowContainer.appendChild(this._rowElements[l]);
      if (this._topBoundaryFocusListener = (l) => this._handleBoundaryFocus(l, 0), this._bottomBoundaryFocusListener = (l) => this._handleBoundaryFocus(l, 1), this._rowElements[0].addEventListener("focus", this._topBoundaryFocusListener), this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._accessibilityContainer.appendChild(this._rowContainer), this._liveRegion = o2.createElement("div"), this._liveRegion.classList.add("live-region"), this._liveRegion.setAttribute("aria-live", "assertive"), this._accessibilityContainer.appendChild(this._liveRegion), this._liveRegionDebouncer = this._register(new In(this._renderRows.bind(this))), !this._terminal.element) throw new Error("Cannot enable accessibility before Terminal.open");
      wl ? (this._accessibilityContainer.classList.add("debug"), this._rowContainer.classList.add("debug"), this._debugRootContainer = o2.createElement("div"), this._debugRootContainer.classList.add("xterm"), this._debugRootContainer.appendChild(o2.createTextNode("------start a11y------")), this._debugRootContainer.appendChild(this._accessibilityContainer), this._debugRootContainer.appendChild(o2.createTextNode("------end a11y------")), this._terminal.element.insertAdjacentElement("afterend", this._debugRootContainer)) : this._terminal.element.insertAdjacentElement("afterbegin", this._accessibilityContainer), this._register(this._terminal.onResize((l) => this._handleResize(l.rows))), this._register(this._terminal.onRender((l) => this._refreshRows(l.start, l.end))), this._register(this._terminal.onScroll(() => this._refreshRows())), this._register(this._terminal.onA11yChar((l) => this._handleChar(l))), this._register(this._terminal.onLineFeed(() => this._handleChar(`
`))), this._register(this._terminal.onA11yTab((l) => this._handleTab(l))), this._register(this._terminal.onKey((l) => this._handleKey(l.key))), this._register(this._terminal.onBlur(() => this._clearLiveRegion())), this._register(this._renderService.onDimensionsChange(() => this._refreshRowsDimensions())), this._register(L(o2, "selectionchange", () => this._handleSelectionChange())), this._register(this._coreBrowserService.onDprChange(() => this._refreshRowsDimensions())), this._refreshRowsDimensions(), this._refreshRows(), this._register(C(() => {
        wl ? this._debugRootContainer.remove() : this._accessibilityContainer.remove(), this._rowElements.length = 0;
      }));
    }
    _handleTab(e) {
      for (let i = 0; i < e; i++) this._handleChar(" ");
    }
    _handleChar(e) {
      this._liveRegionLineCount < xl + 1 && (this._charsToConsume.length > 0 ? this._charsToConsume.shift() !== e && (this._charsToAnnounce += e) : this._charsToAnnounce += e, e === `
` && (this._liveRegionLineCount++, this._liveRegionLineCount === xl + 1 && (this._liveRegion.textContent += _i.get())));
    }
    _clearLiveRegion() {
      this._liveRegion.textContent = "", this._liveRegionLineCount = 0;
    }
    _handleKey(e) {
      this._clearLiveRegion(), /\p{Control}/u.test(e) || this._charsToConsume.push(e);
    }
    _refreshRows(e, i) {
      this._liveRegionDebouncer.refresh(e, i, this._terminal.rows);
    }
    _renderRows(e, i) {
      let r = this._terminal.buffer, n = r.lines.length.toString();
      for (let o2 = e; o2 <= i; o2++) {
        let l = r.lines.get(r.ydisp + o2), a = [], u = l?.translateToString(true, void 0, void 0, a) || "", h2 = (r.ydisp + o2 + 1).toString(), c = this._rowElements[o2];
        c && (u.length === 0 ? (c.textContent = "\xA0", this._rowColumns.set(c, [0, 1])) : (c.textContent = u, this._rowColumns.set(c, a)), c.setAttribute("aria-posinset", h2), c.setAttribute("aria-setsize", n), this._alignRowWidth(c));
      }
      this._announceCharacters();
    }
    _announceCharacters() {
      this._charsToAnnounce.length !== 0 && (this._liveRegion.textContent += this._charsToAnnounce, this._charsToAnnounce = "");
    }
    _handleBoundaryFocus(e, i) {
      let r = e.target, n = this._rowElements[i === 0 ? 1 : this._rowElements.length - 2], o2 = r.getAttribute("aria-posinset"), l = i === 0 ? "1" : `${this._terminal.buffer.lines.length}`;
      if (o2 === l || e.relatedTarget !== n) return;
      let a, u;
      if (i === 0 ? (a = r, u = this._rowElements.pop(), this._rowContainer.removeChild(u)) : (a = this._rowElements.shift(), u = r, this._rowContainer.removeChild(a)), a.removeEventListener("focus", this._topBoundaryFocusListener), u.removeEventListener("focus", this._bottomBoundaryFocusListener), i === 0) {
        let h2 = this._createAccessibilityTreeNode();
        this._rowElements.unshift(h2), this._rowContainer.insertAdjacentElement("afterbegin", h2);
      } else {
        let h2 = this._createAccessibilityTreeNode();
        this._rowElements.push(h2), this._rowContainer.appendChild(h2);
      }
      this._rowElements[0].addEventListener("focus", this._topBoundaryFocusListener), this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._terminal.scrollLines(i === 0 ? -1 : 1), this._rowElements[i === 0 ? 1 : this._rowElements.length - 2].focus(), e.preventDefault(), e.stopImmediatePropagation();
    }
    _handleSelectionChange() {
      if (this._rowElements.length === 0) return;
      let e = this._coreBrowserService.mainDocument.getSelection();
      if (!e) return;
      if (e.isCollapsed) {
        this._rowContainer.contains(e.anchorNode) && this._terminal.clearSelection();
        return;
      }
      if (!e.anchorNode || !e.focusNode) {
        console.error("anchorNode and/or focusNode are null");
        return;
      }
      let i = { node: e.anchorNode, offset: e.anchorOffset }, r = { node: e.focusNode, offset: e.focusOffset };
      if ((i.node.compareDocumentPosition(r.node) & Node.DOCUMENT_POSITION_PRECEDING || i.node === r.node && i.offset > r.offset) && ([i, r] = [r, i]), i.node.compareDocumentPosition(this._rowElements[0]) & (Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_FOLLOWING) && (i = { node: this._rowElements[0].childNodes[0], offset: 0 }), !this._rowContainer.contains(i.node)) return;
      let n = this._rowElements.slice(-1)[0];
      if (r.node.compareDocumentPosition(n) & (Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_PRECEDING) && (r = { node: n, offset: n.textContent?.length ?? 0 }), !this._rowContainer.contains(r.node)) return;
      let o2 = ({ node: u, offset: h2 }) => {
        let c = u instanceof Text ? u.parentNode : u, d = parseInt(c?.getAttribute("aria-posinset"), 10) - 1;
        if (isNaN(d)) return console.warn("row is invalid. Race condition?"), null;
        let _2 = this._rowColumns.get(c);
        if (!_2) return console.warn("columns is null. Race condition?"), null;
        let p = h2 < _2.length ? _2[h2] : _2.slice(-1)[0] + 1;
        return p >= this._terminal.cols && (++d, p = 0), { row: d, column: p };
      }, l = o2(i), a = o2(r);
      if (!(!l || !a)) {
        if (l.row > a.row || l.row === a.row && l.column >= a.column) throw new Error("invalid range");
        this._terminal.select(l.column, l.row, (a.row - l.row) * this._terminal.cols - l.column + a.column);
      }
    }
    _handleResize(e) {
      this._rowElements[this._rowElements.length - 1].removeEventListener("focus", this._bottomBoundaryFocusListener);
      for (let i = this._rowContainer.children.length; i < this._terminal.rows; i++) this._rowElements[i] = this._createAccessibilityTreeNode(), this._rowContainer.appendChild(this._rowElements[i]);
      for (; this._rowElements.length > e; ) this._rowContainer.removeChild(this._rowElements.pop());
      this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._refreshRowsDimensions();
    }
    _createAccessibilityTreeNode() {
      let e = this._coreBrowserService.mainDocument.createElement("div");
      return e.setAttribute("role", "listitem"), e.tabIndex = -1, this._refreshRowDimensions(e), e;
    }
    _refreshRowsDimensions() {
      if (this._renderService.dimensions.css.cell.height) {
        Object.assign(this._accessibilityContainer.style, { width: `${this._renderService.dimensions.css.canvas.width}px`, fontSize: `${this._terminal.options.fontSize}px` }), this._rowElements.length !== this._terminal.rows && this._handleResize(this._terminal.rows);
        for (let e = 0; e < this._terminal.rows; e++) this._refreshRowDimensions(this._rowElements[e]), this._alignRowWidth(this._rowElements[e]);
      }
    }
    _refreshRowDimensions(e) {
      e.style.height = `${this._renderService.dimensions.css.cell.height}px`;
    }
    _alignRowWidth(e) {
      e.style.transform = "";
      let i = e.getBoundingClientRect().width, r = this._rowColumns.get(e)?.slice(-1)?.[0];
      if (!r) return;
      let n = r * this._renderService.dimensions.css.cell.width;
      e.style.transform = `scaleX(${n / i})`;
    }
  };
  Tt = M([S(1, xt), S(2, ae), S(3, ce)], Tt);
  var hi = class extends D {
    constructor(e, i, r, n, o2) {
      super();
      this._element = e;
      this._mouseService = i;
      this._renderService = r;
      this._bufferService = n;
      this._linkProviderService = o2;
      this._linkCacheDisposables = [];
      this._isMouseOut = true;
      this._wasResized = false;
      this._activeLine = -1;
      this._onShowLinkUnderline = this._register(new v2());
      this.onShowLinkUnderline = this._onShowLinkUnderline.event;
      this._onHideLinkUnderline = this._register(new v2());
      this.onHideLinkUnderline = this._onHideLinkUnderline.event;
      this._register(C(() => {
        Ne(this._linkCacheDisposables), this._linkCacheDisposables.length = 0, this._lastMouseEvent = void 0, this._activeProviderReplies?.clear();
      })), this._register(this._bufferService.onResize(() => {
        this._clearCurrentLink(), this._wasResized = true;
      })), this._register(L(this._element, "mouseleave", () => {
        this._isMouseOut = true, this._clearCurrentLink();
      })), this._register(L(this._element, "mousemove", this._handleMouseMove.bind(this))), this._register(L(this._element, "mousedown", this._handleMouseDown.bind(this))), this._register(L(this._element, "mouseup", this._handleMouseUp.bind(this)));
    }
    get currentLink() {
      return this._currentLink;
    }
    _handleMouseMove(e) {
      this._lastMouseEvent = e;
      let i = this._positionFromMouseEvent(e, this._element, this._mouseService);
      if (!i) return;
      this._isMouseOut = false;
      let r = e.composedPath();
      for (let n = 0; n < r.length; n++) {
        let o2 = r[n];
        if (o2.classList.contains("xterm")) break;
        if (o2.classList.contains("xterm-hover")) return;
      }
      (!this._lastBufferCell || i.x !== this._lastBufferCell.x || i.y !== this._lastBufferCell.y) && (this._handleHover(i), this._lastBufferCell = i);
    }
    _handleHover(e) {
      if (this._activeLine !== e.y || this._wasResized) {
        this._clearCurrentLink(), this._askForLink(e, false), this._wasResized = false;
        return;
      }
      this._currentLink && this._linkAtPosition(this._currentLink.link, e) || (this._clearCurrentLink(), this._askForLink(e, true));
    }
    _askForLink(e, i) {
      (!this._activeProviderReplies || !i) && (this._activeProviderReplies?.forEach((n) => {
        n?.forEach((o2) => {
          o2.link.dispose && o2.link.dispose();
        });
      }), this._activeProviderReplies = /* @__PURE__ */ new Map(), this._activeLine = e.y);
      let r = false;
      for (let [n, o2] of this._linkProviderService.linkProviders.entries()) i ? this._activeProviderReplies?.get(n) && (r = this._checkLinkProviderResult(n, e, r)) : o2.provideLinks(e.y, (l) => {
        if (this._isMouseOut) return;
        let a = l?.map((u) => ({ link: u }));
        this._activeProviderReplies?.set(n, a), r = this._checkLinkProviderResult(n, e, r), this._activeProviderReplies?.size === this._linkProviderService.linkProviders.length && this._removeIntersectingLinks(e.y, this._activeProviderReplies);
      });
    }
    _removeIntersectingLinks(e, i) {
      let r = /* @__PURE__ */ new Set();
      for (let n = 0; n < i.size; n++) {
        let o2 = i.get(n);
        if (o2) for (let l = 0; l < o2.length; l++) {
          let a = o2[l], u = a.link.range.start.y < e ? 0 : a.link.range.start.x, h2 = a.link.range.end.y > e ? this._bufferService.cols : a.link.range.end.x;
          for (let c = u; c <= h2; c++) {
            if (r.has(c)) {
              o2.splice(l--, 1);
              break;
            }
            r.add(c);
          }
        }
      }
    }
    _checkLinkProviderResult(e, i, r) {
      if (!this._activeProviderReplies) return r;
      let n = this._activeProviderReplies.get(e), o2 = false;
      for (let l = 0; l < e; l++) (!this._activeProviderReplies.has(l) || this._activeProviderReplies.get(l)) && (o2 = true);
      if (!o2 && n) {
        let l = n.find((a) => this._linkAtPosition(a.link, i));
        l && (r = true, this._handleNewLink(l));
      }
      if (this._activeProviderReplies.size === this._linkProviderService.linkProviders.length && !r) for (let l = 0; l < this._activeProviderReplies.size; l++) {
        let a = this._activeProviderReplies.get(l)?.find((u) => this._linkAtPosition(u.link, i));
        if (a) {
          r = true, this._handleNewLink(a);
          break;
        }
      }
      return r;
    }
    _handleMouseDown() {
      this._mouseDownLink = this._currentLink;
    }
    _handleMouseUp(e) {
      if (!this._currentLink) return;
      let i = this._positionFromMouseEvent(e, this._element, this._mouseService);
      i && this._mouseDownLink && Ec(this._mouseDownLink.link, this._currentLink.link) && this._linkAtPosition(this._currentLink.link, i) && this._currentLink.link.activate(e, this._currentLink.link.text);
    }
    _clearCurrentLink(e, i) {
      !this._currentLink || !this._lastMouseEvent || (!e || !i || this._currentLink.link.range.start.y >= e && this._currentLink.link.range.end.y <= i) && (this._linkLeave(this._element, this._currentLink.link, this._lastMouseEvent), this._currentLink = void 0, Ne(this._linkCacheDisposables), this._linkCacheDisposables.length = 0);
    }
    _handleNewLink(e) {
      if (!this._lastMouseEvent) return;
      let i = this._positionFromMouseEvent(this._lastMouseEvent, this._element, this._mouseService);
      i && this._linkAtPosition(e.link, i) && (this._currentLink = e, this._currentLink.state = { decorations: { underline: e.link.decorations === void 0 ? true : e.link.decorations.underline, pointerCursor: e.link.decorations === void 0 ? true : e.link.decorations.pointerCursor }, isHovered: true }, this._linkHover(this._element, e.link, this._lastMouseEvent), e.link.decorations = {}, Object.defineProperties(e.link.decorations, { pointerCursor: { get: () => this._currentLink?.state?.decorations.pointerCursor, set: (r) => {
        this._currentLink?.state && this._currentLink.state.decorations.pointerCursor !== r && (this._currentLink.state.decorations.pointerCursor = r, this._currentLink.state.isHovered && this._element.classList.toggle("xterm-cursor-pointer", r));
      } }, underline: { get: () => this._currentLink?.state?.decorations.underline, set: (r) => {
        this._currentLink?.state && this._currentLink?.state?.decorations.underline !== r && (this._currentLink.state.decorations.underline = r, this._currentLink.state.isHovered && this._fireUnderlineEvent(e.link, r));
      } } }), this._linkCacheDisposables.push(this._renderService.onRenderedViewportChange((r) => {
        if (!this._currentLink) return;
        let n = r.start === 0 ? 0 : r.start + 1 + this._bufferService.buffer.ydisp, o2 = this._bufferService.buffer.ydisp + 1 + r.end;
        if (this._currentLink.link.range.start.y >= n && this._currentLink.link.range.end.y <= o2 && (this._clearCurrentLink(n, o2), this._lastMouseEvent)) {
          let l = this._positionFromMouseEvent(this._lastMouseEvent, this._element, this._mouseService);
          l && this._askForLink(l, false);
        }
      })));
    }
    _linkHover(e, i, r) {
      this._currentLink?.state && (this._currentLink.state.isHovered = true, this._currentLink.state.decorations.underline && this._fireUnderlineEvent(i, true), this._currentLink.state.decorations.pointerCursor && e.classList.add("xterm-cursor-pointer")), i.hover && i.hover(r, i.text);
    }
    _fireUnderlineEvent(e, i) {
      let r = e.range, n = this._bufferService.buffer.ydisp, o2 = this._createLinkUnderlineEvent(r.start.x - 1, r.start.y - n - 1, r.end.x, r.end.y - n - 1, void 0);
      (i ? this._onShowLinkUnderline : this._onHideLinkUnderline).fire(o2);
    }
    _linkLeave(e, i, r) {
      this._currentLink?.state && (this._currentLink.state.isHovered = false, this._currentLink.state.decorations.underline && this._fireUnderlineEvent(i, false), this._currentLink.state.decorations.pointerCursor && e.classList.remove("xterm-cursor-pointer")), i.leave && i.leave(r, i.text);
    }
    _linkAtPosition(e, i) {
      let r = e.range.start.y * this._bufferService.cols + e.range.start.x, n = e.range.end.y * this._bufferService.cols + e.range.end.x, o2 = i.y * this._bufferService.cols + i.x;
      return r <= o2 && o2 <= n;
    }
    _positionFromMouseEvent(e, i, r) {
      let n = r.getCoords(e, i, this._bufferService.cols, this._bufferService.rows);
      if (n) return { x: n[0], y: n[1] + this._bufferService.buffer.ydisp };
    }
    _createLinkUnderlineEvent(e, i, r, n, o2) {
      return { x1: e, y1: i, x2: r, y2: n, cols: this._bufferService.cols, fg: o2 };
    }
  };
  hi = M([S(1, Dt), S(2, ce), S(3, F), S(4, lr)], hi);
  function Ec(s15, t) {
    return s15.text === t.text && s15.range.start.x === t.range.start.x && s15.range.start.y === t.range.start.y && s15.range.end.x === t.range.end.x && s15.range.end.y === t.range.end.y;
  }
  var yn = class extends Sn {
    constructor(e = {}) {
      super(e);
      this._linkifier = this._register(new ye());
      this.browser = tn;
      this._keyDownHandled = false;
      this._keyDownSeen = false;
      this._keyPressHandled = false;
      this._unprocessedDeadKey = false;
      this._accessibilityManager = this._register(new ye());
      this._onCursorMove = this._register(new v2());
      this.onCursorMove = this._onCursorMove.event;
      this._onKey = this._register(new v2());
      this.onKey = this._onKey.event;
      this._onRender = this._register(new v2());
      this.onRender = this._onRender.event;
      this._onSelectionChange = this._register(new v2());
      this.onSelectionChange = this._onSelectionChange.event;
      this._onTitleChange = this._register(new v2());
      this.onTitleChange = this._onTitleChange.event;
      this._onBell = this._register(new v2());
      this.onBell = this._onBell.event;
      this._onFocus = this._register(new v2());
      this._onBlur = this._register(new v2());
      this._onA11yCharEmitter = this._register(new v2());
      this._onA11yTabEmitter = this._register(new v2());
      this._onWillOpen = this._register(new v2());
      this._setup(), this._decorationService = this._instantiationService.createInstance(Tn), this._instantiationService.setService(Be, this._decorationService), this._linkProviderService = this._instantiationService.createInstance(Qr), this._instantiationService.setService(lr, this._linkProviderService), this._linkProviderService.registerLinkProvider(this._instantiationService.createInstance(wt)), this._register(this._inputHandler.onRequestBell(() => this._onBell.fire())), this._register(this._inputHandler.onRequestRefreshRows((i) => this.refresh(i?.start ?? 0, i?.end ?? this.rows - 1))), this._register(this._inputHandler.onRequestSendFocus(() => this._reportFocus())), this._register(this._inputHandler.onRequestReset(() => this.reset())), this._register(this._inputHandler.onRequestWindowsOptionsReport((i) => this._reportWindowsOptions(i))), this._register(this._inputHandler.onColor((i) => this._handleColorEvent(i))), this._register($.forward(this._inputHandler.onCursorMove, this._onCursorMove)), this._register($.forward(this._inputHandler.onTitleChange, this._onTitleChange)), this._register($.forward(this._inputHandler.onA11yChar, this._onA11yCharEmitter)), this._register($.forward(this._inputHandler.onA11yTab, this._onA11yTabEmitter)), this._register(this._bufferService.onResize((i) => this._afterResize(i.cols, i.rows))), this._register(C(() => {
        this._customKeyEventHandler = void 0, this.element?.parentNode?.removeChild(this.element);
      }));
    }
    get linkifier() {
      return this._linkifier.value;
    }
    get onFocus() {
      return this._onFocus.event;
    }
    get onBlur() {
      return this._onBlur.event;
    }
    get onA11yChar() {
      return this._onA11yCharEmitter.event;
    }
    get onA11yTab() {
      return this._onA11yTabEmitter.event;
    }
    get onWillOpen() {
      return this._onWillOpen.event;
    }
    _handleColorEvent(e) {
      if (this._themeService) for (let i of e) {
        let r, n = "";
        switch (i.index) {
          case 256:
            r = "foreground", n = "10";
            break;
          case 257:
            r = "background", n = "11";
            break;
          case 258:
            r = "cursor", n = "12";
            break;
          default:
            r = "ansi", n = "4;" + i.index;
        }
        switch (i.type) {
          case 0:
            let o2 = U.toColorRGB(r === "ansi" ? this._themeService.colors.ansi[i.index] : this._themeService.colors[r]);
            this.coreService.triggerDataEvent(`${b.ESC}]${n};${ml(o2)}${fs.ST}`);
            break;
          case 1:
            if (r === "ansi") this._themeService.modifyColors((l) => l.ansi[i.index] = j.toColor(...i.color));
            else {
              let l = r;
              this._themeService.modifyColors((a) => a[l] = j.toColor(...i.color));
            }
            break;
          case 2:
            this._themeService.restoreColor(i.index);
            break;
        }
      }
    }
    _setup() {
      super._setup(), this._customKeyEventHandler = void 0;
    }
    get buffer() {
      return this.buffers.active;
    }
    focus() {
      this.textarea && this.textarea.focus({ preventScroll: true });
    }
    _handleScreenReaderModeOptionChange(e) {
      e ? !this._accessibilityManager.value && this._renderService && (this._accessibilityManager.value = this._instantiationService.createInstance(Tt, this)) : this._accessibilityManager.clear();
    }
    _handleTextAreaFocus(e) {
      this.coreService.decPrivateModes.sendFocus && this.coreService.triggerDataEvent(b.ESC + "[I"), this.element.classList.add("focus"), this._showCursor(), this._onFocus.fire();
    }
    blur() {
      return this.textarea?.blur();
    }
    _handleTextAreaBlur() {
      this.textarea.value = "", this.refresh(this.buffer.y, this.buffer.y), this.coreService.decPrivateModes.sendFocus && this.coreService.triggerDataEvent(b.ESC + "[O"), this.element.classList.remove("focus"), this._onBlur.fire();
    }
    _syncTextArea() {
      if (!this.textarea || !this.buffer.isCursorInViewport || this._compositionHelper.isComposing || !this._renderService) return;
      let e = this.buffer.ybase + this.buffer.y, i = this.buffer.lines.get(e);
      if (!i) return;
      let r = Math.min(this.buffer.x, this.cols - 1), n = this._renderService.dimensions.css.cell.height, o2 = i.getWidth(r), l = this._renderService.dimensions.css.cell.width * o2, a = this.buffer.y * this._renderService.dimensions.css.cell.height, u = r * this._renderService.dimensions.css.cell.width;
      this.textarea.style.left = u + "px", this.textarea.style.top = a + "px", this.textarea.style.width = l + "px", this.textarea.style.height = n + "px", this.textarea.style.lineHeight = n + "px", this.textarea.style.zIndex = "-5";
    }
    _initGlobal() {
      this._bindKeys(), this._register(L(this.element, "copy", (i) => {
        this.hasSelection() && Vs(i, this._selectionService);
      }));
      let e = (i) => qs(i, this.textarea, this.coreService, this.optionsService);
      this._register(L(this.textarea, "paste", e)), this._register(L(this.element, "paste", e)), Ss ? this._register(L(this.element, "mousedown", (i) => {
        i.button === 2 && Pn(i, this.textarea, this.screenElement, this._selectionService, this.options.rightClickSelectsWord);
      })) : this._register(L(this.element, "contextmenu", (i) => {
        Pn(i, this.textarea, this.screenElement, this._selectionService, this.options.rightClickSelectsWord);
      })), Bi && this._register(L(this.element, "auxclick", (i) => {
        i.button === 1 && Mn(i, this.textarea, this.screenElement);
      }));
    }
    _bindKeys() {
      this._register(L(this.textarea, "keyup", (e) => this._keyUp(e), true)), this._register(L(this.textarea, "keydown", (e) => this._keyDown(e), true)), this._register(L(this.textarea, "keypress", (e) => this._keyPress(e), true)), this._register(L(this.textarea, "compositionstart", () => this._compositionHelper.compositionstart())), this._register(L(this.textarea, "compositionupdate", (e) => this._compositionHelper.compositionupdate(e))), this._register(L(this.textarea, "compositionend", () => this._compositionHelper.compositionend())), this._register(L(this.textarea, "input", (e) => this._inputEvent(e), true)), this._register(this.onRender(() => this._compositionHelper.updateCompositionElements()));
    }
    open(e) {
      if (!e) throw new Error("Terminal requires a parent element.");
      if (e.isConnected || this._logService.debug("Terminal.open was called on an element that was not attached to the DOM"), this.element?.ownerDocument.defaultView && this._coreBrowserService) {
        this.element.ownerDocument.defaultView !== this._coreBrowserService.window && (this._coreBrowserService.window = this.element.ownerDocument.defaultView);
        return;
      }
      this._document = e.ownerDocument, this.options.documentOverride && this.options.documentOverride instanceof Document && (this._document = this.optionsService.rawOptions.documentOverride), this.element = this._document.createElement("div"), this.element.dir = "ltr", this.element.classList.add("terminal"), this.element.classList.add("xterm"), e.appendChild(this.element);
      let i = this._document.createDocumentFragment();
      this._viewportElement = this._document.createElement("div"), this._viewportElement.classList.add("xterm-viewport"), i.appendChild(this._viewportElement), this.screenElement = this._document.createElement("div"), this.screenElement.classList.add("xterm-screen"), this._register(L(this.screenElement, "mousemove", (o2) => this.updateCursorStyle(o2))), this._helperContainer = this._document.createElement("div"), this._helperContainer.classList.add("xterm-helpers"), this.screenElement.appendChild(this._helperContainer), i.appendChild(this.screenElement);
      let r = this.textarea = this._document.createElement("textarea");
      this.textarea.classList.add("xterm-helper-textarea"), this.textarea.setAttribute("aria-label", mi.get()), Ts || this.textarea.setAttribute("aria-multiline", "false"), this.textarea.setAttribute("autocorrect", "off"), this.textarea.setAttribute("autocapitalize", "off"), this.textarea.setAttribute("spellcheck", "false"), this.textarea.tabIndex = 0, this._register(this.optionsService.onSpecificOptionChange("disableStdin", () => r.readOnly = this.optionsService.rawOptions.disableStdin)), this.textarea.readOnly = this.optionsService.rawOptions.disableStdin, this._coreBrowserService = this._register(this._instantiationService.createInstance(Jr, this.textarea, e.ownerDocument.defaultView ?? window, this._document ?? typeof window < "u" ? window.document : null)), this._instantiationService.setService(ae, this._coreBrowserService), this._register(L(this.textarea, "focus", (o2) => this._handleTextAreaFocus(o2))), this._register(L(this.textarea, "blur", () => this._handleTextAreaBlur())), this._helperContainer.appendChild(this.textarea), this._charSizeService = this._instantiationService.createInstance(jt, this._document, this._helperContainer), this._instantiationService.setService(nt, this._charSizeService), this._themeService = this._instantiationService.createInstance(ti), this._instantiationService.setService(Re, this._themeService), this._characterJoinerService = this._instantiationService.createInstance(ct), this._instantiationService.setService(or, this._characterJoinerService), this._renderService = this._register(this._instantiationService.createInstance(Qt, this.rows, this.screenElement)), this._instantiationService.setService(ce, this._renderService), this._register(this._renderService.onRenderedViewportChange((o2) => this._onRender.fire(o2))), this.onResize((o2) => this._renderService.resize(o2.cols, o2.rows)), this._compositionView = this._document.createElement("div"), this._compositionView.classList.add("composition-view"), this._compositionHelper = this._instantiationService.createInstance($t, this.textarea, this._compositionView), this._helperContainer.appendChild(this._compositionView), this._mouseService = this._instantiationService.createInstance(Xt), this._instantiationService.setService(Dt, this._mouseService);
      let n = this._linkifier.value = this._register(this._instantiationService.createInstance(hi, this.screenElement));
      this.element.appendChild(i);
      try {
        this._onWillOpen.fire(this.element);
      } catch {
      }
      this._renderService.hasRenderer() || this._renderService.setRenderer(this._createRenderer()), this._register(this.onCursorMove(() => {
        this._renderService.handleCursorMove(), this._syncTextArea();
      })), this._register(this.onResize(() => this._renderService.handleResize(this.cols, this.rows))), this._register(this.onBlur(() => this._renderService.handleBlur())), this._register(this.onFocus(() => this._renderService.handleFocus())), this._viewport = this._register(this._instantiationService.createInstance(zt, this.element, this.screenElement)), this._register(this._viewport.onRequestScrollLines((o2) => {
        super.scrollLines(o2, false), this.refresh(0, this.rows - 1);
      })), this._selectionService = this._register(this._instantiationService.createInstance(ei, this.element, this.screenElement, n)), this._instantiationService.setService(Qs, this._selectionService), this._register(this._selectionService.onRequestScrollLines((o2) => this.scrollLines(o2.amount, o2.suppressScrollEvent))), this._register(this._selectionService.onSelectionChange(() => this._onSelectionChange.fire())), this._register(this._selectionService.onRequestRedraw((o2) => this._renderService.handleSelectionChanged(o2.start, o2.end, o2.columnSelectMode))), this._register(this._selectionService.onLinuxMouseSelection((o2) => {
        this.textarea.value = o2, this.textarea.focus(), this.textarea.select();
      })), this._register($.any(this._onScroll.event, this._inputHandler.onScroll)(() => {
        this._selectionService.refresh(), this._viewport?.queueSync();
      })), this._register(this._instantiationService.createInstance(Gt, this.screenElement)), this._register(L(this.element, "mousedown", (o2) => this._selectionService.handleMouseDown(o2))), this.coreMouseService.areMouseEventsActive ? (this._selectionService.disable(), this.element.classList.add("enable-mouse-events")) : this._selectionService.enable(), this.options.screenReaderMode && (this._accessibilityManager.value = this._instantiationService.createInstance(Tt, this)), this._register(this.optionsService.onSpecificOptionChange("screenReaderMode", (o2) => this._handleScreenReaderModeOptionChange(o2))), this.options.overviewRuler.width && (this._overviewRulerRenderer = this._register(this._instantiationService.createInstance(bt, this._viewportElement, this.screenElement))), this.optionsService.onSpecificOptionChange("overviewRuler", (o2) => {
        !this._overviewRulerRenderer && o2 && this._viewportElement && this.screenElement && (this._overviewRulerRenderer = this._register(this._instantiationService.createInstance(bt, this._viewportElement, this.screenElement)));
      }), this._charSizeService.measure(), this.refresh(0, this.rows - 1), this._initGlobal(), this.bindMouse();
    }
    _createRenderer() {
      return this._instantiationService.createInstance(Yt, this, this._document, this.element, this.screenElement, this._viewportElement, this._helperContainer, this.linkifier);
    }
    bindMouse() {
      let e = this, i = this.element;
      function r(l) {
        let a = e._mouseService.getMouseReportCoords(l, e.screenElement);
        if (!a) return false;
        let u, h2;
        switch (l.overrideType || l.type) {
          case "mousemove":
            h2 = 32, l.buttons === void 0 ? (u = 3, l.button !== void 0 && (u = l.button < 3 ? l.button : 3)) : u = l.buttons & 1 ? 0 : l.buttons & 4 ? 1 : l.buttons & 2 ? 2 : 3;
            break;
          case "mouseup":
            h2 = 0, u = l.button < 3 ? l.button : 3;
            break;
          case "mousedown":
            h2 = 1, u = l.button < 3 ? l.button : 3;
            break;
          case "wheel":
            if (e._customWheelEventHandler && e._customWheelEventHandler(l) === false) return false;
            let c = l.deltaY;
            if (c === 0 || e.coreMouseService.consumeWheelEvent(l, e._renderService?.dimensions?.device?.cell?.height, e._coreBrowserService?.dpr) === 0) return false;
            h2 = c < 0 ? 0 : 1, u = 4;
            break;
          default:
            return false;
        }
        return h2 === void 0 || u === void 0 || u > 4 ? false : e.coreMouseService.triggerMouseEvent({ col: a.col, row: a.row, x: a.x, y: a.y, button: u, action: h2, ctrl: l.ctrlKey, alt: l.altKey, shift: l.shiftKey });
      }
      let n = { mouseup: null, wheel: null, mousedrag: null, mousemove: null }, o2 = { mouseup: (l) => (r(l), l.buttons || (this._document.removeEventListener("mouseup", n.mouseup), n.mousedrag && this._document.removeEventListener("mousemove", n.mousedrag)), this.cancel(l)), wheel: (l) => (r(l), this.cancel(l, true)), mousedrag: (l) => {
        l.buttons && r(l);
      }, mousemove: (l) => {
        l.buttons || r(l);
      } };
      this._register(this.coreMouseService.onProtocolChange((l) => {
        l ? (this.optionsService.rawOptions.logLevel === "debug" && this._logService.debug("Binding to mouse events:", this.coreMouseService.explainEvents(l)), this.element.classList.add("enable-mouse-events"), this._selectionService.disable()) : (this._logService.debug("Unbinding from mouse events."), this.element.classList.remove("enable-mouse-events"), this._selectionService.enable()), l & 8 ? n.mousemove || (i.addEventListener("mousemove", o2.mousemove), n.mousemove = o2.mousemove) : (i.removeEventListener("mousemove", n.mousemove), n.mousemove = null), l & 16 ? n.wheel || (i.addEventListener("wheel", o2.wheel, { passive: false }), n.wheel = o2.wheel) : (i.removeEventListener("wheel", n.wheel), n.wheel = null), l & 2 ? n.mouseup || (n.mouseup = o2.mouseup) : (this._document.removeEventListener("mouseup", n.mouseup), n.mouseup = null), l & 4 ? n.mousedrag || (n.mousedrag = o2.mousedrag) : (this._document.removeEventListener("mousemove", n.mousedrag), n.mousedrag = null);
      })), this.coreMouseService.activeProtocol = this.coreMouseService.activeProtocol, this._register(L(i, "mousedown", (l) => {
        if (l.preventDefault(), this.focus(), !(!this.coreMouseService.areMouseEventsActive || this._selectionService.shouldForceSelection(l))) return r(l), n.mouseup && this._document.addEventListener("mouseup", n.mouseup), n.mousedrag && this._document.addEventListener("mousemove", n.mousedrag), this.cancel(l);
      })), this._register(L(i, "wheel", (l) => {
        if (!n.wheel) {
          if (this._customWheelEventHandler && this._customWheelEventHandler(l) === false) return false;
          if (!this.buffer.hasScrollback) {
            if (l.deltaY === 0) return false;
            if (e.coreMouseService.consumeWheelEvent(l, e._renderService?.dimensions?.device?.cell?.height, e._coreBrowserService?.dpr) === 0) return this.cancel(l, true);
            let h2 = b.ESC + (this.coreService.decPrivateModes.applicationCursorKeys ? "O" : "[") + (l.deltaY < 0 ? "A" : "B");
            return this.coreService.triggerDataEvent(h2, true), this.cancel(l, true);
          }
        }
      }, { passive: false }));
    }
    refresh(e, i) {
      this._renderService?.refreshRows(e, i);
    }
    updateCursorStyle(e) {
      this._selectionService?.shouldColumnSelect(e) ? this.element.classList.add("column-select") : this.element.classList.remove("column-select");
    }
    _showCursor() {
      this.coreService.isCursorInitialized || (this.coreService.isCursorInitialized = true, this.refresh(this.buffer.y, this.buffer.y));
    }
    scrollLines(e, i) {
      this._viewport ? this._viewport.scrollLines(e) : super.scrollLines(e, i), this.refresh(0, this.rows - 1);
    }
    scrollPages(e) {
      this.scrollLines(e * (this.rows - 1));
    }
    scrollToTop() {
      this.scrollLines(-this._bufferService.buffer.ydisp);
    }
    scrollToBottom(e) {
      e && this._viewport ? this._viewport.scrollToLine(this.buffer.ybase, true) : this.scrollLines(this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp);
    }
    scrollToLine(e) {
      let i = e - this._bufferService.buffer.ydisp;
      i !== 0 && this.scrollLines(i);
    }
    paste(e) {
      Cn(e, this.textarea, this.coreService, this.optionsService);
    }
    attachCustomKeyEventHandler(e) {
      this._customKeyEventHandler = e;
    }
    attachCustomWheelEventHandler(e) {
      this._customWheelEventHandler = e;
    }
    registerLinkProvider(e) {
      return this._linkProviderService.registerLinkProvider(e);
    }
    registerCharacterJoiner(e) {
      if (!this._characterJoinerService) throw new Error("Terminal must be opened first");
      let i = this._characterJoinerService.register(e);
      return this.refresh(0, this.rows - 1), i;
    }
    deregisterCharacterJoiner(e) {
      if (!this._characterJoinerService) throw new Error("Terminal must be opened first");
      this._characterJoinerService.deregister(e) && this.refresh(0, this.rows - 1);
    }
    get markers() {
      return this.buffer.markers;
    }
    registerMarker(e) {
      return this.buffer.addMarker(this.buffer.ybase + this.buffer.y + e);
    }
    registerDecoration(e) {
      return this._decorationService.registerDecoration(e);
    }
    hasSelection() {
      return this._selectionService ? this._selectionService.hasSelection : false;
    }
    select(e, i, r) {
      this._selectionService.setSelection(e, i, r);
    }
    getSelection() {
      return this._selectionService ? this._selectionService.selectionText : "";
    }
    getSelectionPosition() {
      if (!(!this._selectionService || !this._selectionService.hasSelection)) return { start: { x: this._selectionService.selectionStart[0], y: this._selectionService.selectionStart[1] }, end: { x: this._selectionService.selectionEnd[0], y: this._selectionService.selectionEnd[1] } };
    }
    clearSelection() {
      this._selectionService?.clearSelection();
    }
    selectAll() {
      this._selectionService?.selectAll();
    }
    selectLines(e, i) {
      this._selectionService?.selectLines(e, i);
    }
    _keyDown(e) {
      if (this._keyDownHandled = false, this._keyDownSeen = true, this._customKeyEventHandler && this._customKeyEventHandler(e) === false) return false;
      let i = this.browser.isMac && this.options.macOptionIsMeta && e.altKey;
      if (!i && !this._compositionHelper.keydown(e)) return this.options.scrollOnUserInput && this.buffer.ybase !== this.buffer.ydisp && this.scrollToBottom(true), false;
      !i && (e.key === "Dead" || e.key === "AltGraph") && (this._unprocessedDeadKey = true);
      let r = Il(e, this.coreService.decPrivateModes.applicationCursorKeys, this.browser.isMac, this.options.macOptionIsMeta);
      if (this.updateCursorStyle(e), r.type === 3 || r.type === 2) {
        let n = this.rows - 1;
        return this.scrollLines(r.type === 2 ? -n : n), this.cancel(e, true);
      }
      if (r.type === 1 && this.selectAll(), this._isThirdLevelShift(this.browser, e) || (r.cancel && this.cancel(e, true), !r.key) || e.key && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1 && e.key.charCodeAt(0) >= 65 && e.key.charCodeAt(0) <= 90) return true;
      if (this._unprocessedDeadKey) return this._unprocessedDeadKey = false, true;
      if ((r.key === b.ETX || r.key === b.CR) && (this.textarea.value = ""), this._onKey.fire({ key: r.key, domEvent: e }), this._showCursor(), this.coreService.triggerDataEvent(r.key, true), !this.optionsService.rawOptions.screenReaderMode || e.altKey || e.ctrlKey) return this.cancel(e, true);
      this._keyDownHandled = true;
    }
    _isThirdLevelShift(e, i) {
      let r = e.isMac && !this.options.macOptionIsMeta && i.altKey && !i.ctrlKey && !i.metaKey || e.isWindows && i.altKey && i.ctrlKey && !i.metaKey || e.isWindows && i.getModifierState("AltGraph");
      return i.type === "keypress" ? r : r && (!i.keyCode || i.keyCode > 47);
    }
    _keyUp(e) {
      this._keyDownSeen = false, !(this._customKeyEventHandler && this._customKeyEventHandler(e) === false) && (Tc(e) || this.focus(), this.updateCursorStyle(e), this._keyPressHandled = false);
    }
    _keyPress(e) {
      let i;
      if (this._keyPressHandled = false, this._keyDownHandled || this._customKeyEventHandler && this._customKeyEventHandler(e) === false) return false;
      if (this.cancel(e), e.charCode) i = e.charCode;
      else if (e.which === null || e.which === void 0) i = e.keyCode;
      else if (e.which !== 0 && e.charCode !== 0) i = e.which;
      else return false;
      return !i || (e.altKey || e.ctrlKey || e.metaKey) && !this._isThirdLevelShift(this.browser, e) ? false : (i = String.fromCharCode(i), this._onKey.fire({ key: i, domEvent: e }), this._showCursor(), this.coreService.triggerDataEvent(i, true), this._keyPressHandled = true, this._unprocessedDeadKey = false, true);
    }
    _inputEvent(e) {
      if (e.data && e.inputType === "insertText" && (!e.composed || !this._keyDownSeen) && !this.optionsService.rawOptions.screenReaderMode) {
        if (this._keyPressHandled) return false;
        this._unprocessedDeadKey = false;
        let i = e.data;
        return this.coreService.triggerDataEvent(i, true), this.cancel(e), true;
      }
      return false;
    }
    resize(e, i) {
      if (e === this.cols && i === this.rows) {
        this._charSizeService && !this._charSizeService.hasValidSize && this._charSizeService.measure();
        return;
      }
      super.resize(e, i);
    }
    _afterResize(e, i) {
      this._charSizeService?.measure();
    }
    clear() {
      if (!(this.buffer.ybase === 0 && this.buffer.y === 0)) {
        this.buffer.clearAllMarkers(), this.buffer.lines.set(0, this.buffer.lines.get(this.buffer.ybase + this.buffer.y)), this.buffer.lines.length = 1, this.buffer.ydisp = 0, this.buffer.ybase = 0, this.buffer.y = 0;
        for (let e = 1; e < this.rows; e++) this.buffer.lines.push(this.buffer.getBlankLine(X));
        this._onScroll.fire({ position: this.buffer.ydisp }), this.refresh(0, this.rows - 1);
      }
    }
    reset() {
      this.options.rows = this.rows, this.options.cols = this.cols;
      let e = this._customKeyEventHandler;
      this._setup(), super.reset(), this._selectionService?.reset(), this._decorationService.reset(), this._customKeyEventHandler = e, this.refresh(0, this.rows - 1);
    }
    clearTextureAtlas() {
      this._renderService?.clearTextureAtlas();
    }
    _reportFocus() {
      this.element?.classList.contains("focus") ? this.coreService.triggerDataEvent(b.ESC + "[I") : this.coreService.triggerDataEvent(b.ESC + "[O");
    }
    _reportWindowsOptions(e) {
      if (this._renderService) switch (e) {
        case 0:
          let i = this._renderService.dimensions.css.canvas.width.toFixed(0), r = this._renderService.dimensions.css.canvas.height.toFixed(0);
          this.coreService.triggerDataEvent(`${b.ESC}[4;${r};${i}t`);
          break;
        case 1:
          let n = this._renderService.dimensions.css.cell.width.toFixed(0), o2 = this._renderService.dimensions.css.cell.height.toFixed(0);
          this.coreService.triggerDataEvent(`${b.ESC}[6;${o2};${n}t`);
          break;
      }
    }
    cancel(e, i) {
      if (!(!this.options.cancelEvents && !i)) return e.preventDefault(), e.stopPropagation(), false;
    }
  };
  function Tc(s15) {
    return s15.keyCode === 16 || s15.keyCode === 17 || s15.keyCode === 18;
  }
  var xn = class {
    constructor() {
      this._addons = [];
    }
    dispose() {
      for (let t = this._addons.length - 1; t >= 0; t--) this._addons[t].instance.dispose();
    }
    loadAddon(t, e) {
      let i = { instance: e, dispose: e.dispose, isDisposed: false };
      this._addons.push(i), e.dispose = () => this._wrappedAddonDispose(i), e.activate(t);
    }
    _wrappedAddonDispose(t) {
      if (t.isDisposed) return;
      let e = -1;
      for (let i = 0; i < this._addons.length; i++) if (this._addons[i] === t) {
        e = i;
        break;
      }
      if (e === -1) throw new Error("Could not dispose an addon that has not been loaded");
      t.isDisposed = true, t.dispose.apply(t.instance), this._addons.splice(e, 1);
    }
  };
  var wn = class {
    constructor(t) {
      this._line = t;
    }
    get isWrapped() {
      return this._line.isWrapped;
    }
    get length() {
      return this._line.length;
    }
    getCell(t, e) {
      if (!(t < 0 || t >= this._line.length)) return e ? (this._line.loadCell(t, e), e) : this._line.loadCell(t, new q());
    }
    translateToString(t, e, i) {
      return this._line.translateToString(t, e, i);
    }
  };
  var Ji = class {
    constructor(t, e) {
      this._buffer = t;
      this.type = e;
    }
    init(t) {
      return this._buffer = t, this;
    }
    get cursorY() {
      return this._buffer.y;
    }
    get cursorX() {
      return this._buffer.x;
    }
    get viewportY() {
      return this._buffer.ydisp;
    }
    get baseY() {
      return this._buffer.ybase;
    }
    get length() {
      return this._buffer.lines.length;
    }
    getLine(t) {
      let e = this._buffer.lines.get(t);
      if (e) return new wn(e);
    }
    getNullCell() {
      return new q();
    }
  };
  var Dn = class extends D {
    constructor(e) {
      super();
      this._core = e;
      this._onBufferChange = this._register(new v2());
      this.onBufferChange = this._onBufferChange.event;
      this._normal = new Ji(this._core.buffers.normal, "normal"), this._alternate = new Ji(this._core.buffers.alt, "alternate"), this._core.buffers.onBufferActivate(() => this._onBufferChange.fire(this.active));
    }
    get active() {
      if (this._core.buffers.active === this._core.buffers.normal) return this.normal;
      if (this._core.buffers.active === this._core.buffers.alt) return this.alternate;
      throw new Error("Active buffer is neither normal nor alternate");
    }
    get normal() {
      return this._normal.init(this._core.buffers.normal);
    }
    get alternate() {
      return this._alternate.init(this._core.buffers.alt);
    }
  };
  var Rn = class {
    constructor(t) {
      this._core = t;
    }
    registerCsiHandler(t, e) {
      return this._core.registerCsiHandler(t, (i) => e(i.toArray()));
    }
    addCsiHandler(t, e) {
      return this.registerCsiHandler(t, e);
    }
    registerDcsHandler(t, e) {
      return this._core.registerDcsHandler(t, (i, r) => e(i, r.toArray()));
    }
    addDcsHandler(t, e) {
      return this.registerDcsHandler(t, e);
    }
    registerEscHandler(t, e) {
      return this._core.registerEscHandler(t, e);
    }
    addEscHandler(t, e) {
      return this.registerEscHandler(t, e);
    }
    registerOscHandler(t, e) {
      return this._core.registerOscHandler(t, e);
    }
    addOscHandler(t, e) {
      return this.registerOscHandler(t, e);
    }
  };
  var Ln = class {
    constructor(t) {
      this._core = t;
    }
    register(t) {
      this._core.unicodeService.register(t);
    }
    get versions() {
      return this._core.unicodeService.versions;
    }
    get activeVersion() {
      return this._core.unicodeService.activeVersion;
    }
    set activeVersion(t) {
      this._core.unicodeService.activeVersion = t;
    }
  };
  var Ic = ["cols", "rows"];
  var Ue = 0;
  var Dl = class extends D {
    constructor(t) {
      super(), this._core = this._register(new yn(t)), this._addonManager = this._register(new xn()), this._publicOptions = { ...this._core.options };
      let e = (r) => this._core.options[r], i = (r, n) => {
        this._checkReadonlyOptions(r), this._core.options[r] = n;
      };
      for (let r in this._core.options) {
        let n = { get: e.bind(this, r), set: i.bind(this, r) };
        Object.defineProperty(this._publicOptions, r, n);
      }
    }
    _checkReadonlyOptions(t) {
      if (Ic.includes(t)) throw new Error(`Option "${t}" can only be set in the constructor`);
    }
    _checkProposedApi() {
      if (!this._core.optionsService.rawOptions.allowProposedApi) throw new Error("You must set the allowProposedApi option to true to use proposed API");
    }
    get onBell() {
      return this._core.onBell;
    }
    get onBinary() {
      return this._core.onBinary;
    }
    get onCursorMove() {
      return this._core.onCursorMove;
    }
    get onData() {
      return this._core.onData;
    }
    get onKey() {
      return this._core.onKey;
    }
    get onLineFeed() {
      return this._core.onLineFeed;
    }
    get onRender() {
      return this._core.onRender;
    }
    get onResize() {
      return this._core.onResize;
    }
    get onScroll() {
      return this._core.onScroll;
    }
    get onSelectionChange() {
      return this._core.onSelectionChange;
    }
    get onTitleChange() {
      return this._core.onTitleChange;
    }
    get onWriteParsed() {
      return this._core.onWriteParsed;
    }
    get element() {
      return this._core.element;
    }
    get parser() {
      return this._parser || (this._parser = new Rn(this._core)), this._parser;
    }
    get unicode() {
      return this._checkProposedApi(), new Ln(this._core);
    }
    get textarea() {
      return this._core.textarea;
    }
    get rows() {
      return this._core.rows;
    }
    get cols() {
      return this._core.cols;
    }
    get buffer() {
      return this._buffer || (this._buffer = this._register(new Dn(this._core))), this._buffer;
    }
    get markers() {
      return this._checkProposedApi(), this._core.markers;
    }
    get modes() {
      let t = this._core.coreService.decPrivateModes, e = "none";
      switch (this._core.coreMouseService.activeProtocol) {
        case "X10":
          e = "x10";
          break;
        case "VT200":
          e = "vt200";
          break;
        case "DRAG":
          e = "drag";
          break;
        case "ANY":
          e = "any";
          break;
      }
      return { applicationCursorKeysMode: t.applicationCursorKeys, applicationKeypadMode: t.applicationKeypad, bracketedPasteMode: t.bracketedPasteMode, insertMode: this._core.coreService.modes.insertMode, mouseTrackingMode: e, originMode: t.origin, reverseWraparoundMode: t.reverseWraparound, sendFocusMode: t.sendFocus, synchronizedOutputMode: t.synchronizedOutput, wraparoundMode: t.wraparound };
    }
    get options() {
      return this._publicOptions;
    }
    set options(t) {
      for (let e in t) this._publicOptions[e] = t[e];
    }
    blur() {
      this._core.blur();
    }
    focus() {
      this._core.focus();
    }
    input(t, e = true) {
      this._core.input(t, e);
    }
    resize(t, e) {
      this._verifyIntegers(t, e), this._core.resize(t, e);
    }
    open(t) {
      this._core.open(t);
    }
    attachCustomKeyEventHandler(t) {
      this._core.attachCustomKeyEventHandler(t);
    }
    attachCustomWheelEventHandler(t) {
      this._core.attachCustomWheelEventHandler(t);
    }
    registerLinkProvider(t) {
      return this._core.registerLinkProvider(t);
    }
    registerCharacterJoiner(t) {
      return this._checkProposedApi(), this._core.registerCharacterJoiner(t);
    }
    deregisterCharacterJoiner(t) {
      this._checkProposedApi(), this._core.deregisterCharacterJoiner(t);
    }
    registerMarker(t = 0) {
      return this._verifyIntegers(t), this._core.registerMarker(t);
    }
    registerDecoration(t) {
      return this._checkProposedApi(), this._verifyPositiveIntegers(t.x ?? 0, t.width ?? 0, t.height ?? 0), this._core.registerDecoration(t);
    }
    hasSelection() {
      return this._core.hasSelection();
    }
    select(t, e, i) {
      this._verifyIntegers(t, e, i), this._core.select(t, e, i);
    }
    getSelection() {
      return this._core.getSelection();
    }
    getSelectionPosition() {
      return this._core.getSelectionPosition();
    }
    clearSelection() {
      this._core.clearSelection();
    }
    selectAll() {
      this._core.selectAll();
    }
    selectLines(t, e) {
      this._verifyIntegers(t, e), this._core.selectLines(t, e);
    }
    dispose() {
      super.dispose();
    }
    scrollLines(t) {
      this._verifyIntegers(t), this._core.scrollLines(t);
    }
    scrollPages(t) {
      this._verifyIntegers(t), this._core.scrollPages(t);
    }
    scrollToTop() {
      this._core.scrollToTop();
    }
    scrollToBottom() {
      this._core.scrollToBottom();
    }
    scrollToLine(t) {
      this._verifyIntegers(t), this._core.scrollToLine(t);
    }
    clear() {
      this._core.clear();
    }
    write(t, e) {
      this._core.write(t, e);
    }
    writeln(t, e) {
      this._core.write(t), this._core.write(`\r
`, e);
    }
    paste(t) {
      this._core.paste(t);
    }
    refresh(t, e) {
      this._verifyIntegers(t, e), this._core.refresh(t, e);
    }
    reset() {
      this._core.reset();
    }
    clearTextureAtlas() {
      this._core.clearTextureAtlas();
    }
    loadAddon(t) {
      this._addonManager.loadAddon(this, t);
    }
    static get strings() {
      return { get promptLabel() {
        return mi.get();
      }, set promptLabel(t) {
        mi.set(t);
      }, get tooMuchOutput() {
        return _i.get();
      }, set tooMuchOutput(t) {
        _i.set(t);
      } };
    }
    _verifyIntegers(...t) {
      for (Ue of t) if (Ue === 1 / 0 || isNaN(Ue) || Ue % 1 !== 0) throw new Error("This API only accepts integers");
    }
    _verifyPositiveIntegers(...t) {
      for (Ue of t) if (Ue && (Ue === 1 / 0 || isNaN(Ue) || Ue % 1 !== 0 || Ue < 0)) throw new Error("This API only accepts positive integers");
    }
  };

  // src/core/altscreen.ts
  var ENTER_ALT = "\x1B[?1049h";
  var pieces = (text, max = 16384) => {
    const out = [];
    let i = 0;
    while (i < text.length) {
      let end = Math.min(text.length, i + max);
      if (end < text.length) {
        const c = text.charCodeAt(end - 1);
        if (c >= 55296 && c <= 56319) end--;
      }
      out.push(text.slice(i, end));
      i = end;
    }
    return out;
  };

  // src/panel/altfeed.ts
  var RIS = "\x1Bc";
  var splitReplay = (from, data, boundary) => {
    if (!data) return [];
    const n = data.length;
    if (boundary <= from) return [{ text: data, quiet: false }];
    if (boundary >= from + n) return [{ text: data, quiet: true }];
    let cut = boundary - from;
    const c = data.charCodeAt(cut - 1);
    if (c >= 55296 && c <= 56319) cut++;
    return [{ text: data.slice(0, cut), quiet: true }, ...cut < n ? [{ text: data.slice(cut), quiet: false }] : []];
  };
  var isAutoReply = (data) => /^\x1b\[[?>=]?[\d;:]*[cRnt]$/.test(data) || /^\x1b\[[?]?[\d;:]*\$y$/.test(data) || data === "\x1B[I" || data === "\x1B[O" || /^\x1b[P\]][\s\S]*(?:\x1b\\|\x07)$/.test(data);
  var createFeed = (term, onNewScreen) => {
    let gen = null;
    let boundary = 0;
    let quiet = 0;
    const writeQuiet = (text) => {
      quiet++;
      term.write(text, () => {
        quiet--;
      });
    };
    return {
      /** True while a replay is being written: the terminal's AUTOMATIC answers (isAutoReply) must not be sent then; a key, a paste or IME text always may. */
      accepting: () => quiet === 0,
      /** The entry the terminal shows (what to send back as `gen`), or null before the first answer. */
      gen: () => gen,
      /** Writes what an answer carries and returns the offset to ask for next. */
      apply: (r) => {
        const first = gen === null;
        const newGen = !first && r.gen !== gen;
        if (first) boundary = r.seen;
        if (newGen) boundary = r.seen;
        if (r.reset && !first && !newGen) boundary = r.total;
        gen = r.gen;
        if (r.reset || newGen || first) onNewScreen?.();
        if (r.reset || newGen) {
          writeQuiet(RIS);
          if (r.from > 0) writeQuiet(ENTER_ALT);
        }
        for (const p of splitReplay(r.from, r.data, boundary)) {
          if (p.quiet) writeQuiet(p.text);
          else term.write(p.text);
        }
        return r.next;
      }
    };
  };

  // src/panel/altterm.ts
  var SEND_PIECE = 16384;
  var css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  var themeFromPage = () => {
    const a = (n, d) => css(`--a${n}`, d);
    return {
      background: css("--oc-bg", "#1a1b26"),
      foreground: css("--oc-fg", "#c0caf5"),
      cursor: css("--oc-fg", "#c0caf5"),
      cursorAccent: css("--oc-bg", "#1a1b26"),
      selectionBackground: css("--oc-selection", "rgba(122,162,247,.35)"),
      selectionForeground: void 0,
      black: a(0, "#4c566a"),
      red: a(1, "#f7768e"),
      green: a(2, "#9ece6a"),
      yellow: a(3, "#e0af68"),
      blue: a(4, "#7aa2f7"),
      magenta: a(5, "#bb9af7"),
      cyan: a(6, "#7dcfff"),
      white: a(7, "#c0caf5"),
      brightBlack: a(8, "#697098"),
      brightRed: a(9, "#ff899d"),
      brightGreen: a(10, "#a9e36f"),
      brightYellow: a(11, "#faba4a"),
      brightBlue: a(12, "#8db0ff"),
      brightMagenta: a(13, "#c7a9ff"),
      brightCyan: a(14, "#a4daff"),
      brightWhite: a(15, "#e6ebff")
    };
  };
  var createAltTerm = (d) => {
    const term = new Dl({
      cols: 100,
      rows: 30,
      scrollback: 0,
      cursorBlink: true,
      allowProposedApi: false,
      convertEol: false,
      fontFamily: css("--oc-mono", "ui-monospace, Menlo, Consolas, monospace"),
      fontSize: 13,
      lineHeight: 1.15,
      theme: themeFromPage(),
      macOptionIsMeta: false,
      rightClickSelectsWord: false,
      screenReaderMode: false
    });
    const fit = new o();
    term.loadAddon(fit);
    term.open(d.box);
    const feed = createFeed(term, () => {
      if (lastCols > 0) d.resize(term.cols, term.rows);
    });
    let disposed = false;
    let offset = 0;
    let running = false;
    let again = false;
    let lastCols = 0;
    let lastRows = 0;
    let fitTimer;
    const pull2 = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          for (; ; ) {
            const r = await d.pull(offset, feed.gen()).catch(() => null);
            if (disposed || !r || !r.active) break;
            offset = feed.apply(r);
            if (!r.more) break;
          }
        } while (again && !disposed);
      } finally {
        running = false;
      }
    };
    let queue = "";
    let sending = false;
    const flush = async () => {
      if (sending) return;
      sending = true;
      try {
        while (queue && !disposed) {
          const [part] = pieces(queue, SEND_PIECE);
          queue = queue.slice(part.length);
          await d.send(part).catch(() => false);
        }
      } finally {
        sending = false;
      }
    };
    const dataSub = term.onData((s15) => {
      if (!feed.accepting() && isAutoReply(s15)) return;
      queue += s15;
      void flush();
    });
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if (e.metaKey) return false;
      if (e.ctrlKey && e.shiftKey && (e.key === "C" || e.key === "V" || e.key === "c" || e.key === "v")) return false;
      return true;
    });
    const doFit = () => {
      if (disposed) return;
      const t = themeFromPage();
      if (term.options.theme?.background !== t.background || term.options.theme?.foreground !== t.foreground) term.options.theme = t;
      const p = fit.proposeDimensions();
      if (!p || !Number.isFinite(p.cols) || !Number.isFinite(p.rows) || p.cols < 2 || p.rows < 2) return;
      if (p.cols !== term.cols || p.rows !== term.rows) term.resize(p.cols, p.rows);
      d.box.dataset.size = `${term.cols}x${term.rows}`;
      if (p.cols !== lastCols || p.rows !== lastRows) {
        lastCols = p.cols;
        lastRows = p.rows;
        d.resize(p.cols, p.rows);
      }
    };
    const refit = () => {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(doFit, 60);
    };
    const ro2 = new ResizeObserver(refit);
    ro2.observe(d.box);
    d.box.addEventListener("mousedown", () => term.focus());
    doFit();
    void pull2();
    return {
      poke: () => {
        void pull2();
      },
      refit,
      focus: () => term.focus(),
      hasFocus: () => d.box.contains(document.activeElement),
      size: () => ({ cols: term.cols, rows: term.rows }),
      dispose: () => {
        if (disposed) return;
        disposed = true;
        clearTimeout(fitTimer);
        ro2.disconnect();
        dataSub.dispose();
        term.dispose();
        d.box.replaceChildren();
      }
    };
  };

  // src/panel/savedclient.ts
  var SERVICE_TIMEOUT_MS = 1e4;
  var NOT_RESPONDING = "service not responding";
  var TimedOut = class extends Error {
  };
  var withTimeout = (p, ms2) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new TimedOut(NOT_RESPONDING)), ms2);
    p.then((v3) => {
      clearTimeout(t);
      resolve(v3);
    }, (e) => {
      clearTimeout(t);
      reject(e);
    });
  });
  var createSavedClient = (d) => {
    const ms2 = d.timeoutMs ?? SERVICE_TIMEOUT_MS;
    const st2 = d.state;
    const timed = (method, path, body) => withTimeout(d.call(method, path, body), ms2);
    const apply = (json) => {
      const a = parseSavedAnswer(json);
      if (!a) return false;
      st2.commands = a.commands;
      st2.persistent = a.persistent;
      st2.bad = a.bad;
      st2.loaded = true;
      st2.error = null;
      d.changed();
      return true;
    };
    const why = (e) => e instanceof TimedOut ? NOT_RESPONDING : "Can\u2019t reach the service";
    const load = async () => {
      try {
        const r = await timed("GET", "/saved");
        if (r.status === 200 && apply(r.json)) return;
        st2.error = "Could not read the saved commands.";
      } catch (e) {
        st2.error = why(e) === NOT_RESPONDING ? "The service is not responding." : "Can\u2019t reach the service.";
      }
      st2.loaded = true;
      d.changed();
    };
    const save = async (id, name, command) => {
      try {
        const r = await timed("POST", "/saved", { ...id ? { id } : {}, name, command });
        if (r.status === 200 && apply(r.json)) {
          const persisted = r.json?.persisted === true;
          d.toast(persisted ? "Saved" : st2.persistent ? "Saved, but writing the file failed: it is only in memory for now" : "Saved in memory only: the service has no data folder, so it is lost when it stops", persisted ? 1700 : 5e3);
          return { ok: true, persisted };
        }
        return { ok: false, error: typeof r.json?.error === "string" ? r.json.error : `HTTP ${r.status}` };
      } catch (e) {
        return { ok: false, error: why(e) };
      }
    };
    const del = async (id) => {
      try {
        const r = await timed("POST", "/saved/delete", { id });
        if (r.status === 200 && apply(r.json)) {
          d.toast("Deleted");
          return true;
        }
        if (r.status === 404) {
          await load();
          return true;
        }
      } catch (e) {
        d.toast(`Could not delete: ${why(e)}`, 3500);
        return true;
      }
      return false;
    };
    return { load, save, del, apply };
  };

  // src/core/markdown.ts
  var MARKDOWN_CMD_MAX = 1e4;
  var MAX_RUN = 198;
  var MAX_FENCE = MAX_RUN + 1;
  var LONG_RUN = "`".repeat(MAX_RUN + 1);
  var breakRuns = (s15) => s15.includes(LONG_RUN) ? s15.replace(/`{199,}/g, (run2) => run2.match(/`{1,198}/g).join(ZWSP)) : s15;
  var buildMarkdown = (input) => {
    const max = Math.max(1e3, input.maxChars ?? Number.POSITIVE_INFINITY);
    let cmd = wellFormed(input.cmd).replace(/\r\n?/g, "\n").replace(/\s+$/, "");
    const cmdMax = Math.min(MARKDOWN_CMD_MAX, Math.floor(max / 2));
    const cmdCut = cmd.length > cmdMax;
    if (cmdCut) cmd = `${safeHead(cmd, cmdMax)} \u2026(command cut)`;
    const head = breakRuns(`$ ${cmd}`);
    const lines = cleanOutput(input.output).map(breakRuns);
    const total = lines.length;
    const note = (omitted) => omitted > 0 ? `\u2026 ${omitted} ${omitted === 1 ? "line omitted" : "lines omitted"} (clipboard limit)` : "";
    const assemble = (n, body2) => {
      const inner = [head, ...n ? [n] : [], ...body2].join("\n");
      const fence = fenceFor(inner);
      return `${fence}sh
${inner}
${fence}`;
    };
    const whole = assemble("", lines);
    if (whole.length <= max) return { text: whole, omittedLines: 0, cutLine: false, totalLines: total, cmdCut };
    const reserve = 2 * MAX_FENCE + "sh\n".length + 2 + head.length + 1 + note(total).length + 1;
    const budget = max - reserve;
    let start = total;
    let used = 0;
    for (let i = total - 1; i >= 0; i--) {
      const need = lines[i].length + 1;
      if (used + need > budget) break;
      used += need;
      start = i;
    }
    let body = lines.slice(start);
    let cutLine = false;
    if (total > 0 && start === total) {
      body = [`\u2026${safeTail(lines[total - 1], Math.max(0, budget - 2))}`];
      start = total - 1;
      cutLine = true;
    }
    let text = assemble(note(start), body);
    while (text.length > max && body.length > 1) {
      body = body.slice(1);
      start++;
      text = assemble(note(start), body);
    }
    if (text.length > max) {
      body = [];
      start = total;
      text = assemble(note(start), body);
    }
    return { text, omittedLines: start, cutLine, totalLines: total, cmdCut };
  };

  // src/core/gitstatus.ts
  var branchLabel = (g) => g.detached ? "detached" : g.unborn ? `${g.branch ?? "?"} (no commits)` : g.branch ?? "?";
  var gitTitle = (g) => {
    const parts = [g.detached ? "HEAD is detached" : `branch ${g.branch ?? "?"}${g.unborn ? " (no commits yet)" : ""}`];
    if (g.upstream) parts.push(g.gone ? `upstream ${g.upstream} is gone` : `upstream ${g.upstream}`);
    const plus = g.truncated ? " or more" : "";
    if (g.modified) parts.push(`${g.modified}${plus} modified`);
    if (g.untracked) parts.push(`${g.untracked}${plus} new`);
    if (g.conflicts) parts.push(`${g.conflicts}${plus} in conflict`);
    if (g.ahead) parts.push(`${g.ahead} ahead`);
    if (g.behind) parts.push(`${g.behind} behind`);
    if (!g.modified && !g.untracked && !g.conflicts) parts.push("clean");
    return parts.join(" \xB7 ");
  };

  // src/core/notify.ts
  var DEFAULT_AFTER_SEC = 10;
  var MAX_AFTER_SEC = 86400;
  var MIN_GAP_MS = 2e3;
  var CMD_SHOWN = 60;
  var BADGE_MAX = 999;
  var defaultNotifyPrefs = () => ({ afterSec: DEFAULT_AFTER_SEC });
  var parseNotifyPrefs = (raw) => {
    const d = defaultNotifyPrefs();
    if (typeof raw !== "object" || raw === null || raw.v !== 1) return d;
    const n = raw.afterSec;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > MAX_AFTER_SEC) return d;
    return { afterSec: Math.round(n) };
  };
  var serializeNotifyPrefs = (p) => ({ v: 1, afterSec: p.afterSec });
  var durationOf = (f) => f.endedAt === null ? 0 : Math.max(0, f.endedAt - f.startedAt);
  var worthNotifying = (f, prefs) => {
    if (prefs.afterSec <= 0) return false;
    if (f.interrupted || f.aborted) return false;
    if (f.endedAt === null || f.exit === null) return false;
    return durationOf(f) > prefs.afterSec * 1e3;
  };
  var formatDuration = (ms2) => {
    const s15 = Math.max(0, Math.round(ms2 / 1e3));
    if (s15 < 60) return `${s15} s`;
    const m = Math.floor(s15 / 60);
    if (m < 60) return s15 % 60 ? `${m} min ${s15 % 60} s` : `${m} min`;
    const h2 = Math.floor(m / 60);
    return m % 60 ? `${h2} h ${m % 60} min` : `${h2} h`;
  };
  var ANSI2 = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b./g;
  var shortCommand = (cmd, max = CMD_SHOWN) => {
    const lines = wellFormed(cmd).replace(ANSI2, "").split(/\r\n|\r|\n/).map((l) => l.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
    let first = lines[0] ?? "";
    const more = lines.length > 1;
    if (first.length > max || more && first.length > max - 2) first = `${safeHead(first, max - 1).trimEnd()}\u2026`;
    else if (more) first = `${first} \u2026`;
    return first;
  };
  var noticeFor = (f) => {
    const ok = f.exit === 0;
    const what = shortCommand(f.cmd) || "(command)";
    const dur = formatDuration(durationOf(f));
    return ok ? { kind: "success", message: `\u2713 ${what} \xB7 ${dur}` } : { kind: "error", message: `\u2715 exit ${String(f.exit)} \xB7 ${what} \xB7 ${dur}` };
  };
  var summaryNotice = (list) => {
    const failed = list.filter((f) => f.exit !== 0).length;
    return { kind: failed ? "error" : "success", message: `${list.length} commands finished${failed ? ` (${failed} failed)` : ""}` };
  };
  var createNotifier = (deps) => {
    const gap = deps.gapMs ?? MIN_GAP_MS;
    const unseen = /* @__PURE__ */ new Map();
    let pending = [];
    let lastToast = -Infinity;
    let timer = null;
    let shownBadge = null;
    const key = (f) => `${f.sessionId}:${f.blockId}`;
    const paintBadge = () => {
      const n = unseen.size ? Math.min(unseen.size, BADGE_MAX) : null;
      if (n === shownBadge) return;
      shownBadge = n;
      deps.badge(n);
    };
    const dropTimer = () => {
      if (timer !== null) {
        deps.clearTimer(timer);
        timer = null;
      }
    };
    const flush = () => {
      timer = null;
      const list = pending;
      pending = [];
      if (!list.length) return;
      lastToast = deps.now();
      deps.toast(list.length === 1 ? noticeFor(list[0]) : summaryNotice(list));
    };
    return {
      /** A block finished. `inView`: the panel is visible and focused AND this block's tab is shown in a pane. */
      finished: (f, prefs, inView) => {
        if (!worthNotifying(f, prefs)) return "ignored";
        if (inView) return "seen";
        if (unseen.has(key(f))) return "notified";
        unseen.set(key(f), f);
        paintBadge();
        const wait = lastToast + gap - deps.now();
        if (wait <= 0 && timer === null && !pending.length) {
          lastToast = deps.now();
          deps.toast(noticeFor(f));
        } else {
          pending.push(f);
          if (timer === null) timer = deps.setTimer(flush, Math.max(0, wait));
        }
        return "notified";
      },
      /** The owner is looking at these tabs (the panel is visible and focused): what finished there is seen. `null` = every tab. */
      seen: (sessions) => {
        for (const [k, f] of unseen) if (!sessions || sessions.has(f.sessionId)) unseen.delete(k);
        pending = sessions === null ? [] : pending.filter((f) => !sessions.has(f.sessionId));
        if (!pending.length) dropTimer();
        paintBadge();
      },
      /** A tab was closed: nothing of it is waiting to be seen. */
      forget: (sessionId) => {
        for (const [k, f] of unseen) if (f.sessionId === sessionId) unseen.delete(k);
        pending = pending.filter((f) => f.sessionId !== sessionId);
        if (!pending.length) dropTimer();
        paintBadge();
      },
      unseenCount: () => unseen.size,
      pendingCount: () => pending.length,
      /** The badge is gone from the host (e.g. it cleared it when the panel was opened): say it again on the next change. */
      resetBadge: () => {
        shownBadge = null;
      }
    };
  };

  // src/core/sessions.ts
  var MAX_SESSIONS = 8;
  var pickActiveAfterClose = (order, closing, active2) => {
    const rest = order.filter((id) => id !== closing);
    if (!rest.length) return null;
    if (active2 !== null && active2 !== closing && rest.includes(active2)) return active2;
    const i = order.indexOf(closing);
    if (i < 0) return active2 !== null && rest.includes(active2) ? active2 : rest[0];
    return rest[Math.min(i, rest.length - 1)];
  };
  var tabState = (blocks) => {
    const busy = blocks.some((b2) => b2.state !== "done");
    let failed = false;
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (blocks[i].state !== "done") continue;
      failed = !blocks[i].interrupted && blocks[i].exit !== null && blocks[i].exit !== 0;
      break;
    }
    return { busy, failed };
  };
  var needsReattach = (listed, known) => listed.count === 0 || listed.idle === true || known.known && listed.boot !== known.boot;
  var NAME_MAX2 = 40;
  var normalizeName = (raw) => {
    if (typeof raw !== "string") return null;
    const t = raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX2).trim();
    return t || null;
  };
  var autoName = (cwdShort) => {
    const parts = cwdShort.split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "/";
  };
  var SID = /^s\d{1,6}$/;
  var parseTabs = (raw, boot2) => {
    const out = { names: /* @__PURE__ */ new Map(), active: null };
    if (typeof raw !== "object" || raw === null) return out;
    const r = raw;
    if (r.v !== 1 || r.boot !== boot2) return out;
    if (typeof r.names === "object" && r.names !== null) {
      for (const [k, v3] of Object.entries(r.names)) {
        const n = normalizeName(v3);
        if (SID.test(k) && n) out.names.set(k, n);
      }
    }
    if (typeof r.active === "string" && SID.test(r.active)) out.active = r.active;
    return out;
  };
  var serializeTabs = (names2, live, active2, boot2) => {
    const ids = new Set(live);
    const o2 = {};
    for (const [k, v3] of names2) if (ids.has(k)) o2[k] = v3;
    return { v: 1, boot: boot2, names: o2, active: active2 !== null && ids.has(active2) ? active2 : null };
  };

  // src/core/layout.ts
  var MAX_PANES = 2;
  var MIN_PANE_PX = 120;
  var DIVIDER_PX = 6;
  var SIDE_BY_SIDE_MIN_PX = 480;
  var RATIO_STEP = 0.02;
  var SID2 = /^s\d{1,6}$/;
  var num = (n, dflt) => typeof n === "number" && Number.isFinite(n) ? n : dflt;
  var clampRatio = (ratio, totalPx2, minPx = MIN_PANE_PX) => {
    const r = num(ratio, 0.5);
    const usable = num(totalPx2, 0) - DIVIDER_PX;
    if (usable < 2 * minPx) return 0.5;
    const lo2 = minPx / usable;
    return Math.min(1 - lo2, Math.max(lo2, r));
  };
  var ratioFromDrag = (startRatio, deltaPx, totalPx2) => {
    const usable = Math.max(1, num(totalPx2, 0) - DIVIDER_PX);
    return clampRatio(num(startRatio, 0.5) + num(deltaPx, 0) / usable, totalPx2);
  };
  var nudgeRatio = (ratio, dir, totalPx2, step = RATIO_STEP) => clampRatio(num(ratio, 0.5) + dir * step, totalPx2);
  var effectiveOrientation = (o2, widthPx) => o2 === "row" && num(widthPx, 0) < SIDE_BY_SIDE_MIN_PX ? "column" : o2;
  var emptyLayout = () => ({ orientation: "row", ratio: 0.5, panes: [], focused: 0 });
  var single = (sid) => ({ orientation: "row", ratio: 0.5, panes: [sid], focused: 0 });
  var isSplit = (l) => l.panes.length === MAX_PANES;
  var focusedSession = (l) => l.panes[l.focused] ?? l.panes[0] ?? null;
  var sameLayout = (a, b2) => JSON.stringify(a) === JSON.stringify(b2);
  var showSession = (l, sid) => {
    const at2 = l.panes.indexOf(sid);
    if (at2 >= 0) return l.focused === at2 ? l : { ...l, focused: at2 };
    if (!l.panes.length) return { ...l, panes: [sid], focused: 0 };
    return { ...l, panes: l.panes.map((p, i) => i === l.focused ? sid : p) };
  };
  var splitPick = (l, order) => {
    for (let i = order.length - 1; i >= 0; i--) if (!l.panes.includes(order[i])) return order[i];
    return null;
  };
  var splitLayout = (l, o2, sid) => {
    if (isSplit(l)) return l.orientation === o2 ? l : { ...l, orientation: o2 };
    if (!l.panes.length || l.panes.includes(sid)) return l;
    return { orientation: o2, ratio: 0.5, panes: [l.panes[0], sid], focused: 1 };
  };
  var unsplit = (l) => isSplit(l) ? { ...l, panes: [l.panes[l.focused] ?? l.panes[0]], focused: 0 } : l;
  var afterClose = (l, closing, order) => {
    const remaining = order.filter((id) => id !== closing);
    const at2 = l.panes.indexOf(closing);
    if (at2 < 0) return l;
    if (remaining.length === 0) return { ...l, panes: [], focused: 0 };
    if (remaining.length === 1) return single(remaining[0]);
    const free = order.filter((id) => id === closing || !l.panes.includes(id));
    const next = pickActiveAfterClose(free, closing, closing);
    if (next === null) return unsplit({ ...l, panes: l.panes.filter((p) => p !== closing), focused: 0 });
    return { ...l, panes: l.panes.map((p) => p === closing ? next : p) };
  };
  var reconcile = (l, existing, fallback) => {
    const seen = /* @__PURE__ */ new Set();
    const panes = l.panes.filter((p) => existing.includes(p) && !seen.has(p) && !!seen.add(p)).slice(0, MAX_PANES);
    if (!panes.length) {
      const sid = fallback !== null && existing.includes(fallback) ? fallback : existing[0];
      return sid === void 0 ? { ...l, panes: [], focused: 0 } : { ...single(sid), orientation: l.orientation, ratio: l.ratio };
    }
    const keepsFocus = panes.length === l.panes.length ? l.focused : 0;
    return { ...l, panes, focused: Math.min(keepsFocus, panes.length - 1) };
  };
  var serializeLayout = (l, boot2) => ({
    v: 1,
    boot: boot2,
    orientation: l.orientation,
    ratio: Math.round(l.ratio * 1e3) / 1e3,
    panes: [...l.panes],
    focused: l.focused
  });
  var parseLayout = (raw, boot2) => {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw;
    if (r.v !== 1 || r.boot !== boot2) return null;
    if (r.orientation !== "row" && r.orientation !== "column") return null;
    if (!Array.isArray(r.panes) || r.panes.length < 1 || r.panes.length > MAX_PANES) return null;
    if (!r.panes.every((p) => typeof p === "string" && SID2.test(p)) || new Set(r.panes).size !== r.panes.length) return null;
    const ratio = Math.min(0.9, Math.max(0.1, num(r.ratio, 0.5)));
    const focused = Number.isInteger(r.focused) && r.focused >= 0 && r.focused < r.panes.length ? r.focused : 0;
    return { orientation: r.orientation, ratio, panes: [...r.panes], focused };
  };

  // src/panel/main.ts
  var host = connectHost();
  var app = document.querySelector("#app");
  var WINDOW2 = 2e3;
  var tabs = /* @__PURE__ */ new Map();
  var layout = emptyLayout();
  var layoutStored;
  var panesEl;
  var stash;
  var divider;
  var paneEls = [];
  var initialId = null;
  var maxSessions = MAX_SESSIONS;
  var directory = null;
  var history = [];
  var notifyPrefs = defaultNotifyPrefs();
  var gitOn = true;
  var notifier = createNotifier({
    toast: (n) => {
      try {
        void Promise.resolve(host.toast?.({ kind: n.kind, message: n.message })).catch(() => void 0);
      } catch {
      }
    },
    badge: (c) => {
      try {
        void Promise.resolve(host.setBadge?.(c)).catch(() => void 0);
      } catch {
      }
    },
    now: () => Date.now(),
    setTimer: (fn2, ms2) => setTimeout(fn2, ms2),
    clearTimer: (h2) => clearTimeout(h2)
  });
  var panelInView = () => document.visibilityState === "visible" && document.hasFocus();
  var shownSessions = () => new Set(layout.panes);
  var markSeen = () => {
    if (panelInView()) notifier.seen(shownSessions());
  };
  var announce = (tab, m) => {
    const f = { sessionId: tab.id, blockId: m.id, cmd: m.cmd, exit: m.exit, startedAt: m.startedAt, endedAt: m.endedAt, interrupted: m.interrupted === true, aborted: m.aborted === true };
    notifier.finished(f, notifyPrefs, panelInView() && layout.panes.includes(tab.id));
  };
  var histfile = { enabled: false, status: "off", reason: "", source: "", entries: [], truncated: false, at: 0 };
  var histRev = 0;
  var histCache = null;
  var touchHistory = () => {
    histRev++;
  };
  var allHistory = () => {
    if (histCache && histCache.rev === histRev) return histCache.list;
    const blocks = [...tabs.values()].flatMap((t) => [...t.blocks.values()].map((b2) => ({ cmd: b2.meta.cmd, startedAt: b2.meta.startedAt })));
    const list = dedupeHistory(commandsNewestFirst(blocks), history, histfile.enabled && histfile.status === "ok" ? histfile.entries : []);
    histCache = { rev: histRev, list };
    return list;
  };
  var events = 0;
  var polls = 0;
  var lastEvent = 0;
  var lastPoll = 0;
  var clipMethod = "none yet";
  var showDiag = false;
  var attached = false;
  var boot = null;
  var run = null;
  var bootKnown = false;
  var auto = DEFAULT_AUTO;
  var foldStored;
  var pinsStored;
  var tabsStored;
  var savedFolds = /* @__PURE__ */ new Map();
  var savedPins = /* @__PURE__ */ new Map();
  var compact = false;
  var names = /* @__PURE__ */ new Map();
  var wantedActive = null;
  var focusedPane = () => paneEls[Math.min(layout.focused, paneEls.length - 1)];
  var tabOf = (pane) => {
    const sid = layout.panes[pane.idx];
    return sid === void 0 ? void 0 : tabs.get(sid);
  };
  var focusedTab = () => tabOf(focusedPane());
  var paneFor = (sid) => {
    const i = layout.panes.indexOf(sid);
    return i < 0 ? void 0 : paneEls[i];
  };
  var ICON = {
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    output: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    both: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    replay: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
    enter: '<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    foldall: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
    unfoldall: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    dup: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    splitr: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    splitb: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4-2v-4L3 5z"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    markdown: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M6 15V9l2.5 3L11 9v6M15 9v5m0 0-2-2m2 2 2-2"/>',
    unsplit: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9 6 6M15 9l-6 6"/>'
  };
  var icon2 = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  var el3 = (tag, cls = "", html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== void 0) n.innerHTML = html;
    return n;
  };
  var tbtn = (ic2, title, onClick) => {
    const b2 = el3("button", "tbtn", icon2(ic2));
    b2.title = title;
    b2.setAttribute("aria-label", title);
    b2.type = "button";
    b2.addEventListener("mousedown", (e) => e.preventDefault());
    b2.addEventListener("click", () => onClick(b2));
    return b2;
  };
  var flash = (b2, ic2) => {
    const old = b2.innerHTML;
    b2.innerHTML = icon2("check");
    b2.classList.add("done");
    setTimeout(() => {
      b2.innerHTML = old;
      b2.classList.remove("done");
    }, 1100);
    void ic2;
  };
  var short = (p) => p.replace(/^\/(?:Users|home)\/[^/]+/, "~");
  var tail = (p) => {
    const parts = p.split("/").filter(Boolean);
    return p.length > 26 && parts.length > 2 ? `\u2026/${parts.slice(-2).join("/")}` : p;
  };
  var fmt = (ms2) => ms2 < 1e3 ? `${ms2}ms` : ms2 < 6e4 ? `${(ms2 / 1e3).toFixed(ms2 < 1e4 ? 1 : 0)}s` : `${Math.floor(ms2 / 6e4)}m ${Math.round(ms2 % 6e4 / 1e3)}s`;
  var call = async (method, path, body) => {
    const r = await host.serviceRequest({ method, path, ...body === void 0 ? {} : { body: JSON.stringify(body) } });
    let json = null;
    try {
      json = JSON.parse(r.body);
    } catch {
    }
    return { status: r.status, json };
  };
  var savedState = { commands: [], persistent: false, loaded: false, bad: 0, error: null };
  var renderSaved = () => {
    for (const p of paneEls) p.sp?.refresh();
  };
  var savedClient = createSavedClient({ call, state: savedState, toast, changed: renderSaved });
  var loadSaved = savedClient.load;
  var saveSaved = savedClient.save;
  var deleteSaved = savedClient.del;
  var suggestName = (cmd) => {
    const one = cmd.split("\n")[0].replace(/\s+/g, " ").trim();
    return one.length > 40 ? `${one.slice(0, 39)}\u2026` : one;
  };
  var requestComplete = async (sessionId, line, cursor) => {
    try {
      const r = await Promise.race([
        call("POST", "/complete", { sessionId, line, cursor }),
        new Promise((res) => setTimeout(() => res(null), 1200))
      ]);
      return r && r.status === 200 && r.json && Array.isArray(r.json.items) ? r.json : null;
    } catch {
      return null;
    }
  };
  var toastTimer;
  var toast = (text, ms2 = 1700) => {
    const t = document.querySelector(".toast");
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), ms2);
  };
  var LIMIT = 32e3;
  var copyText = async (text, what) => {
    let method = "";
    let body = text;
    if (text.length <= LIMIT) {
      try {
        await host.writeClipboard(text);
        method = "host";
      } catch {
      }
    }
    if (!method) {
      try {
        await navigator.clipboard.writeText(text);
        method = "navigator";
      } catch {
      }
    }
    if (!method) {
      const ta2 = document.createElement("textarea");
      ta2.value = text;
      ta2.style.position = "fixed";
      ta2.style.opacity = "0";
      document.body.append(ta2);
      ta2.select();
      try {
        if (document.execCommand("copy")) method = "execCommand";
      } catch {
      }
      ta2.remove();
    }
    if (!method && text.length > LIMIT) {
      body = text.slice(-LIMIT);
      try {
        await host.writeClipboard(body);
        method = "host (truncated)";
      } catch {
      }
    }
    clipMethod = method || "FAILED";
    toast(!method ? "Could not copy \u2014 see diagnostics (i)" : body.length < text.length ? `Copied the last ${LIMIT.toLocaleString()} characters of ${what} (clipboard limit)` : `Copied ${what}`);
    renderDiag();
    return !!method;
  };
  var sendToChat = async (vb, explain, btn) => {
    const m = vb.meta;
    const msg = buildChatMessage({ cmd: m.cmd, output: vb.view.text(), exit: m.exit, cwd: short(m.cwd), explain });
    const cut = msg.omittedLines > 0 || msg.cutLine ? ` (output cut: ${msg.omittedLines > 0 ? `${msg.omittedLines.toLocaleString("en-US")} lines omitted` : "last line cut"})` : "";
    try {
      if (typeof host.compose !== "function") throw Object.assign(new Error("compose is not available"), { code: "UNSUPPORTED" });
      await host.compose({ text: msg.text, mode: "append" });
      toast(`Put in the chat field${cut}`, 2800);
      if (btn.classList.contains("tbtn")) flash(btn, "chat");
    } catch (e) {
      const code = String(e?.code ?? (e instanceof Error ? e.message : e));
      const copied = await copyText(msg.text, "o texto");
      toast(copied ? `Could not fill the chat field (${code}). The text was copied: paste it into the chat.${cut}` : `Could not fill the chat field (${code}) or copy the text.`, 6e3);
    }
  };
  var refreshPinned = (tab) => {
    const n = tab.pinEl.querySelectorAll(":scope > .block").length;
    const sec = pinSection(n);
    tab.pinEl.style.display = sec.visible ? "" : "none";
    tab.pinEl.querySelector(".pinhead span").textContent = sec.label;
  };
  var setPinned = (vb, value, remember = true) => {
    const tab = vb.tab;
    if (remember) {
      if (value) tab.pins.add(vb.meta.id);
      else tab.pins.delete(vb.meta.id);
      savePins();
    }
    const inPinned = vb.el.parentElement === tab.pinEl;
    if (value !== inPinned) {
      const siblings = (box) => [...box.children].filter((c) => c.classList.contains("block"));
      const target = value ? tab.pinEl : tab.list;
      const beforeId = insertBefore(siblings(target).map((c) => Number(c.dataset.id)), vb.meta.id);
      const ref = beforeId === null ? null : siblings(target).find((c) => Number(c.dataset.id) === beforeId) ?? null;
      target.insertBefore(vb.el, ref);
    }
    vb.el.classList.toggle("pinned", value);
    vb.star.style.display = value ? "" : "none";
    vb.pinBtn.classList.toggle("on", value);
    vb.pinBtn.title = value ? "Unpin this block" : "Pin this block to the top";
    vb.pinBtn.setAttribute("aria-label", vb.pinBtn.title);
    vb.pinBtn.setAttribute("aria-pressed", String(value));
    refreshPinned(tab);
  };
  var markHits = (pane, r) => {
    for (const vb of pane.marked) {
      vb.el.classList.remove("hit");
      vb.hits.style.display = "none";
    }
    pane.marked.clear();
    if (!r) return;
    const tab = tabOf(pane);
    if (!tab) return;
    for (const [id, n] of r.perBlock) {
      const vb = tab.blocks.get(id);
      if (!vb) continue;
      vb.el.classList.add("hit");
      vb.hits.textContent = `${n}${r.truncated.has(id) ? "+" : ""} ${n === 1 || n === 0 ? "match" : "matches"}`;
      vb.hits.style.display = "";
      pane.marked.add(vb);
    }
  };
  var gotoHit = (pane, hit) => {
    pane.curHit?.classList.remove("curhit");
    pane.curHit = null;
    const tab = tabOf(pane);
    if (!hit || !tab) return;
    const vb = tab.blocks.get(hit.id);
    if (!vb) return;
    if (vb.flt.isOpen()) vb.flt.close();
    if (vb.collapsed) setCollapsed(vb, false, false);
    flushLines(vb);
    if (hit.row < vb.base) {
      vb.expanded = true;
      vb.base = 0;
      vb.lines.replaceChildren();
      for (let i = 0; i < vb.view.lineCount(); i++) vb.view.dirty.add(i);
      flushLines(vb);
    }
    const row = vb.lines.children[hit.row - vb.base];
    if (!row) return;
    row.classList.add("curhit");
    pane.curHit = row;
    select(tab, vb.meta.id, false);
    row.scrollIntoView({ block: "center" });
  };
  var blocksGone = (tab) => {
    prunePins(tab.pins, tab.blocks);
    savePins();
    refreshPinned(tab);
    for (const pane of paneEls) if (tabOf(pane) === tab && pane.sui.isOpen()) pane.sui.refreshNow();
  };
  var touchSearch = (tab) => {
    for (const pane of paneEls) if (pane.sui?.isOpen() && tabOf(pane) === tab) pane.sui.refreshSoon();
  };
  var placeActions = (vb) => {
    const meta = vb.head.querySelector(".meta");
    if (compact) {
      if (vb.actions.parentElement !== meta) meta.prepend(vb.actions);
    } else if (vb.actions.parentElement !== vb.subrow) vb.subrow.append(vb.actions);
  };
  var applyCompact = () => {
    document.documentElement.classList.toggle("compact", compact);
    for (const t of tabs.values()) for (const vb of t.blocks.values()) {
      placeActions(vb);
      paintMeta(vb);
    }
  };
  var openLink = async (url) => {
    const safe = safeHttpUrl(url);
    if (!safe) return;
    try {
      if (typeof host.openUrl !== "function") throw new Error("openUrl is not available");
      await host.openUrl(safe);
    } catch {
      await copyText(safe, "the link");
      toast("Could not open the link here \u2014 it was copied instead", 3500);
    }
  };
  var linkAt = (vb, e) => {
    const span = e.target?.closest?.(".lk");
    if (!span || !(vb.lines.contains(span) || vb.flt.flines.contains(span))) return null;
    let row = span;
    const box = vb.flt.flines.contains(span) ? vb.flt.flines.querySelector(".frows") : vb.lines;
    while (row && row.parentElement !== box) row = row.parentElement;
    if (!row || !box) return null;
    const s15 = Number(span.dataset.s);
    const en2 = Number(span.dataset.e);
    if (!Number.isInteger(s15) || !Number.isInteger(en2)) return null;
    const line = box === vb.lines ? Array.prototype.indexOf.call(vb.lines.children, row) + vb.base : Number(row.dataset.r);
    if (!Number.isInteger(line) || line < 0) return null;
    const link = findLinks(vb.view.lineText(line)).find((l) => l.start === s15 && l.end === en2);
    return link ? { span, link } : null;
  };
  var onOutputClick = (vb, e) => {
    if (e.button !== 0) return;
    const hit = linkAt(vb, e);
    if (!hit) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.containsNode(hit.span, true)) return;
    if (hit.link.kind === "url") {
      e.preventDefault();
      void openLink(hit.link.url);
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      void copyText(pathText(hit.link), "path");
    }
  };
  var hintLink = (vb, e) => {
    const hit = linkAt(vb, e);
    if (!hit || hit.span.title) return;
    hit.span.title = hit.link.kind === "url" ? `Open ${hit.link.url}` : `${pathText(hit.link)} \u2014 ${/Mac|iPhone|iPad/.test(navigator.platform) ? "\u2318" : "Ctrl"}+click copies it`;
  };
  var copyMarkdown = (vb, b2) => {
    const r = buildMarkdown({ cmd: vb.meta.cmd, output: vb.view.text(), maxChars: LIMIT });
    const what = r.omittedLines > 0 ? `as Markdown (${r.omittedLines.toLocaleString("en-US")} earlier lines left out: clipboard limit)` : "as Markdown";
    void copyText(r.text, what).then((ok) => ok && flash(b2, "markdown"));
  };
  var outputText = (vb) => vb.view.text();
  var bothText = (vb) => `$ ${vb.meta.cmd}
${outputText(vb)}`.trimEnd();
  var makeBlock = (tab, m) => {
    const root = el3("div", "block");
    root.dataset.id = String(m.id);
    const head = el3("div", "bhead");
    const cmdrow = el3("div", "cmdrow");
    const headCmd = el3("span", "cmd");
    const foldBtn = el3("button", "fold", icon2("chevron"));
    foldBtn.type = "button";
    foldBtn.title = "Collapse";
    foldBtn.setAttribute("aria-label", "Collapse or expand this block");
    foldBtn.setAttribute("aria-expanded", "true");
    foldBtn.addEventListener("mousedown", (e) => e.preventDefault());
    cmdrow.append(foldBtn, el3("span", "chev", "\u276F"), headCmd);
    const metaBox = el3("div", "meta");
    const hits = el3("span", "hits");
    hits.style.display = "none";
    const star = el3("button", "pinmark", icon2("star"));
    star.type = "button";
    star.title = "Pinned \u2014 click to unpin";
    star.setAttribute("aria-label", "Unpin this block");
    star.style.display = "none";
    star.addEventListener("mousedown", (e) => e.preventDefault());
    const dur = el3("span");
    const pill = el3("span", "pill");
    const cnt = el3("span", "cnt");
    const explain = el3("button", "explain", `${icon2("chat")}<span>Explain error</span>`);
    explain.type = "button";
    explain.setAttribute("aria-label", "Explain error");
    explain.title = "Fills the chat field with the command, its output and a request to explain it (does not send)";
    explain.style.display = "none";
    explain.addEventListener("mousedown", (e) => e.preventDefault());
    metaBox.append(explain, hits, star, cnt, dur, pill);
    head.append(cmdrow, metaBox);
    const subrow = el3("div", "bsub");
    const sub = el3("span", "cwd");
    const prev = el3("span", "prev");
    const view = new AnsiView();
    const out = el3("div", "out");
    const more = el3("div", "more");
    const lines = el3("div", "lines");
    const note = el3("div", "note");
    const flt = attachBlockFilter({ view, out, isCollapsed: () => vb.collapsed, expand: () => setCollapsed(vb, false, false) });
    out.append(flt.bar, more, lines, flt.flines, note);
    const actions = el3("div", "actions");
    subrow.append(sub, prev, actions);
    const altBox = el3("div", "altbox");
    root.append(head, subrow, altBox, out);
    const vb = {
      tab,
      altBox,
      alt: null,
      meta: m,
      view,
      have: 0,
      pulling: false,
      again: false,
      el: root,
      headCmd,
      dur,
      pill,
      sub,
      out,
      more,
      lines,
      note,
      actions,
      base: 0,
      expanded: false,
      collapsed: false,
      fresh: tab.initialDone,
      pending: createPendingToggle((fn2, ms2) => setTimeout(fn2, ms2), (h2) => clearTimeout(h2)),
      foldBtn,
      prev,
      cnt,
      subrow,
      head,
      explain,
      flt,
      hits,
      star,
      pinBtn: null
    };
    explain.addEventListener("click", () => {
      void sendToChat(vb, true, explain);
    });
    lines.addEventListener("click", (e) => onOutputClick(vb, e));
    flt.flines.addEventListener("click", (e) => onOutputClick(vb, e));
    flt.flines.addEventListener("mouseover", (e) => hintLink(vb, e));
    star.addEventListener("click", (e) => {
      e.stopPropagation();
      setPinned(vb, false);
    });
    lines.addEventListener("mouseover", (e) => hintLink(vb, e));
    const pinBtn = tbtn("star", "Pin this block to the top", () => setPinned(vb, !vb.tab.pins.has(vb.meta.id)));
    vb.pinBtn = pinBtn;
    actions.append(
      tbtn("copy", "Copy command", (b2) => {
        void copyText(vb.meta.cmd, "command").then((ok) => ok && flash(b2, "copy"));
      }),
      tbtn("output", "Copy output  (\u2318\u21E7C)", (b2) => {
        void copyText(outputText(vb), "output").then((ok) => ok && flash(b2, "output"));
      }),
      tbtn("both", "Copy command + output", (b2) => {
        void copyText(bothText(vb), "command + output").then((ok) => ok && flash(b2, "both"));
      }),
      tbtn("markdown", "Copy as Markdown (a ```sh block with the command and the output)", (b2) => copyMarkdown(vb, b2)),
      tbtn("chat", "Send to chat (fills the chat field, does not send)", (b2) => {
        void sendToChat(vb, false, b2);
      }),
      tbtn("filter", "Filter the lines of this block", () => vb.flt.open()),
      pinBtn,
      tbtn("bookmark", "Save this command\u2026 (name it; turn parts into {{parameters}})", () => {
        const p = paneFor(vb.tab.id) ?? focusedPane();
        p.sp.openForm({ name: suggestName(vb.meta.cmd), command: vb.meta.cmd });
      }),
      tbtn("edit", "Put the command in the editor", () => {
        setInput(paneFor(vb.tab.id) ?? focusedPane(), vb.meta.cmd);
      }),
      tbtn("replay", "Run again", () => {
        void submit(vb.tab, vb.meta.cmd);
      })
    );
    const stopBtn = tbtn("stop", "Interrupt (Ctrl-C)", () => {
      void interrupt(vb.tab);
    });
    stopBtn.classList.add("stopbtn");
    actions.append(stopBtn);
    placeActions(vb);
    root.addEventListener("mousedown", () => select(tab, m.id, false));
    const selectionInCmd = () => {
      const sel = window.getSelection();
      return !!sel && !sel.isCollapsed && !!sel.anchorNode && !!sel.focusNode && headCmd.contains(sel.anchorNode) && headCmd.contains(sel.focusNode);
    };
    const onToggle = (e) => {
      if (e.detail > 1) vb.pending.cancel();
      const t = e.target;
      const onFold = !!t.closest(".fold");
      const d = toggleDecision({
        onFold,
        onControl: !onFold && (!!t.closest(".actions") || !!t.closest("button")),
        onCmdText: !!t.closest(".cmd"),
        detail: e.detail,
        selectionInCmd: selectionInCmd()
      });
      if (d === "no") return;
      if (onFold) window.getSelection()?.removeAllRanges();
      if (d === "now") {
        setCollapsed(vb, !vb.collapsed, true, true);
        return;
      }
      vb.pending.schedule(() => setCollapsed(vb, !vb.collapsed, true, true), () => vb.el.isConnected && tab.blocks.get(vb.meta.id) === vb);
    };
    head.addEventListener("click", onToggle);
    subrow.addEventListener("click", (e) => {
      if (vb.collapsed) onToggle(e);
    });
    more.addEventListener("click", (e) => {
      if (!e.target.closest("button")) return;
      vb.expanded = true;
      vb.base = 0;
      vb.lines.replaceChildren();
      for (let i = 0; i < vb.view.lineCount(); i++) vb.view.dirty.add(i);
      flushLines(vb);
    });
    return vb;
  };
  var rawAnswer = (j2) => j2 && typeof j2 === "object" && typeof j2.active === "boolean" && typeof j2.data === "string" && Number.isSafeInteger(j2.next) && Number.isSafeInteger(j2.from) && typeof j2.reset === "boolean" && typeof j2.more === "boolean" && Number.isSafeInteger(j2.gen) && Number.isSafeInteger(j2.seen) && Number.isSafeInteger(j2.total) ? j2 : null;
  var sizeAltBox = (vb) => {
    const h2 = vb.tab.list.clientHeight;
    const room = h2 > 0 ? h2 - vb.head.offsetHeight - vb.subrow.offsetHeight - 40 : 440;
    vb.altBox.style.height = `${Math.max(200, Math.min(1400, Math.floor(room)))}px`;
  };
  var syncAlt = (vb) => {
    const on2 = vb.meta.alt === true && vb.meta.state !== "done";
    vb.el.classList.toggle("alt", on2);
    if (on2 && !vb.alt) {
      if (vb.collapsed) setCollapsed(vb, false, false);
      sizeAltBox(vb);
      const sid = vb.tab.id;
      const id = vb.meta.id;
      vb.alt = createAltTerm({
        box: vb.altBox,
        pull: async (from, gen) => {
          const r = await call("GET", `/raw?sessionId=${encodeURIComponent(sid)}&id=${id}&from=${from}${gen === null ? "" : `&gen=${gen}`}`);
          return r.status === 200 ? rawAnswer(r.json) : null;
        },
        send: async (data) => (await call("POST", "/input", { sessionId: sid, data })).status === 200,
        resize: (c, r) => {
          void call("POST", "/resize", { sessionId: sid, cols: c, rows: r, alt: true });
        }
      });
      const pane = paneFor(sid);
      if (pane && pane === focusedPane()) vb.alt.focus();
      vb.el.scrollIntoView({ block: "start" });
    } else if (!on2 && vb.alt) {
      const had = vb.alt.hasFocus();
      vb.alt.dispose();
      vb.alt = null;
      if (had) paneFor(vb.tab.id)?.ta.focus();
    }
  };
  var refitAlts = () => {
    for (const t of tabs.values()) for (const vb of t.blocks.values()) if (vb.alt) {
      sizeAltBox(vb);
      vb.alt.refit();
    }
  };
  var pokeAlts = () => {
    for (const t of tabs.values()) for (const vb of t.blocks.values()) vb.alt?.poke();
  };
  var paintMeta = (vb) => {
    const m = vb.meta;
    vb.headCmd.textContent = m.cmd;
    vb.headCmd.title = compact ? `${m.cmd}
${m.cwd}` : "";
    vb.sub.textContent = short(m.cwd);
    vb.subrow.title = vb.collapsed ? short(m.cwd) : "";
    vb.el.classList.remove("ok", "fail", "running", "pending", "interrupted");
    const kind = m.state === "done" ? m.interrupted ? "interrupted" : m.exit === 0 ? "ok" : "fail" : m.state;
    vb.el.classList.add(kind);
    vb.explain.style.display = canExplain(m) ? "" : "none";
    vb.pill.innerHTML = m.state === "done" ? m.interrupted ? "\u23F9 interrupted" : m.exit === 0 ? "\u2713" : `\u2715 ${m.exit}` : '<span class="spin"></span> running';
    vb.pill.title = m.interrupted ? "Was running when the service stopped; the real result is not known" : "";
    vb.dur.textContent = m.state === "done" && m.endedAt ? fmt(m.endedAt - m.startedAt) : "";
    vb.actions.querySelector(".stopbtn").style.display = m.state === "done" ? "none" : "";
    const notes = [];
    if (m.fullscreen && !m.alt) notes.push("This program used the full screen (vim, less, htop\u2026). Its screen is not kept: only what it printed before and after is shown here.");
    if (m.truncated) notes.push("Output was capped; the rest was dropped (the cap shrinks as more tabs are open).");
    vb.note.textContent = notes.join(" ");
    vb.note.classList.toggle("warn", notes.length > 0);
    vb.note.style.display = notes.length ? "" : "none";
    maybeAutoCollapse(vb);
    syncAlt(vb);
  };
  var paintPreview = (vb) => {
    const p = previewFromLines(vb.view.lineCount(), (i) => vb.view.lineText(i));
    vb.prev.textContent = p.first;
    vb.cnt.textContent = linesLabel(p.lines);
  };
  var flushLines = (vb) => {
    touchSearch(vb.tab);
    if (vb.collapsed) {
      vb.view.dirty.clear();
      paintPreview(vb);
      return;
    }
    const count = vb.view.lineCount();
    if (!vb.expanded && count - vb.base > WINDOW2 + 500) {
      const drop = count - vb.base - WINDOW2;
      for (let i = 0; i < drop; i++) vb.lines.firstElementChild?.remove();
      vb.base += drop;
    }
    while (vb.lines.childElementCount < count - vb.base) vb.lines.append(el3("div"));
    const kids = vb.lines.children;
    for (const i of vb.view.dirty) {
      const k = kids[i - vb.base];
      if (k && i < count) k.innerHTML = vb.view.lineHtml(i);
    }
    vb.view.dirty.clear();
    vb.more.innerHTML = vb.base > 0 ? `\u2026 ${vb.base.toLocaleString()} earlier lines hidden \xB7 <button type="button">show all</button>` : "";
    vb.more.style.display = vb.base > 0 ? "" : "none";
    vb.out.classList.toggle("none", count === 0);
    vb.flt.onOutput();
  };
  var pendingFlush = /* @__PURE__ */ new Set();
  var flushQueued = false;
  var queueFlush = (vb) => {
    pendingFlush.add(vb);
    if (flushQueued) return;
    flushQueued = true;
    const run2 = () => {
      if (!flushQueued) return;
      flushQueued = false;
      const touched = /* @__PURE__ */ new Set();
      for (const b2 of pendingFlush) {
        flushLines(b2);
        touched.add(b2.tab);
      }
      pendingFlush.clear();
      for (const t of touched) if (t.stick) scrollEnd(t);
    };
    requestAnimationFrame(run2);
    setTimeout(run2, 120);
  };
  var saveTimer;
  var foldDirty = false;
  var pinsDirty = false;
  var tabsDirty = false;
  var layoutDirty = false;
  var flushSaves = () => {
    clearTimeout(saveTimer);
    saveTimer = void 0;
    if (foldDirty) {
      foldDirty = false;
      const folds = /* @__PURE__ */ new Map();
      const live = /* @__PURE__ */ new Map();
      for (const t of tabs.values()) {
        for (const id of [...t.fold.keys()]) if (!t.blocks.has(id)) t.fold.delete(id);
        folds.set(t.id, t.fold);
        live.set(t.id, [...t.blocks.keys()]);
      }
      void host.storage.set(FOLD_KEY, serializeFoldAll(folds, live, boot)).catch(() => void 0);
    }
    if (pinsDirty) {
      pinsDirty = false;
      const pins = /* @__PURE__ */ new Map();
      const live = /* @__PURE__ */ new Map();
      for (const t of tabs.values()) {
        pins.set(t.id, t.pins);
        live.set(t.id, [...t.blocks.keys()]);
      }
      void host.storage.set(PINS_KEY, serializePins(pins, live, boot)).catch(() => void 0);
    }
    if (tabsDirty) {
      tabsDirty = false;
      void host.storage.set("tabs", serializeTabs(names, tabs.keys(), focusedSession(layout), boot)).catch(() => void 0);
    }
    if (layoutDirty) {
      layoutDirty = false;
      void host.storage.set("layout1", serializeLayout(layout, boot)).catch(() => void 0);
    }
  };
  var scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSaves, 120);
  };
  var saveFold = () => {
    foldDirty = true;
    scheduleSave();
  };
  var savePins = () => {
    if (!bootKnown) return;
    pinsDirty = true;
    scheduleSave();
  };
  var saveTabs = () => {
    if (!bootKnown) return;
    tabsDirty = true;
    scheduleSave();
  };
  var saveLayout = () => {
    if (!bootKnown || !layout.panes.length) return;
    layoutDirty = true;
    scheduleSave();
  };
  window.addEventListener("pagehide", flushSaves);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushSaves();
  });
  var foldAllBtn = null;
  var renderFoldAll = () => {
    if (!foldAllBtn) return;
    const tab = focusedTab();
    const blocks = tab ? [...tab.blocks.values()] : [];
    const anyOpen = blocks.some((b2) => !b2.collapsed);
    foldAllBtn.innerHTML = icon2(anyOpen ? "foldall" : "unfoldall");
    foldAllBtn.title = anyOpen ? "Collapse all blocks" : "Expand all blocks";
    foldAllBtn.disabled = blocks.length === 0;
  };
  var mountOutput = (vb) => {
    vb.el.append(vb.out);
    vb.lines.replaceChildren();
    const count = vb.view.lineCount();
    vb.base = !vb.expanded && count > WINDOW2 + 500 ? count - WINDOW2 : 0;
    vb.view.dirty.clear();
    for (let i = vb.base; i < count; i++) vb.view.dirty.add(i);
    flushLines(vb);
  };
  var setCollapsed = (vb, value, remember = true, fromUser = false) => {
    vb.pending.cancel();
    if (remember) {
      vb.tab.fold.set(vb.meta.id, value);
      saveFold();
    }
    if (vb.collapsed !== value) {
      vb.collapsed = value;
      if (value) {
        vb.out.remove();
        vb.lines.replaceChildren();
        vb.base = 0;
        vb.view.dirty.clear();
        paintPreview(vb);
      } else {
        mountOutput(vb);
        vb.flt.onShown();
      }
      vb.el.classList.toggle("collapsed", value);
      vb.foldBtn.setAttribute("aria-expanded", String(!value));
      vb.foldBtn.title = value ? "Expand" : "Collapse";
      vb.subrow.title = value ? short(vb.meta.cwd) : "";
      if (fromUser && value && !vb.tab.stick) {
        const l = vb.tab.list.getBoundingClientRect();
        const r = vb.el.getBoundingClientRect();
        if (r.top < l.top || r.bottom > l.bottom) vb.el.scrollIntoView({ block: "nearest" });
      }
    }
    renderFoldAll();
  };
  var setAll = (tab, value) => {
    for (const vb of tab.blocks.values()) setCollapsed(vb, value);
  };
  var maybeAutoCollapse = (vb) => {
    if (!vb.fresh || vb.meta.state !== "done" || vb.have < vb.meta.len) return;
    vb.fresh = false;
    if (!vb.tab.fold.has(vb.meta.id) && shouldAutoCollapse(vb.meta, vb.view.lineCount(), auto)) setCollapsed(vb, true);
  };
  var isBusy = (tab) => [...tab.blocks.values()].some((b2) => b2.meta.state !== "done");
  var anyBusy = () => [...tabs.values()].some(isBusy);
  var scrollEnd = (tab) => {
    tab.list.scrollTop = tab.list.scrollHeight;
  };
  var stripOut = (m) => {
    const { data: _d, from: _f, out: _o2, sessionId: _s2, ...rest } = m;
    return rest;
  };
  var pull = async (vb) => {
    if (vb.pulling) {
      vb.again = true;
      return;
    }
    vb.pulling = true;
    try {
      do {
        vb.again = false;
        while (true) {
          const r = await call("GET", `/out?id=${vb.meta.id}&from=${vb.have}&sessionId=${encodeURIComponent(vb.tab.id)}`);
          if (r.status !== 200 || !r.json) break;
          const data = r.json.data ?? "";
          if (data) {
            vb.view.feed(data);
            vb.have += data.length;
            queueFlush(vb);
          }
          vb.meta = { ...vb.meta, ...stripOut(r.json) };
          if (!data || vb.have >= r.json.len) break;
        }
        paintMeta(vb);
        renderChrome();
      } while (vb.again);
    } catch {
    } finally {
      vb.pulling = false;
    }
  };
  var upsert = (tab, m, fromState = false) => {
    let vb = tab.blocks.get(m.id);
    const wasDone = vb ? vb.meta.state === "done" : false;
    const ended = m.state === "done" && tab.initialDone && !wasDone;
    if (!vb) {
      vb = makeBlock(tab, stripOut(m));
      tab.blocks.set(m.id, vb);
      touchHistory();
      if (tab.fold.get(m.id)) setCollapsed(vb, true, false);
      tab.list.querySelector(".empty")?.remove();
      tab.list.append(vb.el);
      if (tab.pins.has(m.id)) setPinned(vb, true, false);
      tab.order = [...tab.blocks.keys()].sort((a, b2) => a - b2);
    }
    vb.meta = stripOut(m);
    if (fromState && typeof m.out === "string" && vb.have === 0 && m.out) {
      vb.view.feed(m.out);
      vb.have = m.out.length;
      queueFlush(vb);
    }
    paintMeta(vb);
    if (m.len > vb.have) void pull(vb);
    if (ended) {
      announce(tab, m);
      gitRefreshTab(tab.id);
    }
    return vb;
  };
  var emptyState = (tab) => {
    if (tab.blocks.size || tab.list.querySelector(".empty")) return;
    tab.list.append(el3("div", "empty", "<p><b>Termblocks</b> \u2014 one card per command.</p><p>Type below and press <kbd>\u23CE</kbd>. Click a card\u2019s header to fold it. Hover a card to copy its command or output; <kbd>\u2318</kbd><kbd>\u2191</kbd>/<kbd>\u2193</kbd> moves between cards, <kbd>\u2318</kbd><kbd>\u21E7</kbd><kbd>C</kbd> copies the selected output. Paste several lines and they run as one block. <b>+</b> opens another shell in a new tab.</p>"));
  };
  var select = (tab, id, scroll = true) => {
    if (tab.selected !== null) tab.blocks.get(tab.selected)?.el.classList.remove("selected");
    tab.selected = id;
    if (id !== null) {
      const vb = tab.blocks.get(id);
      vb?.el.classList.add("selected");
      if (scroll) vb?.el.scrollIntoView({ block: "nearest" });
    }
  };
  var moveSelection = (tab, dir) => {
    const order = tab.order;
    if (!order.length) return;
    const i = tab.selected === null ? dir < 0 ? order.length : -1 : order.indexOf(tab.selected);
    const next = order[Math.max(0, Math.min(order.length - 1, i + dir))];
    tab.stick = next === order[order.length - 1];
    select(tab, next);
  };
  var tabsBar;
  var plusGroup;
  var splitRightBtn;
  var splitBelowBtn;
  var unsplitBtn;
  var confirmBar;
  var confirmFor = null;
  var tabName = (tab) => names.get(tab.id) ?? autoName(short(tab.snap?.cwd ?? ""));
  var createTab = (id) => {
    const list = el3("div", "list");
    const pinEl = el3("div", "pinned");
    pinEl.append(el3("div", "pinhead", `${icon2("star")}<span>Pinned</span>`));
    pinEl.style.display = "none";
    list.append(pinEl);
    const btn = el3("div", "tab");
    btn.setAttribute("role", "tab");
    const stat = el3("span", "tstat");
    const label = el3("span", "tname");
    const x = el3("button", "tx", icon2("x"));
    x.type = "button";
    x.title = "Close this tab";
    x.setAttribute("aria-label", "Close this tab");
    x.addEventListener("mousedown", (e) => e.preventDefault());
    btn.append(stat, label, x);
    const tab = {
      id,
      blocks: /* @__PURE__ */ new Map(),
      order: [],
      snap: null,
      selected: null,
      stick: true,
      initialDone: false,
      pins: savedPins.get(id) ?? /* @__PURE__ */ new Set(),
      pinEl,
      fold: savedFolds.get(id) ?? /* @__PURE__ */ new Map(),
      list,
      btn,
      label,
      stat,
      draft: "",
      scrollTop: 0
    };
    list.addEventListener("scroll", () => {
      tab.stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    });
    btn.addEventListener("click", (e) => {
      if (!e.target.closest(".tx, input")) showInFocusedPane(tab.id);
    });
    label.addEventListener("dblclick", () => startRename(tab));
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      askClose(tab);
    });
    tabs.set(id, tab);
    stash.append(list);
    return tab;
  };
  var removeTab = (id) => {
    const tab = tabs.get(id);
    if (!tab) return;
    for (const vb of tab.blocks.values()) {
      vb.pending.cancel();
      vb.flt.dispose();
      vb.alt?.dispose();
      vb.alt = null;
      pendingFlush.delete(vb);
    }
    tabs.delete(id);
    touchHistory();
    names.delete(id);
    notifier.forget(id);
    tab.list.remove();
    tab.btn.remove();
    if (confirmFor === id) hideConfirm();
  };
  var totalPx = () => effectiveOrientation(layout.orientation, panesEl.clientWidth) === "row" ? panesEl.clientWidth : panesEl.clientHeight;
  var applyLayout = () => {
    const split2 = isSplit(layout);
    const eff = effectiveOrientation(layout.orientation, panesEl.clientWidth);
    panesEl.dataset.orient = eff;
    panesEl.classList.toggle("split", split2);
    paneEls[1].el.style.display = split2 ? "" : "none";
    divider.style.display = split2 ? "" : "none";
    const r = clampRatio(layout.ratio, totalPx());
    paneEls[0].el.style.flex = split2 ? `${r} 1 0px` : "1 1 0px";
    paneEls[1].el.style.flex = `${1 - r} 1 0px`;
    divider.setAttribute("aria-orientation", eff === "row" ? "vertical" : "horizontal");
    divider.setAttribute("aria-valuenow", String(Math.round(r * 100)));
    const shown = new Set(layout.panes);
    for (const tab of tabs.values()) {
      if (shown.has(tab.id)) continue;
      if (tab.list.parentElement !== stash) {
        tab.scrollTop = tab.list.scrollTop;
        stash.append(tab.list);
      }
    }
    layout.panes.forEach((sid, i) => {
      const tab = tabs.get(sid);
      const host2 = paneEls[i].host;
      if (!tab || tab.list.parentElement === host2) return;
      host2.replaceChildren(tab.list);
      tab.list.scrollTop = tab.stick ? tab.list.scrollHeight : tab.scrollTop;
    });
    for (const pane of paneEls) pane.el.classList.toggle("focused", split2 && pane.idx === layout.focused);
  };
  var setLayout = (next, focusEditor = false) => {
    for (const pane of paneEls) {
      const oldSid = layout.panes[pane.idx];
      if (oldSid !== void 0 && oldSid !== next.panes[pane.idx]) {
        const t = tabs.get(oldSid);
        if (t) t.draft = pane.ta.value;
      }
    }
    const prev = layout;
    layout = next;
    for (const pane of paneEls) {
      const sid = next.panes[pane.idx];
      if (sid !== void 0 && prev.panes[pane.idx] !== sid) {
        pane.ta.value = tabs.get(sid)?.draft ?? "";
        autosize(pane.ta);
        pane.hIdx = -1;
        endSlots(pane);
        pane.sp.close();
      }
      if (sid === void 0 && pane.ta.value) {
        pane.ta.value = "";
        endSlots(pane);
      }
    }
    for (const tab of tabs.values()) if (next.panes.includes(tab.id) && tab.stick) queueMicrotask(() => scrollEnd(tab));
    applyLayout();
    saveLayout();
    saveTabs();
    renderChrome();
    sendResize();
    if (focusEditor) focusedPane().ta.focus();
  };
  var layoutNeedsDom = false;
  var reconcileLayout = (fallback) => {
    const next = reconcile(layout, [...tabs.keys()], fallback);
    if (layoutNeedsDom || !sameLayout(layout, next)) {
      layoutNeedsDom = false;
      setLayout(next);
    }
  };
  var focusPane = (idx) => {
    if (idx === layout.focused || idx >= layout.panes.length) return;
    layout = { ...layout, focused: idx };
    applyLayout();
    saveLayout();
    saveTabs();
    renderChrome();
  };
  var showInFocusedPane = (sid) => setLayout(showSession(layout, sid), true);
  var startDividerDrag = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    const vertical = effectiveOrientation(layout.orientation, panesEl.clientWidth) === "row";
    const start = { pos: vertical ? e.clientX : e.clientY, ratio: clampRatio(layout.ratio, totalPx()) };
    divider.classList.add("drag");
    const move = (ev) => {
      layout = { ...layout, ratio: ratioFromDrag(start.ratio, (vertical ? ev.clientX : ev.clientY) - start.pos, totalPx()) };
      applyLayout();
    };
    const end = () => {
      divider.classList.remove("drag");
      divider.removeEventListener("pointermove", move);
      divider.removeEventListener("pointerup", end);
      divider.removeEventListener("pointercancel", end);
      saveLayout();
      sendResize();
    };
    divider.addEventListener("pointermove", move);
    divider.addEventListener("pointerup", end);
    divider.addEventListener("pointercancel", end);
  };
  var dividerKey = (e) => {
    const vertical = effectiveOrientation(layout.orientation, panesEl.clientWidth) === "row";
    const toStart = vertical ? "ArrowLeft" : "ArrowUp";
    const toEnd = vertical ? "ArrowRight" : "ArrowDown";
    if (e.key === toStart || e.key === toEnd) layout = { ...layout, ratio: nudgeRatio(clampRatio(layout.ratio, totalPx()), e.key === toStart ? -1 : 1, totalPx()) };
    else if (e.key === "Home") layout = { ...layout, ratio: 0.5 };
    else return;
    e.preventDefault();
    applyLayout();
    saveLayout();
    sendResize();
  };
  var openSession = async (cwd) => {
    const r = await call("POST", "/sessions", { cwd: cwd ?? void 0 });
    if (r.status === 409) {
      toast(r.json?.error ?? "Too many tabs open.", 4e3);
      return null;
    }
    if (r.status !== 200 || !r.json?.sessionId) {
      toast(r.json?.error ?? `Could not open a tab (HTTP ${r.status})`, 3500);
      return null;
    }
    syncAll(r.json, true);
    return r.json.sessionId;
  };
  var openTab = async (cwd) => {
    const sid = await openSession(cwd);
    if (sid && tabs.has(sid)) showInFocusedPane(sid);
  };
  var split = async (o2) => {
    if (isSplit(layout)) {
      setLayout(splitLayout(layout, o2, layout.panes[1]));
      return;
    }
    let sid = splitPick(layout, [...tabs.keys()]);
    if (!sid) sid = await openSession(focusedTab()?.snap?.cwd ?? directory);
    if (sid && tabs.has(sid)) setLayout(splitLayout(layout, o2, sid), true);
  };
  var startRename = (tab) => {
    const input = el3("input", "tedit");
    input.value = tabName(tab);
    input.maxLength = 40;
    input.spellcheck = false;
    input.setAttribute("aria-label", "Tab name");
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      if (commit) {
        const n = normalizeName(input.value);
        if (n) names.set(tab.id, n);
        else names.delete(tab.id);
        saveTabs();
      }
      input.remove();
      tab.label.style.display = "";
      renderChrome();
      focusedPane().ta.focus();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (e) => e.stopPropagation());
    tab.label.style.display = "none";
    tab.label.after(input);
    input.focus();
    input.select();
  };
  var renderTabs = () => {
    const order = [...tabs.values()];
    order.forEach((tab, i) => {
      if (tabsBar.children[i] !== tab.btn) tabsBar.insertBefore(tab.btn, tabsBar.children[i] ?? plusGroup);
    });
    const focused = focusedSession(layout);
    for (const tab of order) {
      const st2 = tabState([...tab.blocks.values()].map((b2) => b2.meta));
      const name = tabName(tab);
      tab.label.textContent = name;
      tab.btn.title = `${name}${tab.snap ? ` \u2014 ${short(tab.snap.cwd)}` : ""}${st2.busy ? " (running)" : st2.failed ? " (last command failed)" : ""}`;
      tab.btn.classList.toggle("active", tab.id === focused);
      tab.btn.classList.toggle("shown", tab.id !== focused && layout.panes.includes(tab.id));
      tab.btn.setAttribute("aria-selected", String(tab.id === focused));
      tab.btn.classList.toggle("dead", tab.snap?.state === "dead");
      tab.stat.className = `tstat${st2.busy ? " busy" : st2.failed ? " failed" : ""}`;
      tab.stat.innerHTML = st2.busy ? '<span class="spin"></span>' : st2.failed ? '<i class="dot"></i>' : "";
    }
    const full = tabs.size >= maxSessions;
    plusGroup.querySelectorAll("button[data-new]").forEach((b2) => b2.classList.toggle("atlimit", full));
    const split2 = isSplit(layout);
    unsplitBtn.style.display = split2 ? "" : "none";
    splitRightBtn.classList.toggle("on", split2 && layout.orientation === "row");
    splitBelowBtn.classList.toggle("on", split2 && layout.orientation === "column");
    splitRightBtn.title = split2 ? "Side by side" : "Split to the right";
    splitBelowBtn.title = split2 ? "One above the other" : "Split below";
  };
  var hideConfirm = () => {
    confirmFor = null;
    confirmBar.style.display = "none";
  };
  var showConfirm = (tab) => {
    confirmFor = tab.id;
    confirmBar.querySelector(".q").textContent = `\u201C${tabName(tab)}\u201D is still running a command. Closing the tab stops it.`;
    confirmBar.style.display = "";
  };
  var askClose = (tab) => {
    if (isBusy(tab)) showConfirm(tab);
    else void closeTab(tab, false);
  };
  var closeTab = async (tab, force) => {
    hideConfirm();
    const r = await call("POST", "/close", { sessionId: tab.id, force });
    if (r.status === 409 && r.json?.busy) {
      showConfirm(tab);
      void refresh();
      return;
    }
    if (r.status !== 200 || !r.json) {
      toast(r.json?.error ?? `Could not close the tab (HTTP ${r.status})`, 3500);
      return;
    }
    if (layout.panes.includes(tab.id)) setLayout(afterClose(layout, tab.id, [...tabs.keys()]));
    syncAll(r.json, false);
    focusedPane().ta.focus();
  };
  var applySnap = (tab, s15, withOut) => {
    tab.snap = s15;
    const seen = /* @__PURE__ */ new Set();
    for (const m of s15.blocks) {
      seen.add(m.id);
      upsert(tab, m, withOut);
    }
    tab.initialDone = true;
    let gone = false;
    let removed = false;
    for (const id of [...tab.blocks.keys()]) {
      if (seen.has(id)) continue;
      removed = true;
      const vb = tab.blocks.get(id);
      vb.pending.cancel();
      vb.flt.dispose();
      vb.alt?.dispose();
      vb.alt = null;
      pendingFlush.delete(vb);
      vb.el.remove();
      tab.blocks.delete(id);
      touchHistory();
      if (tab.selected === id) tab.selected = null;
      if (tab.fold.delete(id)) gone = true;
    }
    if (gone) saveFold();
    if (removed) blocksGone(tab);
    tab.order = [...tab.blocks.keys()].sort((a, b2) => a - b2);
    emptyState(tab);
    if (tab.stick) scrollEnd(tab);
  };
  var syncAll = (p, withOut) => {
    if (bootKnown && p.boot !== run) {
      if ((p.store ?? p.boot) === boot) {
        const keepNames = new Map(names);
        savedFolds = new Map([...tabs.values()].map((t) => [t.id, t.fold]));
        savedPins = new Map([...tabs.values()].map((t) => [t.id, t.pins]));
        for (const id of [...tabs.keys()]) removeTab(id);
        names.clear();
        for (const [k, v3] of keepNames) names.set(k, v3);
        layoutNeedsDom = true;
      } else {
        for (const id of [...tabs.keys()]) removeTab(id);
        names.clear();
        savedFolds = /* @__PURE__ */ new Map();
        savedPins = /* @__PURE__ */ new Map();
        setLayout({ ...emptyLayout(), orientation: layout.orientation, ratio: layout.ratio });
        bootKnown = false;
      }
      withOut = true;
      run = p.boot;
    }
    if (!bootKnown) {
      run = p.boot;
      boot = p.store ?? p.boot;
      bootKnown = true;
      savedFolds = parseFoldAll(foldStored, boot);
      savedPins = parsePins(pinsStored, boot);
      const t = parseTabs(tabsStored, boot);
      for (const [k, v3] of t.names) names.set(k, v3);
      wantedActive = t.active;
      const saved = parseLayout(layoutStored, boot);
      if (saved) {
        layout = saved;
        layoutNeedsDom = true;
      }
      foldStored = void 0;
      pinsStored = void 0;
      tabsStored = void 0;
      layoutStored = void 0;
    }
    maxSessions = p.max ?? MAX_SESSIONS;
    initialId = p.initial;
    const seen = /* @__PURE__ */ new Set();
    for (const s15 of p.sessions) {
      seen.add(s15.sessionId);
      applySnap(tabs.get(s15.sessionId) ?? createTab(s15.sessionId), s15, withOut);
    }
    for (const id of [...tabs.keys()]) if (!seen.has(id)) removeTab(id);
    const first = [...tabs.keys()][0] ?? null;
    const fallback = wantedActive && tabs.has(wantedActive) ? wantedActive : initialId && tabs.has(initialId) ? initialId : first;
    reconcileLayout(fallback);
    if (layout.panes.length) wantedActive = null;
    renderChrome();
  };
  var reattaching = false;
  var refresh = async () => {
    try {
      polls++;
      const r = await call("GET", "/sessions");
      if (r.status !== 200 || !r.json) return;
      if (needsReattach({ boot: r.json.boot ?? null, count: r.json.sessions.length, idle: r.json.sessions.some((s15) => s15.state === "none") }, { known: bootKnown, boot: run })) {
        if (reattaching) return;
        reattaching = true;
        try {
          await attach();
        } finally {
          reattaching = false;
        }
        return;
      }
      syncAll(r.json, false);
    } catch {
    }
  };
  var attach = async () => {
    const { cols, rows } = measure();
    const r = await call("POST", "/attach", { cwd: directory ?? void 0, cols, rows });
    if (r.status === 200 && r.json) {
      attached = true;
      syncAll(r.json, true);
      const rs2 = r.json.restore;
      if (rs2 && !restoreToasted && ((rs2.newlyIgnored ?? rs2.ignored) > 0 || rs2.bad > 0)) {
        restoreToasted = true;
        toast(`${(rs2.newlyIgnored ?? rs2.ignored) > 0 ? `${rs2.newlyIgnored ?? rs2.ignored} saved tab(s) are over the limit of ${r.json.max} and were left on disk without being restored (see the (i) button). ` : ""}${rs2.bad > 0 ? `${rs2.bad} unreadable saved file(s) were ignored.` : ""}`.trim(), 7e3);
      }
    }
  };
  var restoreToasted = false;
  var follow = async (dir) => {
    const r = await call("POST", "/follow", { cwd: dir });
    const s15 = r.json?.session;
    if (r.status === 200 && r.json?.followed && s15) {
      const tab = tabs.get(s15.sessionId);
      if (tab) {
        applySnap(tab, s15, true);
        renderChrome();
      }
    }
  };
  var submit = async (tab, cmd) => {
    if (!cmd.trim()) return;
    const r = await call("POST", "/submit", { cmd, sessionId: tab.id });
    if (r.status === 200 && r.json?.mode === "run" && r.json.block) {
      tab.stick = true;
      const vb = upsert(tab, r.json.block);
      select(tab, vb.meta.id, false);
      renderChrome();
      scrollEnd(tab);
      history = [cmd, ...history.filter((h2) => h2 !== cmd)].slice(0, 200);
      touchHistory();
      void host.storage.set("history", history).catch(() => void 0);
    } else if (r.status !== 200) toast(r.json?.error ?? `Could not run (HTTP ${r.status})`);
  };
  var interrupt = async (tab) => {
    await call("POST", "/input", { data: "", sessionId: tab.id });
  };
  var setInput = (pane, text) => {
    pane.ta.value = text;
    autosize(pane.ta);
    pane.ta.focus();
    pane.ta.setSelectionRange(text.length, text.length);
  };
  var paintSlots = (pane) => {
    const s15 = pane.slots;
    const text = pane.ta.value;
    const ph = s15 ? findPlaceholders(text, s15.names) : [];
    if (!s15 || !ph.length) {
      pane.slots = null;
      pane.phl.style.display = "none";
      pane.phl.replaceChildren();
      pane.slotHint.textContent = "";
      pane.hui.update();
      return;
    }
    const a = pane.ta.selectionStart ?? 0;
    const b2 = pane.ta.selectionEnd ?? 0;
    const parts = [];
    let at2 = 0;
    for (const p of ph) {
      if (p.start > at2) parts.push(document.createTextNode(text.slice(at2, p.start)));
      const m = document.createElement("mark");
      m.textContent = text.slice(p.start, p.end);
      if (a === p.start && b2 === p.end) m.className = "on";
      parts.push(m);
      at2 = p.end;
    }
    if (at2 < text.length) parts.push(document.createTextNode(text.slice(at2)));
    pane.phl.replaceChildren(...parts);
    pane.phl.style.display = "";
    pane.phl.scrollTop = pane.ta.scrollTop;
    const names2 = [...new Set(ph.map((p) => p.name))];
    pane.slotHint.textContent = `Fill in ${names2.slice(0, 3).join(", ")}${names2.length > 3 ? "\u2026" : ""} \xB7 Tab next \xB7 Esc stops`;
    pane.hui.update();
  };
  var endSlots = (pane) => {
    pane.slots = null;
    paintSlots(pane);
  };
  var insertSaved = (pane, c) => {
    const tab = tabOf(pane);
    const e = toEditorText(c.command);
    pane.ta.value = e.text;
    pane.hIdx = -1;
    autosize(pane.ta);
    pane.ta.focus();
    pane.slots = e.names.size && tab ? { names: e.names, tabId: tab.id } : null;
    const first = pane.slots ? findPlaceholders(e.text, e.names)[0] : void 0;
    if (first) pane.ta.setSelectionRange(first.start, first.end);
    else pane.ta.setSelectionRange(e.text.length, e.text.length);
    paintSlots(pane);
    pane.hui.update();
  };
  var stepSlot = (pane, dir) => {
    const s15 = pane.slots;
    if (!s15) return;
    const t = stepPlaceholder(findPlaceholders(pane.ta.value, s15.names), pane.ta.selectionStart ?? 0, pane.ta.selectionEnd ?? 0, dir);
    if (!t) {
      endSlots(pane);
      return;
    }
    pane.ta.setSelectionRange(t.start, t.end);
    paintSlots(pane);
  };
  var slotGate = (pane) => {
    const s15 = pane.slots;
    if (!s15) return true;
    const tab = tabOf(pane);
    const text = pane.ta.value;
    const ph = findPlaceholders(text, s15.names);
    if (!tab || tab.id !== s15.tabId || !ph.length) {
      endSlots(pane);
      return true;
    }
    const r = fillDefaults(text, s15.names);
    if (r.open.length) {
      const t = ph.find((p) => r.open.includes(p.name));
      pane.ta.setSelectionRange(t.start, t.end);
      paintSlots(pane);
      toast(`Fill in ${r.open.slice(0, 3).map((n) => `{{${n}}}`).join(", ")} first (Tab jumps to the next one)`, 3200);
      return false;
    }
    pane.ta.value = r.text;
    autosize(pane.ta);
    pane.ta.setSelectionRange(r.text.length, r.text.length);
    endSlots(pane);
    toast(`Defaults filled in (${r.filled}): check the command, Enter runs it`, 3200);
    return false;
  };
  var clearBlocks = async (tab) => {
    const r = await call("POST", "/clear", { sessionId: tab.id });
    if (r.json?.blocks) applySnap(tab, r.json, false);
    renderChrome();
  };
  var restart = async (tab, shell) => {
    const cwd = tab.id === initialId ? directory ?? tab.snap?.cwd : tab.snap?.cwd;
    const r = await call("POST", "/restart", { sessionId: tab.id, cwd, shell });
    if (r.json?.blocks) {
      for (const vb of tab.blocks.values()) {
        vb.pending.cancel();
        vb.flt.dispose();
        vb.alt?.dispose();
        vb.alt = null;
        pendingFlush.delete(vb);
        vb.el.remove();
      }
      tab.blocks.clear();
      touchHistory();
      tab.initialDone = false;
      applySnap(tab, r.json, true);
      blocksGone(tab);
      renderChrome();
    }
  };
  var autosize = (ta2) => {
    ta2.style.height = "auto";
    ta2.style.height = `${Math.min(ta2.scrollHeight, window.innerHeight * 0.4)}px`;
  };
  var renderDiag = () => {
    const d = document.querySelector("pre.diag");
    if (!d) return;
    d.style.display = showDiag ? "" : "none";
    if (!showDiag) return;
    const snap = focusedTab()?.snap;
    d.textContent = JSON.stringify({
      panel: { events, polls, lastEventAgoMs: lastEvent ? Date.now() - lastEvent : null, clipboardLastMethod: clipMethod, directory, tabs: tabs.size, layout },
      service: snap ? { sessionId: snap.sessionId, shell: snap.shell, state: snap.state, cwd: snap.cwd, busy: snap.busy, ...snap.diag } : null
    }, null, 2);
  };
  var paintGit = (pane, a) => {
    const g = pane.gitEl;
    g.replaceChildren();
    if (!a || !a.repo) {
      g.style.display = "none";
      g.removeAttribute("title");
      return;
    }
    const part = (cls, text) => {
      const sp = document.createElement("span");
      sp.className = cls;
      sp.textContent = text;
      g.append(sp);
    };
    part("g-branch", `\u2387 ${branchLabel(a)}`);
    const more = a.truncated ? "+" : "";
    if (a.modified) part("g-mod", `!${a.modified}${more}`);
    if (a.untracked) part("g-new", `?${a.untracked}${more}`);
    if (a.conflicts) part("g-conf", `\u2716${a.conflicts}${more}`);
    if (a.ahead) part("g-ahead", `\u2191${a.ahead}`);
    if (a.behind) part("g-behind", `\u2193${a.behind}`);
    g.title = gitTitle(a);
    g.style.display = "";
    const h2 = pane.ctx.offsetHeight;
    if (h2 > pane.ctxMin) {
      pane.ctxMin = h2;
      pane.ctx.style.minHeight = `${h2}px`;
    }
  };
  var fetchGit = async (pane) => {
    const tab = tabOf(pane);
    if (!gitOn || !tab || isBusy(tab)) return;
    const mine = ++pane.gitSeq;
    const sid = tab.id;
    let answer = null;
    try {
      const r = await Promise.race([call("GET", `/git?sessionId=${encodeURIComponent(sid)}`), new Promise((res) => setTimeout(() => res(null), 2500))]);
      if (r && r.status === 200 && r.json && typeof r.json.repo === "boolean") answer = r.json;
    } catch {
    }
    if (mine !== pane.gitSeq || tabOf(pane)?.id !== sid || !gitOn) return;
    paintGit(pane, answer);
  };
  var gitWant = (pane, force) => {
    const tab = tabOf(pane);
    const s15 = tab?.snap ?? null;
    const key = gitOn && tab && s15 && s15.state === "ready" ? `${tab.id}|${s15.cwd}` : "";
    if (key !== pane.gitKey) {
      pane.gitKey = key;
      force = true;
      pane.gitSeq++;
      if (!key) paintGit(pane, null);
    }
    if (!force || !key) return;
    clearTimeout(pane.gitTimer);
    pane.gitTimer = setTimeout(() => {
      void fetchGit(pane);
    }, 250);
  };
  var gitRefreshTab = (id) => {
    for (const pane of paneEls) if (tabOf(pane)?.id === id) gitWant(pane, true);
  };
  var gitRefreshAll = () => {
    for (const pane of paneEls) gitWant(pane, true);
  };
  var renderChromeAlts = () => {
    refitAlts();
  };
  var renderChrome = () => {
    const ftab = focusedTab();
    const fs2 = ftab?.snap ?? null;
    const live = document.querySelector(".live");
    const fresh = lastEvent && Date.now() - lastEvent < 15e3;
    live.className = `live ${!fs2 || fs2.state === "dead" ? "bad" : fresh ? "on" : "warn"}`;
    live.title = !fs2 ? "Connecting\u2026" : fs2.state === "dead" ? "Shell ended" : fresh ? "Live (service events)" : "Polling (no service events seen yet)";
    document.querySelector(".chip").textContent = fs2 ? tail(short(fs2.cwd)) : "";
    document.querySelector(".chip").title = fs2 ? fs2.cwd : "";
    const sel = document.querySelector("select");
    if (fs2?.shells?.length) for (const o2 of [...sel.options]) o2.hidden = o2.disabled = !fs2.shells.includes(o2.value);
    sel.value = fs2?.shell ?? fs2?.shells?.[0] ?? "zsh";
    const split2 = isSplit(layout);
    for (const pane of paneEls) {
      const tab = tabOf(pane);
      const s15 = tab?.snap ?? null;
      pane.banner.style.display = s15 && s15.state === "dead" ? "" : "none";
      pane.bannerMsg.textContent = s15?.error || "The shell ended.";
      const busy = tab ? isBusy(tab) : false;
      pane.box.classList.toggle("busy", busy);
      pane.ta.placeholder = !s15 ? "Connecting\u2026" : s15.state === "starting" ? "Starting shell\u2026" : s15.state === "dead" ? "Shell ended \u2014 restart it from the banner" : busy ? "Running\u2026 type here to send input to the program" : "Type a command  \xB7  \u23CE run  \xB7  \u21E7\u23CE new line";
      pane.ta.disabled = !s15 || s15.state === "dead";
      pane.go.innerHTML = icon2("enter");
      pane.go.title = busy ? "Send as input" : "Run";
      pane.ctx.querySelector(".hint").textContent = busy ? "Ctrl-C interrupts" : "";
      gitWant(pane, false);
      if (pane.sui.isOpen() && pane.searchTab !== (tab?.id ?? null)) {
        pane.searchTab = tab?.id ?? null;
        pane.sui.tabChanged();
      }
      pane.hui.refresh();
      pane.phead.style.display = split2 && tab ? "" : "none";
      if (split2 && tab) {
        pane.phead.querySelector(".pn").textContent = tabName(tab);
        pane.phead.querySelector(".pc").textContent = s15 ? tail(short(s15.cwd)) : "";
      }
    }
    renderTabs();
    renderFoldAll();
    renderDiag();
    renderChromeAlts();
    markSeen();
  };
  var measure = () => {
    const m = document.querySelector("#measure");
    const w = m.getBoundingClientRect().width / 20 || 7.5;
    const hosts = paneEls.slice(0, Math.max(1, layout.panes.length)).map((p) => p.host);
    const width = Math.min(...hosts.map((h2) => h2.clientWidth || panesEl.clientWidth));
    const height = Math.min(...hosts.map((h2) => h2.clientHeight || panesEl.clientHeight));
    const avail = Math.max(200, width - 20 - 3 - 29 - 10 - 15);
    return { cols: Math.max(30, Math.floor(avail / w)), rows: Math.max(10, Math.floor(height / 20)) };
  };
  var resizeTimer;
  var sendResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (attached) void call("POST", "/resize", measure());
    }, 250);
  };
  var syncMenu = () => {
  };
  var refreshHistoryUi = () => {
    for (const pane of paneEls) pane.hui.refresh();
  };
  var loadHistfile = async () => {
    if (!histfile.enabled) return;
    const tab = focusedTab();
    if (!tab) {
      histfile = { ...histfile, status: "unavailable", reason: "cannot be read yet (no tab)" };
      syncMenu();
      return;
    }
    histfile = { ...histfile, status: "loading" };
    syncMenu();
    try {
      const r = await call("GET", `/histfile?sessionId=${encodeURIComponent(tab.id)}`);
      if (!histfile.enabled) return;
      if (r.status === 200 && r.json?.available) histfile = { ...histfile, status: "ok", reason: "", source: r.json.source, entries: r.json.entries, truncated: r.json.truncated, at: Date.now() };
      else histfile = { ...histfile, status: "unavailable", reason: r.json?.reason ?? `answered HTTP ${r.status}`, source: r.json?.source ?? "", entries: [], at: Date.now() };
    } catch {
      histfile = { ...histfile, status: "unavailable", reason: "could not be reached", entries: [], at: Date.now() };
    }
    touchHistory();
    syncMenu();
    refreshHistoryUi();
  };
  var buildMenu = () => {
    const menu = el3(
      "div",
      "menu",
      '<label class="row"><input type="checkbox" class="auto-on"> Collapse successful blocks automatically</label><label class="row sub">when longer than <input type="number" class="auto-n" min="1" max="100000" step="1"> lines</label><p class="hint">Off by default. Applies to blocks that finish from now on; failed or running blocks stay open, and a block you opened by hand is left alone.</p><hr><label class="row"><input type="checkbox" class="hist-on"> Also use the shell\u2019s history file for Ctrl-R and suggestions</label><p class="hint hist-status"></p><hr><label class="row">Notify when a command ends after <select class="notify-after"><option value="0">never (off)</option><option value="3">3 s</option><option value="10">10 s</option><option value="30">30 s</option><option value="60">1 min</option><option value="300">5 min</option></select></label><p class="hint">When the panel is not what you are looking at (hidden, or without focus) or the command ran in a tab that is not shown: a toast with the command, \u2713/\u2715 and how long it took (never its output), and a count on the panel\u2019s icon until you look at it. Needs the panel to be running; see the README.</p><label class="row"><input type="checkbox" class="compact-on"> Compact blocks (one-line headers, less padding)</label><p class="hint">Same information, less room: the folder and a long command move to the header\u2019s tooltip.</p><label class="row"><input type="checkbox" class="git-on"> Show the git branch and state above the editor</label><p class="hint">Runs <code>git status</code> (read only, no locks, 1 s limit) in the folder of the tab, only when no command is running. Off = git is never run.</p>'
    );
    menu.style.display = "none";
    const on2 = menu.querySelector(".auto-on");
    const n = menu.querySelector(".auto-n");
    const hon = menu.querySelector(".hist-on");
    const hst = menu.querySelector(".hist-status");
    const nsel = menu.querySelector(".notify-after");
    const gon = menu.querySelector(".git-on");
    const cmp = menu.querySelector(".compact-on");
    syncMenu = () => {
      nsel.value = [0, 3, 10, 30, 60, 300].includes(notifyPrefs.afterSec) ? String(notifyPrefs.afterSec) : "10";
      gon.checked = gitOn;
      cmp.checked = compact;
      on2.checked = auto.enabled;
      n.value = String(auto.minLines);
      n.disabled = !auto.enabled;
      hon.checked = histfile.enabled;
      hst.textContent = !histfile.enabled ? "Off by default. When on, the service reads your shell\u2019s history file (~/.zsh_history or ~/.bash_history; $HISTFILE if it is set where the service runs), read only, and only to fill this list: nothing is copied, saved or sent." : histfile.status === "loading" ? "Reading\u2026" : histfile.status === "ok" ? `Reading ${histfile.source}: ${histfile.entries.length.toLocaleString("en-US")} commands${histfile.truncated ? " (only the most recent part of a big file)" : ""}.` : `Not used: ${histfile.source || "the history file"} ${histfile.reason || "is not available"}. Nothing is broken; it works again if the file appears.`;
    };
    hon.addEventListener("change", () => {
      histfile = { ...histfile, enabled: hon.checked, status: hon.checked ? "loading" : "off", entries: hon.checked ? histfile.entries : [] };
      touchHistory();
      syncMenu();
      refreshHistoryUi();
      void host.storage.set("histfile1", { v: 1, on: hon.checked }).catch(() => void 0);
      if (hon.checked) void loadHistfile();
    });
    nsel.addEventListener("change", () => {
      notifyPrefs = parseNotifyPrefs({ v: 1, afterSec: Number(nsel.value) });
      if (notifyPrefs.afterSec === 0) notifier.seen(null);
      void host.storage.set("notify1", serializeNotifyPrefs(notifyPrefs)).catch(() => void 0);
    });
    cmp.addEventListener("change", () => {
      compact = cmp.checked;
      applyCompact();
      void host.storage.set(COMPACT_KEY, serializeCompact(compact)).catch(() => void 0);
    });
    gon.addEventListener("change", () => {
      gitOn = gon.checked;
      void host.storage.set("git1", { v: 1, on: gitOn }).catch(() => void 0);
      for (const pane of paneEls) {
        pane.gitKey = "\0";
        gitWant(pane, true);
      }
    });
    const change = () => {
      auto = normalizeAuto({ enabled: on2.checked, minLines: Number(n.value) });
      syncMenu();
      void host.storage.set("collapseAuto", auto).catch(() => void 0);
    };
    on2.addEventListener("change", change);
    n.addEventListener("change", change);
    syncMenu();
    return menu;
  };
  var makePane = (idx) => {
    const pel = el3("div", "pane");
    const phead = el3("div", "phead", '<span class="pn"></span><span class="pc"></span>');
    const banner = el3("div", "banner", "<span></span>");
    const bannerMsg = banner.querySelector("span");
    const bannerBtn = el3("button", "tbtn", "Restart");
    bannerBtn.type = "button";
    banner.append(bannerBtn);
    banner.style.display = "none";
    const host2 = el3("div", "plist");
    const ctx = el3("div", "ctx", '<span class="gitline" style="display:none"></span><span class="hint"></span><span class="slothint"></span><span class="ghosthint"></span>');
    const box = el3("div", "box");
    const edit = el3("div", "edit");
    const ta2 = el3("textarea");
    ta2.rows = 1;
    ta2.spellcheck = false;
    ta2.autocapitalize = "off";
    ta2.setAttribute("autocorrect", "off");
    ta2.setAttribute("aria-label", "Command");
    const go2 = el3("button", "go");
    go2.type = "button";
    edit.append(ta2);
    box.append(edit, go2);
    const composer = el3("div", "composer");
    composer.append(ctx, box);
    pel.append(phead, banner, host2, composer);
    const hui = attachHistoryUi({
      getHistory: allHistory,
      isBusy: () => {
        const t = tabOf(pane);
        return (t ? isBusy(t) : false) || pane.cui.isOpen() || pane.sp.isOpen() || !!pane.slots;
      },
      // (no ghost while the completion menu or the palette is open, or while placeholders are being filled in)
      isBrowsing: () => pane.hIdx >= 0,
      onReplaced: () => {
        autosize(ta2);
        pane.hIdx = -1;
        endSlots(pane);
      },
      onOpen: () => {
        if (histfile.enabled && Date.now() - histfile.at > 3e4) void loadHistfile();
      },
      pane: pel,
      composer,
      ta: ta2,
      ghostHint: ctx.querySelector(".ghosthint"),
      paneIndex: idx
    });
    const cui = attachCompletionUi({
      ta: ta2,
      pane: pel,
      composer,
      paneIndex: idx,
      sessionId: () => tabOf(pane)?.id ?? null,
      isBusy: () => {
        const t = tabOf(pane);
        return t ? isBusy(t) : false;
      },
      blocked: () => hui.isOpen() || pane.sp.isOpen(),
      request: requestComplete,
      onReplaced: () => {
        autosize(ta2);
        pane.hIdx = -1;
        hui.update();
      },
      onToggle: () => hui.update()
    });
    const sui = attachPaneSearch({
      after: phead,
      blocks: () => [...tabOf(pane)?.blocks.values() ?? []].map((vb) => ({ id: vb.meta.id, count: vb.view.lineCount(), lineAt: (i) => vb.view.lineText(i) })),
      show: (r) => markHits(pane, r),
      goto: (hit) => gotoHit(pane, hit)
    });
    const sp = attachSavedUi({
      pane: pel,
      composer,
      ta: ta2,
      paneIndex: idx,
      state: () => savedState,
      reload: loadSaved,
      save: saveSaved,
      del: deleteSaved,
      choose: (c) => insertSaved(pane, c),
      onToggle: (open) => {
        if (open) {
          hui.close();
          cui.close();
        }
        hui.update();
      }
      // (the editor's other popups close; the ghost hides while the palette is open)
    });
    const phl = el3("div", "ghost phl");
    phl.setAttribute("aria-hidden", "true");
    phl.style.display = "none";
    edit.insertBefore(phl, ta2);
    const pane = { idx, el: pel, phead, banner, bannerMsg, host: host2, ctx, box, ta: ta2, go: go2, hIdx: -1, hDraft: "", hui, cui, sui, sp, slots: null, phl, slotHint: ctx.querySelector(".slothint"), searchTab: null, marked: /* @__PURE__ */ new Set(), curHit: null, gitEl: ctx.querySelector(".gitline"), ctxMin: 0, gitKey: "", gitSeq: 0, gitTimer: void 0 };
    pel.addEventListener("mousedown", () => focusPane(idx), true);
    pel.addEventListener("focusin", () => focusPane(idx));
    bannerBtn.addEventListener("click", () => {
      const t = tabOf(pane);
      if (t) void restart(t);
    });
    phead.addEventListener("click", () => focusPane(idx));
    const run2 = () => {
      const t = tabOf(pane);
      const v3 = pane.ta.value;
      if (!t || !v3.trim()) return;
      if (!slotGate(pane)) return;
      pane.ta.value = "";
      pane.hIdx = -1;
      autosize(pane.ta);
      endSlots(pane);
      void submit(t, v3);
    };
    go2.addEventListener("mousedown", (e) => e.preventDefault());
    go2.addEventListener("click", run2);
    ta2.addEventListener("input", () => {
      autosize(ta2);
      pane.hIdx = -1;
      paintSlots(pane);
    });
    ta2.addEventListener("scroll", () => {
      phl.scrollTop = ta2.scrollTop;
    });
    document.addEventListener("selectionchange", () => {
      if (pane.slots && document.activeElement === ta2) paintSlots(pane);
    });
    ta2.addEventListener("beforeinput", (e) => {
      if (!pane.slots) return;
      const t = e.inputType;
      if (t !== "insertFromPaste" && t !== "insertFromDrop" && t !== "insertFromYank") return;
      const bad = checkValue(e.dataTransfer?.getData("text/plain") ?? e.data ?? "");
      if (bad) {
        e.preventDefault();
        toast(`${valueMessage(bad)} Nothing was inserted.`, 4200);
      }
    });
    ta2.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      const tab = tabOf(pane);
      if (pane.slots && e.key === "Tab" && !mod && !e.altKey) {
        e.preventDefault();
        stepSlot(pane, e.shiftKey ? -1 : 1);
        return;
      }
      if (pane.slots && e.key === "Escape") {
        e.preventDefault();
        endSlots(pane);
        return;
      }
      if (pane.cui.isOpen() && pane.cui.handleKeydown(e)) return;
      if (pane.hui.handleKeydown(e)) return;
      if (pane.cui.handleKeydown(e)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        run2();
        return;
      }
      if (e.key === "ArrowUp" && (e.metaKey || e.altKey)) {
        e.preventDefault();
        if (tab) moveSelection(tab, -1);
        return;
      }
      if (e.key === "ArrowDown" && (e.metaKey || e.altKey)) {
        e.preventDefault();
        if (tab) moveSelection(tab, 1);
        return;
      }
      if (e.key === "ArrowUp" && !e.shiftKey && ta2.selectionStart === 0 && ta2.selectionEnd === 0 && history.length) {
        e.preventDefault();
        if (pane.hIdx === -1) pane.hDraft = ta2.value;
        pane.hIdx = Math.min(history.length - 1, pane.hIdx + 1);
        setInput(pane, history[pane.hIdx]);
        ta2.setSelectionRange(0, 0);
        return;
      }
      if (e.key === "ArrowDown" && !e.shiftKey && pane.hIdx >= 0 && ta2.selectionStart === ta2.value.length) {
        e.preventDefault();
        pane.hIdx -= 1;
        setInput(pane, pane.hIdx === -1 ? pane.hDraft : history[pane.hIdx]);
        return;
      }
      if (e.key === "c" && e.ctrlKey && !e.metaKey && ta2.selectionStart === ta2.selectionEnd) {
        e.preventDefault();
        if (tab && isBusy(tab)) void interrupt(tab);
        else {
          ta2.value = "";
          autosize(ta2);
          endSlots(pane);
        }
        return;
      }
      if (e.key === "k" && mod) {
        e.preventDefault();
        if (tab) void clearBlocks(tab);
        return;
      }
      if (e.key === "Escape") {
        if (tab) select(tab, null);
        return;
      }
      if (e.key === "Tab") e.preventDefault();
    });
    return pane;
  };
  var build = () => {
    const bar = el3("div", "bar");
    const shellSel = el3("select", "tbtn");
    shellSel.innerHTML = '<option value="zsh">zsh</option><option value="bash">bash</option>';
    shellSel.title = "Shell of the focused tab (restarts it)";
    shellSel.addEventListener("change", () => {
      const t = focusedTab();
      if (t) void restart(t, shellSel.value);
    });
    const infoBtn = tbtn("info", "Diagnostics", () => {
      showDiag = !showDiag;
      renderDiag();
    });
    const clearBtn = tbtn("trash", "Clear finished blocks  (\u2318K)", () => {
      const t = focusedTab();
      if (t) void clearBlocks(t);
    });
    const restartBtn = tbtn("replay", "Restart the focused tab\u2019s shell", () => {
      const t = focusedTab();
      if (t) void restart(t);
    });
    const findBtn = tbtn("search", "Find in the blocks of this tab (no keyboard shortcut: \u2318F belongs to the app)", () => {
      const p = focusedPane();
      if (p.sui.isOpen()) p.sui.close();
      else {
        p.searchTab = focusedTab()?.id ?? null;
        p.sui.open();
      }
    });
    const savedBtn = tbtn("bookmark", "Saved commands (no keyboard shortcut: \u2318P belongs to the app)", () => focusedPane().sp.openList());
    savedBtn.dataset.savedOpen = "1";
    foldAllBtn = tbtn("foldall", "Collapse all blocks", () => {
      const t = focusedTab();
      if (t) setAll(t, [...t.blocks.values()].some((b2) => !b2.collapsed));
    });
    const menu = buildMenu();
    const gearBtn = tbtn("sliders", "Panel settings", () => {
      menu.style.display = menu.style.display === "none" ? "" : "none";
    });
    document.addEventListener("mousedown", (e) => {
      if (menu.style.display !== "none" && !menu.contains(e.target) && !gearBtn.contains(e.target)) menu.style.display = "none";
    });
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        menu.style.display = "none";
        focusedPane().ta.focus();
      }
    });
    bar.append(el3("span", "live"), el3("span", "title", "Termblocks"), shellSel, el3("span", "chip grow"), infoBtn, savedBtn, findBtn, foldAllBtn, gearBtn, clearBtn, restartBtn);
    const strip = el3("div", "tabstrip");
    tabsBar = el3("div", "tabs");
    tabsBar.setAttribute("role", "tablist");
    plusGroup = el3("div", "tabplus");
    const plus = tbtn("plus", "New tab in the project folder", () => {
      void openTab(directory);
    });
    const dup = tbtn("dup", "New tab in the focused tab\u2019s folder", () => {
      void openTab(focusedTab()?.snap?.cwd ?? directory);
    });
    plus.dataset.new = "1";
    dup.dataset.new = "1";
    splitRightBtn = tbtn("splitr", "Split to the right", () => {
      void split("row");
    });
    splitBelowBtn = tbtn("splitb", "Split below", () => {
      void split("column");
    });
    unsplitBtn = tbtn("unsplit", "Undo the split (no tab is closed)", () => {
      setLayout(unsplit(layout), true);
    });
    unsplitBtn.style.display = "none";
    plusGroup.append(plus, dup, el3("span", "tsep"), splitRightBtn, splitBelowBtn, unsplitBtn);
    tabsBar.append(plusGroup);
    strip.append(tabsBar);
    confirmBar = el3("div", "confirm", '<span class="q"></span>');
    const yes = el3("button", "tbtn danger", "Stop and close");
    const no2 = el3("button", "tbtn", "Cancel");
    yes.type = "button";
    no2.type = "button";
    yes.addEventListener("click", () => {
      const t = confirmFor ? tabs.get(confirmFor) : void 0;
      if (t) void closeTab(t, true);
      else hideConfirm();
    });
    no2.addEventListener("click", hideConfirm);
    confirmBar.append(yes, no2);
    confirmBar.style.display = "none";
    const diag = el3("pre", "diag");
    diag.style.display = "none";
    panesEl = el3("div");
    panesEl.id = "panes";
    paneEls.push(makePane(0), makePane(1));
    divider = el3("div", "divider");
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-label", "Resize the two panes (arrow keys; double-click or Home for 50/50)");
    divider.setAttribute("aria-valuemin", "10");
    divider.setAttribute("aria-valuemax", "90");
    divider.setAttribute("aria-valuenow", "50");
    divider.tabIndex = 0;
    divider.addEventListener("pointerdown", startDividerDrag);
    divider.addEventListener("keydown", dividerKey);
    divider.addEventListener("dblclick", () => {
      layout = { ...layout, ratio: 0.5 };
      applyLayout();
      saveLayout();
      sendResize();
    });
    panesEl.append(paneEls[0].el, divider, paneEls[1].el);
    paneEls[1].el.style.display = "none";
    divider.style.display = "none";
    stash = el3("div");
    stash.id = "stash";
    stash.style.display = "none";
    document.addEventListener("keydown", (e) => {
      if (e.target?.closest?.(".altbox")) return;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "c") {
        const tab = focusedTab();
        const id = tab ? tab.selected ?? tab.order[tab.order.length - 1] : void 0;
        const vb = tab && id !== void 0 ? tab.blocks.get(id) : void 0;
        if (vb) {
          e.preventDefault();
          void copyText(outputText(vb), "output");
        }
      }
    });
    const toastEl = el3("div", "toast");
    app.replaceChildren(bar, strip, confirmBar, diag, panesEl, stash, toastEl, menu);
    for (const pane of paneEls) autosize(pane.ta);
  };
  var withTimeout2 = (p, ms2) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(void 0), ms2))]);
  var loadPrefs = async () => {
    const get = (key) => withTimeout2(host.storage.get(key).catch(() => void 0), 1500);
    const [saved, cfg, tabsSaved, layoutSaved, histSaved, notifySaved, gitSaved, pinsSaved, compactSaved] = await Promise.all([get(FOLD_KEY), get("collapseAuto"), get("tabs"), get("layout1"), get("histfile1"), get("notify1"), get("git1"), get(PINS_KEY), get(COMPACT_KEY)]);
    pinsStored = pinsSaved;
    compact = parseCompact(compactSaved);
    document.documentElement.classList.toggle("compact", compact);
    notifyPrefs = parseNotifyPrefs(notifySaved);
    gitOn = !(gitSaved && typeof gitSaved === "object" && gitSaved.v === 1 && gitSaved.on === false);
    foldStored = saved;
    tabsStored = tabsSaved;
    layoutStored = layoutSaved;
    auto = normalizeAuto(cfg);
    histfile = { ...histfile, enabled: histSaved?.on === true, status: histSaved?.on === true ? "loading" : "off" };
    syncMenu();
  };
  var started = false;
  host.onReady((ctx) => {
    applyHostReady(ctx, document.documentElement);
    document.documentElement.dataset.mode = ctx.theme.mode;
    directory = ctx.directory;
    if (started) return;
    started = true;
    build();
    renderChrome();
    void host.storage.get("history").then((h2) => {
      if (Array.isArray(h2)) history = h2.filter((x) => typeof x === "string");
    }).catch(() => void 0);
    host.onDirectory((d) => {
      directory = d;
      if (d && attached) void follow(d);
    });
    host.onServiceEvent((event) => {
      if (event.topic === "raw") {
        for (const it of event.data?.items ?? []) {
          const vb = typeof it.sessionId === "string" ? tabs.get(it.sessionId)?.blocks.get(Number(it.id)) : void 0;
          vb?.alt?.poke();
        }
        return;
      }
      if (event.topic !== "blocks") return;
      if (!attached) return;
      events++;
      lastEvent = Date.now();
      const data = event.data;
      let unknown = !!data.sessionsChanged;
      for (const c of data.changes ?? []) {
        const tab = tabs.get(c.sessionId);
        if (!tab) {
          unknown = true;
          continue;
        }
        for (const m of c.changed ?? []) upsert(tab, m);
      }
      if (unknown) void refresh();
      renderChrome();
    });
    new ResizeObserver(() => {
      applyLayout();
      sendResize();
      refitAlts();
    }).observe(panesEl);
    void loadPrefs().then(() => attach()).then(() => loadHistfile()).then(() => loadSaved()).catch((error) => {
      toast(`Can\u2019t reach the Termblocks service: ${error instanceof Error ? error.message : String(error)}`);
    });
    setInterval(() => {
      if (document.visibilityState !== "visible" || !attached) return;
      if (anyBusy() || Date.now() - lastPoll > 2e3) {
        lastPoll = Date.now();
        void refresh();
      }
    }, 500);
    setInterval(() => {
      pokeAlts();
    }, 500);
    setInterval(() => {
      for (const tab of tabs.values()) for (const vb of tab.blocks.values()) if (vb.meta.state !== "done") vb.dur.textContent = fmt(Date.now() - vb.meta.startedAt);
    }, 250);
    const looked = () => {
      markSeen();
      if (panelInView()) {
        gitRefreshAll();
        refitAlts();
        pokeAlts();
      }
    };
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("focus", looked);
    document.addEventListener("pointerdown", () => {
      if (!notifier.unseenCount()) return;
      markSeen();
    }, true);
    setInterval(() => {
      if (notifier.unseenCount()) markSeen();
    }, 1e3);
    paneEls[0].ta.focus();
  });
})();
