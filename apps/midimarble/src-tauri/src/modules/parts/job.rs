//! The app's side of a split: one job at a time, the split helper started as a child process, its JSON lines kept for the
//! front end to poll, and Stop ending the process. A recording split before by the same splitter answers from its folder
//! in `audio/parts/` at once.

use super::split::{read_result, RESULT_FILE};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

/// Where a package keeps a recording's parts, one folder per recording by its hash: saved with the project, as its songs
/// are, so reopening it never splits again
pub const PARTS_FOLDER: &str = "audio/parts";
/// The helper's log of each split, which only the next split of that recording replaces; not saved
const LOG_FOLDER: &str = ".cache/parts";

/// Paths the helper needs, resolved by the app
pub struct HelperPaths {
    pub executable: PathBuf,
    pub models: PathBuf,
    pub runtime: PathBuf,
    pub basic_pitch: PathBuf,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct JobStatus {
    /// The latest progress line
    pub progress: Option<String>,
    /// `parts.json` once done
    pub result: Option<String>,
    /// `{"kind", "message"}` once failed
    pub error: Option<String>,
    /// Package-relative folder of the parts
    pub folder: String,
}

struct Job {
    id: String,
    child: Option<Child>,
    status: Arc<Mutex<JobStatus>>,
}

impl Job {
    fn is_running(&self) -> bool {
        let status = self.status.lock().expect("split status lock");
        return status.result.is_none() && status.error.is_none();
    }
}

#[derive(Clone, Default)]
pub struct PartsState {
    job: Arc<Mutex<Option<Job>>>,
}

impl PartsState {
    /// Starts splitting `source` for the package at `package`; returns the job's id
    pub fn start(&self, paths: &HelperPaths, package: &Path, source: &Path) -> Result<String, String> {
        let mut held = self.job.lock().map_err(|error| error.to_string())?;
        if held.as_ref().is_some_and(Job::is_running) {
            return Err("Another recording is being split. Stop it first, or wait until it's done.".to_string());
        }
        if let Some(mut finished) = held.take() {
            reap(&mut finished);
        }
        let source_sha256 = super::model::sha256_file(source).map_err(|error| format!("{} couldn't be read: {}", file_name(source), error))?;
        let folder = format!("{}/{}", PARTS_FOLDER, &source_sha256[..16]);
        let out_dir = package.join(&folder);
        let id = format!("split-{}-{}", &source_sha256[..8], std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0));
        let status = Arc::new(Mutex::new(JobStatus { folder: folder.clone(), ..Default::default() }));
        if let Some(result) = read_result(&out_dir, &source_sha256) {
            status.lock().expect("split status lock").result = serde_json::to_string(&result).ok();
            *held = Some(Job { id: id.clone(), child: None, status });
            return Ok(id);
        }
        std::fs::create_dir_all(&out_dir).map_err(|error| error.to_string())?;
        let logs = package.join(LOG_FOLDER);
        std::fs::create_dir_all(&logs).map_err(|error| error.to_string())?;
        let log = std::fs::File::create(logs.join(format!("{}.log", &source_sha256[..16]))).map_err(|error| error.to_string())?;
        let mut child = Command::new(&paths.executable)
            .arg("split")
            .arg("--input")
            .arg(source)
            .arg("--out")
            .arg(&out_dir)
            .arg("--models")
            .arg(&paths.models)
            .arg("--runtime")
            .arg(&paths.runtime)
            .arg("--basic-pitch")
            .arg(&paths.basic_pitch)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::from(log))
            .spawn()
            .map_err(|error| format!("The splitter couldn't start: {}", error))?;
        let stdout = child.stdout.take().ok_or("The splitter couldn't start: no output")?;
        let reading = status.clone();
        std::thread::spawn(move || follow(stdout, &out_dir, &reading));
        *held = Some(Job { id: id.clone(), child: Some(child), status });
        return Ok(id);
    }

    pub fn poll(&self, id: &str) -> Result<JobStatus, String> {
        let mut held = self.job.lock().map_err(|error| error.to_string())?;
        let job = held.as_mut().filter(|job| job.id == id).ok_or("That split is no longer running")?;
        let status = job.status.lock().map_err(|error| error.to_string())?.clone();
        if status.result.is_some() || status.error.is_some() {
            reap(job);
        }
        return Ok(status);
    }

    /// Ends the helper; what it wrote stays until the next split of the same recording replaces it
    pub fn stop(&self, id: &str) -> Result<(), String> {
        let mut held = self.job.lock().map_err(|error| error.to_string())?;
        let Some(job) = held.as_mut().filter(|job| job.id == id) else {
            return Ok(());
        };
        {
            let mut status = job.status.lock().map_err(|error| error.to_string())?;
            if status.result.is_none() && status.error.is_none() {
                status.error = Some(serde_json::json!({ "kind": "stopped", "message": "Stopped" }).to_string());
            }
        }
        if let Some(child) = job.child.as_mut() {
            let _ = child.kill();
        }
        reap(job);
        return Ok(());
    }
}

/// Waits for an ended helper so it leaves no zombie
fn reap(job: &mut Job) {
    if let Some(mut child) = job.child.take() {
        if child.try_wait().ok().flatten().is_none() {
            let _ = child.kill();
        }
        let _ = child.wait();
    }
}

/// Reads the helper's lines until it ends
fn follow(stdout: std::process::ChildStdout, out_dir: &Path, status: &Mutex<JobStatus>) {
    for line in BufReader::new(stdout).lines() {
        let Ok(line) = line else { break };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
        let mut status = status.lock().expect("split status lock");
        if status.error.is_some() {
            // Stopped
            return;
        }
        match value.get("phase").and_then(|phase| phase.as_str()) {
            Some("done") => {
                status.result = std::fs::read_to_string(out_dir.join(RESULT_FILE)).ok();
                if status.result.is_none() {
                    status.error = Some(error_json("split", "The parts couldn't be kept in the project"));
                }
                return;
            }
            Some("error") => {
                status.error = Some(line);
                return;
            }
            _ => status.progress = Some(line),
        }
    }
    let mut status = status.lock().expect("split status lock");
    if status.result.is_none() && status.error.is_none() {
        status.error = Some(error_json("split", "The splitter stopped before it was done"));
    }
}

fn error_json(kind: &str, message: &str) -> String {
    return serde_json::json!({ "kind": kind, "message": message }).to_string();
}

fn file_name(path: &Path) -> String {
    return path.file_name().map_or_else(|| path.display().to_string(), |name| name.to_string_lossy().into_owned());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("mm-parts-job-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    /// A helper stand-in: a shell script that prints what the real one would. Each gets its own file, so writing the next
    /// one never changes a script a running helper hasn't read yet.
    fn fake_helper(folder: &Path, lines: &str) -> HelperPaths {
        static NEXT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let number = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let script = folder.join(format!("helper-{}.sh", number));
        std::fs::write(&script, format!("#!/bin/sh\n{}\n", lines)).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&script).status().unwrap();
        return HelperPaths { executable: script, models: folder.join("models"), runtime: folder.join("ort.dylib"), basic_pitch: folder.join("bp.onnx") };
    }

    fn wait_until_done(state: &PartsState, id: &str) -> JobStatus {
        for _ in 0..200 {
            let status = state.poll(id).unwrap();
            if status.result.is_some() || status.error.is_some() {
                return status;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        panic!("the helper didn't finish");
    }

    #[test]
    fn progress_then_an_error_comes_through() {
        let folder = folder("error");
        let source = folder.join("take.wav");
        std::fs::write(&source, b"take").unwrap();
        let paths = fake_helper(&folder, r#"echo '{"phase":"split","done":1,"total":3}'; echo '{"phase":"error","kind":"download","message":"offline"}'"#);
        let state = PartsState::default();
        let id = state.start(&paths, &folder, &source).unwrap();
        let status = wait_until_done(&state, &id);
        assert!(status.error.unwrap().contains("offline"));
        assert!(status.folder.starts_with("audio/parts/"));
        assert!(folder.join(".cache/parts").read_dir().unwrap().any(|entry| entry.unwrap().file_name().to_string_lossy().ends_with(".log")));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_helper_that_ends_without_a_word_is_an_error_and_stop_ends_one_that_runs() {
        let folder = folder("stop");
        let source = folder.join("take.wav");
        std::fs::write(&source, b"take").unwrap();
        let state = PartsState::default();
        let quiet = state.start(&fake_helper(&folder, "exit 0"), &folder, &source).unwrap();
        assert!(wait_until_done(&state, &quiet).error.unwrap().contains("stopped before"));
        let slow = state.start(&fake_helper(&folder, "sleep 30"), &folder, &source).unwrap();
        // One split at a time
        assert!(state.start(&fake_helper(&folder, "exit 0"), &folder, &source).is_err());
        let started = std::time::Instant::now();
        state.stop(&slow).unwrap();
        assert!(started.elapsed().as_secs() < 5);
        assert!(state.poll(&slow).unwrap().error.unwrap().contains("stopped"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
