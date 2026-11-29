import { useEffect, useState } from "react";
import { enable as enableAutostart, disable as disableAutostart, isEnabled as autostartEnabled } from "@tauri-apps/plugin-autostart";
import {
  clearCredentials,
  isUnlocked,
  lockNow,
  securityStore,
  setAutoLockMinutes,
  setPassphrase,
  setPin,
} from "../../utils/securityLock";
import { appStore, useStore } from "../../utils/store";
import { api, isTauri } from "../../utils/tauriApi";
import { startListening, speechRecognitionSupported } from "../../utils/voice";
import ProtectedView from "../ProtectedView";

export default function SecurityTab() {
  const sec = useStore(securityStore);
  const { isAdmin } = useStore(appStore);
  const [phrase, setPhrase] = useState("");
  const [pin, setPinVal] = useState("");
  const [msg, setMsg] = useState("");
  const [autoUser, setAutoUser] = useState(false);
  const [adminTask, setAdminTask] = useState({ enabled: false, lock_on_boot: false });

  useEffect(() => {
    if (!isTauri()) return;
    autostartEnabled().then(setAutoUser).catch(() => undefined);
    api.getHighestAutostart().then(setAdminTask).catch(() => undefined);
  }, []);

  const wrap = async (fn: () => Promise<unknown>) => {
    try {
      const r = await fn();
      setMsg(typeof r === "string" ? r : "✓ Đã lưu.");
    } catch (e) {
      setMsg("❌ " + (e as Error).message);
    }
  };

  const recordPhrase = () => {
    setMsg("🎙️ Hãy đọc câu mật khẩu…");
    startListening({
      timeoutMs: 10_000,
      onFinal: (t) => {
        setPhrase(t);
        setMsg(`Đã nghe: “${t}”. Bấm Lưu để xác nhận.`);
      },
      onError: (m) => setMsg(m),
    });
  };

  const credentialsForm = (
    <div className="glass space-y-2 rounded-3xl p-3">
      <div className="text-sm font-semibold">🔑 Câu mật khẩu giọng nói & PIN dự phòng</div>
      <div className="text-[11px] text-white/60">
        Lưu dạng SHA-256 + salt cục bộ; so khớp không phân biệt dấu/hoa thường/dấu câu. Không bao giờ gửi lên Gemini.
      </div>
      <div className="flex gap-2">
        <input className="glass-input !text-xs" type="password" placeholder="Câu mật khẩu (vd: mặt trời mọc ở hướng đông)" value={phrase} onChange={(e) => setPhrase(e.target.value)} />
        {speechRecognitionSupported() && <button className="glass-btn !px-2.5" onClick={recordPhrase}>🎙️</button>}
        <button className="glass-btn primary" disabled={!phrase} onClick={() => wrap(async () => { await setPassphrase(phrase); setPhrase(""); return "✓ Đã lưu câu mật khẩu."; })}>Lưu</button>
      </div>
      <div className="flex gap-2">
        <input className="glass-input !text-xs" type="password" inputMode="numeric" placeholder="Mã PIN 4–12 số" value={pin} onChange={(e) => setPinVal(e.target.value.replace(/\D/g, ""))} />
        <button className="glass-btn primary" disabled={!pin} onClick={() => wrap(async () => { await setPin(pin); setPinVal(""); return "✓ Đã lưu mã PIN."; })}>Lưu</button>
      </div>
      {sec.configured && (
        <button className="glass-btn danger !py-1 !text-xs" onClick={() => { clearCredentials(); setMsg("Đã xóa mật khẩu & PIN."); }}>Xóa toàn bộ mật khẩu</button>
      )}
    </div>
  );

  return (
    <div className="h-full space-y-3 overflow-y-auto pr-1">
      <div className="glass flex items-center gap-3 rounded-3xl p-3">
        <div className="text-3xl">{sec.configured ? (sec.unlocked && isUnlocked() ? "🔓" : "🔒") : "⚠️"}</div>
        <div className="flex-1 text-xs">
          <div className="font-semibold">{sec.configured ? (sec.unlocked ? "Đang mở khóa" : "Đang khóa") : "Chưa cài đặt mật khẩu"}</div>
          <div className="text-white/60">Nói “Khóa GodMode” để khóa tức thì. Sai 5 lần → khóa 30 giây.</div>
        </div>
        {sec.configured && <button className="glass-btn !text-xs" onClick={lockNow}>Khóa ngay</button>}
      </div>

      {/* Lần đầu cho đặt tự do; khi đã có mật khẩu phải mở khóa mới được đổi */}
      {sec.configured ? <ProtectedView title="Cài đặt bảo mật">{credentialsForm}</ProtectedView> : credentialsForm}

      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">⏱️ Tự động khóa lại sau</div>
        <div className="flex gap-2">
          {([1, 5, 15] as const).map((m) => (
            <button key={m} className={`glass-btn flex-1 ${sec.autoLockMinutes === m ? "primary" : ""}`} onClick={() => setAutoLockMinutes(m)}>
              {m} phút
            </button>
          ))}
        </div>
      </div>

      <div className="glass space-y-2 rounded-3xl p-3">
        <div className="text-sm font-semibold">🚀 Khởi động cùng Windows</div>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={autoUser}
            onChange={(e) =>
              wrap(async () => {
                if (e.target.checked) await enableAutostart();
                else await disableAutostart();
                setAutoUser(e.target.checked);
                return e.target.checked ? "Đã bật tự khởi động (quyền thường, chạy ẩn)." : "Đã tắt tự khởi động.";
              })
            }
          />
          Tự khởi động ngầm (quyền người dùng – plugin autostart)
        </label>

        <div className="rounded-2xl bg-black/20 p-2 text-xs">
          <div className="mb-1 font-semibold">🛡️ Quyền cao nhất qua Task Scheduler (không hiện UAC)</div>
          {!isAdmin && (
            <div className="mb-2 flex items-center justify-between gap-2 text-amber-200">
              <span>Cần chạy ứng dụng với quyền Admin để đăng ký.</span>
              <button className="glass-btn primary !py-1 !text-xs" onClick={() => wrap(() => api.restartAsAdmin())}>Khởi động lại (Admin)</button>
            </div>
          )}
          <label className="mb-1 flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={adminTask.enabled}
              onChange={(e) =>
                wrap(async () => {
                  const r = await api.setHighestAutostart(e.target.checked, adminTask.lock_on_boot);
                  setAdminTask({ ...adminTask, enabled: e.target.checked });
                  return r;
                })
              }
            />
            Tự khởi động với quyền cao nhất (schtasks /rl highest)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!isAdmin || !adminTask.enabled || !sec.configured}
              checked={adminTask.lock_on_boot}
              onChange={(e) =>
                wrap(async () => {
                  const r = await api.setHighestAutostart(true, e.target.checked);
                  setAdminTask({ enabled: true, lock_on_boot: e.target.checked });
                  return r;
                })
              }
            />
            Hiện Màn hình khóa VoiceAI khi khởi động Windows {!sec.configured && "(cần đặt mật khẩu)"}
          </label>
        </div>
        <button className="glass-btn !text-xs" disabled={!sec.configured} onClick={() => wrap(() => api.activateBootLock())}>
          👁️ Xem thử Màn hình khóa
        </button>
      </div>
      {msg && <div className="rounded-2xl bg-black/30 px-3 py-2 text-xs">{msg}</div>}
    </div>
  );
}
