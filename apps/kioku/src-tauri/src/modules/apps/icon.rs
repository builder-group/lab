//! An app's icon as the window draws it: the manifest's emoji, or its image read from the app's folder and handed over
//! as a `data:` URL, so the window shows it without reaching into the workspace's hidden folder and before the person
//! allowed the app. An image over `MAX_BYTES` isn't handed over, and the window draws the app's initial instead.
//! `findings` tells `check_app` what is off about the image: too large, or not square.

use kioku_format::apps::{icon_image, is_emoji, Manifest};
use serde::Serialize;
use std::fs;
use std::path::Path;

/// The largest image the window takes as an icon; a 512×512 PNG is well under it
pub const MAX_BYTES: u64 = 256 * 1024;

/// An app's icon, `None` on `AppInfo` when it has none the window can draw, which then draws the app's initial
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum AppIcon {
    Emoji {
        emoji: String,
    },
    /// The image as a `data:` URL
    Image {
        url: String,
    },
}

/// The icon the manifest names, read from the app's folder `folder` for an image
pub fn resolve(folder: &Path, manifest: Option<&Manifest>) -> Option<AppIcon> {
    let icon = manifest?.icon.as_deref()?;
    if is_emoji(icon) {
        return Some(AppIcon::Emoji {
            emoji: icon.to_string(),
        });
    }
    let mime = icon_image(icon)?;
    let path = folder.join(icon);
    if fs::metadata(&path).ok()?.len() > MAX_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    return Some(AppIcon::Image {
        url: format!("data:{mime};base64,{}", base64(&bytes)),
    });
}

/// What `check_app` says about the icon's image: missing is a problem of the manifest's, see `read_manifest`; here, an
/// image too large to show or not square
pub fn findings(folder: &Path, manifest: &Manifest) -> Vec<String> {
    let Some(icon) = manifest
        .icon
        .as_deref()
        .filter(|icon| icon_image(icon).is_some())
    else {
        return Vec::new();
    };
    let Ok(bytes) = fs::read(folder.join(icon)) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    if bytes.len() as u64 > MAX_BYTES {
        found.push(format!(
            "is {} KB, and an icon over {} KB isn't shown, so Kioku draws the app's initial; save it smaller, such as 256×256",
            bytes.len() / 1024,
            MAX_BYTES / 1024
        ));
    }
    match size(&bytes) {
        Some((width, height)) if width != height => found.push(format!(
            "is {width}×{height}; an icon is square, such as 256×256, or it shows with empty bands beside it"
        )),
        None => found.push(
            "doesn't read as a PNG, SVG or WebP image with a size; Kioku may not draw it".to_string(),
        ),
        Some(_) => {}
    }
    return found;
}

/// An image's width and height from its header: a PNG's, a WebP's, or an SVG's `width` and `height`, else its
/// `viewBox`
pub fn size(bytes: &[u8]) -> Option<(u32, u32)> {
    let be = |at: usize| -> Option<u32> {
        Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
    };
    let le24 = |at: usize| -> Option<u32> {
        let b = bytes.get(at..at + 3)?;
        Some(u32::from(b[0]) | u32::from(b[1]) << 8 | u32::from(b[2]) << 16)
    };
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some((be(16)?, be(20)?));
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return match bytes.get(12..16)? {
            b"VP8 " => {
                let w = u16::from_le_bytes(bytes.get(26..28)?.try_into().ok()?) & 0x3fff;
                let h = u16::from_le_bytes(bytes.get(28..30)?.try_into().ok()?) & 0x3fff;
                Some((u32::from(w), u32::from(h)))
            }
            b"VP8L" => {
                let b = bytes.get(21..25)?;
                let bits = u32::from_le_bytes(b.try_into().ok()?);
                Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
            }
            b"VP8X" => Some((le24(24)? + 1, le24(27)? + 1)),
            _ => None,
        };
    }
    let text = std::str::from_utf8(bytes).ok()?;
    let start = text.find("<svg")?;
    let tag = &text[start..start + text[start..].find('>')?];
    let number = |name: &str| -> Option<f64> {
        let value = attribute(tag, name)?;
        value.trim_end_matches("px").trim().parse().ok()
    };
    if let (Some(w), Some(h)) = (number("width"), number("height")) {
        return Some((w.round() as u32, h.round() as u32));
    }
    let view: Vec<f64> = attribute(tag, "viewBox")?
        .split([' ', ','])
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse().ok())
        .collect();
    return match view[..] {
        [_, _, w, h] => Some((w.round() as u32, h.round() as u32)),
        _ => None,
    };
}

/// The value of the attribute `name` in an element's opening tag
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut rest = tag;
    while let Some(at) = rest.find(name) {
        let before = rest[..at].chars().last();
        let after = rest[at + name.len()..].trim_start();
        rest = &rest[at + name.len()..];
        if !before.is_some_and(char::is_whitespace) {
            continue;
        }
        let Some(value) = after.strip_prefix('=') else {
            continue;
        };
        let value = value.trim_start();
        let quote = value.chars().next().filter(|c| *c == '"' || *c == '\'')?;
        let value = &value[1..];
        return Some(&value[..value.find(quote)?]);
    }
    return None;
}

/// Standard base64 with padding, for the `data:` URL
fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = u32::from(chunk[0]) << 16
            | u32::from(*chunk.get(1).unwrap_or(&0)) << 8
            | u32::from(*chunk.get(2).unwrap_or(&0));
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n as usize & 63] as char
        } else {
            '='
        });
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_size_of_a_png_webp_or_svg() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend(64u32.to_be_bytes());
        png.extend(48u32.to_be_bytes());
        assert_eq!(size(&png), Some((64, 48)));
        let svg = br#"<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path/></svg>"#;
        assert_eq!(size(svg), Some((24, 24)));
        let sized = br#"<svg stroke-width="2" width="32px" height='16'></svg>"#;
        assert_eq!(size(sized), Some((32, 16)));
        let mut webp = b"RIFF\0\0\0\0WEBPVP8X\0\0\0\0\0\0\0\0".to_vec();
        webp.extend([127, 0, 0, 63, 0, 0]);
        assert_eq!(size(&webp), Some((128, 64)));
        assert_eq!(size(b"not an image"), None);
    }

    #[test]
    fn encodes_base64_as_the_standard_does() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn resolves_an_emoji_or_an_image_and_says_what_is_off() {
        let dir = tempfile::tempdir().unwrap();
        let with = |icon: &str| Manifest {
            icon: Some(icon.to_string()),
            ..Manifest::default()
        };
        assert_eq!(
            resolve(dir.path(), Some(&with("🔥"))),
            Some(AppIcon::Emoji {
                emoji: "🔥".to_string()
            })
        );
        assert_eq!(resolve(dir.path(), Some(&with("icon.png"))), None);
        fs::write(
            dir.path().join("icon.svg"),
            r#"<svg viewBox="0 0 20 10"></svg>"#,
        )
        .unwrap();
        let Some(AppIcon::Image { url }) = resolve(dir.path(), Some(&with("icon.svg"))) else {
            panic!("no image");
        };
        assert!(url.starts_with("data:image/svg+xml;base64,"));
        let found = findings(dir.path(), &with("icon.svg"));
        assert_eq!(found.len(), 1);
        assert!(found[0].contains("20×10"), "{found:?}");
    }
}
