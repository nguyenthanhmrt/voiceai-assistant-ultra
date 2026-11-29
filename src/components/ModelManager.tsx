import { useMemo, useState } from "react";
import type { AppSettings } from "../utils/settings";
import {
  clearNewBadges,
  getCatalog,
  rankChatModels,
  rankImageModels,
  refreshCatalog,
  testModel,
  type ModelCatalog,
  type ModelInfo,
  type TestResult,
} from "../utils/modelCatalog";

type Filter = "chat" | "image" | "all";

interface Props {
  s: AppSettings;
  patch: (p: Partial<AppSettings>) => void;
}

export default function ModelManager({ s, patch }: Props) {
  const [cat, setCat] = useState<ModelCatalog | null>(getCatalog());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("chat");
  const [query, setQuery] = useState("");
  const [tests, setTests] = useState<Record<string, TestResult | "running">>({});

  const refresh = async () => {
    setBusy(true);
    setErr("");
    try {
      setCat(await refreshCatalog(s.apiKey));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runTest = async (m: ModelInfo) => {
    setTests((t) => ({ ...t, [m.id]: "running" }));
    const r = await testModel(s.apiKey, m.id, m.kind);
    setTests((t) => ({ ...t, [m.id]: r }));
  };

  const testTopChat = async () => {
    if (!cat) return;
    const ids = rankChatModels(cat.models, s.modelPreference, s.includePreview).slice(0, 6);
    await Promise.all(ids.map((id) => runTest(cat.models.find((m) => m.id === id)!)));
  };

  const autoChat = useMemo(() => (cat ? rankChatModels(cat.models, s.modelPreference, s.includePreview) : []), [cat, s.modelPreference, s.includePreview]);
  const autoImage = useMemo(() => (cat ? rankImageModels(cat.models, s.includePreview) : []), [cat, s.includePreview]);

  const list = useMemo(() => {
    if (!cat) return [];
    const q = query.trim().toLowerCase();
    return cat.models
      .filter((m) => (filter === "all" ? true : filter === "chat" ? m.kind === "chat" : m.kind === "image" || m.kind === "imagen"))
      .filter((m) => !q || m.id.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q))
      .sort((a, b) => Number(cat.newIds.includes(b.id)) - Number(cat.newIds.includes(a.id)) || b.version - a.version || a.id.localeCompare(b.id));
  }, [cat, filter, query]);

  const chatOptions = cat?.models.filter((m) => m.kind === "chat") ?? [];
  const imageOptions = cat?.models.filter((m) => m.kind === "image" || m.kind === "imagen") ?? [];

  return (
    <div className="space-y-2">
      {/* -------- chế độ chọn model -------- */}
      <div className="flex gap-1 text-[11px]">
        <button className={`glass-btn !px-2 !py-1 !text-[11px] ${s.modelMode === "auto" ? "primary" : ""}`} onClick={() => patch({ modelMode: "auto" })}>
          ⚡ Linh hoạt
        </button>
        <button className={`glass-btn !px-2 !py-1 !text-[11px] ${s.modelMode === "fixed" ? "primary" : ""}`} onClick={() => patch({ modelMode: "fixed" })}>
          📌 Cố định
        </button>
      </div>

      {s.modelMode === "auto" ? (
        <div className="space-y-1.5 rounded-2xl bg-white/5 p-2 text-[11px] text-white/70">
          <div>Tự chọn model mới nhất trên API, tự chuyển model khác khi bị khai tử / hết quota / quá tải. Danh sách tự làm mới mỗi 12 giờ.</div>
          <div className="flex items-center gap-2">
            Ưu tiên
            <select className="glass-input !w-auto !py-1 !text-[11px]" value={s.modelPreference} onChange={(e) => patch({ modelPreference: e.target.value as AppSettings["modelPreference"] })}>
              <option value="fast">Nhanh (Flash)</option>
              <option value="smart">Thông minh (Pro)</option>
              <option value="cheap">Tiết kiệm (Flash-Lite)</option>
            </select>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={s.includePreview} onChange={(e) => patch({ includePreview: e.target.checked })} /> Gồm model Preview/mới
            </label>
          </div>
          <div>
            Thứ tự sẽ thử:{" "}
            {autoChat.length ? <b className="text-white">{autoChat.slice(0, 4).join(" → ")}</b> : <i>chưa có danh sách – bấm "Kiểm tra model từ API"</i>}
          </div>
        </div>
      ) : (
        <>
          <label className="block text-[11px] text-white/60">Model Function Calling + Vision</label>
          <input className="glass-input !text-xs" list="chat-models" value={s.model} onChange={(e) => patch({ model: e.target.value })} />
          <datalist id="chat-models">
            {chatOptions.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </datalist>
        </>
      )}

      <div className="flex items-center gap-2 text-[11px] text-white/60">
        Model tạo ảnh
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={s.imageModelMode === "auto"} onChange={(e) => patch({ imageModelMode: e.target.checked ? "auto" : "fixed" })} /> Linh hoạt
        </label>
        {s.imageModelMode === "auto" && autoImage.length > 0 && <span className="truncate text-white/80">→ {autoImage.slice(0, 2).map((m) => m.id).join(", ")}</span>}
      </div>
      {s.imageModelMode === "fixed" && (
        <>
          <input className="glass-input !text-xs" list="image-models" value={s.imageModel} onChange={(e) => patch({ imageModel: e.target.value })} />
          <datalist id="image-models">
            {imageOptions.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </datalist>
        </>
      )}

      {/* -------- kiểm tra model trên API -------- */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="glass-btn !text-xs" disabled={busy || !s.apiKey} onClick={refresh}>
          {busy ? "⏳ Đang kiểm tra…" : "🔄 Kiểm tra model từ API"}
        </button>
        {cat && (
          <button className="glass-btn !text-xs" onClick={testTopChat}>🧪 Test model ưu tiên</button>
        )}
        {cat && (
          <span className="text-[10px] text-white/50">
            {cat.models.length} model · {new Date(cat.time).toLocaleString("vi-VN")}
          </span>
        )}
      </div>
      {!s.apiKey && <div className="text-[11px] text-amber-200">Nhập API key trước khi kiểm tra.</div>}
      {err && <div className="text-[11px] text-red-300">❌ {err}</div>}
      {cat && cat.newIds.length > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-400/10 px-2 py-1 text-[11px] text-emerald-200">
          <span>🆕 {cat.newIds.length} model mới: {cat.newIds.slice(0, 3).join(", ")}{cat.newIds.length > 3 ? "…" : ""}</span>
          <button className="underline" onClick={() => { clearNewBadges(); setCat(getCatalog()); }}>Đã xem</button>
        </div>
      )}

      {cat && (
        <div className="space-y-1.5">
          <div className="flex gap-1">
            {(["chat", "image", "all"] as Filter[]).map((f) => (
              <button key={f} className={`glass-btn !px-2 !py-0.5 !text-[10px] ${filter === f ? "primary" : ""}`} onClick={() => setFilter(f)}>
                {f === "chat" ? "Chat/Vision" : f === "image" ? "Tạo ảnh" : "Tất cả"}
              </button>
            ))}
            <input className="glass-input !py-0.5 !text-[11px]" placeholder="Lọc…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            {list.map((m) => {
              const t = tests[m.id];
              const isNew = cat.newIds.includes(m.id);
              const selected = (m.kind === "chat" && s.model === m.id) || ((m.kind === "image" || m.kind === "imagen") && s.imageModel === m.id);
              return (
                <div key={m.id} className={`rounded-xl px-2 py-1 text-[11px] ${selected ? "bg-sky-400/15" : "bg-white/5"}`}>
                  <div className="flex items-center gap-1">
                    <span className="flex-1 truncate font-mono" title={m.description}>
                      {m.id}
                      {isNew && <span className="ml-1 rounded bg-emerald-500/30 px-1 text-[9px] text-emerald-100">MỚI</span>}
                      {m.preview && <span className="ml-1 rounded bg-amber-500/25 px-1 text-[9px] text-amber-100">preview</span>}
                    </span>
                    <button className="glass-btn !px-1.5 !py-0 !text-[10px]" disabled={t === "running"} onClick={() => runTest(m)}>
                      {t === "running" ? "…" : "Test"}
                    </button>
                    {(m.kind === "chat" || m.kind === "image" || m.kind === "imagen") && (
                      <button
                        className="glass-btn !px-1.5 !py-0 !text-[10px]"
                        onClick={() => patch(m.kind === "chat" ? { model: m.id, modelMode: "fixed" } : { imageModel: m.id, imageModelMode: "fixed" })}
                      >
                        Dùng
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-white/45">
                    {m.displayName} · {m.inputTokenLimit ? `${Math.round(m.inputTokenLimit / 1000)}K vào` : ""} · {m.methods.join(", ")}
                  </div>
                  {t && t !== "running" && (
                    <div className={`text-[10px] ${t.ok ? "text-emerald-300" : "text-red-300"}`}>{t.ok ? "✅" : "❌"} {t.message.slice(0, 220)}</div>
                  )}
                </div>
              );
            })}
            {!list.length && <div className="text-[11px] text-white/50">Không có model phù hợp.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
