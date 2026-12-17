pub mod ai;
pub mod backup;
pub mod clocks;
pub mod commands;
pub mod crypto;
pub mod device;
pub mod disk;
pub mod error;
pub mod export;
pub mod fold;
pub mod format1;
pub mod grants;
pub mod import;
pub mod keys;
pub mod library;
pub mod log;
pub mod model;
pub mod protocol;
pub mod session;
pub mod settings;
pub mod share;
pub mod store;
pub mod vault_json;
pub mod watch;

use std::sync::Mutex;

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    // A debug build runs beside the installed app: it is not its second launch.
    if !cfg!(debug_assertions) {
        // First, so a second launch stops here and shows the first's window.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window(commands::MAIN) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }
    builder
        .plugin(
            // Size and place only: the title bar is each system's config's to decide.
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_denylist(&[commands::CAPTURE])
                .with_filename(if cfg!(debug_assertions) {
                    ".window-state-dev.json"
                } else {
                    ".window-state.json"
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            // No window leaves the app's own pages, whatever its page asks for.
            tauri::plugin::Builder::<tauri::Wry>::new("stay-home")
                .on_navigation(|webview, url| commands::stays_home(url, webview.config().build.dev_url.as_ref()))
                .build(),
        )
        .manage(Mutex::new(session::Session::default()))
        .manage(commands::Picked(Mutex::new(grants::Grants::at_start(
            cfg!(debug_assertions),
            std::env::var(grants::DEV_GRANT).ok(),
        ))))
        .manage(commands::Watch::default())
        .manage(commands::Ai::default())
        .manage(commands::FoundUpdate::default())
        .manage(commands::Quitting::default())
        .register_uri_scheme_protocol(protocol::SCHEME, |context, request| {
            let session = context.app_handle().state::<Mutex<session::Session>>();
            protocol::answer(&session, context.webview_label(), &request)
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                app.set_menu(commands::menu(app.handle())?)?;
                app.on_menu_event(|app, event| {
                    if event.id() == commands::QUIT_ITEM {
                        commands::request_quit(app);
                    }
                });
            }
            if let Ok(library) = commands::library(app.handle()) {
                let shortcut = settings::get(&library.config).capture_shortcut;
                commands::register_capture(app.handle(), &shortcut);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_vaults,
            commands::create_vault,
            commands::open_vault,
            commands::open_with_recovery_key,
            commands::close_vault,
            commands::describe_vault,
            commands::set_password,
            commands::new_recovery_key,
            commands::add_vault,
            commands::move_vault,
            commands::forget_vault,
            commands::delete_vault,
            commands::put_notes,
            commands::put_folders,
            commands::remove_folders,
            commands::purge_notes,
            commands::put_settings,
            commands::list_versions,
            commands::read_version,
            commands::add_attachment,
            commands::get_settings,
            commands::set_settings,
            commands::backup_now,
            commands::list_backups,
            commands::restore_backup,
            commands::pick_folder,
            commands::pick_file,
            commands::pick_save,
            commands::read_import,
            commands::write_export,
            commands::write_shared,
            commands::read_shared,
            commands::ai_models,
            commands::ai_chat,
            commands::ai_stop,
            commands::check_update,
            commands::install_update,
            commands::notify,
            commands::open_external,
            commands::set_content_protected,
            commands::capture_submit,
            commands::capture_cancel,
            commands::quit,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start WNotes")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                commands::close_at_exit(app);
            }
        });
}
