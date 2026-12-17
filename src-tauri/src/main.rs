// Keeps a console window from opening alongside the app on Windows release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    wnotes_lib::run()
}
