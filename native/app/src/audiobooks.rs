//! Cross-plugin audiobook shelf and resume-progress bridge exposed on `Core.audiobooks`.
use crate::core::{CoreBridge, decode};
use haiku_store::audiobooks::AudiobookEntry;
use nsh_core::{
    JsonValue,
    element::{Trace, Tracer},
    prelude::*,
};
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

#[derive(Clone, Default)]
struct Listeners(Rc<RefCell<BTreeMap<u64, Callback<JsonValue>>>>);
unsafe impl Trace for Listeners {
    fn trace(&self, t: &mut Tracer<'_>) {
        self.0.as_ref().trace(t);
    }
}

struct Bridge {
    owner: Owner,
    core: Rc<CoreBridge>,
    listeners: Listeners,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        self.owner.dispose();
    }
}

/// Persisted audiobook entries and per-book playback bookmarks across all plugins.
#[class]
pub struct AudiobooksService {
    bridge: Rc<Bridge>,
    listeners: Listeners,
    next: u64,
}

impl AudiobooksService {
    pub(crate) fn new(core: Rc<CoreBridge>) -> Instance<Self> {
        let mut rx = core.audiobooks_rev.subscribe();
        let bridge = Rc::new(Bridge {
            owner: Owner::detached(),
            core,
            listeners: Listeners::default(),
        });
        let weak = Rc::downgrade(&bridge);
        bridge.owner.run(|| {
            spawn(async move {
                while rx.changed().await.is_ok() {
                    let rev = *rx.borrow_and_update();
                    let Some(b) = weak.upgrade() else { return };
                    let callbacks = b.listeners.0.borrow().values().cloned().collect::<Vec<_>>();
                    let payload = serde_json::json!({ "revision": rev });
                    for cb in callbacks {
                        cb.post(payload.clone());
                    }
                }
            });
        });
        Instance::new(Self {
            listeners: bridge.listeners.clone(),
            bridge,
            next: 0,
        })
    }

    fn notify(&self) {
        let rev = self.bridge.core.audiobooks.revision();
        self.bridge.core.audiobooks_rev.send_replace(rev);
    }
}

#[class]
impl AudiobooksService {
    /// List all saved audiobooks across every plugin, ordered by most recent listening activity.
    pub fn list(&self) -> JsonValue {
        let items = self.bridge.core.audiobooks.list();
        crate::sources::project_covers(
            &self.bridge.core.source_host,
            "",
            serde_json::to_value(items).expect("audiobooks serialize"),
            200,
        )
    }

    /// Look up one saved audiobook by its canonical encoded EntityRef.
    pub fn get(&self, reference: String) -> Option<JsonValue> {
        self.bridge.core.audiobooks.get(&reference).map(|entry| {
            crate::sources::project_covers(
                &self.bridge.core.source_host,
                &entry.source_id,
                serde_json::to_value(&entry).expect("audiobook serialize"),
                200,
            )
        })
    }

    /// Add or update an audiobook entry while preserving any existing listening progress.
    pub fn add(&self, entry: JsonValue) -> Result<(), JsError> {
        let decoded: AudiobookEntry = decode(entry)?;
        self.bridge.core.audiobooks.add(decoded);
        self.notify();
        Ok(())
    }

    /// Remove an audiobook from the shelf; returns true when it was present.
    pub fn remove(&self, reference: String) -> bool {
        let removed = self.bridge.core.audiobooks.remove(&reference);
        if removed {
            if let Ok(mut active) = self.bridge.core.active_audiobook.lock() {
                if active.as_ref().is_some_and(|a| a.reference == reference) {
                    *active = None;
                }
            }
            self.notify();
        }
        removed
    }

    /// Reset a saved audiobook's remembered chapter and timestamp.
    pub fn clear_progress(&self, reference: String) -> bool {
        let cleared = self.bridge.core.audiobooks.clear_progress(&reference);
        if cleared {
            self.notify();
        }
        cleared
    }

    /// Subscribe to audiobook list and progress changes. Stop detaches the listener.
    pub fn on_change(&mut self, #[args(change)] callback: Callback<JsonValue>) -> Stop {
        self.next += 1;
        let id = self.next;
        let rev = self.bridge.core.audiobooks.revision();
        callback.post(serde_json::json!({ "revision": rev }));
        self.listeners.0.borrow_mut().insert(id, callback);
        let listeners = self.listeners.clone();
        Stop::new(move || {
            listeners.0.borrow_mut().remove(&id);
        })
    }
}
