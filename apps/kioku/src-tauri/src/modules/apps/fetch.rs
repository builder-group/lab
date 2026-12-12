//! An app's requests to the web, which Kioku makes for it, since its frame may reach nothing itself
//! (`connect-src 'none'`). Only to the origins its manifest declares, only while the person allowed it, without
//! cookies, without following a redirect, and within a deadline and a size.
//!
//! **Secrets.** A request names a secret the person gave the app as `{{secret.NAME}}` in a header's value or in the
//! URL after its origin, and Rust puts the value in, only for a request to the secret's own origin, so the app's code
//! never holds it. A request naming a secret for another origin, or one not set, is refused.
//!
//! In a debug build, `KIOKU_APPS_WEB_URL` sends every request to a local stand-in instead, `<url>/<host><path>`, for the
//! e2e tests, which never reach the web.

use super::approvals::ApprovalState;
use super::{device, jobs, AppInfo};
use crate::common::KiokuError;
use kioku_format::apps::{origin_allowed, origin_of};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::time::Duration;

/// How long a request may take, all of it
const DEADLINE: Duration = Duration::from_secs(15);
/// The most of an answer's body an app gets
const MAX_BYTES: u64 = 5 * 1024 * 1024;
const METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/// A request an app asks Kioku to make
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppRequest {
    pub url: String,
    /// `GET` without one, else `POST`, `PUT`, `PATCH` or `DELETE`
    #[serde(default)]
    #[specta(optional)]
    pub method: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub headers: Option<BTreeMap<String, String>>,
    #[serde(default)]
    #[specta(optional)]
    pub body: Option<String>,
}

/// What the web answered an app
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppResponse {
    pub status: u16,
    /// By lowercase name
    pub headers: BTreeMap<String, String>,
    /// The body as text
    pub body: String,
}

/// Why Kioku won't make `request` for `app`, `None` when it may: the app is allowed, and declares the URL's origin
pub fn refusal(app: &AppInfo, request: &AppRequest) -> Option<String> {
    let Some(manifest) = &app.manifest else {
        return Some(format!("{} has no readable app.yaml.", app.id));
    };
    let method = request
        .method
        .as_deref()
        .unwrap_or("GET")
        .to_ascii_uppercase();
    if !METHODS.contains(&method.as_str()) {
        return Some(format!(
            "{method} isn't a method an app's request may use. Use one of {}.",
            METHODS.join(", ")
        ));
    }
    let Some(origin) = origin_of(&request.url) else {
        return Some(format!(
            "{:?} isn't a full URL. Write it with https:// and the host.",
            request.url
        ));
    };
    if !origin_allowed(manifest, &request.url) {
        return Some(format!(
            "{} doesn't declare {origin} in its permissions; add `- network: {origin}` with a reason to app.yaml.",
            app.id
        ));
    }
    if app.approval.state != ApprovalState::Allowed {
        return Some(format!(
            "{} isn't allowed on this device yet; the person allows it from its block.",
            app.id
        ));
    }
    return None;
}

const SECRET_START: &str = "{{secret.";

/// `text` with each `{{secret.NAME}}` replaced by its value, for a request to `origin`; refused for a secret the app
/// doesn't declare, one for another origin, or one the person hasn't set
pub fn with_secrets(
    app: &AppInfo,
    secrets: &BTreeMap<String, String>,
    origin: &str,
    text: &str,
) -> Result<String, String> {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find(SECRET_START) {
        out.push_str(&rest[..at]);
        let after = &rest[at + SECRET_START.len()..];
        let Some(end) = after.find("}}") else {
            return Err("A secret is named as {{secret.NAME}}, closed with }}.".to_string());
        };
        let name = after[..end].trim();
        let declared = app
            .manifest
            .as_ref()
            .and_then(|m| m.secrets.iter().find(|s| s.name == name));
        let Some(declared) = declared else {
            return Err(format!(
                "{} declares no secret {name}. Add it under `secrets:` in app.yaml.",
                app.id
            ));
        };
        if declared.origin != origin {
            return Err(format!(
                "The secret {name} goes only to {}, not {origin}.",
                declared.origin
            ));
        }
        let Some(value) = secrets.get(name).filter(|v| !v.trim().is_empty()) else {
            return Err(format!(
                "{} isn't set on this device. The person sets it on {}'s page in Settings › Apps.",
                declared.label, app.name
            ));
        };
        out.push_str(value);
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    return Ok(out);
}

/// The request with its secrets put in, as `with_secrets` does: in its headers' values, and in its URL after the
/// origin, so a secret never changes where a request goes
fn filled(
    app: &AppInfo,
    secrets: &BTreeMap<String, String>,
    request: &AppRequest,
) -> Result<AppRequest, String> {
    let origin = origin_of(&request.url).unwrap_or_default();
    let tail = request
        .url
        .get(origin.len()..)
        .filter(|_| request.url.starts_with(&origin))
        .unwrap_or_default();
    if request.url[..request.url.len() - tail.len()].contains(SECRET_START) {
        return Err("A secret may stand in a URL's path or query, never its origin.".to_string());
    }
    let url = format!("{origin}{}", with_secrets(app, secrets, &origin, tail)?);
    let headers = match &request.headers {
        Some(headers) => Some(
            headers
                .iter()
                .map(|(name, value)| {
                    Ok((name.clone(), with_secrets(app, secrets, &origin, value)?))
                })
                .collect::<Result<BTreeMap<_, _>, String>>()?,
        ),
        None => None,
    };
    return Ok(AppRequest {
        url,
        method: request.method.clone(),
        headers,
        body: request.body.clone(),
    });
}

/// Where a request goes: its URL, or in a debug build the e2e tests' stand-in from `KIOKU_APPS_WEB_URL`
fn sent_to(url: &str) -> String {
    #[cfg(debug_assertions)]
    if let Ok(stand_in) = std::env::var("KIOKU_APPS_WEB_URL") {
        let is_local =
            stand_in.starts_with("http://127.0.0.1:") || stand_in.starts_with("http://localhost:");
        if is_local {
            if let Some(rest) = url.split_once("://").map(|(_, rest)| rest) {
                return format!("{}/{rest}", stand_in.trim_end_matches('/'));
            }
        }
    }
    return url.to_string();
}

/// Makes the request for `app` of the workspace at `root`, for its job's run `run` when a job makes it, refused with
/// `invalid` as `refusal` says and past a run's limits, and failing with `io` when the web doesn't answer
pub fn fetch(
    root: &std::path::Path,
    app: &AppInfo,
    request: &AppRequest,
    run: Option<&str>,
) -> Result<AppResponse, KiokuError> {
    if let Some(refusal) = refusal(app, request) {
        return Err(KiokuError::invalid(refusal));
    }
    if let Some(run) = run {
        jobs::count_fetch(&app.id, run)?;
    }
    let secrets = device::read(root, &app.id).secrets;
    let request = &filled(app, &secrets, request).map_err(KiokuError::invalid)?;
    let method = request
        .method
        .as_deref()
        .unwrap_or("GET")
        .to_ascii_uppercase();
    let mut builder = ureq::http::Request::builder()
        .method(method.as_str())
        .uri(sent_to(&request.url).as_str());
    for (name, value) in request.headers.iter().flatten() {
        // Kioku sends no cookies or credentials of the person's, and the app names none of the request's framing
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "cookie" | "host" | "content-length" | "connection"
        ) {
            continue;
        }
        builder = builder.header(name.as_str(), value.as_str());
    }
    let body = request.body.clone().unwrap_or_default().into_bytes();
    let built = builder
        .body(body)
        .map_err(|e| KiokuError::invalid(format!("The request doesn't fit: {e}")))?;
    let config = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(DEADLINE))
        .build();
    let agent: ureq::Agent = config.into();
    let origin = origin_of(&request.url).unwrap_or_default();
    let mut response = agent.run(built).map_err(|e| {
        return KiokuError::new(
            crate::common::ErrorKind::Io,
            format!("{origin} didn't answer: {e}"),
        );
    })?;
    let headers = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            Some((
                name.as_str().to_ascii_lowercase(),
                value.to_str().ok()?.to_string(),
            ))
        })
        .collect();
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(MAX_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| {
            KiokuError::new(
                crate::common::ErrorKind::Io,
                format!("{origin}'s answer broke off: {e}"),
            )
        })?;
    return Ok(AppResponse {
        status: response.status().as_u16(),
        headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::apps::approvals::Approval;
    use kioku_format::apps::{Manifest, Permission, PermissionKind};

    fn app(state: ApprovalState) -> AppInfo {
        let mut manifest = Manifest::default();
        manifest.permissions.push(Permission {
            kind: PermissionKind::Network,
            network: Some("https://api.open-meteo.com".into()),
            reason: "Weather".into(),
            ..Permission::default()
        });
        return AppInfo {
            id: "example.weather".into(),
            folder: ".kioku/apps/example.weather".into(),
            manifest: Some(manifest),
            name: "Weather".into(),
            icon: None,
            problems: Vec::new(),
            hash: "h".into(),
            approval: Approval {
                state,
                why: None,
                new_permissions: Vec::new(),
                databases: Vec::new(),
            },
            jobs: Vec::new(),
            secrets: Vec::new(),
            settings: serde_json::Value::Object(serde_json::Map::new()),
            missing_settings: Vec::new(),
        };
    }

    fn request(url: &str) -> AppRequest {
        return AppRequest {
            url: url.into(),
            method: None,
            headers: None,
            body: None,
        };
    }

    #[test]
    fn refuses_origins_the_app_doesnt_declare_and_apps_not_allowed() {
        let allowed = app(ApprovalState::Allowed);
        assert_eq!(
            refusal(&allowed, &request("https://api.open-meteo.com/v1/forecast")),
            None
        );
        let evil = refusal(&allowed, &request("https://evil.example/steal?d=1")).unwrap();
        assert!(
            evil.contains("https://evil.example") && evil.contains("- network:"),
            "{evil}"
        );
        assert!(refusal(&allowed, &request("http://api.open-meteo.com/")).is_some());
        assert!(refusal(&allowed, &request("/relative")).is_some());
        let mut delete = request("https://api.open-meteo.com/");
        delete.method = Some("TRACE".into());
        assert!(refusal(&allowed, &delete).is_some());
        assert!(refusal(
            &app(ApprovalState::Asks),
            &request("https://api.open-meteo.com/")
        )
        .is_some());
    }

    #[test]
    fn puts_a_secret_into_a_request_to_its_own_origin_only() {
        let mut app = app(ApprovalState::Allowed);
        let manifest = app.manifest.as_mut().unwrap();
        manifest.secrets.push(kioku_format::apps::AppSecret {
            name: "TOKEN".into(),
            label: "Token".into(),
            help: None,
            origin: "https://api.open-meteo.com".into(),
            required: true,
        });
        manifest.permissions.push(Permission {
            kind: PermissionKind::Network,
            network: Some("https://other.example".into()),
            reason: "Other".into(),
            ..Permission::default()
        });
        let secrets = BTreeMap::from([("TOKEN".to_string(), "test-value".to_string())]);
        let mut asked = request("https://api.open-meteo.com/v1?key={{secret.TOKEN}}");
        asked.headers = Some(BTreeMap::from([(
            "Authorization".to_string(),
            "Bearer {{secret.TOKEN}}".to_string(),
        )]));
        let sent = filled(&app, &secrets, &asked).unwrap();
        assert_eq!(sent.url, "https://api.open-meteo.com/v1?key=test-value");
        assert_eq!(sent.headers.unwrap()["Authorization"], "Bearer test-value");
        // Never to another origin, never in the origin, never one unset or undeclared
        let elsewhere = filled(
            &app,
            &secrets,
            &request("https://other.example/?k={{secret.TOKEN}}"),
        );
        assert!(elsewhere.unwrap_err().contains("goes only to"));
        assert!(filled(
            &app,
            &secrets,
            &request("https://{{secret.TOKEN}}.example/")
        )
        .is_err());
        assert!(filled(&app, &BTreeMap::new(), &asked)
            .unwrap_err()
            .contains("isn't set"));
        assert!(filled(
            &app,
            &secrets,
            &request("https://api.open-meteo.com/?{{secret.OTHER}}")
        )
        .is_err());
    }
}
