import { useState } from "react";
import { ICON_STYLES, addIconHistory, fileToDataUrl, generateIcon, getIconHistory, toIconPng, type IconItem } from "../../utils/iconStudio";
import { api } from "../../utils/tauriApi";
import { uid } from "../../utils/store";

export default function IconStudioTab() {
  const [prompt, setPrompt] = useState("micro phát sáng với sóng âm thanh");
  const [style, setStyle] = useState(Object.keys(ICON_STYLES)[0]);
  const [preview, setPreview] = useState<string | null>(null);
  const [history, setHistory] = useState<IconItem[]>(getIconHistory());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const gen = async () => {
    setBusy(true);
    setMsg("✨ Đang tạo icon bằng AI của Google…");
    try {
      const raw = await generateIcon(prompt, style);
      const png = await toIconPng(raw, 256);
      setPreview(png);
      const item = { id: uid(), prompt: `${prompt} · ${style}`, dataUrl: png, time: Date.now() };
      addIconHistory(item);
      setHistory(getIconHistory());
      setMsg("Đã tạo xong. Bấm “Áp dụng” để đổi icon Tray & Taskbar.");
    } catch (e) {
      setMsg("❌ " + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const apply = async (dataUrl: string) => {
    try {
      setMsg(String(await api.updateIcon(dataUrl)));
    } catch (e) {
      setMsg("❌ " + (e as Error).message);
    }
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    const png = await toIconPng(await fileToDataUrl(f), 256);
    setPreview(png);
  };

  return (
    <div className="h-full space-y-3 overflow-y-auto pr-1">
      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">🎨 Icon Studio</div>
        <textarea className="glass-input h-16 resize-none !text-xs" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Mô tả icon bạn muốn…" />
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(ICON_STYLES).map((s) => (
            <button key={s} className={`glass-tab ${style === s ? "active" : ""}`} onClick={() => setStyle(s)}>{s}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <button className="glass-btn primary flex-1" disabled={busy || !prompt.trim()} onClick={gen}>{busy ? "Đang tạo…" : "✨ Tạo icon"}</button>
          <label className="glass-btn cursor-pointer">
            📁 Tải ảnh
            <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        </div>
      </div>

      {preview && (
        <div className="glass lg-pop flex items-center gap-4 rounded-3xl p-3">
          <img src={preview} className="h-24 w-24 rounded-[22px] shadow-2xl shadow-sky-500/30" alt="Xem trước icon" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="flex items-center gap-2 text-[11px] text-white/60">
              Xem trước:
              <img src={preview} className="h-4 w-4" alt="" /> 16px
              <img src={preview} className="h-8 w-8" alt="" /> 32px
            </div>
            <button className="glass-btn ok" onClick={() => apply(preview)}>✅ Áp dụng cho Tray & Taskbar</button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="glass rounded-3xl p-3">
          <div className="mb-2 text-xs font-semibold">Lịch sử</div>
          <div className="grid grid-cols-4 gap-2">
            {history.map((h) => (
              <button key={h.id} title={h.prompt} onClick={() => setPreview(h.dataUrl)} className="rounded-2xl p-1 transition hover:bg-white/10">
                <img src={h.dataUrl} className="aspect-square w-full rounded-xl" alt={h.prompt} />
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="glass-btn !text-xs" onClick={() => api.resetIcon().then((m) => setMsg(String(m))).catch((e) => setMsg(String(e)))}>↺ Khôi phục icon mặc định</button>
      {msg && <div className="rounded-2xl bg-black/30 px-3 py-2 text-xs">{msg}</div>}
    </div>
  );
}
