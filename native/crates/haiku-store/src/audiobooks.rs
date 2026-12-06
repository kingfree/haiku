//! Cross-plugin audiobook shelf and per-book playback resume bookmarks.
use crate::document::Document;
use haiku_model::Track;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Remembered chapter and timestamp for one saved audiobook.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookProgress {
    pub track: Track,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_index: Option<u32>,
    pub position: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    pub updated_at: i64,
}

/// One source album saved into the cross-plugin audiobook shelf.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookEntry {
    /// Canonical encoded EntityRef, e.g. `["qqmusic","album","123"]`.
    pub reference: String,
    pub source_id: String,
    pub kind: String,
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_count: Option<u32>,
    pub added_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<AudiobookProgress>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AudiobooksState {
    pub schema_version: u32,
    pub items: Vec<AudiobookEntry>,
}

impl Default for AudiobooksState {
    fn default() -> Self {
        Self {
            schema_version: 1,
            items: vec![],
        }
    }
}

fn activity_timestamp(entry: &AudiobookEntry) -> i64 {
    entry
        .progress
        .as_ref()
        .map_or(entry.added_at, |p| p.updated_at.max(entry.added_at))
}

fn normalize_millis(ts: i64) -> i64 {
    if ts > 0 && ts < 1_000_000_000_000 {
        ts.saturating_mul(1000)
    } else {
        ts
    }
}

fn normalize(state: &mut AudiobooksState) {
    let mut seen = std::collections::BTreeSet::new();
    state
        .items
        .retain(|item| !item.reference.is_empty() && seen.insert(item.reference.clone()));
    for item in &mut state.items {
        item.added_at = normalize_millis(item.added_at);
        if let Some(progress) = &mut item.progress {
            progress.updated_at = normalize_millis(progress.updated_at);
        }
    }
    state
        .items
        .sort_by(|a, b| activity_timestamp(b).cmp(&activity_timestamp(a)));
}

/// Durable audiobook store backed by a debounced atomic JSON document.
#[derive(Clone)]
pub struct Audiobooks(Document<AudiobooksState>);

impl Audiobooks {
    pub fn open(root: &Path) -> Result<Self, String> {
        let this = Self(Document::open(root.join("audiobooks.json"))?);
        this.0.edit(normalize);
        Ok(this)
    }

    pub fn list(&self) -> Vec<AudiobookEntry> {
        self.0.get().items
    }

    pub fn get(&self, reference: &str) -> Option<AudiobookEntry> {
        self.0
            .get()
            .items
            .into_iter()
            .find(|item| item.reference == reference)
    }

    pub fn find_by_album(&self, source_id: &str, album_id: &str) -> Option<String> {
        self.0
            .get()
            .items
            .into_iter()
            .find(|item| item.source_id == source_id && item.id == album_id)
            .map(|item| item.reference)
    }

    pub fn revision(&self) -> u64 {
        self.0.revision()
    }

    pub fn recovery(&self) -> Option<String> {
        self.0.recovery()
    }

    pub fn flush(&self) -> Result<(), String> {
        self.0.flush()
    }

    /// Upsert an audiobook while retaining any previously recorded playback progress.
    pub fn add(&self, mut entry: AudiobookEntry) {
        self.0.edit(|state| {
            if let Some(existing) = state
                .items
                .iter_mut()
                .find(|item| item.reference == entry.reference)
            {
                existing.title = entry.title;
                if entry.subtitle.is_some() {
                    existing.subtitle = entry.subtitle;
                }
                if entry.cover.is_some() {
                    existing.cover = entry.cover;
                }
                if entry.track_count.is_some() {
                    existing.track_count = entry.track_count;
                }
                if existing.progress.is_none() {
                    existing.progress = entry.progress;
                }
            } else {
                if entry.added_at <= 0 {
                    entry.added_at = chrono::Utc::now().timestamp_millis();
                }
                state.items.insert(0, entry);
            }
            normalize(state);
        });
    }

    pub fn remove(&self, reference: &str) -> bool {
        let mut removed = false;
        self.0.edit(|state| {
            let before = state.items.len();
            state.items.retain(|item| item.reference != reference);
            removed = state.items.len() != before;
        });
        removed
    }

    /// Record the latest chapter and timestamp for a saved audiobook.
    pub fn update_progress(&self, reference: &str, mut progress: AudiobookProgress) -> bool {
        if !progress.position.is_finite() || progress.position < 0.0 {
            progress.position = 0.0;
        }
        let mut updated = false;
        self.0.edit(|state| {
            if let Some(item) = state
                .items
                .iter_mut()
                .find(|item| item.reference == reference)
            {
                // Preserve a known chapter index if passive album matching did not supply one for the same track.
                if progress.track_index.is_none() {
                    if let Some(prev) = &item.progress {
                        if prev.track.source == progress.track.source
                            && prev.track.id == progress.track.id
                        {
                            progress.track_index = prev.track_index;
                        }
                    }
                }
                item.progress = Some(progress);
                updated = true;
                normalize(state);
            }
        });
        updated
    }

    pub fn clear_progress(&self, reference: &str) -> bool {
        let mut cleared = false;
        self.0.edit(|state| {
            if let Some(item) = state
                .items
                .iter_mut()
                .find(|item| item.reference == reference)
            {
                if item.progress.take().is_some() {
                    cleared = true;
                    normalize(state);
                }
            }
        });
        cleared
    }
}
