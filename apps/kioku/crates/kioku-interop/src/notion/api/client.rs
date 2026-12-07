//! Notion's REST API over HTTPS: the integration's secret, a shared rate limit and retries.
//!
//! - **Rate.** Requests start at most `rate` per second across all of the import's threads, 3 by default, Notion's
//!   average for every plan but Business and Enterprise.
//! - **Retries.** A 429 or 529 waits for `Retry-After` and pauses every thread, then retries, with exponential
//!   backoff when the header is missing. 500, 502, 503 and 504 and network errors are retried with backoff too:
//!   every request the import makes reads, so retrying is safe. After `MAX_ATTEMPTS` the error is the import's.
//! - **The secret** is sent only to the API's host, never to file URLs, and never appears in an error, a log or
//!   `Debug` output. See <https://developers.notion.com/reference/request-limits>.

use super::store::Request;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The newest stable version, with data sources and views
pub const API_VERSION: &str = "2026-03-11";
/// Notion's API
pub const API_URL: &str = "https://api.notion.com";
/// How the import introduces itself to Notion's API. Note: the app's name, `APP_NAME`, which a fork changes here too
const USER_AGENT: &str = "Kioku";
const MAX_ATTEMPTS: u32 = 8;
const MAX_BACKOFF: Duration = Duration::from_secs(30);
/// A file bigger than this is left out, so a stray video can't fill the disk
const MAX_DOWNLOAD: u64 = 2 << 30;

#[derive(Debug, Clone, PartialEq)]
/// Why a request to Notion's API failed
pub enum ApiError {
    /// Notion answered with an error, such as 404 `object_not_found` for a page the integration can't see
    Status {
        /// The HTTP status
        status: u16,
        /// Notion's error code
        code: String,
        /// Notion's message
        message: String,
    },
    /// The request didn't reach Notion or its answer didn't read
    Network(String),
    /// A download didn't reach the site holding the file
    Unreached(Unreached),
    /// The import was stopped
    Stopped,
    /// Replaying recorded responses, and this request has none
    NotRecorded(String),
}

/// Why a download didn't reach the site holding the file
#[derive(Debug, Clone, PartialEq)]
pub enum Unreached {
    /// The site refused the connection
    Refused,
    /// The site's name has no address
    NotFound,
    /// The site didn't answer in time
    Timeout,
    /// Anything else, such as a certificate that isn't valid, in the client's words
    Other(String),
}

impl ApiError {
    /// A page or database the integration can't read: shared with it no more, or never
    pub fn is_missing(&self) -> bool {
        match self {
            ApiError::Status { status, .. } => matches!(status, 400 | 403 | 404),
            ApiError::NotRecorded(_) => true,
            _ => false,
        }
    }

    /// Why a file on `host`, a site other than Notion's, couldn't be downloaded: `example.com answered 404`
    pub fn at_site(&self, host: &str) -> String {
        match self {
            ApiError::Status { status, .. } => format!("{host} answered {status}"),
            ApiError::Unreached(Unreached::Refused) => format!("{host} refused the connection"),
            ApiError::Unreached(Unreached::NotFound) => format!("{host} wasn't found"),
            ApiError::Unreached(Unreached::Timeout) => format!("{host} didn't answer in time"),
            ApiError::Unreached(Unreached::Other(message)) | ApiError::Network(message) => {
                format!("Couldn't download it from {host}: {message}")
            }
            ApiError::Stopped | ApiError::NotRecorded(_) => self.to_string(),
        }
    }
}

impl Unreached {
    fn of(error: &ureq::Error) -> Unreached {
        match error {
            ureq::Error::HostNotFound => Unreached::NotFound,
            // The system's lookup failing has no kind of its own, only std's words
            ureq::Error::Io(e) if e.to_string().contains("failed to lookup address") => {
                Unreached::NotFound
            }
            ureq::Error::Timeout(_) => Unreached::Timeout,
            ureq::Error::Io(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => {
                Unreached::Refused
            }
            ureq::Error::Io(e) if e.kind() == std::io::ErrorKind::TimedOut => Unreached::Timeout,
            _ => Unreached::Other(error.to_string()),
        }
    }
}

impl std::fmt::Display for Unreached {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Unreached::Refused => f.write_str("the connection was refused"),
            Unreached::NotFound => f.write_str("its address wasn't found"),
            Unreached::Timeout => f.write_str("it didn't answer in time"),
            Unreached::Other(message) => f.write_str(message),
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::Status {
                status: 401,
                message,
                ..
            } => write!(
                f,
                "Notion didn't accept the integration secret: {message}. Copy it again from the integration's page."
            ),
            ApiError::Status {
                status,
                code,
                message,
            } => write!(f, "Notion answered {status} {code}: {message}"),
            ApiError::Network(message) => write!(f, "Couldn't reach Notion: {message}"),
            ApiError::Unreached(why) => write!(f, "Couldn't reach Notion: {why}"),
            ApiError::Stopped => write!(f, "The import was stopped"),
            ApiError::NotRecorded(key) => write!(f, "No recorded response for {key}"),
        }
    }
}

/// Where requests go: Notion's API, or recorded responses in tests and replays
pub trait Transport: Send + Sync {
    /// Sends `request` and answers Notion's JSON
    fn send(&self, request: &Request) -> Result<Value, ApiError>;
    /// A file's bytes. File URLs are signed and need no secret.
    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError>;
}

/// The integration's secret. Its `Debug` and `Display` never show it.
#[derive(Clone)]
pub struct Secret(String);

impl Secret {
    /// The integration's secret
    pub fn new(secret: &str) -> Secret {
        Secret(secret.trim().to_string())
    }

    /// The secret's text, for the request's header only
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(…)")
    }
}

/// Spaces requests out across threads, and holds every thread back while Notion asks to wait
pub struct Limiter {
    interval: Duration,
    next: Mutex<Instant>,
}

impl Limiter {
    pub fn new(per_second: f64) -> Limiter {
        let per_second = if per_second > 0.0 { per_second } else { 3.0 };
        Limiter {
            interval: Duration::from_secs_f64(1.0 / per_second),
            next: Mutex::new(Instant::now()),
        }
    }

    /// Waits for this request's turn, or until `stop` is set
    pub fn wait(&self, stop: &AtomicBool) -> Result<(), ApiError> {
        let slot = {
            let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
            let slot = (*next).max(Instant::now());
            *next = slot + self.interval;
            slot
        };
        sleep_until(slot, stop)
    }

    /// Holds every request back until `until`
    pub fn pause_until(&self, until: Instant) {
        let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
        *next = (*next).max(until);
    }
}

/// Sleeps in short steps, so a stop is noticed within a tenth of a second
fn sleep_until(until: Instant, stop: &AtomicBool) -> Result<(), ApiError> {
    loop {
        if stop.load(Ordering::SeqCst) {
            return Err(ApiError::Stopped);
        }
        let now = Instant::now();
        if now >= until {
            return Ok(());
        }
        std::thread::sleep((until - now).min(Duration::from_millis(100)));
    }
}

/// Notion's API over HTTPS, at most `per_second` requests a second
pub struct Http {
    agent: ureq::Agent,
    /// Files: no secret, and redirects followed
    files: ureq::Agent,
    base: String,
    secret: Secret,
    limiter: Limiter,
    stop: Arc<AtomicBool>,
}

impl Http {
    /// A client of the API at `base`, such as [`API_URL`], that gives up once `stop` is set
    pub fn new(secret: Secret, base: &str, per_second: f64, stop: Arc<AtomicBool>) -> Http {
        let config = |redirects: u32| {
            ureq::Agent::config_builder()
                .http_status_as_error(false)
                .max_redirects(redirects)
                .timeout_global(Some(Duration::from_secs(120)))
                .user_agent(USER_AGENT)
                .build()
        };
        Http {
            // An API answer is never a redirect; following one could send the secret elsewhere
            agent: config(0).into(),
            files: config(5).into(),
            base: base.trim_end_matches('/').to_string(),
            secret,
            limiter: Limiter::new(per_second),
            stop,
        }
    }

    fn send_once(&self, request: &Request) -> Result<(u16, Option<u64>, String), String> {
        let url = format!("{}{}", self.base, request.path);
        let auth = format!("Bearer {}", self.secret.expose());
        let response = match &request.body {
            None => {
                let mut call = self
                    .agent
                    .get(&url)
                    .header("Authorization", &auth)
                    .header("Notion-Version", API_VERSION);
                for (key, value) in &request.query {
                    call = call.query(key, value);
                }
                call.call()
            }
            Some(body) => {
                let mut call = self
                    .agent
                    .post(&url)
                    .header("Authorization", &auth)
                    .header("Notion-Version", API_VERSION)
                    .header("Content-Type", "application/json");
                for (key, value) in &request.query {
                    call = call.query(key, value);
                }
                call.send(body.to_string())
            }
        };
        let mut response = response.map_err(|e| e.to_string())?;
        let status = response.status().as_u16();
        let retry_after = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<u64>().ok());
        let text = response
            .body_mut()
            .with_config()
            .limit(64 << 20)
            .read_to_string()
            .map_err(|e| e.to_string())?;
        Ok((status, retry_after, text))
    }
}

impl Transport for Http {
    fn send(&self, request: &Request) -> Result<Value, ApiError> {
        let mut last = ApiError::Network("no attempt".to_string());
        for attempt in 0..MAX_ATTEMPTS {
            self.limiter.wait(&self.stop)?;
            let backoff = MAX_BACKOFF.min(Duration::from_millis(500 << attempt.min(6)));
            let (status, retry_after, text) = match self.send_once(request) {
                Ok(answer) => answer,
                Err(message) => {
                    last = ApiError::Network(message);
                    sleep_until(Instant::now() + backoff, &self.stop)?;
                    continue;
                }
            };
            if (200..300).contains(&status) {
                return serde_json::from_str(&text).map_err(|e| {
                    ApiError::Network(format!(
                        "{} answered with JSON that doesn't read: {e}",
                        request.path
                    ))
                });
            }
            let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            let error = ApiError::Status {
                status,
                code: body["code"].as_str().unwrap_or_default().to_string(),
                message: body["message"].as_str().unwrap_or("no message").to_string(),
            };
            let is_blocked = body["additional_data"]["rate_limit_reason"].as_str()
                == Some("public_api_request_blocked");
            match status {
                429 | 529 if !is_blocked => {
                    let wait = retry_after.map(Duration::from_secs).unwrap_or(backoff);
                    let until = Instant::now() + wait;
                    self.limiter.pause_until(until);
                    last = error;
                    sleep_until(until, &self.stop)?;
                }
                500 | 502 | 503 | 504 => {
                    last = error;
                    sleep_until(Instant::now() + backoff, &self.stop)?;
                }
                _ => return Err(error),
            }
        }
        Err(last)
    }

    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError> {
        if self.stop.load(Ordering::SeqCst) {
            return Err(ApiError::Stopped);
        }
        // A local Notion for tests serves Notion's icons too
        let local_icon = url
            .strip_prefix("https://www.notion.so/icons/")
            .filter(|_| self.base != API_URL)
            .map(|icon| format!("{}/icons/{icon}", self.base));
        let url = local_icon.as_deref().unwrap_or(url);
        let mut last = ApiError::Network("no attempt".to_string());
        for attempt in 0..3u32 {
            let mut response = match self.files.get(url).call() {
                Ok(response) => response,
                Err(e) => {
                    last = ApiError::Unreached(Unreached::of(&e));
                    sleep_until(
                        Instant::now() + Duration::from_millis(500 << attempt),
                        &self.stop,
                    )?;
                    continue;
                }
            };
            let status = response.status().as_u16();
            if !(200..300).contains(&status) {
                last = ApiError::Status {
                    status,
                    code: "download_failed".to_string(),
                    message: format!("the file answered {status}"),
                };
                if status >= 500 {
                    continue;
                }
                return Err(last);
            }
            return response
                .body_mut()
                .with_config()
                .limit(MAX_DOWNLOAD)
                .read_to_vec()
                .map_err(|e| ApiError::Network(e.to_string()));
        }
        Err(last)
    }
}
