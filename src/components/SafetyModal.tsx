import { useEffect } from "react";
import { appStore, useStore } from "../utils/store";
import { engine } from "../utils/automationEngine";
import { speak, speechRecognitionSupported } from "../utils/voice";

export default function SafetyModal() {
  const { confirm } = useStore(appStore);

  useEffect(() => {
    if (!confirm) return;
    speak(`${confirm.title}. Nói đồng ý hoặc hủy.`, () => {
      if (appStore.get().confirm?.id === confirm.id && speechRecognitionSupported()) engine.listen(8000);
    });
  }, [confirm?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!confirm) return null;
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 p-5 backdrop-blur-sm">
      <div className="glass glass-strong lg-pop w-full max-w-sm rounded-3xl p-5">
        <div className="mb-1 text-3xl">⚠️</div>
        <div className="mb-2 text-base font-bold">{confirm.title}</div>
        <pre className="mb-4 max-h-48 overflow-auto whitespace-pre-wrap rounded-2xl bg-black/30 p-3 font-mono text-xs text-rose-100">
          {confirm.detail}
        </pre>
        <div className="mb-3 text-[11px] text-white/60">Nhấn nút hoặc nói “Đồng ý” / “Hủy”.</div>
        <div className="flex justify-end gap-2">
          <button className="glass-btn" onClick={() => confirm.resolve(false)}>Hủy</button>
          <button className="glass-btn danger" onClick={() => confirm.resolve(true)} autoFocus>Đồng ý</button>
        </div>
      </div>
    </div>
  );
}
