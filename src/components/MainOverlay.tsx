import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { appStore, useStore } from "../utils/store";
import { api, isTauri } from "../utils/tauriApi";
import { engine } from "../utils/automationEngine";
import { securityStore } from "../utils/securityLock";
import AssistantPanel from "./AssistantPanel";
import SafetyModal from "./SafetyModal";
import WorkflowsTab from "./tabs/WorkflowsTab";
import AutoFillTab from "./tabs/AutoFillTab";
import GodModeTab from "./tabs/GodModeTab";
import SecurityTab from "./tabs/SecurityTab";
import IconStudioTab from "./tabs/IconStudioTab";
import SettingsTab from "./tabs/SettingsTab";
import ProtectedView from "./ProtectedView";

const TABS = [
  { id: "assistant", label: "🎙️ Trợ lý" },
  { id: "workflows", label: "⚡ Workflows" },
  { id: "autofill", label: "🔐 Auto-Fill" },
  { id: "godmode", label: "🛡️ GodMode" },
  { id: "security", label: "🔒 Bảo mật" },
  { id: "icon", label: "🎨 Icon Studio" },
  { id: "settings", label: "⚙️ Cài đặt" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function MainOverlay() {
  const [tab, setTab] = useState<TabId>("assistant");
  const { isAdmin } = useStore(appStore);
  const sec = useStore(securityStore);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    if (isTauri()) {
      api.isAdmin().then((v) => appStore.set({ isAdmin: v })).catch(() => undefined);
      listen("abort-automation", () => engine.abort()).then((u) => unsubs.push(u));
      listen("toggle-listening", () => {
        setTab("assistant");
        engine.listen();
      }).then((u) => unsubs.push(u));
      listen("need-security-setup", () => setTab("security")).then((u) => unsubs.push(u));
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "x" || e.key === "X")) {
        e.preventDefault();
        engine.abort();
      }
      if (e.key === "Escape" && appStore.get().confirm) appStore.get().confirm?.resolve(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unsubs.forEach((u) => u());
    };
  }, []);

  const hide = () => (isTauri() ? api.hideOverlay().catch(() => undefined) : undefined);
  const minimize = () => (isTauri() ? getCurrentWindow().minimize() : undefined);

  return (
    <div className="h-full w-full p-2">
      <div className="relative h-full w-full overflow-hidden rounded-[28px]">
        <div className="liquid-backdrop">
          <div className="liquid-blob b1" />
          <div className="liquid-blob b2" />
          <div className="liquid-blob b3" />
        </div>

        <div className="glass glass-dark relative z-10 flex h-full flex-col rounded-[28px]">
          {/* Header – vùng kéo thả */}
          <div data-tauri-drag-region className="flex items-center gap-2 px-4 pb-2 pt-3">
            <div data-tauri-drag-region className="flex flex-1 items-center gap-2">
              <div className="h-7 w-7 rounded-xl bg-gradient-to-br from-sky-400 via-violet-500 to-teal-400 shadow-lg shadow-sky-500/40" />
              <div data-tauri-drag-region className="leading-tight">
                <div data-tauri-drag-region className="text-sm font-bold tracking-wide">VoiceAI Assistant Ultra</div>
                <div data-tauri-drag-region className="text-[10px] text-white/60">
                  {isAdmin ? "🛡️ Quyền Quản trị viên" : "Quyền người dùng"} · {sec.configured ? (sec.unlocked ? "🔓 Đã mở khóa" : "🔒 Đã khóa") : "⚠️ Chưa đặt mật khẩu"}
                </div>
              </div>
            </div>
            <button className="glass-btn !px-2.5 !py-1" title="Thu nhỏ" onClick={minimize}>—</button>
            <button className="glass-btn !px-2.5 !py-1" title="Ẩn xuống khay hệ thống" onClick={hide}>✕</button>
          </div>

          {/* Tabs */}
          <div className="mx-3 mb-2 flex gap-1 overflow-x-auto rounded-full bg-black/20 p-1">
            {TABS.map((t) => (
              <button key={t.id} className={`glass-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-hidden px-3 pb-3">
            {tab === "assistant" && <AssistantPanel />}
            {tab === "workflows" && <WorkflowsTab />}
            {tab === "autofill" && (
              <ProtectedView title="Auto-Fill">
                <AutoFillTab />
              </ProtectedView>
            )}
            {tab === "godmode" && (
              <ProtectedView title="GodMode">
                <GodModeTab />
              </ProtectedView>
            )}
            {tab === "security" && <SecurityTab />}
            {tab === "icon" && <IconStudioTab />}
            {tab === "settings" && <SettingsTab />}
          </div>
        </div>
        <SafetyModal />
      </div>
    </div>
  );
}
