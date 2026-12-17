//! Attachments for the WebView: `wnblob://localhost/<blob id>` (on Windows
//! `http://wnblob.localhost/<blob id>`), answered from the open vault,
//! decrypted. The WebView gets bytes, never a path or a key.

use std::sync::Mutex;

use tauri::http::header::{
    HeaderValue, ACCEPT_RANGES, CACHE_CONTROL, CONTENT_RANGE, CONTENT_SECURITY_POLICY,
    CONTENT_TYPE, RANGE, X_CONTENT_TYPE_OPTIONS,
};
use tauri::http::{Request, Response, StatusCode};

use crate::session::Session;

pub const SCHEME: &str = "wnblob";

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` of `len` bytes: the first and last
/// byte to send. A player seeks through audio and video with these.
fn range(header: &str, len: usize) -> Option<(usize, usize)> {
    let (first, last) = header.strip_prefix("bytes=")?.split_once('-')?;
    let end = len.checked_sub(1)?;
    let (first, last) = match (first.trim(), last.trim()) {
        ("", n) => (len.saturating_sub(n.parse().ok()?), end),
        (a, "") => (a.parse().ok()?, end),
        (a, b) => (a.parse().ok()?, b.parse::<usize>().ok()?.min(end)),
    };
    (first <= last).then_some((first, last))
}

fn refuse(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(status).body(Vec::new()).expect("an empty response")
}

/// `window` is the label of the window that asks: only the main one shows
/// attachments, and no other is answered.
pub fn answer(session: &Mutex<Session>, window: &str, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if window != crate::commands::MAIN {
        return refuse(StatusCode::FORBIDDEN);
    }
    let id = request.uri().path().trim_start_matches('/');
    let found = match session.lock() {
        Ok(session) => match session.current() {
            Some(store) => store.attachment(id),
            // No vault is open: nothing is served, whatever is asked for.
            None => return refuse(StatusCode::FORBIDDEN),
        },
        Err(_) => return refuse(StatusCode::INTERNAL_SERVER_ERROR),
    };
    let Ok((attachment, bytes)) = found else {
        return refuse(StatusCode::NOT_FOUND);
    };

    // shortcut: every request decrypts the whole blob, so seeking in a long video costs a decryption each time; keep the last one in memory when that is felt.
    let mime = HeaderValue::from_str(&attachment.mime)
        .ok()
        .filter(|mime| !mime.is_empty())
        .unwrap_or(HeaderValue::from_static("application/octet-stream"));
    let response = Response::builder()
        .header(CONTENT_TYPE, mime)
        .header(ACCEPT_RANGES, "bytes")
        // Decrypted bytes: never into the WebView's cache on disk.
        .header(CACHE_CONTROL, "no-store")
        // An attachment is data: never sniffed into a page, never run as one.
        .header(X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox");
    let asked = request.headers().get(RANGE).map(|r| r.to_str().unwrap_or_default());
    let total = bytes.len();
    match asked.map(|asked| range(asked, total)) {
        None => response.status(StatusCode::OK).body(bytes),
        Some(Some((first, last))) => response
            .status(StatusCode::PARTIAL_CONTENT)
            .header(CONTENT_RANGE, format!("bytes {first}-{last}/{total}"))
            .body(bytes[first..=last].to_vec()),
        Some(None) => response
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(CONTENT_RANGE, format!("bytes */{total}"))
            .body(Vec::new()),
    }
    .unwrap_or_else(|_| refuse(StatusCode::INTERNAL_SERVER_ERROR))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_key;
    use crate::store::tests::device;
    use crate::store::Store;

    /// An attachment that says it is a page, as an import or a shared note can bring.
    fn store_page(session: &Mutex<Session>) -> String {
        let mut session = session.lock().unwrap();
        let store = session.store().unwrap();
        store.add_attachment(1, "page.html", "text/html", b"<script>invoke()</script>").unwrap().id
    }

    fn get(session: &Mutex<Session>, id: &str, range: Option<&str>) -> Response<Vec<u8>> {
        let mut request = Request::builder().uri(format!("{SCHEME}://localhost/{id}"));
        if let Some(range) = range {
            request = request.header(RANGE, range);
        }
        answer(session, "main", &request.body(Vec::new()).unwrap())
    }

    #[test]
    fn an_attachment_is_served_decrypted_with_its_content_type() {
        let d = tempfile::tempdir().unwrap();
        let mut store = Store::open(d.path(), "v", Some(random_key()), device("d"), 0).unwrap();
        let picture = store.add_attachment(1, "p.png", "image/png", b"0123456789").unwrap();
        let odd = store.add_attachment(1, "odd", "not a\nmime", b"x").unwrap();
        let session = Mutex::new(Session::default());
        session.lock().unwrap().open(store);

        // On every answer that carries an attachment's bytes or speaks of them:
        // these two headers are all that keeps an HTML or SVG attachment, opened
        // as a page, from running with the app's own commands.
        let inert = |response: &Response<Vec<u8>>| {
            assert_eq!(response.headers()[X_CONTENT_TYPE_OPTIONS], "nosniff");
            assert_eq!(response.headers()[CONTENT_SECURITY_POLICY], "default-src 'none'; sandbox");
        };
        let page = store_page(&session);
        for range in [None, Some("bytes=0-3"), Some("bytes=2-"), Some("bytes=-3"), Some("bytes=999-"), Some("lines=1-2")] {
            for id in [&picture.id, &odd.id, &page] {
                inert(&get(&session, id, range));
            }
        }
        assert_eq!(get(&session, &page, None).headers()[CONTENT_TYPE], "text/html");

        let whole = get(&session, &picture.id, None);
        assert_eq!(whole.status(), StatusCode::OK);
        assert_eq!(whole.headers()[CONTENT_TYPE], "image/png");
        assert_eq!(whole.headers()[CACHE_CONTROL], "no-store");
        assert_eq!(whole.headers()[X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(whole.body(), b"0123456789");
        // The Windows form of the URL has the same path.
        let windows = Request::builder()
            .uri(format!("http://{SCHEME}.localhost/{}", picture.id))
            .body(Vec::new())
            .unwrap();
        assert_eq!(answer(&session, "main", &windows).body(), b"0123456789");
        // The quick-capture window, or any other, is told no.
        assert_eq!(answer(&session, "capture", &windows).status(), StatusCode::FORBIDDEN);

        let part = get(&session, &picture.id, Some("bytes=2-5"));
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(part.headers()[CONTENT_RANGE], "bytes 2-5/10");
        assert_eq!(part.body(), b"2345");
        assert_eq!(get(&session, &picture.id, Some("bytes=7-")).body(), b"789");
        assert_eq!(get(&session, &picture.id, Some("bytes=-3")).body(), b"789");
        assert_eq!(get(&session, &picture.id, Some("bytes=8-99")).body(), b"89");
        let beyond = get(&session, &picture.id, Some("bytes=10-12"));
        assert_eq!(beyond.status(), StatusCode::RANGE_NOT_SATISFIABLE);

        assert_eq!(get(&session, &odd.id, None).headers()[CONTENT_TYPE], "application/octet-stream");
    }

    #[test]
    fn nothing_is_served_when_no_vault_is_open_or_the_id_is_not_an_attachment() {
        let d = tempfile::tempdir().unwrap();
        let mut store = Store::open(d.path(), "v", None, device("d"), 0).unwrap();
        let attachment = store.add_attachment(1, "a.txt", "text/plain", b"words").unwrap();
        let session = Mutex::new(Session::default());
        assert_eq!(get(&session, &attachment.id, None).status(), StatusCode::FORBIDDEN);

        session.lock().unwrap().open(store);
        assert_eq!(get(&session, &attachment.id, None).status(), StatusCode::OK);
        for id in ["", "nope", "../vault.json", "..%2Fvault.json", "%2e%2e/vault.json"] {
            assert_eq!(get(&session, id, None).status(), StatusCode::NOT_FOUND, "{id:?}");
        }

        session.lock().unwrap().close();
        assert_eq!(get(&session, &attachment.id, None).status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn ranges_are_read_as_a_player_sends_them() {
        assert_eq!(range("bytes=0-0", 10), Some((0, 0)));
        assert_eq!(range("bytes=0-", 10), Some((0, 9)));
        assert_eq!(range("bytes=-4", 10), Some((6, 9)));
        assert_eq!(range("bytes=-40", 10), Some((0, 9)));
        assert_eq!(range("bytes=5-2", 10), None);
        assert_eq!(range("bytes=0-1,4-5", 10), None);
        assert_eq!(range("lines=0-1", 10), None);
        assert_eq!(range("bytes=0-", 0), None);
    }
}
