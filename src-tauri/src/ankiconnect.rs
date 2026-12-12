// The dictionary connection: a small web server on this computer only
// (127.0.0.1) that speaks AnkiConnect's protocol, so tools such as Yomitan can
// add cards to Ankhwiz. It runs only while the learner has it turned on.
//
// The server does not know the decks: each request is handed to the
// interface, which answers it (src/lib/ankiconnect.ts). The interface asks
// for requests with `ankiconnect_next` and answers with `ankiconnect_reply`.
//
// Who may use it: browser extensions and programs on this computer (requests
// without an Origin), and web pages only after the learner allowed them.
// Every request's Origin is checked, not only the browser's preflight, so a
// page cannot add cards with a simple form post.

use base64::Engine;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::Duration;

struct Shared {
  /// Requests waiting for the interface: id, origin, body.
  queue: Mutex<VecDeque<(u64, String, String)>>,
  ready: Condvar,
  /// Answers the server threads are waiting for.
  replies: Mutex<HashMap<u64, Sender<String>>>,
  allowed: Mutex<Vec<String>>,
  running: Mutex<Option<Arc<AtomicBool>>>,
  next: AtomicU64,
}

fn shared() -> &'static Shared {
  static S: OnceLock<Shared> = OnceLock::new();
  S.get_or_init(|| Shared {
    queue: Mutex::new(VecDeque::new()),
    ready: Condvar::new(),
    replies: Mutex::new(HashMap::new()),
    allowed: Mutex::new(Vec::new()),
    running: Mutex::new(None),
    next: AtomicU64::new(1),
  })
}

fn origin_ok(origin: &str) -> bool {
  origin.is_empty()
    || origin.starts_with("chrome-extension://")
    || origin.starts_with("moz-extension://")
    || origin.starts_with("safari-web-extension://")
    || origin == "null"
    || shared().allowed.lock().map(|a| a.iter().any(|x| x == origin)).unwrap_or(false)
}

/// Download a file a request names by address, so the interface gets its bytes.
fn download(url: &str) -> Option<String> {
  if !(url.starts_with("https://") || url.starts_with("http://")) {
    return None;
  }
  let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout(Duration::from_secs(30)).build();
  let response = agent.get(url).call().ok()?;
  let mut bytes = Vec::new();
  use std::io::Read;
  response.into_reader().take(16 * 1024 * 1024).read_to_end(&mut bytes).ok()?;
  Some(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Media given by `url` is fetched here and handed on as `data`.
fn fetch_media(v: &mut Value) {
  match v {
    Value::Object(map) => {
      if let (Some(Value::String(url)), None) = (map.get("url").cloned(), map.get("data")) {
        if map.contains_key("filename") {
          if let Some(data) = download(&url) {
            map.insert("data".into(), Value::String(data));
          }
        }
      }
      for (_, x) in map.iter_mut() {
        fetch_media(x);
      }
    }
    Value::Array(list) => list.iter_mut().for_each(fetch_media),
    _ => {}
  }
}

fn respond(req: tiny_http::Request, status: u16, body: &str, origin: &str) {
  let mut response = tiny_http::Response::from_string(body).with_status_code(status);
  let header = |k: &str, v: &str| tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()).ok();
  if let Some(h) = header("Content-Type", "application/json") {
    response = response.with_header(h);
  }
  // Any site may send requestPermission and read the answer (as with AnkiConnect);
  // every other action is refused below unless the site is allowed.
  if !origin.is_empty() {
    for (k, v) in [("Access-Control-Allow-Origin", origin), ("Access-Control-Allow-Headers", "*"), ("Access-Control-Allow-Methods", "POST, GET, OPTIONS"), ("Access-Control-Allow-Private-Network", "true")] {
      if let Some(h) = header(k, v) {
        response = response.with_header(h);
      }
    }
  }
  let _ = req.respond(response);
}

fn handle(mut req: tiny_http::Request) {
  let origin = req.headers().iter().find(|h| h.field.equiv("Origin")).map(|h| h.value.as_str().to_string()).unwrap_or_default();
  if req.method() == &tiny_http::Method::Options {
    return respond(req, 200, "", &origin);
  }
  let mut body = String::new();
  use std::io::Read;
  if req.as_reader().take(64 * 1024 * 1024).read_to_string(&mut body).is_err() {
    return respond(req, 400, r#"{"result":null,"error":"unreadable request"}"#, &origin);
  }
  if body.trim().is_empty() {
    return respond(req, 200, "\"AnkiConnect v.6 (Ankhwiz)\"", &origin);
  }
  let mut value: Value = match serde_json::from_str(&body) {
    Ok(v) => v,
    Err(_) => return respond(req, 400, r#"{"result":null,"error":"request is not JSON"}"#, &origin),
  };
  let action = value.get("action").and_then(|a| a.as_str()).unwrap_or("").to_string();
  if !origin_ok(&origin) && action != "requestPermission" {
    return respond(req, 403, &json!({"result": null, "error": "This site has not been allowed in Ankhwiz. Ask for permission first (requestPermission)."}).to_string(), &origin);
  }
  fetch_media(&mut value);
  let s = shared();
  let id = s.next.fetch_add(1, Ordering::SeqCst);
  let (tx, rx) = channel();
  s.replies.lock().unwrap().insert(id, tx);
  s.queue.lock().unwrap().push_back((id, origin.clone(), value.to_string()));
  s.ready.notify_all();
  // Long enough for the learner to answer a permission question.
  let answer = rx.recv_timeout(Duration::from_secs(120)).unwrap_or_else(|_| json!({"result": null, "error": "Ankhwiz did not answer in time."}).to_string());
  s.replies.lock().unwrap().remove(&id);
  respond(req, 200, &answer, &origin);
}

/// Start listening on 127.0.0.1:`port`. `allowed`: web pages the learner allowed.
#[tauri::command(async)]
pub fn ankiconnect_start(port: u16, allowed: Vec<String>) -> Result<String, String> {
  // A server already running lets go of its port within one wait (400 ms).
  if shared().running.lock().unwrap().is_some() {
    ankiconnect_stop();
    std::thread::sleep(Duration::from_millis(500));
  }
  *shared().allowed.lock().unwrap() = allowed;
  let server = tiny_http::Server::http(("127.0.0.1", port)).map_err(|e| {
    let text = e.to_string();
    if text.contains("in use") || text.contains("98") || text.contains("10048") {
      format!("Port {port} is already in use (perhaps by Anki with AnkiConnect).")
    } else {
      text
    }
  })?;
  let stop = Arc::new(AtomicBool::new(false));
  *shared().running.lock().unwrap() = Some(stop.clone());
  std::thread::spawn(move || {
    while !stop.load(Ordering::SeqCst) {
      match server.recv_timeout(Duration::from_millis(400)) {
        Ok(Some(req)) => {
          std::thread::spawn(move || handle(req));
        }
        Ok(None) => {}
        Err(_) => break,
      }
    }
  });
  Ok(format!("127.0.0.1:{port}"))
}

#[tauri::command]
pub fn ankiconnect_stop() {
  if let Some(flag) = shared().running.lock().unwrap().take() {
    flag.store(true, Ordering::SeqCst);
  }
}

#[tauri::command]
pub fn ankiconnect_allow(allowed: Vec<String>) {
  *shared().allowed.lock().unwrap() = allowed;
}

/// The next request for the interface to answer, waiting up to 20 seconds.
#[tauri::command(async)]
pub fn ankiconnect_next() -> Option<Value> {
  let s = shared();
  let mut q = s.queue.lock().unwrap();
  if q.is_empty() {
    q = s.ready.wait_timeout(q, Duration::from_secs(20)).unwrap().0;
  }
  q.pop_front().map(|(id, origin, body)| json!({ "id": id, "origin": origin, "body": body }))
}

#[tauri::command]
pub fn ankiconnect_reply(id: u64, body: String) {
  if let Some(tx) = shared().replies.lock().unwrap().remove(&id) {
    let _ = tx.send(body);
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn post(port: u16, origin: Option<&str>, body: &str) -> (u16, String, Option<String>) {
    let mut req = ureq::post(&format!("http://127.0.0.1:{port}"));
    if let Some(o) = origin {
      req = req.set("Origin", o);
    }
    match req.send_string(body) {
      Ok(r) => {
        let cors = r.header("Access-Control-Allow-Origin").map(String::from);
        (r.status(), r.into_string().unwrap(), cors)
      }
      Err(ureq::Error::Status(code, r)) => {
        let cors = r.header("Access-Control-Allow-Origin").map(String::from);
        (code, r.into_string().unwrap(), cors)
      }
      Err(e) => panic!("{e}"),
    }
  }

  #[test]
  fn hands_requests_to_the_interface_and_checks_origins() {
    let port = 18765;
    ankiconnect_start(port, vec!["https://allowed.example".into()]).unwrap();
    // A stand-in interface: answers every request with the action it was given.
    std::thread::spawn(|| loop {
      if let Some(req) = ankiconnect_next() {
        let body: Value = serde_json::from_str(req["body"].as_str().unwrap()).unwrap();
        ankiconnect_reply(req["id"].as_u64().unwrap(), json!({"result": body["action"], "error": null}).to_string());
      }
    });
    std::thread::sleep(Duration::from_millis(200));
    // Programs and extensions get through.
    let (code, body, _) = post(port, None, r#"{"action":"version","version":6}"#);
    assert_eq!((code, body.as_str()), (200, r#"{"error":null,"result":"version"}"#));
    let (code, _, cors) = post(port, Some("chrome-extension://abc"), r#"{"action":"deckNames","version":6}"#);
    assert_eq!((code, cors.as_deref()), (200, Some("chrome-extension://abc")));
    // An unknown web page may only ask for permission, and can read the answer.
    let (code, _, cors) = post(port, Some("https://other.example"), r#"{"action":"addNote","version":6}"#);
    assert_eq!(code, 403);
    assert_eq!(cors.as_deref(), Some("https://other.example"));
    let (code, body, _) = post(port, Some("https://other.example"), r#"{"action":"requestPermission","version":6}"#);
    assert_eq!((code, body.contains("requestPermission")), (200, true));
    // A page the learner allowed gets through.
    let (code, _, _) = post(port, Some("https://allowed.example"), r#"{"action":"addNote","version":6}"#);
    assert_eq!(code, 200);
    // Restarting on the same port works.
    ankiconnect_start(port, vec![]).unwrap();
    ankiconnect_stop();
  }
}
