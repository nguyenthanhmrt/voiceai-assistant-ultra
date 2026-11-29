/** Icon Studio: tạo icon bằng mô hình tạo ảnh của Google, xử lý thành PNG vuông bo góc. */
import { GoogleGenAI, Modality } from "@google/genai";
import { getSettings, loadJSON, saveJSON } from "./settings";
import { imageCandidates, markImageFailure } from "./modelCatalog";

const HISTORY_KEY = "voiceai.iconHistory";

export interface IconItem {
  id: string;
  prompt: string;
  dataUrl: string;
  time: number;
}

export const getIconHistory = () => loadJSON<IconItem[]>(HISTORY_KEY, []);
export function addIconHistory(item: IconItem) {
  const list = [item, ...getIconHistory()].slice(0, 8);
  try {
    saveJSON(HISTORY_KEY, list);
  } catch {
    saveJSON(HISTORY_KEY, list.slice(0, 3));
  }
}

export const ICON_STYLES: Record<string, string> = {
  "Kính lỏng": "Apple-style liquid glass icon, translucent frosted glass layers, soft refraction, glossy specular highlights, vivid blue-violet gradient",
  "3D Clay": "soft 3D clay render, pastel colors, rounded shapes, studio lighting",
  "Flat tối giản": "minimal flat vector icon, bold simple geometric shapes, two-tone colors",
  "Neon Cyberpunk": "neon cyberpunk glowing icon, dark background, magenta and cyan glow",
  "Gradient Fluent": "Windows 11 Fluent Design icon, smooth gradient, subtle depth, clean",
};

export async function generateIcon(prompt: string, style: string): Promise<string> {
  const s = getSettings();
  if (!s.apiKey) throw new Error("Chưa có Gemini API key.");
  const ai = new GoogleGenAI({ apiKey: s.apiKey });
  const full = `Design a square app icon (1:1) for a Windows voice assistant. Subject: ${prompt}. Style: ${ICON_STYLES[style] ?? style}. Centered composition, single iconic symbol, rounded-square silhouette, high detail, NO text, NO letters, NO watermark.`;
  let lastErr = "";
  for (const m of await imageCandidates()) {
    try {
      if (m.kind === "imagen") {
        const r = await ai.models.generateImages({
          model: m.id,
          prompt: full,
          config: { numberOfImages: 1, aspectRatio: "1:1" },
        });
        const bytes = r.generatedImages?.[0]?.image?.imageBytes;
        if (bytes) return `data:image/png;base64,${bytes}`;
        lastErr += ` | ${m.id}: không trả về ảnh`;
      } else {
        const res = await ai.models.generateContent({
          model: m.id,
          contents: full,
          config: { responseModalities: [Modality.IMAGE, Modality.TEXT] },
        });
        const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (part?.inlineData?.data) return `data:${part.inlineData.mimeType ?? "image/png"};base64,${part.inlineData.data}`;
        lastErr += ` | ${m.id}: không trả về ảnh`;
      }
    } catch (e) {
      const msg = (e as Error).message;
      markImageFailure(m.id, msg);
      lastErr += ` | ${m.id}: ${msg.slice(0, 200)}`;
    }
  }
  throw new Error(`Không tạo được icon:${lastErr}`);
}

/** Cắt vuông, bo góc kiểu Windows 11, xuất PNG `size`x`size`. */
export function toIconPng(dataUrl: string, size = 256, radiusRatio = 0.22): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("Canvas không khả dụng"));
      const r = size * radiusRatio;
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.arcTo(size, 0, size, size, r);
      ctx.arcTo(size, size, 0, size, r);
      ctx.arcTo(0, size, 0, 0, r);
      ctx.arcTo(0, 0, size, 0, r);
      ctx.closePath();
      ctx.clip();
      const side = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Không đọc được ảnh"));
    img.src = dataUrl;
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}
