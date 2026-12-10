# Sync Signs In With the System's Git

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: accepted

## Context

Backing up to a private repository, such as one on GitHub, needs credentials for every fetch and push. Kioku syncs in the background on open, on focus, every few minutes and after each version, so signing in can never wait on a prompt nobody sees. The person may not use git themselves.

The approach needs to:

- work with any git host, not only GitHub
- keep no secret in Kioku: no token in a file, in `kioku.yaml`, in local storage or in a log
- tell the person plainly what to do when signing in fails
- behave the same as `git` in a terminal, so help found elsewhere applies

## Options Considered

### An OAuth app, such as GitHub's device flow

Kioku registers an OAuth app, the person approves it in the browser, and Kioku keeps the token in the Keychain and hands it to git. The smoothest first connection on GitHub. Not chosen because:

- Kioku would hold a token that can read and write the person's repositories, and answer for keeping it safe
- it covers one host per app registration; GitLab, Codeberg or a server of the person's own each need their own
- an open-source app's client id is public, and the flow needs care to stay safe with it
- tokens expire and get revoked, which needs its own handling and wording

Tolaria built GitHub's device flow and removed it again for system git auth, for the same reasons.

### libgit2, through the `git2` crate

Git inside the process. Not chosen because credentials would be Kioku's to find: the Keychain, the SSH agent, credential helpers and `gh` each need code, and would still behave differently from the person's `git`. Kioku already runs the `git` CLI for versions, see [versions are git commits](versions-are-git-commits.md).

### The system `git`, with the person's own credentials

Kioku runs `git fetch` and `git push` as the person would. Whatever already works in a terminal works in Kioku: the macOS Keychain through `osxkeychain`, Git Credential Manager, an SSH key in the agent, or `gh auth setup-git`. The cost is that a person who has never used git has one sign-in step to do outside Kioku.

This is the current fit.

## Decision

- Fetching and pushing run the system `git` through `environment::git`, with prompts turned off: `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` and SSH in batch mode. A remote that stops answering fails the call instead of holding it, and a transfer that says nothing for minutes is ended and tried again later.
- Connecting a backup is the one call that allows Git Credential Manager's sign-in window, so a person who has it installed signs in there once.
- Kioku stores no credentials. The remote's address is the only thing it keeps, as git's own `origin`.
- A failure reads as one of: offline, tried again on its own; signing in, with what to do for the kind of address, such as `gh auth login` for GitHub over HTTPS, adding the SSH key, or confirming the host once with `ssh -T`; and other failures in plain words (`sync/failure.rs`). Since that reads git's own words, every git call runs in English, `LC_ALL=C`, whatever language Kioku was started in.

## Consequences

- Kioku works with any host the person's git reaches, and a sign-in fixed in a terminal fixes Kioku too.
- A first-time person connecting GitHub over HTTPS without a credential helper sees a message pointing at `gh auth login` instead of a sign-in window in the app. Git Credential Manager, where installed, gives them the window.
- An SSH key with a passphrase works only through the SSH agent, since Kioku never asks for the passphrase.
- Telling failures apart reads git's messages, which can change between versions and hosts; an unknown message shows as a plain failure with git's last line.
