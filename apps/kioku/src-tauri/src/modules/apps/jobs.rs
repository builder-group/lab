//! Apps' jobs: functions an app runs without a page, while Kioku is open, on a schedule, after a database it works
//! with changed, or when the person or an agent runs it (`jobs:` in the manifest, SPEC section 12).
//!
//! Rust holds the rules and the window runs the code, in a hidden frame under the same sandbox, API and checks as a
//! block's, since the window is where an app's code runs:
//!
//! - **When.** `due` names the jobs to run now: a scheduled job whose last run is a schedule's length ago or that
//!   never ran, so one missed while Kioku was closed runs once when the workspace opens, and a job an agent asked
//!   for. `for_change` names the jobs a change of their database runs, leaving out a file as the app's own run last
//!   wrote it. Times are the window's clock, which runs the jobs.
//! - **Ready.** A job runs only while its app is allowed and on, and the job is set up: each of its databases
//!   connected on the app's page, its required settings set and the app's required secrets given.
//! - **A run** is started and finished here: `start` hands the window what the frame needs and holds the run's limits,
//!   [`RUN_SECONDS`], [`RUN_FETCHES`] and [`RUN_WRITES`], its rows' writes go through `pages::app_writes`, credited to the app as
//!   every app's are, and `finish` keeps how it went. A job failing [`FAILURES_TO_STOP`] times in a row turns off and
//!   says so.
//!
//! What a job keeps between runs, its setup and its runs live in the app's state on this device, see `device`.

use super::approvals::ApprovalState;
use super::device::{self, JobRecord, LastRun};
use super::AppInfo;
use crate::common::KiokuError;
use kioku_format::apps::{
    schedule_words, setting_values, AppJob, AppSetting, AppSettingKind, Manifest,
};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

/// The longest a run may take
pub const RUN_SECONDS: u64 = 30;
/// The most requests a run may make
pub const RUN_FETCHES: u32 = 50;
/// The most rows a run may change or add
pub const RUN_WRITES: u32 = 1000;
/// How many runs in a row may fail before the job turns off
pub const FAILURES_TO_STOP: u32 = 3;

/// A job of an app as this device sees it, for the app's page
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct JobInfo {
    pub name: String,
    pub label: String,
    pub description: Option<String>,
    /// When it runs, as its permission line says it, "Runs every hour while Kioku is open"
    pub when: String,
    /// Whether the person or an agent may run it now
    pub manual: bool,
    pub state: JobState,
    /// What it waits for while it needs setting up: the labels of its databases, settings and the app's secrets
    pub missing: Vec<String>,
    /// Its databases by the manifest's key, with the folder each is connected to here
    pub databases: Vec<JobDatabase>,
    /// Its settings' values, each default where it has none
    #[specta(type = specta_typescript::Unknown)]
    pub settings: Value,
    pub last: Option<LastRun>,
    /// Whether a run is going now
    pub running: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum JobState {
    /// It runs when its triggers say
    Ready,
    /// It waits for a database, a setting or a secret
    NeedsSetup,
    /// The person turned it off
    Off,
    /// It failed `FAILURES_TO_STOP` times in a row and turned off
    Stopped,
}

/// A database a job works with
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct JobDatabase {
    pub key: String,
    /// The shape's label, "Reading list"
    pub label: String,
    /// The folder it is connected to on this device
    pub folder: Option<String>,
    /// Whether it is the app's shared database, set on the app's page rather than for the job
    pub is_shared: bool,
}

/// A job to run now, and what ran it
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DueJob {
    pub app: String,
    pub job: String,
    pub trigger: String,
}

/// What the window needs to run a job: the run's id, which its calls name, the frame's address, its databases and
/// settings
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct JobRun {
    pub run: String,
    pub app: String,
    pub job: String,
    pub label: String,
    pub url: String,
    pub trigger: String,
    /// The connected databases, by key, in the manifest's order
    pub databases: Vec<JobDatabase>,
    #[specta(type = specta_typescript::Unknown)]
    pub settings: Value,
    /// How long it may take, in seconds
    pub seconds: u32,
}

/// A run going now
#[derive(Debug, Clone)]
struct Running {
    root: PathBuf,
    app: String,
    job: String,
    started: Instant,
    trigger: String,
    fetches: u32,
    writes: u32,
}

static RUNS: LazyLock<Mutex<HashMap<String, Running>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn runs() -> std::sync::MutexGuard<'static, HashMap<String, Running>> {
    return RUNS.lock().unwrap_or_else(|e| e.into_inner());
}

fn is_running(root: &Path, app: &str, job: &str) -> bool {
    return runs()
        .values()
        .any(|r| r.root == root && r.app == app && r.job == job);
}

/// The app's jobs as this device sees them
pub fn infos(
    root: &Path,
    manifest: Option<&Manifest>,
    id: &str,
    _approval: ApprovalState,
) -> Vec<JobInfo> {
    let Some(manifest) = manifest else {
        return Vec::new();
    };
    if manifest.jobs.is_empty() {
        return Vec::new();
    }
    let state = device::read(root, id);
    let shared = super::shared_settings(root, manifest, &state);
    return manifest
        .jobs
        .iter()
        .map(|job| {
            let record = state.jobs.get(&job.name).cloned().unwrap_or_default();
            info(root, manifest, job, &record, &shared, id)
        })
        .collect();
}

/// The labels of the app's required secrets without a value
pub fn missing_secrets(manifest: &Manifest, secrets: &BTreeMap<String, String>) -> Vec<String> {
    return manifest
        .secrets
        .iter()
        .filter(|s| s.required && secrets.get(&s.name).is_none_or(|v| v.trim().is_empty()))
        .map(|s| s.label.clone())
        .collect();
}

fn info(
    root: &Path,
    manifest: &Manifest,
    job: &AppJob,
    record: &JobRecord,
    shared: &(Value, Vec<String>),
    id: &str,
) -> JobInfo {
    let (shared_values, shared_missing) = shared;
    let is_shared = |key: &str| {
        manifest
            .settings
            .iter()
            .any(|s| s.kind == AppSettingKind::Database && s.key == key)
    };
    let databases: Vec<JobDatabase> = job
        .databases
        .iter()
        .map(|key| JobDatabase {
            key: key.clone(),
            label: manifest
                .databases
                .iter()
                .find(|shape| &shape.key == key)
                .map_or_else(|| key.clone(), |shape| shape.label.clone()),
            // The app's shared database is set on its page, the job's own here
            folder: if is_shared(key) {
                shared_values
                    .get(key)
                    .and_then(Value::as_str)
                    .map(str::to_string)
            } else {
                record
                    .databases
                    .get(key)
                    .filter(|folder| root.join(folder).join("database.yaml").is_file())
                    .cloned()
            },
            is_shared: is_shared(key),
        })
        .collect();
    let (own, unset) = settings_of(job, record, &databases);
    // The job reads the app's shared settings and its own as one, its own over them
    let mut settings = shared_values.as_object().cloned().unwrap_or_default();
    settings.retain(|key, _| !is_shared(key));
    for (key, value) in own.as_object().cloned().unwrap_or_default() {
        settings.insert(key, value);
    }
    let settings = Value::Object(settings);
    let mut missing: Vec<String> = databases
        .iter()
        .filter(|d| d.folder.is_none() && !d.is_shared)
        .map(|d| d.label.clone())
        .collect();
    missing.extend(unset.iter().filter_map(|key| {
        job.settings
            .iter()
            .find(|s| &s.key == key)
            .map(|s| s.label.clone())
    }));
    missing.extend(shared_missing.iter().cloned());
    let state = if record.off && record.failures >= FAILURES_TO_STOP {
        JobState::Stopped
    } else if record.off {
        JobState::Off
    } else if !missing.is_empty() {
        JobState::NeedsSetup
    } else {
        JobState::Ready
    };
    return JobInfo {
        name: job.name.clone(),
        label: job.label.clone(),
        description: job.description.clone(),
        when: when(manifest, job),
        manual: job.manual,
        state,
        missing,
        databases,
        settings,
        last: record.last.clone(),
        running: is_running(root, id, &job.name),
    };
}

/// When a job runs, as a person reads it: "Runs every hour while Kioku is open, when Tasks changes and when you run it"
pub fn when(manifest: &Manifest, job: &AppJob) -> String {
    let mut parts = Vec::new();
    if let Some(minutes) = job.schedule {
        parts.push(format!("{} while Kioku is open", schedule_words(minutes)));
    }
    if let Some(key) = &job.change {
        let label = manifest
            .databases
            .iter()
            .find(|shape| &shape.key == key)
            .map_or(key.as_str(), |shape| shape.label.as_str());
        parts.push(format!("when {label} changes"));
    }
    if job.manual {
        parts.push("when you run it".to_string());
    }
    let joined = match parts.len() {
        0 => String::new(),
        1 => parts[0].clone(),
        _ => {
            let last = parts.pop().unwrap_or_default();
            format!("{} and {last}", parts.join(", "))
        }
    };
    return format!("Runs {joined}");
}

/// The job's settings with their defaults, and the keys of the required ones without a value
fn settings_of(
    job: &AppJob,
    record: &JobRecord,
    databases: &[JobDatabase],
) -> (Value, Vec<String>) {
    let connected: BTreeMap<String, String> = databases
        .iter()
        .filter_map(|d| Some((d.key.clone(), d.folder.clone()?)))
        .collect();
    // A property setting holds a name the window picked from its database; the database module, after this one,
    // checks names, and a run's write names a property that is gone with its own error
    let has = |_: &AppSetting, name: &str| !name.is_empty() && !connected.is_empty();
    return setting_values(&job.settings, &Value::Object(record.settings.clone()), &has);
}

/// The files an app last wrote, by path, with a hash of their bytes then
type OwnFiles = HashMap<String, String>;

/// Each app's own writes, by workspace and app
static OWN: LazyLock<Mutex<HashMap<(PathBuf, String), OwnFiles>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Keeps that the app `id` wrote the file `path` as it is now, which a change of its database then doesn't run its jobs
/// for
pub fn wrote(root: &Path, id: &str, path: &str) {
    if let Some(hash) = bytes_hash(root, path) {
        OWN.lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry((root.to_path_buf(), id.to_string()))
            .or_default()
            .insert(path.to_string(), hash);
    }
}

/// Whether the file `path` is as the app `id` last wrote it
fn is_own(root: &Path, id: &str, path: &str) -> bool {
    let own = OWN.lock().unwrap_or_else(|e| e.into_inner());
    let known = own
        .get(&(root.to_path_buf(), id.to_string()))
        .and_then(|files| files.get(path));
    return known.is_some() && known == bytes_hash(root, path).as_ref();
}

fn bytes_hash(root: &Path, path: &str) -> Option<String> {
    let bytes = std::fs::read(root.join(path)).ok()?;
    return Some(sha1_smol::Sha1::from(bytes).digest().to_string());
}

/// Whether the app may run on this device: allowed as it is and on, without problems
pub fn may_run(app: &AppInfo) -> bool {
    return app.approval.state == ApprovalState::Allowed && app.problems.is_empty();
}

/// The jobs to run at `now`, milliseconds since 1970 by the window's clock: those an agent asked for, and scheduled
/// ones a schedule's length after their last run or that never ran
pub fn due(root: &Path, now: i64) -> Vec<DueJob> {
    let mut out = Vec::new();
    for app in super::list(root) {
        if !may_run(&app) {
            continue;
        }
        let Some(manifest) = &app.manifest else {
            continue;
        };
        let state = device::read(root, &app.id);
        for job in &app.jobs {
            if job.state != JobState::Ready || job.running {
                continue;
            }
            let record = state.jobs.get(&job.name);
            let declared = manifest.jobs.iter().find(|j| j.name == job.name);
            if record.is_some_and(|r| r.requested.is_some()) {
                out.push(DueJob {
                    app: app.id.clone(),
                    job: job.name.clone(),
                    trigger: "agent".into(),
                });
                continue;
            }
            let Some(minutes) = declared.and_then(|j| j.schedule) else {
                continue;
            };
            let last = job.last.as_ref().map(|l| l.at);
            let is_due = last.is_none_or(|at| now - at >= i64::from(minutes) * 60_000);
            if is_due {
                out.push(DueJob {
                    app: app.id.clone(),
                    job: job.name.clone(),
                    trigger: "schedule".into(),
                });
            }
        }
    }
    return out;
}

/// The jobs a change of `paths`, workspace-relative, runs: each ready job whose `change` database holds one of them,
/// unless the job's app's own run wrote it as it is now
pub fn for_change(root: &Path, paths: &[String]) -> Vec<DueJob> {
    let mut out = Vec::new();
    for app in super::list(root) {
        if !may_run(&app) {
            continue;
        }
        let Some(manifest) = &app.manifest else {
            continue;
        };
        for job in &app.jobs {
            let Some(key) = manifest
                .jobs
                .iter()
                .find(|j| j.name == job.name)
                .and_then(|j| j.change.clone())
            else {
                continue;
            };
            if job.state != JobState::Ready {
                continue;
            }
            let Some(folder) = job
                .databases
                .iter()
                .find(|d| d.key == key)
                .and_then(|d| d.folder.clone())
            else {
                continue;
            };
            let touched = paths.iter().any(|path| {
                let inside = path
                    .strip_prefix(&folder)
                    .and_then(|rest| rest.strip_prefix('/'))
                    .is_some_and(|rest| !rest.contains('/') && rest.ends_with(".md"));
                inside && !is_own(root, &app.id, path)
            });
            if touched {
                out.push(DueJob {
                    app: app.id.clone(),
                    job: job.name.clone(),
                    trigger: "change".into(),
                });
            }
        }
    }
    return out;
}

fn app(root: &Path, id: &str) -> Result<AppInfo, KiokuError> {
    return super::info(root, id).ok_or_else(|| {
        KiokuError::not_found(format!("The workspace has no app {id} in .kioku/apps/"))
    });
}

/// Starts a run of the app's job, refused while the app may not run, the job isn't ready or is running already
pub fn start(root: &Path, id: &str, name: &str, trigger: &str) -> Result<JobRun, KiokuError> {
    let info = app(root, id)?;
    if !may_run(&info) {
        return Err(KiokuError::invalid(format!(
            "{} isn't allowed and on on this device, so its jobs don't run",
            info.name
        )));
    }
    let manifest = info.manifest.clone().unwrap_or_default();
    let declared = manifest
        .jobs
        .iter()
        .find(|j| j.name == name)
        .ok_or_else(|| KiokuError::not_found(format!("{} has no job {name}", info.name)))?;
    let job = info
        .jobs
        .iter()
        .find(|j| j.name == name)
        .ok_or_else(|| KiokuError::not_found(format!("{} has no job {name}", info.name)))?;
    match job.state {
        JobState::Ready => {}
        JobState::NeedsSetup => {
            return Err(KiokuError::invalid(format!(
                "{} needs setting up first: {}",
                job.label,
                job.missing.join(", ")
            )))
        }
        JobState::Off | JobState::Stopped => {
            return Err(KiokuError::invalid(format!("{} is turned off", job.label)))
        }
    }
    if (trigger == "manual" || trigger == "agent") && !declared.manual {
        return Err(KiokuError::invalid(format!(
            "{} runs only {}",
            job.label,
            job.when.trim_start_matches("Runs ")
        )));
    }
    let url = super::serve::frame_url(
        root,
        id,
        &format!("{}/{}", super::serve::JOB_PATH, declared.entry),
    )
    .ok_or_else(|| {
        KiokuError::invalid("Kioku's local server for apps isn't running, so jobs can't run")
    })?;
    let run = {
        let mut runs = runs();
        if runs
            .values()
            .any(|r| r.root == root && r.app == id && r.job == name)
        {
            return Err(KiokuError::invalid(format!(
                "{} is running already",
                job.label
            )));
        }
        let run = format!(
            "{:x}",
            sha1_smol::Sha1::from(format!("{id}{name}{:?}{}", Instant::now(), runs.len()))
                .digest()
                .bytes()
                .iter()
                .take(8)
                .fold(0u64, |acc, b| (acc << 8) | u64::from(*b))
        );
        runs.insert(
            run.clone(),
            Running {
                root: root.to_path_buf(),
                app: id.to_string(),
                job: name.to_string(),
                started: Instant::now(),
                trigger: trigger.to_string(),
                fetches: 0,
                writes: 0,
            },
        );
        run
    };
    // An agent's request is taken by this run
    let _ = device::change(root, id, |state| {
        if let Some(record) = state.jobs.get_mut(name) {
            record.requested = None;
        }
    });
    super::changed(root);
    return Ok(JobRun {
        run,
        app: id.to_string(),
        job: name.to_string(),
        label: job.label.clone(),
        url,
        trigger: trigger.to_string(),
        databases: job.databases.clone(),
        settings: job.settings.clone(),
        seconds: RUN_SECONDS as u32,
    });
}

/// Ends a run: keeps when it started, at `now` by the window's clock, how it went and what it wrote, and turns the
/// job off after `FAILURES_TO_STOP` failures in a row. `error` is why it failed, `None` when it went well, with
/// `message`, what the job said it did.
pub fn finish(
    root: &Path,
    run: &str,
    started_at: i64,
    error: Option<String>,
    message: Option<String>,
) -> Result<(), KiokuError> {
    let Some(running) = runs().remove(run) else {
        return Err(KiokuError::not_found("That run isn't going"));
    };
    let late = running.started.elapsed() > Duration::from_secs(RUN_SECONDS + 5);
    let error = error.or_else(|| {
        late.then(|| format!("It took longer than {RUN_SECONDS} seconds and was stopped."))
    });
    let writes = running.writes;
    device::change(root, &running.app, |state| {
        let record = state.jobs.entry(running.job.clone()).or_default();
        let ok = error.is_none();
        record.failures = if ok { 0 } else { record.failures + 1 };
        let stopped = record.failures >= FAILURES_TO_STOP;
        if stopped {
            record.off = true;
        }
        let said = match &error {
            Some(error) if stopped => {
                format!("{error} It failed {FAILURES_TO_STOP} times in a row, so it is turned off.")
            }
            Some(error) => error.clone(),
            None => message
                .clone()
                .filter(|m| !m.trim().is_empty())
                .unwrap_or_else(|| done_words(writes)),
        };
        record.last = Some(LastRun {
            at: started_at,
            trigger: running.trigger.clone(),
            ok,
            message: said.chars().take(300).collect(),
            writes,
        });
    })?;
    super::changed(root);
    return Ok(());
}

fn done_words(writes: u32) -> String {
    return match writes {
        0 => "Nothing to change.".to_string(),
        1 => "Changed 1 row.".to_string(),
        n => format!("Changed {n} rows."),
    };
}

/// Counts a request of the run `run` of the app `id`, refused past the run's limits; `Ok(false)` for no run going
pub fn count_fetch(id: &str, run: &str) -> Result<(), KiokuError> {
    let mut runs = runs();
    let running = runs
        .get_mut(run)
        .filter(|r| r.app == id)
        .ok_or_else(|| KiokuError::invalid("That job's run has ended"))?;
    check_time(running)?;
    if running.fetches >= RUN_FETCHES {
        return Err(KiokuError::invalid(format!(
            "A job's run makes at most {RUN_FETCHES} requests. Fetch less in one run, and keep the rest for the next."
        )));
    }
    running.fetches += 1;
    return Ok(());
}

/// The app and job of the run `run` of the workspace at `root` before a row's write, refused past its limits
pub fn before_write(root: &Path, run: &str) -> Result<(String, String), KiokuError> {
    let runs = runs();
    let running = runs
        .get(run)
        .filter(|r| r.root == root)
        .ok_or_else(|| KiokuError::invalid("That job's run has ended"))?;
    check_time(running)?;
    if running.writes >= RUN_WRITES {
        return Err(KiokuError::invalid(format!(
            "A job's run changes at most {RUN_WRITES} rows. Keep the rest for its next run."
        )));
    }
    return Ok((running.app.clone(), running.job.clone()));
}

/// Counts a row's write of the run `run`
pub fn count_write(run: &str) {
    if let Some(running) = runs().get_mut(run) {
        running.writes += 1;
    }
}

fn check_time(running: &Running) -> Result<(), KiokuError> {
    if running.started.elapsed() > Duration::from_secs(RUN_SECONDS) {
        return Err(KiokuError::invalid(format!(
            "A job's run takes at most {RUN_SECONDS} seconds, and this one is over."
        )));
    }
    return Ok(());
}

/// Sets up a job on this device: connects its database `key` to `folder`, or sets its settings' `values`
pub fn set_up(
    root: &Path,
    id: &str,
    name: &str,
    database: Option<(String, String)>,
    settings: Option<Map<String, Value>>,
) -> Result<(), KiokuError> {
    let info = app(root, id)?;
    let manifest = info.manifest.unwrap_or_default();
    let job = manifest
        .jobs
        .iter()
        .find(|j| j.name == name)
        .ok_or_else(|| KiokuError::not_found(format!("{} has no job {name}", info.name)))?;
    if let Some((key, _)) = &database {
        if !job.databases.contains(key) {
            return Err(KiokuError::invalid(format!(
                "{} works with no database {key}",
                job.label
            )));
        }
    }
    device::change(root, id, |state| {
        let record = state.jobs.entry(name.to_string()).or_default();
        if let Some((key, folder)) = &database {
            record
                .databases
                .insert(key.clone(), folder.trim_matches('/').to_string());
        }
        if let Some(values) = settings {
            record.settings = values;
        }
    })?;
    if let Some((_, folder)) = database {
        super::approvals::connect(root, id, &folder)?;
    }
    super::changed(root);
    return Ok(());
}

/// Turns a job off on this device, or on again, which also forgets its failures
pub fn set_on(root: &Path, id: &str, name: &str, on: bool) -> Result<(), KiokuError> {
    device::change(root, id, |state| {
        let record = state.jobs.entry(name.to_string()).or_default();
        record.off = !on;
        if on {
            record.failures = 0;
        }
    })?;
    super::changed(root);
    return Ok(());
}

/// Asks for a run of the job, as an agent does: the window runs it at its next look for due jobs, within a minute
/// while Kioku is open
pub fn request(root: &Path, id: &str, name: &str, now: i64) -> Result<JobInfo, String> {
    let info = super::info(root, id).ok_or_else(|| format!("The workspace has no app {id}"))?;
    let job = info
        .jobs
        .iter()
        .find(|j| j.name == name)
        .cloned()
        .ok_or_else(|| {
            format!(
                "{} has no job {name}; it has {}",
                info.name,
                info.jobs
                    .iter()
                    .map(|j| j.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        })?;
    if !job.manual {
        return Err(format!(
            "{} {}; it has no `manual: true`, so it can't be run on request",
            job.label,
            job.when.to_lowercase()
        ));
    }
    if !may_run(&info) {
        return Err(format!(
            "{} waits for the person's OK on this device, so it doesn't run",
            info.name
        ));
    }
    if job.state != JobState::Ready {
        return Err(match job.state {
            JobState::NeedsSetup => format!(
                "{} needs setting up on the app's page first: {}",
                job.label,
                job.missing.join(", ")
            ),
            _ => format!("{} is turned off on this device", job.label),
        });
    }
    device::change(root, id, |state| {
        state.jobs.entry(name.to_string()).or_default().requested = Some(now);
    })?;
    return Ok(job);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::pages::app_writes::{write, RowWrite, Target};
    use crate::modules::testing::opened;
    use serde_json::json;
    use std::fs;

    pub(crate) const FEEDS: &str = "id: example.feeds\nname: Feeds\nversion: 1.0.0\ndescription: Feeds.\napi: 1\ndatabases:\n  reading:\n    label: Reading list\n    properties:\n      Link: url\njobs:\n  - name: sync\n    label: Fetch feeds\n    entry: sync.js\n    database: reading\n    schedule: 1h\n    manual: true\n  - name: tidy\n    label: Tidy\n    entry: sync.js\n    change: reading\npermissions:\n  - database: reading\n    can: [read, update, create]\n    reason: Adds posts.\n";

    fn feeds(root: &Path) {
        let folder = root.join(".kioku/apps/example.feeds");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("app.yaml"), FEEDS).unwrap();
        fs::write(folder.join("sync.js"), "export default async () => {};").unwrap();
        fs::create_dir_all(root.join("Reading")).unwrap();
        fs::write(
            root.join("Reading/database.yaml"),
            "properties:\n  - name: Link\n    type: url\n",
        )
        .unwrap();
        let info = super::super::info(root, "example.feeds").unwrap();
        super::super::approvals::allow(
            root,
            "example.feeds",
            &info.hash,
            info.manifest.as_ref().unwrap(),
            &[],
        )
        .unwrap();
    }

    fn started(root: &Path, job: &str) -> String {
        // The loopback server's origin, as the app sets it once its server listens
        super::super::serve::listening("http://127.0.0.1:1");
        return start(root, "example.feeds", job, "manual")
            .map(|r| r.run)
            .unwrap();
    }

    #[test]
    fn runs_a_job_once_set_up_and_when_its_schedule_or_an_agent_says() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        opened(root);
        feeds(root);
        let job = |name: &str| {
            super::super::info(root, "example.feeds")
                .unwrap()
                .jobs
                .into_iter()
                .find(|j| j.name == name)
                .unwrap()
        };
        assert_eq!(job("sync").state, JobState::NeedsSetup);
        assert_eq!(job("sync").missing, ["Reading list"]);
        assert_eq!(
            job("sync").when,
            "Runs every hour while Kioku is open and when you run it"
        );
        assert!(due(root, 0).is_empty());
        set_up(
            root,
            "example.feeds",
            "sync",
            Some(("reading".into(), "Reading".into())),
            None,
        )
        .unwrap();
        set_up(
            root,
            "example.feeds",
            "tidy",
            Some(("reading".into(), "Reading".into())),
            None,
        )
        .unwrap();
        assert_eq!(job("sync").state, JobState::Ready);
        // Never ran: it runs now
        assert_eq!(due(root, 1_000).len(), 1);

        let run = started(root, "sync");
        assert!(job("sync").running);
        assert!(due(root, 1_000).is_empty(), "a running job isn't due");
        finish(root, &run, 1_000, None, None).unwrap();
        // Not before an hour, then once however long Kioku was closed
        assert!(due(root, 1_000 + 59 * 60_000).is_empty());
        assert_eq!(due(root, 1_000 + 5 * 60 * 60_000)[0].trigger, "schedule");

        // An agent's request runs it at the next look
        request(root, "example.feeds", "sync", 2_000).unwrap();
        assert_eq!(due(root, 2_000)[0].trigger, "agent");
        let refused = request(root, "example.feeds", "tidy", 2_000).unwrap_err();
        assert!(refused.contains("manual"), "{refused}");
    }

    #[test]
    fn credits_a_runs_writes_to_the_app_upserts_by_key_and_ignores_its_own_writes_for_change() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        opened(root);
        feeds(root);
        set_up(
            root,
            "example.feeds",
            "sync",
            Some(("reading".into(), "Reading".into())),
            None,
        )
        .unwrap();
        set_up(
            root,
            "example.feeds",
            "tidy",
            Some(("reading".into(), "Reading".into())),
            None,
        )
        .unwrap();
        let run = started(root, "sync");
        let upsert = |link: &str, title: &str| {
            write(
                root,
                "example.feeds",
                Some(&run),
                &Target::default(),
                RowWrite::Upsert {
                    key: "Link".into(),
                    values: json!({ "Link": link }),
                    title: Some(title.into()),
                },
            )
            .unwrap()
        };
        let first = upsert("https://example.com/a", "A");
        assert!(first.created);
        let again = upsert("https://example.com/a", "A");
        assert_eq!(
            (again.id.as_str(), again.created),
            (first.id.as_str(), false)
        );
        assert!(upsert("https://example.com/b", "B").created);
        assert_eq!(
            crate::modules::testing::credits_of(&root.to_string_lossy(), &first.id),
            Some(vec!["Feeds".to_string()])
        );
        // Its own writes don't run its change job; the person's edit of the row does
        assert!(for_change(root, std::slice::from_ref(&first.id)).is_empty());
        fs::write(
            root.join(&first.id),
            "---\ntitle: A\nLink: https://example.com/c\n---\n",
        )
        .unwrap();
        assert_eq!(
            for_change(root, std::slice::from_ref(&first.id))[0].job,
            "tidy"
        );
        finish(root, &run, 0, None, None).unwrap();
        let last = super::super::info(root, "example.feeds").unwrap().jobs[0]
            .last
            .clone()
            .unwrap();
        assert_eq!((last.ok, last.writes), (true, 3));
        // A write after the run ended is refused
        let after = RowWrite::Create {
            values: json!({}),
            title: None,
        };
        assert!(write(root, "example.feeds", Some(&run), &Target::default(), after).is_err());
    }

    #[test]
    fn turns_a_job_off_after_three_failures_in_a_row_and_keeps_to_its_limits() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        opened(root);
        feeds(root);
        set_up(
            root,
            "example.feeds",
            "sync",
            Some(("reading".into(), "Reading".into())),
            None,
        )
        .unwrap();
        for n in 1..=FAILURES_TO_STOP {
            let run = started(root, "sync");
            if n == 1 {
                for _ in 0..RUN_FETCHES {
                    count_fetch("example.feeds", &run).unwrap();
                }
                assert!(count_fetch("example.feeds", &run).is_err());
                assert!(count_fetch("example.other", &run).is_err());
            }
            finish(root, &run, 0, Some("The feed didn't answer.".into()), None).unwrap();
        }
        let job = super::super::info(root, "example.feeds").unwrap().jobs[0].clone();
        assert_eq!(job.state, JobState::Stopped);
        assert!(job.last.unwrap().message.contains("turned off"));
        assert!(start(root, "example.feeds", "sync", "manual").is_err());
        set_on(root, "example.feeds", "sync", true).unwrap();
        assert_eq!(
            super::super::info(root, "example.feeds").unwrap().jobs[0].state,
            JobState::Ready
        );
    }
}
