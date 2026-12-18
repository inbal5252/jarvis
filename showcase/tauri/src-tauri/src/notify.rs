// Native notifications from the app itself (reminders, proactive suggestions). The sidecar sends notify_native {id, title, body};
// this shows it through tauri-plugin-notification and reports back notify_result {id, ok[, reason]}. A click on a notification comes back
// as notify_click {id}: only the sidecar's opaque id, never the text. The sidecar checks the id and decides what it was for.
// macOS shows the notification under the app's bundle identifier; a debug build run outside an app bundle shows as Terminal (the plugin's rule).

use super::*;
use std::collections::VecDeque;
use std::sync::atomic::AtomicI32;
use tauri_plugin_notification::{ActionPerformed, NotificationExt};

static NEXT: AtomicI32 = AtomicI32::new(1);
// The plugin numbers notifications with an i32; this maps those back to the sidecar's ids, the newest KEEP only.
static SHOWN: Mutex<VecDeque<(i32, String)>> = Mutex::new(VecDeque::new());
const KEEP: usize = 64;

fn clip(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

fn remember(n: i32, id: &str) {
    let mut shown = SHOWN.lock().unwrap();
    shown.push_back((n, id.to_owned()));
    while shown.len() > KEEP {
        shown.pop_front();
    }
}

fn lookup(n: i32) -> Option<String> {
    SHOWN.lock().unwrap().iter().find(|(k, _)| *k == n).map(|(_, id)| id.clone())
}

fn result(app: &AppHandle, id: &str, outcome: Result<(), String>) {
    let msg = match outcome {
        Ok(()) => json!({ "type": "notify_result", "id": id, "ok": true }),
        Err(why) => json!({ "type": "notify_result", "id": id, "ok": false, "reason": clip(&why, 80) }),
    };
    to_sidecar(app, &msg);
}

/// notify_native from the sidecar. Notifications that cannot be shown are reported, so the sidecar falls back to the chip or speech.
pub(crate) fn show(app: &AppHandle, msg: &Value) {
    let Some(id) = msg.get("id").and_then(Value::as_str).filter(|s| !s.is_empty() && s.len() <= 64) else { return };
    let title = clip(msg.get("title").and_then(Value::as_str).unwrap_or("Jarvis"), 60);
    let body = clip(msg.get("body").and_then(Value::as_str).unwrap_or(""), 240);
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    remember(n, id);
    let shown = app.notification().builder().id(n).title(title).body(body).show();
    result(app, id, shown.map_err(|e| e.to_string()));
}

/// Listens for clicks on the app's notifications (a click on the notification itself; macOS has no double click). Call once, before the first one is shown.
pub(crate) fn init(app: &AppHandle) {
    let app2 = app.clone();
    let _ = app.notification().on_action(move |performed: &ActionPerformed| click(&app2, performed));
}

fn click(app: &AppHandle, performed: &ActionPerformed) {
    if performed.action_id() != "tap" {
        return;
    }
    // Which one, as far as the platform tells; without it the sidecar uses the newest recent one (it checks everything itself).
    let msg = match performed.notification().and_then(|n| lookup(n.id())) {
        Some(id) => json!({ "type": "notify_click", "id": id }),
        None => json!({ "type": "notify_click" }),
    };
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        follow_cursor(&app2); // Jarvis comes to the screen you are on
        to_sidecar(&app2, &msg);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_text_is_cut_on_characters_not_bytes() {
        assert_eq!(clip("héllo wörld", 5), "héllo");
        assert_eq!(clip("ab", 5), "ab");
    }

    #[test]
    fn a_click_maps_back_to_the_sidecar_id_and_old_ones_fall_away() {
        for n in 0..(KEEP as i32 + 10) {
            remember(1000 + n, &format!("n{n}"));
        }
        assert_eq!(lookup(1000 + KEEP as i32 + 9), Some(format!("n{}", KEEP + 9)));
        assert_eq!(lookup(1000), None, "only the newest {KEEP} are kept");
        assert_eq!(lookup(-5), None);
    }
}
