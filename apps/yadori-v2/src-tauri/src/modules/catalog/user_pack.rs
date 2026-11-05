//! Adds a part to the person's own pack. Everything is checked against what the pack would become before a file is
//! written, so a rejected submission leaves the folder as it was and a broken part can't take the pack down.

use super::drawing::{review_drawing, BodySize};
use super::part_review::review_part;
use super::PartIssue;
use crate::modules::packs::{load_all, read_files, PackFolders};
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use yadori_core::part::PartDefinition;
use yadori_core::{build_user_pack, settle_pack_loads, Pack, PackFile, PackFiles, PackLoad, PackLoadOrigin};

pub const USER_PACK_ID: &str = "my-parts";
const USER_PACK_NAME: &str = "My parts";
const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;
const LOCK_WAIT: Duration = Duration::from_secs(5);
/// A lock this old was left by a process that died mid-write
const LOCK_STALE: Duration = Duration::from_secs(30);

/// What an agent or `yadori part import` submits
#[derive(Debug, Clone, Default)]
pub struct Submission {
    pub part: Value,
    /// The drawing, or none for a part with nothing to draw, such as a cable
    pub svg: Option<String>,
    /// New domains and kinds of connection this part brings: `{ domains, kinds }`
    pub port_kinds: Option<Value>,
    /// A person's own photo of the product, shown in place of a drawing
    pub image_path: Option<PathBuf>,
    /// A person's own photo the drawing was made from, shown beside the drawing
    pub reference_image_path: Option<PathBuf>,
    pub is_replacing: bool,
    /// Checks it and writes nothing
    pub is_validate_only: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Accepted {
    pub part_id: String,
    pub is_written: bool,
    pub is_replaced: bool,
    pub pack_version: String,
    pub files: Vec<String>,
    pub look: Value,
    /// Facts stated as unknown. Checks that read them answer not verified.
    pub unknowns: Vec<String>,
    pub warnings: Vec<PartIssue>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Rejected {
    pub issues: Vec<PartIssue>,
    pub warnings: Vec<PartIssue>,
}

pub fn submit(folders: &PackFolders, submission: Submission) -> Result<Accepted, Rejected> {
    let mut rejected = Rejected::default();
    let Some(user_folder) = &folders.user else {
        rejected.issues.push(PartIssue::new("no-user-pack-folder", "packs", "this system has no data folder for the user's pack"));
        return Err(rejected);
    };
    let pack_folder = user_folder.join(USER_PACK_ID);

    let mut part = submission.part.clone();
    let slug = normalise_id(&mut part, &mut rejected.issues);

    embed_image(&mut part, "image", submission.image_path.as_deref(), &mut rejected.issues);
    embed_image(&mut part, "referenceImage", submission.reference_image_path.as_deref(), &mut rejected.issues);

    // After the photos, as one given by path says as much as a link would
    let review = review_part(&part);
    rejected.issues.extend(review.issues);
    rejected.warnings.extend(review.warnings);

    let art_path = slug.as_ref().filter(|_| submission.svg.is_some()).map(|slug| format!("art/{slug}.svg"));
    if let Some(record) = part.as_object_mut() {
        record.insert("art".to_string(), art_path.clone().map_or(Value::Null, Value::String));
    }

    let definition = match parse_definition(&part) {
        Ok(definition) => Some(definition),
        Err(issue) => {
            rejected.issues.push(issue);
            None
        }
    };

    if let (Some(definition), Some(svg), Some(art_path)) = (&definition, &submission.svg, &art_path) {
        let drawing = review_drawing(svg, body_size(definition), art_path);
        rejected.issues.extend(drawing.issues);
        rejected.warnings.extend(drawing.warnings);
    }
    if let Some(definition) = &definition {
        warn_about_gaps(definition, submission.svg.is_some(), &mut rejected.warnings);
    }

    let (Some(definition), Some(slug)) = (definition, slug) else {
        return Err(rejected);
    };

    // The rest needs the pack on disk not to change underneath it
    let _lock = if submission.is_validate_only {
        None
    } else {
        match PackLock::take(user_folder) {
            Ok(lock) => Some(lock),
            Err(issue) => {
                rejected.issues.push(issue);
                return Err(rejected);
            }
        }
    };

    let others: Vec<PackLoad> = load_all(&PackFolders { bundled: folders.bundled.clone(), user: folders.user.clone() }).into_iter().filter(|load| !is_user_pack(load, &pack_folder)).collect();
    let other_packs: Vec<Pack> = others.iter().filter_map(|load| load.pack.clone()).collect();

    let current = read_current(&pack_folder, &mut rejected.issues);
    let part_file = format!("parts/{slug}.json");
    let is_replaced = current.parts.iter().any(|file| file.path == part_file);
    if is_replaced && !submission.is_replacing {
        rejected.issues.push(PartIssue::new("part-exists", part_file.clone(), format!("`{USER_PACK_ID}/{slug}` is already in the Catalog")).fix("Pass replace: true to update it, or use another id."));
    }

    let port_kinds = merged_port_kinds(&current.port_kinds, submission.port_kinds.as_ref(), &mut rejected.issues);
    review_port_kinds(&definition, &other_packs, &port_kinds, &mut rejected.issues);
    let manifest = next_manifest(&current.pack, &definition, &other_packs, &port_kinds);

    let part_text = pretty(&part);
    let mut files = current.clone();
    files.pack = pretty(&manifest);
    files.port_kinds = pretty(&port_kinds);
    upsert(&mut files.parts, &part_file, part_text.clone());
    files.art.retain(|file| file.path != format!("art/{slug}.svg"));
    if let (Some(svg), Some(art_path)) = (&submission.svg, &art_path) {
        upsert(&mut files.art, art_path, svg.clone());
    }

    // The core's checks run even with problems already found, so everything comes back at once. Where the stricter
    // checks above already spoke, the core would only say the same thing again.
    match build_user_pack(&files) {
        Err(issues) => {
            let spoken: Vec<String> = rejected.issues.iter().map(|issue| issue.code.clone()).collect();
            rejected.issues.extend(issues.iter().map(PartIssue::from_core).filter(|issue| !spoken.contains(&issue.code)));
        }
        Ok(pack) => {
            let mut loads = others;
            loads.push(PackLoad {
                origin: PackLoadOrigin::User,
                location: pack_folder.display().to_string(),
                pack: Some(pack),
                issues: Vec::new(),
            });
            if let Some(load) = settle_pack_loads(loads).last().filter(|load| load.pack.is_none()) {
                let spoken: Vec<String> = rejected.issues.iter().map(|issue| issue.code.clone()).collect();
                rejected.issues.extend(load.issues.iter().map(PartIssue::from_core).filter(|issue| !spoken.contains(&issue.code)));
            }
        }
    }
    if !rejected.issues.is_empty() {
        return Err(rejected);
    }

    let pack_version = manifest["version"].as_str().unwrap_or_default().to_string();
    let mut written = vec![part_file.clone()];
    written.extend(art_path.clone());
    if !submission.is_validate_only {
        if let Err(error) = write_pack(&pack_folder, &files, &part_file, &part_text, submission.svg.as_deref(), art_path.as_deref(), &slug) {
            rejected.issues.push(PartIssue::new("write-failed", pack_folder.display().to_string(), error.to_string()));
            return Err(rejected);
        }
    }

    return Ok(Accepted {
        part_id: definition.id.to_string(),
        is_written: !submission.is_validate_only,
        is_replaced,
        pack_version,
        files: written,
        look: serde_json::to_value(definition.look()).unwrap_or(Value::Null),
        unknowns: review.unknowns,
        warnings: rejected.warnings,
    });
}

fn is_user_pack(load: &PackLoad, folder: &Path) -> bool {
    return Path::new(&load.location) == folder;
}

/// Takes a short name or a full ID and sets the full one. Returns the short name, which names the files.
fn normalise_id(part: &mut Value, issues: &mut Vec<PartIssue>) -> Option<String> {
    let id = part.get("id")?.as_str()?.to_string();
    let prefix = format!("{USER_PACK_ID}/");
    let slug = id.strip_prefix(&prefix).unwrap_or(&id).to_string();
    let is_valid = !slug.is_empty() && slug.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !is_valid {
        issues.push(PartIssue::new("invalid-part-id", "part.id", format!("`{id}` must be lowercase letters, digits and hyphens")).fix("Name the product, such as `victron-smartshunt-500a`."));
        return None;
    }
    part["id"] = Value::String(format!("{prefix}{slug}"));
    return Some(slug);
}

fn parse_definition(part: &Value) -> Result<PartDefinition, PartIssue> {
    return serde_path_to_error::deserialize(part).map_err(|error: serde_path_to_error::Error<serde_json::Error>| {
        return PartIssue::new("part-shape", format!("part.{}", error.path()), error.inner().to_string()).fix("get_guide add-part has the shape, and docs/packs.md every field.");
    });
}

fn body_size(definition: &PartDefinition) -> BodySize {
    let body = definition.body.as_ref();
    return BodySize {
        width: body.and_then(|body| body.width.details()).map(|known| known.value.0),
        height: body.and_then(|body| body.height.details()).map(|known| known.value.0),
    };
}

fn warn_about_gaps(definition: &PartDefinition, has_drawing: bool, warnings: &mut Vec<PartIssue>) {
    if !has_drawing && definition.material.is_none() {
        warnings.push(PartIssue::new("no-drawing", "svg", "no drawing, so the part shows as a plain box").fix("Draw one from the product photo. See get_guide art."));
    }
    if has_drawing && definition.reference_image.is_none() {
        warnings.push(PartIssue::new("no-reference-image", "part.referenceImage", "no reference image, so the drawing can't be compared with the product").fix("Link the product photo you drew from, or pass referenceImagePath for the person's own photo."));
    }
}

/// A person's own photo goes into the part as a data URI, as in a project, as a pack's folder stays on this Mac
fn embed_image(part: &mut Value, key: &str, path: Option<&Path>, issues: &mut Vec<PartIssue>) {
    let Some(path) = path else {
        return;
    };
    let issue_path = format!("{key}Path");
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) => {
            issues.push(PartIssue::new("image-unreadable", issue_path, format!("can't read {}: {error}", path.display())));
            return;
        }
    };
    if bytes.len() > MAX_IMAGE_BYTES {
        issues.push(PartIssue::new("image-too-large", issue_path, format!("{} is {} KB, over the limit of {} KB", path.display(), bytes.len() / 1024, MAX_IMAGE_BYTES / 1024)).fix("Scale it down to about 1200 px wide, such as with `sips -Z 1200`."));
        return;
    }
    let Some(media_type) = image_type(&bytes) else {
        issues.push(PartIssue::new("image-not-supported", issue_path, format!("{} isn't a PNG, JPEG, WebP or GIF", path.display())));
        return;
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    part[key] = Value::String(format!("data:{media_type};base64,{encoded}"));
}

fn image_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"GIF8") {
        return Some("image/gif");
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return Some("image/webp");
    }
    return None;
}

fn read_current(folder: &Path, issues: &mut Vec<PartIssue>) -> PackFiles {
    let empty = PackFiles {
        pack: String::new(),
        port_kinds: pretty(&json!({ "domains": [], "kinds": [] })),
        parts: Vec::new(),
        art: Vec::new(),
        tables: Vec::new(),
        rules: Vec::new(),
        guide: Vec::new(),
    };
    if !folder.join("pack.json").exists() {
        return empty;
    }
    return match read_files(folder) {
        Ok(files) => files,
        Err(found) => {
            issues.extend(found.iter().map(PartIssue::from_core));
            empty
        }
    };
}

/// Adds what a submission brings to the pack's port kinds. A kind already there with other words is a conflict for the
/// core's check to name, not something to overwrite here.
fn merged_port_kinds(current: &str, added: Option<&Value>, issues: &mut Vec<PartIssue>) -> Value {
    let mut merged: Value = serde_json::from_str(current).unwrap_or_else(|_| json!({ "domains": [], "kinds": [] }));
    let Some(added) = added else {
        return merged;
    };
    let unknown_keys: Vec<&String> = added.as_object().map(|record| record.keys().filter(|key| *key != "domains" && *key != "kinds").collect()).unwrap_or_default();
    if !added.is_object() || !unknown_keys.is_empty() {
        issues.push(PartIssue::new("port-kinds-shape", "portKinds", "must be { domains, kinds }").fix("A domain is { id, name, analysis }, and a kind is { id, name, domain, connectsTo }."));
        return merged;
    }
    for key in ["domains", "kinds"] {
        let Some(items) = added.get(key).and_then(Value::as_array) else {
            continue;
        };
        let Some(list) = merged.get_mut(key).and_then(Value::as_array_mut) else {
            continue;
        };
        for item in items {
            let id = item.get("id");
            let existing = list.iter().position(|other| other.get("id") == id);
            match existing {
                Some(index) if list[index] != *item => issues.push(PartIssue::new("catalog-conflict", format!("portKinds.{key}"), format!("`{}` is already in this pack with other values", id.and_then(Value::as_str).unwrap_or_default()))),
                Some(_) => {}
                None => list.push(item.clone()),
            }
        }
    }
    return merged;
}

/// Every kind this part uses must be known, so the part connects. The message lists what there is to choose from.
fn review_port_kinds(definition: &PartDefinition, other_packs: &[Pack], port_kinds: &Value, issues: &mut Vec<PartIssue>) {
    let local: Vec<&str> = port_kinds["kinds"].as_array().map(|kinds| kinds.iter().filter_map(|kind| kind["id"].as_str()).collect()).unwrap_or_default();
    let elsewhere: Vec<&str> = other_packs.iter().flat_map(|pack| pack.port_kinds.iter().map(|kind| kind.id.as_str())).collect();
    for (index, port) in definition.ports.iter().enumerate() {
        let kind = port.kind.as_str();
        if !local.contains(&kind) && !elsewhere.contains(&kind) {
            let mut known: Vec<&str> = local.iter().chain(elsewhere.iter()).copied().collect();
            known.sort_unstable();
            known.dedup();
            issues.push(PartIssue::new("unknown-port-kind", format!("part.ports.{index}.kind"), format!("no loaded pack has the port kind `{kind}`")).fix(format!("Use one of: {}. Or bring a new one with `portKinds`.", known.join(", "))));
        }
    }
}

/// The pack's manifest after this change: one patch version up, and requiring the packs whose kinds it now uses
fn next_manifest(current: &str, definition: &PartDefinition, other_packs: &[Pack], port_kinds: &Value) -> Value {
    let mut manifest: Value = serde_json::from_str(current).unwrap_or_else(|_| {
        return json!({
            "format": yadori_core::pack::PACK_FORMAT,
            "id": USER_PACK_ID,
            "version": "1.0.0",
            "name": USER_PACK_NAME,
            "licence": "Private",
            "requires": [],
        });
    });
    if !current.is_empty() {
        let version = manifest["version"].as_str().unwrap_or("1.0.0").to_string();
        manifest["version"] = Value::String(bump_patch(&version));
    }

    let mut requires: Vec<String> = manifest["requires"].as_array().map(|items| items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let mut needed: Vec<&str> = definition.ports.iter().map(|port| port.kind.as_str()).collect();
    if let Some(kinds) = port_kinds["kinds"].as_array() {
        for kind in kinds {
            needed.extend(kind["connectsTo"].as_array().into_iter().flatten().filter_map(Value::as_str));
        }
    }
    let local: Vec<&str> = port_kinds["kinds"].as_array().map(|kinds| kinds.iter().filter_map(|kind| kind["id"].as_str()).collect()).unwrap_or_default();
    for kind in needed.into_iter().filter(|kind| !local.contains(kind)) {
        if let Some(pack) = other_packs.iter().find(|pack| pack.port_kinds.iter().any(|candidate| candidate.id.as_str() == kind)) {
            let id = pack.manifest.id.to_string();
            if !requires.contains(&id) {
                requires.push(id);
            }
        }
    }
    requires.sort();
    manifest["requires"] = json!(requires);
    return manifest;
}

fn bump_patch(version: &str) -> String {
    let mut numbers: Vec<u64> = version.split('.').filter_map(|number| number.parse().ok()).collect();
    if numbers.len() != 3 {
        return "1.0.0".to_string();
    }
    numbers[2] += 1;
    return format!("{}.{}.{}", numbers[0], numbers[1], numbers[2]);
}

fn pretty(value: &Value) -> String {
    return serde_json::to_string_pretty(value).expect("JSON values serialize") + "\n";
}

fn upsert(files: &mut Vec<PackFile>, path: &str, text: String) {
    files.retain(|file| file.path != path);
    files.push(PackFile { path: path.to_string(), text });
}

fn write_pack(folder: &Path, files: &PackFiles, part_file: &str, part_text: &str, svg: Option<&str>, art_path: Option<&str>, slug: &str) -> std::io::Result<()> {
    fs::create_dir_all(folder.join("parts"))?;
    fs::create_dir_all(folder.join("art"))?;
    // The drawing goes first, so the pack never lists a part whose drawing isn't there
    if let (Some(svg), Some(art_path)) = (svg, art_path) {
        write_atomically(&folder.join(art_path), svg)?;
    }
    write_atomically(&folder.join("port-kinds.json"), &files.port_kinds)?;
    write_atomically(&folder.join(part_file), part_text)?;
    if art_path.is_none() {
        let old = folder.join(format!("art/{slug}.svg"));
        if old.exists() {
            fs::remove_file(old)?;
        }
    }
    return write_atomically(&folder.join("pack.json"), &files.pack);
}

fn write_atomically(path: &Path, text: &str) -> std::io::Result<()> {
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&temporary, text)?;
    return fs::rename(&temporary, path);
}

/// Several agents can add parts at once, each in its own `yadori mcp` process
struct PackLock {
    path: PathBuf,
}

impl PackLock {
    fn take(folder: &Path) -> Result<Self, PartIssue> {
        let failed = |error: &std::io::Error| PartIssue::new("write-failed", folder.display().to_string(), error.to_string());
        fs::create_dir_all(folder).map_err(|error| failed(&error))?;
        let path = folder.join(format!(".{USER_PACK_ID}.lock"));
        let started = Instant::now();
        loop {
            match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(_) => return Ok(Self { path }),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    let is_stale = fs::metadata(&path).and_then(|metadata| metadata.modified()).ok().and_then(|modified| modified.elapsed().ok()).is_some_and(|age| age > LOCK_STALE);
                    if is_stale {
                        let _ = fs::remove_file(&path);
                        continue;
                    }
                    if started.elapsed() > LOCK_WAIT {
                        return Err(PartIssue::new("pack-busy", folder.display().to_string(), "another agent is writing this pack").fix("Try again in a moment."));
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(error) => return Err(failed(&error)),
            }
        }
    }
}

impl Drop for PackLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::packs::load_folder;
    use std::sync::atomic::{AtomicU32, Ordering};

    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn scratch() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-user-pack-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    fn folders(user: &Path) -> PackFolders {
        return PackFolders {
            bundled: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../packs")),
            user: Some(user.to_path_buf()),
        };
    }

    fn part() -> Value {
        return json!({
            "id": "test-shunt",
            "name": "Test shunt",
            "brand": "Test",
            "model": null,
            "category": "monitoring",
            "unit": "piece",
            "body": { "width": { "value": 120, "unit": "mm", "source": "sheet" }, "height": { "value": 46, "unit": "mm", "source": "sheet" }, "depth": null },
            "image": null,
            "referenceImage": "https://example.com/shunt.jpg",
            "ports": [{ "id": "battery", "name": "Battery", "kind": "dc-negative", "x": 10, "y": 23, "facts": {} }],
            "behaviours": [],
            "material": null,
            "price": null,
            "sources": { "sheet": { "title": "Sheet", "link": "https://example.com/sheet.pdf", "date": "2026-11-05", "access": "public" } }
        });
    }

    fn svg() -> String {
        let bolts: String = (0..8).map(|index| format!("<circle cx=\"{}\" cy=\"23\" r=\"3\"/>", 10 + index * 12)).collect();
        return format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 120 46\"><g id=\"body\"><rect width=\"120\" height=\"46\"/></g><g id=\"detail\">{bolts}</g></svg>");
    }

    fn submission() -> Submission {
        return Submission { part: part(), svg: Some(svg()), ..Submission::default() };
    }

    fn codes(rejected: &Rejected) -> Vec<&str> {
        return rejected.issues.iter().map(|issue| issue.code.as_str()).collect();
    }

    #[test]
    fn writes_a_part_the_loader_accepts() {
        let user = scratch();
        let accepted = submit(&folders(&user), submission()).unwrap();
        assert_eq!(accepted.part_id, "my-parts/test-shunt");
        assert!(accepted.is_written);
        assert_eq!(accepted.pack_version, "1.0.0");
        assert_eq!(accepted.unknowns, ["part.body.depth", "part.model", "part.price"]);
        assert_eq!(accepted.warnings, []);

        let load = load_folder(PackLoadOrigin::User, &user.join(USER_PACK_ID));
        assert_eq!(load.issues, []);
        let pack = load.pack.unwrap();
        assert_eq!(pack.parts[0].art.as_deref(), Some("art/test-shunt.svg"));
        assert_eq!(pack.manifest.requires[0].as_str(), "core-sample");
        assert!(pack.art.contains_key("art/test-shunt.svg"));
        assert!(!user.join(format!(".{USER_PACK_ID}.lock")).exists());
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn validate_only_writes_nothing() {
        let user = scratch();
        let accepted = submit(&folders(&user), Submission { is_validate_only: true, ..submission() }).unwrap();
        assert!(!accepted.is_written);
        assert!(!user.join(USER_PACK_ID).exists());
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn a_rejected_part_leaves_the_folder_as_it_was_and_reports_everything_at_once() {
        let user = scratch();
        let mut bad = part();
        bad["body"]["width"]["value"] = json!(200);
        bad["body"]["depth"] = json!({ "value": 30, "unit": "mm", "source": null });
        bad["ports"][0]["kind"] = json!("no-such-kind");
        bad["ports"][0]["x"] = json!(900);
        bad.as_object_mut().unwrap().remove("brand");
        let rejected = submit(&folders(&user), Submission { part: bad, svg: Some(svg().replace("</svg>", "<text>Logo</text></svg>")), ..Submission::default() }).unwrap_err();
        let found = codes(&rejected);
        for expected in ["unknown-not-explicit", "fact-not-sourced", "art-view-box-mismatch", "art-text", "unknown-port-kind", "port-outside-body"] {
            assert!(found.contains(&expected), "{expected} in {found:?}");
        }
        // Said once, by the check that says how to fix it
        assert_eq!(found.iter().filter(|code| **code == "unknown-port-kind").count(), 1);
        assert_eq!(found.iter().filter(|code| **code == "art-view-box-mismatch").count(), 1);
        let kind_issue = rejected.issues.iter().find(|issue| issue.code == "unknown-port-kind").unwrap();
        assert!(kind_issue.fix.as_deref().unwrap().contains("dc-positive"));
        assert_eq!(fs::read_dir(&user).unwrap().count(), 0);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn a_port_outside_the_body_is_rejected_by_the_cores_own_check() {
        let user = scratch();
        let mut bad = part();
        bad["ports"][0]["x"] = json!(500);
        let rejected = submit(&folders(&user), Submission { part: bad, svg: Some(svg()), ..Submission::default() }).unwrap_err();
        assert_eq!(codes(&rejected), ["port-outside-body"]);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn a_wrong_shape_names_the_field() {
        let user = scratch();
        let mut bad = part();
        bad["nope"] = json!(1);
        bad["unit"] = json!("piece");
        let rejected = submit(&folders(&user), Submission { part: bad, svg: Some(svg()), ..Submission::default() }).unwrap_err();
        assert_eq!(codes(&rejected), ["part-shape"]);
        assert!(rejected.issues[0].message.contains("nope"));
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn adding_twice_needs_replace_and_bumps_the_version() {
        let user = scratch();
        submit(&folders(&user), submission()).unwrap();
        let again = submit(&folders(&user), submission()).unwrap_err();
        assert_eq!(codes(&again), ["part-exists"]);
        let replaced = submit(&folders(&user), Submission { is_replacing: true, ..submission() }).unwrap();
        assert!(replaced.is_replaced);
        assert_eq!(replaced.pack_version, "1.0.1");
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn replacing_with_no_drawing_removes_the_old_one() {
        let user = scratch();
        submit(&folders(&user), submission()).unwrap();
        let replaced = submit(&folders(&user), Submission { part: part(), svg: None, is_replacing: true, ..Submission::default() }).unwrap();
        assert_eq!(replaced.warnings[0].code, "no-drawing");
        assert!(!user.join(USER_PACK_ID).join("art/test-shunt.svg").exists());
        assert!(load_folder(PackLoadOrigin::User, &user.join(USER_PACK_ID)).pack.is_some());
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn a_part_can_bring_a_kind_of_connection_nobody_has_seen() {
        let user = scratch();
        let mut new = part();
        new["ports"][0]["kind"] = json!("vedirect");
        let port_kinds = json!({ "domains": [{ "id": "comms", "name": "Communication", "analysis": null }], "kinds": [{ "id": "vedirect", "name": "VE.Direct", "domain": "comms", "connectsTo": ["vedirect"] }] });
        let accepted = submit(&folders(&user), Submission { part: new, svg: Some(svg()), port_kinds: Some(port_kinds), ..Submission::default() }).unwrap();
        assert_eq!(accepted.warnings, []);
        let pack = load_folder(PackLoadOrigin::User, &user.join(USER_PACK_ID)).pack.unwrap();
        assert_eq!(pack.port_kinds[0].id.as_str(), "vedirect");
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn a_kind_that_contradicts_a_bundled_pack_is_rejected_before_it_can_take_the_pack_down() {
        let user = scratch();
        let port_kinds = json!({ "domains": [{ "id": "dc-power", "name": "Other words", "analysis": null }], "kinds": [] });
        let rejected = submit(&folders(&user), Submission { port_kinds: Some(port_kinds), ..submission() }).unwrap_err();
        assert_eq!(codes(&rejected), ["catalog-conflict"]);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn embeds_a_persons_own_photo_and_rejects_what_isnt_one() {
        let user = scratch();
        let photo = user.join("photo.png");
        fs::write(&photo, [0x89, b'P', b'N', b'G', 1, 2, 3]).unwrap();
        let mut without_key = part();
        without_key.as_object_mut().unwrap().remove("referenceImage");
        let accepted = submit(&folders(&user), Submission { part: without_key, svg: Some(svg()), reference_image_path: Some(photo), ..Submission::default() }).unwrap();
        assert_eq!(accepted.warnings, []);
        let pack = load_folder(PackLoadOrigin::User, &user.join(USER_PACK_ID)).pack.unwrap();
        assert!(pack.parts[0].reference_image.as_deref().unwrap().starts_with("data:image/png;base64,"));

        let text = user.join("notes.txt");
        fs::write(&text, "not an image").unwrap();
        let rejected = submit(&folders(&user), Submission { image_path: Some(text), is_replacing: true, ..submission() }).unwrap_err();
        assert_eq!(codes(&rejected), ["image-not-supported"]);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn an_id_is_a_short_name() {
        let user = scratch();
        let mut bad = part();
        bad["id"] = json!("../../escape");
        let rejected = submit(&folders(&user), Submission { part: bad, svg: Some(svg()), ..Submission::default() }).unwrap_err();
        assert_eq!(codes(&rejected), ["invalid-part-id"]);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn the_lock_goes_away_when_done() {
        assert_eq!(bump_patch("1.2.3"), "1.2.4");
        assert_eq!(bump_patch("nope"), "1.0.0");
        let user = scratch();
        let lock = PackLock::take(&user).unwrap();
        assert!(user.join(format!(".{USER_PACK_ID}.lock")).exists());
        drop(lock);
        assert!(!user.join(format!(".{USER_PACK_ID}.lock")).exists());
        fs::remove_dir_all(user).unwrap();
    }
}
