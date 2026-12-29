#![deny(unsafe_code)]

#[cfg(windows)]
use std::os::windows::{io::AsRawHandle, process::CommandExt};
use std::{
    env,
    fs::{self, File},
    io::{self, BufRead, BufReader},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};
use url::Url;
#[cfg(windows)]
use win32job::{ExtendedLimitInfo, Job};
#[cfg(target_os = "linux")]
use {
    rustix::process::{self, Pid, Signal},
    std::os::unix::{fs::DirBuilderExt, process::CommandExt},
};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[cfg(target_os = "linux")]
pub const VIEW_HOST_PID: &str = "ANICODE_VIEW_HOST_PID";

pub fn profile_home(check: bool, owner_pid: u32) -> Result<PathBuf> {
    if check {
        return Ok(env::temp_dir().join(format!("Anicode-Test-{owner_pid}")));
    }
    #[cfg(windows)]
    let home = PathBuf::from(
        env::var_os("LOCALAPPDATA").ok_or("Windows could not locate your local data folder.")?,
    )
    .join("Anicode");
    #[cfg(target_os = "linux")]
    let home = dirs::data_local_dir()
        .ok_or("Could not locate your local data folder.")?
        .join("anicode");
    Ok(home)
}

pub struct Profile {
    pub home: PathBuf,
    _lock: File,
}

impl Profile {
    pub fn open(home: PathBuf) -> Result<Self> {
        let mut dirs = fs::DirBuilder::new();
        #[cfg(target_os = "linux")]
        dirs.mode(0o700);
        dirs.recursive(true).create(&home)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(home.join("desktop.lock"))?;
        lock.try_lock()
            .map_err(|_| "This desktop profile is already open or locked.")?;
        Ok(Self { home, _lock: lock })
    }

    fn port(&self) -> Result<u16> {
        let file = self.home.join("port");
        let saved = fs::read_to_string(&file)
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .filter(|p| *p >= 1024)
            .unwrap_or(37742);
        let socket = TcpListener::bind(("127.0.0.1", saved))
            .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))?;
        let port = socket.local_addr()?.port();
        fs::write(file, port.to_string())?;
        Ok(port)
    }
}

pub fn same_origin(value: &str, origin: &str) -> bool {
    Url::parse(value).is_ok_and(|url| {
        url.scheme() == "http"
            && url.origin().ascii_serialization() == origin
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn startup_url(line: &str, origin: &str) -> Option<String> {
    let target = line.trim().strip_prefix("pairingUrl:")?.trim();
    let url = Url::parse(target).ok()?;
    (same_origin(target, origin)
        && url.path() == "/pair"
        && url.query().is_none()
        && !url.fragment()?.strip_prefix("token=")?.is_empty())
    .then(|| target.to_owned())
}

/// Most desktops own their service directly. With private Linux WebKit, the
/// host launcher owns the profile lock and service and supervises the window.
pub struct Desktop {
    pub home: PathBuf,
    pub origin: String,
    pub url: String,
    owner: Option<(Service, Profile)>,
}

impl Desktop {
    pub fn open(check: bool) -> Result<Self> {
        #[cfg(target_os = "linux")]
        if let Some(pid) = env::var_os(VIEW_HOST_PID) {
            use std::io::Read;
            let home = profile_home(check, pid.to_str().ok_or("Invalid host PID")?.parse()?)?;
            let port: u16 = fs::read_to_string(home.join("port"))?.trim().parse()?;
            let origin = format!("http://127.0.0.1:{port}");
            // Only a pairing URL for this profile's loopback service is accepted.
            let mut line = String::new();
            io::stdin().lock().take(8192).read_line(&mut line)?;
            let url = startup_url(&line, &origin).ok_or("Invalid local service pairing link")?;
            return Ok(Self {
                home,
                origin,
                url,
                owner: None,
            });
        }
        let home = profile_home(check, std::process::id())?;
        let profile = Profile::open(home.clone())?;
        let (service, url) = Service::start(&profile)?;
        Ok(Self {
            home,
            origin: service.origin.clone(),
            url,
            owner: Some((service, profile)),
        })
    }

    pub fn running(&mut self) -> io::Result<bool> {
        match &mut self.owner {
            Some((service, _)) => service.running(),
            None => Ok(true), // The host closes this window if its service exits.
        }
    }
}

pub struct Service {
    child: Child,
    #[cfg(windows)]
    _job: Job,
    pub origin: String,
}

impl Service {
    pub fn start(profile: &Profile) -> Result<(Self, String)> {
        let exe = env::current_exe()?;
        let runtime = exe
            .parent()
            .ok_or("Missing application folder")?
            .join("runtime");
        let entry = runtime.join("dist/bin.mjs");
        if !entry.is_file() || !runtime.join("dist/client/index.html").is_file() {
            return Err("Keep the runtime folder next to the Anicode executable. Extract the complete archive before launching.".into());
        }
        let port = profile.port()?;
        for provider in ["codex", "claude"] {
            fs::create_dir_all(profile.home.join("providers").join(provider))?;
        }
        let origin = format!("http://127.0.0.1:{port}");
        #[cfg(windows)]
        let job = {
            let mut limits = ExtendedLimitInfo::new();
            limits.limit_kill_on_job_close();
            Job::create_with_limit_info(&limits)?
        };
        let mut child = command(&runtime, &profile.home, port).spawn()?;
        #[cfg(windows)]
        if let Err(error) = job.assign_process(child.as_raw_handle() as isize) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error.into());
        }
        let stdout = child.stdout.take().ok_or("Missing local service output")?;
        let service = Self {
            child,
            #[cfg(windows)]
            _job: job,
            origin: origin.clone(),
        };
        let (send, recv) = mpsc::channel();
        // The official pairing link stays in this pipe and the local view, never in a log or argv.
        thread::spawn(move || {
            let mut lines = BufReader::new(stdout)
                .lines()
                .map_while(std::result::Result::ok);
            if let Some(url) = lines.find_map(|line| startup_url(&line, &origin)) {
                let _ = send.send(url);
            }
            drop(send);
            for _ in lines {}
        });
        let url = recv.recv_timeout(Duration::from_secs(75)).map_err(|_| "The local T3 service did not start. Check the runtime folder and profile permissions.")?;
        Ok((service, url))
    }

    pub fn running(&mut self) -> io::Result<bool> {
        Ok(self.child.try_wait()?.is_none())
    }
}

#[cfg(target_os = "linux")]
#[allow(unsafe_code)]
fn supervise(command: &mut Command) {
    let parent = process::getpid();
    command.process_group(0);
    // SAFETY: only the prctl and getppid syscalls run between fork and exec.
    // Check for parent loss before the signal was armed, too.
    unsafe {
        command.pre_exec(move || {
            process::set_parent_process_death_signal(Some(Signal::TERM))?;
            if process::getppid() != Some(parent) {
                return Err(io::ErrorKind::Interrupted.into());
            }
            Ok(())
        });
    }
}

fn command(runtime: &Path, home: &Path, port: u16) -> Command {
    let mut command = Command::new(runtime.join(format!("node{}", env::consts::EXE_SUFFIX)));
    let codex = home.join("providers/codex");
    // Discover Anicode's private release even if the global Codex shortcut belongs
    // to another install. Include the directories before the first install runs.
    let inherited = env::var_os("PATH").unwrap_or_default();
    let bins = [
        codex.join("bin"),
        codex.join("packages/standalone/current/bin"),
    ];
    // Ponytail hooks need node. Prefer an existing development toolchain when available.
    let paths = bins
        .into_iter()
        .chain(env::split_paths(&inherited))
        .chain([runtime.to_path_buf()]);
    if let Ok(path) = env::join_paths(paths) {
        command.env("PATH", path);
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    #[cfg(target_os = "linux")]
    {
        supervise(&mut command);
        command.env("CODEX_INSTALL_DIR", codex.join("bin"));
    }
    command
        .arg(runtime.join("dist/bin.mjs"))
        .args([
            "--mode",
            "web",
            "--host",
            "127.0.0.1",
            "--no-browser",
            "--port",
        ])
        .arg(port.to_string())
        .arg("--base-dir")
        .arg(home.join("data"))
        .current_dir(home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    for key in [
        "ELECTRON_RUN_AS_NODE",
        "NODE_OPTIONS",
        "VITE_DEV_SERVER_URL",
        "T3CODE_BOOTSTRAP_FD",
        "T3CODE_HOME",
        "T3CODE_CLI_PATH",
        "T3CODE_DESKTOP_HOST_SCOPE",
        "T3CODE_THREAD_ID",
        "T3CODE_LAN",
        "T3CODE_TAILSCALE_SERVE",
        "T3CODE_DEV_ALLOWED_ORIGINS",
        "T3CODE_AUTH_TOKEN",
        "CODEX_SQLITE_HOME",
        "CODEX_API_KEY",
        "OPENAI_API_KEY",
        "ACCESS_TOKEN",
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "CLAUDE_CODE_OAUTH_TOKEN",
    ] {
        command.env_remove(key);
    }
    // The service works in the profile folder, which must never become a coding project.
    command
        .env("T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD", "false")
        .env("CODEX_HOME", codex)
        .env("CLAUDE_CONFIG_DIR", home.join("providers/claude"));
    command
}

impl Drop for Service {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            #[cfg(target_os = "linux")]
            {
                // Let the service close its database and terminal sessions first.
                let group = Pid::from_child(&self.child);
                let _ = process::kill_process_group(group, Signal::TERM);
                for _ in 0..100 {
                    if let Ok(Some(_)) = self.child.try_wait() {
                        return;
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                let _ = process::kill_process_group(group, Signal::KILL);
            }
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accept_the_current_local_service() {
        let origin = "http://127.0.0.1:37742";
        let link = format!("{origin}/pair#token=example");
        assert_eq!(
            startup_url(&format!("  pairingUrl: {link}"), origin),
            Some(link)
        );
        for invalid in [
            "https://example.org/pair#token=fake",
            "http://127.0.0.1:37743/pair#token=fake",
            "http://127.0.0.1:37742/pair#token=",
            "http://127.0.0.1:37742/pair?token=example",
            "http://127.0.0.1:37742/other#token=example",
        ] {
            assert!(startup_url(&format!("pairingUrl: {invalid}"), origin).is_none());
        }
    }

    #[test]
    fn fresh_profile_does_not_use_host_accounts() {
        let root = Path::new(if cfg!(windows) {
            r"C:\Anicode"
        } else {
            "/tmp/Anicode"
        });
        let cmd = command(Path::new("runtime"), root, 37742);
        assert_eq!(
            cmd.get_program(),
            Path::new("runtime").join(format!("node{}", env::consts::EXE_SUFFIX))
        );
        let env: std::collections::HashMap<_, _> = cmd.get_envs().collect();
        let bins: Vec<_> =
            std::env::split_paths(env[std::ffi::OsStr::new("PATH")].unwrap()).collect();
        assert_eq!(bins.last().unwrap(), Path::new("runtime"));
        assert_eq!(
            bins[..2],
            [
                root.join("providers/codex/bin"),
                root.join("providers/codex/packages/standalone/current/bin"),
            ]
        );
        for (key, path) in [
            ("CODEX_HOME", "providers/codex"),
            ("CLAUDE_CONFIG_DIR", "providers/claude"),
        ] {
            assert_eq!(
                env[std::ffi::OsStr::new(key)],
                Some(root.join(path).as_os_str())
            );
        }
        for key in [
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "CLAUDE_CODE_OAUTH_TOKEN",
            "T3CODE_HOME",
        ] {
            assert_eq!(env[std::ffi::OsStr::new(key)], None);
        }
        assert!(cmd.get_args().any(|arg| arg == root.join("data")));
    }

    #[test]
    fn documents_outside_the_app_cannot_use_native_commands() {
        let origin = "http://127.0.0.1:37742";
        assert!(same_origin(&format!("{origin}/settings"), origin));
        for url in [
            "blob:http://127.0.0.1:37742/test",
            "http://other@127.0.0.1:37742/",
            "http://127.0.0.1:37743/",
            "file:///C:/test",
        ] {
            assert!(!same_origin(url, origin));
        }
    }

    #[test]
    fn profile_is_not_offered_as_a_project() {
        let cmd = command(Path::new("runtime"), Path::new("profile"), 37742);
        assert!(cmd.get_envs().any(
            |(key, value)| key == "T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD"
                && value == Some(std::ffi::OsStr::new("false"))
        ));
    }

    #[test]
    fn lock_releases_after_close() -> Result<()> {
        let path = env::temp_dir().join(format!("anicode-lock-{}", std::process::id()));
        let profile = Profile::open(path.clone())?;
        assert!(Profile::open(path.clone()).is_err());
        drop(profile);
        drop(Profile::open(path.clone())?);
        fs::remove_file(path.join("desktop.lock"))?;
        fs::remove_dir(path)?;
        Ok(())
    }
}
