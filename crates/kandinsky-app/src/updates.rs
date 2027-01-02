//! Windows updates. The webview can request a version, never a URL, a program
//! or a destination. Installation requires a native confirmation and Windows
//! still handles its own security prompts and interactive setup.
use anyhow::{ensure, Context, Result};
use kandinsky_core::platform::dirs::{app, Base};
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::os::windows::{ffi::OsStrExt, fs::OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const LATEST: &str = "https://api.github.com/repos/antimajorana/Kandinsky/releases/latest";
const DOWNLOAD: &str = "https://github.com/antimajorana/Kandinsky/releases/download";
const MAX_SIZE: u64 = 512 * 1024 * 1024;
static OWNER: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);

// Only the locked loopback core (including its assigned port) is trusted.
// Development and KANDINSKY_UI_URL overrides never receive this capability.
pub fn allow(application: &tauri::App, core: &str) -> tauri::Result<()> {
    // Only local vault editors may stage an update. Guests and web tabs never
    // receive access to downloads or Windows Explorer.
    application.add_capability(tauri::ipc::CapabilityBuilder::new("windows-updates")
        .local(false)
        .webview("main")
        .webview("vault-*")
        .remote(format!("{core}*"))
        .permission("allow-download-update")
        .permission("allow-cancel-update")
        .permission("allow-show-update")
        .permission("allow-install-update"))
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
}

fn version(raw: &str) -> Result<[u32; 3]> {
    let mut parts = raw.split('.');
    let mut result = [0; 3];
    for n in &mut result {
        let field = parts.next().context("missing component")?;
        *n = field.parse()?;
        ensure!(n.to_string() == field, "invalid version");
    }
    ensure!(parts.next().is_none(), "extra component");
    Ok(result)
}

fn filename(tag: &str, installed: &str) -> Result<String> {
    let raw = tag.strip_prefix('v').context("missing tag")?;
    let old = installed.split('-').next().unwrap_or_default();
    let next = version(raw)?;
    ensure!(next > version(old)? || (installed != old && raw == old), "expected a newer stable build");
    Ok(format!("Kandinsky_{raw}_x64-setup.exe"))
}

fn release_asset(release: Release, tag: &str, name: &str) -> Result<(u64, String)> {
    ensure!(release.tag_name == tag && !release.draft && !release.prerelease, "release changed");
    let mut found = release.assets.into_iter().filter(|a| a.name == name);
    let asset = found.next().context("missing installer")?;
    ensure!(found.next().is_none() && (1..=MAX_SIZE).contains(&asset.size), "unexpected installer");
    let sha = asset.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")).context("missing digest")?;
    ensure!(sha.len() == 64 && sha.bytes().all(|b| b.is_ascii_hexdigit()), "invalid digest");
    Ok((asset.size, sha.to_owned()))
}

fn check_manifest(bytes: &[u8], name: &str, sha: &str) -> Result<()> {
    ensure!(std::str::from_utf8(bytes)?.trim_end() == format!("{sha}  {name}"), "release checksum mismatch");
    Ok(())
}

fn allowed(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && matches!(url.host_str(), Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com"))
}

fn fetch_small(client: &Client, url: &str, max: u64) -> Result<Vec<u8>> {
    let mut bytes = vec![];
    client.get(url).send()?.error_for_status()?.take(max + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= max, "oversized release metadata");
    Ok(bytes)
}

fn copy_checked(mut input: impl Read, mut output: impl Write, size: u64, sha: &str, cancel: &AtomicBool) -> Result<()> {
    let mut hash = Sha256::new();
    let mut received = 0;
    let mut buf = vec![0; 128 * 1024];
    loop {
        ensure!(!cancel.load(Ordering::Acquire), "cancelled");
        let n = input.read(&mut buf)?;
        if n == 0 { break; }
        received += n as u64;
        ensure!(received <= size, "unexpected size");
        hash.update(&buf[..n]);
        output.write_all(&buf[..n])?;
    }
    ensure!(received == size && format!("{:x}", hash.finalize()) == sha, "installer mismatch");
    Ok(())
}

fn stage(dir: &Path, name: &str, source: impl Read, size: u64, sha: &str, cancel: &AtomicBool) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    copy_checked(source, &mut temp, size, sha, cancel)?;
    temp.as_file().sync_all()?;
    // Keep Internet Zone protections for both Windows setup and File Explorer.
    std::fs::write(zone_path(temp.path()), INTERNET_ZONE)?;
    ensure!(!cancel.load(Ordering::Acquire), "cancelled");
    temp.persist(dir.join(name))?;
    Ok(())
}

fn directory() -> PathBuf {
    app(Base::Cache).join("windows-updates")
}

const INTERNET_ZONE: &[u8] = b"[ZoneTransfer]\r\nZoneId=3\r\n";

fn zone_path(path: &Path) -> PathBuf {
    let mut zone = path.as_os_str().to_os_string();
    zone.push(":Zone.Identifier");
    zone.into()
}

// Keep the verified file open without share-write or share-delete until
// Windows has opened it. A metadata-only check would allow a stale receipt.
fn verified_file(path: &Path, sha: &str) -> Result<std::fs::File> {
    let meta = path.symlink_metadata()?;
    ensure!(meta.is_file() && (1..=MAX_SIZE).contains(&meta.len()), "invalid cached installer");
    let mut file = std::fs::OpenOptions::new().read(true).share_mode(1).open(path)?;
    let mut zone = vec![];
    std::fs::File::open(zone_path(path))?.take(256).read_to_end(&mut zone)?;
    ensure!(zone == INTERNET_ZONE, "missing Internet zone");
    copy_checked(&mut file, std::io::sink(), meta.len(), sha, &AtomicBool::new(false))?;
    Ok(file)
}

fn client(timeout: u64) -> Result<Client> {
    Ok(Client::builder()
        .user_agent("Kandinsky-Windows-Updates")
        .https_only(true)
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() <= 2 && allowed(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("unexpected redirect")
            }
        }))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(timeout))
        .build()?)
}

fn published(client: &Client, tag: &str, name: &str) -> Result<(u64, String)> {
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    let release = serde_json::from_slice(&fetch_small(client, LATEST, 2 * 1024 * 1024)?)?;
    let (size, sha) = release_asset(release, tag, name)?;
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    check_manifest(&fetch_small(client, &format!("{DOWNLOAD}/{tag}/SHA256SUMS.txt"), 4096)?, name, &sha)?;
    Ok((size, sha))
}

fn download(tag: &str) -> Result<String> {
    let name = filename(tag, env!("CARGO_PKG_VERSION"))?;
    let client = client(300)?;
    let (size, sha) = published(&client, tag, &name)?;
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    let dir = directory();
    if verified_file(&dir.join(&name), &sha).is_err() {
        ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
        let body = client.get(format!("{DOWNLOAD}/{tag}/{name}")).send()?.error_for_status()?;
        stage(&dir, &name, body, size, &sha, &CANCEL)?;
    }
    Ok(sha)
}

// A single owner covers both a download and the installation handoff.
// Drop releases it even if a background operation fails.
struct Operation;
impl Operation {
    fn begin(label: &str) -> Result<Self, String> {
        let mut owner = OWNER.lock().unwrap_or_else(|e| e.into_inner());
        if owner.is_some() {
            return Err("Update already in progress".into());
        }
        CANCEL.store(false, Ordering::Release);
        *owner = Some(label.to_owned());
        Ok(Self)
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        OWNER.lock().unwrap_or_else(|e| e.into_inner()).take();
    }
}

#[tauri::command]
pub async fn download_update(window: tauri::WebviewWindow, tag: String) -> Result<String, String> {
    let operation = Operation::begin(window.label())?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation;
        download(&tag)
    }).await;
    result.ok().and_then(Result::ok).ok_or_else(|| "Unable to verify update".into())
}

#[tauri::command]
pub fn cancel_update(window: tauri::WebviewWindow) {
    cancel_for(window.label());
}

pub fn cancel_for(label: &str) {
    let owner = OWNER.lock().unwrap_or_else(|e| e.into_inner());
    if owner.as_deref() == Some(label) {
        CANCEL.store(true, Ordering::Release);
    }
}

#[tauri::command]
pub async fn show_update(tag: String, sha: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let name = filename(&tag, env!("CARGO_PKG_VERSION"))?;
        let path = directory().join(name);
        verified_file(&path, &sha)?;
        let explorer = PathBuf::from(std::env::var_os("SystemRoot").context("missing Windows directory")?).join("explorer.exe");
        std::process::Command::new(explorer).arg("/select,").arg(path).spawn()?;
        Ok(())
    }).await.ok().and_then(Result::ok).ok_or_else(|| "Check the download again".into())
}

const INVALID: &str = "Check the download again";
const OTHER_WINDOWS: &str = "Close your other Kandinsky windows before installing the update.";
const LAUNCH_FAILED: &str = "Windows couldn’t open setup. Try again or choose Show in folder.";

fn can_install(window: &tauri::WebviewWindow) -> Result<(), String> {
    let windows = window.app_handle().windows();
    if windows.len() != 1 || !windows.contains_key(window.label()) {
        return Err(OTHER_WINDOWS.into());
    }
    if CANCEL.load(Ordering::Acquire) || !window.is_visible().unwrap_or(false) {
        return Err("Update cancelled. Reopen Settings and try again.".into());
    }
    Ok(())
}

fn approve(
    path: &Path,
    published: (u64, String),
    receipt: &str,
    confirm: impl FnOnce() -> bool,
) -> Result<Option<std::fs::File>, String> {
    let (size, digest) = published;
    if digest != receipt || !path.is_absolute() {
        return Err(INVALID.into());
    }
    let file = verified_file(path, &digest).map_err(|_| INVALID.to_owned())?;
    if file.metadata().map(|m| m.len()).ok() != Some(size) {
        return Err(INVALID.into());
    }
    Ok(confirm().then_some(file))
}

// Use the shell's ordinary interactive "open" operation on the STA thread.
// No executable, arguments, working directory or URL come from the webview.
// Silent NSIS modes can force other sessions to close, so never select one.
fn launch(window: &tauri::WebviewWindow, path: &Path) -> Result<bool, String> {
    can_install(window)?;
    let handle = window.hwnd().map_err(|_| LAUNCH_FAILED.to_owned())?;
    exit_after_launch(shell_open(handle.0, path), || window.app_handle().exit(0))
}

fn shell_open(parent: windows_sys::Win32::Foundation::HWND, path: &Path) -> isize {
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    use std::ptr::null;
    let name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let verb: Vec<u16> = "open".encode_utf16().chain([0]).collect();
    // SAFETY: the HWND belongs to the live parent or is null. The nul-terminated absolute
    // path remains allocated for the duration of this synchronous call.
    unsafe { ShellExecuteW(parent, verb.as_ptr(), name.as_ptr(), null(), null(), SW_SHOWNORMAL) as isize }
}

fn exit_after_launch(status: isize, quit: impl FnOnce()) -> Result<bool, String> {
    if status <= 32 {
        return Err(LAUNCH_FAILED.into());
    }
    quit();
    Ok(true)
}

#[tauri::command]
pub async fn install_update(window: tauri::WebviewWindow, tag: String, sha: String) -> Result<bool, String> {
    let operation = Operation::begin(window.label())?;
    tauri::async_runtime::spawn_blocking(move || {
        can_install(&window)?;
        let name = filename(&tag, env!("CARGO_PKG_VERSION")).map_err(|_| INVALID.to_owned())?;
        // Local storage cannot authorize execution. Always re-fetch the
        // latest stable release and checksum from the fixed repository.
        let asset = client(12).and_then(|http| published(&http, &tag, &name)).map_err(|e| {
            if e.is::<reqwest::Error>() || e.is::<std::io::Error>() {
                "Couldn’t reach GitHub to verify setup. Check your connection and try again.".to_string()
            } else {
                INVALID.to_string()
            }
        })?;
        let path = directory().join(name);
        if !matches!(path.components().next(), Some(std::path::Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_))) {
            return Err("Use Show in folder to install from this cache location.".to_owned());
        }
        can_install(&window)?;
        let Some(file) = approve(&path, asset, &sha, || {
            window.dialog()
                .message(format!("Install Kandinsky {tag}?\n\nKandinsky will close and Windows setup will open. Follow its prompts and choose Run Kandinsky on the final screen to reopen the app."))
                .title("Kandinsky update")
                .parent(&window)
                .buttons(MessageDialogButtons::OkCancelCustom("Quit and install".into(), "Cancel".into()))
                .blocking_show()
        })? else {
            return Ok(false);
        };
        let (send, receive) = std::sync::mpsc::channel();
        let owner = window.clone();
        window.run_on_main_thread(move || {
            let _guard = (operation, file);
            let _ = send.send(launch(&owner, &path));
        }).map_err(|_| LAUNCH_FAILED.to_string())?;
        receive.recv().map_err(|_| LAUNCH_FAILED.to_string())?
    }).await.map_err(|_| LAUNCH_FAILED.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn asset() -> Asset {
        Asset { name: "test.exe".into(), size: 5, digest: Some(format!("sha256:{}", "a".repeat(64))) }
    }

    #[test]
    fn only_a_newer_stable_tag_and_expected_asset_are_accepted() {
        assert_eq!(filename("v1.10.0", "1.9.9").unwrap(), "Kandinsky_1.10.0_x64-setup.exe");
        assert_eq!(filename("v2.0.0", "1.5.0").unwrap(), "Kandinsky_2.0.0_x64-setup.exe");
        assert!(filename("v1.5.0", "2.0.0").is_err());
        for bad in ["v1.0.0", "v1.1.0", "v1.2.0-beta.3", "v1.3.0/extra", "v1.03.1", "v1.9.4.0", "v1.2.3?"] {
            assert!(filename(bad, "1.1.0").is_err());
        }
        let release = || Release { tag_name: "v1.2.0".into(), prerelease: false, draft: false, assets: vec![asset()] };
        assert!(release_asset(release(), "v1.2.0", "test.exe").is_ok());
        assert!(release_asset(Release { draft: true, ..release() }, "v1.2.0", "test.exe").is_err());
        assert!(release_asset(Release { assets: vec![asset(), asset()], ..release() }, "v1.2.0", "test.exe").is_err());
        assert!(release_asset(release(), "v1.3.0", "test.exe").is_err());
        assert!(allowed(&Url::parse("https://release-assets.githubusercontent.com/file").unwrap()));
        assert!(!allowed(&Url::parse("https://example.org/file").unwrap()));
        assert!(!allowed(&Url::parse("http://release-assets.githubusercontent.com/file").unwrap()));
        assert!(check_manifest(b"abc  test.exe\n", "test.exe", "abc").is_ok());
        assert!(check_manifest(b"abc  other.exe\n", "test.exe", "abc").is_err());
    }

    #[test]
    fn refused_windows_launch_does_not_close_the_editor() {
        let mut exits = 0;
        for error in [0, 2, 5, 31, 32] {
            assert_eq!(exit_after_launch(error, || exits += 1).unwrap_err(), LAUNCH_FAILED);
        }
        assert_eq!(exits, 0);
        assert!(exit_after_launch(33, || exits += 1).unwrap());
        assert_eq!(exits, 1);
    }

    #[test]
    fn windows_shell_handoff_starts_the_selected_executable_without_arguments() {
        // A local stand-in exercises the OS handoff without installing software or
        // accepting a security prompt on behalf of a user.
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("probe.rs");
        let exe = dir.path().join("Kandinsky test – probe.exe");
        let marker = exe.with_extension("ok");
        std::fs::write(&source, r#"
            fn main() {
                let path = std::env::current_exe().unwrap();
                std::fs::write(path.with_extension("tmp"), std::env::args_os().count().to_string()).unwrap();
                std::fs::rename(path.with_extension("tmp"), path.with_extension("ok")).unwrap();
            }
        "#).unwrap();
        let status = std::process::Command::new("rustc")
            .current_dir(dir.path()).arg(source).arg("-o").arg(&exe).status().unwrap();
        assert!(status.success());
        let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(&exe).unwrap();
        let opened = shell_open(std::ptr::null_mut(), &exe);
        drop(held);
        assert!(opened > 32, "ShellExecuteW returned {opened}");
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        while !marker.is_file() {
            assert!(std::time::Instant::now() < deadline, "Windows did not run the probe");
            std::thread::sleep(Duration::from_millis(50));
        }
        // The probe can still be exiting when its output appears.
        while std::fs::remove_file(&exe).is_err() {
            assert!(std::time::Instant::now() < deadline, "Windows did not release the probe");
            std::thread::sleep(Duration::from_millis(50));
        }
        assert_eq!(std::fs::read_to_string(marker).unwrap(), "1");
    }

    #[test]
    fn setup_checks_the_published_file_and_consent_and_holds_a_read_lock() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.exe");
        let data = b"sample";
        let sha = format!("{:x}", Sha256::digest(data));
        let asset = || (6, sha.clone());
        let stop = AtomicBool::new(false);
        let unexpected = || -> bool { panic!("invalid downloads must not reach consent") };
        assert!(approve(&path, asset(), &sha, unexpected).is_err());
        stage(dir.path(), "sample.exe", &data[..], 6, &sha, &stop).unwrap();
        assert!(approve(&path, asset(), "bad", unexpected).is_err());
        assert!(approve(&path, (7, sha.clone()), &sha, unexpected).is_err());
        assert!(approve(&path, asset(), &sha, || false).unwrap().is_none());
        let held = approve(&path, asset(), &sha, || true).unwrap().unwrap();
        assert!(std::fs::write(&path, b"tamper").is_err());
        drop(held);
        std::fs::write(zone_path(&path), b"").unwrap();
        assert!(approve(&path, asset(), &sha, unexpected).is_err());
        std::fs::write(zone_path(&path), INTERNET_ZONE).unwrap();
        std::fs::write(&path, b"tamper").unwrap();
        assert!(approve(&path, asset(), &sha, unexpected).is_err());
    }

    #[test]
    fn failed_cancelled_or_truncated_downloads_leave_nothing_and_a_changed_file_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let data = b"sample";
        let sha = format!("{:x}", Sha256::digest(data));
        let stop = AtomicBool::new(false);
        for bad in [b"broken".as_slice(), b"short", b"too long"] {
            assert!(stage(dir.path(), "sample.exe", bad, 6, &sha, &stop).is_err());
        }
        assert!(stage(dir.path(), "sample.exe", &data[..], 6, &sha, &AtomicBool::new(true)).is_err());
        assert_eq!(dir.path().read_dir().unwrap().count(), 0);
        stage(dir.path(), "sample.exe", &data[..], 6, &sha, &stop).unwrap();
        let path = dir.path().join("sample.exe");
        verified_file(&path, &sha).unwrap();
        assert!(std::fs::read_to_string(dir.path().join("sample.exe:Zone.Identifier")).unwrap().contains("ZoneId=3"));
        std::fs::write(&path, b"edited").unwrap();
        assert!(verified_file(&path, &sha).is_err());
    }
}
