/** Hồ sơ Auto-Fill, bí danh ứng dụng ẩn và Workflows (Macros) – lưu localStorage. */
import { loadJSON, saveJSON } from "./settings";
import { normalizeVi } from "./securityLock";

// ---------------- Auto-Fill ----------------
export interface ProfileField {
  label: string; // tên nhãn (gửi lên Gemini)
  value: string; // giá trị thật (KHÔNG gửi lên Gemini)
}
const PROFILE_KEY = "voiceai.autofill";
const DEFAULT_PROFILE: ProfileField[] = [
  { label: "email_ca_nhan", value: "" },
  { label: "email_cong_viec", value: "" },
  { label: "ho_ten", value: "" },
  { label: "so_dien_thoai", value: "" },
  { label: "dia_chi", value: "" },
];

export const getProfile = () => loadJSON<ProfileField[]>(PROFILE_KEY, DEFAULT_PROFILE);
export const saveProfile = (p: ProfileField[]) => saveJSON(PROFILE_KEY, p);
export const getProfileLabels = () => getProfile().map((f) => f.label);
export function findProfileValue(label: string): ProfileField | undefined {
  const n = normalizeVi(label).replace(/\s+/g, "_");
  return getProfile().find((f) => normalizeVi(f.label).replace(/\s+/g, "_") === n);
}

// ---------------- Hidden apps ----------------
export interface HiddenApp {
  alias: string;
  path: string;
  as_admin: boolean;
}
const HIDDEN_KEY = "voiceai.hiddenApps";
export const getHiddenApps = () => loadJSON<HiddenApp[]>(HIDDEN_KEY, []);
export const saveHiddenApps = (a: HiddenApp[]) => saveJSON(HIDDEN_KEY, a);
export function findHiddenApp(alias: string): HiddenApp | undefined {
  const n = normalizeVi(alias);
  const apps = getHiddenApps();
  return apps.find((a) => normalizeVi(a.alias) === n) ?? apps.find((a) => n.includes(normalizeVi(a.alias)) || normalizeVi(a.alias).includes(n));
}

// ---------------- Workflows ----------------
export interface WorkflowStep {
  tool: string;
  args: Record<string, unknown>;
  delay_ms?: number;
}
export interface Workflow {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
}
const WF_KEY = "voiceai.workflows";
const DEFAULT_WORKFLOWS: Workflow[] = [
  {
    id: "work",
    name: "Chế độ làm việc",
    description: "Bật chế độ tối, giảm âm lượng, mở Gmail, Google Calendar và VS Code.",
    steps: [
      { tool: "toggle_system_setting", args: { setting: "dark_mode", state: "on" } },
      { tool: "control_volume", args: { action: "set", level: 20 } },
      { tool: "open_url", args: { url: "https://mail.google.com" }, delay_ms: 600 },
      { tool: "open_url", args: { url: "https://calendar.google.com" }, delay_ms: 600 },
      { tool: "open_app", args: { name: "Visual Studio Code" } },
    ],
  },
  {
    id: "fun",
    name: "Chế độ giải trí",
    description: "Đổi hình nền thiên nhiên, tăng âm lượng, mở YouTube và Spotify.",
    steps: [
      { tool: "change_random_wallpaper", args: { source: "online", topic: "nature" } },
      { tool: "control_volume", args: { action: "set", level: 60 } },
      { tool: "open_url", args: { url: "https://www.youtube.com" }, delay_ms: 600 },
      { tool: "open_app", args: { name: "Spotify" } },
    ],
  },
];
export const getWorkflows = () => loadJSON<Workflow[]>(WF_KEY, DEFAULT_WORKFLOWS);
export const saveWorkflows = (w: Workflow[]) => saveJSON(WF_KEY, w);
export function findWorkflow(name: string): Workflow | undefined {
  const n = normalizeVi(name);
  const all = getWorkflows();
  return all.find((w) => normalizeVi(w.name) === n) ?? all.find((w) => normalizeVi(w.name).includes(n) || n.includes(normalizeVi(w.name)));
}
