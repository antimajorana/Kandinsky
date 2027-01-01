//! The home document (docs/guides/MALLEABLE.md, "everything is a file"): the first screen is a file the user
//! reshapes — by default `Home.page`, a layout (page.rs); a `.md` works too. Kandinsky writes it once, from the
//! template below, when it does not exist; after that it is the user's note and never rewritten.
use crate::{Result, Workspace};

/// A markdown home (`home = "Home.md"`): the same blocks, as view blocks in a note.
pub const MD_TEMPLATE: &str = r#"Your home page: a note like any other. Write in it, reorder or delete the blocks, add your own.

```view
type: greeting
```

```view
type: capture
```

```view
type: focus
```

```view
type: deadlines
```

```view
type: tasks
```
"#;

/// The home document's path, created from its template if missing; None when `home` is off.
pub fn ensure(ws: &Workspace) -> Result<Option<String>> {
    let home = ws.config()?.home;
    if home.trim().is_empty() {
        return Ok(None);
    }
    let path = ws.resolve(&home)?;
    if !path.exists() {
        // A `.page` (the default) is a layout file and a `.md` has blocks in a note. Made only if still
        // missing: two windows starting at once never replace one the user already changed
        let t = if home.ends_with(".page") { crate::page::HOME_TEMPLATE } else { MD_TEMPLATE };
        let _ = crate::vault_write::create(&path, t.as_bytes())?;
    }
    Ok(Some(home))
}

/// Match only the untouched previous template, including on Windows checkouts with CRLF.
pub fn page_title(text: &str) -> Option<String> {
    let text = if text.lines().eq(crate::page::LEGACY_HOME_TEMPLATE.lines()) { crate::page::HOME_TEMPLATE } else { text };
    crate::page::parse(text).ok()?.title
}

#[cfg(test)]
mod tests {
    #[test]
    fn written_once_then_left_alone() {
        let d = tempfile::tempdir().unwrap();
        let ws = crate::Workspace::open(d.path()).unwrap();
        assert_eq!(super::ensure(&ws).unwrap().as_deref(), Some("Home.page"));
        assert_eq!(std::fs::read_to_string(d.path().join("Home.page")).unwrap(), crate::page::HOME_TEMPLATE);
        std::fs::write(d.path().join("Home.page"), "mine").unwrap();
        super::ensure(&ws).unwrap();
        assert_eq!(std::fs::read_to_string(d.path().join("Home.page")).unwrap(), "mine", "never rewritten");
        std::fs::create_dir_all(d.path().join(".kandinsky")).unwrap();
        std::fs::write(d.path().join(".kandinsky/config.toml"), "home = \"\"\n").unwrap();
        assert_eq!(super::ensure(&ws).unwrap(), None);
    }

    #[test]
    fn the_title_tracks_the_displayed_home_template() {
        // include_str! preserves checkout line endings, which may already be CRLF.
        let legacy = crate::page::LEGACY_HOME_TEMPLATE.replace("\r\n", "\n");
        for sample in [legacy.clone(), legacy.replace('\n', "\r\n")] {
            assert_eq!(super::page_title(&sample).as_deref(), Some("Home"));
            assert_eq!(super::page_title(&format!("# My layout\n{sample}")).as_deref(), Some("Today"));
        }
    }
}
