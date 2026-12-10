//! Starting a program, such as git or Claude Code, and waiting for it with a deadline. Its output is read while it
//! runs, so a program that writes more than a pipe holds never blocks on a full pipe while Kioku waits for it.

use std::io::Read;
use std::process::{Child, Command, Output};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Starts `command`, one program at a time. macOS makes a pipe and only then keeps it from other programs, so one
/// started in between would hold another's pipe open, and that one's call would wait until both have ended.
pub fn spawn(command: &mut Command) -> std::io::Result<Child> {
    static STARTING: Mutex<()> = Mutex::new(());
    let _one = STARTING.lock().unwrap_or_else(|e| e.into_inner());
    return command.spawn();
}

pub enum WaitError {
    TimedOut,
    Io(String),
}

/// Waits for `child` and its output, ending it when it runs longer than `timeout`. It waits on the program's exit
/// rather than looking every few milliseconds, so a quick program, as most git calls are, costs no more than its run.
///
/// A program past its deadline is asked to stop first, so git removes the `.lock` files it holds, as it does when
/// interrupted, and is killed when it hasn't stopped after `STOP_GRACE`.
pub fn wait_within(mut child: Child, timeout: Duration) -> Result<Output, WaitError> {
    let deadline = Instant::now() + timeout;
    let stdout = Reading::of(child.stdout.take());
    let stderr = Reading::of(child.stderr.take());
    let id = child.id();
    let (exited, has_exited) = mpsc::channel::<()>();
    // Ends the program unless it exits first. One that exited isn't reaped until the watchdog is done, so its id
    // can't name another process meanwhile.
    let watchdog = std::thread::spawn(move || {
        if !matches!(
            has_exited.recv_timeout(timeout),
            Err(RecvTimeoutError::Timeout)
        ) {
            return false;
        }
        signal(id, libc::SIGTERM);
        if matches!(
            has_exited.recv_timeout(STOP_GRACE),
            Err(RecvTimeoutError::Timeout)
        ) {
            signal(id, libc::SIGKILL);
        }
        return true;
    });
    let waited = wait_unreaped(id);
    let _ = exited.send(());
    let is_killed = watchdog.join().unwrap_or(false);
    let status = child.wait().map_err(|e| WaitError::Io(e.to_string()));
    waited?;
    let status = status?;
    if is_killed {
        return Err(WaitError::TimedOut);
    }
    let deadline = deadline.max(Instant::now() + STOP_GRACE);
    return Ok(Output {
        status,
        stdout: stdout.finish(deadline)?,
        stderr: stderr.finish(deadline)?,
    });
}

/// How long a program past its deadline has to stop before it is killed, and one that ended to hand over the rest of
/// its output
pub const STOP_GRACE: Duration = Duration::from_secs(2);

/// Sends `signal` to the child `id`, which `wait_within` started and hasn't reaped
fn signal(id: u32, signal: libc::c_int) {
    // SAFETY: a plain signal to a process this run started, by the id the system gave it
    unsafe {
        libc::kill(id as libc::pid_t, signal);
    }
}

/// Waits until the process `id` exits, leaving it for `Child::wait` to reap
fn wait_unreaped(id: u32) -> Result<(), WaitError> {
    loop {
        // SAFETY: an empty `siginfo_t` for the system to fill in
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        // SAFETY: waits on the child this call started, without reaping it (`WNOWAIT`)
        let waited = unsafe {
            libc::waitid(
                libc::P_PID,
                id as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOWAIT,
            )
        };
        if waited == 0 {
            return Ok(());
        }
        let error = std::io::Error::last_os_error();
        if error.kind() != std::io::ErrorKind::Interrupted {
            return Err(WaitError::Io(error.to_string()));
        }
    }
}

/// What a program writes to a pipe, read on a thread of its own
pub struct Reading(mpsc::Receiver<Vec<u8>>);

impl Reading {
    pub fn of(pipe: Option<impl Read + Send + 'static>) -> Reading {
        let (done, reading) = mpsc::channel();
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            if let Some(mut pipe) = pipe {
                let _ = pipe.read_to_end(&mut bytes);
            }
            let _ = done.send(bytes);
        });
        return Reading(reading);
    }

    /// Everything the pipe gave, once the program and whatever it started have closed it. Something it left running
    /// may keep it open, so this waits only until `deadline`.
    pub fn finish(self, deadline: Instant) -> Result<Vec<u8>, WaitError> {
        let left = deadline.saturating_duration_since(Instant::now());
        return self.0.recv_timeout(left).map_err(|e| match e {
            RecvTimeoutError::Timeout => WaitError::TimedOut,
            RecvTimeoutError::Disconnected => WaitError::Io("Reading its output failed".into()),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Stdio;

    fn shell(script: &str) -> Child {
        let mut command = Command::new("sh");
        command
            .args(["-c", script])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        return spawn(&mut command).unwrap();
    }

    #[test]
    fn a_program_that_hangs_fails_after_its_timeout() {
        let started = Instant::now();

        let waited = wait_within(shell("sleep 5"), Duration::from_millis(100));

        assert!(matches!(waited, Err(WaitError::TimedOut)));
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_program_that_leaves_its_output_open_to_one_it_started_fails_after_its_timeout() {
        let started = Instant::now();

        let waited = wait_within(shell("sleep 10 &"), Duration::from_millis(100));

        assert!(matches!(waited, Err(WaitError::TimedOut)));
        assert!(started.elapsed() < Duration::from_secs(8));
    }

    #[test]
    fn a_program_that_writes_more_than_a_pipe_holds_ends() {
        let script = "head -c 300000 /dev/zero >&2; head -c 300000 /dev/zero; echo done >&2";

        let Ok(output) = wait_within(shell(script), Duration::from_secs(20)) else {
            panic!("didn't end");
        };

        assert_eq!(output.stdout.len(), 300_000);
        assert!(output.stderr.ends_with(b"done\n"));
    }
}
