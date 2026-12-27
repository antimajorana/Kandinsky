//! Copy a vault without reinterpreting arbitrary CSV files or embedded wikilinks as Notion.
use super::{join_rel, ImportReport};
use crate::{vault_write, Error, Result, Workspace};
use std::path::Path;

pub(super) fn marker(p: &Path) -> bool {
    p.components().any(|s| s.as_os_str() == ".obsidian")
        || matches!(
            p.extension().and_then(|v| v.to_str()).unwrap_or_default().to_ascii_lowercase().as_str(),
            "base" | "canvas" | "excalidraw"
        )
}

pub(super) fn import_dir(ws: &Workspace, root: &Path, target: &str, report: &mut ImportReport) -> Result<()> {
    if ws.root().starts_with(root) {
        return Err(Error::BadRequest("Open this vault in place or import into a separate folder".into()));
    }
    // Snapshot the input list before writing any file. Skip all workspace configuration and scripts.
    let mut paths = Vec::new();
    for entry in walkdir::WalkDir::new(root).sort_by_file_name() {
        let entry = entry.map_err(|e| Error::BadRequest(e.to_string()))?;
        if entry.file_type().is_dir() {
            continue;
        }
        let rel = entry.path().strip_prefix(root).unwrap_or(entry.path());
        let name = rel.to_string_lossy().replace('\\', "/");
        if !entry.file_type().is_file()
            || name.split('/').any(|p| p.starts_with('.'))
            || super::enclosed_rel(&name).is_none()
        {
            report.warnings.push(format!("Skipped hidden or unsupported file: {name}"));
            continue;
        }
        paths.push((entry.into_path(), join_rel(target, &name)));
    }
    for (source, rel) in paths {
        let abs = ws.resolve(&rel)?;
        let bytes = std::fs::read(source)?;
        if vault_write::create(&abs, &bytes)? != vault_write::Created::New {
            if std::fs::read(&abs)? != bytes {
                report.warnings.push(format!("Conflict: kept existing {rel}"));
            }
            continue;
        }
        let lower = rel.to_ascii_lowercase();
        if lower.ends_with(".md") {
            report.notes_created += 1;
            report.first_open_path.get_or_insert_with(|| rel.clone());
        } else if lower.ends_with(".base") {
            report.bases_created += 1;
        } else {
            report.attachments_saved += 1;
        }
        report.created_paths.push(rel);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::{
        api::{ImportFormat, ImportPathRequest},
        Workspace,
    };
    #[test]
    fn keeps_vault_tree_and_assets_without_installing_plugins() {
        let dest = tempfile::tempdir().unwrap();
        let input = tempfile::tempdir().unwrap();
        for path in [
            "Note.md",
            "Set.base",
            "Map.canvas",
            "media/a.svg",
            "test.csv",
            "graph.excalidraw",
            ".obsidian/plugins/x/main.js",
        ] {
            let p = input.path().join(path);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, path).unwrap();
        }
        let ws = Workspace::open(dest.path()).unwrap();
        let req = ImportPathRequest {
            source_path: input.path().display().to_string(),
            format: ImportFormat::Auto,
            target_dir: "Copy".into(),
        };
        let r = super::super::import_local_path(&ws, &req).unwrap();
        assert_eq!(r.detected_format, "obsidian");
        assert_eq!(r.created_paths.len(), 6);
        assert_eq!(r.warnings.len(), 1);
        assert_eq!(std::fs::read_to_string(dest.path().join("Copy/media/a.svg")).unwrap(), "media/a.svg");
        assert!(super::super::import_local_path(&ws, &req).unwrap().created_paths.is_empty());
    }
}
