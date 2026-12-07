//! 标签编码修复。
//!
//! 老曲库里的 ID3 标签常把 GBK/GB18030 的字节写进声明为 Latin-1 的帧，lofty 按声明读出来
//! 就是满屏乱码。这里把这种文本还原成字节，再按 UTF-8 / GB18030 重新解码。

/// 只有解码出这些字符才说明还原成功：乱码本身全在 U+00FF 以内，不可能含有它们。
fn is_cjk(c: char) -> bool {
    matches!(c as u32,
        0x3040..=0x30FF |   // 假名
        0x3400..=0x4DBF |   // 扩展 A
        0x4E00..=0x9FFF |   // 基本区
        0xAC00..=0xD7AF |   // 谚文
        0xF900..=0xFAFF)    // 兼容汉字
}

/// 把被按 Latin-1 读入的乱码还原成真实编码的文本；不是乱码时返回 `None`。
///
/// UTF-8 先试：GBK 字节极少恰好是合法 UTF-8，而真 UTF-8 标签必须先命中，否则会被
/// GB18030 解成另一串汉字。
pub fn repair_text(text: &str) -> Option<String> {
    if text.is_ascii() || !text.chars().all(|c| (c as u32) <= 0xFF) {
        return None;
    }
    let bytes: Vec<u8> = text.chars().map(|c| c as u8).collect();
    for encoding in [encoding_rs::UTF_8, encoding_rs::GB18030] {
        let (decoded, _, had_errors) = encoding.decode(&bytes);
        if !had_errors && decoded.chars().any(is_cjk) {
            return Some(decoded.into_owned());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gbk_and_utf8_mojibake_are_repaired() {
        let (gbk, _, _) = encoding_rs::GBK.encode("窗外的麻雀");
        let latin1: String = gbk.iter().map(|b| *b as char).collect();
        assert_eq!(repair_text(&latin1).as_deref(), Some("窗外的麻雀"));

        let utf8: String = "夜明け".as_bytes().iter().map(|b| *b as char).collect();
        assert_eq!(repair_text(&utf8).as_deref(), Some("夜明け"));
    }

    #[test]
    fn readable_text_is_left_alone() {
        assert_eq!(repair_text("Close To Me"), None);
        assert_eq!(repair_text("窗外的麻雀"), None);
        assert_eq!(repair_text("Café"), None);
    }
}
