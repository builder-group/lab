//! Backing a workspace up to a git remote and syncing it between devices: connecting the remote (`remote::check`),
//! fetching, merging the other device's versions in (`merge`, with `kioku_format::yaml_merge` for frontmatter and
//! `database.yaml`), pushing, and the conflicts the person chooses on. Credentials are the person's own git setup;
//! what a failure means for them is `failure`. See `docs/versions-and-sync.md#sync`.

pub mod commands;
pub mod failure;
pub mod merge;
pub mod remote;
pub mod repair;
pub mod sizes;
#[cfg(test)]
mod tests;
