pub mod commands;
pub mod crypto;
pub mod device;
pub mod disk;
pub mod error;
pub mod fold;
pub mod format1;
pub mod keys;
pub mod library;
pub mod log;
pub mod model;
pub mod protocol;
pub mod session;
pub mod settings;
pub mod store;
pub mod vault_json;

use std::sync::Mutex;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(session::Session::default()))
        .register_uri_scheme_protocol(protocol::SCHEME, |context, request| {
            let session = context.app_handle().state::<Mutex<session::Session>>();
            protocol::answer(&session, &request)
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
        ])
        .build(tauri::generate_context!())
        .expect("failed to start WNotes")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // Quitting closes the vault too: its log is compacted, its key dropped.
                if let Ok(mut session) = app.state::<Mutex<session::Session>>().lock() {
                    session.close();
                }
            }
        });
}
