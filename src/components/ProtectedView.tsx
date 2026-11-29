import { useState, type ReactNode } from "react";
import { securityStore, verifySecret, isUnlocked, lockNow } from "../utils/securityLock";
import { useStore } from "../utils/store";
import { startListening, speechRecognitionSupported, stopListening } from "../utils/voice";

/** Cổng mở khóa cục bộ cho các tab được bảo vệ (GodMode, Auto-Fill). */
export default function ProtectedView({ title, children }: { title: string; children: ReactNode }) {
  const sec = useStore(securityStore);
  const [input, setInput] = useState("");
  const [msg, setMsg] = useState("");
  const [shake, setShake] = useState(false);
  const [listening, setListening] = useState(false);

  const unlocked = sec.configured ? sec.unlocked && isUnlocked() : true;

  const tryUnlock = async (value: string) => {
    if (!value.trim()) return;
    const r = await verifySecret(value);
    if (r.ok) {
      setMsg("");
      setInput("");
    } else {
      setMsg(r.reason);
      setShake(true);
      setTimeout(() => setShake(false), 500);
    }
  };

  const voice = () => {
    if (listening) {
      stopListening();
      return;
    }
    setListening(true);
    setMsg("Đang nghe mật khẩu… (15 giây)");
    startListening({
      timeoutMs: 15_000,
      onFinal: (t) => void tryUnlock(t),
      onError: (m) => setMsg(m),
      onEnd: () => setListening(false),
    });
  };

  if (unlocked) {
    return (
      <div className="flex h-full flex-col">
        {sec.configured && (
          <div className="mb-2 flex items-center justify-between rounded-2xl bg-emerald-400/10 px-3 py-1.5 text-[11px] text-emerald-100">
            <span>🔓 {title} đã mở khóa · tự khóa sau {sec.autoLockMinutes} phút</span>
            <button className="underline" onClick={lockNow}>Khóa ngay</button>
          </div>
        )}
        {!sec.configured && (
          <div className="mb-2 rounded-2xl bg-amber-400/10 px-3 py-1.5 text-[11px] text-amber-100">
            ⚠️ Chưa đặt mật khẩu – {title} đang không được bảo vệ.
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">{children}</div>
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center">
      <div className={`glass lg-pop w-full max-w-xs rounded-3xl p-5 text-center ${shake ? "shake" : ""}`}>
        <div className="mb-2 text-4xl">🔒</div>
        <div className="mb-1 font-bold">{title} đang bị khóa</div>
        <div className="mb-4 text-[11px] text-white/60">Đọc câu mật khẩu hoặc nhập mã PIN. Xác minh 100% trên máy.</div>
        <input
          className="glass-input mb-2 text-center"
          type="password"
          placeholder="Câu mật khẩu hoặc PIN"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && tryUnlock(input)}
          autoFocus
        />
        <div className="flex gap-2">
          <button className="glass-btn primary flex-1" onClick={() => tryUnlock(input)}>Mở khóa</button>
          {speechRecognitionSupported() && (
            <button className={`glass-btn ${listening ? "ok" : ""}`} onClick={voice}>🎙️</button>
          )}
        </div>
        {msg && <div className="mt-3 text-xs text-rose-200">{msg}</div>}
      </div>
    </div>
  );
}
