// The desktop shell. It opens a window on the shared interface and provides
// the platform services the interface cannot do for itself: sending web
// requests to AI services, keeping keys in the system keychain, and saving
// files. Learning rules never live here; they are in the Ankhwiz core.

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::io::BufRead;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::Manager;

mod ankiconnect;

const SERVICE: &str = "app.ankhwiz";

#[derive(Serialize)]
struct HttpReply {
  /// HTTP status, or 0 when the service could not be reached.
  status: u16,
  body: String,
}

/// One agent for every request, so a connection stays open for the next one:
/// setting up a secure connection again took a good part of a second each time.
fn agent() -> &'static ureq::Agent {
  static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
  AGENT.get_or_init(|| {
    ureq::AgentBuilder::new()
      .timeout_connect(Duration::from_secs(15))
      .timeout_read(Duration::from_secs(180))
      .timeout_write(Duration::from_secs(60))
      .max_idle_connections_per_host(4)
      .build()
  })
}

fn send(url: &str, method: &str, headers: &HashMap<String, String>, body: &str) -> Result<ureq::Response, ureq::Error> {
  let mut request = agent().request(method, url);
  for (name, value) in headers {
    request = request.set(name, value);
  }
  if body.is_empty() { request.call() } else { request.send_string(body) }
}

/// Send one web request and hand over each line of the reply as it arrives,
/// so an explanation shows from its first word. The whole reply comes back too.
#[tauri::command(async)]
fn http_stream(url: String, method: String, headers: HashMap<String, String>, body: String, parts: Channel<String>) -> HttpReply {
  match send(&url, &method, &headers, &body) {
    Ok(response) => {
      let status = response.status();
      let mut all = String::new();
      let mut reader = std::io::BufReader::with_capacity(2048, response.into_reader());
      let mut line = Vec::new();
      loop {
        line.clear();
        match reader.read_until(b'\n', &mut line) {
          Ok(0) | Err(_) => break,
          Ok(_) => {
            let text = String::from_utf8_lossy(&line);
            if !text.trim().is_empty() {
              let _ = parts.send(text.trim_end().to_string());
              all.push_str(&text);
            }
          }
        }
      }
      HttpReply { status, body: all }
    }
    Err(ureq::Error::Status(status, response)) => HttpReply { status, body: response.into_string().unwrap_or_default() },
    Err(error) => HttpReply { status: 0, body: error.to_string() },
  }
}

/// Send one web request. Used for the AI connection the learner set up, and
/// for study data they ask for (stroke orders).
#[tauri::command(async)]
fn http_send(url: String, method: String, headers: HashMap<String, String>, body: String) -> HttpReply {
  match send(&url, &method, &headers, &body) {
    Ok(response) => {
      let status = response.status();
      HttpReply { status, body: response.into_string().unwrap_or_default() }
    }
    Err(ureq::Error::Status(status, response)) => HttpReply { status, body: response.into_string().unwrap_or_default() },
    Err(error) => HttpReply { status: 0, body: error.to_string() },
  }
}

fn fallback_file(app: &tauri::AppHandle) -> Option<PathBuf> {
  let dir = app.path().app_config_dir().ok()?;
  fs::create_dir_all(&dir).ok()?;
  Some(dir.join("keys.json"))
}

fn read_fallback(app: &tauri::AppHandle) -> HashMap<String, String> {
  fallback_file(app)
    .and_then(|path| fs::read_to_string(path).ok())
    .and_then(|text| serde_json::from_str(&text).ok())
    .unwrap_or_default()
}

fn write_fallback(app: &tauri::AppHandle, keys: &HashMap<String, String>) -> Result<(), String> {
  let path = fallback_file(app).ok_or("no settings folder")?;
  fs::write(&path, serde_json::to_string(keys).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
  }
  Ok(())
}

/// Store a key in the system keychain. When the system has none (some Linux
/// setups), it goes into a file only this user can read. Returns where it went.
#[tauri::command(async)]
fn key_set(app: tauri::AppHandle, name: String, value: String) -> Result<&'static str, String> {
  let mut keys = read_fallback(&app);
  if keyring::Entry::new(SERVICE, &name).and_then(|entry| entry.set_password(&value)).is_ok() {
    if keys.remove(&name).is_some() {
      write_fallback(&app, &keys)?;
    }
    return Ok("keychain");
  }
  keys.insert(name, value);
  write_fallback(&app, &keys)?;
  Ok("file")
}

#[tauri::command(async)]
fn key_get(app: tauri::AppHandle, name: String) -> Option<String> {
  if let Ok(value) = keyring::Entry::new(SERVICE, &name).and_then(|entry| entry.get_password()) {
    return Some(value);
  }
  read_fallback(&app).remove(&name)
}

#[tauri::command(async)]
fn key_delete(app: tauri::AppHandle, name: String) -> Result<(), String> {
  if let Ok(entry) = keyring::Entry::new(SERVICE, &name) {
    let _ = entry.delete_credential();
  }
  let mut keys = read_fallback(&app);
  if keys.remove(&name).is_some() {
    write_fallback(&app, &keys)?;
  }
  Ok(())
}

/// Save a file to the Downloads folder without overwriting anything.
/// Returns the full path.
#[tauri::command(async)]
fn save_file(app: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
  write_unique(&app, &name, contents.as_bytes())
}

/// Save binary data (an exported deck), sent as base64, the same way.
#[tauri::command(async)]
fn save_bytes(app: tauri::AppHandle, name: String, base64: String) -> Result<String, String> {
  use base64::Engine;
  let bytes = base64::engine::general_purpose::STANDARD.decode(base64.as_bytes()).map_err(|e| e.to_string())?;
  write_unique(&app, &name, &bytes)
}

fn write_unique(app: &tauri::AppHandle, name: &str, contents: &[u8]) -> Result<String, String> {
  let dir = app
    .path()
    .download_dir()
    .or_else(|_| app.path().document_dir())
    .or_else(|_| app.path().home_dir())
    .map_err(|_| "No folder was found to save into.".to_string())?;
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let clean: String = name.chars().map(|c| if c.is_alphanumeric() || "-_. ".contains(c) { c } else { '-' }).collect();
  let (stem, ext) = match clean.rsplit_once('.') {
    Some((s, e)) => (s.to_string(), format!(".{e}")),
    None => (clean.clone(), String::new()),
  };
  let mut path = dir.join(&clean);
  let mut n = 1;
  while path.exists() {
    n += 1;
    path = dir.join(format!("{stem} ({n}){ext}"));
  }
  fs::write(&path, contents).map_err(|e| e.to_string())?;
  Ok(path.to_string_lossy().into_owned())
}

/// Open a web page in the learner's own browser (a new release, for example).
/// Only plain https addresses are passed on, and never through a shell.
#[tauri::command(async)]
fn open_link(url: String) -> Result<(), String> {
  let ok = url.starts_with("https://") && url.len() < 2048 && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '\'' || c == '`');
  if !ok {
    return Err("Only https links can be opened.".into());
  }
  #[cfg(target_os = "windows")]
  let result = std::process::Command::new("explorer.exe").arg(&url).spawn();
  #[cfg(target_os = "macos")]
  let result = std::process::Command::new("open").arg(&url).spawn();
  #[cfg(all(unix, not(target_os = "macos")))]
  let result = std::process::Command::new("xdg-open").arg(&url).spawn();
  result.map(|_| ()).map_err(|e| format!("The browser could not be opened: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // The daily reminder, shown while Ankhwiz is open (it can be minimised).
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_tts::init())
    .invoke_handler(tauri::generate_handler![
      http_send,
      http_stream,
      key_set,
      key_get,
      key_delete,
      save_file,
      save_bytes,
      open_link,
      ankiconnect::ankiconnect_start,
      ankiconnect::ankiconnect_stop,
      ankiconnect::ankiconnect_allow,
      ankiconnect::ankiconnect_next,
      ankiconnect::ankiconnect_reply
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      // Linux: let the page use the microphone (asked for only when the learner records).
      #[cfg(target_os = "linux")]
      for (_, window) in app.webview_windows() {
        let _ = window.with_webview(|webview| {
          use webkit2gtk::glib::object::ObjectExt;
          use webkit2gtk::{PermissionRequestExt, SettingsExt, WebViewExt};
          let view = webview.inner();
          if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
          }
          view.connect_permission_request(|_, request| {
            if request.is::<webkit2gtk::UserMediaPermissionRequest>() {
              request.allow();
              true
            } else {
              false
            }
          });
        });
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::{Arc, Mutex};

  /// Lines are handed over one by one, the whole reply comes back, and the next request reuses the connection.
  #[test]
  fn a_streamed_reply_arrives_line_by_line_on_a_kept_connection() {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1/chat/completions", server.server_addr());
    let ports = Arc::new(Mutex::new(Vec::new()));
    let seen = ports.clone();
    std::thread::spawn(move || {
      for request in server.incoming_requests() {
        seen.lock().unwrap().push(request.remote_addr().unwrap().port());
        let _ = request.respond(tiny_http::Response::from_string("data: {\"a\":\"é\"}\n\ndata: [DONE]\n\n"));
      }
    });
    for _ in 0..2 {
      let lines = Arc::new(Mutex::new(Vec::new()));
      let into = lines.clone();
      let parts = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(text) = body {
          into.lock().unwrap().push(text);
        }
        Ok(())
      });
      let reply = http_stream(url.clone(), "POST".into(), HashMap::new(), "{}".into(), parts);
      assert_eq!(reply.status, 200);
      assert!(reply.body.contains("é") && reply.body.contains("[DONE]"));
      assert_eq!(lines.lock().unwrap().len(), 2);
    }
    let ports = ports.lock().unwrap();
    assert_eq!(ports[0], ports[1], "the second request opened a new connection");
  }
}
