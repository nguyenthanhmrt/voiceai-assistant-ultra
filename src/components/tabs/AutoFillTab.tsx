import { useState } from "react";
import { getProfile, saveProfile, type ProfileField } from "../../utils/profiles";
import { api } from "../../utils/tauriApi";

export default function AutoFillTab() {
  const [fields, setFields] = useState<ProfileField[]>(getProfile());
  const [saved, setSaved] = useState(false);
  const [reveal, setReveal] = useState<Record<number, boolean>>({});

  const update = (i: number, patch: Partial<ProfileField>) => {
    setFields((f) => f.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    setSaved(false);
  };

  const save = () => {
    const clean = fields
      .map((f) => ({ label: f.label.trim().toLowerCase().replace(/\s+/g, "_"), value: f.value }))
      .filter((f) => f.label);
    setFields(clean);
    saveProfile(clean);
    setSaved(true);
  };

  return (
    <div className="space-y-3">
      <div className="glass rounded-3xl p-3 text-[11px] leading-relaxed text-white/70">
        🔐 Giá trị chỉ lưu trên máy (localStorage). Gemini chỉ thấy <b>tên nhãn</b>, máy tự điền giá trị thật qua Clipboard tạm rồi khôi phục Clipboard
        cũ. Ví dụ: “Điền email công việc vào ô đăng nhập rồi Enter”.
      </div>
      <div className="space-y-2">
        {fields.map((f, i) => (
          <div key={i} className="glass flex items-center gap-2 rounded-2xl p-2">
            <input className="glass-input !w-36 font-mono !text-xs" value={f.label} onChange={(e) => update(i, { label: e.target.value })} placeholder="nhan" />
            <input
              className="glass-input !text-xs"
              type={reveal[i] ? "text" : "password"}
              value={f.value}
              onChange={(e) => update(i, { value: e.target.value })}
              placeholder="Giá trị"
            />
            <button className="glass-btn !px-2 !py-1" title="Hiện/ẩn" onClick={() => setReveal((r) => ({ ...r, [i]: !r[i] }))}>👁️</button>
            <button
              className="glass-btn !px-2 !py-1"
              title="Thử điền vào cửa sổ đang focus sau 3 giây"
              onClick={() => setTimeout(() => api.autofillText(f.value, false).catch(() => undefined), 3000)}
            >
              ⤵
            </button>
            <button className="glass-btn danger !px-2 !py-1" onClick={() => setFields((x) => x.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
      </div>
      <div className="flex justify-between">
        <button className="glass-btn" onClick={() => setFields((f) => [...f, { label: "nhan_moi", value: "" }])}>＋ Thêm nhãn</button>
        <button className="glass-btn primary" onClick={save}>{saved ? "✓ Đã lưu" : "Lưu hồ sơ"}</button>
      </div>
    </div>
  );
}
