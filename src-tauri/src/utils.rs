//! Tiện ích dùng chung: chạy PowerShell ẩn (CREATE_NO_WINDOW), chuẩn hóa đường dẫn tiếng Việt,
//! tạo tên file không trùng, thư mục dữ liệu ứng dụng.

use base64::Engine;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Cờ Windows ẩn cửa sổ console khi spawn tiến trình con.
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Tạo `Command` luôn kèm cờ CREATE_NO_WINDOW.
pub fn hidden_cmd(program: &str) -> Command {
    let mut c = Command::new(program);
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

/// Chạy một đoạn PowerShell ẩn, truyền tham số qua biến môi trường để tránh lỗi trích dẫn / injection.
/// Script được mã hóa `-EncodedCommand` (UTF-16LE Base64) nên an toàn với tiếng Việt và dấu nháy.
pub fn run_ps_env(script: &str, envs: &[(&str, &str)]) -> Result<String, String> {
    let full = format!(
        "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; \
         [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; {script}"
    );
    let utf16: Vec<u8> = full.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);

    let mut cmd = hidden_cmd("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        &encoded,
    ]);
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("Không thể khởi chạy PowerShell: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        let msg = if stderr.is_empty() { stdout } else { clean_ps_error(&stderr) };
        Err(format!("PowerShell báo lỗi: {msg}"))
    }
}

pub fn run_ps(script: &str) -> Result<String, String> {
    run_ps_env(script, &[])
}

/// Rút gọn thông báo lỗi CLIXML của PowerShell.
fn clean_ps_error(s: &str) -> String {
    if s.starts_with("#< CLIXML") {
        let mut msgs = Vec::new();
        for part in s.split("<S S=\"Error\">").skip(1) {
            if let Some(end) = part.find("</S>") {
                msgs.push(part[..end].replace("_x000D__x000A_", " "));
            }
        }
        if !msgs.is_empty() {
            return msgs.join("").trim().to_string();
        }
    }
    s.lines().take(4).collect::<Vec<_>>().join(" ")
}

/// Thư mục dữ liệu ứng dụng: %LOCALAPPDATA%\VoiceAI
pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    let p = base.join("VoiceAI");
    let _ = std::fs::create_dir_all(&p);
    p
}

/// Bảng ánh xạ bí danh thư mục tiếng Việt / tiếng Anh -> thư mục hệ thống.
fn known_folder(alias: &str) -> Option<PathBuf> {
    match alias {
        "màn hình nền" | "man hinh nen" | "màn hình" | "desktop" | "destop" => dirs::desktop_dir(),
        "tải xuống" | "tai xuong" | "download" | "downloads" | "thư mục tải xuống" => dirs::download_dir(),
        "tài liệu" | "tai lieu" | "documents" | "document" | "my documents" => dirs::document_dir(),
        "hình ảnh" | "hinh anh" | "ảnh" | "pictures" | "picture" | "photos" => dirs::picture_dir(),
        "nhạc" | "âm nhạc" | "nhac" | "music" => dirs::audio_dir(),
        "video" | "videos" | "phim" => dirs::video_dir(),
        "thư mục người dùng" | "home" | "user" | "~" => dirs::home_dir(),
        _ => None,
    }
}

/// Chuẩn hóa đường dẫn người dùng nói (vd: "màn hình nền\\Dự án" -> C:\Users\..\Desktop\Dự án).
/// Đường dẫn tương đối không khớp bí danh sẽ được đặt trong Desktop.
pub fn normalize_path(input: &str) -> PathBuf {
    let raw = input.trim().trim_matches(|c| c == '"' || c == '\'').trim();
    if raw.is_empty() {
        return dirs::desktop_dir().unwrap_or_else(|| PathBuf::from("."));
    }
    // Mở rộng biến môi trường dạng %VAR%
    let mut expanded = raw.to_string();
    if expanded.contains('%') {
        for (k, v) in std::env::vars() {
            let pat = format!("%{}%", k);
            if expanded.to_lowercase().contains(&pat.to_lowercase()) {
                let idx = expanded.to_lowercase().find(&pat.to_lowercase()).unwrap_or(0);
                expanded.replace_range(idx..idx + pat.len(), &v);
            }
        }
    }
    let normalized = expanded.replace('/', "\\");
    let p = Path::new(&normalized);
    if p.is_absolute() {
        return p.to_path_buf();
    }

    // Tách phần đầu (bí danh) và phần còn lại.
    let (head, rest) = match normalized.find('\\') {
        Some(i) => (&normalized[..i], normalized[i + 1..].to_string()),
        None => (normalized.as_str(), String::new()),
    };
    let head_lower = head.trim().to_lowercase();
    if let Some(base) = known_folder(&head_lower) {
        return if rest.is_empty() { base } else { base.join(rest) };
    }
    // Thử khớp tiền tố "màn hình nền dự án" (không có dấu \\)
    let lower = normalized.to_lowercase();
    let aliases = [
        "màn hình nền", "man hinh nen", "desktop", "tải xuống", "tai xuong", "downloads", "download",
        "tài liệu", "tai lieu", "documents", "hình ảnh", "hinh anh", "pictures", "nhạc", "music",
        "videos", "video",
    ];
    for a in aliases {
        if lower.starts_with(a) {
            let n_chars = a.chars().count();
            let remainder: String = normalized.chars().skip(n_chars).collect();
            let remainder = remainder.trim().trim_start_matches('\\').to_string();
            if let Some(base) = known_folder(a) {
                return if remainder.is_empty() { base } else { base.join(remainder) };
            }
        }
    }
    dirs::desktop_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(normalized)
}

/// Sinh đường dẫn không trùng: "Tên.ext", "Tên (1).ext", "Tên (2).ext"...
pub fn unique_path(dir: &Path, stem: &str, ext: Option<&str>) -> PathBuf {
    let make = |suffix: String| -> PathBuf {
        match ext {
            Some(e) if !e.is_empty() => dir.join(format!("{stem}{suffix}.{e}")),
            _ => dir.join(format!("{stem}{suffix}")),
        }
    };
    let first = make(String::new());
    if !first.exists() {
        return first;
    }
    let mut i = 1;
    loop {
        let p = make(format!(" ({i})"));
        if !p.exists() {
            return p;
        }
        i += 1;
    }
}

/// Đường dẫn duy nhất cho một mục khi copy/move sang thư mục đích.
pub fn unique_destination(dest_dir: &Path, source: &Path) -> PathBuf {
    let is_dir = source.is_dir();
    let name = source
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Mục mới".into());
    if is_dir {
        return unique_path(dest_dir, &name, None);
    }
    let stem = source
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or(name.clone());
    let ext = source.extension().map(|s| s.to_string_lossy().to_string());
    unique_path(dest_dir, &stem, ext.as_deref())
}

/// Số "ngẫu nhiên" đơn giản dựa trên thời gian (đủ dùng để chọn hình nền).
pub fn pseudo_random(max: usize) -> usize {
    if max == 0 {
        return 0;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut x = (nanos as u64) ^ 0x9E37_79B9_7F4A_7C15;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    (x % max as u64) as usize
}

pub fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}
