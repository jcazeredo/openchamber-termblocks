#!/usr/bin/env python3
"""Tiny PTY relay used by the Termblocks service (no native modules needed).

    python3 ptyrelay.py COLS ROWS CWD -- COMMAND [ARGS...]

stdin  -> the pty (keystrokes / commands)
pty    -> stdout (raw terminal bytes)
fd 3   -> control lines from the service: "R <cols> <rows>" resizes the pty; "T" puts the line discipline back to the basics (see restore_tty)

Exits with the child's exit code. If the service goes away (stdin EOF), or the relay gets SIGTERM/SIGHUP (the
service closes a tab), the shell AND the program in the foreground get SIGHUP, and SIGKILL half a second later
if they are still there: closing a tab leaves no process behind.
Kept Python 3.9 compatible on purpose (macOS ships 3.9).
"""
import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios
import time


def set_size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def restore_tty(fd):
    """A program that dies in raw mode (kill -9 on vim, less or htop) leaves the tty raw: no Ctrl-C (ISIG off), no line editing (ICANON off).
    The service asks for this after a command that used the full screen has ended. It only switches ON the few flags a shell needs (canonical
    input, signals, CR->NL on input, NL->CRNL on output, flow control keys) and touches nothing else: ECHO stays as the shell set it (off), the
    control characters, the speed and the size are left alone, and it never runs a process or talks to the shell, so a prompt theme is unaffected."""
    attrs = termios.tcgetattr(fd)
    attrs[0] |= termios.ICRNL | termios.IXON | termios.BRKINT
    attrs[1] |= termios.OPOST | termios.ONLCR
    attrs[3] |= termios.ICANON | termios.ISIG | termios.IEXTEN
    termios.tcsetattr(fd, termios.TCSANOW, attrs)


def write_all(fd, data):
    while data:
        n = os.write(fd, data)
        data = data[n:]


class Hangup(Exception):
    pass


def on_signal(signum, frame):
    raise Hangup()


def drain_wait(pid, master, seconds):
    """Wait for the child to end, but keep READING the pty master meanwhile.

    A shell that is hanging up can still have output to flush into the pty; the kernel makes it wait until somebody reads
    the master. If we only block in waitpid() nobody reads, the shell never finishes exiting and both stay forever (that
    was the orphan bug). Returns (finished, raw_status); raw_status is None when the child is already gone or still alive.
    """
    end = time.time() + seconds
    while True:
        try:
            done, raw = os.waitpid(pid, os.WNOHANG)
        except ChildProcessError:
            return True, None
        if done:
            return True, raw
        left = end - time.time()
        if left <= 0:
            return False, None
        try:
            ready, _, _ = select.select([master], [], [], min(left, 0.05))
            if ready:
                os.read(master, 65536)  # discard: nobody is looking at this output any more
        except OSError:
            time.sleep(0.02)  # EIO: the slave side is closed; just wait for the exit


def kill_groups(groups, sig):
    own = os.getpgrp()
    for g in groups:
        if g <= 1 or g == own:  # never pid/group 0 or 1, never our own group
            continue
        try:
            os.killpg(g, sig)
        except OSError:
            pass


def terminate(pid, master):
    """Hang up the foreground job and the shell, then kill what is left. Bounded (about 2 s) and never raises.
    Returns the shell's raw wait status when it was reaped here, else None."""
    groups = []
    try:
        groups.append(os.tcgetpgrp(master))  # the foreground job (e.g. a running `sleep` or `npm test`)
    except OSError:
        pass
    if pid not in groups:
        groups.append(pid)  # the shell (a session leader: its pid is its group)
    kill_groups(groups, signal.SIGHUP)
    finished, raw = drain_wait(pid, master, 0.5)
    if finished:
        return raw
    kill_groups(groups, signal.SIGKILL)
    try:
        os.kill(pid, signal.SIGKILL)  # the shell itself, even if it left its group
    except OSError:
        pass
    finished, raw = drain_wait(pid, master, 1.5)
    return raw


def main():
    try:
        sep = sys.argv.index("--")
    except ValueError:
        sys.stderr.write("usage: ptyrelay.py COLS ROWS CWD -- COMMAND...\n")
        return 2
    cols, rows, cwd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
    cmd = sys.argv[sep + 1:]
    if not cmd:
        return 2

    pid, master = pty.fork()
    if pid == 0:
        # Child: its stdin/stdout/stderr are the pty slave.
        try:
            set_size(0, cols, rows)
            os.chdir(cwd)
        except OSError:
            pass
        os.closerange(3, 256)  # do not leak the service's control pipe
        try:
            os.execvp(cmd[0], cmd)
        except OSError as exc:
            sys.stderr.write("cannot run %s: %s\n" % (cmd[0], exc))
            os._exit(127)

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGHUP, on_signal)
    has_ctl = True
    try:
        os.fstat(3)
    except OSError:
        has_ctl = False

    ctl_buf = b""
    stdin_open = True
    child_closed = False  # the shell closed the pty by itself (it exited)
    fds = [master, 0] + ([3] if has_ctl else [])
    try:
        while True:
            ready, _, _ = select.select(fds, [], [])
            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""  # EIO: the child closed the pty
                if not data:
                    child_closed = True
                    break
                write_all(1, data)
            if 0 in ready and stdin_open:
                data = os.read(0, 65536)
                if not data:
                    break  # the service is gone (even killed with SIGKILL): close like a terminal window
                write_all(master, data)
            if has_ctl and 3 in ready:
                data = os.read(3, 4096)
                if not data:
                    has_ctl = False
                    fds.remove(3)
                else:
                    ctl_buf += data
                    while b"\n" in ctl_buf:
                        line, ctl_buf = ctl_buf.split(b"\n", 1)
                        parts = line.split()
                        if len(parts) == 3 and parts[0] == b"R":
                            try:
                                set_size(master, int(parts[1]), int(parts[2]))
                            except (ValueError, OSError):
                                pass
                        elif len(parts) == 1 and parts[0] == b"T":
                            try:
                                restore_tty(master)
                            except (termios.error, OSError):
                                pass
    except (Hangup, OSError):
        pass  # SIGTERM/SIGHUP from the service, or its pipe broke: same cleanup below
    # Cleanup, bounded: nothing here may wait forever, and a second signal changes nothing.
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    raw = None
    if child_closed:
        finished, raw = drain_wait(pid, master, 2.0)
        if not finished:
            raw = terminate(pid, master)
    else:
        raw = terminate(pid, master)
    try:
        os.close(master)
    except OSError:
        pass
    if raw is None:
        return 129  # hung up by us
    status = os.waitstatus_to_exitcode(raw) if hasattr(os, "waitstatus_to_exitcode") else (raw >> 8)
    return status if status >= 0 else 128 + (-status)


if __name__ == "__main__":
    sys.exit(main())
