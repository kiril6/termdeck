# Shell integration — instant folder updates, exact exit codes

Both work without any setup, less exactly. With one of these optional snippets the shell tells termdeck itself:

- **Folder:** the badge follows `cd` right away. Without it, termdeck asks the OS (or tmux) every 1.5 seconds.
- **Failed commands:** the *failed* mark follows the exit code, so it also catches `npm test` or `grep`. Without it, termdeck
  only knows a few messages, such as `command not found`.

They work with and without tmux (inside tmux: 3.3 or newer) and print nothing outside termdeck.

## zsh

Add to `~/.zshrc`:

```zsh
if [[ -n $TD_ID ]]; then
  _td_cwd() { printf '\033Ptmux;\033\033]7;\a\033\134'; }
  _td_exit() { printf '\033Ptmux;\033\033]133;D;%s\a\033\134' $?; }
  autoload -Uz add-zsh-hook && add-zsh-hook chpwd _td_cwd && add-zsh-hook precmd _td_exit
fi
```

## bash

Add to `~/.bashrc`. With tmux, termdeck's shells are login shells, so `~/.bash_profile` must load it too (many already do:
`[ -f ~/.bashrc ] && . ~/.bashrc`):

```bash
if [ -n "$TD_ID" ]; then
  _td_prompt() {
    local r=$?
    printf '\033Ptmux;\033\033]133;D;%s\a\033\134' "$r"
    [ "$PWD" = "$_td_pwd" ] || { _td_pwd=$PWD; printf '\033Ptmux;\033\033]7;\a\033\134'; }
    return $r
  }
  PROMPT_COMMAND="_td_prompt${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
```

## fish

Add to `~/.config/fish/config.fish`:

```fish
if set -q TD_ID
    function _td_cwd --on-variable PWD
        printf '\033Ptmux;\033\033]7;\a\033\134'
    end
    function _td_exit --on-event fish_postexec
        printf '\033Ptmux;\033\033]133;D;%s\a\033\134' $status
    end
end
```

## How it works

The snippet sends two escape sequences, wrapped so that tmux passes them on:

- **OSC 7** after `cd`. termdeck takes it only as a hint to look at the folder now. It never uses a path from the sequence,
  because any program's output could print one.
- **OSC 133;D** with the exit code after each command. It only decides between *Done* and *Failed*. `0`, `Ctrl-C` (130), `Ctrl-Z`
  (146, 148) and a closed pipe (141) don't count as failures.

On Windows without tmux there is no folder tracking yet, so the folder part changes nothing there.
