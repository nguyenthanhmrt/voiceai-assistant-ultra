/** Khai báo Function Calling schema cho toàn bộ lệnh Rust + công cụ phía Frontend. */
import { Type, type FunctionDeclaration } from "@google/genai";
import { getHiddenApps, getProfileLabels, getWorkflows } from "./profiles";

const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: Type.STRING, description, ...extra });
const N = (description: string) => ({ type: Type.NUMBER, description });
const B = (description: string) => ({ type: Type.BOOLEAN, description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: Type.OBJECT,
  properties,
  required,
});

const PATH_HINT =
  'Đường dẫn tuyệt đối hoặc bí danh tiếng Việt: "màn hình nền", "tải xuống", "tài liệu", "hình ảnh" (vd: "màn hình nền\\Dự án").';

export const functionDeclarations: FunctionDeclaration[] = [
  // ---------- A. Tập tin & Clipboard ----------
  { name: "create_folder", description: "Tạo thư mục mới (hỗ trợ nhiều cấp).", parameters: obj({ path: S(PATH_HINT) }, ["path"]) as never },
  {
    name: "create_file_by_format",
    description:
      "Tạo file mới giống menu chuột phải New: txt, md, html, css, js, ts, py, json, csv, bat, ps1, docx, xlsx, pptx, zip. Tự thêm (1), (2) nếu trùng tên. Với xlsx, content là các dòng CSV.",
    parameters: obj(
      {
        directory: S(PATH_HINT),
        file_name: S("Tên file (không cần đuôi)."),
        format: S("Định dạng/đuôi file, vd: docx, xlsx, pptx, txt, py, zip."),
        content: S("Nội dung ban đầu (tùy chọn)."),
      },
      ["directory", "file_name", "format"],
    ) as never,
  },
  {
    name: "rename_item",
    description: "Đổi tên file/thư mục; giữ nguyên đuôi nếu tên mới không có đuôi.",
    parameters: obj({ old_path: S(PATH_HINT), new_name: S("Tên mới.") }, ["old_path", "new_name"]) as never,
  },
  {
    name: "copy_item",
    description: "Sao chép file/thư mục sang thư mục đích; nếu bỏ trống destination_dir thì đưa vào Clipboard Windows.",
    parameters: obj({ source_path: S(PATH_HINT), destination_dir: S("Thư mục đích (tùy chọn).") }, ["source_path"]) as never,
  },
  {
    name: "paste_item",
    description: "Dán file/văn bản từ Clipboard vào thư mục đích; nếu bỏ trống thì gửi Ctrl+V vào cửa sổ đang mở.",
    parameters: obj({ destination_dir: S("Thư mục đích (tùy chọn).") }) as never,
  },
  {
    name: "move_item",
    description: "Di chuyển file/thư mục sang thư mục khác.",
    parameters: obj({ source_path: S(PATH_HINT), destination_dir: S(PATH_HINT) }, ["source_path", "destination_dir"]) as never,
  },
  {
    name: "delete_item",
    description: "Xóa an toàn file/thư mục vào Thùng rác (sẽ hỏi xác nhận người dùng).",
    parameters: obj({ path: S(PATH_HINT) }, ["path"]) as never,
  },
  {
    name: "list_and_search_files",
    description: "Liệt kê nội dung thư mục hoặc tìm file theo từ khóa (đệ quy 3 cấp). Dùng trước khi thao tác nếu chưa rõ đường dẫn chính xác.",
    parameters: obj({ directory: S(PATH_HINT), keyword: S("Từ khóa tìm kiếm (tùy chọn).") }, ["directory"]) as never,
  },
  // ---------- B. Hệ thống ----------
  {
    name: "change_random_wallpaper",
    description: "Đổi hình nền ngẫu nhiên. source='local' (thư mục Pictures hoặc folder_path) hoặc 'online' (tải ảnh độ phân giải cao).",
    parameters: obj(
      {
        source: S("local | online", { enum: ["local", "online"] }),
        folder_path: S("Thư mục ảnh cục bộ (tùy chọn)."),
        topic: S("Chủ đề ảnh online bằng TIẾNG ANH, vd: nature, city, space (tùy chọn)."),
      },
      ["source"],
    ) as never,
  },
  { name: "open_app", description: "Mở ứng dụng theo tên (Chrome, Word, Excel, Zalo, máy tính, cài đặt...).", parameters: obj({ name: S("Tên ứng dụng.") }, ["name"]) as never },
  { name: "open_url", description: "Mở trang web trong trình duyệt mặc định. Dùng URL tìm kiếm cho yêu cầu tìm kiếm (vd https://www.google.com/search?q=...).", parameters: obj({ url: S("URL.") }, ["url"]) as never },
  {
    name: "control_volume",
    description: "Điều chỉnh âm lượng hệ thống.",
    parameters: obj({ action: S("up | down | mute | set", { enum: ["up", "down", "mute", "set"] }), level: N("Mức % (set) hoặc bước tăng/giảm %.") }, ["action"]) as never,
  },
  { name: "control_brightness", description: "Đặt độ sáng màn hình 0-100 (laptop).", parameters: obj({ level: N("0-100") }, ["level"]) as never },
  {
    name: "toggle_system_setting",
    description:
      "Bật/tắt cài đặt Windows: dark_mode, transparency, hidden_files, file_extensions (đổi trực tiếp); wifi, bluetooth, night_light, airplane_mode, display, sound, focus_assist, battery_saver, windows_update (mở trang cài đặt).",
    parameters: obj({ setting: S("Tên cài đặt."), state: S("on | off | toggle", { enum: ["on", "off", "toggle"] }) }, ["setting"]) as never,
  },
  {
    name: "system_action",
    description: "Hành động hệ thống: lock (khóa máy), sleep, shutdown, restart, cancel_shutdown, empty_recycle_bin.",
    parameters: obj({ action: S("Hành động", { enum: ["lock", "sleep", "shutdown", "restart", "cancel_shutdown", "empty_recycle_bin"] }) }, ["action"]) as never,
  },
  {
    name: "run_safe_powershell",
    description:
      "Chạy lệnh Windows PowerShell dự phòng cho tác vụ không có công cụ riêng (lấy thông tin hệ thống, pin, IP, tiến trình...). Lệnh phá hoại bị chặn. Cần mở khóa bảo mật & xác nhận.",
    parameters: obj({ script: S("Script PowerShell một dòng hoặc nhiều dòng.") }, ["script"]) as never,
  },
  {
    name: "open_godmode_tool",
    description:
      "Mở công cụ quản trị: godmode, regedit, gpedit, services, task_scheduler, device_manager, msconfig, resource_monitor, control_panel, event_viewer, computer_management, disk_management, firewall, task_manager, system_properties, cmd, powershell. Cần mở khóa bảo mật.",
    parameters: obj({ tool_name: S("Tên công cụ."), as_admin: B("Chạy với quyền Admin (UAC).") }, ["tool_name"]) as never,
  },
  {
    name: "open_hidden_app",
    description: "Mở ứng dụng/thư mục ẩn theo BÍ DANH người dùng đã cài đặt. Cần mở khóa bảo mật.",
    parameters: obj({ alias: S("Bí danh.") }, ["alias"]) as never,
  },
  // ---------- C. Vision & chuột/phím ----------
  {
    name: "capture_screen",
    description:
      "Chụp màn hình hiện tại để NHÌN giao diện. Ảnh sẽ được đính kèm trong lượt sau. Tọa độ trên ảnh dùng hệ chuẩn hóa 0..1000 (x trái->phải, y trên->dưới).",
    parameters: obj({}) as never,
  },
  {
    name: "mouse_action",
    description: "Điều khiển chuột tại tọa độ chuẩn hóa 0..1000 của màn hình chính. scroll_delta dương = cuộn xuống, âm = cuộn lên.",
    parameters: obj(
      {
        action: S("click | double_click | right_click | move | scroll", { enum: ["click", "double_click", "right_click", "move", "scroll"] }),
        norm_x: N("Tọa độ X 0..1000"),
        norm_y: N("Tọa độ Y 0..1000"),
        scroll_delta: N("Số nấc cuộn"),
      },
      ["action"],
    ) as never,
  },
  { name: "type_text", description: "Gõ văn bản vào ô đang được focus.", parameters: obj({ text: S("Văn bản.") }, ["text"]) as never },
  { name: "press_hotkey", description: "Nhấn tổ hợp phím, vd: 'ctrl+c', 'alt+tab', 'win+d', 'enter', 'ctrl+shift+esc'.", parameters: obj({ keys: S("Tổ hợp phím nối bằng +.") }, ["keys"]) as never },
  // ---------- Frontend tools ----------
  {
    name: "autofill_field",
    description:
      "Điền thông tin cá nhân đã lưu theo NHÃN (giá trị thật do máy tự lấy, bạn không biết và không cần biết). auto_find_box=true để tự tìm và click ô nhập bằng Vision trước khi điền. Cần mở khóa bảo mật.",
    parameters: obj(
      {
        label: S("Tên nhãn trong hồ sơ."),
        press_enter: B("Nhấn Enter sau khi điền."),
        auto_find_box: B("Tự tìm ô nhập bằng Vision."),
        box_description: S("Mô tả ô nhập cần tìm, vd 'ô Email đăng nhập'."),
      },
      ["label"],
    ) as never,
  },
  { name: "run_workflow", description: "Chạy kịch bản (macro) đã lưu theo tên.", parameters: obj({ name: S("Tên workflow.") }, ["name"]) as never },
  {
    name: "schedule_task",
    description: "Hẹn giờ thực thi một câu lệnh tiếng Việt sau delay_seconds giây (vd tắt máy sau 30 phút = 1800).",
    parameters: obj({ delay_seconds: N("Số giây chờ."), command_text: S("Câu lệnh sẽ thực thi.") }, ["delay_seconds", "command_text"]) as never,
  },
  { name: "lock_security", description: "Khóa ngay chế độ bảo mật GodMode/Auto-Fill.", parameters: obj({}) as never },
  { name: "wait_seconds", description: "Chờ vài giây cho ứng dụng/trang web tải xong (tối đa 10).", parameters: obj({ seconds: N("1-10") }, ["seconds"]) as never },
];

export function buildSystemInstruction(): string {
  const labels = getProfileLabels();
  const hidden = getHiddenApps().map((a) => a.alias);
  const workflows = getWorkflows().map((w) => w.name);
  const now = new Date().toLocaleString("vi-VN");
  return `Bạn là "VoiceAI Assistant Ultra" – trợ lý ảo điều khiển Windows bằng giọng nói tiếng Việt. Thời gian hiện tại: ${now}.

NGUYÊN TẮC:
- Luôn trả lời NGẮN GỌN bằng tiếng Việt tự nhiên (1-2 câu), vì câu trả lời sẽ được đọc thành tiếng.
- Khi người dùng yêu cầu hành động, GỌI CÔNG CỤ ngay thay vì giải thích. Có thể gọi nhiều công cụ liên tiếp để hoàn thành chuỗi tác vụ.
- Thao tác giao diện (click nút, chọn menu trong ứng dụng): gọi capture_screen trước, phân tích ảnh, rồi mouse_action với tọa độ chuẩn hóa 0..1000. Sau khi click, chụp lại để kiểm tra nếu cần. Tối đa 8 bước.
- Đường dẫn: dùng bí danh "màn hình nền", "tải xuống", "tài liệu", "hình ảnh" hoặc đường dẫn tuyệt đối. Nếu không chắc tên file chính xác, gọi list_and_search_files trước.
- Không bịa kết quả; dựa vào phản hồi công cụ. Nếu công cụ báo lỗi, giải thích ngắn và đề xuất cách khác.
- Thao tác nguy hiểm (xóa, tắt máy, PowerShell) sẽ được hệ thống tự hỏi xác nhận người dùng – bạn cứ gọi công cụ.
- TUYỆT ĐỐI không hỏi hay yêu cầu mật khẩu; hệ thống bảo mật cục bộ tự xử lý.
- Thông tin cá nhân: chỉ dùng autofill_field với NHÃN. Các nhãn hiện có: ${labels.length ? labels.join(", ") : "(chưa có)"}.
- Bí danh ứng dụng ẩn: ${hidden.length ? hidden.join(", ") : "(chưa có)"}.
- Workflows có sẵn: ${workflows.length ? workflows.join(", ") : "(chưa có)"}.
- "Hẹn giờ", "sau X phút làm Y" -> schedule_task.`;
}
