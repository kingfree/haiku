//! A transport snapshot anchors elapsed time to one native player observation.
use haiku_model::{Artist, MediaInfo, Track};
use haiku_playback::{Command, Controller, PlayerState, Status};
use std::{
    path::{Path, PathBuf},
    time::Instant,
};

#[derive(PartialEq)]
pub(super) struct Key {
    track: Option<Track>,
    generation: u64,
    status: Status,
    buffering: bool,
    timeline_revision: u64,
    can_next: bool,
    can_previous: bool,
}

pub(super) fn key(state: &PlayerState) -> Key {
    Key {
        track: state.current.clone(),
        generation: state.generation,
        status: state.status,
        buffering: state.buffering,
        timeline_revision: state.timeline_revision,
        can_next: state.next_index.is_some(),
        can_previous: state.index >= 0,
    }
}

pub(super) struct Snapshot {
    pub info: MediaInfo,
    pub observed: Instant,
    #[cfg(not(target_os = "macos"))]
    pub status: Status,
}

impl Snapshot {
    pub fn new(state: &PlayerState, controller: &Controller) -> Option<Self> {
        let track = state.current.as_ref()?;
        Some(Self {
            observed: Instant::now(),
            #[cfg(not(target_os = "macos"))]
            status: state.status,
            info: MediaInfo {
                title: track.title.clone(),
                artist: track
                    .artists
                    .iter()
                    .map(|artist| match artist {
                        Artist::Name(name) | Artist::Entity { name, .. } => name.as_str(),
                    })
                    .collect::<Vec<_>>()
                    .join(" / "),
                album: track
                    .album
                    .as_ref()
                    .map(|album| album.title.clone())
                    .unwrap_or_default(),
                duration: track.duration.unwrap_or_default(),
                position: controller.position_snapshot(),
                playing: state.status == Status::Playing && !state.buffering,
                can_next: state.next_index.is_some(),
                can_previous: state.index >= 0,
                ..Default::default()
            },
        })
    }

    pub fn at_delivery(mut self) -> MediaInfo {
        if self.info.playing {
            self.info.position += self.observed.elapsed().as_secs_f64();
        }
        self.info
    }
}

pub(super) fn transport(kind: &str, position: Option<f64>) -> Option<Command> {
    Some(match kind {
        "play" => Command::Resume,
        "pause" => Command::Pause,
        "toggle" => Command::Toggle,
        "stop" => Command::Stop,
        "next" => Command::Next,
        "previous" => Command::Previous,
        "seek" => Command::Seek(position?),
        _ => return None,
    })
}

pub(super) fn art_key(track: &Track) -> String {
    serde_json::json!([track.source, track.id, track.cover]).to_string()
}

pub(super) fn thumbnail_path(root: &Path, identity: &str) -> PathBuf {
    root.join("media-session").join(format!(
        "{}.png",
        haiku_audio::media_cache::file_id(identity)
    ))
}

pub(super) fn thumbnail(root: &Path, identity: &str, original: &str) -> Option<String> {
    let path = thumbnail_path(root, identity);
    let resize = || -> Result<(), Box<dyn std::error::Error>> {
        if path.is_file() {
            return Ok(());
        }
        let folder = path.parent().unwrap();
        let image = image::ImageReader::open(original)?
            .with_guessed_format()?
            .decode()?;
        std::fs::create_dir_all(&folder)?;
        let mut file = tempfile::NamedTempFile::new_in(&folder)?;
        image
            .thumbnail(512.min(image.width()), 512.min(image.height()))
            .write_to(file.as_file_mut(), image::ImageFormat::Png)?;
        file.persist(&path)?;
        Ok(())
    };
    if let Err(error) = resize() {
        log::warn!("Media artwork: {error}");
        return None;
    }
    Some(path.to_string_lossy().into_owned())
}
