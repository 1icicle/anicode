#![cfg_attr(windows, windows_subsystem = "windows")]
#![deny(unsafe_code)]

use anicode_service as service;
#[cfg(windows)]
mod shell;
mod theme;

use serde::{Deserialize, Serialize};
use service::{Desktop, Result, same_origin};
use std::{
    env, fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::run_return::EventLoopExtRunReturn,
    window::{Fullscreen, ResizeDirection, Theme, WindowBuilder},
};
use url::Url;
use wry::{NewWindowResponse, WebContext, WebViewBuilder};
#[cfg(target_os = "linux")]
use {tao::platform::unix::WindowExtUnix, wry::WebViewBuilderExtUnix};
#[cfg(windows)]
use {tao::platform::windows::WindowBuilderExtWindows, wry::WebViewBuilderExtWindows};

const TITLE: &str = "Anicode";
#[derive(Serialize, Deserialize)]
struct Preferences {
    width: u32,
    height: u32,
    maximized: bool,
    zoom: i32,
}

impl Preferences {
    fn read(path: &Path) -> Self {
        let mut state = fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Self>(&bytes).ok())
            .unwrap_or(Self {
                width: 1280,
                height: 820,
                maximized: false,
                zoom: 100,
            });
        state.width = state.width.clamp(720, 6144);
        state.height = state.height.clamp(480, 4096);
        state.zoom = state.zoom.clamp(60, 200);
        state
    }

    fn save(&self, path: &Path) -> Result<()> {
        let temp = path.with_extension("tmp");
        fs::write(&temp, serde_json::to_vec(self)?)?;
        fs::rename(temp, path)?;
        Ok(())
    }
}

enum Action {
    Shortcut(String),
    Title(String),
    Request(Request),
}

#[derive(Deserialize)]
#[serde(tag = "action", deny_unknown_fields)]
enum Request {
    PickFolder { id: u32, initial: Option<String> },
    OpenExternal { id: u32, url: String },
    TakeWorkspace { id: u32 },
}

fn launch_workspace(input: Option<PathBuf>) -> Result<Option<PathBuf>> {
    let Some(raw) = input else { return Ok(None) };
    let path = std::path::absolute(raw)?;
    if path.to_str().and_then(local_directory).is_none() || !path.is_dir() {
        return Err("Open Anicode with a local project folder or without arguments.".into());
    }
    Ok(Some(path))
}

#[cfg(windows)]
fn local_directory(raw: &str) -> Option<&Path> {
    use std::path::{Component, Prefix};
    let path = Path::new(raw);
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return None;
    };
    (matches!(prefix.kind(), Prefix::Disk(_)) && path.is_absolute() && !raw.contains('\0'))
        .then_some(path)
}

#[cfg(target_os = "linux")]
fn local_directory(raw: &str) -> Option<&Path> {
    let path = Path::new(raw);
    (path.is_absolute() && !raw.contains('\0')).then_some(path)
}

fn resize_direction(command: &str) -> Option<ResizeDirection> {
    use ResizeDirection::*;
    Some(match command {
        "resize-n" => North,
        "resize-ne" => NorthEast,
        "resize-e" => East,
        "resize-se" => SouthEast,
        "resize-s" => South,
        "resize-sw" => SouthWest,
        "resize-w" => West,
        "resize-nw" => NorthWest,
        _ => return None,
    })
}

fn external_link(value: &str) -> bool {
    Url::parse(value).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn open_link(value: &str) {
    if external_link(value) {
        let _ = open::that_detached(value);
    }
}

fn show_error(message: &str) {
    rfd::MessageDialog::new()
        .set_title(TITLE)
        .set_level(rfd::MessageLevel::Error)
        .set_description(message)
        .show();
}

fn main() {
    let check = env::args_os().any(|a| a == "--smoke-test");
    if let Err(error) = run(check) {
        if check {
            eprintln!("{error}");
        } else {
            show_error(&error.to_string());
        }
        std::process::exit(1);
    }
}

fn run(check: bool) -> Result<()> {
    // The host, WebView2 and the local service inherit a single outer job. The
    // service's separate kill-on-close job must never own the UI or external apps.
    #[cfg(windows)]
    let group = shell::register();
    let mut desktop = Desktop::open(check)?;
    let mut workspace = if check {
        let demo = desktop.home.join("Anicode empty project");
        fs::create_dir_all(&demo)?;
        launch_workspace(Some(demo))?
    } else {
        launch_workspace(env::args_os().nth(1).map(PathBuf::from))?
    };
    let pref_file = desktop.home.join("window.json");
    let mut prefs = Preferences::read(&pref_file);
    let mut event_loop = EventLoopBuilder::<Action>::with_user_event().build();
    let builder = WindowBuilder::new()
        .with_title(TITLE)
        .with_theme(Some(Theme::Dark))
        .with_decorations(false)
        .with_inner_size(LogicalSize::new(prefs.width, prefs.height))
        .with_min_inner_size(LogicalSize::new(720, 480))
        .with_window_icon(Some(theme::icon(32)?))
        .with_maximized(prefs.maximized && !check)
        .with_visible(false);
    #[cfg(windows)]
    let builder = builder
        .with_undecorated_shadow(true)
        .with_taskbar_icon(Some(theme::icon(64)?));
    let window = builder.build(&event_loop)?;
    let storage = if cfg!(windows) { "WebView2" } else { "WebKit" };
    let mut context = WebContext::new(Some(desktop.home.join(storage)));
    let source = desktop.origin.clone();
    let local = source.clone();
    let trusted = source.clone();
    let events = event_loop.create_proxy();
    let titles = events.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(&desktop.url)
        .with_background_color((8, 7, 8, 255))
        .with_initialization_script(theme::init(&source, check)?)
        .with_document_title_changed_handler(move |title| {
            let _ = titles.send_event(Action::Title(title));
        })
        .with_navigation_handler(move |target| {
            if same_origin(&target, &local) {
                return true;
            }
            open_link(&target);
            false
        })
        .with_new_window_req_handler(move |target, _| {
            if same_origin(&target, &trusted) || target == "about:blank" {
                NewWindowResponse::Allow
            } else {
                open_link(&target);
                NewWindowResponse::Deny
            }
        })
        .with_ipc_handler(move |request| {
            if request.body().len() > 32768 || !same_origin(&request.uri().to_string(), &source) {
                return;
            }
            if request.body().starts_with('{') {
                if let Ok(value) = serde_json::from_str::<Request>(request.body()) {
                    let _ = events.send_event(Action::Request(value));
                }
            } else if request.body().len() <= 24 {
                let _ = events.send_event(Action::Shortcut(request.into_body()));
            }
        });
    #[cfg(windows)]
    let view = builder.with_theme(wry::Theme::Dark).build(&window)?;
    // Embedding in Tao's GTK container works with both Wayland and X11.
    #[cfg(target_os = "linux")]
    let view = builder.build_gtk(window.default_vbox().ok_or("Missing GTK container")?)?;
    view.zoom(f64::from(prefs.zoom) / 100.)?;
    // Use the same visible surface for smoke tests so both engines perform normal
    // rendering, focus and layout while we exercise the desktop controls.
    window.set_visible(true);
    let _ = view.focus();
    let mut rendered = false;
    let mut frame_state = None;
    let deadline = Instant::now() + Duration::from_secs(90);
    let mut stopped = false;
    let mut next_poll = Instant::now() + Duration::from_secs(2);
    event_loop.run_return(|event, _, control| {
        *control = ControlFlow::WaitUntil(next_poll);
        if Instant::now() >= next_poll {
            if !matches!(desktop.running(), Ok(true)) {
                stopped = true;
                *control = ControlFlow::Exit;
                return;
            }
            if check && Instant::now() > deadline {
                *control = ControlFlow::Exit;
                return;
            }
            next_poll = Instant::now() + Duration::from_secs(2);
            *control = ControlFlow::WaitUntil(next_poll);
        }
        let state = (window.is_maximized(), window.fullscreen().is_some());
        if frame_state != Some(state) || matches!(&event, Event::UserEvent(Action::Shortcut(s)) if s == "ready") {
            frame_state = Some(state);
            let _ = view.evaluate_script(&format!(
                "window.dispatchEvent(new CustomEvent('anicode-frame',{{detail:{{maximized:{},fullscreen:{}}}}}))",
                state.0, state.1
            ));
        }
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control = ControlFlow::Exit,
            Event::WindowEvent {
                event: WindowEvent::Resized(size),
                ..
            } if !window.is_minimized() && window.fullscreen().is_none() => {
                prefs.maximized = window.is_maximized();
                if !prefs.maximized && size.width > 0 && size.height > 0 {
                    let logical = size.to_logical::<u32>(window.scale_factor());
                    prefs.width = logical.width;
                    prefs.height = logical.height;
                }
            }
            Event::UserEvent(Action::Title(title)) => {
                if !title.is_empty() && !title.contains("token=") && !title.contains("://") {
                    let label = title.replace("T3 Code (Beta)", TITLE).replace("T3 Code", TITLE);
                    window.set_title(&label);
                }
            }
            Event::UserEvent(Action::Request(request)) => {
                let (id, result) = match request {
                    Request::TakeWorkspace {id} => (id, serde_json::json!(workspace.take())),
                    Request::PickFolder { id, initial } => {
                        let mut picker = rfd::FileDialog::new().set_parent(&window);
                        if let Some(path) = initial.as_deref().and_then(local_directory) {
                            picker = picker.set_directory(path);
                        }
                        let selected = picker.pick_folder().map(|p| p.to_string_lossy().into_owned());
                        (id, serde_json::json!(selected))
                    }
                    Request::OpenExternal { id, url } => {
                        let opened = external_link(&url) && open::that_detached(&url).is_ok();
                        (id, serde_json::json!(opened))
                    }
                };
                if view.url().is_ok_and(|url| same_origin(&url, &desktop.origin)) {
                    let _ = view.evaluate_script(&format!(
                        "window.dispatchEvent(new CustomEvent('anicode-reply',{{detail:[{id},{result}]}}))"
                    ));
                }
            }
            Event::UserEvent(Action::Shortcut(command)) => match command.as_str() {
                message if check && message.starts_with("test:") => {
                    fs::write(desktop.home.join("step.txt"), message).ok();
                    if message == "test:desktop-only" {
                        *control = ControlFlow::Exit;
                    }
                }
                "rendered" if check => {
                    rendered = true;
                    *control = ControlFlow::Exit;
                }
                "close" => *control = ControlFlow::Exit,
                "minimize" => window.set_minimized(true),
                "reveal" => {
                    window.set_minimized(false);
                    window.set_focus();
                }
                "maximize" if !state.1 => window.set_maximized(!state.0),
                "drag" if !state.1 => {
                    let _ = window.drag_window();
                }
                "reload" => {
                    let _ = view.reload();
                }
                "larger" | "smaller" | "reset" => {
                    prefs.zoom = match command.as_str() {
                        "larger" => prefs.zoom + 10,
                        "smaller" => prefs.zoom - 10,
                        _ => 100,
                    }
                    .clamp(60, 200);
                    let _ = view.zoom(f64::from(prefs.zoom) / 100.);
                }
                "fullscreen" => window.set_fullscreen(
                    window
                        .fullscreen()
                        .is_none()
                        .then_some(Fullscreen::Borderless(None)),
                ),
                value if !state.0 && !state.1 => {
                    if let Some(direction) = resize_direction(value) {
                        let _ = window.drag_resize_window(direction);
                    }
                }
                _ => {}
            },
            _ => {}
        }
    });
    #[cfg(windows)]
    if check && rendered {
        shell::check_group(&group?)?;
    }
    drop(view);
    drop(desktop);
    if stopped {
        return Err("The local T3 service stopped. Restart the app to reconnect.".into());
    }
    if check && !rendered {
        return Err("The desktop did not render a paired Anicode workspace in time.".into());
    }
    prefs.save(&pref_file)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_open_a_project_when_explicitly_requested() -> Result<()> {
        assert!(launch_workspace(None)?.is_none());
        assert!(launch_workspace(Some(PathBuf::from("Cargo.toml"))).is_err());
        assert!(
            launch_workspace(Some(PathBuf::from(".")))?
                .unwrap()
                .is_dir()
        );
        Ok(())
    }
    #[test]
    fn folder_hints_only_accept_absolute_disk_paths() {
        #[cfg(windows)]
        assert!(local_directory(r"C:\Users\Example").is_some());
        #[cfg(target_os = "linux")]
        {
            assert!(local_directory("/home/user/A project").is_some());
            assert!(local_directory("/home/invalid\0path").is_none());
            assert!(local_directory(r"C:\Users\Example").is_none());
        }
        for path in [
            r"\\remote\share",
            r"..\project",
            "C:relative",
            r"\\?\C:\test",
            "https://example.com",
        ] {
            assert_eq!(local_directory(path), None);
        }
        assert!(serde_json::from_str::<Request>(r#"{"action":"Run","id":42}"#).is_err());
    }

    #[test]
    fn resize_edges_are_distinct() {
        let edges = ["n", "ne", "e", "se", "s", "sw", "w", "nw"]
            .map(|s| resize_direction(&format!("resize-{s}")).unwrap());
        for (index, edge) in edges.iter().enumerate() {
            assert!(!edges[..index].contains(edge));
        }
        assert!(resize_direction("maximize").is_none());
    }
    #[test]
    fn web_links_only() {
        assert!(external_link("https://example.com/docs"));
        for other in [
            "file:///C:/example",
            "javascript:void(0)",
            "data:,",
            "example",
            "https://user:password@example.com",
        ] {
            assert!(!external_link(other));
        }
    }
}
