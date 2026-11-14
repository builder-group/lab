use super::store::{self, LibraryItemDto, LibraryScope, ASSET_FILE, MANIFEST_FILE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

// A Pack is a `.marblepack` folder with any mix of themes, skins and decor:
//   pack.json                manifest: name, author, items, and `isOwn` for one made on this Mac
//   AGENTS.md                optional look notes for agents: mood, palette, which skin on what, what to avoid
//   references/              optional stills of the look, PNG or JPEG
//   themes/<id>.json         a project theme
//   assets/<id>/             a library item: manifest.json, asset.blend, preview.png
// The Packs that ship with the app are always there and the app reads them itself (pack-data.ts); this side keeps the
// imported Packs and the ones New Pack… makes, in the app's support folder (`Packs/`). Only a Pack made here changes;
// Import leaves `isOwn` out, so a Pack shared from Finder is read-only on the Mac that imports it. A project copies what it uses, so it stays portable. Each
// copy records its origin in its manifest, so a project on another Mac still names the Pack. `version` changes nothing
// in a project yet; it is kept for telling a Pack's updates apart later.

pub const PACKS_FOLDER: &str = "Packs";
pub const PACK_FILE: &str = "pack.json";
/// Optional picture of a Pack's card
const PICTURE_FILE: &str = "picture.png";
const PACK_SCHEMA: &str = "marble-pack@1";
const THEMES_FOLDER: &str = "themes";
const ASSETS_FOLDER: &str = "assets";
const AGENTS_FILE: &str = "AGENTS.md";
const REFERENCES_FOLDER: &str = "references";
const REFERENCE_EXTENSIONS: [&str; 3] = ["png", "jpg", "jpeg"];
/// The Packs that ship with the app, `BUNDLED_PACKS` in pack-data.ts: always there, so none of these IDs is imported, and
/// a folder of one an older version added is left out
pub const BUILT_IN_PACK_IDS: [&str; 4] = ["starter", "studio", "neon", "christmas"];

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackManifest {
    #[serde(rename = "$schema")]
    pub schema: String,
    /// Defaults to the name as an ID
    pub id: Option<String>,
    pub name: String,
    /// Defaults to `1.0`
    pub version: Option<String>,
    /// One line for the Pack's card
    pub description: Option<String>,
    pub author: Option<String>,
    /// Where to get it, shown when a project has items of a Pack not added on this Mac
    pub link: Option<String>,
    /// Made on this Mac with New Pack…, so its contents and notes can change
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_own: bool,
    pub items: Vec<PackItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackItem {
    pub kind: PackItemKind,
    pub id: String,
    pub label: String,
    /// Where it comes from, such as `agent`
    pub origin: Option<String>,
    /// A bundled Pack's item that the app draws itself until real assets exist: `decor:bauble-red`, `platform:gold`. It has no folder.
    pub source: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum PackItemKind {
    Theme,
    Skin,
    Decor,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackDto {
    pub id: String,
    /// Absolute folder, which Add copies a bundled Pack from
    pub path: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub link: Option<String>,
    /// Made on this Mac, so it can change
    pub is_own: bool,
    pub picture_path: Option<String>,
    /// Raw `themes/<id>.json` files, validated by the app
    pub themes_json: Vec<String>,
    pub items: Vec<LibraryItemDto>,
    /// Decor the app draws itself, by source
    pub built_in_decor: Vec<String>,
    /// The Pack's `AGENTS.md`, its look notes for agents
    pub agents_md: Option<String>,
    /// Absolute paths of its `references/` stills, by name
    pub reference_paths: Vec<String>,
}

/// A theme to write into a Pack, as JSON the app validated
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackThemeDto {
    pub id: String,
    pub json: String,
}

/// Imports a Pack folder into `root`. Importing a Pack of the same ID replaces it.
pub fn import_pack(source: &Path, root: &Path) -> Result<PackDto, String> {
    let manifest = read_manifest(source)?;
    let id = manifest_id(&manifest);
    if BUILT_IN_PACK_IDS.contains(&id.as_str()) {
        return Err(format!("{} is one of the Packs MidiMarble comes with, so it's always here. Give yours another name in its pack.json.", manifest.name));
    }
    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    let staging = root.join(format!(".{}.tmp-{}", id, nanos()));
    let result = (|| -> Result<(), String> {
        fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
        // An imported Pack is never this Mac's own, even one New Pack… made elsewhere
        let mut raw: Value = serde_json::from_str(&fs::read_to_string(source.join(PACK_FILE)).map_err(|error| error.to_string())?)
            .map_err(|error| format!("This Pack's pack.json can't be read: {}", error))?;
        if let Some(fields) = raw.as_object_mut() {
            fields.remove("isOwn");
        }
        fs::write(staging.join(PACK_FILE), pretty(&raw)).map_err(|error| error.to_string())?;
        let picture = source.join(PICTURE_FILE);
        reject_link(&picture)?;
        if picture.is_file() {
            fs::copy(&picture, staging.join(PICTURE_FILE)).map_err(|error| error.to_string())?;
        }
        let notes = source.join(AGENTS_FILE);
        reject_link(&notes)?;
        if notes.is_file() {
            fs::copy(&notes, staging.join(AGENTS_FILE)).map_err(|error| error.to_string())?;
        }
        for from in reference_files(&source.join(REFERENCES_FOLDER))? {
            let to = staging.join(REFERENCES_FOLDER);
            fs::create_dir_all(&to).map_err(|error| error.to_string())?;
            if let Some(name) = from.file_name() {
                fs::copy(&from, to.join(name)).map_err(|error| error.to_string())?;
            }
        }
        for item in &manifest.items {
            if !store::is_valid_id(&item.id) {
                return Err(format!("{} has an invalid item ID: {}", manifest.name, item.id));
            }
            if item.source.is_some() {
                continue;
            }
            if item.kind == PackItemKind::Theme {
                let from = source.join(THEMES_FOLDER).join(format!("{}.json", item.id));
                reject_link(&from)?;
                let to = staging.join(THEMES_FOLDER);
                fs::create_dir_all(&to).map_err(|error| error.to_string())?;
                fs::copy(&from, to.join(format!("{}.json", item.id)))
                    .map_err(|_| format!("{} says it holds the theme {}, but its file is missing", manifest.name, item.label))?;
                continue;
            }
            let from = source.join(ASSETS_FOLDER).join(&item.id);
            for name in [MANIFEST_FILE, ASSET_FILE, store::PREVIEW_FILE] {
                reject_link(&from.join(name))?;
            }
            let tagged = tagged_manifest(&from, &item.id, &manifest)?;
            store::copy_item(&from, &staging.join(ASSETS_FOLDER), &item.id, Some(&tagged))
                .map_err(|error| error.to_string())?;
        }
        let target = root.join(&id);
        if target.exists() {
            fs::remove_dir_all(&target).map_err(|error| error.to_string())?;
        }
        return fs::rename(&staging, &target).map_err(|error| error.to_string());
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result?;
    return read_pack(&root.join(&id), &id);
}

/// The imported Packs and this Mac's own, by name. A folder that can't be read, or one of a Pack the app comes with, is left out.
pub fn list_packs(root: &Path) -> Vec<PackDto> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut packs: Vec<PackDto> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let id = entry.file_name().to_str()?.to_string();
            if !store::is_valid_id(&id) || BUILT_IN_PACK_IDS.contains(&id.as_str()) {
                return None;
            }
            return read_pack(&entry.path(), &id).ok();
        })
        .collect();
    packs.sort_by(|a, b| a.name.cmp(&b.name));
    return packs;
}

pub fn remove_pack(root: &Path, id: &str) -> Result<(), String> {
    if !store::is_valid_id(id) {
        return Err(format!("Invalid Pack ID {}", id));
    }
    return fs::remove_dir_all(root.join(id)).map_err(|error| error.to_string());
}

/// New Pack…: an empty Pack of this Mac's own called `name`, in `root`. Returns its ID.
pub fn create_pack(root: &Path, name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A Pack needs a name".to_string());
    }
    let id = pack_id(name);
    if BUILT_IN_PACK_IDS.contains(&id.as_str()) {
        return Err(format!("{} is one of the Packs MidiMarble comes with. Give yours another name.", name));
    }
    let dir = root.join(&id);
    if dir.exists() {
        return Err(format!("A Pack called {} is already on this Mac. Give yours another name.", name));
    }
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let manifest = PackManifest {
        schema: PACK_SCHEMA.to_string(),
        id: Some(id.clone()),
        name: name.to_string(),
        version: None,
        description: None,
        author: None,
        link: None,
        is_own: true,
        items: Vec::new(),
    };
    if let Err(error) = write_manifest(&dir, &manifest) {
        let _ = fs::remove_dir_all(&dir);
        return Err(error);
    }
    return Ok(id);
}

/// Adds themes and items of the project at `package` to a Pack of this Mac's own. An item the Pack already holds by that
/// ID stays as it is; a theme of the same ID is written again.
pub fn add_to_pack(root: &Path, id: &str, package: &Path, themes: &[PackThemeDto], asset_ids: &[String]) -> Result<PackDto, String> {
    let mut manifest = own_manifest(root, id)?;
    let dir = root.join(id);
    for theme in themes {
        if !store::is_valid_id(&theme.id) {
            return Err(format!("Invalid theme ID {}", theme.id));
        }
        let value: Value = serde_json::from_str(&theme.json).map_err(|error| format!("The theme can't be read: {}", error))?;
        let label = value["name"].as_str().unwrap_or(&theme.id).to_string();
        let folder = dir.join(THEMES_FOLDER);
        fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
        fs::write(folder.join(format!("{}.json", theme.id)), &theme.json).map_err(|error| error.to_string())?;
        manifest.items.retain(|item| item.id != theme.id);
        manifest.items.push(PackItem { kind: PackItemKind::Theme, id: theme.id.clone(), label, origin: None, source: None });
    }
    for asset_id in asset_ids {
        if manifest.items.iter().any(|item| &item.id == asset_id) {
            continue;
        }
        if !store::is_valid_id(asset_id) {
            return Err(format!("Invalid item ID {}", asset_id));
        }
        let from = package.join(ASSETS_FOLDER).join(asset_id);
        let item = project_item(&from, asset_id)?;
        let target = dir.join(ASSETS_FOLDER).join(asset_id);
        // A folder the manifest doesn't list is left from a copy that stopped
        if target.exists() {
            fs::remove_dir_all(&target).map_err(|error| error.to_string())?;
        }
        let tagged = tagged_manifest(&from, asset_id, &manifest)?;
        store::copy_item(&from, &dir.join(ASSETS_FOLDER), asset_id, Some(&tagged)).map_err(|error| error.to_string())?;
        manifest.items.push(item);
    }
    write_manifest(&dir, &manifest)?;
    return read_pack(&dir, id);
}

/// Remove from Pack: a theme or item leaves a Pack of this Mac's own, with its file
pub fn remove_from_pack(root: &Path, id: &str, item_id: &str) -> Result<PackDto, String> {
    let mut manifest = own_manifest(root, id)?;
    let dir = root.join(id);
    let Some(index) = manifest.items.iter().position(|item| item.id == item_id) else {
        return Err(format!("{} holds nothing with the ID {}", manifest.name, item_id));
    };
    let item = manifest.items.remove(index);
    write_manifest(&dir, &manifest)?;
    let path = if item.kind == PackItemKind::Theme { dir.join(THEMES_FOLDER).join(format!("{}.json", item.id)) } else { dir.join(ASSETS_FOLDER).join(&item.id) };
    if path.is_dir() {
        fs::remove_dir_all(&path).map_err(|error| error.to_string())?;
    } else if path.is_file() {
        fs::remove_file(&path).map_err(|error| error.to_string())?;
    }
    return read_pack(&dir, id);
}

/// Renames a theme of a Pack of this Mac's own, in its manifest and its file
pub fn rename_pack_theme(root: &Path, id: &str, theme_id: &str, name: &str) -> Result<PackDto, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A theme needs a name".to_string());
    }
    let mut manifest = own_manifest(root, id)?;
    let dir = root.join(id);
    let Some(item) = manifest.items.iter_mut().find(|item| item.kind == PackItemKind::Theme && item.id == theme_id) else {
        return Err(format!("{} has no theme with the ID {}", manifest.name, theme_id));
    };
    item.label = name.to_string();
    let path = dir.join(THEMES_FOLDER).join(format!("{}.json", theme_id));
    let mut theme: Value = serde_json::from_str(&fs::read_to_string(&path).map_err(|error| error.to_string())?)
        .map_err(|error| format!("The theme can't be read: {}", error))?;
    theme["name"] = Value::String(name.to_string());
    fs::write(&path, pretty(&theme)).map_err(|error| error.to_string())?;
    write_manifest(&dir, &manifest)?;
    return read_pack(&dir, id);
}

/// Notes for Agents of a Pack of this Mac's own, its `AGENTS.md`; empty notes remove the file
pub fn set_pack_notes(root: &Path, id: &str, notes: &str) -> Result<PackDto, String> {
    own_manifest(root, id)?;
    let dir = root.join(id);
    let path = dir.join(AGENTS_FILE);
    let notes = notes.trim();
    if notes.is_empty() {
        if path.is_file() {
            fs::remove_file(&path).map_err(|error| error.to_string())?;
        }
    } else {
        fs::write(&path, format!("{}\n", notes)).map_err(|error| error.to_string())?;
    }
    return read_pack(&dir, id);
}

/// The manifest of a Pack this Mac made, the only kind that changes
fn own_manifest(root: &Path, id: &str) -> Result<PackManifest, String> {
    if !store::is_valid_id(id) {
        return Err(format!("Invalid Pack ID {}", id));
    }
    if BUILT_IN_PACK_IDS.contains(&id) {
        return Err("This Pack comes with MidiMarble, so it isn't yours to change. New Pack… makes one that is.".to_string());
    }
    let dir = root.join(id);
    if !dir.join(PACK_FILE).is_file() {
        return Err(format!("No Pack with the ID {} is on this Mac", id));
    }
    let manifest = read_manifest(&dir)?;
    if !manifest.is_own {
        return Err(format!("{} was imported, so it isn't yours to change. New Pack… makes one that is.", manifest.name));
    }
    return Ok(manifest);
}

fn write_manifest(dir: &Path, manifest: &PackManifest) -> Result<(), String> {
    let json = serde_json::to_string_pretty(manifest).map_err(|error| error.to_string())?;
    return fs::write(dir.join(PACK_FILE), format!("{}\n", json)).map_err(|error| error.to_string());
}

/// A project item as a Pack lists it, by its manifest's role and label
fn project_item(dir: &Path, id: &str) -> Result<PackItem, String> {
    let json = fs::read_to_string(dir.join(MANIFEST_FILE)).map_err(|_| format!("{} isn't in this project's library", id))?;
    let value: Value = serde_json::from_str(&json).map_err(|error| format!("{}'s manifest can't be read: {}", id, error))?;
    let label = value["label"].as_str().unwrap_or(id).to_string();
    let kind = match value["role"].as_str() {
        Some("skin") => PackItemKind::Skin,
        Some("decoration") => PackItemKind::Decor,
        _ => return Err(format!("{} isn't a skin or decor item; a Pack holds themes, skins and decor", label)),
    };
    return Ok(PackItem { kind, id: id.to_string(), label, origin: value["origin"].as_str().map(str::to_string), source: None });
}

/// Copies a Pack's item into the project's library. The item already copied from this Pack is reused; another item
/// with that ID keeps it, and this one takes a free ID. Returns the project's item.
pub fn copy_into_project(source: &Path, assets: &Path, id: &str) -> Result<LibraryItemDto, String> {
    let pack = pack_of(source);
    let mut target_id = id.to_string();
    let mut suffix = 1;
    while assets.join(&target_id).exists() {
        if pack.is_some() && pack_of(&assets.join(&target_id)) == pack {
            return Ok(store::item(&assets.join(&target_id), &target_id, LibraryScope::Project));
        }
        suffix += 1;
        target_id = format!("{}-{}", id, suffix);
    }
    let manifest = fs::read_to_string(source.join(MANIFEST_FILE)).map_err(|error| error.to_string())?;
    let mut value: Value = serde_json::from_str(&manifest).map_err(|error| error.to_string())?;
    value["id"] = Value::String(target_id.clone());
    let target = store::copy_item(source, assets, &target_id, Some(&pretty(&value)))
        .map_err(|error| error.to_string())?;
    return Ok(store::item(&target, &target_id, LibraryScope::Project));
}

fn read_pack(dir: &Path, id: &str) -> Result<PackDto, String> {
    let manifest = read_manifest(dir)?;
    let mut themes_json = Vec::new();
    let mut items = Vec::new();
    let mut built_in_decor = Vec::new();
    for item in &manifest.items {
        if let Some(source) = &item.source {
            // A theme or skin the app draws itself needs nothing from here; the Starter Pack's are read in the app
            if item.kind == PackItemKind::Decor {
                built_in_decor.push(source.clone());
            }
        } else if item.kind == PackItemKind::Theme {
            let path = dir.join(THEMES_FOLDER).join(format!("{}.json", item.id));
            themes_json.push(fs::read_to_string(path).map_err(|error| error.to_string())?);
        } else {
            let mut listed = store::item(&dir.join(ASSETS_FOLDER).join(&item.id), &item.id, LibraryScope::Pack);
            listed.pack_id = Some(id.to_string());
            items.push(listed);
        }
    }
    return Ok(PackDto {
        id: id.to_string(),
        path: dir.display().to_string(),
        version: manifest_version(&manifest),
        name: manifest.name,
        description: manifest.description,
        author: manifest.author,
        link: manifest.link,
        is_own: manifest.is_own,
        picture_path: dir.join(PICTURE_FILE).is_file().then(|| dir.join(PICTURE_FILE).display().to_string()),
        themes_json,
        items,
        built_in_decor,
        agents_md: fs::read_to_string(dir.join(AGENTS_FILE)).ok(),
        reference_paths: reference_files(&dir.join(REFERENCES_FOLDER))
            .unwrap_or_default()
            .into_iter()
            .map(|path| path.display().to_string())
            .collect(),
    });
}

/// The stills in a Pack's `references/` folder by name, none without one. A link among them is refused.
fn reference_files(folder: &Path) -> Result<Vec<PathBuf>, String> {
    let Ok(entries) = fs::read_dir(folder) else {
        return Ok(Vec::new());
    };
    let mut files = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        let is_still = path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| REFERENCE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()));
        if !is_still {
            continue;
        }
        reject_link(&path)?;
        if path.is_file() {
            files.push(path);
        }
    }
    files.sort();
    return Ok(files);
}

fn read_manifest(dir: &Path) -> Result<PackManifest, String> {
    let path = dir.join(PACK_FILE);
    reject_link(&path)?;
    let json = fs::read_to_string(&path).map_err(|_| format!("{} isn't a MidiMarble Pack. Choose a folder with a pack.json.", dir.file_name().map_or_else(|| dir.display().to_string(), |name| name.to_string_lossy().into_owned())))?;
    let manifest: PackManifest =
        serde_json::from_str(&json).map_err(|error| format!("This Pack's pack.json can't be read: {}", error))?;
    check_manifest(&manifest)?;
    return Ok(manifest);
}

fn check_manifest(manifest: &PackManifest) -> Result<(), String> {
    if manifest.schema != PACK_SCHEMA {
        return Err(format!("This Pack needs a newer MidiMarble ({})", manifest.schema));
    }
    if manifest.name.trim().is_empty() {
        return Err("A Pack needs a name".to_string());
    }
    return Ok(());
}

/// An item's manifest carrying its origin, which still names the Pack on a Mac that doesn't have it
fn tagged_manifest(dir: &Path, id: &str, pack: &PackManifest) -> Result<String, String> {
    let json = fs::read_to_string(dir.join(MANIFEST_FILE)).map_err(|_| format!("{} has no manifest.json", id))?;
    let mut value: Value = serde_json::from_str(&json).map_err(|error| format!("{}'s manifest can't be read: {}", id, error))?;
    if !value.is_object() {
        return Err(format!("{}'s manifest can't be read", id));
    }
    let mut origin = serde_json::json!({
        "packId": manifest_id(pack),
        "packName": pack.name,
        "version": manifest_version(pack),
    });
    if let Some(author) = &pack.author {
        origin["author"] = Value::String(author.clone());
    }
    if let Some(link) = &pack.link {
        origin["link"] = Value::String(link.clone());
    }
    value["pack"] = origin;
    return Ok(pretty(&value));
}

fn pack_of(item: &Path) -> Option<String> {
    let json = fs::read_to_string(item.join(MANIFEST_FILE)).ok()?;
    let value: Value = serde_json::from_str(&json).ok()?;
    return value["pack"]["packId"].as_str().map(str::to_string);
}

fn pretty(value: &Value) -> String {
    return format!("{}\n", serde_json::to_string_pretty(value).unwrap_or_default());
}

fn manifest_id(manifest: &PackManifest) -> String {
    return match &manifest.id {
        Some(id) if store::is_valid_id(id) => id.clone(),
        _ => pack_id(&manifest.name),
    };
}

fn manifest_version(manifest: &PackManifest) -> String {
    return manifest.version.clone().unwrap_or_else(|| "1.0".to_string());
}

fn pack_id(name: &str) -> String {
    let slug: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').chars().take(56).collect::<String>();
    return if slug.is_empty() { "pack".to_string() } else { slug };
}

/// A Pack comes from elsewhere, so a link in it must not pull in files from outside it
fn reject_link(path: &Path) -> Result<(), String> {
    let is_link = fs::symlink_metadata(path).map(|meta| meta.file_type().is_symlink()).unwrap_or(false);
    if is_link {
        return Err(format!("{} is a link, which a Pack can't hold", path.display()));
    }
    return Ok(());
}

fn nanos() -> u128 {
    return SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or_default();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temporary_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("mm-pack-{}-{}", name, nanos()));
        fs::create_dir_all(&root).unwrap();
        return root;
    }

    fn write_item(assets: &Path, id: &str, extra: Value) {
        let dir = assets.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(ASSET_FILE), b"BLENDER").unwrap();
        let mut manifest = json!({ "$schema": "marble-asset@1", "id": id, "label": id, "role": "decoration" });
        for (key, value) in extra.as_object().unwrap() {
            manifest[key] = value.clone();
        }
        fs::write(dir.join(MANIFEST_FILE), manifest.to_string()).unwrap();
    }

    fn manifest(name: &str) -> String {
        return json!({
            "$schema": PACK_SCHEMA,
            "name": name,
            "version": "2.1",
            "description": "A cozy film",
            "author": "Ann",
            "link": "https://example.com/christmas",
            "items": [
                { "kind": "theme", "id": "cozy", "label": "Cozy" },
                { "kind": "decor", "id": "bauble", "label": "Bauble", "origin": "agent" }
            ]
        })
        .to_string();
    }

    /// A Pack folder as someone shares it, with a theme, a decor item and notes
    fn exported(root: &Path, name: &str) -> PathBuf {
        let pack = root.join(format!("{}.marblepack", name));
        write_item(&pack.join(ASSETS_FOLDER), "bauble", json!({}));
        fs::create_dir_all(pack.join(THEMES_FOLDER)).unwrap();
        fs::write(pack.join("themes/cozy.json"), "{\"name\":\"Cozy\"}").unwrap();
        fs::write(pack.join(PACK_FILE), manifest(name)).unwrap();
        fs::write(pack.join(AGENTS_FILE), "Warm and cozy.\n").unwrap();
        return pack;
    }

    #[test]
    fn imports_and_lists_a_pack() {
        let root = temporary_root("roundtrip");
        let pack = exported(&root, "Winter");
        // A Pack author adds stills by hand; what isn't one stays behind
        fs::create_dir_all(pack.join(REFERENCES_FOLDER)).unwrap();
        fs::write(pack.join("references/wide.png"), b"PNG").unwrap();
        fs::write(pack.join("references/notes.txt"), b"x").unwrap();

        let library = root.join(PACKS_FOLDER);
        let imported = import_pack(&pack, &library).unwrap();
        assert_eq!(imported.agents_md.as_deref(), Some("Warm and cozy.\n"));
        assert_eq!(imported.reference_paths.len(), 1);
        assert!(imported.reference_paths[0].ends_with("winter/references/wide.png"));
        assert_eq!(imported.id, "winter");
        assert_eq!(imported.author.as_deref(), Some("Ann"));
        assert_eq!(imported.description.as_deref(), Some("A cozy film"));
        assert_eq!(imported.themes_json, ["{\"name\":\"Cozy\"}"]);
        assert_eq!(imported.items[0].pack_id.as_deref(), Some("winter"));
        let item: Value = serde_json::from_str(imported.items[0].manifest_json.as_ref().unwrap()).unwrap();
        assert_eq!(item["pack"], json!({ "packId": "winter", "packName": "Winter", "version": "2.1", "author": "Ann", "link": "https://example.com/christmas" }));
        assert_eq!(imported.version, "2.1");
        assert_eq!(imported.link.as_deref(), Some("https://example.com/christmas"));

        // Several Packs live side by side; the same name replaces
        let second = exported(&root, "Autumn");
        import_pack(&second, &library).unwrap();
        import_pack(&pack, &library).unwrap();
        let names: Vec<String> = list_packs(&library).into_iter().map(|pack| pack.name).collect();
        assert_eq!(names, ["Autumn", "Winter"]);

        remove_pack(&library, "autumn").unwrap();
        assert_eq!(list_packs(&library).len(), 1);
        assert!(remove_pack(&library, "../x").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn makes_and_fills_a_pack_of_its_own() {
        let root = temporary_root("own");
        let library = root.join(PACKS_FOLDER);
        let package = root.join("Film.marble");
        write_item(&package.join(ASSETS_FOLDER), "gold-copy", json!({ "role": "skin", "label": "Gold Copy", "origin": "copy" }));
        write_item(&package.join(ASSETS_FOLDER), "lantern", json!({ "label": "Lantern", "origin": "agent" }));
        write_item(&package.join(ASSETS_FOLDER), "caption", json!({ "role": "text" }));

        let id = create_pack(&library, " My Looks ").unwrap();
        assert_eq!(id, "my-looks");
        assert!(create_pack(&library, "My Looks").unwrap_err().contains("already"));
        assert!(create_pack(&library, "Studio").unwrap_err().contains("comes with"));

        let theme = PackThemeDto { id: "theme-1".to_string(), json: "{\"name\":\"Night\"}".to_string() };
        let pack = add_to_pack(&library, &id, &package, &[theme], &["gold-copy".to_string(), "lantern".to_string()]).unwrap();
        assert!(pack.is_own);
        assert_eq!(pack.themes_json, ["{\"name\":\"Night\"}"]);
        assert_eq!(pack.items.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["gold-copy", "lantern"]);
        // A copy names the Pack, as an imported one's items do
        let copied: Value = serde_json::from_str(pack.items[0].manifest_json.as_ref().unwrap()).unwrap();
        assert_eq!(copied["pack"]["packName"], "My Looks");
        // Adding again keeps one of each; a text item isn't a Pack's
        assert_eq!(add_to_pack(&library, &id, &package, &[], &["lantern".to_string()]).unwrap().items.len(), 2);
        assert!(add_to_pack(&library, &id, &package, &[], &["caption".to_string()]).unwrap_err().contains("skin or decor"));

        let renamed = rename_pack_theme(&library, &id, "theme-1", "Late Night").unwrap();
        let theme: Value = serde_json::from_str(&renamed.themes_json[0]).unwrap();
        assert_eq!(theme["name"], "Late Night");
        let noted = set_pack_notes(&library, &id, "Dark and warm.").unwrap();
        assert_eq!(noted.agents_md.as_deref(), Some("Dark and warm.\n"));
        assert!(set_pack_notes(&library, &id, "  ").unwrap().agents_md.is_none());

        let removed = remove_from_pack(&library, &id, "lantern").unwrap();
        assert_eq!(removed.items.len(), 1);
        assert!(!library.join("my-looks/assets/lantern").exists());
        let removed = remove_from_pack(&library, &id, "theme-1").unwrap();
        assert!(removed.themes_json.is_empty());
        assert!(remove_from_pack(&library, &id, "theme-1").is_err());
        assert_eq!(list_packs(&library).len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_a_pack_of_its_own_changes() {
        let root = temporary_root("not-own");
        let library = root.join(PACKS_FOLDER);
        let package = root.join("Film.marble");
        write_item(&package.join(ASSETS_FOLDER), "lantern", json!({}));
        let imported = import_pack(&exported(&root, "Winter"), &library).unwrap();
        assert!(!imported.is_own);
        let refusal = add_to_pack(&library, "winter", &package, &[], &["lantern".to_string()]).unwrap_err();
        assert!(refusal.contains("isn't yours"), "{}", refusal);
        assert!(remove_from_pack(&library, "winter", "bauble").unwrap_err().contains("isn't yours"));
        assert!(rename_pack_theme(&library, "winter", "cozy", "Warm").unwrap_err().contains("isn't yours"));
        assert!(set_pack_notes(&library, "winter", "x").unwrap_err().contains("isn't yours"));
        assert!(set_pack_notes(&library, "studio", "x").unwrap_err().contains("comes with"));

        // A Pack made on another Mac comes in read-only
        let made = create_pack(&root.join("elsewhere"), "Shared").unwrap();
        let shared = import_pack(&root.join("elsewhere").join(made), &library).unwrap();
        assert!(!shared.is_own);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_built_in_packs_are_never_imported_or_listed() {
        let bundled = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../packs");
        let root = temporary_root("built-in");
        let library = root.join(PACKS_FOLDER);
        for name in ["Starter", "Studio", "Neon", "Christmas"] {
            let error = import_pack(&bundled.join(format!("{}.marblepack", name)), &library).unwrap_err();
            assert!(error.contains("comes with"), "{}", error);
        }
        // A folder an older version added stays on disk but out of the list
        fs::create_dir_all(library.join("studio")).unwrap();
        fs::copy(bundled.join("Studio.marblepack").join(PACK_FILE), library.join("studio").join(PACK_FILE)).unwrap();
        assert!(list_packs(&library).is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_what_is_not_a_pack() {
        let root = temporary_root("reject");
        let library = root.join(PACKS_FOLDER);
        assert!(import_pack(&root.join("nothing"), &library).is_err());

        let wrong = root.join("Wrong.marblepack");
        fs::create_dir_all(&wrong).unwrap();
        fs::write(wrong.join(PACK_FILE), json!({ "$schema": "marble-pack@9", "name": "X", "items": [] }).to_string()).unwrap();
        assert!(import_pack(&wrong, &library).unwrap_err().contains("newer"));

        let escaping = root.join("Escaping.marblepack");
        fs::create_dir_all(&escaping).unwrap();
        fs::write(escaping.join(PACK_FILE), json!({ "$schema": PACK_SCHEMA, "name": "X", "items": [{ "kind": "decor", "id": "../../x", "label": "x" }] }).to_string()).unwrap();
        assert!(import_pack(&escaping, &library).unwrap_err().contains("invalid"));

        let linked = exported(&root, "Linked");
        let asset = linked.join("assets/bauble").join(ASSET_FILE);
        fs::remove_file(&asset).unwrap();
        std::os::unix::fs::symlink("/etc/hosts", &asset).unwrap();
        assert!(import_pack(&linked, &library).unwrap_err().contains("link"));
        assert!(list_packs(&library).is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_into_a_project_once_and_keeps_other_items() {
        let root = temporary_root("project");
        let assets = root.join("project/assets");
        write_item(&assets, "bauble", json!({}));
        let source = root.join("packs/christmas/assets");
        write_item(&source, "bauble", json!({ "pack": { "packId": "christmas", "packName": "Christmas", "version": "1.0" } }));

        let copied = copy_into_project(&source.join("bauble"), &assets, "bauble").unwrap();
        assert_eq!(copied.id, "bauble-2");
        let manifest: Value = serde_json::from_str(copied.manifest_json.as_ref().unwrap()).unwrap();
        assert_eq!(manifest["id"], "bauble-2");
        assert_eq!(manifest["pack"]["packName"], "Christmas");

        // Using it again finds the copy
        let again = copy_into_project(&source.join("bauble"), &assets, "bauble").unwrap();
        assert_eq!(again.id, "bauble-2");
        fs::remove_dir_all(root).unwrap();
    }
}
