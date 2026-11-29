//! VoiceAI Assistant Ultra - lõi Tauri v2.
//! Đăng ký toàn bộ lệnh, System Tray, phím tắt toàn cục, Autostart và Màn hình khóa khởi động.

mod cit_backend;
mod fs_commands;
mod system_commands;
mod utils;
mod vision_commands;

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Trạng thái toàn cục: đang ở Màn hình khóa khởi động hay không.
pub static IS_BOOT_LOCKED: AtomicBool = AtomicBool::new(false);

fn show_main(app: &AppHandle) {
    if IS_BOOT_LOCKED.load(Ordering::SeqCst) {
        return; // Không cho hiện Overlay khi đang khóa.
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// ------------------------------------------------------------------
// Màn hình khóa khởi động
// ------------------------------------------------------------------
#[tauri::command]
fn activate_boot_lock(app: AppHandle) -> Result<String, String> {
    let lock = app
        .get_webview_window("lockscreen")
        .ok_or("Không tìm thấy cửa sổ Màn hình khóa.")?;
    IS_BOOT_LOCKED.store(true, Ordering::SeqCst);
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }
    let _ = lock.show();
    let _ = lock.set_fullscreen(true);
    let _ = lock.set_always_on_top(true);
    let _ = lock.set_focus();
    let _ = app.emit_to("lockscreen", "boot-lock-activated", ());
    Ok("Đã kích hoạt Màn hình khóa.".into())
}

#[tauri::command]
fn unlock_boot_lock(app: AppHandle) -> Result<String, String> {
    IS_BOOT_LOCKED.store(false, Ordering::SeqCst);
    if let Some(lock) = app.get_webview_window("lockscreen") {
        let _ = lock.set_always_on_top(false);
        let _ = lock.hide();
    }
    let _ = app.emit("boot-lock-released", ());
    show_main(&app);
    Ok("Đã mở khóa. Chào mừng bạn quay lại!".into())
}

#[tauri::command]
fn is_boot_locked() -> bool {
    IS_BOOT_LOCKED.load(Ordering::SeqCst)
}

#[tauri::command]
fn get_launch_flags() -> serde_json::Value {
    let args: Vec<String> = std::env::args().collect();
    serde_json::json!({
        "hidden": args.iter().any(|a| a == "--hidden"),
        "lock_on_boot": args.iter().any(|a| a == "--lock-on-boot"),
        "is_admin": is_elevated::is_elevated(),
    })
}

#[tauri::command]
fn hide_overlay(app: AppHandle) -> Result<String, String> {
    if let Some(w) = app.get_webview_window("main") {
        w.hide().map_err(|e| e.to_string())?;
    }
    Ok("Đã ẩn trợ lý xuống khay hệ thống.".into())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let abort_shortcut = Shortcut::new(Some(Modifiers::ALT), Code::KeyX);
    let listen_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut == &abort_shortcut {
                        // Alt + X: dừng khẩn cấp mọi chuỗi tự động hóa.
                        let _ = app.emit("abort-automation", ());
                    } else if shortcut == &listen_shortcut {
                        show_main(app);
                        let _ = app.emit_to("main", "toggle-listening", ());
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .invoke_handler(tauri::generate_handler![
            // Màn hình khóa / ứng dụng
            activate_boot_lock,
            unlock_boot_lock,
            is_boot_locked,
            get_launch_flags,
            hide_overlay,
            quit_app,
            // A. Tập tin & Clipboard
            fs_commands::create_folder,
            fs_commands::create_file_by_format,
            fs_commands::rename_item,
            fs_commands::copy_item,
            fs_commands::paste_item,
            fs_commands::move_item,
            fs_commands::delete_item,
            fs_commands::list_and_search_files,
            // B. Hệ thống, GodMode, quyền cao nhất, icon
            system_commands::change_random_wallpaper,
            system_commands::open_app,
            system_commands::open_url,
            system_commands::control_volume,
            system_commands::control_brightness,
            system_commands::toggle_system_setting,
            system_commands::system_action,
            system_commands::run_safe_powershell,
            system_commands::autofill_text,
            system_commands::open_godmode_tool,
            system_commands::launch_custom_hidden_app,
            system_commands::is_running_as_admin,
            system_commands::restart_as_admin,
            system_commands::set_highest_privilege_autostart,
            system_commands::get_highest_privilege_autostart,
            system_commands::update_runtime_icon,
            system_commands::reset_runtime_icon,
            system_commands::sync_security_flag,
            // C. Vision & chuột/phím
            vision_commands::capture_screen,
            vision_commands::mouse_action,
            vision_commands::type_text,
            vision_commands::press_hotkey,
            // D. CIT Voice Studio chạy ngầm
            cit_backend::start_cit_backend,
            cit_backend::stop_cit_backend,
            cit_backend::cit_backend_owned,
        ])
        .on_window_event(|window, event| {
            let label = window.label().to_string();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    // Không bao giờ hủy cửa sổ: Overlay ẩn xuống khay, Lockscreen chặn Alt+F4 khi đang khóa.
                    api.prevent_close();
                    if label == "lockscreen" {
                        if !IS_BOOT_LOCKED.load(Ordering::SeqCst) {
                            let _ = window.hide();
                        }
                    } else {
                        let _ = window.hide();
                    }
                }
                WindowEvent::Focused(false) => {
                    if label == "lockscreen" && IS_BOOT_LOCKED.load(Ordering::SeqCst) {
                        let _ = window.set_always_on_top(true);
                        let _ = window.set_focus();
                    }
                }
                _ => {}
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            // ---- Phím tắt toàn cục ----
            if let Err(e) = app.global_shortcut().register(abort_shortcut) {
                eprintln!("Không đăng ký được Alt+X: {e}");
            }
            if let Err(e) = app.global_shortcut().register(listen_shortcut) {
                eprintln!("Không đăng ký được Ctrl+Alt+Space: {e}");
            }

            // ---- System Tray ----
            let show_i = MenuItem::with_id(app, "show", "Hiện VoiceAI Assistant", true, None::<&str>)?;
            let lock_i = MenuItem::with_id(app, "lock", "Khóa màn hình VoiceAI", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "quit", "Thoát", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &lock_i, &sep, &quit_i])?;

            let mut tray = TrayIconBuilder::with_id("main-tray")
                .tooltip("VoiceAI Assistant Ultra")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "lock" => {
                        if system_commands::security_configured() {
                            let _ = activate_boot_lock(app.clone());
                        } else {
                            show_main(app);
                            let _ = app.emit_to("main", "need-security-setup", ());
                        }
                    }
                    "quit" => {
                        if !IS_BOOT_LOCKED.load(Ordering::SeqCst) {
                            app.exit(0);
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                });
            let icon = system_commands::load_saved_icon()
                .or_else(|| app.default_window_icon().cloned().map(|i| i.to_owned()));
            if let Some(icon) = icon.clone() {
                tray = tray.icon(icon);
            }
            tray.build(app)?;
            if let Some(icon) = system_commands::load_saved_icon() {
                system_commands::apply_icon(&handle, icon);
            }

            // ---- Cờ khởi động ----
            let args: Vec<String> = std::env::args().collect();
            let hidden = args.iter().any(|a| a == "--hidden");
            let lock_on_boot = args.iter().any(|a| a == "--lock-on-boot");

            if lock_on_boot && system_commands::security_configured() {
                if let Err(e) = activate_boot_lock(handle.clone()) {
                    eprintln!("{e}");
                }
            } else if hidden {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            } else {
                show_main(&handle);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Lỗi khi khởi chạy VoiceAI Assistant Ultra")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                cit_backend::stop_owned();
            }
        });
}
