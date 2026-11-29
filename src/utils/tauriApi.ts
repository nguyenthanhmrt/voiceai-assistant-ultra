import { invoke } from "@tauri-apps/api/core";

export interface ScreenCapture {
  base64: string;
  logical_width: number;
  logical_height: number;
  scale_factor: number;
  physical_width: number;
  physical_height: number;
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Gọi Tauri command; ném lỗi dạng chuỗi tiếng Việt. Tham số giữ nguyên snake_case (Rust dùng rename_all = "snake_case"). */
export async function call<T = string>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isTauri()) throw new Error(`Không chạy trong Tauri – không thể gọi lệnh '${cmd}'.`);
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(typeof e === "string" ? e : (e as Error)?.message ?? String(e));
  }
}

export const api = {
  captureScreen: (hide_overlay = true) => call<ScreenCapture>("capture_screen", { hide_overlay }),
  mouseAction: (action: string, norm_x?: number, norm_y?: number, scroll_delta?: number) =>
    call("mouse_action", { action, norm_x, norm_y, scroll_delta }),
  autofillText: (text: string, press_enter = false) => call("autofill_text", { text, press_enter }),
  launchHidden: (path: string, as_admin = false) => call("launch_custom_hidden_app", { path, as_admin }),
  openGodmodeTool: (tool_name: string, as_admin = false) => call("open_godmode_tool", { tool_name, as_admin }),
  isAdmin: () => call<boolean>("is_running_as_admin"),
  restartAsAdmin: () => call("restart_as_admin"),
  setHighestAutostart: (enable: boolean, lock_on_boot: boolean) =>
    call("set_highest_privilege_autostart", { enable, lock_on_boot }),
  getHighestAutostart: async () =>
    JSON.parse(await call<string>("get_highest_privilege_autostart")) as { enabled: boolean; lock_on_boot: boolean },
  updateIcon: (image_base64: string) => call("update_runtime_icon", { image_base64 }),
  resetIcon: () => call("reset_runtime_icon"),
  syncSecurityFlag: (configured: boolean) => call("sync_security_flag", { configured }),
  activateBootLock: () => call("activate_boot_lock"),
  unlockBootLock: () => call("unlock_boot_lock"),
  isBootLocked: () => call<boolean>("is_boot_locked"),
  hideOverlay: () => call("hide_overlay"),
  quit: () => call<void>("quit_app"),
  launchFlags: () => call<{ hidden: boolean; lock_on_boot: boolean; is_admin: boolean }>("get_launch_flags"),
};
