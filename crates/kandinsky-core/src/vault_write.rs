//! The one place the core changes files on disk (docs/refactor/REFACTOR-vault-write.md).
//!
//! Vault content goes through the top-level functions, which ask the vault's [`WriteGuard`] first (the mirror's
//! lease, docs/design/DESIGN-mirror-v2.md §2) and tell it the new content's hash after. Per-device state that is
//! never synced goes through [`cache`]; files outside every vault (~/.config, ~/.local/state, secrets) through
//! [`outside`]. Neither asks the guard. Raw `std::fs` writes elsewhere are a clippy error (crates/kandinsky-core/clippy.toml).
#![allow(clippy::disallowed_methods)] // the funnel itself

use crate::{Error, Result, Workspace};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

/// SHA-256 of a file's bytes: the version the mirror's lease table keeps per path. Hex on the wire.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct ContentHash(pub [u8; 32]);

impl ContentHash {
    pub fn of(bytes: &[u8]) -> Self {
        Self(Sha256::digest(bytes).into())
    }
    pub fn to_hex(&self) -> String {
        self.0.iter().map(|b| format!("{b:02x}")).collect()
    }
    pub fn from_hex(s: &str) -> Option<Self> {
        if s.len() != 64 || !s.is_ascii() {
            return None;
        }
        let mut out = [0u8; 32];
        for (i, b) in out.iter_mut().enumerate() {
            *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()?;
        }
        Some(Self(out))
    }
}

impl std::fmt::Debug for ContentHash {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "ContentHash({})", self.to_hex())
    }
}

impl serde::Serialize for ContentHash {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_hex())
    }
}

impl<'de> serde::Deserialize<'de> for ContentHash {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        Self::from_hex(&s).ok_or_else(|| serde::de::Error::custom(format!("not a SHA-256 hex digest: {s}")))
    }
}

/// What a change does to `rel` (vault-relative, `/`-separated).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WriteKind {
    /// Replace (or make) the file's whole content.
    Write,
    /// Make the file only if there is none.
    Create,
    /// Add bytes at the end (a log, a capture inbox).
    Append,
    /// Move `rel` (a file or a folder) to `to`.
    Rename { to: String },
    /// Delete the file.
    Remove,
    /// Delete the folder and everything in it.
    RemoveDir,
    /// Make the folder (and its parents).
    Mkdir,
}

/// Asked before every change to a vault's content and told after it. `before` refusing stops the change.
pub trait WriteGuard: Send + Sync {
    /// `current`: the hash of the file on disk now (`None`: absent, or a folder).
    fn before(&self, rel: &str, kind: &WriteKind, current: Option<ContentHash>) -> Result<()>;
    /// `new`: the hash of what is on disk now (`None` after a removal, or for a folder).
    fn after(&self, rel: &str, kind: &WriteKind, new: Option<ContentHash>);
    /// `before` allowed the change but it failed: what `before` took is handed back (a lease would stay held otherwise).
    fn abort(&self, _rel: &str, _kind: &WriteKind) {}
}

/// The default: every write allowed, nothing to tell.
pub struct NoGuard;

impl WriteGuard for NoGuard {
    fn before(&self, _: &str, _: &WriteKind, _: Option<ContentHash>) -> Result<()> {
        Ok(())
    }
    fn after(&self, _: &str, _: &WriteKind, _: Option<ContentHash>) {}
}

/// Guards by canonical vault root. Process-wide rather than in `Workspace`, so a write reached through a bare root
/// path (many modules take `root: &Path`) or a freshly opened `Workspace` is still guarded.
static GUARDS: RwLock<Vec<(PathBuf, Arc<dyn WriteGuard>)>> = RwLock::new(Vec::new());

impl Workspace {
    /// Every later change to this vault's files (by any `Workspace` on the same root) asks `guard`.
    pub fn set_write_guard(&self, guard: Arc<dyn WriteGuard>) {
        let mut g = GUARDS.write().unwrap_or_else(|e| e.into_inner());
        g.retain(|(r, _)| r != self.root());
        g.push((self.root().to_path_buf(), guard));
    }
    /// Back to [`NoGuard`].
    pub fn clear_write_guard(&self) {
        clear_guard(self.root());
    }
}

/// The vault at `root` unguarded, with or without its `Workspace` at hand (a guest closed while requests may still hold
/// its state: guest.rs `forget`).
pub fn clear_guard(root: &Path) {
    GUARDS.write().unwrap_or_else(|e| e.into_inner()).retain(|(r, _)| r != root);
}

/// The guard of the vault holding `abs`, with that vault's root; `None` when no vault there has one (the common
/// case, which then costs no hashing).
fn guard_of(abs: &Path) -> Option<(Arc<dyn WriteGuard>, PathBuf)> {
    let guards = GUARDS.read().unwrap_or_else(|e| e.into_inner());
    if guards.is_empty() {
        return None;
    }
    let find = |p: &Path| {
        guards.iter().filter(|(root, _)| p.starts_with(root)).max_by_key(|(root, _)| root.as_os_str().len()).cloned()
    };
    find(abs).or_else(|| find(&canonical(abs)?)).map(|(root, g)| (g, root))
}

/// `abs` through its deepest existing ancestor's canonical path (a symlink, `..`, a non-canonical root).
fn canonical(abs: &Path) -> Option<PathBuf> {
    let base = abs.ancestors().find(|a| a.exists())?;
    Some(crate::paths::real(base).ok()?.join(abs.strip_prefix(base).ok()?))
}

/// `abs` relative to `root`, `/`-separated; the absolute path when it is elsewhere.
fn rel_of(root: &Path, abs: &Path) -> String {
    crate::paths::rel_path(root, abs)
        .or_else(|| crate::paths::rel_path(root, &canonical(abs)?))
        .unwrap_or_else(|| abs.to_string_lossy().into_owned())
}

fn hash_file(abs: &Path) -> Result<Option<ContentHash>> {
    if abs.is_dir() {
        return Ok(None);
    }
    match std::fs::read(abs) {
        Ok(bytes) => Ok(Some(ContentHash::of(&bytes))),
        // a folder has no content hash; Windows refuses reading one as "Access is denied", not IsADirectory
        Err(e) if matches!(e.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::IsADirectory) || abs.is_dir() => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// The hash of `rel` as it is on disk; `None` when there is no such file.
pub fn disk_hash(ws: &Workspace, rel: &str) -> Result<Option<ContentHash>> {
    hash_file(&ws.resolve(rel)?)
}

/// Runs `op` (the IO of one change to `abs`) between the guard's `before` and `after`. `hashed` is where the content
/// is afterwards (the destination of a move); `None` when nothing is left to hash.
fn run<T>(abs: &Path, kind: impl FnOnce(&dyn Fn(&Path) -> String) -> WriteKind, hashed: Option<&Path>, op: impl FnOnce() -> Result<T>) -> Result<T> {
    let out = run_guarded(abs, kind, hashed, op);
    // after the IO, failed or not: the note index walks again on its next request (vault_changes.rs)
    crate::vault_changes::touched(abs);
    if let Some(to) = hashed.filter(|to| *to != abs) {
        crate::vault_changes::touched(to);
    }
    out
}

fn run_guarded<T>(abs: &Path, kind: impl FnOnce(&dyn Fn(&Path) -> String) -> WriteKind, hashed: Option<&Path>, op: impl FnOnce() -> Result<T>) -> Result<T> {
    let Some((guard, root)) = guard_of(abs) else { return op() };
    let rel = rel_of(&root, abs);
    let kind = kind(&|p| rel_of(&root, p));
    guard.before(&rel, &kind, hash_file(abs)?)?;
    let done = op().and_then(|out| match hashed {
        Some(p) if p.is_file() => Ok((out, hash_file(p)?)),
        _ => Ok((out, None)),
    });
    match done {
        Ok((out, new)) => {
            guard.after(&rel, &kind, new);
            Ok(out)
        }
        Err(e) => {
            guard.abort(&rel, &kind);
            Err(e)
        }
    }
}

/// A change made by something else (an outside program: `gio trash`, `git`), still asked of and told to the guard.
pub fn guarded<T>(abs: &Path, kind: WriteKind, op: impl FnOnce() -> Result<T>) -> Result<T> {
    let hashed = matches!(kind, WriteKind::Write | WriteKind::Create | WriteKind::Append).then_some(abs);
    run(abs, |_| kind, hashed, op)
}

/// [`guarded`] for an outside program that changes several files at once (git restoring, reverting a hunk, pulling):
/// every path's lease taken, one after the other, and all held while `op` runs.
pub fn guarded_all<T>(mut abs: Vec<PathBuf>, kind: WriteKind, op: impl FnOnce() -> Result<T>) -> Result<T> {
    abs.sort();
    abs.dedup();
    fn nest<T>(abs: &[PathBuf], kind: &WriteKind, op: impl FnOnce() -> Result<T>) -> Result<T> {
        match abs.split_first() {
            None => op(),
            Some((first, rest)) => guarded(first, kind.clone(), || nest(rest, kind, op)),
        }
    }
    nest(&abs, &kind, op)
}

/// Read `abs` as text, change it with `edit`, and [`write`] the result, with no other `modify` of the same file in this
/// process in between: two ticks at once on one note would each write back the text without the other's. A text
/// `edit` leaves unchanged is not written.
pub fn modify(abs: &Path, edit: impl FnOnce(&str) -> Result<String>) -> Result<()> {
    let one = path_lock(abs);
    let _held = one.lock().unwrap_or_else(|e| e.into_inner());
    let text = std::fs::read_to_string(abs)?;
    let next = edit(&text)?;
    if next != text {
        write_checked(abs, next.as_bytes(), None, Some(&text))?;
    }
    Ok(())
}

/// `op` with `abs`'s [`modify`] lock held: a check of the file and a write that depends on it (a save on top of the
/// mtime the editor read) with no `modify` or `append` of that file in between.
pub fn locked<T>(abs: &Path, op: impl FnOnce() -> Result<T>) -> Result<T> {
    let one = path_lock(abs);
    let _held = one.lock().unwrap_or_else(|e| e.into_inner());
    op()
}

/// The lock of one file's [`modify`]: kept while someone holds it, then dropped from the table.
fn path_lock(abs: &Path) -> std::sync::Arc<std::sync::Mutex<()>> {
    static LOCKS: crate::key_lock::KeyLocks = crate::key_lock::KeyLocks::new();
    LOCKS.get(abs)
}

/// Replace `abs` atomically (a temporary file beside it renamed into place); parents made, permissions kept.
pub fn write(abs: &Path, bytes: &[u8]) -> Result<()> {
    run(abs, |_| WriteKind::Write, Some(abs), || raw::atomic(abs, raw::Replace::Always, |f| Ok(f.write_all(bytes)?)).map(|_| ()))
}

/// Recheck the version after staging the new bytes, including any retry of a busy Windows file.
pub(crate) fn write_checked(abs: &Path, bytes: &[u8], original: Option<&std::fs::Metadata>, expected: Option<&str>) -> Result<()> {
    run(abs, |_| WriteKind::Write, Some(abs), || {
        raw::atomic(abs, raw::Replace::Checked { original, expected }, |f| Ok(f.write_all(bytes)?)).map(|_| ())
    })
}

// Compare in chunks so restoring a large drawing does not need another full copy.
fn same_contents(path: &std::path::Path, mut expected: &[u8]) -> std::io::Result<bool> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut buf = [0; 16 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 { return Ok(expected.is_empty()); }
        let Some(rest) = expected.strip_prefix(&buf[..n]) else { return Ok(false) };
        expected = rest;
    }
}

/// A folder of Kandinsky's own that is not the vault's history (caches, local copies of remote files): it carries a
/// `.gitignore` of `*`, written once, so git and the Git pane leave it out without the vault's own rules.
pub fn ignored_folder(dir: &Path, why: &str) -> Result<()> {
    let ignore = dir.join(".gitignore");
    if !ignore.exists() {
        write(&ignore, format!("# {why}: not part of the vault's history\n*\n").as_bytes())?;
    }
    Ok(())
}

/// [`write`] with the content streamed in by `fill` (a download); an error from `fill` leaves the old file as it was.
pub fn write_with(abs: &Path, fill: impl FnOnce(&mut std::fs::File) -> Result<()>) -> Result<()> {
    run(abs, |_| WriteKind::Write, Some(abs), || raw::atomic(abs, raw::Replace::Always, fill).map(|_| ()))
}

/// Whether [`create`] made the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub enum Created {
    New,
    /// A file of that name was there (kept as it was).
    Taken,
}

/// Make `abs` with `bytes` only if there is no such file, atomically (two writers never both "create" it).
pub fn create(abs: &Path, bytes: &[u8]) -> Result<Created> {
    run(abs, |_| WriteKind::Create, Some(abs), || raw::atomic(abs, raw::Replace::IfAbsent, |f| Ok(f.write_all(bytes)?)))
}

/// Add `bytes` at the end of `abs` (made, with its parents, when missing).
/// Under the file's [`modify`] lock: an append never lands between a `modify`'s read and its write (and is lost).
pub fn append(abs: &Path, bytes: &[u8]) -> Result<()> {
    let one = path_lock(abs);
    let _held = one.lock().unwrap_or_else(|e| e.into_inner());
    run(abs, |_| WriteKind::Append, Some(abs), || raw::append(abs, bytes))
}

/// Move a file or folder; the destination's parents are made. Replaces a file at `to` (as `rename(2)`): callers that
/// need to preserve the destination use [`rename_new`].
pub fn rename(from: &Path, to: &Path) -> Result<()> {
    run(from, |rel| WriteKind::Rename { to: rel(to) }, Some(to), || raw::rename(from, to))
}

/// Move only if the destination does not exist, atomically at the filesystem boundary.
pub fn rename_new(from: &Path, to: &Path) -> Result<()> {
    run(from, |rel| WriteKind::Rename { to: rel(to) }, Some(to), || raw::rename_new(from, to))
}

/// Copy a file's bytes to `to` (replacing it; parents made).
pub fn copy(from: &Path, to: &Path) -> Result<()> {
    run(to, |_| WriteKind::Write, Some(to), || raw::copy(from, to))
}

/// `to` becomes a hard link to `from` when the filesystem allows, else a copy (an untouched original kept for free).
pub fn link_or_copy(from: &Path, to: &Path) -> Result<()> {
    run(to, |_| WriteKind::Create, Some(to), || {
        raw::mkdir_parent(to)?;
        match std::fs::hard_link(from, to) {
            Ok(()) => Ok(()),
            // made meanwhile (two first saves at once): kept — a copy over it would write into the linked original
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
            // Stage and sync the copy before publishing. A partial original must
            // never suppress the next attempt to preserve the PDF.
            Err(_) => raw::atomic(to, raw::Replace::IfAbsent, |out| {
                let mut input = std::fs::File::open(from)?;
                let size = input.metadata()?.len();
                if std::io::copy(&mut input, out)? != size {
                    return Err(Error::Conflict { current: None });
                }
                Ok(())
            }).map(|_| ())
        }
    })
}

pub fn remove_file(abs: &Path) -> Result<()> {
    run(abs, |_| WriteKind::Remove, None, || Ok(std::fs::remove_file(abs)?))
}

pub fn remove_dir_all(abs: &Path) -> Result<()> {
    run(abs, |_| WriteKind::RemoveDir, None, || Ok(std::fs::remove_dir_all(abs)?))
}

/// Removes a link to a folder (a guest's `.kandinsky`, guest.rs), never what it points at. Windows keeps a folder link as
/// a directory entry, which only `remove_dir` takes (`remove_file` is refused: "Access is denied").
pub fn remove_link(abs: &Path) -> Result<()> {
    run(abs, |_| WriteKind::Remove, None, || {
        #[cfg(windows)]
        for attempt in 0..10 {
            match std::fs::remove_dir(abs) {
                Ok(()) => break,
                Err(e) if attempt < 9 && e.kind() == std::io::ErrorKind::PermissionDenied => {
                    std::thread::sleep(std::time::Duration::from_millis(25));
                }
                Err(e) => return Err(e.into()),
            }
        }
        #[cfg(not(windows))]
        std::fs::remove_file(abs)?;
        Ok(())
    })
}

/// Make a folder and its parents (no error when it exists).
pub fn mkdir(abs: &Path) -> Result<()> {
    run(abs, |_| WriteKind::Mkdir, None, || Ok(std::fs::create_dir_all(abs)?))
}

/// The IO itself, shared by the three families; never asks a guard.
mod raw {
    use super::*;

    use crate::files::WRITE_TMP;

    #[derive(Clone, Copy)]
    pub enum Replace<'a> {
        Always,
        Checked { original: Option<&'a std::fs::Metadata>, expected: Option<&'a str> },
        /// Linked into place, which fails when the name is taken.
        IfAbsent,
    }

    impl Replace<'_> {
        fn check(self, abs: &Path) -> Result<()> {
            let Self::Checked { original, expected } = self else { return Ok(()) };
            let current = match abs.symlink_metadata() {
                Ok(meta) => meta,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    return Err(Error::Conflict { current: None });
                }
                Err(e) => return Err(e.into()),
            };
            let unchanged = match original {
                Some(old) => old.len() == current.len() && old.modified()? == current.modified()?
                    && old.created().ok() == current.created().ok(),
                None => expected.is_some(),
            };
            if unchanged && current.is_file() {
                match expected {
                    None => return Ok(()),
                    Some(text) if same_contents(abs, text.as_bytes())? => return Ok(()),
                    Some(_) => {}
                }
            }
            Err(Error::Conflict { current: Some(crate::api::Mtime::of(&current)?) })
        }
    }

    pub fn mkdir_parent(abs: &Path) -> Result<()> {
        if let Some(dir) = abs.parent() {
            std::fs::create_dir_all(dir)?;
        }
        Ok(())
    }

    // On Windows a reader can briefly block replacement of a just-saved file, especially
    // while a PDF is being indexed. Only retry the final rename of the already synced bytes.
    #[cfg(any(windows, test))]
    pub(super) fn windows_replace(abs: &Path, original: Option<&std::fs::Metadata>, mode: Replace<'_>, mut rename: impl FnMut() -> std::io::Result<()>) -> Result<()> {
        let Some(old) = original.filter(|m| m.is_file() && !m.permissions().readonly()) else {
            return Ok(rename()?);
        };
        for delay in [10, 20, 40, 80, 100] {
            match rename() {
                Ok(()) => return Ok(()),
                // ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION
                Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 33)) => {}
                Err(e) => return Err(e.into()),
            }
            std::thread::sleep(std::time::Duration::from_millis(delay));
            // An external writer can still change the destination while we wait.
            mode.check(abs)?;
            let current = std::fs::symlink_metadata(abs)?;
            if !current.is_file() || old.len() != current.len() || old.modified()? != current.modified()? || old.created().ok() != current.created().ok() {
                return Err(Error::Conflict { current: Some(crate::api::Mtime::of(&current)?) });
            }
        }
        Ok(rename()?)
    }

    pub fn atomic(abs: &Path, mode: Replace<'_>, fill: impl FnOnce(&mut std::fs::File) -> Result<()>) -> Result<Created> {
        let dir = abs.parent().ok_or_else(|| Error::BadPath(abs.display().to_string()))?;
        std::fs::create_dir_all(dir)?;
        let existing = std::fs::metadata(abs).ok();
        if matches!(mode, Replace::IfAbsent) && existing.is_some() {
            return Ok(Created::Taken);
        }
        let file_name = abs.file_name().unwrap_or_default().to_string_lossy();
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
        let tmp = dir.join(format!(".{file_name}{WRITE_TMP}{}-{nanos}", std::process::id()));
        // A collision must never truncate or unlink a temp file owned by another writer.
        let mut f = std::fs::File::create_new(&tmp)?;
        let result = (|| -> Result<Created> {
            fill(&mut f)?;
            f.sync_all()?;
            drop(f);
            // keep e.g. the executable bit of a script edited in Kandinsky; a file system without modes (Android's shared
            // storage) refuses chmod, and the file's bytes matter more than its bit there
            if let Some(meta) = &existing {
                if std::fs::metadata(&tmp).map(|m| m.permissions()).ok().as_ref() != Some(&meta.permissions()) {
                    let _ = std::fs::set_permissions(&tmp, meta.permissions());
                }
            }
            match mode {
                Replace::IfAbsent => {
                    // made since the check above: that file is kept
                    let linked = std::fs::hard_link(&tmp, abs);
                    let r = match linked {
                        Ok(()) => Ok(Created::New),
                        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(Created::Taken),
                        // Some volumes support an exclusive move even without hard links.
                        Err(_) => match rename_exclusive(&tmp, abs) {
                            Ok(()) => return Ok(Created::New),
                            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(Created::Taken),
                            Err(_) => copy_if_absent(&tmp, abs),
                        },
                    };
                    std::fs::remove_file(&tmp)?;
                    r
                }
                Replace::Always | Replace::Checked { .. } => {
                    mode.check(abs)?;
                    #[cfg(windows)]
                    windows_replace(abs, existing.as_ref(), mode, || std::fs::rename(&tmp, abs))?;
                    #[cfg(not(windows))]
                    std::fs::rename(&tmp, abs)?;
                    Ok(Created::New)
                }
            }
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result
    }

    /// `abs` made from `tmp`'s bytes only if it does not exist (O_EXCL): `Replace::IfAbsent` where hard links are refused.
    pub(super) fn copy_if_absent(tmp: &Path, abs: &Path) -> Result<Created> {
        let mut input = std::fs::File::open(tmp)?;
        let mut out = match std::fs::File::options().write(true).create_new(true).open(abs) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Ok(Created::Taken),
            Err(e) => return Err(e.into()),
        };
        let copied = std::io::copy(&mut input, &mut out).and_then(|_| out.sync_all());
        if let Err(e) = copied {
            let _ = std::fs::remove_file(abs); // never a half file where none was
            return Err(e.into());
        }
        Ok(Created::New)
    }

    pub fn append(abs: &Path, bytes: &[u8]) -> Result<()> {
        mkdir_parent(abs)?;
        std::fs::OpenOptions::new().create(true).append(true).open(abs)?.write_all(bytes)?;
        Ok(())
    }

    pub fn rename(from: &Path, to: &Path) -> Result<()> {
        mkdir_parent(to)?;
        Ok(std::fs::rename(from, to)?)
    }

    /// Exclusive rename for files and directories. Unsupported platforms fail closed.
    pub fn rename_new(from: &Path, to: &Path) -> Result<()> {
        mkdir_parent(to)?;
        let result = rename_exclusive(from, to);
        match result {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(Error::Conflict { current: None }),
            #[cfg(unix)]
            Err(e) if e.raw_os_error() == Some(libc::ENOTEMPTY) => Err(Error::Conflict { current: None }),
            Err(e) => Err(e.into()),
        }
    }

    #[cfg(any(target_os = "linux", target_os = "android", target_vendor = "apple"))]
    fn rename_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let path = |p: &Path| {
            CString::new(p.as_os_str().as_bytes())
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL"))
        };
        let from = path(from)?;
        let to = path(to)?;
        // SAFETY: both C strings are NUL-terminated and live throughout the syscall. Directory fds are AT_FDCWD.
        #[cfg(not(target_vendor = "apple"))]
        let rc = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                libc::AT_FDCWD,
                from.as_ptr(),
                libc::AT_FDCWD,
                to.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        // SAFETY: both C strings are NUL-terminated and remain alive for the call.
        #[cfg(target_vendor = "apple")]
        let rc = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
        if rc == 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }

    #[cfg(windows)]
    fn rename_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::MoveFileW;
        let path = |p: &Path| -> std::io::Result<Vec<u16>> {
            let mut s: Vec<u16> = p.as_os_str().encode_wide().collect();
            if s.contains(&0) {
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL"));
            }
            s.push(0);
            Ok(s)
        };
        let from = path(from)?;
        let to = path(to)?;
        // SAFETY: both vectors are NUL-terminated UTF-16 strings and live through the call.
        let rc = unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) };
        if rc != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "android", target_vendor = "apple", windows)))]
    fn rename_exclusive(_from: &Path, _to: &Path) -> std::io::Result<()> {
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "atomic non-overwriting move is unavailable on this platform",
        ))
    }

    pub fn copy(from: &Path, to: &Path) -> Result<()> {
        mkdir_parent(to)?;
        std::fs::copy(from, to)?;
        Ok(())
    }

    /// Readable by this user only, written whole then renamed over the old one.
    pub fn private(abs: &Path, bytes: &[u8]) -> Result<()> {
        mkdir_parent(abs)?;
        // unique per write, not per process: two threads sharing one O_TRUNC temp file would interleave their bytes
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
        let tmp = abs.with_extension(format!("tmp-{}-{nanos}", std::process::id()));
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        let mut f = opts.open(&tmp)?;
        let result = (|| -> Result<()> {
            f.write_all(bytes)?;
            f.sync_all()?;
            drop(f);
            Ok(std::fs::rename(&tmp, abs)?)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result
    }
}

/// Per-device state inside a vault that is never vault content: `.kandinsky/cache/**` (the index, thumbnails, PDF text,
/// logs, layouts, recovery copies). No guard: no other device ever reads it as the vault's.
/// Content that arrives from the vault's other copy (the mirror bringing the server's last version,
/// mirror_guard.rs): written as Syncthing would write it — atomically, never asking a guard, since it *is* the last
/// version and the lease table already knows it. The watchers see it as any outside change.
pub mod incoming {
    use super::*;

    pub fn write(abs: &Path, bytes: &[u8]) -> Result<()> {
        raw::atomic(abs, raw::Replace::Always, |f| Ok(f.write_all(bytes)?)).map(|_| ())
    }

    pub fn remove_file(abs: &Path) -> Result<()> {
        Ok(std::fs::remove_file(abs)?)
    }
}

pub mod cache {
    use super::*;

    fn check(abs: &Path) {
        debug_assert!(is_cache(abs), "{} is not under a vault's .kandinsky/cache/: write it with vault_write::write", abs.display());
    }

    /// Whether `abs` is per-device state (under some `.kandinsky/cache/`).
    pub fn is_cache(abs: &Path) -> bool {
        // by components, so `\` (Windows) counts as well as `/`
        let parts: Vec<_> = abs.components().map(|c| c.as_os_str()).collect();
        parts.windows(2).any(|w| w[0].to_str().is_some_and(crate::state_dir::is_name) && w[1] == "cache")
    }

    pub fn write(abs: &Path, bytes: &[u8]) -> Result<()> {
        check(abs);
        raw::atomic(abs, raw::Replace::Always, |f| Ok(f.write_all(bytes)?)).map(|_| ())
    }
    /// `f` run holding both the in-process path lock and an exclusive cross-process lock on `<file>.lock` inside
    /// `.kandinsky/cache/`, so concurrent `kandinsky` and `kandinsky mcp` processes serialize cache updates.
    pub fn locked<T>(file: &Path, f: impl FnOnce() -> Result<T>) -> Result<T> {
        check(file);
        super::locked(file, || {
            let mut name = file.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            name.push(".lock");
            let lock_path = file.with_file_name(name);
            raw::mkdir_parent(&lock_path)?;
            let lock = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(&lock_path)?;
            lock.lock()?;
            f()
        })
    }
    /// [`write`], the bytes streamed by `fill` (an index too large to build in memory twice).
    pub fn write_with(abs: &Path, fill: impl FnOnce(&mut std::fs::File) -> Result<()>) -> Result<()> {
        check(abs);
        raw::atomic(abs, raw::Replace::Always, fill).map(|_| ())
    }
    pub fn append(abs: &Path, bytes: &[u8]) -> Result<()> {
        check(abs);
        raw::append(abs, bytes)
    }
    pub fn rename(from: &Path, to: &Path) -> Result<()> {
        check(from);
        check(to);
        raw::rename(from, to)
    }
    /// `base` with a suffix no other call of this process gets, nor another process (its pid): a work folder or part
    /// file that two jobs started in the same second must not share (one would wipe the other's).
    pub fn unique(base: &Path) -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let mut name = base.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        name.push(format!("-{}-{n}", std::process::id()));
        base.with_file_name(name)
    }
    /// `abs` dated `modified`: an entry made from a vault file carries that file's time, so "made from this version"
    /// is an equality ([`made_from`]), not "newer than" (a synced file can arrive with a time older than the entry's).
    pub fn date(abs: &Path, modified: std::time::SystemTime) -> Result<()> {
        check(abs);
        // opened for writing: Windows sets a time only through a handle that may write attributes
        Ok(std::fs::OpenOptions::new().write(true).open(abs)?.set_modified(modified)?)
    }
    /// An entry written before entries were dated, judged once by the old rule (made after its source changed) and
    /// dated if it passes, so the first start after the change does not make every entry again.
    pub fn adopt_undated(abs: &Path, source: std::time::SystemTime) {
        if std::fs::metadata(abs).and_then(|m| m.modified()).is_ok_and(|t| t > source) {
            let _ = date(abs, source);
        }
    }
    /// Whether cache entry `abs` was dated from a source last changed at `source` ([`date`]).
    pub fn made_from(abs: &Path, source: std::time::SystemTime) -> bool {
        std::fs::metadata(abs).and_then(|m| m.modified()).is_ok_and(|t| t == source)
    }
    /// Copy a file into the cache (`from` may be anywhere).
    pub fn copy(from: &Path, to: &Path) -> Result<()> {
        check(to);
        raw::copy(from, to)
    }
    pub fn remove_file(abs: &Path) -> Result<()> {
        check(abs);
        Ok(std::fs::remove_file(abs)?)
    }
    pub fn remove_dir_all(abs: &Path) -> Result<()> {
        check(abs);
        #[cfg(windows)]
        for attempt in 0..10 {
            match std::fs::remove_dir_all(abs) {
                Ok(()) => return Ok(()),
                Err(e) if attempt < 9 && e.kind() == std::io::ErrorKind::PermissionDenied => {
                    std::thread::sleep(std::time::Duration::from_millis(25));
                }
                Err(e) => return Err(e.into()),
            }
        }
        Ok(std::fs::remove_dir_all(abs)?)
    }
    pub fn mkdir(abs: &Path) -> Result<()> {
        check(abs);
        Ok(std::fs::create_dir_all(abs)?)
    }
    /// A file to stream into (a child process's log); truncated, parents made.
    pub fn file(abs: &Path) -> Result<std::fs::File> {
        check(abs);
        raw::mkdir_parent(abs)?;
        Ok(std::fs::File::create(abs)?)
    }
}

/// A sync tool's own settings at a vault's root, which that tool never carries to another device (Syncthing's
/// `.stignore`, sync_ignore.rs): no guard, since no other copy of the vault ever has the file.
pub mod sync_tool {
    use super::*;

    pub fn write(abs: &Path, bytes: &[u8]) -> Result<()> {
        debug_assert!(abs.file_name().is_some_and(|n| n == ".stignore"), "{} is not a sync tool's file", abs.display());
        raw::atomic(abs, raw::Replace::Always, |f| Ok(f.write_all(bytes)?)).map(|_| ())
    }
}

/// Files outside every vault: Kandinsky's own config and state (~/.config/kandinsky, ~/.local/state/kandinsky), the secrets store,
/// and work folders in the system temp dir. No guard: they are not a vault's content.
pub mod outside {
    use super::*;

    /// `f` run holding an exclusive lock on `<file>.lock` (made if missing), shared with every process of this machine:
    /// a read-change-write of a file several Kandinsky windows keep (the vault list) never drops another's change.
    pub fn locked<T>(file: &Path, f: impl FnOnce() -> Result<T>) -> Result<T> {
        check(file);
        let mut name = file.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        name.push(".lock");
        let lock_path = file.with_file_name(name);
        raw::mkdir_parent(&lock_path)?;
        let lock = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(&lock_path)?;
        lock.lock()?; // released when `lock` is dropped
        f()
    }

    fn check(abs: &Path) {
        debug_assert!(guard_of(abs).is_none(), "{} is inside a guarded vault: write it with vault_write::write", abs.display());
    }

    pub fn write(abs: &Path, bytes: &[u8]) -> Result<()> {
        check(abs);
        raw::atomic(abs, raw::Replace::Always, |f| Ok(f.write_all(bytes)?)).map(|_| ())
    }
    /// Readable by this user only (0600): a password's hash, tokens.
    pub fn write_private(abs: &Path, bytes: &[u8]) -> Result<()> {
        check(abs);
        raw::private(abs, bytes)
    }
    pub fn append(abs: &Path, bytes: &[u8]) -> Result<()> {
        check(abs);
        raw::append(abs, bytes)
    }
    pub fn remove_file(abs: &Path) -> Result<()> {
        check(abs);
        Ok(std::fs::remove_file(abs)?)
    }
    pub fn remove_dir_all(abs: &Path) -> Result<()> {
        check(abs);
        #[cfg(windows)]
        for attempt in 0..10 {
            match std::fs::remove_dir_all(abs) {
                Ok(()) => return Ok(()),
                Err(e) if attempt < 9 && e.kind() == std::io::ErrorKind::PermissionDenied => {
                    std::thread::sleep(std::time::Duration::from_millis(25));
                }
                Err(e) => return Err(e.into()),
            }
        }
        Ok(std::fs::remove_dir_all(abs)?)
    }
    pub fn mkdir(abs: &Path) -> Result<()> {
        check(abs);
        Ok(std::fs::create_dir_all(abs)?)
    }
    /// `link` made a link to the folder `target` (a guest folder's `.kandinsky`, guest.rs). On Windows a junction needs
    /// no developer mode: a symlink is tried first, and when privilege 1314 refuses it, a directory junction is made.
    pub fn symlink_dir(target: &Path, link: &Path) -> Result<()> {
        check(link);
        raw::mkdir_parent(link)?;
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, link)?;
        #[cfg(windows)]
        if let Err(e) = std::os::windows::fs::symlink_dir(target, link) {
            if e.raw_os_error() != Some(1314) {
                return Err(e.into());
            }
            let win_link = link.to_string_lossy().replace('/', "\\");
            let win_target = target.to_string_lossy().replace('/', "\\");
            let out = std::process::Command::new("cmd").args(["/C", "mklink", "/J", &win_link, &win_target]).output()?;
            if !out.status.success() {
                return Err(std::io::Error::other(String::from_utf8_lossy(&out.stderr).trim().to_string()).into());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_retries_a_busy_destination_but_keeps_an_intervening_edit() {
        let dir = tempfile::tempdir().unwrap();
        let pdf = dir.path().join("paper.pdf");
        let tmp = dir.path().join("annotation.tmp");
        std::fs::write(&pdf, b"old").unwrap();
        std::fs::write(&tmp, b"annotated").unwrap();
        let old = std::fs::metadata(&pdf).unwrap();
        let mut attempts = 0;
        raw::windows_replace(&pdf, Some(&old), raw::Replace::Always, || {
            attempts += 1;
            if attempts == 1 {
                return Err(std::io::Error::from_raw_os_error(5));
            }
            std::fs::rename(&tmp, &pdf)
        }).unwrap();
        assert_eq!(attempts, 2);
        assert_eq!(std::fs::read(&pdf).unwrap(), b"annotated");

        let old = std::fs::metadata(&pdf).unwrap();
        let result = raw::windows_replace(&pdf, Some(&old), raw::Replace::Always, || {
            std::fs::write(&pdf, b"external edit")?;
            Err(std::io::Error::from_raw_os_error(32))
        });
        assert!(matches!(result, Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read(&pdf).unwrap(), b"external edit");
    }

    /// A folder, or a link to one, has no hash on any system: a guarded change to it (a guest's `.kandinsky` link removed)
    /// is not refused by reading it as a file.
    #[test]
    fn a_folder_has_no_hash() {
        let d = tempfile::tempdir().unwrap();
        assert!(hash_file(d.path()).unwrap().is_none());
        assert!(hash_file(&d.path().join("missing")).unwrap().is_none());
        std::fs::write(d.path().join("a.md"), "a").unwrap();
        assert!(hash_file(&d.path().join("a.md")).unwrap().is_some());
    }

    /// Where hard links are refused (Android's shared storage) a new note is still made, and one made meanwhile kept.
    #[test]
    fn a_new_file_without_hard_links_is_copied_in_and_never_over_another() {
        let d = tempfile::tempdir().unwrap();
        let (tmp, note) = (d.path().join(".tmp"), d.path().join("2026-11-04.md"));
        std::fs::write(&tmp, "- a capture\n").unwrap();
        assert!(matches!(raw::copy_if_absent(&tmp, &note).unwrap(), Created::New));
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "- a capture\n");
        std::fs::write(&tmp, "- another\n").unwrap();
        assert!(matches!(raw::copy_if_absent(&tmp, &note).unwrap(), Created::Taken));
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "- a capture\n", "the file made first is kept");
    }

    #[test]
    fn failed_copies_leave_the_original_slot_available_for_retry() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("missing.pdf");
        let target = dir.path().join("original.pdf");
        assert!(raw::copy_if_absent(&input, &target).is_err());
        assert!(!target.exists());
        assert!(link_or_copy(&input, &target).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        std::fs::write(&input, b"complete").unwrap();
        link_or_copy(&input, &target).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"complete");
    }

    #[test]
    fn modify_cannot_erase_an_outside_edit_or_recreate_a_deleted_note() {
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("note.md");
        std::fs::write(&note, "start").unwrap();
        let result = modify(&note, |text| {
            std::fs::write(&note, "other")?;
            Ok(format!("{text}!"))
        });
        assert!(matches!(result, Err(Error::Conflict { current: Some(_) })));
        assert_eq!(std::fs::read(&note).unwrap(), b"other");
        let result = modify(&note, |text| {
            std::fs::remove_file(&note)?;
            Ok(format!("{text}!"))
        });
        assert!(matches!(result, Err(Error::Conflict { current: None })));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    /// Edits of one file at once, each reading what the one before wrote: none is lost.
    #[test]
    fn modify_never_loses_an_edit_made_at_the_same_time() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("note.md");
        std::fs::write(&f, "").unwrap();
        let threads: Vec<_> = (0..4)
            .map(|t| {
                let f = f.clone();
                std::thread::spawn(move || {
                    for i in 0..25 {
                        modify(&f, |text| Ok(format!("{text}{t}-{i}\n"))).unwrap();
                    }
                })
            })
            .collect();
        threads.into_iter().for_each(|t| t.join().unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap().lines().count(), 100);
        assert!(modify(&f, |_| Err(Error::Conflict { current: None })).is_err(), "an edit's error is the call's");
    }
    use std::sync::Mutex;

    #[derive(Default)]
    struct Log(Mutex<Vec<String>>, bool);
    impl WriteGuard for Log {
        fn before(&self, rel: &str, kind: &WriteKind, current: Option<ContentHash>) -> Result<()> {
            self.0.lock().unwrap().push(format!("before {rel} {kind:?} {}", current.is_some()));
            if self.1 { Err(Error::BadRequest("held".into())) } else { Ok(()) }
        }
        fn after(&self, rel: &str, kind: &WriteKind, new: Option<ContentHash>) {
            self.0.lock().unwrap().push(format!("after {rel} {kind:?} {}", new.map(|h| h.to_hex()[..8].to_string()).unwrap_or_default()));
        }
    }

    #[test]
    fn hex_round_trips_and_rejects_junk() {
        let h = ContentHash::of(b"abc");
        assert_eq!(h.to_hex(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(ContentHash::from_hex(&h.to_hex()), Some(h));
        assert_eq!(serde_json::from_str::<ContentHash>(&serde_json::to_string(&h).unwrap()).unwrap(), h);
        assert!(ContentHash::from_hex("zz").is_none());
        assert!(ContentHash::from_hex(&"g".repeat(64)).is_none());
    }

    #[test]
    fn every_change_asks_the_guard_and_tells_it_the_new_hash() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let log = Arc::new(Log::default());
        ws.set_write_guard(log.clone());
        let a = ws.resolve("n/a.md").unwrap();
        write(&a, b"abc").unwrap();
        append(&a, b"d").unwrap();
        assert_eq!(create(&a, b"x").unwrap(), Created::Taken);
        rename(&a, &ws.resolve("b.md").unwrap()).unwrap();
        remove_file(&ws.resolve("b.md").unwrap()).unwrap();
        // a bare root path (not canonical) finds the same guard
        mkdir(&d.path().join("sub/./x")).unwrap();
        assert_eq!(disk_hash(&ws, "b.md").unwrap(), None);
        let abcd = ContentHash::of(b"abcd").to_hex()[..8].to_string();
        let got = log.0.lock().unwrap().clone();
        assert_eq!(got[0], "before n/a.md Write false");
        assert_eq!(got[1], format!("after n/a.md Write {}", &ContentHash::of(b"abc").to_hex()[..8]));
        assert_eq!(got[3], format!("after n/a.md Append {abcd}"));
        assert_eq!(got[6], "before n/a.md Rename { to: \"b.md\" } true");
        assert_eq!(got[7], format!("after n/a.md Rename {{ to: \"b.md\" }} {abcd}"));
        assert_eq!(got[9], "after b.md Remove ");
        assert!(got[10].starts_with("before sub/") && got[10].contains("Mkdir"), "{got:?}");
        ws.clear_write_guard();
    }

    #[derive(Default)]
    struct Aborts(Mutex<Vec<String>>);
    impl WriteGuard for Aborts {
        fn before(&self, _: &str, _: &WriteKind, _: Option<ContentHash>) -> Result<()> {
            Ok(())
        }
        fn after(&self, rel: &str, _: &WriteKind, _: Option<ContentHash>) {
            self.0.lock().unwrap().push(format!("after {rel}"));
        }
        fn abort(&self, rel: &str, _: &WriteKind) {
            self.0.lock().unwrap().push(format!("abort {rel}"));
        }
    }

    #[test]
    fn a_failed_change_hands_back_what_before_took() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let log = Arc::new(Aborts::default());
        ws.set_write_guard(log.clone());
        // a move of a file that is not there fails in the IO, after the guard allowed it
        assert!(rename(&ws.resolve("gone.md").unwrap(), &ws.resolve("b.md").unwrap()).is_err());
        write(&ws.resolve("a.md").unwrap(), b"x").unwrap();
        assert_eq!(*log.0.lock().unwrap(), vec!["abort gone.md".to_string(), "after a.md".to_string()]);
        ws.clear_write_guard();
    }

    #[test]
    fn a_refusing_guard_stops_the_write() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        ws.set_write_guard(Arc::new(Log(Mutex::default(), true)));
        assert!(write(&ws.resolve("a.md").unwrap(), b"x").is_err());
        assert!(!ws.resolve("a.md").unwrap().exists());
        // per-device state never asks
        cache::write(&ws.cache_dir().join("x.json"), b"{}").unwrap();
        ws.clear_write_guard();
    }
}
