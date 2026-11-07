//! Copies of unsaved work, kept beside nothing the person owns, for when the app goes before it can ask. Each running app holds a
//! lock on its own name for as long as it lives, and the system lets go of that however it ends, so a copy whose lock can be
//! taken is one nobody is working on anymore. Several apps at once each keep their own, and each copy is offered once its app is gone.

use super::write_atomically;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, TryLockError};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// What's offered on the next launch
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryOffer {
    pub id: String,
    pub name: String,
    pub path: Option<String>,
    /// Milliseconds since 1970
    pub saved_at: f64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryCopy {
    name: String,
    path: Option<String>,
    saved_at: f64,
    text: String,
}

pub struct RecoveryStore {
    folder: PathBuf,
    id: String,
    /// Held for this app's whole life
    lock: Mutex<Option<File>>,
}

fn is_plain_id(id: &str) -> bool {
    return !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
}

fn now_ms() -> f64 {
    return SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |since| since.as_millis() as f64);
}

impl RecoveryStore {
    pub fn new(folder: PathBuf) -> Self {
        return Self::with_id(folder, format!("{:x}-{:x}", now_ms() as u64, std::process::id()));
    }

    fn with_id(folder: PathBuf, id: String) -> Self {
        return Self { folder, id, lock: Mutex::new(None) };
    }

    fn copy_path(&self, id: &str) -> PathBuf {
        return self.folder.join(format!("{id}.json"));
    }

    fn lock_path(&self, id: &str) -> PathBuf {
        return self.folder.join(format!("{id}.lock"));
    }

    /// Takes this app's lock the first time it has something to keep
    fn hold_lock(&self) -> std::io::Result<()> {
        let mut lock = self.lock.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if lock.is_none() {
            fs::create_dir_all(&self.folder)?;
            let file = File::create(self.lock_path(&self.id))?;
            file.try_lock().map_err(|error| std::io::Error::other(error.to_string()))?;
            *lock = Some(file);
        }
        return Ok(());
    }

    pub fn write(&self, name: String, path: Option<String>, text: String) -> std::io::Result<()> {
        self.hold_lock()?;
        let copy = RecoveryCopy { name, path, saved_at: now_ms(), text };
        return write_atomically(&self.copy_path(&self.id), &serde_json::to_vec(&copy)?);
    }

    /// This app's own copy is no longer needed: its work was saved or discarded
    pub fn clear(&self) {
        let _ = fs::remove_file(self.copy_path(&self.id));
    }

    /// At a clean exit nothing is left but what's still unsaved
    pub fn let_go(&self) {
        let lock = self.lock.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        if lock.is_some() {
            let _ = fs::remove_file(self.lock_path(&self.id));
        }
    }

    /// True when the app that made this copy is gone
    fn is_abandoned(&self, id: &str) -> bool {
        if id == self.id {
            return false;
        }
        let Ok(file) = File::open(self.lock_path(id)) else {
            return true;
        };
        return !matches!(file.try_lock(), Err(TryLockError::WouldBlock));
    }

    fn read_copy(&self, id: &str) -> Option<RecoveryCopy> {
        return fs::read(self.copy_path(id)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
    }

    /// What nobody is working on, newest first. Locks of apps that left nothing behind are tidied away.
    pub fn offers(&self) -> Vec<RecoveryOffer> {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return vec![];
        };
        let mut offers = vec![];
        for entry in entries.flatten() {
            let path = entry.path();
            let (Some(id), Some(extension)) = (path.file_stem().and_then(|id| id.to_str()), path.extension().and_then(|extension| extension.to_str())) else {
                continue;
            };
            if !is_plain_id(id) || !self.is_abandoned(id) {
                continue;
            }
            if extension == "lock" && !self.copy_path(id).exists() {
                let _ = fs::remove_file(&path);
            }
            if extension == "json" {
                if let Some(copy) = self.read_copy(id) {
                    offers.push(RecoveryOffer { id: id.to_string(), name: copy.name, path: copy.path, saved_at: copy.saved_at });
                }
            }
        }
        offers.sort_by(|a, b| b.saved_at.total_cmp(&a.saved_at));
        return offers;
    }

    /// The project text of an abandoned copy, and the file it belongs to
    pub fn read(&self, id: &str) -> Option<(String, Option<String>)> {
        if !is_plain_id(id) || !self.is_abandoned(id) {
            return None;
        }
        return self.read_copy(id).map(|copy| (copy.text, copy.path));
    }

    /// Removes an abandoned copy. Another running app's stays.
    pub fn discard(&self, id: &str) {
        if is_plain_id(id) && self.is_abandoned(id) {
            let _ = fs::remove_file(self.copy_path(id));
            let _ = fs::remove_file(self.lock_path(id));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-recovery-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        return folder;
    }

    fn store(folder: &Path, id: &str) -> RecoveryStore {
        return RecoveryStore::with_id(folder.to_path_buf(), id.to_string());
    }

    #[test]
    fn another_running_apps_copy_is_not_offered_until_it_is_gone() {
        let dir = folder("running");
        let (other, this) = (store(&dir, "other"), store(&dir, "this"));
        other.write("Van".to_string(), Some("/a/van.yadori".to_string()), "{}".to_string()).unwrap();
        assert!(this.offers().is_empty());
        assert!(this.read("other").is_none());
        this.discard("other");
        assert!(dir.join("other.json").exists(), "a running app's copy was removed");

        // The system drops the lock however an app ends
        drop(other);
        let offers = this.offers();
        assert_eq!(offers.len(), 1);
        assert_eq!((offers[0].name.as_str(), offers[0].path.as_deref()), ("Van", Some("/a/van.yadori")));
        assert_eq!(this.read("other").unwrap().0, "{}");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn each_document_left_behind_is_offered_and_goes_once_discarded() {
        let dir = folder("several");
        for (id, name) in [("one", "First"), ("two", "Second")] {
            store(&dir, id).write(name.to_string(), None, "{}".to_string()).unwrap();
        }
        let this = store(&dir, "this");
        assert_eq!(this.offers().len(), 2);
        this.discard("one");
        assert_eq!(this.offers().iter().map(|offer| offer.name.as_str()).collect::<Vec<_>>(), ["Second"]);
        assert!(!dir.join("one.lock").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn its_own_copy_is_never_offered_and_clears_when_saved() {
        let dir = folder("own");
        let this = store(&dir, "this");
        this.write("Van".to_string(), None, "{}".to_string()).unwrap();
        assert!(this.offers().is_empty());
        this.clear();
        assert!(!dir.join("this.json").exists());
        this.let_go();
        assert!(!dir.join("this.lock").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_id_cant_reach_outside_the_folder() {
        let dir = folder("outside");
        fs::create_dir_all(&dir).unwrap();
        let outside = dir.with_extension("json");
        fs::write(&outside, r#"{"name":"x","path":null,"savedAt":0,"text":"secret"}"#).unwrap();
        let this = store(&dir, "this");
        let reach = format!("../{}", dir.file_stem().unwrap().to_string_lossy());
        assert!(this.read(&reach).is_none());
        this.discard(&reach);
        assert!(outside.exists());
        fs::remove_file(outside).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_damaged_copy_is_passed_over_and_kept() {
        let dir = folder("damaged");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("old.json"), "not json").unwrap();
        assert!(store(&dir, "this").offers().is_empty());
        assert!(dir.join("old.json").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
