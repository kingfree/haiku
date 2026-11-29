//! Engine adapter for the Rust lyrics authority; TSX receives low-frequency snapshots only.
use crate::{
    core::{CoreBridge, decode},
    settings::SettingsService,
};
use futures::future::BoxFuture;
use haiku_asr::{
    postprocess::render_enhanced_lrc,
    supervisor::JobUpdate,
};
use haiku_audio::player::AudioSourceHandle;
use haiku_lyrics::{
    LyricLine,
    providers::{Candidate, Query, Text},
    service::{AiLyricsState, Options, Origin},
};
use haiku_model::Track;
use haiku_playback::RealAudio;
use nsh_core::{
    JsonValue,
    element::{Trace, Tracer},
    prelude::*,
};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    path::PathBuf,
    rc::Rc,
    sync::Arc,
    time::Duration,
};
use tokio::sync::watch;

pub(crate) struct Sources(pub Arc<haiku_plugins::Host>);
impl Origin for Sources {
    fn local(&self, t: Track) -> BoxFuture<'_, Result<Option<Text>, String>> {
        Box::pin(async move {
            tokio::task::spawn_blocking(move || {
                t.local_path
                    .and_then(|p| haiku_library::local_scan::read_lyrics(std::path::Path::new(&p)))
                    .map(|l| Text {
                        text: l.text,
                        format: "lrc".into(),
                        translation: l.translation,
                        instrumental: false,
                    })
            })
            .await
            .map_err(|e| e.to_string())
        })
    }
    fn plugin(&self, t: Track) -> BoxFuture<'_, Result<Option<Text>, String>> {
        Box::pin(async move {
            if t.source == "local" {
                return Ok(None);
            }
            let source = self.0.source(&t.source).map_err(|e| e.to_string())?;
            if !source
                .descriptor()
                .capabilities
                .iter()
                .any(|c| c == "track.lyrics")
            {
                return Ok(None);
            }
            struct Cancel(haiku_plugins::Cancellation);
            impl Drop for Cancel {
                fn drop(&mut self) {
                    self.0.cancel();
                }
            }
            let cancel = Cancel(Default::default());
            haiku_plugins::SourceApi::new(source)
                .lyrics(&t.id, Some(&cancel.0))
                .await
                .map(|r| {
                    r.map(|l| Text {
                        text: l.text,
                        format: l.format,
                        translation: l.translation,
                        instrumental: false,
                    })
                })
                .map_err(|e| e.to_string())
        })
    }
}

pub(crate) fn options(b: &CoreBridge) -> Options {
    serde_json::from_value(serde_json::to_value(b.settings.get_untracked()).unwrap())
        .unwrap_or_default()
}

/// Resolve an [`AudioSourceHandle`] for `track` and stream overlapping PCM chunks through
/// `haiku-asr-worker`, publishing incremental word-timed lines into `haiku_lyrics::service::Service`.
pub(crate) async fn run_ai_lyrics(
    service: Arc<haiku_lyrics::service::Service>,
    asr: Arc<haiku_asr::AsrService>,
    audio: Arc<RealAudio>,
    logs: haiku_store::logs::Logs,
    track: Track,
    playback_generation: u64,
    lyrics_generation: u64,
    options: Options,
) {
    let effective_model = if asr.is_model_ready(&options.ai_lyrics_model) {
        options.ai_lyrics_model.clone()
    } else if let Some(fallback) = asr.models().first_ready_model() {
        fallback.to_string()
    } else {
        return;
    };
    if service.current_generation() != lyrics_generation {
        return;
    }

    let mut lyrics_cancel = service.subscribe_cancel();
    if *lyrics_cancel.borrow_and_update() != lyrics_generation {
        return;
    }

    // Resolve audio source: prefer local file directly; otherwise wait for RealAudio to expose
    // the active AudioSourceHandle for `playback_generation` (or accept any newer handle if
    // manually triggered after playback started).
    let source = if let Some(path) = track
        .local_path
        .as_ref()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
    {
        AudioSourceHandle::LocalFile {
            path,
            generation: playback_generation,
        }
    } else {
        let mut audio_rx = audio.subscribe_audio_source();
        loop {
            let candidate = audio_rx.borrow_and_update().clone();
            if let Some(handle) = candidate {
                if playback_generation == 0 || handle.generation() == playback_generation {
                    break handle;
                }
            }
            tokio::select! {
                _ = lyrics_cancel.changed() => {
                    return;
                }
                changed = audio_rx.changed() => {
                    if changed.is_err() {
                        return;
                    }
                }
            }
        }
    };

    if !service.set_ai_state(lyrics_generation, Some(AiLyricsState::Preparing)) {
        return;
    }

    let (cancel_tx, cancel_rx) = watch::channel(false);
    let cancel_bridge = {
        let mut rx = lyrics_cancel;
        let tx = cancel_tx.clone();
        tokio::spawn(async move {
            while rx.changed().await.is_ok() {
                if *rx.borrow() != lyrics_generation {
                    let _ = tx.send(true);
                    break;
                }
            }
        })
    };

    let total_secs = track.duration.filter(|d| d.is_finite() && *d > 0.0);
    let mut accumulated: Vec<LyricLine> = Vec::new();
    let result = asr
        .transcribe_stream(
            source,
            effective_model,
            options.ai_lyrics_language.clone(),
            options.ai_lyrics_separate_vocals,
            cancel_rx,
            |update| match update {
                JobUpdate::Partial {
                    covered_secs,
                    lines,
                } => {
                    if !lines.is_empty() {
                        accumulated.extend(lines);
                    }
                    service.publish_ai_partial(
                        lyrics_generation,
                        &track,
                        accumulated.clone(),
                        covered_secs,
                        total_secs,
                    );
                }
                JobUpdate::Done { lines, .. } => {
                    if !lines.is_empty() {
                        accumulated.extend(lines);
                    }
                }
            },
        )
        .await;

    let _ = cancel_tx.send(true);
    cancel_bridge.abort();

    match result {
        Ok(true) => {
            let lrc = render_enhanced_lrc(&accumulated);
            service.publish_ai_complete(lyrics_generation, &track, lrc, &options);
        }
        Ok(false) => {}
        Err(err) => {
            let msg = err.to_string();
            let _ = logs.add(
                "app",
                "warn",
                "local-ai",
                Some("lyrics"),
                "本地生成逐字歌词失败",
                Some(&msg),
            );
            service.publish_ai_failed(lyrics_generation, msg);
        }
    }
}

#[derive(Clone, Default)]
struct Listeners(Rc<RefCell<BTreeMap<u64, Callback<JsonValue>>>>);
unsafe impl Trace for Listeners {
    fn trace(&self, t: &mut Tracer<'_>) {
        self.0.as_ref().trace(t);
    }
}

/// Remote/local lyrics, manual selections, on-demand local ASR model management, and generation.
#[class]
pub struct LyricsService {
    bridge: Rc<CoreBridge>,
    settings: Instance<SettingsService>,
    listeners: Listeners,
    model_listeners: Listeners,
    next: u64,
}

impl LyricsService {
    pub(crate) fn new(bridge: Rc<CoreBridge>, settings: Instance<SettingsService>) -> Instance<Self> {
        let listeners = Listeners::default();
        let callbacks = listeners.clone();
        let changes = std::cell::RefCell::new(bridge.lyrics.subscribe());
        let first = std::cell::Cell::new(true);
        let last = std::cell::RefCell::new(String::new());
        // Register under the engine owner; synchronous calls only mutate service state.
        // Serialize only when the watch channel has a new value: the snapshot carries every
        // lyric line, and encoding it on each 100 ms tick kept the engine thread busy.
        set_interval(Duration::from_millis(100), move || {
            if !first.replace(false) && !changes.borrow().has_changed().unwrap_or(false) {
                return;
            }
            let snapshot = changes.borrow_mut().borrow_and_update().clone();
            let value = serde_json::to_value(snapshot).unwrap();
            let encoded = value.to_string();
            if *last.borrow() == encoded {
                return;
            }
            *last.borrow_mut() = encoded;
            for cb in callbacks.0.borrow().values() {
                cb.post(value.clone());
            }
        });

        let model_listeners = Listeners::default();
        let model_callbacks = model_listeners.clone();
        let model_changes = std::cell::RefCell::new(bridge.asr.models().subscribe());
        let model_first = std::cell::Cell::new(true);
        let model_last = std::cell::RefCell::new(String::new());
        set_interval(Duration::from_millis(150), move || {
            if !model_first.replace(false)
                && !model_changes.borrow().has_changed().unwrap_or(false)
            {
                return;
            }
            let status = model_changes.borrow_mut().borrow_and_update().clone();
            let value = serde_json::to_value(status).unwrap();
            let encoded = value.to_string();
            if *model_last.borrow() == encoded {
                return;
            }
            *model_last.borrow_mut() = encoded;
            for cb in model_callbacks.0.borrow().values() {
                cb.post(value.clone());
            }
        });

        Instance::new(Self {
            bridge,
            settings,
            listeners,
            model_listeners,
            next: 0,
        })
    }
}

#[class]
impl LyricsService {
    /// Current loading/track/generation/lyrics/error/sourceErrors/aiState snapshot.
    pub fn snapshot(&self) -> JsonValue {
        serde_json::to_value(self.bridge.lyrics.snapshot()).unwrap()
    }
    /// Initial and subsequent low-frequency states; Stop removes this subscription.
    pub fn on_change(&mut self, #[args(state)] callback: Callback<JsonValue>) -> Stop {
        self.next += 1;
        let id = self.next;
        callback.post(self.snapshot());
        self.listeners.0.borrow_mut().insert(id, callback);
        let listeners = self.listeners.clone();
        Stop::new(move || {
            listeners.0.borrow_mut().remove(&id);
        })
    }
    /// Current offline ASR model pack status (`notDownloaded` / `downloading` / `ready` / `failed`).
    pub fn asr_model_status(&self) -> JsonValue {
        serde_json::to_value(self.bridge.asr.models().status()).unwrap()
    }
    /// Subscribe to offline ASR model pack download / readiness updates.
    pub fn on_asr_model_change(&mut self, #[args(status)] callback: Callback<JsonValue>) -> Stop {
        self.next += 1;
        let id = self.next;
        callback.post(self.asr_model_status());
        self.model_listeners.0.borrow_mut().insert(id, callback);
        let listeners = self.model_listeners.clone();
        Stop::new(move || {
            listeners.0.borrow_mut().remove(&id);
        })
    }
    /// Download and verify an offline ASR model (`"sensevoice"` or `"qwen3"`);
    /// automatically selects it and enables local AI lyrics on success.
    pub async fn download_asr_models(
        this: Instance<Self>,
        model_id: String,
    ) -> Result<bool, JsError> {
        let model_id = haiku_asr::models::normalize_model_id(&model_id).to_string();
        let (asr, settings) = this.with(|s| (s.bridge.asr.clone(), s.settings.clone()));
        let dl_id = model_id.clone();
        let ready = background(async move { asr.models().download(&dl_id).await })
            .await
            .map_err(|e| JsError::Error(e.to_string()))?
            .map_err(|e| JsError::Error(e.to_string()))?;
        if ready {
            let _ = SettingsService::update(
                settings,
                serde_json::json!({
                    "aiLyricsModel": model_id,
                    "aiLyricsEnabled": true,
                }),
            )
            .await;
        }
        Ok(ready)
    }
    /// Cancel an in-progress offline ASR model download.
    pub fn cancel_asr_model_download(&self) {
        self.bridge.asr.models().cancel_download();
    }
    /// Stop worker and delete one local ASR model (`"sensevoice"` or `"qwen3"`).
    /// Falls back to another installed model if available; otherwise disables auto generation.
    pub async fn delete_asr_models(this: Instance<Self>, model_id: String) -> Result<(), JsError> {
        let model_id = haiku_asr::models::normalize_model_id(&model_id).to_string();
        let (asr, settings, active_model) = this.with(|s| {
            (
                s.bridge.asr.clone(),
                s.settings.clone(),
                s.bridge.settings.with_untracked(|st| st.ai_lyrics_model.clone()),
            )
        });
        let del_id = model_id.clone();
        let remaining = background(async move {
            asr.shutdown().await;
            asr.models().delete(&del_id).map_err(|e| e.to_string())?;
            Ok::<_, String>(asr.models().first_ready_model())
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)?;

        match remaining {
            Some(next_model) if active_model == model_id => {
                let _ = SettingsService::update(
                    settings,
                    serde_json::json!({ "aiLyricsModel": next_model }),
                )
                .await;
            }
            None => {
                let _ = SettingsService::update(
                    settings,
                    serde_json::json!({ "aiLyricsEnabled": false }),
                )
                .await;
            }
            _ => {}
        }
        Ok(())
    }
    /// Manually trigger local streaming word-level lyric generation for the current track.
    pub async fn generate_local(this: Instance<Self>) -> Result<(), JsError> {
        let (service, asr, audio, logs, o, playback_gen) = this.with(|s| {
            (
                s.bridge.lyrics.clone(),
                s.bridge.asr.clone(),
                s.bridge.audio.clone(),
                s.bridge.logs.clone(),
                options(&s.bridge),
                s.bridge.state.with_untracked(|st| st.generation),
            )
        });
        if !asr.is_ready() {
            return Err(JsError::Error("请先在「设置 → 歌词」下载离线识别模型".into()));
        }
        let snapshot = service.snapshot();
        let Some(track) = snapshot.track else {
            return Err(JsError::Error("当前没有正在播放的曲目".into()));
        };
        let generation = snapshot.generation;
        background(async move {
            run_ai_lyrics(
                service,
                asr,
                audio,
                logs,
                track,
                playback_gen,
                generation,
                o,
            )
            .await;
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?;
        Ok(())
    }
    /// Search {title,artist,album?,durationSec}; provider IDs optionally narrow enabled sources.
    pub async fn search(
        this: Instance<Self>,
        query: JsonValue,
        providers: Option<Vec<String>>,
    ) -> Result<JsonValue, JsError> {
        let q: Query = decode(query)?;
        let (service, o) = this.with(|s| (s.bridge.lyrics.clone(), options(&s.bridge)));
        background(async move {
            service
                .search(q, providers, o)
                .await
                .map(|r| serde_json::to_value(r).unwrap())
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)
    }
    /// Search enabled sources, returning {candidates, sourceErrors} including partial failures.
    pub async fn search_report(
        this: Instance<Self>,
        query: JsonValue,
        providers: Option<Vec<String>>,
    ) -> Result<JsonValue, JsError> {
        let q: Query = decode(query)?;
        let (service, o, logs) = this.with(|s| {
            (
                s.bridge.lyrics.clone(),
                options(&s.bridge),
                s.bridge.logs.clone(),
            )
        });
        background(async move {
            let mut report = service.search_report(q, providers, o).await?;
            for (source, error) in &mut report.source_errors {
                let _ = logs.add(
                    "app",
                    "warn",
                    source,
                    Some("lyrics"),
                    "歌词来源查找失败",
                    Some(error),
                );
                let message = error.to_lowercase();
                *error = if message.contains("timeout") || message.contains("timed out") {
                    "请求超时，请稍后重试"
                } else if message.contains("json")
                    || message.contains("expected")
                    || message.contains("parse")
                    || message.contains("invalid")
                {
                    "返回格式无法解析"
                } else {
                    "来源暂时不可用，请稍后重试"
                }
                .into();
            }
            Ok::<_, String>(serde_json::to_value(report).unwrap())
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)
    }
    /// Cancel the independent preview on selection changes or dialog dismissal.
    pub fn cancel_preview(&self) {
        self.bridge.lyrics.cancel_preview();
    }
    /// Resolve a candidate into the same parsed line/word structure used by the Rust view.
    pub async fn resolve(this: Instance<Self>, candidate: JsonValue) -> Result<JsonValue, JsError> {
        let c: Candidate = decode(candidate)?;
        let (service, o, ticket) = this.with(|s| {
            (
                s.bridge.lyrics.clone(),
                options(&s.bridge),
                s.bridge.lyrics.cancel_preview(),
            )
        });
        background(async move {
            service
                .preview(c, o, ticket)
                .await
                .map(|r| serde_json::to_value(r.parsed()).unwrap())
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)
    }
    /// Persist a manual candidate even when media caching is disabled; reject stale selections.
    pub async fn adopt(this: Instance<Self>, candidate: JsonValue) -> Result<(), JsError> {
        let c: Candidate = decode(candidate)?;
        let (service, o) = this.with(|s| (s.bridge.lyrics.clone(), options(&s.bridge)));
        background(async move { service.adopt(c, o).await })
            .await
            .map_err(|e| JsError::Error(e.to_string()))?
            .map_err(JsError::Error)
    }
    /// Remove this track's override/cache, then restart the automatic source chain.
    pub async fn reset_to_auto(this: Instance<Self>) -> Result<(), String> {
        let (service, o, host, asr, audio, logs, playback_gen) = this.with(|s| {
            (
                s.bridge.lyrics.clone(),
                options(&s.bridge),
                s.bridge.source_host.clone(),
                s.bridge.asr.clone(),
                s.bridge.audio.clone(),
                s.bridge.logs.clone(),
                s.bridge.state.with_untracked(|st| st.generation),
            )
        });
        background(async move {
            let track = service.snapshot().track;
            service.reset()?;
            if let Some(t) = track {
                let generation = service.clear(Some(t.clone()));
                service
                    .load_generation(t.clone(), o.clone(), Arc::new(Sources(host)), generation)
                    .await;
                let snap = service.snapshot();
                let needs_ai = snap.generation == generation
                    && snap.lyrics.as_ref().is_none_or(|l| !l.synced)
                    && o.ai_lyrics_enabled
                    && asr.is_model_ready(&o.ai_lyrics_model);
                if needs_ai {
                    run_ai_lyrics(service, asr, audio, logs, t, playback_gen, generation, o).await;
                }
            }
            Ok::<_, String>(())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}
