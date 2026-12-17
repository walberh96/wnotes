//! The command surface is written down in four places that must agree: the
//! handler (`lib.rs`), the permissions made of it (`build.rs`), what each
//! window may call (`capabilities/`), and what the UI invokes (`tauri.ts`).
//! A name missing from one of them is a command that silently fails in the
//! window, which no other test would see.

use std::collections::BTreeSet;

fn names_after(text: &str, marker: &str) -> BTreeSet<String> {
    text.split(marker)
        .skip(1)
        .filter_map(|rest| {
            let name: String =
                rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            (!name.is_empty()).then_some(name)
        })
        .collect()
}

fn allowed(capability: &str) -> BTreeSet<String> {
    let json: serde_json::Value = serde_json::from_str(capability).unwrap();
    json["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| p.as_str()?.strip_prefix("allow-"))
        .map(|name| name.replace('-', "_"))
        .collect()
}

#[test]
fn the_handler_the_permissions_the_capabilities_and_the_ui_name_the_same_commands() {
    let registered = names_after(include_str!("../src/lib.rs"), "commands::");
    let registered: BTreeSet<String> = registered
        .into_iter()
        .filter(|name| name.chars().all(|c| c.is_ascii_lowercase() || c == '_'))
        .filter(|name| !["library", "quit", "register_capture"].contains(&name.as_str()))
        .collect();
    assert!(registered.len() >= 40, "{registered:?}");

    let build = include_str!("../build.rs");
    let list = build.split("COMMANDS: &[&str] = &[").nth(1).unwrap().split("];").next().unwrap();
    let permitted = names_after(list, "\"");
    assert_eq!(permitted, registered, "build.rs and lib.rs disagree");

    let main = allowed(include_str!("../capabilities/main.json"));
    let capture = allowed(include_str!("../capabilities/capture.json"));
    assert_eq!(capture, BTreeSet::from(["capture_submit".to_string(), "capture_cancel".to_string()]));
    assert!(main.is_disjoint(&capture));
    let every: BTreeSet<String> = main.union(&capture).cloned().collect();
    assert_eq!(every, registered, "the capabilities and lib.rs disagree");

    // Everything `tauri.ts` invokes is a command the main window may call,
    // and every one of the main window's commands is invoked by it.
    let invoked = names_after(include_str!("../../src/core/tauri.ts"), "call(\"");
    assert_eq!(invoked, main, "tauri.ts and the main window's capability disagree");
}
