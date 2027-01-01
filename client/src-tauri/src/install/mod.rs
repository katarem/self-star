//! Installs a downloaded APK on Android. Other systems update through the updater plugin.

use tauri::plugin::TauriPlugin;
use tauri::{Runtime, plugin::Builder};

/// Kotlin class of the install plugin, in the app's own package.
#[cfg(target_os = "android")]
const ANDROID_PACKAGE: &str = "io.github.katarem.selfstar";
#[cfg(target_os = "android")]
const ANDROID_CLASS: &str = "InstallPlugin";

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("app-install")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin(ANDROID_PACKAGE, ANDROID_CLASS)?;
            Ok(())
        })
        .build()
}
