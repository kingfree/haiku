//! The Dock icon chosen in Settings (`appIcon`). macOS shows it while the app runs; the bundle keeps
//! the packaged icon (`vinyl`), which Finder, Launchpad and a pinned Dock tile show while it is closed.
use nsh_core::prelude::*;

/// The icons Settings offers, as `(id, macOS-shaped artwork)`. The first is the packaged icon.
pub(crate) static ICONS: [(&str, &[u8]); 4] = [
    ("vinyl", include_bytes!("../../../../assets/app-icons/vinyl.png")),
    ("headphones", include_bytes!("../../../../assets/app-icons/headphones.png")),
    ("moon", include_bytes!("../../../../assets/app-icons/moon.png")),
    ("cassette", include_bytes!("../../../../assets/app-icons/cassette.png")),
];

/// The artwork for a setting value; an unknown id falls back to the packaged icon.
pub(crate) fn artwork(id: &str) -> &'static [u8] {
    ICONS.iter().find(|(name, _)| *name == id).unwrap_or(&ICONS[0]).1
}

/// Applies the setting now and whenever it changes.
pub(crate) fn initialize(bridge: std::rc::Rc<crate::core::CoreBridge>) {
    let settings = bridge.settings;
    let applied = std::cell::RefCell::new(None::<String>);
    effect(move || {
        let id = settings.get().app_icon;
        if applied.borrow().as_deref() == Some(id.as_str()) {
            return;
        }
        haiku_macos::system::set_app_icon(Some(artwork(&id)));
        *applied.borrow_mut() = Some(id);
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_icon_is_a_png_and_unknown_ids_fall_back_to_the_packaged_one() {
        for (_, bytes) in super::ICONS {
            assert!(bytes.starts_with(b"\x89PNG"));
        }
        assert_eq!(super::artwork("nope").as_ptr(), super::ICONS[0].1.as_ptr());
        assert_eq!(super::artwork("moon").as_ptr(), super::ICONS[2].1.as_ptr());
    }
}
