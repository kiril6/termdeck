# Shell integration — the folder badge follows `cd` at once

termdeck shows each shell's working folder without any setup: it asks the OS (or tmux) every 1.5 seconds. With one of these
snippets the shell tells termdeck when the folder changed, so the badge updates right away. They are optional, and polling
stays on as the fallback. They work with and without tmux (inside tmux: 3.3 or newer) and print nothing outside termdeck.

## zsh

Add to `~/.zshrc`:

```zsh
if [[ -n $TD_ID ]]; then
  _td_cwd() { printf '\033Ptmux;\033\033]7;\a\033\134'; }
  autoload -Uz add-zsh-hook && add-zsh-hook chpwd _td_cwd
fi
```

## bash

Add to `~/.bashrc`. With tmux, termdeck's shells are login shells, so `~/.bash_profile` must load it too (many already do:
`[ -f ~/.bashrc ] && . ~/.bashrc`):

```bash
if [ -n "$TD_ID" ]; then
  _td_cwd() { local r=$?; [ "$PWD" = "$_td_pwd" ] || { _td_pwd=$PWD; printf '\033Ptmux;\033\033]7;\a\033\134'; }; return $r; }
  PROMPT_COMMAND="_td_cwd${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
```

## fish

Add to `~/.config/fish/config.fish`:

```fish
if set -q TD_ID
    function _td_cwd --on-variable PWD
        printf '\033Ptmux;\033\033]7;\a\033\134'
    end
end
```

## How it works

The snippet sends an OSC 7 escape sequence, wrapped so that tmux passes it on. termdeck takes it only as a hint to look at
the folder now. It never uses a path from the sequence, because any program's output could print one.

On Windows without tmux there is no folder tracking yet, so the snippets change nothing there.
