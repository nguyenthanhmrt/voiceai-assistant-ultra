// Ngăn cửa sổ console xuất hiện thêm ở bản release trên Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    voiceai_lib::run()
}
