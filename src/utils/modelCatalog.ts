/**
 * Danh mục model Gemini lấy trực tiếp từ API + chế độ linh hoạt (tự chọn model mới nhất, tự chuyển model khi lỗi).
 */
import type { GenerateContentParameters, GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { getSettings, loadJSON, saveJSON, saveSettings } from "./settings";
import { pushMessage } from "./store";

const API = "https://generativelanguage.googleapis.com/v1beta";
const CACHE_KEY = "voiceai.modelCatalog";
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // tự làm mới mỗi 12 giờ ở chế độ linh hoạt
const COOLDOWN_MS = 90_000; // model vừa lỗi quota/quá tải sẽ bị bỏ qua tạm thời
const MAX_TRIES = 5;

export type ModelKind = "chat" | "image" | "imagen" | "other";
export type ModelFamily = "pro" | "flash" | "flash-lite" | "other";
export type ModelPreference = "fast" | "smart" | "cheap";

export interface ModelInfo {
  id: string;
  displayName: string;
  description: string;
  inputTokenLimit: number;
  outputTokenLimit: number;
  methods: string[];
  kind: ModelKind;
  family: ModelFamily;
  version: number; // 0 = alias (vd: gemini-flash-latest)
  preview: boolean;
  alias: boolean;
}

export interface ModelCatalog {
  time: number;
  models: ModelInfo[];
  newIds: string[]; // model mới xuất hiện so với lần kiểm tra trước
}

interface RawModel {
  name: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
}

const NON_CHAT = /embedding|aqa|tts|native-audio|audio|live|imagen|veo|image|learnlm|gemma|robotics|computer-use|lyria|banana|search|deep-research/i;

function classify(raw: RawModel): ModelInfo {
  const id = raw.name.replace(/^models\//, "");
  const methods = raw.supportedGenerationMethods ?? [];
  let kind: ModelKind = "other";
  if (/^imagen/i.test(id) && methods.includes("predict")) kind = "imagen";
  else if (methods.includes("generateContent") && /image|banana/i.test(id) && !/live|tts/i.test(id)) kind = "image";
  else if (methods.includes("generateContent") && /^gemini/i.test(id) && !NON_CHAT.test(id)) kind = "chat";
  const family: ModelFamily = /flash-lite|lite/i.test(id) ? "flash-lite" : /flash/i.test(id) ? "flash" : /pro|ultra/i.test(id) ? "pro" : "other";
  const m = id.match(/^(?:gemini|imagen)-(\d+(?:\.\d+)?)/i);
  return {
    id,
    displayName: raw.displayName ?? id,
    description: raw.description ?? "",
    inputTokenLimit: raw.inputTokenLimit ?? 0,
    outputTokenLimit: raw.outputTokenLimit ?? 0,
    methods,
    kind,
    family,
    version: m ? parseFloat(m[1]) : 0,
    preview: /preview|exp|experimental/i.test(id),
    alias: /latest/i.test(id) || !m,
  };
}

// ------------------------------------------------------------------ catalog
export function getCatalog(): ModelCatalog | null {
  return loadJSON<ModelCatalog | null>(CACHE_KEY, null);
}

export async function fetchModels(apiKey: string): Promise<ModelInfo[]> {
  if (!apiKey) throw new Error("Chưa có Gemini API key.");
  const out: ModelInfo[] = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    const url = `${API}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, { headers: { "x-goog-api-key": apiKey } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
    for (const m of (j.models ?? []) as RawModel[]) out.push(classify(m));
    pageToken = j.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return out;
}

/** Gọi API lấy danh sách model, lưu cache và đánh dấu model mới. */
export async function refreshCatalog(apiKey = getSettings().apiKey): Promise<ModelCatalog> {
  const models = await fetchModels(apiKey);
  const prev = getCatalog();
  const prevIds = new Set(prev?.models.map((m) => m.id) ?? []);
  const newIds = prev ? models.filter((m) => !prevIds.has(m.id)).map((m) => m.id) : [];
  const cat: ModelCatalog = { time: Date.now(), models, newIds: [...new Set([...(prev?.newIds ?? []).filter((id) => models.some((m) => m.id === id)), ...newIds])] };
  saveJSON(CACHE_KEY, cat);
  return cat;
}

export function clearNewBadges() {
  const c = getCatalog();
  if (c) saveJSON(CACHE_KEY, { ...c, newIds: [] });
}

async function ensureCatalog(): Promise<ModelCatalog | null> {
  const c = getCatalog();
  if (c && Date.now() - c.time < CACHE_TTL_MS) return c;
  try {
    const fresh = await refreshCatalog();
    if (c && fresh.newIds.length) pushMessage("system", `🆕 Phát hiện model mới trên API: ${fresh.newIds.slice(0, 5).join(", ")}`);
    return fresh;
  } catch {
    return c; // mất mạng → dùng cache cũ
  }
}

// ------------------------------------------------------------------ ranking
const FAMILY_ORDER: Record<ModelPreference, ModelFamily[]> = {
  fast: ["flash", "pro", "flash-lite", "other"],
  smart: ["pro", "flash", "flash-lite", "other"],
  cheap: ["flash-lite", "flash", "pro", "other"],
};

export function rankChatModels(models: ModelInfo[], pref: ModelPreference, includePreview: boolean): string[] {
  const order = FAMILY_ORDER[pref];
  return models
    .filter((m) => m.kind === "chat" && (includePreview || !m.preview))
    .sort(
      (a, b) =>
        order.indexOf(a.family) - order.indexOf(b.family) ||
        Number(a.alias) - Number(b.alias) ||
        b.version - a.version ||
        Number(a.preview) - Number(b.preview) ||
        a.id.length - b.id.length,
    )
    .map((m) => m.id);
}

export function rankImageModels(models: ModelInfo[], includePreview: boolean): ModelInfo[] {
  return models
    .filter((m) => (m.kind === "image" || m.kind === "imagen") && (includePreview || !m.preview))
    .sort(
      (a, b) =>
        Number(a.kind === "imagen") - Number(b.kind === "imagen") ||
        b.version - a.version ||
        Number(a.preview) - Number(b.preview) ||
        a.id.length - b.id.length,
    );
}

// ------------------------------------------------------------------ flexible mode
const cooldown = new Map<string, number>();
let stickyChat = "";

function available(id: string) {
  return (cooldown.get(id) ?? 0) < Date.now();
}

/** Danh sách model sẽ thử theo thứ tự cho tác vụ chat/function calling/vision. */
export async function chatCandidates(): Promise<string[]> {
  const s = getSettings();
  if (s.modelMode !== "auto") return [s.model];
  const cat = await ensureCatalog();
  const ranked = cat ? rankChatModels(cat.models, s.modelPreference, s.includePreview) : [];
  const list = [...new Set([stickyChat, ...ranked, s.model, "gemini-flash-latest"].filter(Boolean))];
  if (stickyChat && !ranked.includes(stickyChat) && cat) list.shift();
  const ok = list.filter(available);
  return (ok.length ? ok : list).slice(0, MAX_TRIES);
}

export function lastUsedChatModel() {
  return stickyChat || getSettings().model;
}

function isFatal(msg: string) {
  return /API[_ ]?key|API_KEY_INVALID|UNAUTHENTICATED|billing/i.test(msg);
}
function isTransient(msg: string) {
  return /429|RESOURCE_EXHAUSTED|quota|rate|503|UNAVAILABLE|overloaded|500|INTERNAL|deadline/i.test(msg);
}

/** Lỗi 404 kiểu "no longer available ... use models/gemini-x-flash" → lấy model được đề xuất. */
export function recommendedModel(msg: string): string {
  const m = msg.match(/use\s+(?:the\s+)?(?:models\/)?((?:gemini|imagen)-[\w.-]*[\w])/i);
  return m ? m[1] : "";
}

/** generateContent có tự động chuyển model khi lỗi (chế độ linh hoạt). */
export async function generateChat(
  ai: GoogleGenAI,
  req: Omit<GenerateContentParameters, "model">,
): Promise<GenerateContentResponse & { usedModel: string }> {
  const candidates = await chatCandidates();
  const auto = getSettings().modelMode === "auto";
  let lastErr: unknown;
  for (let i = 0; i < candidates.length && i < MAX_TRIES + 2; i++) {
    const model = candidates[i];
    try {
      const res = await ai.models.generateContent({ ...req, model });
      if (model !== candidates[0]) pushMessage("system", `↪ Đã chuyển sang model ${model}`);
      if (auto) stickyChat = model;
      else if (model !== getSettings().model) {
        // chế độ cố định nhưng model cũ đã bị khai tử → lưu model được Google đề xuất
        saveSettings({ model });
        pushMessage("system", `💾 Model cũ không còn khả dụng, đã lưu model mới: ${model}`);
      }
      return Object.assign(res, { usedModel: model });
    } catch (e) {
      lastErr = e;
      const msg = (e as Error)?.message ?? String(e);
      if (isFatal(msg)) throw e;
      const rec = recommendedModel(msg);
      if (rec && !candidates.includes(rec)) candidates.splice(i + 1, 0, rec);
      if (!auto && !rec) throw e;
      cooldown.set(model, Date.now() + (isTransient(msg) ? COOLDOWN_MS : 30 * 60_000));
      if (model === stickyChat) stickyChat = "";
    }
  }
  throw lastErr ?? new Error("Không có model khả dụng.");
}

/** Danh sách model tạo ảnh theo thứ tự thử. */
export async function imageCandidates(): Promise<{ id: string; kind: "image" | "imagen" }[]> {
  const s = getSettings();
  const fallback = [
    { id: s.imageModel || "gemini-2.5-flash-image", kind: (/^imagen/i.test(s.imageModel) ? "imagen" : "image") as "image" | "imagen" },
    { id: "imagen-4.0-generate-001", kind: "imagen" as const },
  ];
  if (s.imageModelMode !== "auto") return fallback;
  const cat = await ensureCatalog();
  const ranked = cat ? rankImageModels(cat.models, s.includePreview).map((m) => ({ id: m.id, kind: m.kind as "image" | "imagen" })) : [];
  const seen = new Set<string>();
  return [...ranked, ...fallback].filter((m) => !seen.has(m.id) && seen.add(m.id) && available(m.id)).slice(0, MAX_TRIES);
}

export function markImageFailure(id: string, msg: string) {
  cooldown.set(id, Date.now() + (isTransient(msg) ? COOLDOWN_MS : 30 * 60_000));
}

// ------------------------------------------------------------------ test
export interface TestResult {
  ok: boolean;
  ms: number;
  message: string;
}

/** Kiểm tra model: chat → gọi thật kèm 1 tool (xác nhận hỗ trợ Function Calling); ảnh → kiểm tra quyền truy cập. */
export async function testModel(apiKey: string, id: string, kind: ModelKind): Promise<TestResult> {
  const t0 = performance.now();
  try {
    if (kind === "chat" || kind === "other") {
      const res = await fetch(`${API}/models/${id}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with: OK" }] }],
          tools: [{ functionDeclarations: [{ name: "noop", description: "Do nothing." }] }],
          generationConfig: { maxOutputTokens: 256, temperature: 0 },
        }),
      });
      const j = await res.json().catch(() => ({}));
      const ms = Math.round(performance.now() - t0);
      if (!res.ok) return { ok: false, ms, message: j?.error?.message ?? `HTTP ${res.status}` };
      return { ok: true, ms, message: `Hoạt động, hỗ trợ Function Calling (${ms} ms)` };
    }
    const res = await fetch(`${API}/models/${id}`, { headers: { "x-goog-api-key": apiKey } });
    const j = await res.json().catch(() => ({}));
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) return { ok: false, ms, message: j?.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, ms, message: `Truy cập được (không tạo ảnh thử để tránh tốn phí)` };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t0), message: (e as Error).message };
  }
}
