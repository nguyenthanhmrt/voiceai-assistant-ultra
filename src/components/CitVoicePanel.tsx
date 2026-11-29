import { useEffect, useState } from "react";
import type { AppSettings } from "../utils/settings";
import { citBackendOwned, citHealth, citVoices, ensureCitRunning, stopCitBackend, type CitHealth, type CitVoice } from "../utils/citVoice";

interface Props {
  s: AppSettings;
  patch: (p: Partial<AppSettings>) => void;
}

/** Cấu hình kết nối CIT Voice Studio (repo E:\New\SOFT\cit voice). */
export default function CitVoicePanel({ s, patch }: Props) {
  const [health, setHealth] = useState<CitHealth | null>(null);
  const [voices, setVoices] = useState<CitVoice[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [owned, setOwned] = useState(false);

  const check = async () => {
    setBusy(true);
    setErr("");
    citBackendOwned().then(setOwned).catch(() => undefined);
    try {
      setHealth(await citHealth());
      setVoices(await citVoices());
    } catch (e) {
      setHealth(null);
      setErr(
        (e as Error).name === "TimeoutError" || /fetch|network/i.test((e as Error).message)
          ? "CIT chưa chạy. Bấm ▶ Chạy (hoặc bật Tự chạy ngầm) để khởi động mà không cần mở ứng dụng CIT."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (s.ttsEngine === "cit") check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.ttsEngine, s.citUrl]);

  if (s.ttsEngine !== "cit") return null;

  return (
    <div className="space-y-1.5 rounded-2xl bg-white/5 p-2">
      <div className="flex gap-2">
        <input className="glass-input !text-xs" placeholder="http://127.0.0.1:8001" value={s.citUrl} onChange={(e) => patch({ citUrl: e.target.value.trim() })} />
        <button className="glass-btn !px-2 !text-xs" disabled={busy} onClick={check}>{busy ? "⏳" : "🔌 Kiểm tra"}</button>
      </div>
      {health && (
        <div className="text-[11px] text-emerald-300">
          ✅ Đã kết nối · {health.engine} · {health.device} · {health.sample_rate ? `${health.sample_rate / 1000} kHz` : ""}
        </div>
      )}
      {err && <div className="text-[11px] text-amber-200">⚠️ {err} Tạm thời dùng giọng Windows.</div>}
      <label className="flex items-center gap-2 text-[11px] text-white/80">
        <input type="checkbox" checked={s.citAutoStart} onChange={(e) => patch({ citAutoStart: e.target.checked })} />
        Tự chạy ngầm CIT (không cần mở ứng dụng CIT)
      </label>
      {s.citAutoStart && (
        <div className="flex gap-2">
          <input className="glass-input !text-xs" placeholder="Thư mục CIT Voice Studio" value={s.citDir} onChange={(e) => patch({ citDir: e.target.value })} />
          <button
            className="glass-btn !px-2 !text-xs"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr("");
              const ok = await ensureCitRunning();
              setBusy(false);
              if (ok) check();
              else setErr("Không tự chạy được CIT. Kiểm tra lại thư mục (cần có .venv).");
            }}
          >
            ▶ Chạy
          </button>
          {owned && (
            <button className="glass-btn danger !px-2 !text-xs" onClick={async () => { await stopCitBackend(); setOwned(false); setHealth(null); }}>
              ■ Tắt
            </button>
          )}
        </div>
      )}
      {owned && <div className="text-[10px] text-white/50">CIT đang chạy ngầm do VoiceAI khởi động – sẽ tự tắt khi thoát VoiceAI.</div>}
      <select className="glass-input !text-xs" value={s.citVoice} onChange={(e) => patch({ citVoice: e.target.value })}>
        <option value="">Giọng mặc định của CIT</option>
        {voices.map((v) => (
          <option key={v.id} value={v.id}>
            {v.isCloned ? "🧬 " : ""}{v.name}{v.description ? ` – ${v.description}` : ""}
          </option>
        ))}
      </select>
      <input
        className="glass-input !text-xs"
        type="password"
        placeholder="Khoá API (chỉ cần khi CIT chạy trên máy khác trong LAN)"
        value={s.citApiKey}
        onChange={(e) => patch({ citApiKey: e.target.value.trim() })}
      />
    </div>
  );
}
