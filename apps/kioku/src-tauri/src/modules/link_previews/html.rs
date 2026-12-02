//! What a web page says about itself in its `<head>`: Open Graph and Twitter tags, `<title>`, the description and
//! icons. A small reader of tags and attributes rather than an HTML parser, since only the head's flat tags matter.

/// A page's metadata as written, each value decoded and trimmed, links still as written
#[derive(Debug, Default, PartialEq)]
pub struct PageMeta {
    pub title: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    /// The page's icons, best first: one with a size close to 32px before the rest
    pub icons: Vec<String>,
    pub site: Option<String>,
}

/// Reads the metadata of `html`, looking no further than the end of its head
pub fn page_meta(html: &str) -> PageMeta {
    let head = head_of(html);
    let mut og = Tags::default();
    let mut twitter = Tags::default();
    let mut description = None;
    let mut title = None;
    let mut icons: Vec<(u32, String)> = Vec::new();
    let mut at = 0;
    while let Some(open) = head[at..].find('<').map(|i| at + i) {
        let rest = &head[open + 1..];
        let name_end = rest
            .find(|c: char| c.is_whitespace() || c == '>' || c == '/')
            .unwrap_or(rest.len());
        let name = rest[..name_end].to_ascii_lowercase();
        let Some(close) = tag_end(rest) else {
            break;
        };
        let attrs = attributes(&rest[name_end..close]);
        at = open + 1 + close + 1;
        match name.as_str() {
            "meta" => {
                let key = attr(&attrs, "property")
                    .or_else(|| attr(&attrs, "name"))
                    .map(|key| key.to_ascii_lowercase());
                let Some(value) = attr(&attrs, "content").map(|content| text(&content)) else {
                    continue;
                };
                match key.as_deref() {
                    Some("og:title") => og.title.get_or_insert(value),
                    Some("og:description") => og.description.get_or_insert(value),
                    Some("og:image" | "og:image:url" | "og:image:secure_url") => {
                        og.image.get_or_insert(value)
                    }
                    Some("og:site_name") => og.site.get_or_insert(value),
                    Some("twitter:title") => twitter.title.get_or_insert(value),
                    Some("twitter:description") => twitter.description.get_or_insert(value),
                    Some("twitter:image" | "twitter:image:src") => {
                        twitter.image.get_or_insert(value)
                    }
                    Some("description") => description.get_or_insert(value),
                    _ => continue,
                };
            }
            "link" => {
                let rel = attr(&attrs, "rel").unwrap_or_default().to_ascii_lowercase();
                let is_icon = rel.split_whitespace().any(|r| r == "icon")
                    || rel.split_whitespace().any(|r| r == "apple-touch-icon");
                if let (true, Some(href)) = (is_icon, attr(&attrs, "href")) {
                    let size = attr(&attrs, "sizes")
                        .and_then(|sizes| {
                            let first = sizes.split_whitespace().next()?.to_ascii_lowercase();
                            return first.split('x').next()?.parse::<u32>().ok();
                        })
                        .unwrap_or(if rel.contains("apple-touch-icon") {
                            180
                        } else {
                            16
                        });
                    icons.push((size, text(&href)));
                }
            }
            "title" if title.is_none() => {
                let inner = &head[at..];
                let end = inner
                    .to_ascii_lowercase()
                    .find("</title")
                    .unwrap_or(inner.len());
                title = Some(text(&inner[..end]));
                at += end;
            }
            // Scripts and styles may hold `<` that isn't a tag
            "script" | "style" => {
                let lower = head[at..].to_ascii_lowercase();
                at += lower.find(&format!("</{name}")).unwrap_or(lower.len());
            }
            _ => {}
        }
    }
    // Closest to 32px first, as a 16px card icon drawn at twice the density wants
    icons.sort_by_key(|(size, _)| size.abs_diff(32));
    let pick = |first: Option<String>, second: Option<String>, third: Option<String>| {
        return [first, second, third]
            .into_iter()
            .flatten()
            .find(|value| !value.is_empty());
    };
    return PageMeta {
        title: pick(og.title, twitter.title, title),
        description: pick(og.description, twitter.description, description),
        image: pick(og.image, twitter.image, None),
        icons: icons.into_iter().map(|(_, href)| href).collect(),
        site: og.site.filter(|site| !site.is_empty()),
    };
}

#[derive(Default)]
struct Tags {
    title: Option<String>,
    description: Option<String>,
    image: Option<String>,
    site: Option<String>,
}

/// The part of `html` before `</head>` or `<body`, or all of it
fn head_of(html: &str) -> &str {
    let lower = html.to_ascii_lowercase();
    let end = [lower.find("</head"), lower.find("<body")]
        .into_iter()
        .flatten()
        .min()
        .unwrap_or(html.len());
    // `to_ascii_lowercase` keeps every byte where it was, so the index is one of `html`'s
    return &html[..end];
}

/// Where a tag's `>` is, past any quoted attribute value holding one
fn tag_end(rest: &str) -> Option<usize> {
    let mut quote = None;
    for (i, c) in rest.char_indices() {
        match (quote, c) {
            (None, '"' | '\'') => quote = Some(c),
            (Some(q), _) if q == c => quote = None,
            (None, '>') => return Some(i),
            _ => {}
        }
    }
    return None;
}

/// A tag's attributes, names lowercased, values as written: `a="x"`, `a='x'`, `a=x` or `a`
fn attributes(source: &str) -> Vec<(String, String)> {
    let mut found = Vec::new();
    let mut chars = source.char_indices().peekable();
    while let Some((start, c)) = chars.next() {
        if c.is_whitespace() || c == '/' {
            continue;
        }
        let mut end = start + c.len_utf8();
        while let Some(&(i, c)) = chars.peek() {
            if c.is_whitespace() || c == '=' || c == '/' {
                break;
            }
            end = i + c.len_utf8();
            chars.next();
        }
        let name = source[start..end].to_ascii_lowercase();
        while chars.peek().is_some_and(|(_, c)| c.is_whitespace()) {
            chars.next();
        }
        if chars.peek().is_none_or(|(_, c)| *c != '=') {
            found.push((name, String::new()));
            continue;
        }
        chars.next();
        while chars.peek().is_some_and(|(_, c)| c.is_whitespace()) {
            chars.next();
        }
        let value = match chars.peek().copied() {
            Some((i, q)) if q == '"' || q == '\'' => {
                chars.next();
                let from = i + 1;
                let mut to = source.len();
                for (j, c) in chars.by_ref() {
                    if c == q {
                        to = j;
                        break;
                    }
                }
                &source[from..to.max(from)]
            }
            Some((i, _)) => {
                let mut to = source.len();
                while let Some(&(j, c)) = chars.peek() {
                    if c.is_whitespace() {
                        to = j;
                        break;
                    }
                    chars.next();
                }
                &source[i..to]
            }
            None => "",
        };
        found.push((name, value.to_string()));
    }
    return found;
}

fn attr(attrs: &[(String, String)], name: &str) -> Option<String> {
    return attrs
        .iter()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.clone());
}

/// Text as a person reads it: entities decoded, runs of white space one space, no white space at its ends
pub fn text(raw: &str) -> String {
    let decoded = decode_entities(raw);
    return decoded.split_whitespace().collect::<Vec<_>>().join(" ");
}

/// Decodes the named entities pages use in titles and `&#…;` numbers; anything else stays as written
fn decode_entities(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        let end = after.find(';').filter(|&end| end <= 10);
        let decoded = end.and_then(|end| {
            let name = &after[..end];
            let number = |digits: &str, radix| u32::from_str_radix(digits, radix).ok();
            let c = match name {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                "ndash" => Some('–'),
                "mdash" => Some('—'),
                "hellip" => Some('…'),
                "rsquo" => Some('’'),
                "lsquo" => Some('‘'),
                "rdquo" => Some('”'),
                "ldquo" => Some('“'),
                _ if name.starts_with("#x") || name.starts_with("#X") => {
                    number(&name[2..], 16).and_then(char::from_u32)
                }
                _ if name.starts_with('#') => number(&name[1..], 10).and_then(char::from_u32),
                _ => None,
            };
            return c.map(|c| (c, end));
        });
        match decoded {
            Some((c, end)) => {
                out.push(c);
                rest = &after[end + 1..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    return out;
}

/// `href` as an absolute URL against the page at `base`: absolute, `//host/…`, `/path` or relative. `None` for a
/// scheme other than http and https, such as `data:`.
pub fn absolute(base: &str, href: &str) -> Option<String> {
    let href = href.trim();
    if href.is_empty() {
        return None;
    }
    let lower = href.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return Some(href.to_string());
    }
    let (scheme, after) = base.split_once("://")?;
    if href.starts_with("//") {
        return Some(format!("{scheme}:{href}"));
    }
    if lower
        .split(['/', '?', '#'])
        .next()
        .is_some_and(|first| first.contains(':'))
    {
        return None;
    }
    let host_end = after.find('/').unwrap_or(after.len());
    let origin = format!("{scheme}://{}", &after[..host_end]);
    if href.starts_with('/') {
        return Some(format!("{origin}{href}"));
    }
    let path = after[host_end..].split(['?', '#']).next().unwrap_or("");
    let folder = path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("");
    return Some(format!("{origin}{folder}/{href}"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_open_graph_before_twitter_and_the_title() {
        let html = r#"<!doctype html><html><head>
            <title>Plain title</title>
            <meta name="description" content="Plain description">
            <meta property="og:title" content="Saying &quot;I could have painted that&quot; Is Cringe">
            <meta name="twitter:description" content="From Twitter">
            <meta property='og:image' content='https://i.example.com/thumb.jpg'>
            <meta property="og:site_name" content="YouTube">
            <link rel="shortcut icon" href="/favicon.ico">
            <link rel="icon" sizes="32x32" href="/icon-32.png">
            <link rel="apple-touch-icon" href="/touch.png">
            </head><body><meta property="og:title" content="Not in the head"></body></html>"#;
        assert_eq!(
            page_meta(html),
            PageMeta {
                title: Some("Saying \"I could have painted that\" Is Cringe".into()),
                description: Some("From Twitter".into()),
                image: Some("https://i.example.com/thumb.jpg".into()),
                icons: vec![
                    "/icon-32.png".into(),
                    "/favicon.ico".into(),
                    "/touch.png".into()
                ],
                site: Some("YouTube".into()),
            }
        );
    }

    #[test]
    fn falls_back_to_the_title_and_skips_scripts() {
        let html = "<head><script>if (a < b) { document.write('<title>no</title>') }</script>\
            <TITLE>\n  Caf&eacute; &amp; Bar &#8211; &#x1F600;  </TITLE>\
            <META NAME=description CONTENT=short></head>";
        let meta = page_meta(html);
        assert_eq!(meta.title.as_deref(), Some("Caf&eacute; & Bar – 😀"));
        assert_eq!(meta.description.as_deref(), Some("short"));
        assert_eq!(meta.image, None);
        assert!(meta.icons.is_empty());
    }

    #[test]
    fn reads_a_page_without_a_head() {
        assert_eq!(page_meta(""), PageMeta::default());
        assert_eq!(page_meta("<p>no head at all"), PageMeta::default());
        assert_eq!(
            page_meta("<meta content=\"x > y\" property=\"og:title\">")
                .title
                .as_deref(),
            Some("x > y")
        );
    }

    #[test]
    fn makes_links_absolute_against_the_page() {
        let base = "https://example.com/blog/post?id=1";
        assert_eq!(
            absolute(base, "/favicon.ico").as_deref(),
            Some("https://example.com/favicon.ico")
        );
        assert_eq!(
            absolute(base, "img/a.png").as_deref(),
            Some("https://example.com/blog/img/a.png")
        );
        assert_eq!(
            absolute(base, "//cdn.example.com/a.png").as_deref(),
            Some("https://cdn.example.com/a.png")
        );
        assert_eq!(
            absolute(base, "http://other.org/a.png").as_deref(),
            Some("http://other.org/a.png")
        );
        assert_eq!(absolute(base, "data:image/png;base64,xx"), None);
        assert_eq!(absolute(base, " "), None);
    }
}
