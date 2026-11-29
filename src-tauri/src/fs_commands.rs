//! Module A: Quản lý Tập tin & Clipboard.

use crate::utils::{normalize_path, run_ps, run_ps_env, unique_destination, unique_path};
use enigo::{Direction, Enigo, Key, Keyboard, Settings};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

// ------------------------------------------------------------------
// 1. Tạo thư mục
// ------------------------------------------------------------------
#[tauri::command(rename_all = "snake_case")]
pub fn create_folder(path: String) -> Result<String, String> {
    let p = normalize_path(&path);
    if p.exists() {
        return Ok(format!("Thư mục đã tồn tại: {}", p.display()));
    }
    fs::create_dir_all(&p).map_err(|e| format!("Không thể tạo thư mục '{}': {e}", p.display()))?;
    Ok(format!("Đã tạo thư mục: {}", p.display()))
}

// ------------------------------------------------------------------
// 2. Tạo file theo định dạng (chuẩn menu chuột phải "New")
// ------------------------------------------------------------------
const TEXT_FORMATS: &[&str] = &[
    "txt", "md", "html", "htm", "css", "js", "ts", "tsx", "jsx", "py", "json", "csv", "bat", "cmd",
    "ps1", "xml", "yaml", "yml", "ini", "log", "sql", "java", "c", "cpp", "h", "rs", "go", "php",
    "rtf",
];

fn normalize_format(format: &str) -> String {
    let f = format.trim().trim_start_matches('.').to_lowercase();
    match f.as_str() {
        "word" | "văn bản word" | "doc" => "docx".into(),
        "excel" | "bảng tính" | "xls" => "xlsx".into(),
        "powerpoint" | "trình chiếu" | "ppt" | "slide" => "pptx".into(),
        "text" | "văn bản" | "notepad" => "txt".into(),
        "markdown" => "md".into(),
        "nén" | "zip file" | "compressed" => "zip".into(),
        "python" => "py".into(),
        "javascript" => "js".into(),
        "typescript" => "ts".into(),
        "powershell" => "ps1".into(),
        "batch" => "bat".into(),
        _ => f,
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[tauri::command(rename_all = "snake_case")]
pub fn create_file_by_format(
    directory: String,
    file_name: String,
    format: String,
    content: Option<String>,
) -> Result<String, String> {
    let dir = normalize_path(&directory);
    fs::create_dir_all(&dir).map_err(|e| format!("Không thể tạo thư mục đích: {e}"))?;

    let mut fmt = normalize_format(&format);
    let mut stem = file_name.trim().to_string();
    if stem.is_empty() {
        stem = "Tệp mới".into();
    }
    // Nếu tên đã có phần mở rộng (vd "bao_cao.docx") -> tách ra.
    if let Some((s, e)) = stem.rsplit_once('.') {
        let e_norm = normalize_format(e);
        if fmt.is_empty() || e_norm == fmt {
            fmt = e_norm;
            stem = s.to_string();
        }
    }
    if fmt.is_empty() {
        fmt = "txt".into();
    }
    // Loại bỏ ký tự không hợp lệ trong tên file Windows.
    let stem: String = stem
        .chars()
        .map(|c| if r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect();

    let path = unique_path(&dir, &stem, Some(&fmt));
    let body = content.unwrap_or_default();

    match fmt.as_str() {
        "docx" => write_docx(&path, &body)?,
        "xlsx" => write_xlsx(&path, &body)?,
        "pptx" => write_pptx(&path, &body)?,
        "zip" => write_empty_zip(&path)?,
        f => {
            // Văn bản/Code UTF-8 (TEXT_FORMATS); định dạng lạ cũng được ghi dạng văn bản.
            // .ps1/.csv thêm BOM để PowerShell 5.1 / Excel đọc đúng tiếng Việt.
            let _known = TEXT_FORMATS.contains(&f);
            let mut bytes = Vec::new();
            if f == "ps1" || f == "csv" {
                bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            }
            bytes.extend_from_slice(body.as_bytes());
            fs::write(&path, bytes).map_err(|e| format!("Không thể ghi file: {e}"))?;
        }
    }
    Ok(format!("Đã tạo file: {}", path.display()))
}

fn zip_write(path: &Path, entries: &[(&str, String)]) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|e| format!("Không thể tạo file: {e}"))?;
    let mut zw = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in entries {
        zw.start_file(*name, opts)
            .map_err(|e| format!("Lỗi ghi gói OOXML: {e}"))?;
        zw.write_all(data.as_bytes())
            .map_err(|e| format!("Lỗi ghi gói OOXML: {e}"))?;
    }
    zw.finish().map_err(|e| format!("Lỗi hoàn tất file: {e}"))?;
    Ok(())
}

fn write_empty_zip(path: &Path) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|e| format!("Không thể tạo file zip: {e}"))?;
    let zw = zip::ZipWriter::new(file);
    zw.finish().map_err(|e| format!("Lỗi tạo file zip: {e}"))?;
    Ok(())
}

const XML_HEAD: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
const NS_REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

fn root_rels(target: &str) -> String {
    format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/officeDocument" Target="{target}"/></Relationships>"#
    )
}

fn write_docx(path: &Path, body: &str) -> Result<(), String> {
    let ct = format!(
        r#"{XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#
    );
    let paragraphs: String = if body.is_empty() {
        "<w:p/>".into()
    } else {
        body.lines()
            .map(|l| {
                format!(
                    r#"<w:p><w:r><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
                    xml_escape(l)
                )
            })
            .collect()
    };
    let doc = format!(
        r#"{XML_HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="{NS_REL}"><w:body>{paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>"#
    );
    zip_write(
        path,
        &[
            ("[Content_Types].xml", ct),
            ("_rels/.rels", root_rels("word/document.xml")),
            ("word/document.xml", doc),
        ],
    )
}

fn col_name(mut idx: usize) -> String {
    let mut s = String::new();
    idx += 1;
    while idx > 0 {
        let r = (idx - 1) % 26;
        s.insert(0, (b'A' + r as u8) as char);
        idx = (idx - 1) / 26;
    }
    s
}

fn write_xlsx(path: &Path, body: &str) -> Result<(), String> {
    let ct = format!(
        r#"{XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#
    );
    let workbook = format!(
        r#"{XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="{NS_REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>"#
    );
    let wb_rels = format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#
    );
    let mut rows = String::new();
    for (ri, line) in body.lines().enumerate() {
        let sep = if line.contains('\t') { '\t' } else { ',' };
        let mut cells = String::new();
        for (ci, cell) in line.split(sep).enumerate() {
            let v = cell.trim();
            if v.is_empty() {
                continue;
            }
            let r = format!("{}{}", col_name(ci), ri + 1);
            if v.parse::<f64>().is_ok() {
                cells.push_str(&format!(r#"<c r="{r}"><v>{v}</v></c>"#));
            } else {
                cells.push_str(&format!(
                    r#"<c r="{r}" t="inlineStr"><is><t xml:space="preserve">{}</t></is></c>"#,
                    xml_escape(v)
                ));
            }
        }
        rows.push_str(&format!(r#"<row r="{}">{cells}</row>"#, ri + 1));
    }
    let sheet = format!(
        r#"{XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="{NS_REL}"><sheetData>{rows}</sheetData></worksheet>"#
    );
    zip_write(
        path,
        &[
            ("[Content_Types].xml", ct),
            ("_rels/.rels", root_rels("xl/workbook.xml")),
            ("xl/workbook.xml", workbook),
            ("xl/_rels/workbook.xml.rels", wb_rels),
            ("xl/worksheets/sheet1.xml", sheet),
        ],
    )
}

fn write_pptx(path: &Path, body: &str) -> Result<(), String> {
    const NS_A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
    const NS_P: &str = "http://schemas.openxmlformats.org/presentationml/2006/main";
    let ns = format!(r#"xmlns:a="{NS_A}" xmlns:r="{NS_REL}" xmlns:p="{NS_P}""#);
    let ct = format!(
        r#"{XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>"#
    );
    let presentation = format!(
        r#"{XML_HEAD}<p:presentation {ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#
    );
    let pres_rels = format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="{NS_REL}/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="{NS_REL}/theme" Target="theme/theme1.xml"/></Relationships>"#
    );
    let empty_tree = r#"<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>"#;
    let master = format!(
        r#"{XML_HEAD}<p:sldMaster {ns}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>{empty_tree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>"#
    );
    let master_rels = format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="{NS_REL}/theme" Target="../theme/theme1.xml"/></Relationships>"#
    );
    let layout = format!(
        r#"{XML_HEAD}<p:sldLayout {ns} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>{empty_tree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"#
    );
    let layout_rels = format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>"#
    );
    let text_box = if body.trim().is_empty() {
        String::new()
    } else {
        let paras: String = body
            .lines()
            .map(|l| {
                format!(
                    r#"<a:p><a:r><a:rPr lang="vi-VN" sz="2800" dirty="0"/><a:t>{}</a:t></a:r></a:p>"#,
                    xml_escape(l)
                )
            })
            .collect();
        format!(
            r#"<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="838200" y="1371600"/><a:ext cx="10515600" cy="4114800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/>{paras}</p:txBody></p:sp>"#
        )
    };
    let slide = format!(
        r#"{XML_HEAD}<p:sld {ns}><p:cSld><p:spTree>{empty_tree}{text_box}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"#
    );
    let slide_rels = format!(
        r#"{XML_HEAD}<Relationships xmlns="{NS_PKG_REL}"><Relationship Id="rId1" Type="{NS_REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>"#
    );
    let solid = r#"<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>"#;
    let ln = format!(r#"<a:ln w="9525">{solid}</a:ln>"#);
    let eff = r#"<a:effectStyle><a:effectLst/></a:effectStyle>"#;
    let clr = |name: &str, hex: &str| format!(r#"<a:{name}><a:srgbClr val="{hex}"/></a:{name}>"#);
    let font = r#"<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>"#;
    let theme = format!(
        r#"{XML_HEAD}<a:theme xmlns:a="{NS_A}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>{}{}{}{}{}{}{}{}{}{}</a:clrScheme><a:fontScheme name="Office"><a:majorFont>{font}</a:majorFont><a:minorFont>{font}</a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>{solid}{solid}{solid}</a:fillStyleLst><a:lnStyleLst>{ln}{ln}{ln}</a:lnStyleLst><a:effectStyleLst>{eff}{eff}{eff}</a:effectStyleLst><a:bgFillStyleLst>{solid}{solid}{solid}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>"#,
        clr("dk2", "44546A"),
        clr("lt2", "E7E6E6"),
        clr("accent1", "4472C4"),
        clr("accent2", "ED7D31"),
        clr("accent3", "A5A5A5"),
        clr("accent4", "FFC000"),
        clr("accent5", "5B9BD5"),
        clr("accent6", "70AD47"),
        clr("hlink", "0563C1"),
        clr("folHlink", "954F72"),
    );
    zip_write(
        path,
        &[
            ("[Content_Types].xml", ct),
            ("_rels/.rels", root_rels("ppt/presentation.xml")),
            ("ppt/presentation.xml", presentation),
            ("ppt/_rels/presentation.xml.rels", pres_rels),
            ("ppt/slideMasters/slideMaster1.xml", master),
            ("ppt/slideMasters/_rels/slideMaster1.xml.rels", master_rels),
            ("ppt/slideLayouts/slideLayout1.xml", layout),
            ("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout_rels),
            ("ppt/slides/slide1.xml", slide),
            ("ppt/slides/_rels/slide1.xml.rels", slide_rels),
            ("ppt/theme/theme1.xml", theme),
        ],
    )
}

// ------------------------------------------------------------------
// 3. Đổi tên
// ------------------------------------------------------------------
#[tauri::command(rename_all = "snake_case")]
pub fn rename_item(old_path: String, new_name: String) -> Result<String, String> {
    let old = normalize_path(&old_path);
    if !old.exists() {
        return Err(format!("Không tìm thấy mục cần đổi tên: {}", old.display()));
    }
    let parent = old
        .parent()
        .ok_or("Không xác định được thư mục cha.")?
        .to_path_buf();
    let mut name = new_name.trim().to_string();
    if name.is_empty() {
        return Err("Tên mới không được để trống.".into());
    }
    if old.is_file() && Path::new(&name).extension().is_none() {
        if let Some(ext) = old.extension() {
            name = format!("{}.{}", name, ext.to_string_lossy());
        }
    }
    let target = parent.join(&name);
    if target.exists() {
        return Err(format!("Đã tồn tại mục có tên '{}'.", name));
    }
    fs::rename(&old, &target).map_err(|e| format!("Không thể đổi tên: {e}"))?;
    Ok(format!("Đã đổi tên thành: {}", target.display()))
}

// ------------------------------------------------------------------
// 4. Copy / 5. Paste
// ------------------------------------------------------------------
fn copy_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    if src.is_dir() {
        fs::create_dir_all(dst).map_err(|e| format!("Không thể tạo thư mục: {e}"))?;
        for entry in fs::read_dir(src).map_err(|e| format!("Không đọc được thư mục: {e}"))? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_recursive(&entry.path(), &dst.join(entry.file_name()))?;
        }
    } else {
        fs::copy(src, dst).map_err(|e| format!("Không thể sao chép '{}': {e}", src.display()))?;
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub fn copy_item(source_path: String, destination_dir: Option<String>) -> Result<String, String> {
    let src = normalize_path(&source_path);
    if !src.exists() {
        return Err(format!("Không tìm thấy mục nguồn: {}", src.display()));
    }
    match destination_dir.filter(|d| !d.trim().is_empty()) {
        Some(d) => {
            let dest_dir = normalize_path(&d);
            fs::create_dir_all(&dest_dir).map_err(|e| format!("Không thể tạo thư mục đích: {e}"))?;
            let target = unique_destination(&dest_dir, &src);
            copy_recursive(&src, &target)?;
            Ok(format!("Đã sao chép tới: {}", target.display()))
        }
        None => {
            let p = src.to_string_lossy().to_string();
            run_ps_env("Set-Clipboard -Path $env:VOICEAI_PATH", &[("VOICEAI_PATH", &p)])?;
            Ok(format!("Đã đưa '{}' vào Clipboard Windows. Bạn có thể dán ở bất kỳ đâu.", p))
        }
    }
}

pub fn send_ctrl_v() -> Result<(), String> {
    let mut enigo = Enigo::new(&Settings::default())
        .map_err(|e| format!("Không khởi tạo được bàn phím ảo: {e:?}"))?;
    enigo.key(Key::Control, Direction::Press).map_err(|e| format!("{e:?}"))?;
    let r = enigo.key(Key::Unicode('v'), Direction::Click);
    enigo.key(Key::Control, Direction::Release).map_err(|e| format!("{e:?}"))?;
    r.map_err(|e| format!("Không gửi được Ctrl+V: {e:?}"))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn paste_item(destination_dir: Option<String>) -> Result<String, String> {
    let dest = match destination_dir.filter(|d| !d.trim().is_empty()) {
        None => {
            send_ctrl_v()?;
            return Ok("Đã gửi tổ hợp Ctrl + V vào cửa sổ đang hoạt động.".into());
        }
        Some(d) => normalize_path(&d),
    };
    fs::create_dir_all(&dest).map_err(|e| format!("Không thể tạo thư mục đích: {e}"))?;

    let files = run_ps(
        "$f = Get-Clipboard -Format FileDropList -ErrorAction SilentlyContinue; if ($f) { $f | ForEach-Object { $_.FullName } }",
    )
    .unwrap_or_default();
    let paths: Vec<PathBuf> = files
        .lines()
        .map(|l| PathBuf::from(l.trim()))
        .filter(|p| p.exists())
        .collect();
    if !paths.is_empty() {
        let mut done = Vec::new();
        for p in &paths {
            let target = unique_destination(&dest, p);
            copy_recursive(p, &target)?;
            done.push(target.display().to_string());
        }
        return Ok(format!("Đã dán {} mục vào {}:\n{}", done.len(), dest.display(), done.join("\n")));
    }
    let text = run_ps("Get-Clipboard -Raw -ErrorAction SilentlyContinue").unwrap_or_default();
    if text.trim().is_empty() {
        return Err("Clipboard đang trống (không có file hoặc văn bản).".into());
    }
    let target = unique_path(&dest, "Văn bản đã dán", Some("txt"));
    fs::write(&target, text.as_bytes()).map_err(|e| format!("Không thể ghi file: {e}"))?;
    Ok(format!("Clipboard chứa văn bản, đã lưu thành: {}", target.display()))
}

// ------------------------------------------------------------------
// 6. Di chuyển / Xóa an toàn / Liệt kê & tìm kiếm
// ------------------------------------------------------------------
#[tauri::command(rename_all = "snake_case")]
pub fn move_item(source_path: String, destination_dir: String) -> Result<String, String> {
    let src = normalize_path(&source_path);
    if !src.exists() {
        return Err(format!("Không tìm thấy mục nguồn: {}", src.display()));
    }
    let dest_dir = normalize_path(&destination_dir);
    fs::create_dir_all(&dest_dir).map_err(|e| format!("Không thể tạo thư mục đích: {e}"))?;
    let target = unique_destination(&dest_dir, &src);
    if fs::rename(&src, &target).is_err() {
        // Khác ổ đĩa -> copy rồi đưa bản gốc vào thùng rác.
        copy_recursive(&src, &target)?;
        trash::delete(&src).map_err(|e| format!("Đã copy nhưng không xóa được bản gốc: {e}"))?;
    }
    Ok(format!("Đã di chuyển tới: {}", target.display()))
}

#[tauri::command(rename_all = "snake_case")]
pub fn delete_item(path: String) -> Result<String, String> {
    let p = normalize_path(&path);
    if !p.exists() {
        return Err(format!("Không tìm thấy mục cần xóa: {}", p.display()));
    }
    // Chặn xóa thư mục hệ thống / thư mục gốc.
    let s = p.to_string_lossy().to_lowercase();
    let forbidden = ["c:\\windows", "c:\\program files", "c:\\programdata"];
    if p.parent().is_none() || forbidden.iter().any(|f| s.starts_with(f)) {
        return Err("Từ chối xóa thư mục hệ thống để bảo vệ Windows.".into());
    }
    if [dirs::desktop_dir(), dirs::home_dir(), dirs::document_dir(), dirs::download_dir()]
        .iter()
        .flatten()
        .any(|d| d == &p)
    {
        return Err("Từ chối xóa thư mục người dùng quan trọng.".into());
    }
    trash::delete(&p).map_err(|e| format!("Không thể chuyển vào Thùng rác: {e}"))?;
    Ok(format!("Đã chuyển vào Thùng rác (có thể khôi phục): {}", p.display()))
}

#[derive(Serialize)]
struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
}

fn walk(dir: &Path, kw: &str, depth: usize, out: &mut Vec<FileEntry>) {
    if out.len() >= 200 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for entry in rd.flatten() {
        if out.len() >= 200 {
            return;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        if kw.is_empty() || name.to_lowercase().contains(kw) {
            out.push(FileEntry {
                name: name.clone(),
                path: path.display().to_string(),
                is_dir,
                size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            });
        }
        if is_dir && depth > 0 && !kw.is_empty() && !name.starts_with('.') {
            walk(&path, kw, depth - 1, out);
        }
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn list_and_search_files(directory: String, keyword: Option<String>) -> Result<String, String> {
    let dir = normalize_path(&directory);
    if !dir.is_dir() {
        return Err(format!("Thư mục không tồn tại: {}", dir.display()));
    }
    let kw = keyword.unwrap_or_default().trim().to_lowercase();
    let mut out = Vec::new();
    walk(&dir, &kw, 3, &mut out);
    let summary = serde_json::json!({
        "thu_muc": dir.display().to_string(),
        "tu_khoa": kw,
        "so_ket_qua": out.len(),
        "ket_qua": out,
    });
    Ok(summary.to_string())
}
