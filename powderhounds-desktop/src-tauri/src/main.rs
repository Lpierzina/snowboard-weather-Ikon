#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem, Submenu},
    webview::NewWindowResponse,
    Manager, WebviewUrl, WebviewWindowBuilder,
};

const MAIN_WINDOW: &str = "main";
const GAME_ENTRY: &str = "powderhounds/index.html";

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let fullscreen =
                MenuItem::with_id(app, "fullscreen", "Toggle Fullscreen", true, Some("F11"))?;
            let quit =
                MenuItem::with_id(app, "quit", "Quit PowderHounds", true, Some("CmdOrCtrl+Q"))?;
            let game = Submenu::with_items(app, "Game", true, &[&fullscreen, &quit])?;
            app.set_menu(Menu::with_items(app, &[&game])?)?;

            WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App(GAME_ENTRY.into()))
                .title("PowderHounds")
                .inner_size(1280.0, 800.0)
                .min_inner_size(800.0, 540.0)
                .center()
                .use_https_scheme(true)
                // Tauri serves embedded files through its app origin; there is no local server.
                .on_navigation(|url| {
                    matches!(
                        (url.scheme(), url.host_str()),
                        ("tauri", Some("localhost")) | ("https", Some("tauri.localhost"))
                    )
                })
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "fullscreen" => {
                if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                    if let Ok(fullscreen) = window.is_fullscreen() {
                        if let Err(error) = window.set_fullscreen(!fullscreen) {
                            eprintln!("Could not toggle fullscreen: {error}");
                        }
                    }
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("PowderHounds could not start its desktop window");
}
