//! Android releases a view's keep-screen-on request automatically when it leaves the window.
use nsh::{Components, NativeComponent, jni::{JNIEnv, objects::{GlobalRef, JValue}}};
use std::rc::Rc;

struct AwakeView(GlobalRef);

impl NativeComponent for AwakeView {
    fn view(&self) -> &GlobalRef { &self.0 }
    fn set_prop(&mut self, _: &mut JNIEnv<'_>, _: &str, _: Option<&serde_json::Value>) {}
}

pub(crate) fn register(components: &Components) {
    components.register("haiku.AwakeView", Rc::new(|context| {
        let view = context.with_env(|env| {
            let view = env.new_object("android/view/View", "(Landroid/content/Context;)V",
                &[JValue::Object(context.android_context().as_obj())])?;
            env.call_method(&view, "setKeepScreenOn", "(Z)V", &[JValue::Bool(1)])?;
            env.new_global_ref(view)
        }).expect("construct Android playback view");
        Box::new(AwakeView(view))
    }));
}
