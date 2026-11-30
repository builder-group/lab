//! What a failed fetch, push or check of a remote means for the person, in plain words with what to do. Git's own
//! message stays in the result for the detail, but the person reads these.

/// Why talking to the remote failed
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// No network, or the host doesn't answer: tried again later without asking
    Offline(String),
    /// The remote turned down this Mac's credentials, or there are none for it
    SignIn(String),
    /// Anything else the person has to act on, such as a repository that isn't there or a file too large
    Failed(String),
    /// The remote has versions this Mac hasn't merged yet, so the push waits for the next pull
    Behind,
}

/// The failure `stderr` describes, for the remote at `url`
pub fn classify(stderr: &str, url: &str) -> Failure {
    let lower = stderr.to_lowercase();
    let host = host_of(url);
    let has = |needles: &[&str]| needles.iter().any(|n| lower.contains(n));
    if has(&[
        "[rejected]",
        "fetch first",
        "non-fast-forward",
        "failed to update ref",
    ]) {
        return Failure::Behind;
    }
    if has(&[
        "gh001",
        "large files detected",
        "exceeds github's file size limit",
    ]) {
        return Failure::Failed(too_large_message(&large_files(stderr)));
    }
    if has(&[
        "pack exceeds maximum allowed size",
        "push exceeds",
        "http 413",
        "error 413",
        "request entity too large",
        "repository size limit",
        "exceeds the maximum",
    ]) {
        return Failure::Failed(format!(
            "{host} turned down an upload this large. Kioku uploads a large backup in parts; if this goes on, {host} may limit how large a repository can be."
        ));
    }
    if has(&["host key verification failed"]) {
        return Failure::SignIn(format!(
            "This Mac hasn't connected to {host} over SSH before. Open Terminal, run `ssh -T git@{host}`, answer yes, then try again."
        ));
    }
    if has(&["permission denied (publickey", "publickey)"]) {
        return Failure::SignIn(format!(
            "{host} didn't accept this Mac's SSH key. Add the key to your {host} account, or connect with the repository's HTTPS address instead."
        ));
    }
    if has(&[
        "authentication failed",
        "could not read username",
        "could not read password",
        "terminal prompts disabled",
        "invalid username or password",
        "invalid credentials",
        "http basic: access denied",
        "the requested url returned error: 401",
        "the requested url returned error: 403",
        "permission to",
        "access denied",
        "logon failed",
    ]) {
        return Failure::SignIn(sign_in_help(url, &host));
    }
    if has(&[
        "repository not found",
        "does not appear to be a git repository",
        "not found",
        "the requested url returned error: 404",
        "no such file or directory",
    ]) {
        if host == "the remote" {
            return Failure::Failed(
                "There's no repository at this address. Check the address.".to_string(),
            );
        }
        return Failure::Failed(format!(
            "There's no repository at this address, or this Mac's account on {host} can't see it. Check the address, and that the repository exists and you have access."
        ));
    }
    if has(&[
        "could not resolve host",
        "could not resolve hostname",
        "network is unreachable",
        "timed out",
        "failed to connect",
        "connection refused",
        "connection reset",
        "operation too slow",
        "no route to host",
        "unable to access",
        "connection closed by remote host",
        "temporary failure in name resolution",
    ]) {
        return Failure::Offline(format!("Can't reach {host}. Kioku tries again on its own."));
    }
    // The host's own words when it gave a reason, such as a rule a pre-receive hook enforces, else git's last line
    let host_said = stderr
        .lines()
        .filter_map(|line| line.trim().strip_prefix("remote:"))
        .map(|line| line.trim().trim_start_matches("error:").trim())
        .rfind(|line| !line.is_empty());
    let detail = host_said.unwrap_or_else(|| stderr.lines().last().unwrap_or(stderr).trim());
    if detail.is_empty() {
        // Such as a git that was stopped before it could say anything
        return Failure::Failed(format!(
            "{host} didn't take the backup. Kioku tries again with the next sync."
        ));
    }
    return Failure::Failed(format!("{host} didn't take the backup: {detail}"));
}

/// What to do when an HTTPS remote has no credentials, or turned them down
fn sign_in_help(url: &str, host: &str) -> String {
    if is_ssh(url) {
        return format!(
            "{host} didn't accept this Mac's SSH key. Add the key to your {host} account, or connect with the repository's HTTPS address instead."
        );
    }
    if host == "github.com" {
        return "This Mac isn't signed in to GitHub. Install GitHub's app for Terminal from cli.github.com, run `gh auth login` and answer yes to signing in to git with it, then try again.".to_string();
    }
    return format!(
        "This Mac isn't signed in to {host}. Sign in once with git in Terminal, or with Git Credential Manager, so the Keychain remembers it, then try again."
    );
}

/// `git@github.com:me/notes.git` and `ssh://…` connect over SSH
pub fn is_ssh(url: &str) -> bool {
    if url.starts_with("ssh://") {
        return true;
    }
    let has_scheme = url.contains("://");
    return !has_scheme && url.contains('@') && url.contains(':');
}

/// The remote's host, such as `github.com`, or "the remote" for a path on this Mac
pub fn host_of(url: &str) -> String {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let rest = rest.split_once('@').map_or(rest, |(_, rest)| rest);
    let host = rest.split([':', '/']).next().unwrap_or("");
    if host.is_empty() || url.starts_with('/') || url.starts_with("file://") || url.starts_with('.')
    {
        return "the remote".to_string();
    }
    return host.to_string();
}

/// Why GitHub can't hold a backup with `files`, the ones over its limit of 100 MB a file
pub fn too_large_message(files: &[String]) -> String {
    let named = match files {
        [] => "some files here are larger".to_string(),
        [one] => format!("{one} is larger"),
        [first, rest @ ..] => format!("{first} and {} more are larger", rest.len()),
    };
    return format!(
        "GitHub takes files up to 100 MB, and {named}, so GitHub can't hold this backup. Back up to a host without this limit, or keep files that large outside the workspace from the start."
    );
}

/// The files GitHub named as too large, from lines such as `remote: error: File big.mov is 120.00 MB; this exceeds …`
fn large_files(stderr: &str) -> Vec<String> {
    return stderr
        .lines()
        .filter_map(|line| {
            let rest = line.split("File ").nth(1)?;
            let (name, _) = rest.split_once(" is ")?;
            return Some(name.trim().to_string());
        })
        .collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_offline_from_a_sign_in_from_a_missing_repository() {
        let url = "https://github.com/me/notes.git";
        assert!(matches!(
            classify("fatal: unable to access 'https://github.com/me/notes.git/': Could not resolve host: github.com", url),
            Failure::Offline(_)
        ));
        assert!(matches!(
            classify("fatal: could not read Username for 'https://github.com': terminal prompts disabled", url),
            Failure::SignIn(message) if message.contains("gh auth login")
        ));
        assert!(matches!(
            classify("remote: Repository not found.\nfatal: repository 'https://github.com/me/notes.git/' not found", url),
            Failure::Failed(message) if message.contains("no repository")
        ));
        assert!(matches!(
            classify("git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.", "git@github.com:me/notes.git"),
            Failure::SignIn(message) if message.contains("SSH key")
        ));
        assert_eq!(
            classify(" ! [rejected]        main -> main (fetch first)", url),
            Failure::Behind
        );
    }

    #[test]
    fn names_files_github_turned_down_as_too_large() {
        let stderr = "remote: error: Trace: 1234\nremote: error: See https://gh.io/lfs for more information.\nremote: error: File Trips/Lisbon/drone.mov is 240.31 MB; this exceeds GitHub's file size limit of 100.00 MB\nremote: error: GH001: Large files detected.";
        let Failure::Failed(message) = classify(stderr, "https://github.com/me/notes.git") else {
            panic!("not a failure");
        };
        assert!(
            message.contains("Trips/Lisbon/drone.mov is larger"),
            "{message}"
        );
    }

    #[test]
    fn reads_the_host_of_each_kind_of_address() {
        assert_eq!(host_of("git@github.com:me/notes.git"), "github.com");
        assert_eq!(host_of("https://gitlab.com/me/notes.git"), "gitlab.com");
        assert_eq!(
            host_of("ssh://git@codeberg.org/me/notes.git"),
            "codeberg.org"
        );
        assert_eq!(host_of("/Users/me/backup.git"), "the remote");
        assert!(is_ssh("git@github.com:me/notes.git"));
        assert!(!is_ssh("https://github.com/me/notes.git"));
    }
}
