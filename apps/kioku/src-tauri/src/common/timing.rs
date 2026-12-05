//! How long the steps of a command take, for `scripts/time-action.ts`: in a debug build run with `KIOKU_TRACE_TIMING`
//! set, each `Lap` prints its step's time to stderr when it ends, as `[timing] <step>: <ms> ms`. Release builds leave
//! the laps out.

/// A step being timed, printed when dropped, see the module
#[must_use]
pub struct Lap {
    #[cfg(debug_assertions)]
    started: Option<(&'static str, std::time::Instant)>,
}

/// Starts timing `step` until the returned `Lap` is dropped
pub fn lap(step: &'static str) -> Lap {
    #[cfg(debug_assertions)]
    {
        static IS_TRACED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        let is_traced = *IS_TRACED.get_or_init(|| std::env::var_os("KIOKU_TRACE_TIMING").is_some());
        return Lap {
            started: is_traced.then(|| (step, std::time::Instant::now())),
        };
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = step;
        return Lap {};
    }
}

#[cfg(debug_assertions)]
impl Drop for Lap {
    fn drop(&mut self) {
        if let Some((step, started)) = self.started {
            let ms = started.elapsed().as_secs_f64() * 1000.0;
            eprintln!("[timing] {step}: {ms:.1} ms");
        }
    }
}
