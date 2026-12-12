//! An app's requests to the web, which Kioku makes for it, since its frame may reach nothing itself
//! (`connect-src 'none'`). Only to the origins its manifest declares, only while the person allowed it, without
//! cookies, without following a redirect, and within a deadline and a size.

use super::approvals::ApprovalState;
use super::AppInfo;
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

/// Makes the request for `app`, refused with `invalid` as `refusal` says, and failing with `io` when the web
/// doesn't answer
pub fn fetch(app: &AppInfo, request: &AppRequest) -> Result<AppResponse, KiokuError> {
    if let Some(refusal) = refusal(app, request) {
        return Err(KiokuError::invalid(refusal));
    }
    let method = request
        .method
        .as_deref()
        .unwrap_or("GET")
        .to_ascii_uppercase();
    let mut builder = ureq::http::Request::builder()
        .method(method.as_str())
        .uri(request.url.as_str());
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
}
