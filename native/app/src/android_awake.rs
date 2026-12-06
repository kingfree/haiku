//! Android window helpers: keep-screen-on during playback and high-refresh display mode selection.
use nsh::{
    Components, NativeComponent,
    jni::{
        JNIEnv,
        objects::{GlobalRef, JObject, JObjectArray, JValue},
    },
};
use std::rc::Rc;

struct AndroidView(GlobalRef);

impl NativeComponent for AndroidView {
    fn view(&self) -> &GlobalRef {
        &self.0
    }
    fn set_prop(&mut self, _: &mut JNIEnv<'_>, _: &str, _: Option<&serde_json::Value>) {}
}

fn find_activity<'a>(env: &mut JNIEnv<'a>, start: &JObject<'a>) -> nsh::jni::errors::Result<Option<JObject<'a>>> {
    let activity_cls = env.find_class("android/app/Activity")?;
    let wrapper_cls = env.find_class("android/content/ContextWrapper")?;
    let mut current = env.new_local_ref(start)?;
    for _ in 0..8 {
        if current.is_null() {
            return Ok(None);
        }
        if env.is_instance_of(&current, &activity_cls)? {
            return Ok(Some(current));
        }
        if !env.is_instance_of(&current, &wrapper_cls)? {
            return Ok(None);
        }
        current = env
            .call_method(&current, "getBaseContext", "()Landroid/content/Context;", &[])?
            .l()?;
    }
    Ok(None)
}

fn request_high_refresh_rate<'a>(env: &mut JNIEnv<'a>, context: &JObject<'a>, view: &JObject<'_>) -> nsh::jni::errors::Result<()> {
    let Some(activity) = find_activity(env, context)? else {
        return Ok(());
    };
    let window = env
        .call_method(&activity, "getWindow", "()Landroid/view/Window;", &[])?
        .l()?;
    if window.is_null() {
        return Ok(());
    }
    let wm = env
        .call_method(&window, "getWindowManager", "()Landroid/view/WindowManager;", &[])?
        .l()?;
    let display = env
        .call_method(&wm, "getDefaultDisplay", "()Landroid/view/Display;", &[])?
        .l()?;
    if display.is_null() {
        return Ok(());
    }
    let current_mode = env
        .call_method(&display, "getMode", "()Landroid/view/Display$Mode;", &[])?
        .l()?;
    let cur_w = env.call_method(&current_mode, "getPhysicalWidth", "()I", &[])?.i()?;
    let cur_h = env.call_method(&current_mode, "getPhysicalHeight", "()I", &[])?.i()?;
    let modes_obj = env
        .call_method(&display, "getSupportedModes", "()[Landroid/view/Display$Mode;", &[])?
        .l()?;
    let modes = JObjectArray::from(modes_obj);
    let len = env.get_array_length(&modes)?;

    let mut best_id = 0_i32;
    let mut best_rate = 0.0_f32;
    for i in 0..len {
        let mode = env.get_object_array_element(&modes, i)?;
        let w = env.call_method(&mode, "getPhysicalWidth", "()I", &[])?.i()?;
        let h = env.call_method(&mode, "getPhysicalHeight", "()I", &[])?.i()?;
        if w != cur_w || h != cur_h {
            continue;
        }
        let rate = env.call_method(&mode, "getRefreshRate", "()F", &[])?.f()?;
        if rate > best_rate {
            best_rate = rate;
            best_id = env.call_method(&mode, "getModeId", "()I", &[])?.i()?;
        }
    }
    if best_id == 0 || best_rate <= 60.5 {
        return Ok(());
    }

    let attrs = env
        .call_method(&window, "getAttributes", "()Landroid/view/WindowManager$LayoutParams;", &[])?
        .l()?;
    env.set_field(&attrs, "preferredDisplayModeId", "I", JValue::Int(best_id))?;
    env.set_field(&attrs, "preferredRefreshRate", "F", JValue::Float(best_rate))?;
    env.call_method(
        &window,
        "setAttributes",
        "(Landroid/view/WindowManager$LayoutParams;)V",
        &[JValue::Object(&attrs)],
    )?;

    let sdk = env
        .get_static_field("android/os/Build$VERSION", "SDK_INT", "I")?
        .i()?;
    if sdk >= 35 {
        let decor = env
            .call_method(&window, "getDecorView", "()Landroid/view/View;", &[])?
            .l()?;
        if !decor.is_null() {
            let _ = env.call_method(&decor, "setRequestedFrameRate", "(F)V", &[JValue::Float(best_rate)]);
            if env.exception_check().unwrap_or(false) {
                let _ = env.exception_clear();
            }
        }
        let _ = env.call_method(view, "setRequestedFrameRate", "(F)V", &[JValue::Float(best_rate)]);
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
    }
    log::info!("Android display: requested mode {best_id} ({best_rate:.1} Hz)");
    Ok(())
}

pub(crate) fn register(components: &Components) {
    components.register(
        "haiku.AwakeView",
        Rc::new(|context| {
            let view = context
                .with_env(|env| {
                    let view = env.new_object(
                        "android/view/View",
                        "(Landroid/content/Context;)V",
                        &[JValue::Object(context.android_context().as_obj())],
                    )?;
                    env.call_method(&view, "setKeepScreenOn", "(Z)V", &[JValue::Bool(1)])?;
                    env.new_global_ref(view)
                })
                .expect("construct Android playback view");
            Box::new(AndroidView(view))
        }),
    );

    components.register(
        "haiku.HighRefreshView",
        Rc::new(|context| {
            let view = context
                .with_env(|env| {
                    let ctx = context.android_context();
                    let view = env.new_object(
                        "android/view/View",
                        "(Landroid/content/Context;)V",
                        &[JValue::Object(ctx.as_obj())],
                    )?;
                    if let Err(err) = request_high_refresh_rate(env, ctx.as_obj(), &view) {
                        log::warn!("Android high refresh rate request failed: {err}");
                        if env.exception_check().unwrap_or(false) {
                            let _ = env.exception_clear();
                        }
                    }
                    env.new_global_ref(view)
                })
                .expect("construct Android refresh rate view");
            Box::new(AndroidView(view))
        }),
    );
}
