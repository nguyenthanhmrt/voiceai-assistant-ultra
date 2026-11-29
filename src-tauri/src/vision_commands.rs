//! Module C: Thị giác máy tính (chụp màn hình) & điều khiển Chuột/Phím.

use base64::Engine;
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use xcap::Monitor;

#[derive(Serialize, Clone)]
pub struct ScreenCapture {
    pub base64: String,
    pub logical_width: u32,
    pub logical_height: u32,
    pub scale_factor: f32,
    pub physical_width: u32,
    pub physical_height: u32,
}

fn primary_monitor() -> Result<Monitor, String> {
    let mut monitors = Monitor::all().map_err(|e| format!("Không liệt kê được màn hình: {e}"))?;
    if monitors.is_empty() {
        return Err("Không tìm thấy màn hình nào.".into());
    }
    let idx = monitors.iter().position(|m| m.is_primary()).unwrap_or(0);
    Ok(monitors.swap_remove(idx))
}

fn new_enigo() -> Result<Enigo, String> {
    Enigo::new(&Settings::default()).map_err(|e| format!("Không khởi tạo được chuột/phím ảo: {e:?}"))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn capture_screen(app: AppHandle, hide_overlay: Option<bool>) -> Result<ScreenCapture, String> {
    // Ẩn Overlay tạm thời để AI không "thấy" chính cửa sổ trợ lý.
    let main = app.get_webview_window("main");
    let was_visible = main.as_ref().and_then(|w| w.is_visible().ok()).unwrap_or(false);
    let hide = hide_overlay.unwrap_or(true) && was_visible;
    if hide {
        if let Some(w) = &main {
            let _ = w.hide();
        }
        std::thread::sleep(std::time::Duration::from_millis(220));
    }

    let result = (|| -> Result<ScreenCapture, String> {
        let monitor = primary_monitor()?;
        let scale = monitor.scale_factor();
        let img = monitor
            .capture_image()
            .map_err(|e| format!("Chụp màn hình thất bại: {e}"))?;
        let (pw, ph) = img.dimensions();
        let max_w = 1280u32;
        let (nw, nh) = if pw > max_w {
            (max_w, ((ph as f64) * (max_w as f64) / (pw as f64)).round() as u32)
        } else {
            (pw, ph)
        };
        let resized = if nw != pw {
            image::imageops::resize(&img, nw, nh, image::imageops::FilterType::Triangle)
        } else {
            img
        };
        let rgb = image::DynamicImage::ImageRgba8(resized).to_rgb8();
        let mut buf: Vec<u8> = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 72)
            .encode_image(&rgb)
            .map_err(|e| format!("Nén JPEG thất bại: {e}"))?;
        let s = if scale > 0.0 { scale } else { 1.0 };
        Ok(ScreenCapture {
            base64: base64::engine::general_purpose::STANDARD.encode(&buf),
            logical_width: ((pw as f32) / s).round() as u32,
            logical_height: ((ph as f32) / s).round() as u32,
            scale_factor: s,
            physical_width: pw,
            physical_height: ph,
        })
    })();

    if hide {
        if let Some(w) = &main {
            let _ = w.show();
        }
    }
    result
}

/// Quy đổi tọa độ chuẩn hóa 0..1000 sang pixel vật lý của màn hình chính.
/// Ứng dụng Tauri chạy ở chế độ Per-Monitor DPI Aware nên enigo dùng pixel vật lý.
fn to_pixels(norm_x: f64, norm_y: f64) -> Result<(i32, i32), String> {
    let m = primary_monitor()?;
    let nx = norm_x.clamp(0.0, 1000.0) / 1000.0;
    let ny = norm_y.clamp(0.0, 1000.0) / 1000.0;
    let x = m.x() + (nx * m.width() as f64).round() as i32;
    let y = m.y() + (ny * m.height() as f64).round() as i32;
    Ok((x, y))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn mouse_action(
    action: String,
    norm_x: Option<f64>,
    norm_y: Option<f64>,
    scroll_delta: Option<i32>,
) -> Result<String, String> {
    let mut enigo = new_enigo()?;
    let err = |e: enigo::InputError| format!("Lỗi điều khiển chuột: {e:?}");
    let pos = match (norm_x, norm_y) {
        (Some(x), Some(y)) => {
            let (px, py) = to_pixels(x, y)?;
            enigo.move_mouse(px, py, Coordinate::Abs).map_err(err)?;
            std::thread::sleep(std::time::Duration::from_millis(60));
            Some((px, py))
        }
        _ => None,
    };
    let a = action.to_lowercase();
    match a.as_str() {
        "click" | "left_click" => enigo.button(Button::Left, Direction::Click).map_err(err)?,
        "double_click" => {
            enigo.button(Button::Left, Direction::Click).map_err(err)?;
            std::thread::sleep(std::time::Duration::from_millis(70));
            enigo.button(Button::Left, Direction::Click).map_err(err)?;
        }
        "right_click" => enigo.button(Button::Right, Direction::Click).map_err(err)?,
        "move" => {
            if pos.is_none() {
                return Err("Thiếu tọa độ norm_x / norm_y cho thao tác di chuột.".into());
            }
        }
        "scroll" => {
            // Dương = cuộn xuống, âm = cuộn lên
            let d = scroll_delta.unwrap_or(3);
            enigo.scroll(d, Axis::Vertical).map_err(err)?;
        }
        _ => return Err("Thao tác chuột không hợp lệ (click | double_click | right_click | move | scroll).".into()),
    }
    Ok(match pos {
        Some((x, y)) => format!("Đã thực hiện '{a}' tại pixel ({x}, {y})."),
        None => format!("Đã thực hiện '{a}' tại vị trí chuột hiện tại."),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn type_text(text: String) -> Result<String, String> {
    let mut enigo = new_enigo()?;
    enigo
        .text(&text)
        .map_err(|e| format!("Không gõ được văn bản: {e:?}"))?;
    Ok(format!("Đã gõ {} ký tự.", text.chars().count()))
}

fn parse_key(token: &str) -> Option<Key> {
    let t = token.trim().to_lowercase();
    Some(match t.as_str() {
        "ctrl" | "control" => Key::Control,
        "shift" => Key::Shift,
        "alt" => Key::Alt,
        "win" | "windows" | "meta" | "super" | "cmd" => Key::Meta,
        "enter" | "return" => Key::Return,
        "tab" => Key::Tab,
        "esc" | "escape" => Key::Escape,
        "space" | "spacebar" => Key::Space,
        "backspace" => Key::Backspace,
        "delete" | "del" => Key::Delete,
        "up" | "arrowup" => Key::UpArrow,
        "down" | "arrowdown" => Key::DownArrow,
        "left" | "arrowleft" => Key::LeftArrow,
        "right" | "arrowright" => Key::RightArrow,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" | "pgup" => Key::PageUp,
        "pagedown" | "pgdn" => Key::PageDown,
        "capslock" => Key::CapsLock,
        "f1" => Key::F1,
        "f2" => Key::F2,
        "f3" => Key::F3,
        "f4" => Key::F4,
        "f5" => Key::F5,
        "f6" => Key::F6,
        "f7" => Key::F7,
        "f8" => Key::F8,
        "f9" => Key::F9,
        "f10" => Key::F10,
        "f11" => Key::F11,
        "f12" => Key::F12,
        "volumeup" => Key::VolumeUp,
        "volumedown" => Key::VolumeDown,
        "volumemute" | "mute" => Key::VolumeMute,
        "playpause" | "mediaplaypause" => Key::MediaPlayPause,
        "nexttrack" => Key::MediaNextTrack,
        "prevtrack" => Key::MediaPrevTrack,
        "plus" => Key::Unicode('+'),
        "minus" => Key::Unicode('-'),
        s if s.chars().count() == 1 => Key::Unicode(s.chars().next()?),
        _ => return None,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn press_hotkey(keys: String) -> Result<String, String> {
    let tokens: Vec<&str> = keys
        .split(|c| c == '+' || c == ',' || c == ' ')
        .filter(|s| !s.trim().is_empty())
        .collect();
    if tokens.is_empty() {
        return Err("Chưa chỉ định phím (vd: 'ctrl+c', 'alt+tab', 'win+d').".into());
    }
    let mut parsed = Vec::new();
    for t in &tokens {
        parsed.push(parse_key(t).ok_or_else(|| format!("Không nhận diện được phím '{t}'."))?);
    }
    let mut enigo = new_enigo()?;
    let err = |e: enigo::InputError| format!("Lỗi gửi phím: {e:?}");
    let (last, mods) = parsed.split_last().ok_or("Tổ hợp phím trống")?;
    for m in mods {
        enigo.key(*m, Direction::Press).map_err(err)?;
    }
    std::thread::sleep(std::time::Duration::from_millis(30));
    let r = enigo.key(*last, Direction::Click);
    for m in mods.iter().rev() {
        let _ = enigo.key(*m, Direction::Release);
    }
    r.map_err(err)?;
    Ok(format!("Đã nhấn tổ hợp phím: {}", tokens.join(" + ")))
}
