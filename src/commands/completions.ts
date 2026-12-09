/** Shell completion scripts: commands, and the few flags worth completing. */

export const COMMANDS = [
  'pair', 'status', 'doctor', 'sync', 'run', 'install', 'stop', 'pause', 'resume',
  'logs', 'exclude', 'include', 'agents', 'update', 'unpair', 'completions', 'help',
];

const bash = () => `_sigterm_sync() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" prev="\${COMP_WORDS[COMP_CWORD-1]}"
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=($(compgen -W "${COMMANDS.join(' ')}" -- "$cur"))
  elif [ "$prev" = "agents" ]; then
    COMPREPLY=($(compgen -W "on off" -- "$cur"))
  elif [ "$prev" = "completions" ]; then
    COMPREPLY=($(compgen -W "bash zsh fish" -- "$cur"))
  else
    COMPREPLY=($(compgen -f -- "$cur"))
  fi
}
complete -F _sigterm_sync sigterm-sync
`;

const zsh = () => `#compdef sigterm-sync
_sigterm_sync() {
  local -a commands
  commands=(${COMMANDS.map((c) => `'${c}'`).join(' ')})
  if (( CURRENT == 2 )); then
    _describe 'command' commands
  elif [[ $words[2] == agents ]]; then
    _values 'action' on off
  elif [[ $words[2] == completions ]]; then
    _values 'shell' bash zsh fish
  else
    _files
  fi
}
compdef _sigterm_sync sigterm-sync
`;

const fish = () =>
  `complete -c sigterm-sync -f -n '__fish_use_subcommand' -a '${COMMANDS.join(' ')}'\n` +
  `complete -c sigterm-sync -f -n '__fish_seen_subcommand_from agents' -a 'on off'\n` +
  `complete -c sigterm-sync -f -n '__fish_seen_subcommand_from completions' -a 'bash zsh fish'\n`;

export function doCompletions(args: string[]): void {
  const shell = args[0];
  const script = shell === 'bash' ? bash() : shell === 'zsh' ? zsh() : shell === 'fish' ? fish() : undefined;
  if (!script) {
    console.error('Usage: sigterm-sync completions <bash|zsh|fish>');
    console.error('  bash:  sigterm-sync completions bash >> ~/.bashrc');
    console.error('  zsh:   sigterm-sync completions zsh > "${fpath[1]}/_sigterm-sync"');
    console.error('  fish:  sigterm-sync completions fish > ~/.config/fish/completions/sigterm-sync.fish');
    process.exit(1);
  }
  process.stdout.write(script);
}
