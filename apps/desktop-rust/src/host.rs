#![deny(unsafe_code)]

// With a private WebKitGTK installation only the window needs /usr overlaid.
// Launch the command service as the desktop user, just as on native GTK.
use anicode_service::{Profile, Result, Service, VIEW_HOST_PID, profile_home};
use std::{
    env,
    io::Write,
    process::{Command, Stdio},
    thread,
    time::Duration,
};

fn main() -> Result<()> {
    let exe = env::current_exe()?;
    let app = exe.parent().ok_or("Missing application folder")?;
    let check = env::args_os().any(|a| a == "--smoke-test");
    let pid = std::process::id();
    let profile = Profile::open(profile_home(check, pid)?)?;
    let (mut service, url) = Service::start(&profile)?;
    let mut window = Command::new("bwrap")
        .args([
            "--die-with-parent",
            "--dev-bind",
            "/",
            "/",
            "--overlay-src",
            "/usr",
            "--overlay-src",
        ])
        .arg(app.join("webkit/usr"))
        .args(["--ro-overlay", "/usr", "--"])
        .arg(app.join("anicode"))
        .args(env::args_os().skip(1))
        .env(VIEW_HOST_PID, pid.to_string())
        .stdin(Stdio::piped())
        .spawn()?;

    // The pairing token never appears on the command line, in the environment or on disk.
    writeln!(
        window.stdin.take().ok_or("Missing window pipe")?,
        "pairingUrl: {url}"
    )?;
    loop {
        if let Some(status) = window.try_wait()? {
            return if status.success() {
                Ok(())
            } else {
                Err("The Anicode window stopped unexpectedly.".into())
            };
        }
        if !service.running()? {
            let _ = window.kill();
            let _ = window.wait();
            return Err("The local Anicode service stopped. Restart the app to reconnect.".into());
        }
        thread::sleep(Duration::from_millis(250));
    }
}
