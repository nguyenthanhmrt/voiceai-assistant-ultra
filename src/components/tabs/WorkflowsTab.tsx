import { useState } from "react";
import { getWorkflows, saveWorkflows, type Workflow } from "../../utils/profiles";
import { engine } from "../../utils/automationEngine";
import { uid } from "../../utils/store";

const TEMPLATE: Workflow = {
  id: "",
  name: "Workflow mới",
  description: "Mô tả ngắn",
  steps: [
    { tool: "open_app", args: { name: "notepad" } },
    { tool: "wait_seconds", args: { seconds: 1 } },
    { tool: "type_text", args: { text: "Xin chào từ VoiceAI!" } },
  ],
};

export default function WorkflowsTab() {
  const [list, setList] = useState<Workflow[]>(getWorkflows());
  const [editing, setEditing] = useState<string | null>(null);
  const [json, setJson] = useState("");
  const [err, setErr] = useState("");

  const persist = (l: Workflow[]) => {
    setList(l);
    saveWorkflows(l);
  };

  const startEdit = (wf: Workflow) => {
    setEditing(wf.id);
    setJson(JSON.stringify(wf, null, 2));
    setErr("");
  };

  const saveEdit = () => {
    try {
      const wf = JSON.parse(json) as Workflow;
      if (!wf.name || !Array.isArray(wf.steps)) throw new Error("Cần có 'name' và mảng 'steps'.");
      wf.id = editing && editing !== "new" ? editing : uid();
      const exists = list.some((w) => w.id === wf.id);
      persist(exists ? list.map((w) => (w.id === wf.id ? wf : w)) : [...list, wf]);
      setEditing(null);
    } catch (e) {
      setErr(`JSON không hợp lệ: ${(e as Error).message}`);
    }
  };

  if (editing) {
    return (
      <div className="flex h-full flex-col gap-2">
        <div className="text-xs text-white/70">
          Mỗi bước: <code>{`{ "tool": "<tên lệnh>", "args": {...}, "delay_ms": 400 }`}</code>. Có thể dùng mọi công cụ: open_app, open_url,
          control_volume, toggle_system_setting, change_random_wallpaper, press_hotkey, type_text, mouse_action, wait_seconds…
        </div>
        <textarea className="glass-input min-h-0 flex-1 resize-none font-mono text-xs" value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
        {err && <div className="text-xs text-rose-200">{err}</div>}
        <div className="flex justify-end gap-2">
          <button className="glass-btn" onClick={() => setEditing(null)}>Hủy</button>
          <button className="glass-btn primary" onClick={saveEdit}>Lưu</button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full space-y-2 overflow-y-auto pr-1">
      <div className="flex items-center justify-between">
        <div className="text-xs text-white/60">Nói “Chạy chế độ làm việc” hoặc bấm ▶️</div>
        <button className="glass-btn primary !py-1" onClick={() => startEdit({ ...TEMPLATE, id: "new" })}>＋ Tạo mới</button>
      </div>
      {list.map((wf) => (
        <div key={wf.id} className="glass lg-pop rounded-3xl p-3">
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <div className="font-semibold">{wf.name}</div>
              <div className="text-[11px] text-white/60">{wf.description}</div>
              <div className="mt-1 text-[10px] text-white/45">{wf.steps.map((s) => s.tool).join(" → ")}</div>
            </div>
            <button className="glass-btn ok !px-2.5 !py-1" onClick={() => engine.runWorkflowFromUI(wf)}>▶️</button>
            <button className="glass-btn !px-2.5 !py-1" onClick={() => startEdit(wf)}>✏️</button>
            <button className="glass-btn danger !px-2.5 !py-1" onClick={() => persist(list.filter((w) => w.id !== wf.id))}>🗑️</button>
          </div>
        </div>
      ))}
    </div>
  );
}
