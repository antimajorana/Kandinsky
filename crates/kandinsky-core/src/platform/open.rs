//! Opening things outside Kandinsky: a folder in the system's file manager, a URL in the system's browser.
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
fn explorer_select(abs: &Path) -> Command {
    use std::os::windows::process::CommandExt;
    // explorer.exe parses `/select,` itself and rejects a leading quote before `/select` (which `Command::arg`
    // emits for paths with spaces) as well as verbatim `\\?\` prefixes; quoting only the plain path also keeps
    // commas inside the path intact.
    let mut a = std::ffi::OsString::from("/select,\"");
    a.push(kandinsky_text::paths::plain(abs));
    a.push("\"");
    let mut c = Command::new("explorer");
    c.raw_arg(a);
    c
}

#[cfg(windows)]
fn wide_nul(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn shell_open_url(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let op = wide_nul("open");
    let target = wide_nul(url);
    let rc = unsafe {
        ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL)
    } as isize;
    if rc > 32 {
        Ok(())
    } else {
        Err(format!("could not open {url}: ShellExecuteW returned {rc}"))
    }
}

/// Shows `abs` in the system's file manager, selected where the OS can. Err: nothing could open it, in words.
pub fn reveal(abs: &Path) -> Result<(), String> {
    if !abs.exists() {
        return Err(format!("path does not exist: {}", kandinsky_text::paths::plain(abs).display()));
    }
    if cfg!(test) || crate::env::var_os("NO_BROWSER").is_some() {
        return Ok(()); // tests never touch the user's desktop
    }
    #[cfg(windows)]
    {
        // explorer's exit code is 1 even when it worked: only missing paths and spawn failures can be observed here
        explorer_select(abs).spawn().map(|_| ()).map_err(|e| format!("explorer did not start: {e}"))
    }
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open").arg("-R").arg(abs).status().map_err(|e| format!("open -R did not start: {e}"))?;
        return if status.success() { Ok(()) } else { Err(format!("open -R exited with {status}")) };
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let folder = || if abs.is_dir() { abs.to_path_buf() } else { abs.parent().unwrap_or(abs).to_path_buf() };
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
}

/// Opens `url` in the system's browser (or the program the OS gives that kind of link).
pub fn url(url: &str) -> Result<(), String> {
    if crate::env::var_os("NO_BROWSER").is_some() {
        return Ok(()); // tests never touch the user's desktop
    }
    #[cfg(windows)]
    {
        // ShellExecuteW takes the URL verbatim with no explorer.exe comma or quote parsing and reports failures (<= 32).
        shell_open_url(url)
    }
    #[cfg(not(windows))]
    {
        let mut cmd = if cfg!(target_os = "macos") {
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reveal_rejects_missing_path() {
        let missing = std::env::temp_dir().join("kandinsky-nonexistent-reveal-target-948271.md");
        let _ = std::fs::remove_file(&missing);
        let err = reveal(&missing).expect_err("missing path must return Err");
        assert!(err.contains("does not exist"), "unexpected error: {err}");
    }

    #[cfg(windows)]
    #[test]
    fn explorer_select_quotes_path_only_and_strips_verbatim_prefix() {
        use std::ffi::OsStr;
        let with_space = explorer_select(Path::new(r"C:\v\scratch\Long note.md"));
        assert_eq!(with_space.get_args().collect::<Vec<_>>(), [OsStr::new(r#"/select,"C:\v\scratch\Long note.md""#)]);

        let with_comma = explorer_select(Path::new(r"C:\v\a,b.md"));
        assert_eq!(with_comma.get_args().collect::<Vec<_>>(), [OsStr::new(r#"/select,"C:\v\a,b.md""#)]);

        let verbatim = explorer_select(Path::new(r"\\?\C:\v\x y.md"));
        assert_eq!(verbatim.get_args().collect::<Vec<_>>(), [OsStr::new(r#"/select,"C:\v\x y.md""#)]);
    }

    #[cfg(windows)]
    #[test]
    fn shell_url_encoding_preserves_commas_and_spaces() {
        for raw in ["https://example.org/a,b?x=1&y=2", "mailto:a@example.org?subject=Hello world"] {
            let wide = wide_nul(raw);
            assert_eq!(wide.last().copied(), Some(0));
            let decoded = String::from_utf16(&wide[..wide.len() - 1]).unwrap();
            assert_eq!(decoded, raw);
        }
    }
}
