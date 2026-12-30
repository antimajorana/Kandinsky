//! Opening things outside Kandinsky: a folder in the system's file manager, a URL in the system's browser.
use std::path::Path;
use std::process::Command;

/// Shows `abs` in the system's file manager, selected where the OS can. Err: nothing could open it, in words.
pub fn reveal(abs: &Path) -> Result<(), String> {
    if crate::env::var_os("NO_BROWSER").is_some() {
        return Ok(()); // tests never touch the user's desktop
    }
    let folder = || if abs.is_dir() { abs.to_path_buf() } else { abs.parent().unwrap_or(abs).to_path_buf() };
    if cfg!(windows) {
        // explorer's exit code is 1 even when it worked: only a failure to start counts
        let mut arg = std::ffi::OsString::from("/select,");
        arg.push(abs);
        return Command::new("explorer").arg(arg).spawn().map(|_| ()).map_err(|e| format!("explorer did not start: {e}"));
    }
    if cfg!(target_os = "macos") {
        return Command::new("open").arg("-R").arg(abs).status().map(|_| ()).map_err(|e| format!("open -R did not start: {e}"));
    }
    // the freedesktop file manager interface (Dolphin, Nautilus, Thunar… answer it) shows the item selected
    let uri = format!("file://{}", abs.display());
    let dbus = Command::new("dbus-send")
        .args(["--session", "--dest=org.freedesktop.FileManager1", "--type=method_call", "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems"])
        .arg(format!("array:string:{uri}"))
        .arg("string:")
        .status();
    if matches!(dbus, Ok(s) if s.success()) {
        return Ok(());
    }
    Command::new("xdg-open")
        .arg(folder())
        .spawn()
        .map(|_| ())
        .map_err(|_| "no file manager answered, and xdg-open (xdg-utils) is not installed to open the folder".to_string())
}

/// Opens `url` in the system's browser (or the program the OS gives that kind of link).
pub fn url(url: &str) -> Result<(), String> {
    if crate::env::var_os("NO_BROWSER").is_some() {
        return Ok(()); // tests never touch the user's desktop
    }
    let mut cmd = if cfg!(windows) {
        // `explorer <url>` hands it to the default handler; `cmd /c start` would parse `&` in the URL
        let mut c = Command::new("explorer");
        c.arg(url);
        c
    } else if cfg!(target_os = "macos") {
        let mut c = Command::new("open");
        c.arg(url);
        c
    } else {
        let mut c = Command::new("xdg-open");
        c.arg(url);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|e| format!("could not open {url}: {e}"))
}

/// Only these installed applications can receive an explicit browser request. No executable, argument list,
/// or protocol handler comes from a page, the vault, or PATH.
#[derive(Clone, Copy, Debug, Eq, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Browser {
    Vivaldi,
    Firefox,
    Chrome,
    Edge,
}

impl Browser {
    #[cfg(windows)]
    fn executable(self) -> Option<std::path::PathBuf> {
        let path = match self {
            Self::Vivaldi => r"Vivaldi\Application\vivaldi.exe",
            Self::Firefox => r"Mozilla Firefox\firefox.exe",
            Self::Chrome => r"Google\Chrome\Application\chrome.exe",
            Self::Edge => r"Microsoft\Edge\Application\msedge.exe",
        };
        let local = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from);
        ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(std::path::PathBuf::from)
            .chain(local.iter().flat_map(|dir| [dir.clone(), dir.join("Programs")]))
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join(path))
            .find(|exe| exe.is_file())
    }

    #[cfg(not(windows))]
    fn executable(self) -> Option<std::path::PathBuf> {
        None
    }

    pub(crate) fn installed() -> Vec<Self> {
        [Self::Vivaldi, Self::Firefox, Self::Chrome, Self::Edge].into_iter().filter(|b| b.executable().is_some()).collect()
    }

    /// The URL is the single argument. Require an absolute web URL even if a future caller skips the HTTP guard.
    pub(crate) fn open(self, address: &str) -> Result<(), String> {
        let link = browser_link(address).ok_or("Choose a web address without sign-in credentials.")?;
        let exe = self.executable().ok_or("This browser could not be found. Choose another browser in Files & Links.")?;
        if crate::env::var_os("NO_BROWSER").is_some() {
            return Ok(());
        }
        Command::new(exe).arg(link.as_str()).spawn().map(|_| ()).map_err(|e| format!("Could not start the browser: {e}"))
    }
}

fn browser_link(address: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(address).ok()?;
    (matches!(url.scheme(), "http" | "https") && url.has_host() && url.username().is_empty() && url.password().is_none()).then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_known_browser_and_a_web_address() {
        for b in [Browser::Vivaldi, Browser::Firefox, Browser::Chrome, Browser::Edge] {
            let id = serde_json::to_value(b).unwrap();
            assert_eq!(serde_json::from_value::<Browser>(id).unwrap(), b);
        }
        for id in ["some.exe", "/bin/sh", "vivaldi --private", "system"] {
            assert!(serde_json::from_value::<Browser>(serde_json::json!(id)).is_err());
        }
        for url in ["--private-window", "file:///test", "mailto:a@example.org", "javascript:void(0)", "https://a:b@example.org", "https://"] {
            assert!(browser_link(url).is_none());
        }
        let url = "https://example.org/a?x=1&y=two#section";
        assert_eq!(browser_link(url).unwrap().as_str(), url);
    }
}
