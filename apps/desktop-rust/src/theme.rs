use crate::service::Result;
use serde_json::Value;
use tao::{dpi::PhysicalSize, platform::windows::IconExtWindows, window::Icon};

pub fn init(origin: &str, test: bool) -> Result<String> {
    let theme: Value = serde_json::from_str(include_str!("../theme/anicode.json"))?;
    Ok(format!(
        "({})({}, {}, {}, {});",
        include_str!("preload.js"),
        serde_json::to_string(origin)?,
        theme,
        test,
        serde_json::to_string(concat!(
            include_str!("frame.css"),
            "\n",
            include_str!("usage.css")
        ))?
    ))
}

pub fn icon(size: u32) -> Result<Icon> {
    Ok(Icon::from_resource(1, Some(PhysicalSize::new(size, size)))?)
}

#[test]
fn stock_geometry_and_anicode_palette() -> Result<()> {
    let startup = init("http://127.0.0.1:37742", false)?;
    for marker in [
        "#080708",
        "#ffdaeb",
        "sidebarRowSelected",
        "terminalBackground",
    ] {
        assert!(startup.contains(marker), "{marker}");
    }
    assert!(!startup.contains("composer-shell"));
    assert!(!startup.contains("body::before"));
    for size in [16, 32, 64, 256] {
        icon(size)?;
    }
    Ok(())
}
