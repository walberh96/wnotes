/// Every command of the core. Naming them here makes each one a permission,
/// so a window can call only the commands its capability lists
/// (`capabilities/`): the capture window cannot open a vault.
const COMMANDS: &[&str] = &[
    "list_vaults",
    "create_vault",
    "open_vault",
    "open_with_recovery_key",
    "close_vault",
    "describe_vault",
    "set_password",
    "new_recovery_key",
    "add_vault",
    "move_vault",
    "forget_vault",
    "delete_vault",
    "put_notes",
    "put_folders",
    "remove_folders",
    "purge_notes",
    "put_settings",
    "list_versions",
    "read_version",
    "add_attachment",
    "get_settings",
    "set_settings",
    "backup_now",
    "list_backups",
    "restore_backup",
    "pick_folder",
    "pick_file",
    "pick_save",
    "read_import",
    "write_export",
    "write_shared",
    "read_shared",
    "ai_models",
    "ai_chat",
    "ai_stop",
    "check_update",
    "install_update",
    "notify",
    "open_external",
    "set_content_protected",
    "capture_submit",
    "capture_cancel",
    "quit",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to run tauri-build");
}
