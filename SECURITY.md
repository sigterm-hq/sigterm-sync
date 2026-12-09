# Security

Please report a vulnerability privately, not in a public issue: use **Report a vulnerability** on this repository's Security tab (GitHub private vulnerability reporting).

Include what you found, how to reproduce it, and the version (`sigterm-sync --version`). We will acknowledge it quickly and tell you when it is fixed.

## What this tool does with your data

It reads your coding agents' session files on your computer, removes likely secrets, and uploads the rest to Sigterm over https. It never writes to the agents' files, and you can leave folders out with `sigterm-sync exclude <folder>`. See the README for details.
