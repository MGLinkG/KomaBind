use crate::models::{ComicTask, ReadingDirection};

/// 转义 XML 文本中的特殊字符。
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn element(tag: &str, value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    format!("  <{tag}>{}</{tag}>\n", escape(value))
}

/// 生成 ComicInfo.xml 文本。
///
/// 字段（严格 6 项）：Title / Series / Writer(作者) / Volume / PageCount / Manga(阅读方向)。
/// 阅读方向映射：左翻 → Manga=No；右翻(日漫) → Manga=YesAndRightToLeft。
pub fn build_comicinfo(task: &ComicTask) -> String {
    let manga = match task.reading_direction {
        ReadingDirection::LeftToRight => "No",
        ReadingDirection::RightToLeft => "YesAndRightToLeft",
    };

    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n");
    xml.push_str("<ComicInfo xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\">\n");
    xml.push_str(&element("Title", &task.title));
    xml.push_str(&element("Series", &task.series));
    xml.push_str(&element("Writer", &task.author));
    xml.push_str(&element("Volume", &task.volume));
    xml.push_str(&element("PageCount", &task.page_count().to_string()));
    xml.push_str(&element("Manga", manga));
    xml.push_str("</ComicInfo>\n");
    xml
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ComicTask, PageImage};

    fn task(dir: ReadingDirection) -> ComicTask {
        ComicTask {
            id: "t".into(),
            title: "标题".into(),
            author: "作者".into(),
            series: "系列".into(),
            volume: "2".into(),
            reading_direction: dir,
            pages: vec![PageImage {
                path: "1".into(),
                filename: "1.jpg".into(),
                crop: None,
            }],
            source_dir: None,
        }
    }

    #[test]
    fn builds_fields() {
        let xml = build_comicinfo(&task(ReadingDirection::LeftToRight));
        assert!(xml.contains("<Title>标题</Title>"));
        assert!(xml.contains("<Writer>作者</Writer>"));
        assert!(xml.contains("<Manga>No</Manga>"));
        assert!(xml.contains("<PageCount>1</PageCount>"));
    }

    #[test]
    fn rtl_maps_to_manga() {
        let xml = build_comicinfo(&task(ReadingDirection::RightToLeft));
        assert!(xml.contains("<Manga>YesAndRightToLeft</Manga>"));
    }

    #[test]
    fn escapes_special_chars() {
        let mut t = task(ReadingDirection::LeftToRight);
        t.title = "A&B<测试>".into();
        let xml = build_comicinfo(&t);
        assert!(xml.contains("A&amp;B&lt;测试&gt;"));
    }
}
