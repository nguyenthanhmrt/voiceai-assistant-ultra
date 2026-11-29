import { useState } from "react";
import { api } from "../../utils/tauriApi";
import { appStore, useStore } from "../../utils/store";
import { getHiddenApps, saveHiddenApps, type HiddenApp } from "../../utils/profiles";

const TOOLS: Array<{ id: string; label: string; icon: string }> = [
  { id: "godmode", label: "GodMode", icon: "👑" },
  { id: "regedit", label: "Registry", icon: "🧬" },
  { id: "gpedit", label: "Group Policy", icon: "📜" },
  { id: "services", label: "Services", icon: "⚙️" },
  { id: "task_scheduler", label: "Task Scheduler", icon: "🗓️" },
  { id: "device_manager", label: "Device Manager", icon: "🖥️" },
  { id: "msconfig", label: "MSConfig", icon: "🧰" },
  { id: "resource_monitor", label: "Resource Monitor", icon: "📈" },
  { id: "control_panel", label: "Control Panel", icon: "🎛️" },
  { id: "event_viewer", label: "Event Viewer", icon: "📋" },
  { id: "computer_management", label: "Computer Mgmt", icon: "🗄️" },
  { id: "disk_management", label: "Disk Mgmt", icon: "💽" },
  { id: "firewall", label: "Firewall", icon: "🧱" },
  { id: "task_manager", label: "Task Manager", icon: "📊" },
  { id: "cmd", label: "CMD", icon: "⌨️" },
  { id: "powershell", label: "PowerShell", icon: "💠" },
];

export default function GodModeTab() {
  const { isAdmin } = useStore(appStore);
  const [asAdmin, setAsAdmin] = useState(false);
  const [msg, setMsg] = useState("");
  const [apps, setApps] = useState<HiddenApp[]>(getHiddenApps());
  const [draft, setDraft] = useState<HiddenApp>({ alias: "", path: "", as_admin: false });

  const run = async (p: Promise<unknown>) => {
    try {
      setMsg(String(await p));
    } catch (e) {
      setMsg("❌ " + (e as Error).message);
    }
  };

  const persist = (a: HiddenApp[]) => {
    setApps(a);
    saveHiddenApps(a);
  };

  return (
    <div className="space-y-3">
      <div className="glass flex items-center gap-3 rounded-3xl p-3">
        <div className="flex-1 text-xs">
          <div className="font-semibold">{isAdmin ? "🛡️ Đang chạy quyền Quản trị viên" : "👤 Đang chạy quyền người dùng"}</div>
          <div className="text-white/60">Các công cụ có thể yêu cầu UAC nếu chưa có quyền cao nhất.</div>
        </div>
        {!isAdmin && (
          <button className="glass-btn primary !text-xs" onClick={() => run(api.restartAsAdmin())}>Khởi động lại (Admin)</button>
        )}
      </div>

      <label className="flex items-center gap-2 px-1 text-xs">
        <input type="checkbox" checked={asAdmin} onChange={(e) => setAsAdmin(e.target.checked)} />
        Mở với quyền Admin (Start-Process -Verb RunAs)
      </label>

      <div className="grid grid-cols-4 gap-2">
        {TOOLS.map((t) => (
          <button key={t.id} className="glass glass-btn !flex-col !gap-1 !rounded-2xl !p-2 !text-[10px]" onClick={() => run(api.openGodmodeTool(t.id, asAdmin))}>
            <span className="text-xl">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">🕶️ Ứng dụng / thư mục ẩn theo bí danh</div>
        <div className="text-[11px] text-white/60">Ví dụ: bí danh “két sắt” → D:\Private. Nói “Mở két sắt”.</div>
        {apps.map((a, i) => (
          <div key={i} className="flex items-center gap-2 text-xs">
            <span className="w-24 truncate font-semibold">{a.alias}</span>
            <span className="flex-1 truncate font-mono text-white/60">{a.path}</span>
            {a.as_admin && <span title="Admin">🛡️</span>}
            <button className="glass-btn !px-2 !py-0.5" onClick={() => run(api.launchHidden(a.path, a.as_admin))}>▶</button>
            <button className="glass-btn danger !px-2 !py-0.5" onClick={() => persist(apps.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <div className="flex gap-2">
          <input className="glass-input !w-28 !text-xs" placeholder="Bí danh" value={draft.alias} onChange={(e) => setDraft({ ...draft, alias: e.target.value })} />
          <input className="glass-input !text-xs" placeholder="Đường dẫn .exe / thư mục" value={draft.path} onChange={(e) => setDraft({ ...draft, path: e.target.value })} />
        </div>
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={draft.as_admin} onChange={(e) => setDraft({ ...draft, as_admin: e.target.checked })} /> Chạy Admin
          </label>
          <button
            className="glass-btn primary !py-1"
            disabled={!draft.alias.trim() || !draft.path.trim()}
            onClick={() => {
              persist([...apps, { ...draft, alias: draft.alias.trim(), path: draft.path.trim() }]);
              setDraft({ alias: "", path: "", as_admin: false });
            }}
          >
            ＋ Thêm
          </button>
        </div>
      </div>
      {msg && <div className="rounded-2xl bg-black/30 px-3 py-2 text-xs">{msg}</div>}
    </div>
  );
}
