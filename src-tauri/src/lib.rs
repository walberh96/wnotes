pub mod commands;
pub mod crypto;
pub mod library;
pub mod model;
pub mod session;
pub mod vault_file;
pub mod vaults;

use std::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(session::Session::default()))
        .invoke_handler(tauri::generate_handler![
            commands::list_vaults,
            commands::create_vault,
            commands::open_vault,
            commands::close_vault,
            commands::save_vault,
            commands::set_password,
            commands::rename_vault,
            commands::delete_vault,
            commands::restore_backup,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start WNotes");
}
