//! YouTube's video links: reading a video's id from the ways its links are written, and checking an id before it goes
//! into a URL

/// The id of the YouTube video `url` links: `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/` and `/live/`,
/// also on `m.` and `music.`. `None` for any other link, or an id that isn't one.
pub fn video_id(url: &str) -> Option<String> {
    let rest = url
        .trim()
        .strip_prefix("https://")
        .or_else(|| url.trim().strip_prefix("http://"))?;
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    let path = path.split('#').next().unwrap_or("");
    let query = query.split('#').next().unwrap_or("");
    let id = match host {
        "youtu.be" => path.split('/').next().map(str::to_string),
        "youtube.com" | "m.youtube.com" | "music.youtube.com" | "youtube-nocookie.com" => {
            let mut parts = path.split('/');
            match parts.next() {
                Some("watch") => query_value(query, "v"),
                Some("shorts" | "embed" | "live" | "v") => parts.next().map(str::to_string),
                _ => None,
            }
        }
        _ => None,
    };
    return id.filter(|id| is_video_id(id));
}

/// Where a link starts the video, in whole seconds, from `t=` or `start=`: `90`, `90s` or `1h2m3s`
pub fn start_seconds(url: &str) -> Option<u32> {
    let query = url.split_once('?')?.1.split('#').next().unwrap_or("");
    let value = query_value(query, "t").or_else(|| query_value(query, "start"))?;
    if let Ok(seconds) = value.trim_end_matches('s').parse::<u32>() {
        return Some(seconds);
    }
    let mut total = 0u32;
    let mut number = String::new();
    for c in value.chars() {
        if c.is_ascii_digit() {
            number.push(c);
            continue;
        }
        let unit = match c {
            'h' => 3600,
            'm' => 60,
            's' => 1,
            _ => return None,
        };
        total = total.checked_add(number.parse::<u32>().ok()?.checked_mul(unit)?)?;
        number.clear();
    }
    return (number.is_empty() && total > 0).then_some(total);
}

/// Whether `id` is written as YouTube's video ids are: eleven letters, digits, `-` or `_`
pub fn is_video_id(id: &str) -> bool {
    return id.len() == 11
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
}

fn query_value(query: &str, key: &str) -> Option<String> {
    return query.split('&').find_map(|pair| {
        let (name, value) = pair.split_once('=')?;
        return (name == key).then(|| value.to_string());
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_id_from_every_way_a_video_is_linked() {
        let id = Some("QEcGImetsBc".to_string());
        for url in [
            "https://www.youtube.com/watch?v=QEcGImetsBc",
            "https://youtube.com/watch?feature=share&v=QEcGImetsBc&t=42",
            "https://m.youtube.com/watch?v=QEcGImetsBc#comments",
            "https://youtu.be/QEcGImetsBc?si=abc",
            "https://www.youtube.com/shorts/QEcGImetsBc",
            "https://www.youtube.com/embed/QEcGImetsBc?start=3",
            "https://www.youtube.com/live/QEcGImetsBc",
            "http://music.youtube.com/watch?v=QEcGImetsBc",
        ] {
            assert_eq!(video_id(url), id, "{url}");
        }
    }

    #[test]
    fn refuses_links_that_are_not_a_video() {
        for url in [
            "https://www.youtube.com/@channel",
            "https://www.youtube.com/watch?v=short",
            "https://www.youtube.com/watch?v=QEcGImetsB%22",
            "https://youtu.be/<script>alert",
            "https://notyoutube.com/watch?v=QEcGImetsBc",
            "https://youtube.com.evil.org/watch?v=QEcGImetsBc",
            "javascript:alert(1)",
        ] {
            assert_eq!(video_id(url), None, "{url}");
        }
    }

    #[test]
    fn reads_where_a_link_starts_the_video() {
        assert_eq!(start_seconds("https://youtu.be/QEcGImetsBc?t=42"), Some(42));
        assert_eq!(
            start_seconds("https://youtu.be/QEcGImetsBc?t=90s"),
            Some(90)
        );
        assert_eq!(
            start_seconds("https://www.youtube.com/watch?v=QEcGImetsBc&t=1h2m3s"),
            Some(3723)
        );
        assert_eq!(start_seconds("https://youtu.be/QEcGImetsBc"), None);
        assert_eq!(start_seconds("https://youtu.be/QEcGImetsBc?t=soon"), None);
    }
}
