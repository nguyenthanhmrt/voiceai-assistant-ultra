/**
 * Khóa bảo mật cục bộ.
 * - Câu mật khẩu giọng nói & PIN được băm SHA-256 (Web Crypto) + salt cục bộ, lưu localStorage.
 * - Xác minh 100% trên máy, KHÔNG BAO GIỜ gửi lên Gemini.
 * - Fuzzy match nhẹ tiếng Việt: bỏ dấu, bỏ dấu câu, chuẩn hóa khoảng trắng, đổi số đọc thành chữ số.
 * - Sai quá 5 lần -> khóa 30 giây. Tự khóa lại sau 1/5/15 phút.
 */
import { createStore } from "./store";
import { api, isTauri } from "./tauriApi";

const KEY = "voiceai.security";
const MAX_FAILS = 5;
const LOCKOUT_MS = 30_000;

export const PROTECTED_TOOLS = new Set([
  "open_godmode_tool",
  "open_hidden_app",
  "autofill_field",
  "run_safe_powershell",
]);

interface SecurityConfig {
  salt: string;
  phraseHash: string | null;
  pinHash: string | null;
  autoLockMinutes: 1 | 5 | 15;
  failed: number;
  lockoutUntil: number;
}

export interface SecurityState {
  unlocked: boolean;
  unlockedAt: number;
  configured: boolean;
  lockoutUntil: number;
  failed: number;
  autoLockMinutes: 1 | 5 | 15;
}

function randomSalt() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function loadConfig(): SecurityConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* noop */
  }
  const c: SecurityConfig = { salt: randomSalt(), phraseHash: null, pinHash: null, autoLockMinutes: 5, failed: 0, lockoutUntil: 0 };
  localStorage.setItem(KEY, JSON.stringify(c));
  return c;
}

function saveConfig(c: SecurityConfig) {
  localStorage.setItem(KEY, JSON.stringify(c));
}

const initial = loadConfig();
export const securityStore = createStore<SecurityState>({
  unlocked: false,
  unlockedAt: 0,
  configured: !!(initial.phraseHash || initial.pinHash),
  lockoutUntil: initial.lockoutUntil,
  failed: initial.failed,
  autoLockMinutes: initial.autoLockMinutes,
});

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const DIGIT_WORDS: Record<string, string> = {
  khong: "0", linh: "0", mot: "1", mốt: "1", hai: "2", ba: "3", bon: "4", tu: "4", nam: "5", lam: "5",
  sau: "6", bay: "7", tam: "8", chin: "9",
};

/** Bỏ dấu tiếng Việt, chữ thường, bỏ dấu câu, gộp khoảng trắng. */
export function normalizeVi(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Bỏ các cụm mào đầu thường gặp khi người dùng đọc mật khẩu. */
function stripFillers(t: string) {
  return t.replace(/^(mat khau( la| cua toi la)?|ma pin( la)?|pin( la)?|mo khoa( voi)?)\s+/, "").trim();
}

function phraseKey(text: string) {
  return stripFillers(normalizeVi(text)).replace(/\s+/g, "");
}

/** Chuyển "một hai ba bốn" -> "1234"; giữ nguyên chữ số. */
export function spokenToDigits(text: string): string {
  const n = stripFillers(normalizeVi(text));
  return n
    .split(" ")
    .map((w) => (/^\d+$/.test(w) ? w : DIGIT_WORDS[w] ?? ""))
    .join("");
}

async function hashPhrase(text: string, salt: string) {
  return sha256(`phrase:${salt}:${phraseKey(text)}`);
}
async function hashPin(pin: string, salt: string) {
  return sha256(`pin:${salt}:${pin.replace(/\D/g, "")}`);
}

function syncFlag(configured: boolean) {
  if (isTauri()) api.syncSecurityFlag(configured).catch(() => undefined);
}

export async function setPassphrase(phrase: string) {
  if (phraseKey(phrase).length < 4) throw new Error("Câu mật khẩu quá ngắn (tối thiểu 4 ký tự sau khi chuẩn hóa).");
  const c = loadConfig();
  c.phraseHash = await hashPhrase(phrase, c.salt);
  saveConfig(c);
  securityStore.set({ configured: true });
  syncFlag(true);
}

export async function setPin(pin: string) {
  const digits = pin.replace(/\D/g, "");
  if (digits.length < 4 || digits.length > 12) throw new Error("Mã PIN phải gồm 4–12 chữ số.");
  const c = loadConfig();
  c.pinHash = await hashPin(digits, c.salt);
  saveConfig(c);
  securityStore.set({ configured: true });
  syncFlag(true);
}

export function clearCredentials() {
  const c = loadConfig();
  c.phraseHash = null;
  c.pinHash = null;
  saveConfig(c);
  securityStore.set({ configured: false, unlocked: false });
  syncFlag(false);
}

export function setAutoLockMinutes(m: 1 | 5 | 15) {
  const c = loadConfig();
  c.autoLockMinutes = m;
  saveConfig(c);
  securityStore.set({ autoLockMinutes: m });
}

export function hasCredentials() {
  const c = loadConfig();
  return !!(c.phraseHash || c.pinHash);
}

export function isUnlocked(): boolean {
  if (!hasCredentials()) return true; // Chưa cài mật khẩu -> không khóa (UI sẽ cảnh báo).
  const s = securityStore.get();
  if (!s.unlocked) return false;
  if (Date.now() - s.unlockedAt > s.autoLockMinutes * 60_000) {
    lockNow();
    return false;
  }
  return true;
}

/** Gia hạn phiên mở khóa khi người dùng còn thao tác. */
export function touchSession() {
  if (securityStore.get().unlocked) securityStore.set({ unlockedAt: Date.now() });
}

export function lockNow() {
  securityStore.set({ unlocked: false, unlockedAt: 0 });
}

export function lockoutRemaining(): number {
  const c = loadConfig();
  return Math.max(0, c.lockoutUntil - Date.now());
}

export type VerifyResult =
  | { ok: true; method: "phrase" | "pin" }
  | { ok: false; reason: string; lockedMs?: number };

/** Kiểm tra đầu vào (giọng nói hoặc gõ) với câu mật khẩu HOẶC mã PIN. */
export async function verifySecret(input: string): Promise<VerifyResult> {
  const c = loadConfig();
  if (!c.phraseHash && !c.pinHash) return { ok: true, method: "phrase" };
  const remain = c.lockoutUntil - Date.now();
  if (remain > 0) {
    return { ok: false, reason: `Đã nhập sai quá nhiều lần. Thử lại sau ${Math.ceil(remain / 1000)} giây.`, lockedMs: remain };
  }
  let method: "phrase" | "pin" | null = null;
  if (c.phraseHash && (await hashPhrase(input, c.salt)) === c.phraseHash) method = "phrase";
  if (!method && c.pinHash) {
    const digits = /\d/.test(input) && !/[a-z]{3,}/i.test(normalizeVi(input).replace(/mat khau|ma pin|pin/g, ""))
      ? input.replace(/\D/g, "")
      : spokenToDigits(input);
    if (digits.length >= 4 && (await hashPin(digits, c.salt)) === c.pinHash) method = "pin";
  }
  if (method) {
    c.failed = 0;
    c.lockoutUntil = 0;
    saveConfig(c);
    securityStore.set({ unlocked: true, unlockedAt: Date.now(), failed: 0, lockoutUntil: 0 });
    return { ok: true, method };
  }
  c.failed += 1;
  if (c.failed >= MAX_FAILS) {
    c.failed = 0;
    c.lockoutUntil = Date.now() + LOCKOUT_MS;
    saveConfig(c);
    securityStore.set({ failed: 0, lockoutUntil: c.lockoutUntil });
    return { ok: false, reason: "Sai quá 5 lần. Tạm khóa 30 giây.", lockedMs: LOCKOUT_MS };
  }
  saveConfig(c);
  securityStore.set({ failed: c.failed });
  return { ok: false, reason: `Mật khẩu không đúng (${c.failed}/${MAX_FAILS}).` };
}

/** Nhận diện lệnh khóa tức thì: "Khóa GodMode", "Khóa bảo mật", "Khóa lại". */
export function isInstantLockCommand(text: string): boolean {
  const n = normalizeVi(text);
  return /^(hay )?khoa (god ?mode|bao mat|lai|che do quan tri|tro ly)( ngay)?( di)?$/.test(n);
}

// Kiểm tra tự khóa định kỳ & đồng bộ cờ cho Rust khi khởi động.
if (typeof window !== "undefined") {
  window.setInterval(() => {
    if (securityStore.get().unlocked) isUnlocked();
  }, 5_000);
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      const c = loadConfig();
      securityStore.set({ configured: !!(c.phraseHash || c.pinHash), autoLockMinutes: c.autoLockMinutes });
    }
  });
  syncFlag(hasCredentials());
}
