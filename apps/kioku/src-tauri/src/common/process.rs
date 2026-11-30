//! Waiting for a program Kioku starts, such as git or Claude Code, with a deadline. Its output is read while it
//! runs, so a program that writes more than a pipe holds never blocks on a full pipe while Kioku waits for it.

use std::io::Read;
use std::process::{Child, Output};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

pub enum WaitError {
    TimedOut,
    Io(String),
}

/// Waits for `child` and its output, killing it when it runs longer than `timeout`
pub fn wait_within(mut child: Child, timeout: Duration) -> Result<Output, WaitError> {
    let stdout = read_all(child.stdout.take());
    let stderr = read_all(child.stderr.take());
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(WaitError::TimedOut);
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => return Err(WaitError::Io(e.to_string())),
        }
    };
    return Ok(Output {
        status,
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    });
}

/// Everything `pipe` gives until it closes, read on a thread of its own
pub fn read_all(pipe: Option<impl Read + Send + 'static>) -> JoinHandle<Vec<u8>> {
    return std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        return bytes;
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    fn spawn(script: &str) -> Child {
        return Command::new("sh")
            .args(["-c", script])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
    }

    #[test]
    fn a_program_that_hangs_fails_after_its_timeout() {
        let started = Instant::now();

        let waited = wait_within(spawn("sleep 5"), Duration::from_millis(100));

        assert!(matches!(waited, Err(WaitError::TimedOut)));
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_program_that_writes_more_than_a_pipe_holds_ends() {
        let script = "head -c 300000 /dev/zero >&2; head -c 300000 /dev/zero; echo done >&2";

        let Ok(output) = wait_within(spawn(script), Duration::from_secs(20)) else {
            panic!("didn't end");
        };

        assert_eq!(output.stdout.len(), 300_000);
        assert!(output.stderr.ends_with(b"done\n"));
    }
}
