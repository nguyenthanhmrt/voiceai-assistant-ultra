# VoiceAI Assistant Ultra

Trợ lý ảo trên Windows: điều khiển và tự động hóa máy tính bằng giọng nói tiếng Việt. Dùng **Tauri v2 (Rust) + React + TypeScript + TailwindCSS + Google Gemini**, giao diện kính lỏng (Liquid Glass), có GodMode, chạy được ở quyền cao nhất và có màn hình khóa khi khởi động Windows.

🌐 **Website:** https://tiktoknguyenthanh952-svg.github.io/voiceai-assistant-ultra/
⬇ **Tải bộ cài Windows:** [Releases](https://github.com/tiktoknguyenthanh952-svg/voiceai-assistant-ultra/releases/latest)

### Điểm mới
- **Model Gemini linh hoạt:** nút *Kiểm tra model từ API* liệt kê mọi model key của bạn dùng được (đánh dấu MỚI/preview, nút Test). Chế độ *Linh hoạt* tự chọn model mới nhất và tự chuyển khi model bị ngừng / hết quota / quá tải.
- **Giọng đọc CIT Voice Studio:** đọc câu trả lời bằng giọng Việt tự nhiên chạy offline ([CIT Voice Studio](https://github.com/Cuongyd196/cit-voice-studio), API `http://127.0.0.1:8001`). VoiceAI có thể tự chạy ngầm máy chủ giọng CIT từ thư mục mã nguồn, phát theo từng câu để giảm khựng; không có CIT thì tự dùng giọng Windows.

## 1. Cài đặt môi trường (một lần)

| Thành phần | Cách cài |
|---|---|
| Node.js ≥ 18 | https://nodejs.org |
| Microsoft C++ Build Tools | `winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"` |
| Rust (MSVC) | `winget install Rustlang.Rustup` rồi mở terminal mới: `rustup default stable-msvc` |
| WebView2 | Windows 10/11 đã có sẵn |

## 2. Chạy & đóng gói

```powershell
npm install
npm run tauri dev      # chạy thử
npm run tauri build    # tạo bộ cài NSIS (.exe) trong src-tauri/target/release/bundle/nsis
```

> Muốn thêm bộ cài `.msi`: đặt dự án ở thư mục **không dấu** (WiX không hỗ trợ đường dẫn tiếng Việt) rồi thêm `"msi"` vào `bundle.targets`.

Mở tab **⚙️ Cài đặt** để nhập Gemini API key (https://aistudio.google.com/apikey). Bạn cũng có thể chép `.env.example` thành `.env` rồi điền `VITE_GEMINI_API_KEY`.

## 3. Cấu trúc

```
src-tauri/src/
  lib.rs              # invoke_handler, Tray, phím tắt (Alt+X, Ctrl+Alt+Space), Autostart, Màn hình khóa
  utils.rs            # PowerShell ẩn (CREATE_NO_WINDOW + -EncodedCommand), chuẩn hóa đường dẫn tiếng Việt
  fs_commands.rs      # Thư mục/file (OOXML docx/xlsx/pptx, zip), đổi tên, copy/paste (Clipboard), move, xóa vào Thùng rác, tìm kiếm
  system_commands.rs  # Hình nền, app/URL, âm lượng, độ sáng, cài đặt, hành động hệ thống, PowerShell an toàn,
                      # autofill, GodMode, ứng dụng ẩn, quyền Admin, Task Scheduler, icon lúc chạy
  vision_commands.rs  # Chụp màn hình bằng xcap (JPEG ≤1280px), chuột theo tọa độ 0..1000, gõ phím, phím tắt
src/
  utils/automationEngine.ts  # Vòng lặp Function Calling + Vision (8 bước, nghỉ 800ms, dừng bằng Alt+X), Workflows, Scheduler
  utils/geminiTools.ts       # Khai báo schema cho mọi công cụ, system prompt
  utils/securityLock.ts      # SHA-256 + salt, so khớp gần đúng tiếng Việt, khóa 30s sau 5 lần sai, tự khóa lại 1/5/15 phút
  utils/confirm.ts           # Hộp xác nhận an toàn (nút bấm hoặc nói "Đồng ý / Hủy")
  utils/profiles.ts          # Hồ sơ Auto-Fill, bí danh ứng dụng ẩn, Workflows mặc định
  utils/iconStudio.ts        # Tạo icon (gemini-2.5-flash-image, Imagen làm dự phòng)
  styles/liquidGlass.css     # Hệ thống giao diện kính lỏng
  components/                # Cửa sổ chính, trợ lý, các tab, màn hình khóa, hộp xác nhận
```

## 4. Bảo mật

- Câu mật khẩu và PIN được lưu dưới dạng mã băm SHA-256 kèm salt. Việc kiểm tra diễn ra hoàn toàn trên máy, không bao giờ gửi lên Gemini.
- Gemini chỉ thấy **tên nhãn** Auto-Fill. Giá trị thật được dán qua Clipboard tạm, sau đó khôi phục Clipboard cũ.
- `run_safe_powershell` chặn các lệnh phá hoại (format, diskpart, bcdedit, tải và chạy mã từ xa, …) và luôn hỏi xác nhận trước khi chạy.
- Xóa file luôn đưa vào Thùng rác. Các thư mục hệ thống và thư mục người dùng quan trọng bị từ chối.
- Màn hình khóa chặn Alt+F4, tự lấy lại focus và luôn nằm trên cùng. Lưu ý: nó **không thay thế** màn hình đăng nhập Windows. Ctrl+Alt+Del và Task Manager vẫn hoạt động theo thiết kế của hệ điều hành.

## 5. Ghi chú kỹ thuật

- Nhận dạng giọng nói dùng Web Speech API của WebView2 và cần Internet. Nếu WebView không hỗ trợ, hãy dùng ô nhập văn bản. Để đọc câu trả lời bằng tiếng Việt, cài giọng đọc: Settings → Time & Language → Speech → Add voices → Tiếng Việt.
- Ứng dụng tự khởi động ở quyền cao nhất qua tác vụ `VoiceAIAssistantUltra_Admin` (`schtasks /sc onlogon /rl highest`). Phải chạy app bằng quyền Admin một lần để đăng ký.
- Tham số khởi động: `--hidden` (ẩn xuống khay hệ thống), `--lock-on-boot` (hiện màn hình khóa nếu đã đặt mật khẩu).
