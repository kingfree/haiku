//! AVAudioSession and MediaPlayer objects are owned by the main queue.
use super::{
    media_mobile::dispatch,
    media_session::{Snapshot, transport},
};
use block2::RcBlock;
use haiku_playback::{Command, Status};
use objc2::{
    AllocAnyThread, msg_send,
    rc::Retained,
    runtime::{AnyObject, NSObjectProtocol, ProtocolObject},
};
use objc2_avf_audio::*;
use objc2_core_foundation::CGSize;
use objc2_foundation::{
    NSMutableDictionary, NSNotification, NSNotificationCenter, NSNumber, NSOperationQueue, NSString,
};
use objc2_media_player::*;
use objc2_ui_kit::UIImage;
use std::{
    cell::RefCell,
    ptr::NonNull,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

struct Session {
    targets: Vec<(Retained<MPRemoteCommand>, Retained<AnyObject>)>,
    observers: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
    artwork: Option<(String, Retained<MPMediaItemArtwork>)>,
    active: Arc<AtomicBool>,
}

thread_local! { static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) }; }

impl Session {
    fn install() -> Self {
        // Each target and observer is removed with its own token when the queue is cleared.
        unsafe {
            let center = MPRemoteCommandCenter::sharedCommandCenter();
            let mut targets = Vec::new();
            for (command, kind) in [
                (center.playCommand(), "play"),
                (center.pauseCommand(), "pause"),
                (center.togglePlayPauseCommand(), "toggle"),
                (center.stopCommand(), "stop"),
                (center.nextTrackCommand(), "next"),
                (center.previousTrackCommand(), "previous"),
                (
                    Retained::into_super(center.changePlaybackPositionCommand()),
                    "seek",
                ),
            ] {
                let handler = RcBlock::new(move |event: NonNull<MPRemoteCommandEvent>| {
                    let position =
                        (kind == "seek").then(|| msg_send![event.as_ref(), positionTime]);
                    if transport(kind, position).is_some_and(dispatch) {
                        MPRemoteCommandHandlerStatus::Success
                    } else {
                        MPRemoteCommandHandlerStatus::CommandFailed
                    }
                });
                command.setEnabled(true);
                let token = command.addTargetWithHandler(&handler);
                targets.push((command, token));
            }
            let notifications = NSNotificationCenter::defaultCenter();
            let mut observers = Vec::new();
            let active = Arc::new(AtomicBool::new(false));
            for (name, interruption) in [
                (AVAudioSessionInterruptionNotification, true),
                (AVAudioSessionRouteChangeNotification, false),
            ] {
                let audio_active = active.clone();
                let handler = RcBlock::new(move |notice: NonNull<NSNotification>| {
                    let Some(info) = notice.as_ref().userInfo() else {
                        return;
                    };
                    let number = |key: Option<&NSString>| {
                        info.objectForKey(key?)
                            .and_then(|v| v.downcast::<NSNumber>().ok())
                            .map(|v| v.as_usize())
                    };
                    if interruption {
                        match number(AVAudioSessionInterruptionTypeKey)
                            .map(AVAudioSessionInterruptionType)
                        {
                            Some(AVAudioSessionInterruptionType::Began) => {
                                audio_active.store(false, Ordering::Relaxed);
                                dispatch(Command::Interrupt);
                            }
                            Some(AVAudioSessionInterruptionType::Ended) => {
                                let options =
                                    number(AVAudioSessionInterruptionOptionKey).unwrap_or_default();
                                dispatch(Command::EndInterruption(
                                    options
                                        & AVAudioSessionInterruptionOptions::ShouldResume.bits()
                                        != 0,
                                ));
                            }
                            _ => {}
                        }
                    } else if number(AVAudioSessionRouteChangeReasonKey)
                        == Some(AVAudioSessionRouteChangeReason::OldDeviceUnavailable.0)
                    {
                        dispatch(Command::Pause);
                    }
                });
                observers.push(notifications.addObserverForName_object_queue_usingBlock(
                    name,
                    Some(&AVAudioSession::sharedInstance()),
                    Some(&NSOperationQueue::mainQueue()),
                    &handler,
                ));
            }
            Self {
                targets,
                observers,
                active,
                artwork: None,
            }
        }
    }

    fn publish(&mut self, snapshot: Snapshot) {
        unsafe {
            if !self.active.load(Ordering::Relaxed)
                && matches!(snapshot.status, Status::Loading | Status::Playing)
            {
                let audio = AVAudioSession::sharedInstance();
                let result = audio
                    .setCategory_mode_options_error(
                        AVAudioSessionCategoryPlayback.unwrap(),
                        AVAudioSessionModeDefault.unwrap(),
                        AVAudioSessionCategoryOptions::empty(),
                    )
                    .and_then(|()| audio.setActive_error(true));
                match result {
                    Ok(()) => self.active.store(true, Ordering::Relaxed),
                    Err(error) => {
                        log::warn!("Activate playback session: {error}");
                        dispatch(Command::Pause);
                    }
                }
            }
            let info = snapshot.at_delivery();
            let data = NSMutableDictionary::<NSString, AnyObject>::dictionaryWithCapacity(7);
            let put = |key: &NSString, value: &AnyObject| {
                data.setObject_forKey(value, ProtocolObject::from_ref(key));
            };
            put(MPMediaItemPropertyTitle, &NSString::from_str(&info.title));
            put(MPMediaItemPropertyArtist, &NSString::from_str(&info.artist));
            put(
                MPMediaItemPropertyAlbumTitle,
                &NSString::from_str(&info.album),
            );
            put(
                MPMediaItemPropertyPlaybackDuration,
                &NSNumber::new_f64(info.duration),
            );
            put(
                MPNowPlayingInfoPropertyElapsedPlaybackTime,
                &NSNumber::new_f64(info.position),
            );
            put(
                MPNowPlayingInfoPropertyPlaybackRate,
                &NSNumber::new_f64(if info.playing { 1.0 } else { 0.0 }),
            );
            if self.artwork.as_ref().map(|(path, _)| path) != info.artwork_path.as_ref() {
                self.artwork = info.artwork_path.and_then(|path| {
                    let image = UIImage::imageWithContentsOfFile(&NSString::from_str(&path))?;
                    let size = image.size();
                    let block = RcBlock::new(move |_: CGSize| NonNull::from(&*image));
                    let art = msg_send![MPMediaItemArtwork::alloc(), initWithBoundsSize: size, requestHandler: &*block];
                    Some((path, art))
                });
            }
            if let Some((_, art)) = &self.artwork {
                put(MPMediaItemPropertyArtwork, art);
            }
            let remote = MPRemoteCommandCenter::sharedCommandCenter();
            remote.nextTrackCommand().setEnabled(info.can_next);
            remote.previousTrackCommand().setEnabled(info.can_previous);
            MPNowPlayingInfoCenter::defaultCenter().setNowPlayingInfo(Some(&data));
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        unsafe {
            for (command, token) in &self.targets {
                command.removeTarget(Some(token));
            }
            let notifications = NSNotificationCenter::defaultCenter();
            for observer in &self.observers {
                notifications.removeObserver((**observer).as_ref());
            }
            MPNowPlayingInfoCenter::defaultCenter().setNowPlayingInfo(None);
            if self.active.load(Ordering::Relaxed) {
                if let Err(error) = AVAudioSession::sharedInstance().setActive_withOptions_error(
                    false,
                    AVAudioSessionSetActiveOptions::NotifyOthersOnDeactivation,
                ) {
                    log::warn!("Deactivate playback session: {error}");
                }
            }
        }
    }
}

pub(super) fn update(snapshot: Option<Snapshot>) {
    dispatch2::DispatchQueue::main().exec_async(move || {
        SESSION.with_borrow_mut(|session| {
            if let Some(snapshot) = snapshot {
                session
                    .get_or_insert_with(Session::install)
                    .publish(snapshot);
            } else {
                session.take();
            }
        })
    });
}
