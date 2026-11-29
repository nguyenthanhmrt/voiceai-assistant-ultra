/**
 * Động cơ tự động hóa 3 lớp:
 *  1) Function Calling trực tiếp tới lệnh Rust.
 *  2) Autonomous Vision Loop (tối đa 8 bước, chờ 800ms giữa các bước, dừng tức thì bằng Alt + X).
 *  3) Workflows (Macros) & Scheduler (hẹn giờ).
 * Kèm Khóa bảo mật cục bộ, Safety Modal và Auto-Fill an toàn.
 */
import { GoogleGenAI, Type, type Content, type Part } from "@google/genai";
import { appStore, pushMessage, uid } from "./store";
import { api, call } from "./tauriApi";
import { getSettings } from "./settings";
import { generateChat } from "./modelCatalog";
import { buildSystemInstruction, functionDeclarations } from "./geminiTools";
import {
  PROTECTED_TOOLS,
  isInstantLockCommand,
  isUnlocked,
  lockNow,
  normalizeVi,
  touchSession,
  verifySecret,
} from "./securityLock";
import { dangerDescription, parseConfirmSpeech, requestConfirm, resolvePendingConfirm } from "./confirm";
import { findHiddenApp, findProfileValue, findWorkflow, type Workflow } from "./profiles";
import { speak, speechRecognitionSupported, startListening, stopListening, stopSpeaking } from "./voice";

const MAX_STEPS = 8;
const STEP_DELAY_MS = 800;
const PASSWORD_WINDOW_MS = 15_000;

const RUST_TOOLS = new Set([
  "create_folder", "create_file_by_format", "rename_item", "copy_item", "paste_item", "move_item",
  "delete_item", "list_and_search_files", "change_random_wallpaper", "open_app", "open_url",
  "control_volume", "control_brightness", "toggle_system_setting", "system_action", "run_safe_powershell",
  "open_godmode_tool", "mouse_action", "type_text", "press_hotkey",
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class AbortedError extends Error {
  constructor() {
    super("Đã dừng khẩn cấp.");
  }
}
class LockedError extends Error {
  constructor(public tool: string) {
    super(`Chức năng '${tool}' đang bị khóa bảo mật.`);
  }
}

interface ToolOutput {
  result: string;
  image?: string;
}

const TOOL_LABELS: Record<string, string> = {
  capture_screen: "📸 Chụp màn hình",
  mouse_action: "🖱️ Chuột",
  type_text: "⌨️ Gõ phím",
  press_hotkey: "⌨️ Phím tắt",
  open_app: "🚀 Mở ứng dụng",
  open_url: "🌐 Mở web",
  autofill_field: "🔐 Auto-Fill",
  open_godmode_tool: "🛡️ GodMode",
  run_safe_powershell: "💠 PowerShell",
};

function describeCall(name: string, args: Record<string, unknown>) {
  const label = TOOL_LABELS[name] ?? `⚙️ ${name}`;
  const shown = { ...args };
  if (name === "type_text" && typeof shown.text === "string" && shown.text.length > 60) shown.text = shown.text.slice(0, 60) + "…";
  const a = Object.keys(shown).length ? " " + JSON.stringify(shown) : "";
  return `${label}${a}`;
}

class AutomationEngine {
  isAborted = false;
  running = false;
  private history: Content[] = [];
  private timers = new Map<string, number>();
  private passwordTimer: number | undefined;

  // ------------------------------------------------------------ helpers
  private ai() {
    const s = getSettings();
    if (!s.apiKey) throw new Error("Chưa có Gemini API key. Vào tab Cài đặt để nhập.");
    return new GoogleGenAI({ apiKey: s.apiKey });
  }

  reply(text: string, opts: { speak?: boolean; then?: () => void } = {}) {
    pushMessage("assistant", text);
    if ((opts.speak ?? true) && getSettings().autoSpeak) {
      appStore.set({ status: "speaking" });
      speak(text, () => {
        if (appStore.get().status === "speaking") appStore.set({ status: "idle" });
        opts.then?.();
      });
    } else {
      opts.then?.();
    }
  }

  private checkAbort() {
    if (this.isAborted) throw new AbortedError();
  }

  abort() {
    const wasBusy = this.running || appStore.get().status !== "idle";
    this.isAborted = true;
    stopListening();
    stopSpeaking();
    resolvePendingConfirm(false);
    appStore.set({ status: "idle", step: 0, interim: "" });
    if (wasBusy) pushMessage("system", "⛔ Đã dừng khẩn cấp mọi tác vụ (Alt + X).");
  }

  // ------------------------------------------------------------ voice
  listen(timeoutMs = 12_000) {
    if (!speechRecognitionSupported()) {
      pushMessage("system", "WebView không hỗ trợ nhận dạng giọng nói. Vui lòng gõ lệnh vào ô bên dưới.");
      return;
    }
    if (appStore.get().status === "listening") {
      stopListening();
      return;
    }
    appStore.set({ status: "listening", interim: "" });
    startListening({
      timeoutMs,
      onInterim: (t) => appStore.set({ interim: t }),
      onFinal: (t) => {
        appStore.set({ interim: "" });
        void this.handleInput(t, "voice");
      },
      onError: (m) => pushMessage("system", `🎙️ ${m}`),
      onEnd: () => {
        if (appStore.get().status === "listening") appStore.set({ status: appStore.get().passwordPrompt ? "awaiting_password" : "idle", interim: "" });
      },
    });
  }

  // ------------------------------------------------------------ input router
  async handleInput(raw: string, source: "voice" | "text" = "text") {
    const text = raw.trim();
    if (!text) return;
    touchSession();

    // 1) Safety modal đang chờ -> "Đồng ý / Hủy"
    if (appStore.get().confirm) {
      const r = parseConfirmSpeech(text);
      if (r !== null) {
        resolvePendingConfirm(r);
        return;
      }
    }
    // 2) Đang chờ mật khẩu -> xác minh cục bộ (KHÔNG gửi Gemini, KHÔNG hiển thị)
    if (appStore.get().passwordPrompt) {
      await this.handlePassword(text);
      return;
    }
    // 3) Lệnh khóa tức thì
    if (isInstantLockCommand(text)) {
      pushMessage("user", text);
      lockNow();
      this.reply("Đã khóa GodMode và các chức năng bảo mật.");
      return;
    }
    // 4) Lệnh dừng khi đang chạy
    const n = normalizeVi(text);
    if (this.running && /^(dung lai|dung|huy|thoi|stop)( lai)?$/.test(n)) {
      this.abort();
      return;
    }
    pushMessage("user", source === "voice" ? `🎙️ ${text}` : text);
    await this.runCommand(text);
  }

  // ------------------------------------------------------------ security
  requestPassword(pendingCommand: string | null) {
    window.clearTimeout(this.passwordTimer);
    appStore.set({ passwordPrompt: { pendingCommand, deadline: Date.now() + PASSWORD_WINDOW_MS }, status: "awaiting_password" });
    this.passwordTimer = window.setTimeout(() => {
      if (appStore.get().passwordPrompt) {
        appStore.set({ passwordPrompt: null, status: "idle" });
        stopListening();
        this.reply("Hết thời gian 15 giây. Lệnh đã bị hủy.");
      }
    }, PASSWORD_WINDOW_MS);
    this.reply("Chức năng này được bảo vệ. Vui lòng đọc câu mật khẩu hoặc mã PIN.", {
      then: () => {
        if (appStore.get().passwordPrompt && speechRecognitionSupported()) {
          const remain = (appStore.get().passwordPrompt?.deadline ?? 0) - Date.now();
          if (remain > 1000) this.listen(remain);
        }
      },
    });
  }

  cancelPasswordPrompt() {
    window.clearTimeout(this.passwordTimer);
    appStore.set({ passwordPrompt: null, status: "idle" });
    stopListening();
  }

  async handlePassword(input: string) {
    const prompt = appStore.get().passwordPrompt;
    if (!prompt) return;
    pushMessage("user", "🔑 ••••••••");
    const res = await verifySecret(input);
    if (res.ok) {
      window.clearTimeout(this.passwordTimer);
      appStore.set({ passwordPrompt: null, status: "idle" });
      const pending = prompt.pendingCommand;
      this.reply(pending ? "Đã mở khóa. Đang tiếp tục lệnh của bạn." : "Đã mở khóa.", { speak: true });
      if (pending) await this.runCommand(pending);
      return;
    }
    if (res.lockedMs) {
      window.clearTimeout(this.passwordTimer);
      appStore.set({ passwordPrompt: null, status: "idle" });
      this.reply(res.reason);
      return;
    }
    this.reply(res.reason + " Hãy thử lại.", {
      then: () => {
        const remain = (appStore.get().passwordPrompt?.deadline ?? 0) - Date.now();
        if (remain > 1500 && speechRecognitionSupported()) this.listen(remain);
      },
    });
  }

  // ------------------------------------------------------------ main loop
  async runCommand(text: string) {
    if (this.running) {
      this.reply("Tôi đang thực hiện lệnh khác. Nói 'dừng lại' hoặc nhấn Alt + X để hủy.");
      return;
    }
    let ai: GoogleGenAI;
    try {
      ai = this.ai();
    } catch (e) {
      this.reply((e as Error).message);
      return;
    }
    this.running = true;
    this.isAborted = false;
    const contents: Content[] = [...this.history.slice(-12), { role: "user", parts: [{ text }] }];
    let finalText = "";
    let locked = false;

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        this.checkAbort();
        appStore.set({ status: "thinking", step, maxSteps: MAX_STEPS });
        const res = await generateChat(ai, {
          contents: pruneImages(contents),
          config: {
            systemInstruction: buildSystemInstruction(),
            tools: [{ functionDeclarations }],
            temperature: 0.2,
          },
        });
        this.checkAbort();
        const cand = res.candidates?.[0]?.content;
        const calls = res.functionCalls ?? [];
        if (cand) contents.push({ role: "model", parts: cand.parts ?? [] });
        if (!calls.length) {
          finalText = res.text ?? "";
          break;
        }

        appStore.set({ status: "acting" });
        const responseParts: Part[] = [];
        const imageParts: Part[] = [];
        for (const fc of calls) {
          this.checkAbort();
          const name = fc.name ?? "";
          const args = (fc.args ?? {}) as Record<string, unknown>;
          try {
            const out = await this.executeGuarded(name, args);
            if (out.image) {
              imageParts.push({ inlineData: { mimeType: "image/jpeg", data: out.image } });
              imageParts.push({ text: "Ảnh chụp màn hình hiện tại ở trên (hệ tọa độ chuẩn hóa 0..1000)." });
            }
            responseParts.push({ functionResponse: { id: fc.id, name, response: { result: out.result } } });
          } catch (e) {
            if (e instanceof AbortedError) throw e;
            if (e instanceof LockedError) {
              locked = true;
              break;
            }
            const msg = (e as Error).message;
            pushMessage("tool", `❌ ${msg}`);
            responseParts.push({ functionResponse: { id: fc.id, name, response: { error: msg } } });
          }
        }
        if (locked) break;
        this.checkAbort();
        contents.push({ role: "user", parts: [...responseParts, ...imageParts] });
        if (step === MAX_STEPS) {
          finalText = "Đã đạt giới hạn 8 bước tự động. Bạn hãy kiểm tra kết quả hoặc ra lệnh tiếp.";
          break;
        }
        await sleep(STEP_DELAY_MS);
      }
    } catch (e) {
      if (e instanceof AbortedError) finalText = "";
      else finalText = `Xin lỗi, có lỗi khi xử lý: ${prettyError(e)}`;
    } finally {
      this.running = false;
      if (!appStore.get().passwordPrompt) appStore.set({ status: "idle", step: 0 });
    }

    if (locked) {
      this.requestPassword(text);
      return;
    }
    if (this.isAborted) return;
    const answer = finalText.trim() || "Đã xong.";
    this.history.push({ role: "user", parts: [{ text }] }, { role: "model", parts: [{ text: answer }] });
    this.history = this.history.slice(-16);
    this.reply(answer);
  }

  /** Áp dụng khóa bảo mật + Safety Modal rồi thực thi. */
  private async executeGuarded(name: string, args: Record<string, unknown>): Promise<ToolOutput> {
    if (PROTECTED_TOOLS.has(name) && !isUnlocked()) throw new LockedError(name);
    const danger = dangerDescription(name, args);
    if (danger) {
      appStore.set({ status: "acting" });
      const ok = await requestConfirm("Xác nhận thao tác nguy hiểm", danger);
      this.checkAbort();
      if (!ok) {
        pushMessage("tool", `🚫 Đã hủy: ${name}`);
        return { result: "Người dùng đã HỦY thao tác này. Không thử lại." };
      }
    }
    pushMessage("tool", describeCall(name, name === "autofill_field" ? { label: args.label } : args));
    const out = await this.executeTool(name, args);
    pushMessage("tool", `✅ ${out.result.length > 280 ? out.result.slice(0, 280) + "…" : out.result}`);
    touchSession();
    return out;
  }

  async executeTool(name: string, args: Record<string, unknown>): Promise<ToolOutput> {
    switch (name) {
      case "capture_screen": {
        const cap = await api.captureScreen(true);
        return {
          result: `Đã chụp màn hình ${cap.logical_width}x${cap.logical_height} (DPI scale ${cap.scale_factor}). Ảnh đính kèm ngay sau.`,
          image: cap.base64,
        };
      }
      case "autofill_field":
        return this.autofill(args);
      case "open_hidden_app": {
        const app = findHiddenApp(String(args.alias ?? ""));
        if (!app) throw new Error(`Không có ứng dụng ẩn với bí danh '${String(args.alias)}'.`);
        return { result: await api.launchHidden(app.path, !!args.as_admin || app.as_admin) };
      }
      case "run_workflow": {
        const wf = findWorkflow(String(args.name ?? ""));
        if (!wf) throw new Error(`Không tìm thấy workflow '${String(args.name)}'.`);
        return { result: await this.runWorkflow(wf) };
      }
      case "schedule_task": {
        const sec = Math.max(1, Math.round(Number(args.delay_seconds ?? 0)));
        const cmd = String(args.command_text ?? "");
        this.schedule(sec, cmd);
        return { result: `Đã hẹn giờ "${cmd}" sau ${formatDuration(sec)}.` };
      }
      case "lock_security":
        lockNow();
        return { result: "Đã khóa chế độ bảo mật." };
      case "wait_seconds": {
        const sec = Math.min(10, Math.max(0.5, Number(args.seconds ?? 1)));
        const end = Date.now() + sec * 1000;
        while (Date.now() < end) {
          this.checkAbort();
          await sleep(200);
        }
        return { result: `Đã chờ ${sec} giây.` };
      }
      default:
        if (!RUST_TOOLS.has(name)) throw new Error(`Công cụ không tồn tại: ${name}`);
        return { result: String(await call<string>(name, args)) };
    }
  }

  // ------------------------------------------------------------ Auto-Fill an toàn
  private async autofill(args: Record<string, unknown>): Promise<ToolOutput> {
    const label = String(args.label ?? "");
    const field = findProfileValue(label);
    if (!field || !field.value) throw new Error(`Nhãn '${label}' chưa có giá trị trong hồ sơ Auto-Fill.`);
    if (args.auto_find_box) {
      const desc = String(args.box_description ?? `ô nhập phù hợp để điền ${label}`);
      const pt = await this.locateOnScreen(desc);
      if (!pt) throw new Error(`Không tìm thấy "${desc}" trên màn hình.`);
      this.checkAbort();
      await api.mouseAction("click", pt.x, pt.y);
      await sleep(350);
    }
    this.checkAbort();
    await api.autofillText(field.value, !!args.press_enter);
    // Chỉ trả về nhãn – giá trị thật không bao giờ quay lại Gemini.
    return { result: `Đã điền thông tin của nhãn '${field.label}'${args.press_enter ? " và nhấn Enter" : ""}.` };
  }

  /** Dùng Vision tìm tọa độ chuẩn hóa của một phần tử giao diện. */
  async locateOnScreen(description: string): Promise<{ x: number; y: number } | null> {
    const cap = await api.captureScreen(true);
    const res = await generateChat(this.ai(), {
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: cap.base64 } },
            {
              text: `Tìm phần tử giao diện: "${description}". Trả về tâm của nó theo hệ tọa độ chuẩn hóa 0..1000 (x trái->phải, y trên->dưới).`,
            },
          ],
        },
      ],
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: { found: { type: Type.BOOLEAN }, x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
          required: ["found"],
        },
      },
    });
    try {
      const j = JSON.parse(res.text ?? "{}");
      if (j.found && typeof j.x === "number" && typeof j.y === "number") return { x: j.x, y: j.y };
    } catch {
      /* noop */
    }
    return null;
  }

  // ------------------------------------------------------------ Workflows
  async runWorkflow(wf: Workflow): Promise<string> {
    const results: string[] = [];
    pushMessage("system", `▶️ Chạy workflow "${wf.name}" (${wf.steps.length} bước)`);
    for (const [i, st] of wf.steps.entries()) {
      this.checkAbort();
      try {
        const out = await this.executeGuarded(st.tool, st.args ?? {});
        results.push(`${i + 1}. ${out.result}`);
      } catch (e) {
        if (e instanceof AbortedError || e instanceof LockedError) throw e;
        results.push(`${i + 1}. Lỗi: ${(e as Error).message}`);
      }
      await sleep(st.delay_ms ?? 400);
    }
    return `Workflow "${wf.name}" hoàn tất:\n${results.join("\n")}`;
  }

  /** Chạy workflow trực tiếp từ giao diện (không qua Gemini). */
  async runWorkflowFromUI(wf: Workflow) {
    if (this.running) return this.reply("Đang có tác vụ khác chạy.");
    this.running = true;
    this.isAborted = false;
    appStore.set({ status: "acting" });
    try {
      const r = await this.runWorkflow(wf);
      this.reply(`Đã chạy xong ${wf.name}.`, { speak: true });
      pushMessage("system", r);
    } catch (e) {
      if (e instanceof LockedError) {
        this.running = false;
        this.requestPassword(null);
        return;
      }
      if (!(e instanceof AbortedError)) this.reply(`Workflow lỗi: ${(e as Error).message}`);
    } finally {
      this.running = false;
      if (!appStore.get().passwordPrompt) appStore.set({ status: "idle" });
    }
  }

  // ------------------------------------------------------------ Scheduler
  schedule(delaySeconds: number, commandText: string) {
    const id = uid();
    const fireAt = Date.now() + delaySeconds * 1000;
    appStore.set((st) => ({ countdowns: [...st.countdowns, { id, command: commandText, fireAt }] }));
    const t = window.setTimeout(() => {
      this.timers.delete(id);
      appStore.set((st) => ({ countdowns: st.countdowns.filter((c) => c.id !== id) }));
      pushMessage("system", `⏰ Đến giờ: "${commandText}"`);
      void this.handleInput(commandText, "text");
    }, delaySeconds * 1000);
    this.timers.set(id, t);
    return id;
  }

  cancelSchedule(id: string) {
    const t = this.timers.get(id);
    if (t) window.clearTimeout(t);
    this.timers.delete(id);
    appStore.set((st) => ({ countdowns: st.countdowns.filter((c) => c.id !== id) }));
  }

  clearHistory() {
    this.history = [];
    appStore.set({ messages: [] });
  }
}

/** Giữ lại DUY NHẤT ảnh chụp màn hình mới nhất để tiết kiệm token. */
function pruneImages(contents: Content[]): Content[] {
  let lastIdx = -1;
  contents.forEach((c, i) => {
    if (c.parts?.some((p) => p.inlineData)) lastIdx = i;
  });
  return contents.map((c, i) =>
    i === lastIdx || !c.parts?.some((p) => p.inlineData)
      ? c
      : { ...c, parts: c.parts.map((p) => (p.inlineData ? { text: "[Ảnh chụp màn hình cũ đã lược bỏ]" } : p)) },
  );
}

function prettyError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/API key not valid|API_KEY_INVALID/i.test(m)) return "API key Gemini không hợp lệ.";
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(m)) return "Đã vượt hạn mức Gemini API, hãy thử lại sau.";
  if (/fetch|network|Failed to fetch/i.test(m)) return "Không kết nối được tới Gemini (kiểm tra Internet).";
  if (/404|NOT_FOUND|no longer available|not found/i.test(m))
    return "Không có model nào khả dụng. Vào Cài đặt → bấm 'Kiểm tra model từ API' và bật Chế độ linh hoạt.";
  return m.length > 300 ? m.slice(0, 300) + "…" : m;
}

export function formatDuration(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h ? `${h} giờ` : "", m ? `${m} phút` : "", s || (!h && !m) ? `${s} giây` : ""].filter(Boolean).join(" ");
}

export const engine = new AutomationEngine();
