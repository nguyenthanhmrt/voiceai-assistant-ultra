/**
 * Kết nối CIT Voice Studio (E:\New\SOFT\cit voice) – TTS tiếng Việt offline qua API http://127.0.0.1:8001.
 * Dùng POST /stream (WAV chunked) và phát dần bằng Web Audio để có tiếng nhanh nhất.
 */
import { getSettings } from "./settings";

export interface CitVoice {
  id: string;
  name: string;
  gender?: string;
  region?: string | null;
  description?: string;
  isCloned?: boolean;
}

export interface CitHealth {
  status: string;
  engine?: string;
  device?: string;
  sample_rate?: number;
}

const baseUrl = () => (getSettings().citUrl || "http://127.0.0.1:8001").replace(/\/+$/, "");
const headers = (json = false): Record<string, string> => {
  const h: Record<string, string> = {};
  const key = getSettings().citApiKey;
  if (key) h["X-API-Key"] = key;
  if (json) h["Content-Type"] = "application/json";
  return h;
};

export async function citHealth(timeoutMs = 2500): Promise<CitHealth> {
  const res = await fetch(`${baseUrl()}/health`, { headers: headers(), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function citVoices(): Promise<CitVoice[]> {
  const res = await fetch(`${baseUrl()}/voices`, { headers: headers(), signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ------------------------------------------------------------------ phát stream
let ctx: AudioContext | null = null;
let controller: AbortController | null = null;
let sources: AudioBufferSourceNode[] = [];
let pendingEnd: (() => void) | undefined;
let token = 0;
let downUntil = 0; // CIT không phản hồi → tạm bỏ qua 20s để khỏi trễ

export function citAvailableHint() {
  return Date.now() > downUntil;
}

export function stopCit() {
  token++;
  controller?.abort();
  controller = null;
  for (const s of sources) {
    try {
      s.onended = null;
      s.stop();
    } catch {
      /* noop */
    }
  }
  sources = [];
  const cb = pendingEnd;
  pendingEnd = undefined;
  cb?.();
}

/**
 * Chia văn bản thành câu ngắn. CPU yếu tạo giọng chậm hơn thời gian thực → phát câu này trong lúc tạo câu sau,
 * chỗ chờ (nếu có) rơi vào giữa hai câu thay vì đứt giữa chữ.
 */
export function splitSentences(text: string, max = 160): string[] {
  const raw = text.split(/(?<=[.!?…;:])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const r of raw) {
    // câu quá dài → cắt tiếp theo dấu phẩy
    const pieces = r.length > max ? r.split(/(?<=,)\s+/) : [r];
    for (const p of pieces) {
      const last = out[out.length - 1];
      if (last && (last.length < 25 || p.length < 12) && last.length + p.length < max) out[out.length - 1] = `${last} ${p}`;
      else out.push(p);
    }
  }
  return out.length ? out : [text];
}

/**
 * Đọc `text` bằng CIT. Trả về false nếu không kết nối được (chưa phát gì) để bên gọi dùng giọng dự phòng.
 */
export async function citSpeak(text: string, onEnd?: () => void): Promise<boolean> {
  stopCit();
  const my = token;
  const ac = new AbortController();
  controller = ac;
  const s = getSettings();
  const parts = splitSentences(text);

  const gen = (t: string) => {
    const p = fetch(`${baseUrl()}/api/tts/generate`, {
      method: "POST",
      headers: headers(true),
      body: JSON.stringify({ text: t, speed: s.speechRate || 1, format: "wav", ...(s.citVoice ? { voice_id: s.citVoice } : {}) }),
      signal: ac.signal,
    }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    });
    p.catch(() => undefined); // tránh unhandled rejection khi bị hủy
    return p;
  };

  let next = gen(parts[0]);
  let first = true;
  let nextTime = 0;
  let audio: AudioContext | null = null;

  for (let i = 0; i < parts.length; i++) {
    let wav: ArrayBuffer;
    try {
      wav = await next;
    } catch {
      if (my !== token || ac.signal.aborted) return true;
      if (first) {
        downUntil = Date.now() + 20_000;
        return false;
      }
      break;
    }
    if (my !== token) return true;
    // gửi câu kế tiếp ngay để CIT tạo trong lúc câu này đang phát
    if (i + 1 < parts.length) next = gen(parts[i + 1]);

    if (first) {
      if (!ctx || ctx.state === "closed") ctx = new AudioContext();
      if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
      pendingEnd = onEnd;
      first = false;
    }
    audio = ctx!;
    let ab: AudioBuffer;
    try {
      ab = await audio.decodeAudioData(wav);
    } catch {
      continue;
    }
    if (my !== token) return true;
    const src = audio.createBufferSource();
    src.buffer = ab;
    src.connect(audio.destination);
    nextTime = Math.max(nextTime, audio.currentTime + 0.03);
    src.start(nextTime);
    nextTime += ab.duration + 0.05;
    sources.push(src);
  }

  const finish = () => {
    if (my !== token) return;
    sources = [];
    const cb = pendingEnd;
    pendingEnd = undefined;
    cb?.();
  };
  const last = sources[sources.length - 1];
  if (last && audio && nextTime > audio.currentTime) last.onended = finish;
  else finish();
  return true;
}

// ------------------------------------------------------------------ tự chạy ngầm CIT (không cần mở ứng dụng CIT)
let starting: Promise<boolean> | null = null;

const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Bảo đảm máy chủ giọng CIT đang chạy. Nếu chưa và bật "Tự chạy ngầm" → khởi động
 * `.venv\Scripts\python.exe -m apps.web_stream` ẩn trong thư mục CIT, chờ /health sẵn sàng.
 */
export function ensureCitRunning(maxWaitMs = 60_000): Promise<boolean> {
  if (starting) return starting;
  starting = (async () => {
    try {
      await citHealth(1500);
      downUntil = 0;
      return true;
    } catch {
      /* chưa chạy */
    }
    const s = getSettings();
    if (!s.citAutoStart || !inTauri() || !/127\.0\.0\.1|localhost/.test(baseUrl())) return false;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("start_cit_backend", { dir: s.citDir });
    } catch (e) {
      console.warn("Không tự chạy được CIT:", e);
      return false;
    }
    const end = Date.now() + maxWaitMs;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        await citHealth(1500);
        downUntil = 0;
        return true;
      } catch {
        /* đang nạp mô hình */
      }
    }
    return false;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

export async function stopCitBackend(): Promise<string> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("stop_cit_backend");
}

export async function citBackendOwned(): Promise<boolean> {
  if (!inTauri()) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<boolean>("cit_backend_owned");
}
