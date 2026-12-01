//! JNI is registered on the application class loaded by Android's app class loader.
use super::{
    media_mobile::dispatch,
    media_session::{Snapshot, transport},
};
use haiku_playback::{Command, Status};
use nsh::jni::{
    JNIEnv, NativeMethod,
    objects::{GlobalRef, JClass, JObject, JString, JValue},
};
use std::sync::OnceLock;

extern "system" fn event(mut env: JNIEnv, _: JClass, name: JString, value: f64) {
    let Ok(name) = env.get_string(&name) else {
        return;
    };
    let name: String = name.into();
    let command = match name.as_str() {
        "notifications" => {
            haiku_services::downloader::runtime().spawn(nsh::permissions::request(&[
                "android.permission.POST_NOTIFICATIONS",
            ]));
            return;
        }
        "interrupt" => Command::Interrupt,
        "gain" => Command::EndInterruption(true),
        "duck" => Command::Duck(true),
        "unduck" => Command::Duck(false),
        kind => match transport(kind, Some(value)) {
            Some(command) => command,
            None => return,
        },
    };
    dispatch(command);
}

pub(super) fn update(snapshot: Option<Snapshot>) {
    static SERVICE: OnceLock<GlobalRef> = OnceLock::new();
    let result = nsh::with_env(|env| {
        // ndk-context owns this global reference for the lifetime of the Android host.
        let context = unsafe { JObject::from_raw(ndk_context::android_context().context().cast()) };
        if SERVICE.get().is_none() {
            let loader = env
                .call_method(&context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
                .l()?;
            let name = env.new_string("cc.zsakvo.haiku.HaikuPlaybackService")?;
            let class = JClass::from(
                env.call_method(
                    loader,
                    "loadClass",
                    "(Ljava/lang/String;)Ljava/lang/Class;",
                    &[(&name).into()],
                )?
                .l()?,
            );
            env.register_native_methods(
                &class,
                &[NativeMethod {
                    name: "event".into(),
                    sig: "(Ljava/lang/String;D)V".into(),
                    fn_ptr: event as *mut _,
                }],
            )?;
            let _ = SERVICE.set(env.new_global_ref(&class)?);
        }
        let active = snapshot
            .as_ref()
            .is_some_and(|s| matches!(s.status, Status::Loading | Status::Playing));
        let payload = match snapshot {
            Some(snapshot) => JObject::from(
                env.new_string(serde_json::to_string(&snapshot.at_delivery()).unwrap())?,
            ),
            None => JObject::null(),
        };
        env.call_static_method(
            SERVICE.get().unwrap(),
            "publish",
            "(Landroid/content/Context;Ljava/lang/String;Z)V",
            &[
                (&context).into(),
                (&payload).into(),
                JValue::Bool(active.into()),
            ],
        )?;
        Ok(())
    });
    if let Err(error) = result {
        log::warn!("Android media session: {error}");
    }
}
