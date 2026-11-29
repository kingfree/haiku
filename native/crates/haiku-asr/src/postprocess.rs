//! Karaoke post-processing: CJK/English word grouping, line splitting, short-line merging,
//! RMS energy tail-word duration estimation, and Enhanced LRC serialization.

use haiku_lyrics::{LyricLine, Word};

const PUNCTUATION: &[char] = &['，', '。', '？', '！', '、', '；', ',', '.', '?', '!', ';'];
const LINE_BREAK_GAP_SECS: f64 = 1.25;
const MIN_WORD_DUR_SECS: f64 = 0.08;
const MAX_MID_WORD_DUR_SECS: f64 = 1.05;
const MIN_TAIL_WORD_DUR_SECS: f64 = 0.18;
const MAX_TAIL_WORD_DUR_SECS: f64 = 2.0;

#[derive(Debug)]
struct GroupedToken {
    start: f64,
    text: String,
    is_punct: bool,
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x3040..=0x30FF   // Hiragana & Katakana
        | 0x3400..=0x4DBF // CJK Ext A
        | 0x4E00..=0x9FFF // CJK Unified
        | 0xAC00..=0xD7AF // Hangul Syllables
        | 0xF900..=0xFAFF // CJK Compatibility
    )
}

fn is_punct_token(s: &str) -> bool {
    let trimmed = s.trim();
    !trimmed.is_empty() && trimmed.chars().all(|c| PUNCTUATION.contains(&c))
}

/// Group raw SenseVoice SentencePiece tokens into karaoke-ready display units:
/// - Special tags (`<|...|>`), empty strings are skipped.
/// - CJK characters remain single characters.
/// - Latin/alphanumeric subwords without a leading space/`▁` merge into their preceding word.
fn group_tokens(seg_start: f64, tokens: &[String], timestamps: &[f32]) -> Vec<GroupedToken> {
    let mut grouped: Vec<GroupedToken> = Vec::new();
    let count = tokens.len().min(timestamps.len());

    for i in 0..count {
        let raw = &tokens[i];
        if raw.is_empty() || raw.starts_with("<|") {
            continue;
        }
        let ts = seg_start + (timestamps[i] as f64).max(0.0);
        let starts_new_sp = raw.starts_with('\u{2581}') || raw.starts_with(' ');
        let clean = raw.replace('\u{2581}', " ");
        let trimmed = clean.trim();
        if trimmed.is_empty() {
            continue;
        }

        if is_punct_token(trimmed) {
            grouped.push(GroupedToken {
                start: ts,
                text: trimmed.to_string(),
                is_punct: true,
            });
            continue;
        }

        let first_char = trimmed.chars().next().unwrap();
        let cjk = is_cjk(first_char);

        if cjk {
            // Split multi-char CJK token evenly across its characters if ever emitted as a pair.
            let chars: Vec<char> = trimmed.chars().collect();
            for (idx, ch) in chars.iter().enumerate() {
                grouped.push(GroupedToken {
                    start: ts + idx as f64 * 0.04,
                    text: ch.to_string(),
                    is_punct: false,
                });
            }
        } else {
            let can_merge = !starts_new_sp
                && grouped
                    .last()
                    .is_some_and(|prev| {
                        !prev.is_punct
                            && !prev.text.chars().last().is_some_and(is_cjk)
                            && (ts - prev.start) < 0.8
                    });
            if can_merge {
                if let Some(prev) = grouped.last_mut() {
                    prev.text.push_str(trimmed);
                }
            } else {
                // Insert a leading space if preceded by another non-CJK word on the same line.
                let needs_leading_space = grouped
                    .last()
                    .is_some_and(|prev| !prev.is_punct && !prev.text.chars().last().is_some_and(is_cjk));
                let text = if needs_leading_space {
                    format!(" {trimmed}")
                } else {
                    trimmed.to_string()
                };
                grouped.push(GroupedToken {
                    start: ts,
                    text,
                    is_punct: false,
                });
            }
        }
    }
    grouped
}

/// Estimate how long the final syllable of a line sustains by scanning 20 ms RMS frames
/// forward from `word_rel_start` inside the separated 16 kHz mono vocal segment.
fn estimate_tail_duration(vocal_16k: &[f32], word_rel_start: f64) -> f64 {
    if vocal_16k.is_empty() {
        return 0.42;
    }
    const SR: f64 = 16_000.0;
    const FRAME_LEN: usize = 320; // 20 ms at 16 kHz
    let start_idx = ((word_rel_start.max(0.0) * SR) as usize).min(vocal_16k.len());
    let max_end = (start_idx + (MAX_TAIL_WORD_DUR_SECS * SR) as usize).min(vocal_16k.len());
    if start_idx + FRAME_LEN > max_end {
        return MIN_TAIL_WORD_DUR_SECS;
    }

    let mut frame_rms = Vec::new();
    let mut peak = 0.0_f32;
    let mut pos = start_idx;
    while pos + FRAME_LEN <= max_end {
        let sum_sq: f32 = vocal_16k[pos..pos + FRAME_LEN].iter().map(|s| s * s).sum();
        let rms = (sum_sq / FRAME_LEN as f32).sqrt();
        if rms > peak {
            peak = rms;
        }
        frame_rms.push(rms);
        pos += FRAME_LEN;
    }
    if peak < 1e-4 {
        return 0.35;
    }

    // -24 dB below local word peak (10^(-24/20) ≈ 0.063), requiring 3 quiet frames (60 ms) to stop.
    let floor = (peak * 0.063).max(0.002);
    let min_frames = (MIN_TAIL_WORD_DUR_SECS / 0.02).ceil() as usize;
    let mut quiet_run = 0usize;
    let mut end_frame = frame_rms.len();
    for (i, &rms) in frame_rms.iter().enumerate() {
        if i < min_frames {
            continue;
        }
        if rms < floor {
            quiet_run += 1;
            if quiet_run >= 3 {
                end_frame = i + 1 - quiet_run;
                break;
            }
        } else {
            quiet_run = 0;
        }
    }

    (end_frame as f64 * 0.02).clamp(MIN_TAIL_WORD_DUR_SECS, MAX_TAIL_WORD_DUR_SECS)
}

/// Convert one VAD segment's SenseVoice output into word-timed `LyricLine`s.
pub fn build_lines_from_tokens(
    seg_start: f64,
    tokens: &[String],
    timestamps: &[f32],
    vocal_16k: &[f32],
) -> Vec<LyricLine> {
    let grouped = group_tokens(seg_start, tokens, timestamps);
    if grouped.is_empty() {
        return Vec::new();
    }

    let mut raw_lines: Vec<Vec<(f64, String)>> = Vec::new();
    let mut cur: Vec<(f64, String)> = Vec::new();

    for item in grouped {
        if item.is_punct {
            if !cur.is_empty() {
                raw_lines.push(std::mem::take(&mut cur));
            }
            continue;
        }
        if let Some((prev_start, _)) = cur.last() {
            if item.start - *prev_start > LINE_BREAK_GAP_SECS {
                raw_lines.push(std::mem::take(&mut cur));
            }
        }
        // Strip leading space if this is the first token of a new line.
        let text = if cur.is_empty() {
            item.text.trim_start().to_string()
        } else {
            item.text
        };
        if !text.is_empty() {
            cur.push((item.start, text));
        }
    }
    if !cur.is_empty() {
        raw_lines.push(cur);
    }

    let mut out = Vec::with_capacity(raw_lines.len());
    for (line_idx, items) in raw_lines.iter().enumerate() {
        let next_line_start = raw_lines
            .get(line_idx + 1)
            .and_then(|next| next.first())
            .map(|(t, _)| *t);

        let mut words = Vec::with_capacity(items.len());
        for (i, (start, text)) in items.iter().enumerate() {
            let end = if let Some((next_start, _)) = items.get(i + 1) {
                let dur = (*next_start - *start).clamp(MIN_WORD_DUR_SECS, MAX_MID_WORD_DUR_SECS);
                *start + dur
            } else {
                let est = estimate_tail_duration(vocal_16k, *start - seg_start);
                let mut end = *start + est;
                if let Some(nls) = next_line_start {
                    end = end.min(nls.max(*start + MIN_WORD_DUR_SECS));
                }
                end
            };
            words.push(Word {
                start: *start,
                end,
                text: text.clone(),
            });
        }

        if let (Some(first), Some(last)) = (words.first(), words.last()) {
            let text: String = words.iter().map(|w| w.text.as_str()).collect();
            out.push(LyricLine {
                at: first.start,
                end: last.end,
                text,
                words,
                translation: None,
            });
        }
    }

    merge_short_lines(out)
}

/// Merge overly short fragments (e.g. a 1–2 char pronoun separated by a quick breath)
/// into their immediately following line when the pause is brief.
pub fn merge_short_lines(lines: Vec<LyricLine>) -> Vec<LyricLine> {
    let mut merged: Vec<LyricLine> = Vec::with_capacity(lines.len());
    let mut iter = lines.into_iter().peekable();

    while let Some(mut line) = iter.next() {
        while let Some(next) = iter.peek() {
            let char_len = line.text.chars().count();
            let gap = next.at - line.end;
            let combined_len = char_len + next.text.chars().count();
            if char_len <= 2 && gap >= -0.05 && gap < 0.70 && combined_len <= 22 {
                let mut next = iter.next().unwrap();
                let needs_space = !line.text.chars().last().is_some_and(is_cjk)
                    && !next.text.chars().next().is_some_and(is_cjk);
                if needs_space {
                    if let Some(first_word) = next.words.first_mut() {
                        first_word.text.insert(0, ' ');
                    }
                    line.text.push(' ');
                }
                line.end = next.end;
                line.text.push_str(&next.text);
                line.words.extend(next.words);
            } else {
                break;
            }
        }
        merged.push(line);
    }
    merged
}

fn fmt_lrc_time(sec: f64) -> String {
    let sec = sec.max(0.0);
    let total_cs = (sec * 100.0).round() as u64;
    let mins = total_cs / 6000;
    let secs = (total_cs % 6000) / 100;
    let cs = total_cs % 100;
    format!("{mins:02}:{secs:02}.{cs:02}")
}

/// Render `LyricLine`s into Enhanced LRC (`[mm:ss.xx]<mm:ss.xx>word...<mm:ss.xx>`)
/// directly parseable by `haiku_lyrics::parse`.
pub fn render_enhanced_lrc(lines: &[LyricLine]) -> String {
    let mut out = String::new();
    for line in lines {
        if line.words.is_empty() {
            out.push_str(&format!("[{}]{}\n", fmt_lrc_time(line.at), line.text));
            continue;
        }
        out.push_str(&format!("[{}]", fmt_lrc_time(line.at)));
        for word in &line.words {
            out.push_str(&format!("<{}>{}", fmt_lrc_time(word.start), word.text));
        }
        out.push_str(&format!("<{}>\n", fmt_lrc_time(line.end)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_english_subwords_and_preserves_cjk_chars() {
        let tokens: Vec<String> = ["\u{2581}hel", "lo", "\u{2581}world", "，", "成", "都"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let timestamps = vec![0.0_f32, 0.12, 0.40, 0.70, 1.00, 1.30];
        let lines = build_lines_from_tokens(10.0, &tokens, &timestamps, &[]);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "hello world");
        assert_eq!(lines[0].words.len(), 2);
        assert_eq!(lines[0].words[0].text, "hello");
        assert_eq!(lines[0].words[1].text, " world");
        assert_eq!(lines[1].text, "成都");
        assert_eq!(lines[1].words.len(), 2);
    }

    #[test]
    fn merges_brief_short_prefix_and_round_trips_enhanced_lrc() {
        let lines = vec![
            LyricLine {
                at: 83.5,
                end: 84.7,
                text: "让我".into(),
                words: vec![
                    Word { start: 83.5, end: 83.9, text: "让".into() },
                    Word { start: 83.9, end: 84.7, text: "我".into() },
                ],
                translation: None,
            },
            LyricLine {
                at: 85.2,
                end: 86.7,
                text: "感到为难".into(),
                words: vec![
                    Word { start: 85.2, end: 85.5, text: "感".into() },
                    Word { start: 85.5, end: 85.9, text: "到".into() },
                    Word { start: 85.9, end: 86.3, text: "为".into() },
                    Word { start: 86.3, end: 86.7, text: "难".into() },
                ],
                translation: None,
            },
        ];
        let merged = merge_short_lines(lines);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].text, "让我感到为难");
        assert_eq!(merged[0].words.len(), 6);

        let lrc = render_enhanced_lrc(&merged);
        let parsed = haiku_lyrics::parse(&lrc);
        assert!(parsed.synced);
        assert_eq!(parsed.lines.len(), 1);
        assert_eq!(parsed.lines[0].text, "让我感到为难");
        assert_eq!(parsed.lines[0].words.len(), 6);
        assert!((parsed.lines[0].words[0].start - 83.5).abs() < 0.02);
        assert!((parsed.lines[0].words[5].end - 86.7).abs() < 0.02);
    }

    #[test]
    fn rms_tail_tracks_sustained_vocal_decay() {
        // 0.8s loud tone followed by 1.2s silence at 16 kHz.
        let mut pcm = vec![0.0_f32; 32_000];
        for s in &mut pcm[0..12_800] {
            *s = 0.25;
        }
        let dur = estimate_tail_duration(&pcm, 0.0);
        assert!((dur - 0.80).abs() <= 0.06, "unexpected tail duration: {dur}");
    }
}
