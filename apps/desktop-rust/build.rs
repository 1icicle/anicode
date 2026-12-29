use std::{env, path::PathBuf, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    println!("cargo:rerun-if-changed=brand/anicode.ico");
    println!("cargo:rerun-if-changed=brand/anicode.rc");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("missing Cargo output directory"));
    let msvc = env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    let asset = out.join(if msvc { "anicode.res" } else { "anicode.o" });
    let mut cmd = if msvc {
        let mut cmd = Command::new("rc.exe");
        cmd.arg("/nologo")
            .arg("/fo")
            .arg(&asset)
            .arg("brand/anicode.rc");
        cmd
    } else {
        let mut cmd = Command::new(if cfg!(target_os = "linux") {
            "x86_64-w64-mingw32-windres"
        } else {
            "windres"
        });
        cmd.args(["-i", "brand/anicode.rc", "-O", "coff", "-o"])
            .arg(&asset);
        cmd
    };
    assert!(
        cmd.status()
            .expect("Windows resource compiler required")
            .success()
    );
    println!("cargo:rustc-link-arg={}", asset.display());
}
