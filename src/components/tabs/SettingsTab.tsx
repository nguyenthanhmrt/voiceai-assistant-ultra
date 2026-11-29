import { useEffect, useState } from "react";
import { getSettings, saveSettings, type AppSettings } from "../../utils/settings";
import { getVietnameseVoices, speak, speechRecognitionSupported } from "../../utils/voice";
import { api, isTauri } from "../../utils/tauriApi";
import ModelManager from "../ModelManager";
import CitVoicePanel from "../CitVoicePanel";

export default function SettingsTab() {
  const [s, setS] = useState<AppSettings>(getSettings());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [saved, setSaved] = useState(false);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    const load = () => setVoices(getVietnameseVoices());
    load();
    window.speechSynthesis?.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", load);
  }, []);

  const patch = (p: Partial<AppSettings>) => {
    setS((x) => ({ ...x, ...p }));
    setSaved(false);
  };

  return (
    <div className="h-full space-y-3 overflow-y-auto pr-1">
      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">🧠 Google Gemini</div>
        <div className="flex gap-2">
          <input
            className="glass-input !text-xs"
            type={showKey ? "text" : "password"}
            placeholder="Gemini API key (aistudio.google.com/apikey)"
            value={s.apiKey}
            onChange={(e) => patch({ apiKey: e.target.value.trim() })}
          />
          <button className="glass-btn !px-2.5" onClick={() => setShowKey((v) => !v)}>👁️</button>
        </div>
        <ModelManager s={s} patch={(p) => { patch(p); saveSettings({ ...s, ...p }); }} />
      </div>

      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">🔊 Giọng nói</div>
        <div className="text-[11px] text-white/60">
          Nhận dạng giọng nói: {speechRecognitionSupported() ? "✅ khả dụng (vi-VN)" : "❌ không khả dụng – dùng ô nhập văn bản"}
        </div>
        <div className="flex gap-1">
          <button className={`glass-btn !px-2 !py-1 !text-[11px] ${s.ttsEngine === "cit" ? "primary" : ""}`} onClick={() => { patch({ ttsEngine: "cit" }); saveSettings({ ...s, ttsEngine: "cit" }); }}>
            🎙️ CIT Voice Studio
          </button>
          <button className={`glass-btn !px-2 !py-1 !text-[11px] ${s.ttsEngine === "browser" ? "primary" : ""}`} onClick={() => { patch({ ttsEngine: "browser" }); saveSettings({ ...s, ttsEngine: "browser" }); }}>
            🪟 Giọng Windows
          </button>
        </div>
        <CitVoicePanel s={s} patch={(p) => { patch(p); saveSettings({ ...s, ...p }); }} />
        {s.ttsEngine === "browser" && (
        <select className="glass-input !text-xs" value={s.voiceURI} onChange={(e) => patch({ voiceURI: e.target.value })}>
          <option value="">Tự động (ưu tiên giọng tiếng Việt)</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>
          ))}
        </select>
        )}
        <label className="flex items-center gap-2 text-xs">
          Tốc độ đọc {s.speechRate.toFixed(2)}
          <input type="range" min={0.6} max={1.6} step={0.05} value={s.speechRate} onChange={(e) => patch({ speechRate: Number(e.target.value) })} className="flex-1" />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={s.autoSpeak} onChange={(e) => patch({ autoSpeak: e.target.checked })} /> Tự động đọc câu trả lời
        </label>
        <button className="glass-btn !text-xs" onClick={() => { saveSettings(s); speak("Xin chào, tôi là trợ lý VoiceAI Ultra."); }}>▶ Nghe thử</button>
        {s.ttsEngine === "browser" && voices.every((v) => !v.lang.toLowerCase().startsWith("vi")) && (
          <div className="text-[11px] text-amber-200">
            Chưa có giọng tiếng Việt. Cài trong Windows Settings → Time & Language → Speech → Add voices → Tiếng Việt.
          </div>
        )}
      </div>

      <div className="glass space-y-1 rounded-3xl p-3 text-[11px] text-white/70">
        <div className="text-sm font-semibold text-white">⌨️ Phím tắt toàn cục</div>
        <div><b>Alt + X</b> – Dừng khẩn cấp mọi tự động hóa</div>
        <div><b>Ctrl + Alt + Space</b> – Hiện trợ lý & bắt đầu nghe</div>
      </div>

      <div className="flex justify-between">
        {isTauri() && <button className="glass-btn danger !text-xs" onClick={() => api.quit()}>Thoát ứng dụng</button>}
        <button className="glass-btn primary" onClick={() => { saveSettings(s); setSaved(true); }}>{saved ? "✓ Đã lưu" : "Lưu cài đặt"}</button>
      </div>
    </div>
  );
}
