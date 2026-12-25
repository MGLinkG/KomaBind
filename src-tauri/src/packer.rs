use crate::comicinfo::build_comicinfo;
use crate::crop;
use crate::models::{ComicTask, PackOptions, PackResult};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// 清洗 ZIP 条目名：去掉可能混入的路径分隔符与首尾点，避免写出含目录或相对路径的条目。
fn safe_entry_name(original: &str) -> String {
    let base = original
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(original)
        .trim()
        .trim_matches('.');
    if base.is_empty() {
        "page".to_string()
    } else {
        base.to_string()
    }
}

/// 计算某页在 ZIP 内的文件名。
///
/// - 补零：`001.jpg`、`002.jpg`…（固定 3 位，超过 999 页自然扩展）。
/// - 不补零：保留原文件名；重名（忽略大小写）时追加 `_2`、`_3` 后缀避免冲突。
fn zip_page_name(
    index: usize,
    original: &str,
    pad_zeroes: bool,
    used: &mut HashSet<String>,
) -> String {
    let original = safe_entry_name(original);
    let p = Path::new(&original);
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let mut name = if pad_zeroes {
        if ext.is_empty() {
            format!("{:03}", index + 1)
        } else {
            format!("{:03}.{ext}", index + 1)
        }
    } else {
        original.clone()
    };

    // 重名去重（不补零时不同目录可能带同名文件；忽略大小写兼容 Windows/macOS 文件系统）。
    if used.contains(&name.to_ascii_lowercase()) {
        let stem = Path::new(&name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| name.clone());
        let mut n = 2;
        loop {
            let candidate = if ext.is_empty() {
                format!("{stem}_{n}")
            } else {
                format!("{stem}_{n}.{ext}")
            };
            if !used.contains(&candidate.to_ascii_lowercase()) {
                name = candidate;
                break;
            }
            n += 1;
        }
    }

    used.insert(name.to_ascii_lowercase());
    name
}

/// Windows 保留设备名（CON / PRN / AUX / NUL / COM1-9 / LPT1-9，含带扩展名形式）。
pub(crate) fn is_windows_reserved(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or(name)
        .trim()
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    let bytes = stem.as_bytes();
    (stem.starts_with("COM") || stem.starts_with("LPT"))
        && bytes.len() == 4
        && matches!(bytes[3], b'1'..=b'9')
}

/// 把书名清洗成跨平台合法的文件名（去路径分隔符/非法字符/控制字符、尾部点与空格、Windows 保留名）。
pub fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches([' ', '.']);
    if trimmed.is_empty() {
        return "未命名".to_string();
    }
    if is_windows_reserved(trimmed) {
        return format!("_{trimmed}");
    }
    trimmed.to_string()
}

/// 生成与目标文件同目录的临时文件路径（隐藏文件，带进程号与纳秒避免并发冲突）。
fn temp_output_path(output_path: &Path) -> PathBuf {
    let parent = output_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let name = output_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("output.cbz");
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    parent.join(format!(".{name}.{}-{nanos}-{n}.tmp", std::process::id()))
}

/// 将任务内容写入已打开的 ZIP 文件（STORE 流式写入，不二次压缩，不把整本读进内存）。
fn write_archive(task: &ComicTask, options: PackOptions, file: File) -> Result<(), String> {
    let mut zip = ZipWriter::new(file);
    let file_options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

    let mut used: HashSet<String> = HashSet::new();
    if options.write_comicinfo {
        // 预先占用 ComicInfo.xml 名称，避免不补零时图片同名造成 ZIP 重复条目。
        used.insert("comicinfo.xml".to_string());
    }

    for (i, page) in task.pages.iter().enumerate() {
        let name = zip_page_name(i, &page.filename, options.pad_zeroes, &mut used);
        zip.start_file(&name, file_options)
            .map_err(|e| format!("写入 {name} 失败：{e}"))?;
        if let Some(crop) = page.crop.as_ref() {
            // 非破坏性裁剪页：读取原图 → 摆正 → 裁剪 → 按原格式重新编码后写入
            let bytes = crop::encode_cropped_page(Path::new(&page.path), crop)
                .map_err(|e| format!("裁剪 {name} 失败：{e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("写入 {name} 失败：{e}"))?;
        } else {
            let mut src =
                File::open(&page.path).map_err(|e| format!("打开图片失败 {}：{e}", page.path))?;
            std::io::copy(&mut src, &mut zip).map_err(|e| format!("复制图片失败：{e}"))?;
        }
    }

    if options.write_comicinfo {
        let xml = build_comicinfo(task);
        zip.start_file("ComicInfo.xml", file_options)
            .map_err(|e| format!("写入 ComicInfo.xml 失败：{e}"))?;
        zip.write_all(xml.as_bytes()).map_err(|e| e.to_string())?;
    }

    zip.finish().map_err(|e| format!("完成 ZIP 失败：{e}"))?;
    Ok(())
}

/// 打包单本为 CBZ（STORE 流式写入，不二次压缩，不把整本读进内存）。
///
/// 先写入同目录临时文件，全部成功后再原子替换到目标路径，
/// 避免中途失败留下损坏的 `.cbz` 或覆盖已有文件。
pub fn pack_task(
    task: &ComicTask,
    options: PackOptions,
    output_path: &Path,
) -> Result<PackResult, String> {
    if task.pages.is_empty() {
        return Err(format!("「{}」没有图片，无法打包", task.title));
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("创建输出目录失败 {}：{e}", parent.display()))?;
    }

    let tmp_path = temp_output_path(output_path);
    let file = File::create(&tmp_path)
        .map_err(|e| format!("创建临时输出文件失败 {}：{e}", tmp_path.display()))?;
    let result = write_archive(task, options, file).and_then(|_| {
        fs::rename(&tmp_path, output_path)
            .map_err(|e| format!("保存输出文件失败 {}：{e}", output_path.display()))
    });
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp_path);
        return Err(e);
    }

    Ok(PackResult {
        task_id: task.id.clone(),
        title: task.title.clone(),
        output_path: output_path.to_string_lossy().to_string(),
        page_count: task.pages.len(),
    })
}

/// 批量打包：每本输出为 `输出目录/书名.cbz`；同批次同名（忽略大小写）自动追加 `_2`、`_3`…
/// `avoid_existing` 为 true 时还会避开输出目录中已存在的同名文件（同样追加 `_2`、`_3`…），
/// 用于分话导出不带书名前缀时避免覆盖已有 CBZ；为 false 时保持原有覆盖行为。
pub fn pack_batch(
    tasks: &[ComicTask],
    options: PackOptions,
    output_dir: &Path,
    avoid_existing: bool,
) -> Result<Vec<PackResult>, String> {
    fs::create_dir_all(output_dir).map_err(|e| format!("创建输出目录失败：{e}"))?;
    let mut used: HashSet<String> = HashSet::new();
    // 预先收集目录已有文件名（小写），与同批去重共用一套忽略大小写的占用集合
    if avoid_existing {
        let entries = fs::read_dir(output_dir).map_err(|e| format!("读取输出目录失败：{e}"))?;
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                used.insert(name.to_ascii_lowercase());
            }
        }
    }
    let mut results = Vec::with_capacity(tasks.len());
    for task in tasks {
        let stem = sanitize_filename(&task.title);
        let mut filename = format!("{stem}.cbz");
        let mut n = 2;
        while used.contains(&filename.to_ascii_lowercase()) {
            filename = format!("{stem}_{n}.cbz");
            n += 1;
        }
        used.insert(filename.to_ascii_lowercase());
        results.push(pack_task(task, options, &output_dir.join(filename))?);
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ComicTask, PageImage, ReadingDirection};
    use std::io::Read;

    fn tmpdir(tag: &str) -> PathBuf {
        let mut d = std::env::temp_dir();
        d.push(format!("komabind-test-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn zip_name_padding_and_dedup() {
        let mut used = HashSet::new();
        assert_eq!(zip_page_name(0, "a.jpg", true, &mut used), "001.jpg");
        assert_eq!(zip_page_name(9, "b.png", true, &mut used), "010.png");
        assert_eq!(zip_page_name(0, "page1.jpg", false, &mut used), "page1.jpg");
        // 重名去重
        assert_eq!(
            zip_page_name(1, "page1.jpg", false, &mut used),
            "page1_2.jpg"
        );
    }

    #[test]
    fn sanitize_works() {
        assert_eq!(sanitize_filename("a/b:c"), "a_b_c");
        assert_eq!(sanitize_filename("   "), "未命名");
    }

    #[test]
    fn sanitize_windows_edges() {
        // Windows 保留设备名加前缀（含带扩展名形式）
        assert_eq!(sanitize_filename("CON"), "_CON");
        assert_eq!(sanitize_filename("nul.txt"), "_nul.txt");
        assert_eq!(sanitize_filename("COM1"), "_COM1");
        assert_eq!(sanitize_filename("LPT9.log"), "_LPT9.log");
        assert_eq!(sanitize_filename("COM10"), "COM10");
        // 控制字符、尾部点/空格被清理
        assert_eq!(sanitize_filename("a\u{0001}b"), "a_b");
        assert_eq!(sanitize_filename("  title. . "), "title");
        assert_eq!(sanitize_filename("..."), "未命名");
    }

    #[test]
    fn zip_entry_names_are_sanitized() {
        let mut used = HashSet::new();
        // 路径分隔符不会进入 ZIP 条目名
        assert_eq!(
            zip_page_name(0, "../evil.jpg", false, &mut used),
            "evil.jpg"
        );
        assert_eq!(zip_page_name(1, "a/b.png", false, &mut used), "b.png");
        // 忽略大小写的重名也会去重
        assert_eq!(zip_page_name(2, "PAGE.JPG", false, &mut used), "PAGE.JPG");
        assert_eq!(zip_page_name(3, "page.jpg", false, &mut used), "page_2.jpg");
    }

    #[test]
    fn pack_end_to_end() {
        let dir = tmpdir("e2e");
        let mut pages = vec![];
        for name in ["1.jpg", "2.jpg", "10.jpg"] {
            let p = dir.join(name);
            fs::write(&p, b"fake-image-bytes").unwrap();
            pages.push(PageImage {
                path: p.to_string_lossy().to_string(),
                filename: name.to_string(),
                crop: None,
            });
        }
        let task = ComicTask {
            id: "t1".into(),
            title: "海贼王".into(),
            author: "尾田".into(),
            series: "OnePiece".into(),
            volume: "1".into(),
            reading_direction: ReadingDirection::RightToLeft,
            pages,
            source_dir: None,
        };
        let out = dir.join("out.cbz");
        let opts = PackOptions {
            pad_zeroes: true,
            write_comicinfo: true,
        };
        let res = pack_task(&task, opts, &out).unwrap();
        assert_eq!(res.page_count, 3);

        let f = File::open(&out).unwrap();
        let mut zip = zip::ZipArchive::new(f).unwrap();
        // 3 图 + 1 ComicInfo
        assert_eq!(zip.len(), 4);
        let mut names: Vec<String> = Vec::new();
        for i in 0..zip.len() {
            names.push(zip.by_index(i).unwrap().name().unwrap().into_owned());
        }
        assert!(names.contains(&"001.jpg".to_string()));
        assert!(names.contains(&"002.jpg".to_string()));
        assert!(names.contains(&"003.jpg".to_string()));

        let mut xml = String::new();
        zip.by_name("ComicInfo.xml")
            .unwrap()
            .read_to_string(&mut xml)
            .unwrap();
        assert!(xml.contains("<Title>海贼王</Title>"));
        assert!(xml.contains("<Manga>YesAndRightToLeft</Manga>"));
        assert!(xml.contains("<PageCount>3</PageCount>"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pack_task_failure_keeps_existing_file_and_cleans_tmp() {
        let dir = tmpdir("atomic");
        let good = dir.join("ok.jpg");
        fs::write(&good, b"x").unwrap();
        let task = ComicTask {
            id: "t1".into(),
            title: "测试".into(),
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: vec![
                PageImage {
                    path: good.to_string_lossy().to_string(),
                    filename: "ok.jpg".into(),
                    crop: None,
                },
                PageImage {
                    path: dir.join("missing.jpg").to_string_lossy().to_string(),
                    filename: "missing.jpg".into(),
                    crop: None,
                },
            ],
            source_dir: None,
        };
        let out = dir.join("book.cbz");
        fs::write(&out, b"OLD-CONTENT").unwrap();

        // 中途失败：不覆盖已有文件，且不残留临时文件
        assert!(pack_task(&task, PackOptions::default(), &out).is_err());
        assert_eq!(fs::read(&out).unwrap(), b"OLD-CONTENT");
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "残留临时文件: {:?}", leftovers);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pack_applies_non_destructive_crop_without_touching_source() {
        use crate::models::CropRect;
        let dir = tmpdir("crop-pack");
        let src = dir.join("1.png");
        let original = image::RgbImage::from_pixel(200, 100, image::Rgb([200, 30, 40]));
        original.save(&src).unwrap();
        let before = fs::read(&src).unwrap();
        let page = PageImage {
            path: src.to_string_lossy().to_string(),
            filename: "1.png".into(),
            crop: Some(CropRect {
                x: 0.25,
                y: 0.25,
                width: 0.5,
                height: 0.5,
            }),
        };
        let task = ComicTask {
            id: "t".into(),
            title: "裁剪测试".into(),
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: vec![page],
            source_dir: None,
        };
        let out = dir.join("crop.cbz");
        pack_task(
            &task,
            PackOptions {
                pad_zeroes: true,
                write_comicinfo: false,
            },
            &out,
        )
        .unwrap();

        // 原图字节完全未改动
        assert_eq!(fs::read(&src).unwrap(), before);

        let f = File::open(&out).unwrap();
        let mut zip = zip::ZipArchive::new(f).unwrap();
        let mut entry = zip.by_name("001.png").unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        let decoded = image::load_from_memory(&bytes).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (100, 50));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pack_batch_dedups_same_title() {
        let dir = tmpdir("batch");
        let img = dir.join("1.jpg");
        fs::write(&img, b"x").unwrap();
        let page = PageImage {
            path: img.to_string_lossy().to_string(),
            filename: "1.jpg".into(),
            crop: None,
        };
        let make_task = |id: &str| ComicTask {
            id: id.into(),
            title: "未命名".into(),
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: vec![page.clone()],
            source_dir: None,
        };

        let out_dir = dir.join("out");
        let results = pack_batch(
            &[make_task("a"), make_task("b")],
            PackOptions::default(),
            &out_dir,
            false,
        )
        .unwrap();
        let names: Vec<String> = results
            .iter()
            .map(|r| {
                Path::new(&r.output_path)
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .to_string()
            })
            .collect();
        assert_eq!(names, vec!["未命名.cbz", "未命名_2.cbz"]);
        assert!(out_dir.join("未命名.cbz").exists());
        assert!(out_dir.join("未命名_2.cbz").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pack_batch_avoids_existing_files_when_enabled() {
        let dir = tmpdir("batch-avoid");
        let img = dir.join("1.jpg");
        fs::write(&img, b"x").unwrap();
        let page = PageImage {
            path: img.to_string_lossy().to_string(),
            filename: "1.jpg".into(),
            crop: None,
        };
        let make_task = |id: &str| ComicTask {
            id: id.into(),
            title: "第一话".into(),
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: vec![page.clone()],
            source_dir: None,
        };

        let out_dir = dir.join("out");
        fs::create_dir_all(&out_dir).unwrap();
        // 已有同名（含大小写不同）与 _2 文件：开启避让后应从 _3 开始，且原文件内容不被覆盖
        fs::write(out_dir.join("第一话.cbz"), b"keep-1").unwrap();
        fs::write(out_dir.join("第一话_2.CBZ"), b"keep-2").unwrap();

        let results = pack_batch(
            &[make_task("a"), make_task("b")],
            PackOptions::default(),
            &out_dir,
            true,
        )
        .unwrap();
        let names: Vec<String> = results
            .iter()
            .map(|r| {
                Path::new(&r.output_path)
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .to_string()
            })
            .collect();
        assert_eq!(names, vec!["第一话_3.cbz", "第一话_4.cbz"]);
        assert_eq!(fs::read(out_dir.join("第一话.cbz")).unwrap(), b"keep-1");
        assert_eq!(fs::read(out_dir.join("第一话_2.CBZ")).unwrap(), b"keep-2");

        let _ = fs::remove_dir_all(&dir);
    }
}
