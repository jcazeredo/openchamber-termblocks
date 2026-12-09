# Loaded by the Termblocks service into an interactive zsh, AFTER the user's own
# rc files (it never edits them). It turns the shell into something a block UI
# can drive: no prompt, no line editor, and OSC 133 markers around each command.
#   ESC ] 133 ; C BEL                  a command starts running
#   ESC ] 133 ; D ; <exit> ; <cwd> BEL it finished (the shell is ready again)
#   ESC ] 133 ; X ; <base64> BEL      what Tab completion may offer: the names of this shell's aliases, functions and
#                                     builtins, and its $PATH. Sent after D (never inside a block), only when it changed, and the
#                                     service swallows it: it is never shown. It never runs anything but reads shell tables.

unsetopt zle prompt_sp 2>/dev/null
setopt interactive_comments 2>/dev/null
PROMPT='' RPROMPT='' PS2='' PS3='' PROMPT_EOL_MARK=''
stty -echo 2>/dev/null

__oc_preexec() { printf '\e]133;C\a'; }
# Completion snapshot. Built with parameter expansions only (no process), compared with the last one, and sent (one `base64`)
# only when it changed: usually the first prompt and after an alias/function is defined. Names that are not plain (letters,
# digits and _ . + : @ % ^ , -) are left out, and functions starting with _ or + are private (completion helpers). Capped.
__oc_snap_last=''
__oc_snap() {
  emulate -L zsh
  setopt localoptions extendedglob
  local s b
  # $PATH first: if the whole thing is ever cut for size, the end that goes is the least useful one.
  s="[p]"$'\n'"$PATH"$'\n[a]\n'"${(F)${(@k)aliases:#*[^[:alnum:]_.+:@%^,-]*}}"$'\n[b]\n'"${(F)${(@k)builtins:#*[^[:alnum:]_.+:@%^,-]*}}"$'\n'"${(F)reswords}"$'\n[f]\n'"${(F)${(@k)functions:#([_+]*|*[^[:alnum:]_.+:@%^,-]*)}}"
  (( ${#s} > 120000 )) && s="${s[1,120000]}"
  [[ "$s" == "$__oc_snap_last" ]] && return 0
  __oc_snap_last="$s"
  b="$(printf '%s' "$s" | command base64 2>/dev/null | command tr -d '\n')" || return 0
  [[ -n "$b" ]] && printf '\e]133;X;%s\a' "$b"
  return 0
}
# The folder goes in the D marker. A folder name may hold a line break, ESC, CAN, ';' or '%', which would break the marker (the service
# abandons an OSC at a line break / CR / CAN / ESC), so those bytes (0x00-0x1F, 0x7F, '%', ';') are written as %XX; the service decodes
# (src/core/cwd.ts). A folder without them is sent as it is, with no work done (one pattern test, no process).
__oc_cwd() {
  REPLY=$PWD
  [[ $PWD == *[[:cntrl:]%\;]* ]] || return 0
  emulate -L zsh
  local c o='' code
  for c in ${(s::)PWD}; do
    printf -v code '%d' "'$c" 2>/dev/null
    case $code in [0-9]|1[0-9]|2[0-9]|3[01]|127|37|59) printf -v c '%%%02X' $code;; esac
    o+=$c
  done
  REPLY=$o
}
__oc_precmd()  { local s=$?; unsetopt prompt_sp 2>/dev/null; __oc_cwd; printf '\e]133;D;%s;%s\a' "$s" "$REPLY"; __oc_snap; }
# Themes (p10k, starship, ...) set PROMPT in their own precmd; blank it last.
__oc_blank()   { PROMPT=''; RPROMPT=''; PS2=''; }

autoload -Uz add-zsh-hook 2>/dev/null
preexec_functions=(__oc_preexec ${preexec_functions:#__oc_preexec})
# First, so $? is still the command's status; blank last, so no theme brings a prompt back.
precmd_functions=(__oc_precmd ${precmd_functions:#__oc_precmd} __oc_blank)
# Note: p10k keeps its own hook last and may still print a prompt after the D
# marker; the service ignores everything between D and the next command.
