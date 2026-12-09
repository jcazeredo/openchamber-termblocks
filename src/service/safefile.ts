// Reading a file whose path the service did not choose (the shell's history file, the saved state, its config) without ever
// being able to block. Opening a FIFO (named pipe) for reading waits until somebody opens it for writing, and a read from one waits
// for data: in a single-threaded service that freezes everything, /health included. So:
//   1. stat first, and refuse anything that is not a regular file (FIFO, socket, device, directory) without opening it;
//   2. open with O_NONBLOCK, which makes even a FIFO open return at once (a regular file is not affected);
//   3. fstat the OPENED descriptor and check it is still a regular file (the path may have been swapped after step 1);
//   4. read with pread (explicit positions), only the part wanted, so the amount read is bounded by `maxBytes`.
// A symlink to a regular file is followed on purpose (the path never comes from a request, it is the owner's own).

import { closeSync, constants, fstatSync, openSync, readSync, statSync } from 'node:fs';

export type ReadOk = { ok: true; bytes: Buffer; /** size of the whole file */ size: number; /** only the end was read */ partial: boolean };
export type ReadFail = { ok: false; reason: 'not found' | 'not readable' | 'not a regular file' | 'could not be read' };

const failFor = (e: unknown): ReadFail => {
  const code = (e as NodeJS.ErrnoException | undefined)?.code;
  return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'not found' : code === 'EACCES' || code === 'EPERM' ? 'not readable' : 'could not be read' };
};

/**
 * Reads a regular file: all of it if it is at most `maxBytes`, else (with `tail`) the last `maxBytes`, else a refusal
 * ('could not be read'). Never blocks on a FIFO, socket or device, which are refused with 'not a regular file'.
 */
export const readRegularFile = (path: string, maxBytes: number, tail = false): ReadOk | ReadFail => {
  try {
    if (!statSync(path).isFile()) return { ok: false, reason: 'not a regular file' }; // before open(): a FIFO would block there
  } catch (e) { return failFor(e); }
  let fd: number | null = null;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile()) return { ok: false, reason: 'not a regular file' }; // swapped between the stat and the open
    if (st.size > maxBytes && !tail) return { ok: false, reason: 'could not be read' };
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const n = readSync(fd, buf, got, len - got, st.size - len + got);
      if (n <= 0) break;
      got += n;
    }
    return { ok: true, bytes: buf.subarray(0, got), size: st.size, partial: st.size > len };
  } catch (e) { return failFor(e); } finally { if (fd !== null) { try { closeSync(fd); } catch { /* closed */ } } }
};
