//! Tự chạy ngầm máy chủ giọng nói CIT Voice Studio (FastAPI, cổng 8001) – không mở cửa sổ CIT.
//! Chỉ tắt tiến trình do VoiceAI tự khởi động; CIT người dùng tự mở thì giữ nguyên.

use crate::utils::hidden_cmd;
use std::path::PathBuf;
use std::process::{Child, Stdio};
use std::sync::Mutex;

static CHILD: Mutex<Option<Child>> = Mutex::new(None);

fn is_alive(child: &mut Child) -> bool {
    matches!(child.try_wait(), Ok(None))
}

#[tauri::command(rename_all = "snake_case")]
pub fn start_cit_backend(dir: String) -> Result<String, String> {
    let mut guard = CHILD.lock().map_err(|_| "Lỗi khóa tiến trình CIT")?;
    if let Some(c) = guard.as_mut() {
        if is_alive(c) {
            return Ok("CIT đã đang chạy ngầm.".into());
        }
    }
    let root = PathBuf::from(dir.trim());
    if !root.is_dir() {
        return Err(format!("Không tìm thấy thư mục CIT Voice Studio: {}", root.display()));
    }
    let python = root.join(".venv").join("Scripts").join("python.exe");
    let launcher = root.join(".venv").join("Scripts").join("vieneu-stream.exe");
    let mut cmd = if python.is_file() {
        let mut c = hidden_cmd(&python.to_string_lossy());
        c.args(["-m", "apps.web_stream"]);
        c
    } else if launcher.is_file() {
        hidden_cmd(&launcher.to_string_lossy())
    } else {
        return Err("Thư mục CIT chưa có môi trường .venv. Hãy chạy run_stream.bat một lần để cài.".into());
    };
    cmd.current_dir(&root)
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let child = cmd.spawn().map_err(|e| format!("Không khởi động được CIT: {e}"))?;
    let pid = child.id();
    *guard = Some(child);
    Ok(format!("Đã khởi động CIT chạy ngầm (PID {pid})."))
}

#[tauri::command]
pub fn stop_cit_backend() -> Result<String, String> {
    stop_owned();
    Ok("Đã tắt CIT chạy ngầm.".into())
}

#[tauri::command]
pub fn cit_backend_owned() -> bool {
    CHILD
        .lock()
        .ok()
        .and_then(|mut g| g.as_mut().map(is_alive))
        .unwrap_or(false)
}

/// Tắt cả cây tiến trình (python của .venv là trình khởi chạy, có tiến trình con).
pub fn stop_owned() {
    if let Ok(mut g) = CHILD.lock() {
        if let Some(mut c) = g.take() {
            if is_alive(&mut c) {
                let _ = hidden_cmd("taskkill")
                    .args(["/PID", &c.id().to_string(), "/T", "/F"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
                let _ = c.kill();
            }
            let _ = c.wait();
        }
    }
}
