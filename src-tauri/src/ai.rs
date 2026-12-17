//! The local model: Ollama's HTTP API, on this computer and nowhere else.
//! Notes are sent to it, so the endpoint is checked before every request.

use std::io::{BufRead, BufReader, Read};
use std::time::Duration;

use serde_json::{json, Value};

use crate::error::{Code, CoreError, Result};
use crate::model::ChatMessage;

/// The endpoint as requests are built on it, or a refusal: plain http to
/// `localhost`, `127.0.0.1` or `::1`, with no user and no password in it,
/// and no query or fragment: either would swallow the path a request adds.
pub fn endpoint(base: &str) -> Result<String> {
    let refused = || {
        CoreError::invalid(
            "Notes are only sent to a model on this computer: the model's address must be http://localhost, http://127.0.0.1 or http://[::1].",
        )
    };
    let url = tauri::Url::parse(base.trim()).map_err(|_| refused())?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    let plain = url.username().is_empty() && url.password().is_none() && url.query().is_none() && url.fragment().is_none();
    if url.scheme() != "http" || !local || !plain {
        return Err(refused());
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

/// The most one line of the model's answer, and the whole answer, can be:
/// a server that never ends either is not left to fill the memory.
const MAX_LINE: u64 = 1 << 20;
const MAX_ANSWER: usize = 8 << 20;

fn agent() -> ureq::Agent {
    ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(3)))
            // A model may take minutes to load and to answer; a server that
            // stops talking altogether does not hold the request for ever.
            .timeout_recv_response(Some(Duration::from_secs(5 * 60)))
            .timeout_recv_body(Some(Duration::from_secs(30 * 60)))
            .http_status_as_error(false)
            // A redirect or a proxy from the environment would carry the
            // notes off this computer.
            .max_redirects(0)
            .proxy(None)
            .build(),
    )
}

fn no_answer() -> CoreError {
    CoreError::new(Code::Unavailable, "The model server did not answer. Is Ollama running?")
}

/// What the server says went wrong, when it says it as `{"error": "…"}`.
fn refusal(body: &str) -> CoreError {
    let said = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("error")?.as_str().map(str::to_string))
        .unwrap_or_else(|| "it answered with an error".to_string());
    CoreError::new(Code::Unavailable, format!("The model server refused: {said}."))
}

/// The names of the models the server has.
pub fn models(base: &str) -> Result<Vec<String>> {
    let url = format!("{}/api/tags", endpoint(base)?);
    let mut response = agent().get(&url).call().map_err(|_| no_answer())?;
    let body = response.body_mut().read_to_string().map_err(|_| no_answer())?;
    if !response.status().is_success() {
        return Err(refusal(&body));
    }
    let listed: Value = serde_json::from_str(&body).map_err(|_| no_answer())?;
    let names = listed["models"].as_array().into_iter().flatten();
    Ok(names.filter_map(|m| m["name"].as_str().map(str::to_string)).collect())
}

/// Asks the model and answers with all it said. Each piece goes to
/// `on_token` as it arrives. `stopped` is asked between pieces: once it says
/// yes the request is dropped, and what was said so far is the answer.
pub fn chat(
    base: &str,
    model: &str,
    messages: &[ChatMessage],
    stopped: &dyn Fn() -> bool,
    on_token: &mut dyn FnMut(&str),
) -> Result<String> {
    let url = format!("{}/api/chat", endpoint(base)?);
    let request = json!({ "model": model, "messages": messages, "stream": true }).to_string();
    let mut response = agent()
        .post(&url)
        .header("Content-Type", "application/json")
        .send(request)
        .map_err(|_| no_answer())?;
    if !response.status().is_success() {
        let body = response.body_mut().read_to_string().unwrap_or_default();
        return Err(refusal(&body));
    }

    // One JSON object a line, each with the next piece of the answer.
    let mut lines = BufReader::new(response.into_body().into_reader());
    let mut answer = String::new();
    let mut line = String::new();
    while !stopped() {
        line.clear();
        match (&mut lines).take(MAX_LINE).read_line(&mut line) {
            Ok(0) => break,
            // A line past the limit is not a piece of an answer.
            Ok(_) if !line.ends_with('\n') && line.len() as u64 >= MAX_LINE => break,
            Ok(_) => {}
            // The server went away mid-answer: what arrived is what there is.
            Err(_) if !answer.is_empty() => break,
            Err(_) => return Err(no_answer()),
        }
        let Ok(piece) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if piece.get("error").is_some() {
            return Err(refusal(&line));
        }
        if let Some(token) = piece["message"]["content"].as_str().filter(|t| !t.is_empty()) {
            if stopped() || answer.len() + token.len() > MAX_ANSWER {
                break;
            }
            answer.push_str(token);
            on_token(token);
        }
        if piece["done"].as_bool() == Some(true) {
            break;
        }
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    /// A server that answers one request with `status` and `chunks` (sent
    /// chunked, as Ollama streams), and gives back the request it got.
    fn server(status: &'static str, chunks: Vec<String>) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let served = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            loop {
                let read = stream.read(&mut buffer).unwrap();
                request.extend_from_slice(&buffer[..read]);
                let text = String::from_utf8_lossy(&request).into_owned();
                if let Some(head) = text.find("\r\n\r\n") {
                    let length = text[..head]
                        .lines()
                        .find_map(|l| l.to_lowercase().strip_prefix("content-length: ").map(|n| n.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if read == 0 || request.len() >= head + 4 + length {
                        break;
                    }
                }
            }
            let head = format!("HTTP/1.1 {status}\r\nContent-Type: application/x-ndjson\r\nTransfer-Encoding: chunked\r\n\r\n");
            let _ = stream.write_all(head.as_bytes());
            for chunk in chunks {
                // A client that stopped listening is not this server's failure.
                if stream.write_all(format!("{:x}\r\n{chunk}\r\n", chunk.len()).as_bytes()).is_err() {
                    break;
                }
                let _ = stream.flush();
                thread::sleep(Duration::from_millis(10));
            }
            let _ = stream.write_all(b"0\r\n\r\n");
            String::from_utf8_lossy(&request).into_owned()
        });
        (base, served)
    }

    fn piece(text: &str, done: bool) -> String {
        format!("{}\n", json!({ "message": { "role": "assistant", "content": text }, "done": done }))
    }

    fn message(content: &str) -> Vec<ChatMessage> {
        vec![ChatMessage {
            role: "user".into(),
            content: content.into(),
        }]
    }

    #[test]
    fn only_a_model_on_this_computer_is_talked_to() {
        for local in ["http://localhost:11434", "http://127.0.0.1:11434/", " http://[::1]:11434", "http://localhost"] {
            assert!(endpoint(local).is_ok(), "{local}");
        }
        assert_eq!(endpoint("http://localhost:11434/").unwrap(), "http://localhost:11434");
        for elsewhere in [
            "https://localhost:11434",
            "http://example.com:11434",
            "http://192.168.1.20:11434",
            "http://localhost.example.com",
            "http://localhost@example.com",
            "http://user:secret@localhost:11434",
            "http://127.0.0.2:11434",
            "ftp://localhost",
            "localhost:11434",
            "",
        ] {
            let err = endpoint(elsewhere).unwrap_err();
            assert_eq!(err.code, Code::Invalid, "{elsewhere}");
            assert!(err.message.contains("on this computer"));
        }
        // Refused before anything is sent.
        assert_eq!(models("http://example.com").unwrap_err().code, Code::Invalid);
        let err = chat("https://localhost", "m", &message("secret"), &|| false, &mut |_| {}).unwrap_err();
        assert_eq!(err.code, Code::Invalid);
    }

    #[test]
    fn the_models_the_server_has_are_listed() {
        let listed = json!({ "models": [{ "name": "llama3.2:3b" }, { "name": "qwen2.5" }] }).to_string();
        let (base, served) = server("200 OK", vec![listed]);
        assert_eq!(models(&base).unwrap(), vec!["llama3.2:3b", "qwen2.5"]);
        assert!(served.join().unwrap().starts_with("GET /api/tags "));
    }

    #[test]
    fn an_answer_arrives_piece_by_piece_and_whole() {
        // A piece split across two chunks, and two pieces in one.
        let (hello, rest) = (piece("Hel", false), piece("lo", false));
        let (first, second) = hello.split_at(12);
        let chunks = vec![
            first.to_string(),
            format!("{second}{rest}"),
            format!("{}{}", piece(", world", false), piece("", true)),
            piece("never sent", false),
        ];
        let (base, served) = server("200 OK", chunks);
        let mut tokens = Vec::new();
        let answer = chat(&base, "llama3.2", &message("Say hello"), &|| false, &mut |t| tokens.push(t.to_string())).unwrap();
        assert_eq!(answer, "Hello, world");
        assert_eq!(tokens, vec!["Hel", "lo", ", world"]);

        let request = served.join().unwrap();
        assert!(request.starts_with("POST /api/chat "));
        let body: Value = serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert_eq!(body, json!({ "model": "llama3.2", "stream": true,
                                 "messages": [{ "role": "user", "content": "Say hello" }] }));
    }

    #[test]
    fn stopping_drops_the_request_and_keeps_what_was_said() {
        let chunks = (0..200).map(|n| piece(&format!("{n} "), false)).collect();
        let (base, served) = server("200 OK", chunks);
        let heard = Cell::new(0);
        let answer = chat(&base, "m", &message("count"), &|| heard.get() >= 3, &mut |_| heard.set(heard.get() + 1)).unwrap();
        assert_eq!(answer, "0 1 2 ");
        served.join().unwrap();
    }

    #[test]
    fn a_server_that_refuses_or_is_not_there_is_unavailable() {
        let (base, served) = server("404 Not Found", vec![json!({ "error": "model 'm' not found" }).to_string()]);
        let err = chat(&base, "m", &message("hi"), &|| false, &mut |_| {}).unwrap_err();
        assert_eq!(err.code, Code::Unavailable);
        assert!(err.message.contains("model 'm' not found"));
        served.join().unwrap();

        // A port nothing listens on.
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let base = format!("http://127.0.0.1:{port}");
        for err in [models(&base).unwrap_err(), chat(&base, "m", &message("hi"), &|| false, &mut |_| {}).unwrap_err()] {
            assert_eq!(err.code, Code::Unavailable);
            assert_eq!(err.message, "The model server did not answer. Is Ollama running?");
        }
    }

    #[test]
    fn an_address_with_a_query_or_a_fragment_is_refused() {
        // What follows `?` or `#` would swallow the path every request adds.
        for odd in ["http://localhost:2375/containers/json?x=", "http://127.0.0.1:9222/json#", "http://localhost:11434/?"] {
            assert_eq!(endpoint(odd).unwrap_err().code, Code::Invalid, "{odd}");
        }
    }

    #[test]
    fn a_line_that_never_ends_and_an_answer_without_end_are_cut() {
        // A line past the limit is not an answer: what came before it is.
        let endless = "x".repeat(2 * MAX_LINE as usize);
        let (base, served) = server("200 OK", vec![piece("before", false), endless, "\n".into(), piece("after", false)]);
        assert_eq!(chat(&base, "m", &message("hi"), &|| false, &mut |_| {}).unwrap(), "before");
        served.join().unwrap();

        let half_a_megabyte = "y".repeat(512 * 1024);
        let chunks = (0..20).map(|_| piece(&half_a_megabyte, false)).collect();
        let (base, served) = server("200 OK", chunks);
        let answer = chat(&base, "m", &message("hi"), &|| false, &mut |_| {}).unwrap();
        assert!(answer.len() <= MAX_ANSWER && answer.len() >= MAX_ANSWER - half_a_megabyte.len());
        served.join().unwrap();
    }
}
