//! Windows updates. The webview can request a version, never a URL, a program
//! or a destination. Windows still handles the user's decision to run setup.
use anyhow::{ensure, Context, Result};
use kandinsky_core::platform::dirs::{app, Base};
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::Manager;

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
        .permission("allow-show-update"))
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
    // Keep Internet Zone protections when File Explorer opens the download.
    let mut zone = temp.path().as_os_str().to_os_string();
    zone.push(":Zone.Identifier");
    std::fs::write(zone, b"[ZoneTransfer]\r\nZoneId=3\r\n")?;
    ensure!(!cancel.load(Ordering::Acquire), "cancelled");
    temp.persist(dir.join(name))?;
    Ok(())
}

fn directory() -> PathBuf {
    app(Base::Cache).join("windows-updates")
}

fn verified_file(path: &Path, sha: &str) -> Result<()> {
    let meta = path.symlink_metadata()?;
    ensure!(meta.is_file() && (1..=MAX_SIZE).contains(&meta.len()), "invalid cached installer");
    copy_checked(std::fs::File::open(path)?, std::io::sink(), meta.len(), sha, &AtomicBool::new(false))
}

fn download(tag: &str) -> Result<String> {
    let name = filename(tag, env!("CARGO_PKG_VERSION"))?;
    let client = Client::builder()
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
        .timeout(Duration::from_secs(300))
        .build()?;
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    let release = serde_json::from_slice(&fetch_small(&client, LATEST, 2 * 1024 * 1024)?)?;
    let (size, sha) = release_asset(release, tag, &name)?;
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    check_manifest(&fetch_small(&client, &format!("{DOWNLOAD}/{tag}/SHA256SUMS.txt"), 4096)?, &name, &sha)?;
    ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
    let dir = directory();
    if verified_file(&dir.join(&name), &sha).is_err() {
        ensure!(!CANCEL.load(Ordering::Acquire), "cancelled");
        let body = client.get(format!("{DOWNLOAD}/{tag}/{name}")).send()?.error_for_status()?;
        stage(&dir, &name, body, size, &sha, &CANCEL)?;
    }
    Ok(sha)
}

#[tauri::command]
pub async fn download_update(window: tauri::WebviewWindow, tag: String) -> Result<String, String> {
    {
        let mut owner = OWNER.lock().unwrap_or_else(|e| e.into_inner());
        if owner.is_some() {
            return Err("Update already in progress".into());
        }
        CANCEL.store(false, Ordering::Release);
        *owner = Some(window.label().to_owned());
    }
    let result = tauri::async_runtime::spawn_blocking(move || download(&tag)).await;
    OWNER.lock().unwrap_or_else(|e| e.into_inner()).take();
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

#[cfg(test)]
mod tests {
    use super::*;
    fn asset() -> Asset {
        Asset { name: "test.exe".into(), size: 5, digest: Some(format!("sha256:{}", "a".repeat(64))) }
    }

    #[test]
    fn only_a_newer_stable_tag_and_expected_asset_are_accepted() {
        assert_eq!(filename("v1.10.0", "1.9.9").unwrap(), "Kandinsky_1.10.0_x64-setup.exe");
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
