import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, isTauri } from "../utils/tauriApi";
import { hasCredentials, lockoutRemaining, verifySecret } from "../utils/securityLock";
import { speak, speechRecognitionSupported, startListening, stopListening } from "../utils/voice";

/** Màn hình khóa toàn màn hình khi khởi động Windows (cửa sổ "lockscreen"). */
export default function LockScreen() {
  const [now, setNow] = useState(new Date());
  const [pin, setPin] = useState("");
  const [phrase, setPhrase] = useState("");
  const [msg, setMsg] = useState("");
  const [shake, setShake] = useState(false);
  const [listening, setListening] = useState(false);
  const [mode, setMode] = useState<"voice" | "pin">("voice");
  const [lockout, setLockout] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(new Date());
      setLockout(lockoutRemaining());
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let un: (() => void) | undefined;
    const greet = () => {
      setPin("");
      setPhrase("");
      setMsg("");
      // Nếu chưa cài mật khẩu thì không khóa.
      if (!hasCredentials()) {
        void unlock();
        return;
      }
      speak("Máy tính đã được khóa bởi VoiceAI. Hãy đọc câu mật khẩu để mở khóa.");
    };
    if (isTauri()) {
      listen("boot-lock-activated", greet).then((u) => (un = u));
      // Khi khởi động cùng Windows, lệnh khóa có thể chạy trước khi WebView kịp lắng nghe sự kiện.
      api.isBootLocked().then((locked) => locked && greet()).catch(() => undefined);
    }
    // Chặn các phím thoát phổ biến bên trong WebView
    const block = (e: KeyboardEvent) => {
      if ((e.altKey && e.key === "F4") || e.key === "F5" || (e.ctrlKey && ["w", "r", "W", "R"].includes(e.key))) e.preventDefault();
    };
    window.addEventListener("keydown", block, true);
    const ctx = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("contextmenu", ctx);
    return () => {
      un?.();
      window.removeEventListener("keydown", block, true);
      window.removeEventListener("contextmenu", ctx);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const unlock = async () => {
    stopListening();
    setMsg("Đã mở khóa ✓");
    if (isTauri()) await api.unlockBootLock().catch(() => undefined);
  };

  const attempt = async (value: string) => {
    if (!value.trim()) return;
    const r = await verifySecret(value);
    if (r.ok) {
      speak("Mở khóa thành công. Chào mừng bạn quay lại.");
      setPin("");
      setPhrase("");
      await unlock();
    } else {
      setMsg(r.reason);
      setShake(true);
      setPin("");
      setTimeout(() => setShake(false), 500);
    }
  };

  const voice = () => {
    if (listening) {
      stopListening();
      return;
    }
    setListening(true);
    setMsg("Đang nghe… (15 giây)");
    startListening({
      timeoutMs: 15_000,
      onFinal: (t) => void attempt(t),
      onError: (m) => setMsg(m),
      onEnd: () => setListening(false),
    });
  };

  const pressKey = (k: string) => {
    if (k === "⌫") return setPin((p) => p.slice(0, -1));
    if (k === "✓") return void attempt(pin);
    setPin((p) => (p.length < 12 ? p + k : p));
  };

  const locked = lockout > 0;

  return (
    <div className="lock-backdrop select-none">
      <div className="liquid-blob b1" />
      <div className="liquid-blob b2" />
      <div className="liquid-blob b3" />

      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-8">
        <div className="text-center drop-shadow-2xl">
          <div className="text-[120px] font-extralight leading-none tracking-tight">
            {now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
          </div>
          <div className="mt-2 text-xl font-light capitalize text-white/80">
            {now.toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </div>
        </div>

        <div className={`glass glass-refract w-[380px] rounded-[36px] p-7 text-center ${shake ? "shake" : ""}`}>
          <div className="mb-1 text-lg font-semibold">🔒 VoiceAI Assistant Ultra</div>
          <div className="mb-5 text-xs text-white/60">Xác minh cục bộ trên máy · không gửi lên Internet</div>

          <div className="mb-5 flex justify-center gap-1 rounded-full bg-black/25 p-1">
            <button className={`glass-tab flex-1 ${mode === "voice" ? "active" : ""}`} onClick={() => setMode("voice")}>🎙️ Giọng nói</button>
            <button className={`glass-tab flex-1 ${mode === "pin" ? "active" : ""}`} onClick={() => setMode("pin")}>🔢 Mã PIN</button>
          </div>

          {mode === "voice" ? (
            <div className="flex flex-col items-center gap-4">
              {speechRecognitionSupported() && (
                <div className={`voice-orb ${listening ? "listening" : ""}`} onClick={locked ? undefined : voice}>
                  {listening && <div className="ring" />}
                </div>
              )}
              <input
                className="glass-input text-center"
                type="password"
                placeholder="Hoặc gõ câu mật khẩu rồi Enter"
                value={phrase}
                disabled={locked}
                onChange={(e) => setPhrase(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && attempt(phrase)}
                autoFocus
              />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="flex h-4 gap-2">
                {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                  <div key={i} className={`h-3 w-3 rounded-full border border-white/60 ${i < pin.length ? "bg-white" : ""}`} />
                ))}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].map((k) => (
                  <button key={k} className="pin-key" disabled={locked} onClick={() => pressKey(k)}>{k}</button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 min-h-[18px] text-sm text-rose-200">
            {locked ? `Tạm khóa – thử lại sau ${Math.ceil(lockout / 1000)} giây` : msg}
          </div>
        </div>
      </div>
    </div>
  );
}
