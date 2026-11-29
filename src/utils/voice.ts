/** Voice I/O: Web Speech API (vi-VN) cho nhận dạng & tổng hợp giọng nói. */
import { getSettings } from "./settings";
import { citAvailableHint, citSpeak, ensureCitRunning, stopCit } from "./citVoice";

/* eslint-disable @typescript-eslint/no-explicit-any */
type SR = any;

export const speechRecognitionSupported = () =>
  typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

export interface ListenOptions {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onEnd?: () => void;
  onError?: (msg: string) => void;
  timeoutMs?: number;
}

let active: SR | null = null;
let timer: number | undefined;

export function isListening() {
  return !!active;
}

export function stopListening() {
  if (timer) window.clearTimeout(timer);
  timer = undefined;
  try {
    active?.stop();
  } catch {
    /* noop */
  }
  active = null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Micro bị từ chối quyền truy cập. Hãy cho phép micro trong Windows Settings > Privacy > Microphone.",
  "no-speech": "Không nghe thấy giọng nói.",
  network: "Nhận dạng giọng nói cần Internet (dịch vụ nhận dạng trực tuyến).",
  "audio-capture": "Không tìm thấy micro.",
  "service-not-allowed": "Dịch vụ nhận dạng giọng nói không khả dụng trong WebView này. Hãy dùng ô nhập văn bản.",
};

export function startListening(opts: ListenOptions): boolean {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) {
    opts.onError?.("Trình duyệt nhúng không hỗ trợ nhận dạng giọng nói. Vui lòng gõ lệnh.");
    return false;
  }
  stopListening();
  stopSpeaking();
  const rec: SR = new Ctor();
  rec.lang = "vi-VN";
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = "";
  rec.onresult = (ev: any) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    opts.onInterim?.(finalText + interim);
  };
  rec.onerror = (ev: any) => opts.onError?.(ERRORS[ev.error] ?? `Lỗi nhận dạng: ${ev.error}`);
  rec.onend = () => {
    if (timer) window.clearTimeout(timer);
    active = null;
    const t = finalText.trim();
    if (t) opts.onFinal(t);
    opts.onEnd?.();
  };
  try {
    rec.start();
  } catch (e) {
    opts.onError?.(String(e));
    return false;
  }
  active = rec;
  if (opts.timeoutMs) timer = window.setTimeout(() => stopListening(), opts.timeoutMs);
  return true;
}

// ---------------- Text-to-speech ----------------
export function getVietnameseVoices(): SpeechSynthesisVoice[] {
  const all = window.speechSynthesis?.getVoices() ?? [];
  const vi = all.filter((v) => v.lang?.toLowerCase().startsWith("vi"));
  return vi.length ? vi : all;
}

export function speak(text: string, onEnd?: () => void) {
  if (!text) {
    onEnd?.();
    return;
  }
  const clean = text
    .replace(/[*_#`>]/g, "")
    .replace(/https?:\/\/\S+/g, "đường dẫn")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
  const s = getSettings();
  window.speechSynthesis?.cancel();
  if (s.ttsEngine === "cit" && citAvailableHint()) {
    citSpeak(clean, onEnd).then((ok) => {
      if (!ok) {
        speakBrowser(clean, onEnd); // CIT chưa chạy → lần này đọc bằng giọng Windows
        void ensureCitRunning(); // đồng thời bật CIT chạy ngầm cho các câu sau
      }
    });
    return;
  }
  stopCit();
  speakBrowser(clean, onEnd);
}

function speakBrowser(clean: string, onEnd?: () => void) {
  const synth = window.speechSynthesis;
  if (!synth) {
    onEnd?.();
    return;
  }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(clean);
  const s = getSettings();
  u.lang = "vi-VN";
  u.rate = s.speechRate;
  const voices = synth.getVoices();
  const chosen =
    voices.find((v) => v.voiceURI === s.voiceURI) ?? voices.find((v) => v.lang?.toLowerCase().startsWith("vi"));
  if (chosen) u.voice = chosen;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  synth.speak(u);
}

export function stopSpeaking() {
  stopCit();
  window.speechSynthesis?.cancel();
}
