use serde::{Deserialize, Serialize};

/// 阅读方向。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
pub enum ReadingDirection {
    /// 从左往右（欧美/国漫常见）。
    #[default]
    LeftToRight,
    /// 从右往左（日漫）。
    RightToLeft,
}

/// 非破坏性裁剪区域：以原图（按 EXIF 方向摆正后）宽高的 0–1 相对比例表示。
/// 相对比例让同一裁剪框可套用到不同分辨率的页面（批量去白边）。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CropRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// 一页漫画图片。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageImage {
    /// 磁盘绝对路径。
    pub path: String,
    /// 原始文件名（含扩展名），用于不重命名时保留。
    pub filename: String,
    /// 非破坏性裁剪区域（不写回原图；缩略图 / 预览 / 导出时生效）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crop: Option<CropRect>,
}

/// 一本漫画 = 一个打包任务。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicTask {
    pub id: String,
    /// 书名，同时作为输出文件名。
    pub title: String,
    pub author: String,
    pub series: String,
    pub volume: String,
    pub reading_direction: ReadingDirection,
    /// 已按页序排好的图片列表，导出顺序 = 列表顺序。
    pub pages: Vec<PageImage>,
    /// 来源目录（目录扫描入口时记录）。
    pub source_dir: Option<String>,
}

impl ComicTask {
    pub fn page_count(&self) -> usize {
        self.pages.len()
    }
}

/// 打包选项（两个关键开关）。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackOptions {
    /// 补零重命名：001、002…，避免字典序把第 10 页排到第 2 页前。
    pub pad_zeroes: bool,
    /// 写入 ComicInfo.xml（书名/作者/卷号/页数/阅读方向）。
    pub write_comicinfo: bool,
}

impl Default for PackOptions {
    fn default() -> Self {
        PackOptions {
            pad_zeroes: true,
            write_comicinfo: true,
        }
    }
}

/// 单个任务的打包结果。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackResult {
    pub task_id: String,
    pub title: String,
    pub output_path: String,
    pub page_count: usize,
}
