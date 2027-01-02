//! Local, opt-in content backups. A vault or a request body cannot choose the destination.
//! Preferences live beside the desktop's vault list. The ZIP is readable without Kandinsky.
use crate::{vault_write::outside, vaults, Error, Result};
use anyhow::{ensure, Context};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Seek};
use std::path::{Path, PathBuf};

const DAY: i64 = 86400;
const KEEP: usize = 7;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Action {
    Choose,
    Run,
    Enable,
    Disable,
    Verify,
    Reveal,
}

#[derive(Default, Deserialize, Serialize)]
struct Plan {
    folder: PathBuf,
    daily: bool,
    last: Option<CopyInfo>,
    automatic: Vec<CopyInfo>,
    failure: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct CopyInfo {
    name: String,
    time: i64,
    files: usize,
    bytes: u64,
    digest: String,
}

#[derive(Serialize)]
pub(crate) struct Status {
    folder: PathBuf,
    daily: bool,
    last: Option<CopyInfo>,
    failure: Option<String>,
}

impl Plan {
    fn status(self) -> Status {
        Status { folder: self.folder, daily: self.daily, last: self.last, failure: self.failure }
    }

    fn destination(&self, root: &Path) -> anyhow::Result<()> {
        ensure!(
            self.folder.is_absolute() && self.folder.is_dir(),
            "Connect your backup drive or choose a backup folder."
        );
        let dest = crate::paths::real(&self.folder)?;
        ensure!(dest == self.folder, "The backup folder moved. Choose it again.");
        ensure!(
            !dest.starts_with(root) && !dest.ancestors().any(|d| crate::state_dir::dir(d).exists()),
            "Choose a folder outside your vaults."
        );
        Ok(())
    }

    fn save(&self, config: &Path) -> Result<()> {
        let data = serde_json::to_vec(self).map_err(anyhow::Error::from)?;
        outside::write_private(config, &data)
    }

    fn load(config: &Path) -> Result<Self> {
        match fs::read(config) {
            Ok(raw) => Ok(serde_json::from_slice(&raw).context("Could not read the backup settings on this device.")?),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.into()),
        }
    }

    fn due(&self, now: i64) -> bool {
        self.daily && self.last.as_ref().is_none_or(|copy| now.saturating_sub(copy.time) >= DAY)
    }

    fn make(&mut self, root: &Path, automatic: bool) -> anyhow::Result<()> {
        self.destination(root)?;
        let copy = create_zip(root, &self.folder)?;
        self.failure = None;
        if automatic {
            self.automatic.push(copy.clone());
            while self.automatic.len() > KEEP {
                let old = self.automatic.remove(0);
                // Never prune a manual backup, a replacement file or a link.
                if let Ok(path) = old.checked_path(&self.folder) {
                    if outside::remove_file(&path).is_err() {
                        self.failure =
                            Some("An older automatic copy could not be retired. Review the backup folder.".into());
                    }
                }
            }
        }
        self.last = Some(copy);
        Ok(())
    }
}

impl CopyInfo {
    fn checked_path(&self, folder: &Path) -> anyhow::Result<PathBuf> {
        ensure!(
            self.name.starts_with("Kandinsky-") && self.name.ends_with(".zip") && !self.name.contains(['/', '\\', ':']),
            "Invalid archive name."
        );
        let path = folder.join(&self.name);
        ensure!(path.symlink_metadata()?.is_file(), "The backup file was replaced.");
        let mut file = File::open(&path)?;
        ensure!(
            file.metadata()?.len() == self.bytes && digest(&mut file)? == self.digest,
            "Backup bytes have changed. Keep an earlier copy."
        );
        Ok(path)
    }
}

fn digest(file: &mut File) -> io::Result<String> {
    file.rewind()?;
    let mut sha = Sha256::new();
    io::copy(file, &mut sha)?;
    Ok(format!("{:x}", sha.finalize()))
}

fn include(entry: &walkdir::DirEntry) -> bool {
    if entry.depth() == 0 {
        return true;
    }
    let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
    !crate::state_dir::is_name(&name)
        && name != ".git"
        && !crate::files::is_write_tmp(&name)
        && !entry.path_is_symlink()
}

// On Windows both junctions and ordinary OneDrive items can be reparse points.
// Read items that resolve in place. If one redirects, stop before descending
// instead of silently publishing an incomplete archive or following a junction.
fn check_source(path: &Path) -> anyhow::Result<()> {
    let resolved = crate::paths::real(path).with_context(|| format!("Cannot access {}", path.display()))?;
    ensure!(
        resolved == path,
        "The path {} redirects to another location. Check the link or cloud folder.",
        path.display()
    );
    Ok(())
}

fn create_zip(root: &Path, folder: &Path) -> anyhow::Result<CopyInfo> {
    let mut part = tempfile::Builder::new().prefix(".kandinsky-").suffix(".part").tempfile_in(folder)?;
    let mut zip = zip::ZipWriter::new(part.as_file_mut());
    let mut files = 0;
    for entry in walkdir::WalkDir::new(root).min_depth(1).follow_links(false).into_iter().filter_entry(include) {
        let entry = entry?;
        let rel = entry.path().strip_prefix(root)?;
        let mut name = rel.to_str().context("Backup needs UTF-8 file names.")?.to_owned();
        if cfg!(windows) {
            name = name.replace('\\', "/");
        }
        ensure!(!name.contains(['\\', ':']), "Rename the file with a non-portable name before backing up: {name}");
        let opt = zip::write::SimpleFileOptions::default();
        if entry.file_type().is_dir() {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
                if entry.metadata()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                    check_source(entry.path())?;
                }
            }
            zip.add_directory(name, opt)?;
        } else if entry.file_type().is_file() {
            check_source(entry.path())?;
            let mut input = File::open(entry.path())
                .with_context(|| format!("Could not open {name}. Check that it is available locally."))?;
            let before = input.metadata()?;
            zip.start_file(&name, opt.large_file(before.len() >= (1 << 31)))?;
            let bytes = io::copy(&mut input, &mut zip)
                .with_context(|| format!("Could not back up {name}. Check file availability and free space."))?;
            let after = entry.path().metadata()?;
            ensure!(
                bytes == before.len() && bytes == after.len() && before.modified()? == after.modified()?,
                "{name} changed during backup. Try again after saving."
            );
            files += 1;
        }
    }
    ensure!(files > 0, "There are no files to back up.");
    let file = zip.finish()?;
    file.sync_all()?;
    let bytes = file.metadata()?.len();
    // Read every entry to EOF so decompression and CRC errors prevent publication.
    file.rewind()?;
    let mut archive = zip::ZipArchive::new(&mut *file)?;
    for i in 0..archive.len() {
        let mut item = archive.by_index(i)?;
        ensure!(item.enclosed_name().is_some(), "Unsafe archive entry.");
        let read = io::copy(&mut item, &mut io::sink())?;
        ensure!(read == item.size(), "Incomplete archive entry.");
    }
    drop(archive);
    let digest = digest(file)?;
    let now = chrono::Utc::now();
    let name = format!("Kandinsky-{}-{}.zip", now.format("%Y%m%d-%H%M%S-%9f"), &digest[..10]);
    part.persist_noclobber(folder.join(&name)).context("Could not finish saving the ZIP.")?;
    Ok(CopyInfo { name, time: now.timestamp(), files, bytes, digest })
}

fn config_for(root: &Path) -> PathBuf {
    let key = Sha256::digest(root.as_os_str().as_encoded_bytes());
    vaults::list_file().with_file_name("backups").join(format!("{key:x}.json"))
}

pub(crate) fn status(root: &Path) -> Result<Status> {
    Ok(Plan::load(&config_for(root))?.status())
}

pub(crate) fn action(root: &Path, action: Action) -> Result<Status> {
    let config = config_for(root);
    let destination = if matches!(action, Action::Choose) {
        let Some(chosen) = vaults::pick_folder(vaults::PickPurpose::Backup)? else { return status(root) };
        Some(crate::paths::real(&chosen)?)
    } else {
        None
    };
    outside::locked(&config, || {
        let mut plan = Plan::load(&config)?;
        match action {
            Action::Choose | Action::Run => {
                if let Some(folder) = destination {
                    if folder != plan.folder {
                        plan = Plan { folder, ..Default::default() };
                    }
                }
                plan.make(root, false)?;
            }
            Action::Enable => {
                plan.destination(root)?;
                plan.daily = true;
            }
            Action::Disable => plan.daily = false,
            Action::Verify | Action::Reveal => {
                plan.destination(root)?;
                let copy = plan.last.as_ref().ok_or_else(|| Error::BadRequest("Create a backup first.".into()))?;
                let path = copy.checked_path(&plan.folder)?;
                if matches!(action, Action::Reveal) {
                    crate::platform::open::reveal(&path).map_err(Error::CommandFailed)?;
                }
                return Ok(plan.status());
            }
        }
        plan.save(&config)?;
        Ok(plan.status())
    })
}

pub(crate) fn check(root: &Path) -> Result<bool> {
    if crate::guest::is_guest(root) {
        return Ok(false);
    }
    scheduled(root, &config_for(root), chrono::Utc::now().timestamp())
}

fn scheduled(root: &Path, config: &Path, now: i64) -> Result<bool> {
    if !Plan::load(config)?.due(now) {
        return Ok(false);
    }
    outside::locked(config, || {
        let mut plan = Plan::load(config)?;
        if !plan.due(now) {
            return Ok(false);
        }
        let previous = plan.failure.clone();
        if let Err(e) = plan.make(root, true) {
            plan.failure = Some(e.to_string());
        }
        plan.save(config)?;
        Ok(plan.failure.is_some() && plan.failure != previous)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn fixture() -> (tempfile::TempDir, PathBuf, Plan) {
        let temp = tempfile::tempdir().unwrap();
        let base = crate::paths::real(temp.path()).unwrap();
        let root = base.join("Notes");
        let folder = base.join("Copies");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&folder).unwrap();
        fs::write(root.join("café.md"), "A thought").unwrap();
        (temp, root, Plan { folder, ..Default::default() })
    }

    #[test]
    fn accept_in_place_sources_and_refuse_redirects() {
        let (_temp, root, plan) = fixture();
        check_source(&root).unwrap();
        check_source(&root.join("café.md")).unwrap();
        assert!(check_source(&plan.folder.join("missing")).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&plan.folder, root.join("redirect")).unwrap();
            assert!(check_source(&root.join("redirect")).is_err());
        }
    }

    #[test]
    fn read_and_verify_an_independent_copy() {
        let (_temp, root, mut plan) = fixture();
        for folder in [".kandinsky", ".atlas", ".git", "Empty"] {
            fs::create_dir(root.join(folder)).unwrap();
            if folder.starts_with('.') {
                fs::write(root.join(folder).join("private"), "not included").unwrap();
            }
        }
        fs::write(root.join(".extra"), [0, 250]).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&plan.folder, root.join("Link")).unwrap();
        plan.make(&root, false).unwrap();
        assert!(!plan.daily);
        let last = plan.last.as_ref().unwrap();
        assert_eq!(last.files, 2);
        let path = last.checked_path(&plan.folder).unwrap();
        let mut archive = zip::ZipArchive::new(File::open(&path).unwrap()).unwrap();
        assert_eq!(archive.len(), 3);
        assert!(archive.by_name("Empty/").unwrap().is_dir());
        let mut text = String::new();
        archive.by_name("café.md").unwrap().read_to_string(&mut text).unwrap();
        assert_eq!(text, "A thought");
        drop(archive);
        fs::write(&path, vec![0; last.bytes as usize]).unwrap();
        assert!(last.checked_path(&plan.folder).is_err());
    }

    #[test]
    fn limit_automatic_copies_without_touching_manual_or_replaced_files() {
        let (temp, root, mut plan) = fixture();
        let config = temp.path().join("device.json");
        plan.make(&root, false).unwrap();
        let manual = plan.last.clone().unwrap();
        plan.save(&config).unwrap();
        assert!(!scheduled(&root, &config, manual.time + DAY).unwrap());
        assert_eq!(fs::read_dir(&plan.folder).unwrap().count(), 1);
        plan.daily = true;
        plan.save(&config).unwrap();
        assert!(!scheduled(&root, &config, manual.time + DAY - 1).unwrap());
        assert_eq!(fs::read_dir(&plan.folder).unwrap().count(), 1);
        assert!(!scheduled(&root, &config, manual.time + DAY).unwrap());
        plan = Plan::load(&config).unwrap();
        let replaced = plan.automatic[0].checked_path(&plan.folder).unwrap();
        fs::write(&replaced, b"personal").unwrap();
        for i in 0..KEEP + 1 {
            fs::write(root.join("café.md"), format!("Revision {i}")).unwrap();
            plan.make(&root, true).unwrap();
        }
        assert_eq!(plan.automatic.len(), KEEP);
        assert_eq!(fs::read_dir(&plan.folder).unwrap().count(), KEEP + 2);
        assert_eq!(fs::read(&replaced).unwrap(), b"personal");
        manual.checked_path(&plan.folder).unwrap();
    }

    #[test]
    fn invalid_destination_or_failed_job_preserves_last_good_copy() {
        let (temp, root, mut plan) = fixture();
        let config = temp.path().join("device.json");
        assert!(serde_json::from_str::<Action>(r#"{"choose":"somewhere"}"#).is_err());
        let mut inside = Plan { folder: root.clone(), ..Default::default() };
        assert!(inside.make(&root, false).is_err());
        plan.make(&root, false).unwrap();
        let last = plan.last.clone().unwrap();
        plan.daily = true;
        plan.save(&config).unwrap();
        fs::remove_file(root.join("café.md")).unwrap();
        assert!(scheduled(&root, &config, last.time + DAY).unwrap());
        assert!(!scheduled(&root, &config, last.time + DAY).unwrap());
        let failed = Plan::load(&config).unwrap();
        assert!(failed.failure.is_some());
        assert_eq!(last.name, failed.last.unwrap().name);
        assert_eq!(fs::read_dir(&plan.folder).unwrap().count(), 1);
        last.checked_path(&plan.folder).unwrap();
    }
}
