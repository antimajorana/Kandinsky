//! Whole ZIP imports into a disposable workspace. No installed plugins or remote services.
use super::{import_archive_bytes, tests::make_zip, ImportFormat, Workspace};
use sha2::{Digest, Sha256};
use std::fs;

#[test]
fn obsidian_zip_keeps_links_assets_and_local_edits() {
    let dest = tempfile::tempdir().unwrap();
    let ws = Workspace::open(dest.path()).unwrap();
    let overview = b"# Trip\n\n[[Days/Friday#Plan|Friday]] ![[media/route.svg]]\n";
    let friday = b"# Friday\n\n## Plan\n\n[Back](../Trip.md)\n";
    let map = br#"<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1L4 5"/></svg>"#;
    let archive = make_zip(&[
        ("My vault/Trip.md", overview),
        ("My vault/Days/Friday.md", friday),
        ("My vault/Archive/Friday.md", b"# A different Friday\n"),
        ("My vault/media/route.svg", map),
        ("My vault/Trips.base", b"views:\n  - type: table\n    name: Trips\n"),
        ("My vault/costs.csv", b"Item,Price\nTicket,20\n"),
        ("My vault/.obsidian/plugins/test/data.json", b"{}"),
    ]);
    let root = dest.path().join("Copy/My vault");
    fs::create_dir_all(root.join("Archive")).unwrap();
    fs::write(root.join("Archive/Friday.md"), "Local version").unwrap();
    let run = || import_archive_bytes(&ws, &archive, ImportFormat::Auto, "Copy", Some("Notes.zip")).unwrap();
    let report = run();
    assert_eq!(report.detected_format, "obsidian");
    assert_eq!((report.notes_created, report.bases_created, report.attachments_saved), (2, 1, 2));
    assert!(report.warnings.iter().any(|w| w.contains("Conflict") && w.contains("Archive/Friday.md")));
    assert!(!root.join(".obsidian").exists());
    assert_eq!(fs::read(root.join("Trip.md")).unwrap(), overview);
    assert_eq!(fs::read(root.join("Days/Friday.md")).unwrap(), friday);
    assert_eq!(fs::read(root.join("media/route.svg")).unwrap(), map);
    assert_eq!(fs::read_to_string(root.join("costs.csv")).unwrap(), "Item,Price\nTicket,20\n");
    assert!(run().created_paths.is_empty());
    assert_eq!(fs::read_to_string(root.join("Archive/Friday.md")).unwrap(), "Local version");
}

#[test]
fn notion_zip_keeps_same_title_databases_separate_and_links_their_rows() {
    let dest = tempfile::tempdir().unwrap();
    let ws = Workspace::open(dest.path()).unwrap();
    // Both databases and both companion pages share a human-readable name.
    let index = b"# Plans\n\n[Work](Tasks%20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.csv)\n\
                  [Home](Tasks%20bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.csv)\n\
                  [Buy](Tasks%20bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/Order%20dddddddddddddddddddddddddddddddd.md)\n\
                  ![Map](assets/map.svg)\n";
    let pages = make_zip(&[
        ("Plans eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.md", index),
        ("Tasks aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.csv", b"Name,Status\nFiltered,Later\n"),
        ("Tasks aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_all.csv", b"Name,Status\nOrder,Waiting\n"),
        ("Tasks bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.csv", b"Name,Status\nOrder,Ready\nPack,Next\n"),
        ("Tasks aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/Order cccccccccccccccccccccccccccccccc.md", b"# Order\n\nWork supplies\n"),
        ("Tasks bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/Order dddddddddddddddddddddddddddddddd.md", b"# Order\n\nHome supplies\n"),
        ("assets/map.svg", b"<svg/>"),
    ]);
    let archive = make_zip(&[("Export-0123456789.zip", &pages)]);
    fs::create_dir_all(dest.path().join("attachments")).unwrap();
    fs::write(dest.path().join("attachments/map.svg"), "Local map").unwrap();
    let run = || import_archive_bytes(&ws, &archive, ImportFormat::Auto, "Copy", Some("Export.zip")).unwrap();
    let report = run();
    assert_eq!(report.detected_format, "notion");
    assert_eq!((report.notes_created, report.bases_created, report.attachments_saved), (4, 2, 1));
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    let read = |p: &str| fs::read_to_string(dest.path().join(p)).unwrap();
    let plans = read("Copy/Plans.md");
    assert!(plans.contains("[[Tasks.base|Work]]"));
    assert!(plans.contains("[[Tasks bbbbbbbb-1.base|Home]]"));
    assert!(plans.contains("[[Copy/Tasks bbbbbbbb-1/Order|Buy]]"));
    assert!(plans.contains("![[map 1.svg]]"));
    assert_eq!(read("attachments/map.svg"), "Local map");
    assert_eq!(read("attachments/map 1.svg"), "<svg/>");
    for (db, status, body) in [("Tasks", "Waiting", "Work supplies"), ("Tasks bbbbbbbb-1", "Ready", "Home supplies")] {
        let base = read(&format!("Copy/{db}.base"));
        assert!(base.contains(&format!("file.inFolder(\"Copy/{db}\")")));
        let row = read(&format!("Copy/{db}/Order.md"));
        assert!(row.contains(&format!("status: {status}")) && row.contains(body), "{row}");
    }
    assert!(read("Copy/Tasks bbbbbbbb-1/Pack.md").contains("status: Next"));
    assert!(!dest.path().join("Copy/Tasks/Filtered.md").exists());
    fs::write(dest.path().join("Copy/Tasks/Order.md"), "Local changes").unwrap();
    let repeat = run();
    assert!(repeat.created_paths.is_empty());
    assert!(repeat.warnings.iter().any(|w| w.contains("Conflict") && w.contains("Copy/Tasks/Order.md")));
    assert_eq!(read("Copy/Tasks/Order.md"), "Local changes");
}

#[test]
fn notion_retains_unlabelled_cells_and_opening_lines_that_are_not_exported_properties() {
    let dir = tempfile::tempdir().unwrap();
    let ws = Workspace::open(dir.path()).unwrap();
    let archive = make_zip(&[
        ("Tasks.csv", b"Name,,Status\nOrder,0017,Waiting,Parcel\nPack,,Ready,Bag\n"),
        ("Tasks/Order.md", b"# Order\n\nStatus: Waiting\nName: Confirm the recipient.\n\nBody\n"),
        ("Tasks/Pack.md", b"# Pack\n\nStatus: Ask for an update.\n"),
    ]);
    let run = || import_archive_bytes(&ws, &archive, ImportFormat::Notion, "Copy", None).unwrap();
    let report = run();
    assert_eq!(report.warnings.len(), 2);
    let read = |file: &str| fs::read_to_string(dir.path().join("Copy").join(file)).unwrap();
    let base = read("Tasks.base");
    assert!(base.contains("Column 2") && base.contains("Column 4"));
    let order = read("Tasks/Order.md");
    let props = crate::links::frontmatter(&order);
    assert_eq!(props["column_2"].as_str(), Some("0017"));
    assert_eq!(props["column_4"].as_str(), Some("Parcel"));
    assert!(order.contains("Name: Confirm the recipient.") && !order.contains("Status: Waiting"));
    let pack = read("Tasks/Pack.md");
    assert_eq!(crate::links::frontmatter(&pack)["column_4"].as_str(), Some("Bag"));
    assert!(pack.contains("Status: Ask for an update."));
    assert!(run().created_paths.is_empty());
}

#[test]
fn conflicting_zip_parts_and_folder_paths_are_caught_before_import() {
    use crate::api::{ImportBundleFile, ImportBundleRequest};
    let dir = tempfile::tempdir().unwrap();
    let ws = Workspace::open(dir.path()).unwrap();
    let first = make_zip(&[("Note.md", b"first")]);
    let second = make_zip(&[("Note.md", b"other")]);
    let archive = make_zip(&[("Part1.zip", &first), ("Part2.zip", &second)]);
    let error = import_archive_bytes(&ws, &archive, ImportFormat::Notion, "Copy", None).unwrap_err();
    assert!(error.to_string().contains("Note.md"));
    let mut bundle = ImportBundleRequest {
        format: ImportFormat::Obsidian,
        target_dir: "Copy".into(),
        files: vec![
            ImportBundleFile { rel_path: "Note.md".into(), data_base64: "YQ==".into() },
            ImportBundleFile { rel_path: "./Note.md".into(), data_base64: "Yg==".into() },
        ],
    };
    assert!(super::import_bundle(&ws, &bundle).unwrap_err().to_string().contains("Note.md"));
    assert!(!dir.path().join("Copy").exists());
    bundle.files[1].data_base64 = "YQ==".into();
    assert_eq!(super::import_bundle(&ws, &bundle).unwrap().notes_created, 1);
    assert_eq!(fs::read(dir.path().join("Copy/Note.md")).unwrap(), b"a");
    bundle.target_dir = "./.kandinsky/plugins".into();
    assert!(super::import_bundle(&ws, &bundle).is_err());
    assert!(!dir.path().join(".kandinsky/plugins/Note.md").exists());
}

/// Read only the ZIP bytes. Never open the source as a workspace or print paths, titles, or warnings.
#[test]
#[ignore = "provide KANDINSKY_TEST_OBSIDIAN_ZIP or KANDINSKY_TEST_NOTION_ZIP to validate private exports locally"]
fn supplied_export_zips() {
    for (key, format) in
        [("KANDINSKY_TEST_OBSIDIAN_ZIP", ImportFormat::Obsidian), ("KANDINSKY_TEST_NOTION_ZIP", ImportFormat::Notion)]
    {
        let Some(path) = std::env::var_os(key) else {
            eprintln!("Skipped {key} because it is unset");
            continue;
        };
        let bytes = fs::read(&path).expect("Could not read the selected ZIP");
        let original = Sha256::digest(&bytes);
        let dest = tempfile::tempdir().unwrap();
        let ws = Workspace::open(dest.path()).unwrap();
        let run = || {
            import_archive_bytes(&ws, &bytes, format, "Copy", Some("Export.zip"))
                .unwrap_or_else(|_| panic!("Unable to import the ZIP supplied by {key}"))
        };
        let first = run();
        assert!(first.notes_created > 0 || first.bases_created > 0, "No pages or Bases imported for {key}");
        assert_eq!(first.created_paths.len(), (first.notes_created + first.bases_created + first.attachments_saved) as usize);
        for path in &first.created_paths {
            assert!(ws.resolve(path).is_ok_and(|p| p.is_file()), "Missing output in the disposable workspace");
        }
        assert!(run().created_paths.is_empty(), "A repeated import generated extra files for {key}");
        drop(bytes);
        let current = fs::read(&path).expect("Could not verify the selected ZIP");
        assert!(original == Sha256::digest(current), "The supplied ZIP changed during validation");
        eprintln!(
            "{key} imported {} notes, {} Bases and {} attachments with {} warnings",
            first.notes_created,
            first.bases_created,
            first.attachments_saved,
            first.warnings.len()
        );
    }
}
