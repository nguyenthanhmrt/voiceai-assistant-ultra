import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "./utils/tauriApi";
import { getSettings } from "./utils/settings";
import { ensureCitRunning } from "./utils/citVoice";
import MainOverlay from "./components/MainOverlay";
import LockScreen from "./components/LockScreen";
import GlassFilters from "./components/GlassFilters";

function windowLabel(): string {
  const q = new URLSearchParams(window.location.search).get("window");
  if (q) return q;
  if (!isTauri()) return "main";
  try {
    return getCurrentWindow().label;
  } catch {
    return "main";
  }
}

export default function App() {
  const label = windowLabel();
  useEffect(() => {
    // Khởi động sẵn máy chủ giọng CIT chạy ngầm để câu trả lời đầu tiên không bị chờ.
    if (label === "main" && getSettings().ttsEngine === "cit") void ensureCitRunning();
  }, [label]);
  return (
    <>
      <GlassFilters />
      {label === "lockscreen" ? <LockScreen /> : <MainOverlay />}
    </>
  );
}
