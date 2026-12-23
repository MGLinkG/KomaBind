//! 非破坏性裁剪：读取时按 EXIF 方向摆正 → 按相对区域裁剪 → 按原格式重新编码。
//!
//! 不写回磁盘原图：裁剪区域随 PageImage.crop 保存，缩略图与打包导出时按需应用。

use crate::models::CropRect;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;
use std::path::Path;

/// 裁剪后最小边长（像素）；原图本身更小时以原图边长为上限。
pub const MIN_CROP_PX: u32 = 32;
/// JPEG 重编码质量。
pub const CROP_JPEG_QUALITY: u8 = 92;

/// 校验归一化裁剪区域：坐标有限、在 0–1 内、宽高为正且不越界。
pub fn validate_crop(crop: &CropRect) -> Result<(), String> {
    let vals = [crop.x, crop.y, crop.width, crop.height];
    if vals.iter().any(|v| !v.is_finite()) {
        return Err("裁剪区域参数无效".to_string());
    }
    if crop.x < -1e-6 || crop.y < -1e-6 || crop.width <= 0.0 || crop.height <= 0.0 {
        return Err("裁剪区域必须位于图片范围内".to_string());
    }
    if crop.x + crop.width > 1.0 + 1e-6 || crop.y + crop.height > 1.0 + 1e-6 {
        return Err("裁剪区域不能超出图片边界".to_string());
    }
    Ok(())
}

/// 归一化区域 → 原图像素矩形 `(x, y, w, h)`；夹紧到边界并校验最小尺寸。
pub fn pixel_rect(crop: &CropRect, img_w: u32, img_h: u32) -> Result<(u32, u32, u32, u32), String> {
    validate_crop(crop)?;
    if img_w == 0 || img_h == 0 {
        return Err("图片尺寸无效".to_string());
    }
    let w_f = img_w as f64;
    let h_f = img_h as f64;
    let x = (crop.x * w_f).floor().clamp(0.0, w_f - 1.0) as u32;
    let y = (crop.y * h_f).floor().clamp(0.0, h_f - 1.0) as u32;
    let max_w = img_w - x;
    let max_h = img_h - y;
    let w = (crop.width * w_f).round().clamp(1.0, max_w as f64) as u32;
    let h = (crop.height * h_f).round().clamp(1.0, max_h as f64) as u32;

    // 最小尺寸不得小于 MIN_CROP_PX（原图本身更小时以原图为限）；过小直接拒绝，不做静默放大。
    let min_w = MIN_CROP_PX.min(img_w);
    let min_h = MIN_CROP_PX.min(img_h);
    if w < min_w || h < min_h {
        return Err(format!(
            "裁剪区域过小（至少 {MIN_CROP_PX}×{MIN_CROP_PX} 像素）"
        ));
    }
    Ok((x, y, w, h))
}

/// 解码并按 EXIF 方向摆正（浏览器 <img> 自动摆正，后端裁剪须用同一坐标系）。
pub fn decode_oriented(path: &Path) -> Result<DynamicImage, String> {
    let reader = ImageReader::open(path)
        .map_err(|e| format!("打开图片失败：{e}"))?
        .with_guessed_format()
        .map_err(|e| format!("识别图片格式失败：{e}"))?;
    let mut decoder = reader
        .into_decoder()
        .map_err(|e| format!("读取图片信息失败：{e}"))?;
    let orientation = decoder
        .orientation()
        .unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| format!("解码图片失败：{e}"))?;
    img.apply_orientation(orientation);
    Ok(img)
}

/// 按归一化区域裁剪已摆正的图片。
pub fn crop_dynamic(img: &DynamicImage, crop: &CropRect) -> Result<DynamicImage, String> {
    let (img_w, img_h) = (img.width(), img.height());
    let (x, y, w, h) = pixel_rect(crop, img_w, img_h)?;
    Ok(img.crop_imm(x, y, w, h))
}

/// 是否为 GIF（动图裁剪会丢帧，暂不支持）。
pub fn is_gif_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("gif"))
        .unwrap_or(false)
}

/// 按扩展名对应的容器编码为字节；不支持的类型返回错误。
pub fn encode_by_ext(img: &DynamicImage, ext: &str) -> Result<Vec<u8>, String> {
    let mut buf: Vec<u8> = Vec::new();
    match ext.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => {
            let rgb = img.to_rgb8();
            let mut encoder = JpegEncoder::new_with_quality(&mut buf, CROP_JPEG_QUALITY);
            encoder
                .encode_image(&rgb)
                .map_err(|e| format!("编码 JPEG 失败：{e}"))?;
        }
        "png" => {
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
                .map_err(|e| format!("编码 PNG 失败：{e}"))?;
        }
        "webp" => {
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::WebP)
                .map_err(|e| format!("编码 WebP 失败：{e}"))?;
        }
        "bmp" => {
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Bmp)
                .map_err(|e| format!("编码 BMP 失败：{e}"))?;
        }
        other => return Err(format!("该图片格式暂不支持裁剪：{other}")),
    }
    Ok(buf)
}

/// 读取原图、摆正、裁剪并按原扩展名重新编码（供打包写入 ZIP 使用）。
pub fn encode_cropped_page(path: &Path, crop: &CropRect) -> Result<Vec<u8>, String> {
    if is_gif_path(path) {
        return Err("GIF 动图暂不支持裁剪".to_string());
    }
    let img = decode_oriented(path)?;
    let cropped = crop_dynamic(&img, crop)?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("jpg");
    encode_by_ext(&cropped, ext)
}

/// 生成裁剪后的缩略图源图：摆正 → 裁剪 → 长边不超过 max_edge（不放大）。
pub fn oriented_cropped_for_thumb(
    path: &Path,
    crop: Option<&CropRect>,
    max_edge: u32,
) -> Result<DynamicImage, String> {
    let img = decode_oriented(path)?;
    let img = match crop {
        Some(c) => crop_dynamic(&img, c)?,
        None => img,
    };
    if img.width().max(img.height()) > max_edge {
        Ok(img.resize(max_edge, max_edge, FilterType::Triangle))
    } else {
        Ok(img)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::GenericImageView;
    use std::fs;
    use std::path::PathBuf;

    fn tmpdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("koma-crop-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    const HALF: CropRect = CropRect {
        x: 0.25,
        y: 0.25,
        width: 0.5,
        height: 0.5,
    };

    #[test]
    fn validate_rejects_bad_rects() {
        assert!(validate_crop(&HALF).is_ok());
        for bad in [
            CropRect {
                x: -0.1,
                y: 0.0,
                width: 0.5,
                height: 0.5,
            },
            CropRect {
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.5,
            },
            CropRect {
                x: 0.6,
                y: 0.0,
                width: 0.5,
                height: 0.5,
            },
            CropRect {
                x: 0.0,
                y: 0.8,
                width: 0.5,
                height: 0.5,
            },
            CropRect {
                x: f64::NAN,
                y: 0.0,
                width: 0.5,
                height: 0.5,
            },
        ] {
            assert!(validate_crop(&bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn pixel_rect_maps_normalized_to_pixels() {
        assert_eq!(pixel_rect(&HALF, 400, 200).unwrap(), (100, 50, 200, 100));
        // 贴边与最小尺寸
        let full = CropRect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        };
        assert_eq!(pixel_rect(&full, 30, 20).unwrap(), (0, 0, 30, 20));
        let tiny = CropRect {
            x: 0.0,
            y: 0.0,
            width: 0.01,
            height: 0.01,
        };
        assert!(pixel_rect(&tiny, 1000, 1000).is_err());
    }

    #[test]
    fn crops_and_reencodes_each_format() {
        let dir = tmpdir("encode");
        let src = image::RgbImage::from_fn(200, 100, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, 128])
        });
        for (name, ext) in [
            ("a.jpg", "jpg"),
            ("b.png", "png"),
            ("c.webp", "webp"),
            ("d.bmp", "bmp"),
        ] {
            let p = dir.join(name);
            src.save(&p).unwrap();
            let img = decode_oriented(&p).unwrap();
            assert_eq!(img.dimensions(), (200, 100));
            let cropped = crop_dynamic(&img, &HALF).unwrap();
            assert_eq!(cropped.dimensions(), (100, 50));
            let bytes = encode_cropped_page(&p, &HALF).unwrap();
            assert!(!bytes.is_empty(), "{ext} 编码结果为空");
            let back = image::load_from_memory(&bytes).unwrap();
            assert_eq!(back.dimensions(), (100, 50), "{ext} 编码后尺寸不对");
        }
        // GIF 拒绝
        let gif = dir.join("x.gif");
        src.save_with_format(&gif, ImageFormat::Gif).unwrap();
        assert!(encode_cropped_page(&gif, &HALF).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn thumbnail_source_applies_crop_and_limit() {
        let dir = tmpdir("thumb");
        let p = dir.join("big.png");
        image::RgbImage::from_pixel(1024, 512, image::Rgb([10, 20, 30]))
            .save(&p)
            .unwrap();
        let plain = oriented_cropped_for_thumb(&p, None, 512).unwrap();
        assert_eq!(plain.dimensions(), (512, 256));
        let quarter = CropRect {
            x: 0.25,
            y: 0.25,
            width: 0.25,
            height: 0.25,
        };
        let cropped = oriented_cropped_for_thumb(&p, Some(&quarter), 512).unwrap();
        assert_eq!(cropped.dimensions(), (256, 128));
        let _ = fs::remove_dir_all(&dir);
    }
}
