/** Cài đặt người dùng lưu trong localStorage. */
export interface AppSettings {
  apiKey: string;
  model: string;
  imageModel: string;
  voiceURI: string;
  speechRate: number;
  autoSpeak: boolean;
  continuousListen: boolean;
  /** fixed = luôn dùng `model`; auto = chế độ linh hoạt (tự chọn model mới nhất trên API + tự chuyển khi lỗi). */
  modelMode: "fixed" | "auto";
  modelPreference: "fast" | "smart" | "cheap";
  includePreview: boolean;
  imageModelMode: "fixed" | "auto";
  /** cit = giọng CIT Voice Studio (offline), browser = giọng Windows/WebView. */
  ttsEngine: "cit" | "browser";
  citUrl: string;
  citVoice: string;
  citApiKey: string;
  /** Tự chạy ngầm máy chủ giọng CIT từ thư mục repo, không cần mở ứng dụng CIT. */
  citAutoStart: boolean;
  citDir: string;
}

const KEY = "voiceai.settings";

const defaults: AppSettings = {
  apiKey: (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) ?? "",
  model: "gemini-flash-latest",
  imageModel: "gemini-2.5-flash-image",
  voiceURI: "",
  speechRate: 1.05,
  autoSpeak: true,
  continuousListen: false,
  modelMode: "auto",
  modelPreference: "fast",
  includePreview: true,
  imageModelMode: "auto",
  ttsEngine: "cit",
  citUrl: "http://127.0.0.1:8001",
  citVoice: "",
  citApiKey: "",
  citAutoStart: true,
  citDir: "E:\\New\\SOFT\\cit voice",
};

export function getSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults };
    if (!s.apiKey) s.apiKey = defaults.apiKey;
    return s;
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const s = { ...getSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}
