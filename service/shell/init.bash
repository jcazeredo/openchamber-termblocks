# Loaded by the Termblocks service into an interactive bash (started with
# --noediting), AFTER the user's own rc files (it never edits them).
# Same markers as init.zsh:
#   ESC ] 133 ; C BEL                  a command starts running
#   ESC ] 133 ; D ; <exit> ; <cwd> BEL it finished (the shell is ready again)
#   ESC ] 133 ; X ; <base64> BEL      what Tab completion may offer: this shell's alias, function and builtin names and its
#                                     $PATH. Sent after D, only when it changed; the service swallows it (never shown). Reads shell
#                                     tables only (compgen), runs nothing of the user's.
# Written to work on macOS's bash 3.2 too (no PS0, no bash-preexec).

PS1='' PS2='' PS3=''
stty -echo 2>/dev/null

__oc_armed=0
__oc_debug() { if [ "$__oc_armed" = 1 ]; then __oc_armed=0; printf '\e]133;C\a'; fi; }
__oc_arm()   { __oc_armed=1; }
# Completion snapshot: one `$( )` per prompt (compgen is a builtin; there is no way to capture its output in bash 3.2 without a
# subshell), compared in the shell with the last one, and sent (one `base64`) only when it changed. Private names (_foo) are
# dropped by the service. Capped.
__oc_snap_last=''
__oc_snap() {
  local s b
  # $PATH first: if the whole thing is ever cut for size, the end that goes is the least useful one.
  s="$(echo '[p]'; printf '%s\n' "$PATH"; echo '[a]'; compgen -a 2>/dev/null; echo '[b]'; compgen -b 2>/dev/null; compgen -k 2>/dev/null; echo '[f]'; compgen -A function 2>/dev/null)"
  [ "${#s}" -gt 120000 ] && s="${s:0:120000}"
  [ "$s" = "$__oc_snap_last" ] && return 0
  __oc_snap_last="$s"
  b="$(printf '%s' "$s" | command base64 2>/dev/null | command tr -d '\n')"
  [ -n "$b" ] && printf '\e]133;X;%s\a' "$b"
  return 0
}
# The folder goes in the D marker. A folder name may hold a line break, ESC, CAN, ';' or '%', which would break the marker (the service
# abandons an OSC at a line break / CR / CAN / ESC), so those bytes (0x00-0x1F, 0x7F, '%', ';') are written as %XX; the service decodes
# (src/core/cwd.ts). A folder without them is sent as it is, with no work done (one pattern test, no process). bash 3.2 safe:
# printf -v, no ${var^^}, no associative arrays; a byte above 127 may print as a negative number and is simply left alone.
__oc_cwd() {
  __oc_cwd_out=$PWD
  case $PWD in *[[:cntrl:]%\;]*) ;; *) return 0;; esac
  local i c code o=''
  for ((i = 0; i < ${#PWD}; i++)); do
    c=${PWD:i:1}
    printf -v code '%d' "'$c" 2>/dev/null
    case $code in [0-9]|1[0-9]|2[0-9]|3[01]|127|37|59) printf -v c '%%%02X' "$code";; esac
    o=$o$c
  done
  __oc_cwd_out=$o
}
__oc_precmd() { local s=$?; __oc_cwd; printf '\e]133;D;%s;%s\a' "$s" "$__oc_cwd_out"; __oc_snap; }

# Ours first (so $? is the command's), the user's after it, "arm" last so
# the DEBUG trap only reports the next real command, not the prompt hooks.
__oc_orig_pc="${PROMPT_COMMAND-}"
PROMPT_COMMAND="__oc_precmd${__oc_orig_pc:+; $__oc_orig_pc}; __oc_arm"
trap '__oc_debug' DEBUG
