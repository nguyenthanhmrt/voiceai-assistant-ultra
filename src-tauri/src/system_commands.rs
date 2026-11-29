//! Module B: Hệ thống, GodMode, Quyền cao nhất, Autostart & Icon.

use crate::fs_commands::send_ctrl_v;
use crate::utils::{app_data_dir, hidden_cmd, normalize_path, now_millis, pseudo_random, run_ps, run_ps_env};
use base64::Engine;
use enigo::{Direction, Enigo, Key, Keyboard, Settings};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

// ------------------------------------------------------------------
// 1. Hình nền ngẫu nhiên
// ------------------------------------------------------------------
fn apply_wallpaper(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER,
    };
    let mut wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            wide.as_mut_ptr() as *mut core::ffi::c_void,
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
    };
    if ok == 0 {
        Err("Windows từ chối đặt hình nền (SPI_SETDESKWALLPAPER thất bại).".into())
    } else {
        Ok(())
    }
}

fn collect_images(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if depth > 0 {
                collect_images(&p, depth - 1, out);
            }
        } else if let Some(ext) = p.extension() {
            let ext = ext.to_string_lossy().to_lowercase();
            if ["jpg", "jpeg", "png", "bmp", "webp"].contains(&ext.as_str()) {
                out.push(p);
            }
        }
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn change_random_wallpaper(
    source: Option<String>,
    folder_path: Option<String>,
    topic: Option<String>,
) -> Result<String, String> {
    let source = source.unwrap_or_else(|| "local".into()).to_lowercase();
    if source == "online" {
        let dir = app_data_dir().join("wallpapers");
        std::fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục hình nền: {e}"))?;
        let topic = topic.unwrap_or_default().trim().replace(' ', ",");
        let urls: Vec<String> = if topic.is_empty() {
            vec![format!("https://picsum.photos/3840/2160?random={}", now_millis())]
        } else {
            vec![
                format!("https://loremflickr.com/3840/2160/{}?lock={}", topic, now_millis() % 100000),
                format!("https://picsum.photos/3840/2160?random={}", now_millis()),
            ]
        };
        let client = reqwest::Client::builder()
            .user_agent("VoiceAI-Assistant-Ultra/1.0")
            .timeout(std::time::Duration::from_secs(40))
            .build()
            .map_err(|e| e.to_string())?;
        let mut last_err = String::new();
        for url in urls {
            match client.get(&url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    let bytes = resp.bytes().await.map_err(|e| format!("Lỗi tải ảnh: {e}"))?;
                    if bytes.len() < 10_000 {
                        last_err = "Ảnh tải về quá nhỏ/không hợp lệ".into();
                        continue;
                    }
                    let path = dir.join(format!("wallpaper_{}.jpg", now_millis()));
                    std::fs::write(&path, &bytes).map_err(|e| format!("Không lưu được ảnh: {e}"))?;
                    apply_wallpaper(&path)?;
                    return Ok(format!("Đã tải và đặt hình nền mới (online): {}", path.display()));
                }
                Ok(resp) => last_err = format!("Máy chủ ảnh trả về mã {}", resp.status()),
                Err(e) => last_err = format!("Không kết nối được: {e}"),
            }
        }
        return Err(format!("Không tải được hình nền online. {last_err}"));
    }

    let dir = match folder_path.filter(|f| !f.trim().is_empty()) {
        Some(f) => normalize_path(&f),
        None => dirs::picture_dir().ok_or("Không tìm thấy thư mục Hình ảnh.")?,
    };
    let mut imgs = Vec::new();
    collect_images(&dir, 2, &mut imgs);
    let wall_dir = app_data_dir().join("wallpapers");
    if imgs.is_empty() {
        collect_images(&wall_dir, 0, &mut imgs);
    }
    if imgs.is_empty() {
        return Err(format!("Không có ảnh nào trong '{}'. Hãy thử nguồn online.", dir.display()));
    }
    let pick = &imgs[pseudo_random(imgs.len())];
    apply_wallpaper(pick)?;
    Ok(format!("Đã đổi hình nền: {}", pick.display()))
}

// ------------------------------------------------------------------
// 2. Ứng dụng, URL, âm lượng, độ sáng, cài đặt, hành động hệ thống
// ------------------------------------------------------------------
fn app_alias(name: &str) -> Option<&'static str> {
    let n = name.trim().to_lowercase();
    let n = n.as_str();
    Some(match n {
        "máy tính" | "may tinh" | "calculator" | "calc" | "máy tính bỏ túi" => "calc.exe",
        "notepad" | "sổ tay" | "ghi chú" | "note" => "notepad.exe",
        "paint" | "vẽ" | "mspaint" => "mspaint.exe",
        "chrome" | "google chrome" | "trình duyệt chrome" => "chrome.exe",
        "edge" | "microsoft edge" | "trình duyệt" | "trình duyệt web" => "msedge.exe",
        "firefox" => "firefox.exe",
        "word" | "microsoft word" => "winword.exe",
        "excel" | "microsoft excel" => "excel.exe",
        "powerpoint" | "microsoft powerpoint" => "powerpnt.exe",
        "outlook" => "outlook.exe",
        "file explorer" | "explorer" | "quản lý tập tin" | "this pc" | "máy tính của tôi" => "explorer.exe",
        "cài đặt" | "settings" | "cài đặt windows" => "ms-settings:",
        "task manager" | "quản lý tác vụ" | "trình quản lý tác vụ" => "taskmgr.exe",
        "cmd" | "command prompt" | "dấu nhắc lệnh" => "cmd.exe",
        "powershell" => "powershell.exe",
        "terminal" | "windows terminal" => "wt.exe",
        "vscode" | "vs code" | "visual studio code" => "code",
        "snipping tool" | "công cụ cắt" | "chụp màn hình" => "ms-screenclip:",
        "camera" | "máy ảnh" => "microsoft.windows.camera:",
        "store" | "microsoft store" | "cửa hàng" => "ms-windows-store:",
        "lịch" | "calendar" => "outlookcal:",
        "đồng hồ" | "clock" | "báo thức" => "ms-clock:",
        _ => return None,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn open_app(name: String) -> Result<String, String> {
    if let Some(target) = app_alias(&name) {
        let r = run_ps_env("Start-Process $env:VOICEAI_T", &[("VOICEAI_T", target)]);
        if r.is_ok() {
            return Ok(format!("Đã mở {name}."));
        }
    }
    let script = r#"
$n = $env:VOICEAI_APP
$app = Get-StartApps | Where-Object { $_.Name -like "*$n*" } | Sort-Object { $_.Name.Length } | Select-Object -First 1
if ($app) { Start-Process explorer.exe -ArgumentList ("shell:AppsFolder\" + $app.AppID); "Đã mở " + $app.Name }
else { Start-Process $n; "Đã mở " + $n }
"#;
    run_ps_env(script, &[("VOICEAI_APP", name.trim())])
        .map_err(|e| format!("Không tìm thấy ứng dụng '{name}'. {e}"))
}

#[tauri::command(rename_all = "snake_case")]
pub fn open_url(url: String) -> Result<String, String> {
    let mut u = url.trim().to_string();
    if !u.contains("://") && !u.starts_with("mailto:") {
        u = format!("https://{u}");
    }
    if !(u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:")) {
        return Err("Chỉ hỗ trợ liên kết http/https/mailto.".into());
    }
    hidden_cmd("rundll32.exe")
        .args(["url.dll,FileProtocolHandler", &u])
        .spawn()
        .map_err(|e| format!("Không mở được liên kết: {e}"))?;
    Ok(format!("Đã mở liên kết: {u}"))
}

fn new_enigo() -> Result<Enigo, String> {
    Enigo::new(&Settings::default()).map_err(|e| format!("Không khởi tạo được bàn phím ảo: {e:?}"))
}

fn press_n(enigo: &mut Enigo, key: Key, n: u32) -> Result<(), String> {
    for _ in 0..n {
        enigo.key(key, Direction::Click).map_err(|e| format!("{e:?}"))?;
        std::thread::sleep(std::time::Duration::from_millis(8));
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn control_volume(action: String, level: Option<u32>) -> Result<String, String> {
    let mut enigo = new_enigo()?;
    let a = action.to_lowercase();
    let msg = match a.as_str() {
        "up" | "tăng" => {
            let step = level.unwrap_or(10).clamp(2, 100);
            press_n(&mut enigo, Key::VolumeUp, step / 2)?;
            format!("Đã tăng âm lượng khoảng {step}%.")
        }
        "down" | "giảm" => {
            let step = level.unwrap_or(10).clamp(2, 100);
            press_n(&mut enigo, Key::VolumeDown, step / 2)?;
            format!("Đã giảm âm lượng khoảng {step}%.")
        }
        "mute" | "unmute" | "toggle_mute" | "tắt tiếng" => {
            press_n(&mut enigo, Key::VolumeMute, 1)?;
            "Đã bật/tắt chế độ im lặng.".into()
        }
        "set" | "đặt" => {
            let lv = level.unwrap_or(50).min(100);
            press_n(&mut enigo, Key::VolumeDown, 50)?;
            press_n(&mut enigo, Key::VolumeUp, lv / 2)?;
            format!("Đã đặt âm lượng ở mức {lv}%.")
        }
        _ => return Err("Hành động âm lượng không hợp lệ (up | down | mute | set).".into()),
    };
    Ok(msg)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn control_brightness(level: u32) -> Result<String, String> {
    let lv = level.min(100).to_string();
    run_ps_env(
        "$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods; \
         Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{Timeout=1; Brightness=[byte]$env:VOICEAI_LV} | Out-Null",
        &[("VOICEAI_LV", &lv)],
    )
    .map_err(|_| "Màn hình này không hỗ trợ chỉnh độ sáng qua phần mềm (thường chỉ laptop hỗ trợ).".to_string())?;
    Ok(format!("Đã đặt độ sáng màn hình {lv}%."))
}

fn state_on(state: &str, current_on: bool) -> bool {
    match state.to_lowercase().as_str() {
        "on" | "bật" | "true" | "enable" | "1" => true,
        "off" | "tắt" | "false" | "disable" | "0" => false,
        _ => !current_on, // toggle
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn toggle_system_setting(setting: String, state: Option<String>) -> Result<String, String> {
    let st = state.unwrap_or_else(|| "toggle".into());
    let key = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    let adv = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
    match setting.to_lowercase().as_str() {
        "dark_mode" | "chế độ tối" => {
            let cur = run_ps(&format!("(Get-ItemProperty -Path '{key}' -Name AppsUseLightTheme).AppsUseLightTheme"))
                .unwrap_or_else(|_| "1".into());
            let dark_now = cur.trim() == "0";
            let dark = state_on(&st, dark_now);
            let v = if dark { 0 } else { 1 };
            run_ps(&format!(
                "Set-ItemProperty -Path '{key}' -Name AppsUseLightTheme -Value {v} -Type DWord; \
                 Set-ItemProperty -Path '{key}' -Name SystemUsesLightTheme -Value {v} -Type DWord"
            ))?;
            Ok(if dark { "Đã bật Chế độ tối." } else { "Đã bật Chế độ sáng." }.into())
        }
        "transparency" | "hiệu ứng trong suốt" => {
            let on = state_on(&st, true);
            run_ps(&format!(
                "Set-ItemProperty -Path '{key}' -Name EnableTransparency -Value {} -Type DWord",
                on as u8
            ))?;
            Ok(format!("Đã {} hiệu ứng trong suốt.", if on { "bật" } else { "tắt" }))
        }
        "hidden_files" | "file ẩn" => {
            let cur = run_ps(&format!("(Get-ItemProperty -Path '{adv}' -Name Hidden).Hidden")).unwrap_or_default();
            let on = state_on(&st, cur.trim() == "1");
            run_ps(&format!(
                "Set-ItemProperty -Path '{adv}' -Name Hidden -Value {} -Type DWord",
                if on { 1 } else { 2 }
            ))?;
            Ok(format!("Đã {} hiển thị file ẩn (nhấn F5 trong Explorer để cập nhật).", if on { "bật" } else { "tắt" }))
        }
        "file_extensions" | "đuôi file" => {
            let cur = run_ps(&format!("(Get-ItemProperty -Path '{adv}' -Name HideFileExt).HideFileExt")).unwrap_or_default();
            let on = state_on(&st, cur.trim() == "0");
            run_ps(&format!(
                "Set-ItemProperty -Path '{adv}' -Name HideFileExt -Value {} -Type DWord",
                if on { 0 } else { 1 }
            ))?;
            Ok(format!("Đã {} hiển thị phần mở rộng file.", if on { "bật" } else { "tắt" }))
        }
        other => {
            let uri = match other {
                "wifi" => "ms-settings:network-wifi",
                "bluetooth" => "ms-settings:bluetooth",
                "night_light" | "ánh sáng ban đêm" => "ms-settings:nightlight",
                "airplane_mode" | "chế độ máy bay" => "ms-settings:network-airplanemode",
                "display" | "màn hình" => "ms-settings:display",
                "sound" | "âm thanh" => "ms-settings:sound",
                "focus_assist" | "không làm phiền" => "ms-settings:quiethours",
                "battery_saver" | "tiết kiệm pin" => "ms-settings:batterysaver",
                "windows_update" | "cập nhật" => "ms-settings:windowsupdate",
                _ => return Err(format!("Chưa hỗ trợ cài đặt '{other}'. Hãy dùng run_safe_powershell.")),
            };
            run_ps_env("Start-Process $env:VOICEAI_URI", &[("VOICEAI_URI", uri)])?;
            Ok(format!("Đã mở trang Cài đặt '{other}' để bạn bật/tắt (Windows không cho phép đổi trực tiếp)."))
        }
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn system_action(action: String) -> Result<String, String> {
    match action.to_lowercase().as_str() {
        "lock" => {
            hidden_cmd("rundll32.exe")
                .args(["user32.dll,LockWorkStation"])
                .spawn()
                .map_err(|e| e.to_string())?;
            Ok("Đã khóa máy tính.".into())
        }
        "sleep" => {
            hidden_cmd("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .spawn()
                .map_err(|e| e.to_string())?;
            Ok("Máy tính đang chuyển sang chế độ ngủ.".into())
        }
        "shutdown" => {
            hidden_cmd("shutdown.exe").args(["/s", "/t", "10"]).spawn().map_err(|e| e.to_string())?;
            Ok("Máy tính sẽ tắt sau 10 giây (gõ 'shutdown /a' để hủy).".into())
        }
        "restart" => {
            hidden_cmd("shutdown.exe").args(["/r", "/t", "10"]).spawn().map_err(|e| e.to_string())?;
            Ok("Máy tính sẽ khởi động lại sau 10 giây.".into())
        }
        "cancel_shutdown" => {
            hidden_cmd("shutdown.exe").args(["/a"]).spawn().map_err(|e| e.to_string())?;
            Ok("Đã hủy lệnh tắt/khởi động lại.".into())
        }
        "empty_recycle_bin" => {
            run_ps("Clear-RecycleBin -Force -ErrorAction SilentlyContinue")?;
            Ok("Đã dọn sạch Thùng rác.".into())
        }
        _ => Err("Hành động không hợp lệ (lock | sleep | shutdown | restart | empty_recycle_bin).".into()),
    }
}

// ------------------------------------------------------------------
// 3. PowerShell an toàn
// ------------------------------------------------------------------
const BLOCKLIST: &[&str] = &[
    "format-volume", "format c:", "format-disk", "clear-disk", "initialize-disk", "remove-partition",
    "diskpart", "bcdedit", "bootrec", "cipher /w", "vssadmin delete", "wbadmin delete",
    "remove-item c:\\windows", "rm -r c:\\", "rm -rf", "rd /s /q c:\\", "del /s /q c:\\",
    "remove-item -path c:\\ ", "system32", "takeown", "icacls c:\\", "reg delete hklm",
    "remove-itemproperty -path hklm", "set-mppreference -disable", "disable-computerrestore",
    "stop-computer", "restart-computer", "shutdown", "net user", "net localgroup administrators",
    "invoke-webrequest", "iwr ", "downloadstring", "downloadfile", "invoke-expression", "iex ",
    "iex(", "start-bitstransfer", "-encodedcommand", "frombase64string", "mimikatz",
    "set-executionpolicy unrestricted", "remove-item -recurse -force c:", "kill -name csrss",
    "stop-process -name csrss", "stop-process -name wininit", "stop-process -name lsass",
    "remove-item $env:windir", "remove-item $env:systemroot", "uninstall-windowsfeature",
];

#[tauri::command(rename_all = "snake_case")]
pub async fn run_safe_powershell(script: String) -> Result<String, String> {
    let lower = script.to_lowercase().replace('`', "");
    if let Some(bad) = BLOCKLIST.iter().find(|b| lower.contains(*b)) {
        return Err(format!(
            "Lệnh bị chặn vì chứa thao tác nguy hiểm '{bad}'. VoiceAI không thực thi lệnh có thể phá hoại hệ thống."
        ));
    }
    let out = run_ps(&script)?;
    let trimmed: String = out.chars().take(4000).collect();
    Ok(if trimmed.is_empty() { "Lệnh PowerShell đã chạy xong (không có đầu ra).".into() } else { trimmed })
}

// ------------------------------------------------------------------
// 4. Tự động điền văn bản (qua Clipboard tạm thời)
// ------------------------------------------------------------------
#[tauri::command(rename_all = "snake_case")]
pub async fn autofill_text(text: String, press_enter: Option<bool>) -> Result<String, String> {
    let backup = run_ps("Get-Clipboard -Raw -ErrorAction SilentlyContinue").unwrap_or_default();
    run_ps_env("Set-Clipboard -Value $env:VOICEAI_TEXT", &[("VOICEAI_TEXT", &text)])?;
    std::thread::sleep(std::time::Duration::from_millis(120));
    send_ctrl_v()?;
    std::thread::sleep(std::time::Duration::from_millis(350));
    if press_enter.unwrap_or(false) {
        let mut enigo = new_enigo()?;
        enigo.key(Key::Return, Direction::Click).map_err(|e| format!("{e:?}"))?;
    }
    // Khôi phục Clipboard cũ
    if backup.is_empty() {
        let _ = run_ps("Set-Clipboard -Value $null -ErrorAction SilentlyContinue");
    } else {
        let _ = run_ps_env("Set-Clipboard -Value $env:VOICEAI_TEXT", &[("VOICEAI_TEXT", &backup)]);
    }
    Ok(format!(
        "Đã điền {} ký tự{}.",
        text.chars().count(),
        if press_enter.unwrap_or(false) { " và nhấn Enter" } else { "" }
    ))
}

// ------------------------------------------------------------------
// 5. GodMode & công cụ quản trị / 6. Ứng dụng ẩn tùy chỉnh
// ------------------------------------------------------------------
fn launch(program: &str, args: &str, as_admin: bool) -> Result<(), String> {
    if as_admin {
        let script = if args.is_empty() {
            "Start-Process -FilePath $env:VOICEAI_P -Verb RunAs".to_string()
        } else {
            "Start-Process -FilePath $env:VOICEAI_P -ArgumentList $env:VOICEAI_A -Verb RunAs".to_string()
        };
        run_ps_env(&script, &[("VOICEAI_P", program), ("VOICEAI_A", args)])
            .map_err(|e| {
                if e.contains("canceled") || e.contains("hủy") {
                    "Bạn đã từ chối hộp thoại UAC.".to_string()
                } else {
                    e
                }
            })?;
    } else {
        let mut c = hidden_cmd(program);
        if !args.is_empty() {
            c.arg(args);
        }
        if c.spawn().is_err() {
            let script = if args.is_empty() {
                "Start-Process -FilePath $env:VOICEAI_P"
            } else {
                "Start-Process -FilePath $env:VOICEAI_P -ArgumentList $env:VOICEAI_A"
            };
            run_ps_env(script, &[("VOICEAI_P", program), ("VOICEAI_A", args)])?;
        }
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn open_godmode_tool(tool_name: String, as_admin: Option<bool>) -> Result<String, String> {
    let admin = as_admin.unwrap_or(false);
    let (prog, args, label): (&str, &str, &str) = match tool_name.to_lowercase().as_str() {
        "godmode" | "god_mode" => (
            "explorer.exe",
            "shell:::{ED7BA470-8E54-465E-825C-99712043E01C}",
            "GodMode (All Tasks)",
        ),
        "regedit" | "registry" => ("regedit.exe", "", "Registry Editor"),
        "gpedit" | "group_policy" => ("mmc.exe", "gpedit.msc", "Group Policy Editor"),
        "services" => ("mmc.exe", "services.msc", "Services"),
        "task_scheduler" => ("mmc.exe", "taskschd.msc", "Task Scheduler"),
        "device_manager" => ("mmc.exe", "devmgmt.msc", "Device Manager"),
        "msconfig" => ("msconfig.exe", "", "System Configuration"),
        "resource_monitor" => ("resmon.exe", "", "Resource Monitor"),
        "control_panel" => ("control.exe", "", "Control Panel"),
        "event_viewer" => ("mmc.exe", "eventvwr.msc", "Event Viewer"),
        "computer_management" => ("mmc.exe", "compmgmt.msc", "Computer Management"),
        "disk_management" => ("mmc.exe", "diskmgmt.msc", "Disk Management"),
        "firewall" => ("mmc.exe", "wf.msc", "Windows Firewall nâng cao"),
        "task_manager" => ("taskmgr.exe", "", "Task Manager"),
        "system_properties" => ("SystemPropertiesAdvanced.exe", "", "System Properties"),
        "cmd" => ("cmd.exe", "", "Command Prompt"),
        "powershell" => ("powershell.exe", "", "PowerShell"),
        other => return Err(format!("Công cụ '{other}' không được hỗ trợ.")),
    };
    // cmd/powershell cần cửa sổ hiển thị -> dùng Start-Process
    if prog == "cmd.exe" || prog == "powershell.exe" {
        let script = if admin {
            "Start-Process -FilePath $env:VOICEAI_P -Verb RunAs"
        } else {
            "Start-Process -FilePath $env:VOICEAI_P"
        };
        run_ps_env(script, &[("VOICEAI_P", prog)])?;
    } else {
        launch(prog, args, admin)?;
    }
    Ok(format!("Đã mở {label}{}.", if admin { " với quyền Quản trị viên" } else { "" }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn launch_custom_hidden_app(path: String, as_admin: Option<bool>) -> Result<String, String> {
    let p = normalize_path(&path);
    if !p.exists() {
        return Err(format!("Đường dẫn không tồn tại: {}", p.display()));
    }
    let ps = p.to_string_lossy().to_string();
    if p.is_dir() {
        hidden_cmd("explorer.exe").arg(&ps).spawn().map_err(|e| e.to_string())?;
        return Ok(format!("Đã mở thư mục ẩn: {ps}"));
    }
    let script = if as_admin.unwrap_or(false) {
        "Start-Process -FilePath $env:VOICEAI_P -Verb RunAs"
    } else {
        "Start-Process -FilePath $env:VOICEAI_P"
    };
    run_ps_env(script, &[("VOICEAI_P", &ps)])?;
    Ok(format!("Đã khởi chạy: {ps}"))
}

// ------------------------------------------------------------------
// 7. Quyền cao nhất & Autostart
// ------------------------------------------------------------------
pub const TASK_NAME: &str = "VoiceAIAssistantUltra_Admin";

#[tauri::command(rename_all = "snake_case")]
pub fn is_running_as_admin() -> bool {
    is_elevated::is_elevated()
}

#[tauri::command(rename_all = "snake_case")]
pub fn restart_as_admin(app: AppHandle) -> Result<String, String> {
    if is_elevated::is_elevated() {
        return Ok("Ứng dụng đã chạy với quyền Quản trị viên.".into());
    }
    let exe = std::env::current_exe().map_err(|e| format!("Không xác định được file thực thi: {e}"))?;
    let exe_s = exe.to_string_lossy().to_string();
    run_ps_env("Start-Process -FilePath $env:VOICEAI_EXE -Verb RunAs", &[("VOICEAI_EXE", &exe_s)])
        .map_err(|_| "Không thể nâng quyền: bạn đã từ chối UAC hoặc chính sách hệ thống chặn.".to_string())?;
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(400));
        handle.exit(0);
    });
    Ok("Đang khởi động lại với quyền Quản trị viên...".into())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn set_highest_privilege_autostart(enable: bool, lock_on_boot: bool) -> Result<String, String> {
    if !is_elevated::is_elevated() {
        return Err("Cần chạy ứng dụng với quyền Quản trị viên để đăng ký tác vụ quyền cao nhất. Hãy bấm 'Khởi động lại với quyền Admin'.".into());
    }
    if !enable {
        let out = hidden_cmd("schtasks.exe")
            .args(["/delete", "/tn", TASK_NAME, "/f"])
            .output()
            .map_err(|e| e.to_string())?;
        return if out.status.success() {
            Ok("Đã gỡ tác vụ tự khởi động quyền cao nhất.".into())
        } else {
            Ok("Không có tác vụ nào để gỡ (đã tắt).".into())
        };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut tr = format!("\"{}\" --hidden", exe.display());
    if lock_on_boot {
        tr.push_str(" --lock-on-boot");
    }
    let out = hidden_cmd("schtasks.exe")
        .args(["/create", "/tn", TASK_NAME, "/tr", &tr, "/sc", "onlogon", "/rl", "highest", "/f"])
        .output()
        .map_err(|e| format!("Không chạy được schtasks: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "Đăng ký Task Scheduler thất bại: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    // Cho phép chạy khi dùng pin & không giới hạn thời gian (best effort).
    let _ = run_ps_env(
        "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable; \
         Set-ScheduledTask -TaskName $env:VOICEAI_TASK -Settings $s | Out-Null",
        &[("VOICEAI_TASK", TASK_NAME)],
    );
    Ok(format!(
        "Đã đăng ký tự khởi động ngầm ở quyền cao nhất (không hiện UAC){}.",
        if lock_on_boot { " kèm Màn hình khóa khi khởi động" } else { "" }
    ))
}

#[tauri::command(rename_all = "snake_case")]
pub fn get_highest_privilege_autostart() -> Result<String, String> {
    let out = hidden_cmd("schtasks.exe")
        .args(["/query", "/tn", TASK_NAME, "/xml"])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Ok(serde_json::json!({"enabled": false, "lock_on_boot": false}).to_string());
    }
    let xml = String::from_utf8_lossy(&out.stdout).to_string();
    Ok(serde_json::json!({"enabled": true, "lock_on_boot": xml.contains("--lock-on-boot")}).to_string())
}

// ------------------------------------------------------------------
// 8. Icon runtime (Tray + Taskbar)
// ------------------------------------------------------------------
fn icon_path() -> PathBuf {
    app_data_dir().join("custom_icon.png")
}

fn rgba_to_tauri(img: image::RgbaImage) -> tauri::image::Image<'static> {
    let (w, h) = img.dimensions();
    tauri::image::Image::new_owned(img.into_raw(), w, h)
}

pub fn load_saved_icon() -> Option<tauri::image::Image<'static>> {
    let bytes = std::fs::read(icon_path()).ok()?;
    let img = image::load_from_memory(&bytes).ok()?.to_rgba8();
    Some(rgba_to_tauri(img))
}

pub fn apply_icon(app: &AppHandle, icon: tauri::image::Image<'static>) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_icon(Some(icon.clone()));
    }
    for (_, w) in app.webview_windows() {
        let _ = w.set_icon(icon.clone());
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn update_runtime_icon(app: AppHandle, image_base64: String) -> Result<String, String> {
    let data = image_base64
        .split_once(',')
        .map(|(_, d)| d.to_string())
        .unwrap_or(image_base64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|e| format!("Dữ liệu ảnh Base64 không hợp lệ: {e}"))?;
    let mut img = image::load_from_memory(&bytes)
        .map_err(|e| format!("Không đọc được ảnh: {e}"))?;
    if img.width() > 256 || img.height() > 256 {
        img = img.resize(256, 256, image::imageops::FilterType::Lanczos3);
    }
    let rgba = img.to_rgba8();
    rgba.save_with_format(icon_path(), image::ImageFormat::Png)
        .map_err(|e| format!("Không lưu được icon: {e}"))?;
    apply_icon(&app, rgba_to_tauri(rgba));
    Ok("Đã cập nhật icon System Tray & Taskbar.".into())
}

#[tauri::command(rename_all = "snake_case")]
pub fn reset_runtime_icon(app: AppHandle) -> Result<String, String> {
    let _ = std::fs::remove_file(icon_path());
    if let Some(icon) = app.default_window_icon().cloned() {
        apply_icon(&app, icon.to_owned());
    }
    Ok("Đã khôi phục icon mặc định.".into())
}

// ------------------------------------------------------------------
// Cờ bảo mật đồng bộ cho Rust (để quyết định có khóa khi khởi động hay không)
// ------------------------------------------------------------------
fn security_flag_path() -> PathBuf {
    app_data_dir().join("security.flag")
}

pub fn security_configured() -> bool {
    security_flag_path().exists()
}

#[tauri::command(rename_all = "snake_case")]
pub fn sync_security_flag(configured: bool) -> Result<String, String> {
    let p = security_flag_path();
    if configured {
        std::fs::write(&p, b"1").map_err(|e| e.to_string())?;
    } else {
        let _ = std::fs::remove_file(&p);
    }
    Ok("Đã đồng bộ trạng thái bảo mật.".into())
}
