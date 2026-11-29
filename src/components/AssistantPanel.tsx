import { useEffect, useRef, useState } from "react";
import { appStore, useStore } from "../utils/store";
import { engine, formatDuration } from "../utils/automationEngine";
import { securityStore } from "../utils/securityLock";
import { getSettings } from "../utils/settings";

const STATUS_TEXT: Record<string, string> = {
  idle: "Chạm quả cầu hoặc Ctrl + Alt + Space để nói",
  listening: "Đang nghe…",
  thinking: "Đang suy nghĩ…",
  acting: "Đang thực hiện…",
  awaiting_password: "🔑 Hãy đọc mật khẩu / PIN (15 giây)",
  speaking: "Đang trả lời…",
};

const SUGGESTIONS = [
  "Tạo file Word tên Báo cáo tuần ở màn hình nền",
  "Đổi hình nền online chủ đề thiên nhiên",
  "Chạy chế độ làm việc",
  "Bật chế độ tối",
  "Hẹn giờ 10 phút nữa khóa máy",
  "Mở GodMode",
];

export default function AssistantPanel() {
  const st = useStore(appStore);
  const sec = useStore(securityStore);
  const [text, setText] = useState("");
  const [, force] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [st.messages.length, st.interim]);

  // Bộ đếm ngược cho Scheduler & thời gian chờ mật khẩu
  useEffect(() => {
    if (!st.countdowns.length && !st.passwordPrompt) return;
    const t = window.setInterval(() => force((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, [st.countdowns.length, st.passwordPrompt]);

  const submit = () => {
    const v = text.trim();
    if (!v) return;
    setText("");
    void engine.handleInput(v, "text");
  };

  const busy = st.status === "thinking" || st.status === "acting";
  const orbClass = [
    "voice-orb",
    st.status === "listening" ? "listening" : "",
    busy ? "thinking" : "",
    st.passwordPrompt ? "locked" : "",
  ].join(" ");
  const pwRemain = st.passwordPrompt ? Math.max(0, Math.ceil((st.passwordPrompt.deadline - Date.now()) / 1000)) : 0;

  return (
    <div className="flex h-full flex-col gap-2">
      {!getSettings().apiKey && (
        <div className="rounded-2xl border border-amber-300/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
          ⚠️ Chưa có Gemini API key – mở tab <b>Cài đặt</b> để nhập.
        </div>
      )}
      {!sec.configured && (
        <div className="rounded-2xl border border-sky-300/30 bg-sky-400/10 px-3 py-2 text-[11px] text-sky-100">
          💡 Đặt câu mật khẩu giọng nói & PIN trong tab <b>Bảo mật</b> để bảo vệ GodMode, Auto-Fill, PowerShell.
        </div>
      )}

      {/* Lịch sử hội thoại */}
      <div ref={listRef} className="glass min-h-0 flex-1 space-y-2 overflow-y-auto rounded-3xl p-3">
        {st.messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div className="text-sm text-white/70">Xin chào! Tôi có thể giúp gì cho bạn?</div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="glass-btn !rounded-full !px-3 !py-1 !text-[11px] !font-medium" onClick={() => engine.handleInput(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {st.messages.map((m) => (
          <div key={m.id} className={`bubble ${m.role} lg-pop`}>
            {m.text}
          </div>
        ))}
        {st.interim && <div className="bubble user opacity-60">{st.interim}…</div>}
      </div>

      {/* Hẹn giờ */}
      {st.countdowns.length > 0 && (
        <div className="glass space-y-1 rounded-2xl px-3 py-2">
          {st.countdowns.map((c) => (
            <div key={c.id} className="flex items-center gap-2 text-[11px]">
              <span>⏰</span>
              <span className="flex-1 truncate">{c.command}</span>
              <span className="font-mono text-sky-200">{formatDuration(Math.max(0, Math.ceil((c.fireAt - Date.now()) / 1000)))}</span>
              <button className="text-rose-300 hover:text-rose-200" onClick={() => engine.cancelSchedule(c.id)}>Hủy</button>
            </div>
          ))}
        </div>
      )}

      {/* Quả cầu giọng nói + trạng thái */}
      <div className="flex items-center gap-4 px-1">
        <div className={orbClass} onClick={() => engine.listen()} title="Nhấn để nói (vi-VN)">
          {st.status === "listening" && <div className="ring" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{STATUS_TEXT[st.status]}</div>
          {busy && (
            <div className="mt-1">
              <div className="mb-1 text-[11px] text-white/60">Bước {st.step}/{st.maxSteps} · Alt + X để dừng</div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-400 transition-all" style={{ width: `${(st.step / st.maxSteps) * 100}%` }} />
              </div>
            </div>
          )}
          {st.passwordPrompt && (
            <div className="mt-1 flex items-center gap-2 text-[11px] text-amber-200">
              Còn {pwRemain}s ·
              <button className="underline" onClick={() => engine.listen(pwRemain * 1000)}>Nói lại</button>
              <button className="underline" onClick={() => engine.cancelPasswordPrompt()}>Hủy</button>
            </div>
          )}
        </div>
        {(busy || st.status === "speaking") && (
          <button className="glass-btn danger" onClick={() => engine.abort()}>⛔ Dừng</button>
        )}
      </div>

      {/* Ô nhập lệnh văn bản dự phòng */}
      <div className="flex gap-2">
        <input
          className="glass-input"
          type={st.passwordPrompt ? "password" : "text"}
          placeholder={st.passwordPrompt ? "Nhập câu mật khẩu hoặc PIN…" : "Gõ lệnh tiếng Việt… (Enter để gửi)"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="glass-btn primary" onClick={submit}>Gửi</button>
        <button className="glass-btn" title="Xóa hội thoại" onClick={() => engine.clearHistory()}>🧹</button>
      </div>
    </div>
  );
}
