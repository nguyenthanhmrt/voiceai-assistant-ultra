/** Safety Modal: hỏi xác nhận trước các thao tác nguy hiểm (nút bấm hoặc nói "Đồng ý / Hủy"). */
import { appStore, uid } from "./store";
import { normalizeVi } from "./securityLock";

export function requestConfirm(title: string, detail: string): Promise<boolean> {
  return new Promise((resolve) => {
    const prev = appStore.get().confirm;
    prev?.resolve(false);
    appStore.set({
      confirm: {
        id: uid(),
        title,
        detail,
        resolve: (ok: boolean) => {
          appStore.set({ confirm: null });
          resolve(ok);
        },
      },
    });
  });
}

/** Trả về true/false nếu câu nói là đồng ý/hủy, null nếu không liên quan. */
export function parseConfirmSpeech(text: string): boolean | null {
  const n = normalizeVi(text);
  if (/\b(dong y|co|ok|oke|okay|xac nhan|dung vay|chac chan|thuc hien|yes|lam di)\b/.test(n)) {
    if (/\b(khong dong y|khong)\b/.test(n) && !/\bco\b/.test(n)) return false;
    return true;
  }
  if (/\b(huy|khong|thoi|dung lai|cancel|no|bo qua|tu choi)\b/.test(n)) return false;
  return null;
}

export function resolvePendingConfirm(ok: boolean): boolean {
  const c = appStore.get().confirm;
  if (!c) return false;
  c.resolve(ok);
  return true;
}

export function dangerDescription(name: string, args: Record<string, unknown>): string | null {
  switch (name) {
    case "delete_item":
      return `Chuyển vào Thùng rác: ${String(args.path ?? "")}`;
    case "system_action": {
      const a = String(args.action ?? "");
      if (a === "shutdown") return "Tắt máy tính sau 10 giây.";
      if (a === "restart") return "Khởi động lại máy tính sau 10 giây.";
      if (a === "empty_recycle_bin") return "Dọn sạch Thùng rác (không thể khôi phục).";
      return null;
    }
    case "run_safe_powershell":
      return `Chạy lệnh PowerShell:\n${String(args.script ?? "")}`;
    default:
      return null;
  }
}
