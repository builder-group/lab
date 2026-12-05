//! PDFs on the web whose sites refuse to be framed, fetched by Rust and served by the local server of
//! [`super::player`], so the PDF block shows them in the window's PDF viewer as it shows a workspace's own, where a
//! frame of the site would stay blank. The server serves only the PDFs the window asked for, by their number, from
//! memory: the last few kept, an older one fetched again when its frame loads it again. See
//! `docs/decisions/embeds-and-link-previews.md`.

use super::{get_where, is_public, is_web, player};
use crate::common::KiokuError;
use std::io::Read;
use std::sync::{Arc, Mutex};

/// Where the PDF at `url` is served on `127.0.0.1` for the window's viewer, `None` when the server isn't running or
/// the address gives no PDF, such as offline or a page in its place
pub fn served(url: &str) -> Result<Option<String>, KiokuError> {
    if !is_web(url) {
        return Err(KiokuError::invalid(format!("{url} isn't a web link")));
    }
    let Some(origin) = player::origin() else {
        return Ok(None);
    };
    let kept = PDFS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .position(|pdf| pdf.url == url && pdf.bytes.is_some());
    if let Some(index) = kept {
        return Ok(Some(format!("{origin}{PATH}{index}")));
    }
    let Some(bytes) = fetch(url) else {
        return Ok(None);
    };
    let mut pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
    let index = match pdfs.iter().position(|pdf| pdf.url == url) {
        Some(index) => index,
        None => {
            pdfs.push(Fetched {
                url: url.to_string(),
                bytes: None,
            });
            pdfs.len() - 1
        }
    };
    keep(&mut pdfs, index, bytes);
    return Ok(Some(format!("{origin}{PATH}{index}")));
}

/// The bytes of the PDF the server's path `/pdf/<number>` names, fetched again when they were let go, `None` for a
/// path that names none
pub(super) fn answer(path: &str) -> Option<Arc<Vec<u8>>> {
    let index: usize = path.strip_prefix(PATH)?.parse().ok()?;
    let url = {
        let pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
        let pdf = pdfs.get(index)?;
        if let Some(bytes) = &pdf.bytes {
            return Some(bytes.clone());
        }
        pdf.url.clone()
    };
    let bytes = fetch(&url)?;
    let mut pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
    return Some(keep(&mut pdfs, index, bytes));
}

/// Keeps `bytes` as the PDF at `index`, and at most `KEPT` in all, letting go of those asked for first
fn keep(pdfs: &mut [Fetched], index: usize, bytes: Vec<u8>) -> Arc<Vec<u8>> {
    let bytes = Arc::new(bytes);
    pdfs[index].bytes = Some(bytes.clone());
    let mut kept = 1;
    for (at, pdf) in pdfs.iter_mut().enumerate().rev() {
        if pdf.bytes.is_some() && at != index {
            if kept >= KEPT {
                pdf.bytes = None;
            } else {
                kept += 1;
            }
        }
    }
    return bytes;
}

/// The PDF at `url` on the public internet (`is_public`), `None` unless the site answers with a PDF no larger than
/// `MAX_BYTES`
fn fetch(url: &str) -> Option<Vec<u8>> {
    return fetch_where(url, &is_public);
}

/// `fetch` from the hosts `allowed` takes. Anything but a PDF is let go after its first bytes.
fn fetch_where(url: &str, allowed: &dyn Fn(&str) -> bool) -> Option<Vec<u8>> {
    let mut response = get_where(url, Some("application/pdf"), allowed)?;
    if !response.status().is_success() {
        return None;
    }
    let mut reader = response.body_mut().as_reader().take(MAX_BYTES + 1);
    let mut bytes = vec![0; PDF_START.len()];
    reader.read_exact(&mut bytes).ok()?;
    if bytes != PDF_START {
        return None;
    }
    reader.read_to_end(&mut bytes).ok()?;
    return (bytes.len() as u64 <= MAX_BYTES).then_some(bytes);
}

/// How every PDF starts
const PDF_START: &[u8] = b"%PDF-";

struct Fetched {
    url: String,
    bytes: Option<Arc<Vec<u8>>>,
}

/// The PDFs asked for while the app runs, by number
static PDFS: Mutex<Vec<Fetched>> = Mutex::new(Vec::new());

/// Where the server serves them, `/pdf/<number>`
pub(super) const PATH: &str = "/pdf/";
// A PDF larger than this opens in the browser instead; the few kept stay under 200 MB
const MAX_BYTES: u64 = 48 * 1024 * 1024;
const KEPT: usize = 4;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_few_and_serves_only_those_asked_for() {
        let mut pdfs: Vec<Fetched> = (0..6)
            .map(|i| Fetched {
                url: format!("https://example.com/{i}.pdf"),
                bytes: None,
            })
            .collect();
        for index in 0..6 {
            keep(&mut pdfs, index, b"%PDF-1.4".to_vec());
        }
        let kept: Vec<bool> = pdfs.iter().map(|pdf| pdf.bytes.is_some()).collect();
        assert_eq!(kept, [false, false, true, true, true, true]);
        // Kept again, the first asked for of the others goes
        keep(&mut pdfs, 0, b"%PDF-1.4".to_vec());
        let kept: Vec<bool> = pdfs.iter().map(|pdf| pdf.bytes.is_some()).collect();
        assert_eq!(kept, [true, false, false, true, true, true]);
        assert!(answer("/pdf/x").is_none());
        assert!(answer("/pdf/999999").is_none());
        assert!(answer("/other/0").is_none());
    }

    #[test]
    fn fetches_only_a_pdf_and_never_from_this_mac_or_its_network() {
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", server.server_addr().to_ip().unwrap());
        std::thread::spawn(move || {
            for request in server.incoming_requests() {
                let body: &[u8] = match request.url() {
                    "/paper.pdf" => b"%PDF-1.4 the paper",
                    _ => b"<html>A page</html>",
                };
                let _ = request.respond(tiny_http::Response::from_data(body.to_vec()));
            }
        });
        let anywhere = |_: &str| true;

        assert_eq!(
            fetch_where(&format!("{origin}/paper.pdf"), &anywhere).as_deref(),
            Some(&b"%PDF-1.4 the paper"[..])
        );
        assert_eq!(fetch_where(&format!("{origin}/page"), &anywhere), None);
        assert_eq!(fetch(&format!("{origin}/paper.pdf")), None);
    }
}
