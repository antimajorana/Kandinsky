//! The usage journal (docs/guides/MALLEABLE.md R5): what the user does in Kandinsky — files opened, searches acted
//! on, commands run — appended to `.kandinsky/cache/usage.jsonl` (derived, local, rebuildable by just
//! using Kandinsky; capped). The toolsmith's miners read it (`suggest.rs`), and it is the one record of the files opened
//! lately ([`opened`]: the palette's recent files, the `[[` list's ranking, the phone's Home).
use crate::config::Config;
use crate::{Result, Workspace};
use std::path::Path;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const JOURNAL: &str = ".kandinsky/cache/usage.jsonl";
/// Past this size the oldest half is dropped: patterns are recent habits, not history.
const CAP_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export)]
pub enum UsageEvent {
    /// A file shown in a pane.
    Open { path: String },
    /// A search whose result the user opened (typing alone is not recorded).
    Search { q: String },
    /// A palette / keyboard command.
    Command { id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    /// Unix seconds.
    pub t: i64,
    #[serde(flatten)]
    pub event: UsageEvent,
}

pub fn record(ws: &Workspace, event: UsageEvent) -> Result<()> {
    record_at(ws, event, chrono::Utc::now().timestamp())
}

pub fn record_at(ws: &Workspace, event: UsageEvent, t: i64) -> Result<()> {
    use crate::vault_write::cache;
    let path = crate::state_dir::join(ws.root(), JOURNAL);
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > CAP_BYTES) {
        // as bytes: the middle may fall inside a character (`Réunion.md`), and one bad byte must not empty the journal
        let text = std::fs::read(&path)?;
        let keep = text.len() / 2;
        let cut = text[keep..].iter().position(|&b| b == b'\n').map_or(text.len(), |i| keep + i + 1);
        cache::write(&path, &text[cut..])?;
    }
    let line = serde_json::to_string(&Entry { t, event }).map_err(anyhow::Error::from)?;
    cache::append(&path, format!("{line}\n").as_bytes())
}

/// Every readable entry, oldest first (a malformed line is skipped, never fatal).
pub fn read(ws: &Workspace) -> Vec<Entry> {
    entries(&read_last(ws.root(), u64::MAX)).collect()
}

// Walk backwards until the caller has enough distinct results. Parsing the
// entire journal on every open grows slower throughout an editing session.
fn entries(raw: &[u8]) -> impl DoubleEndedIterator<Item = Entry> + '_ {
    raw.split(|b| *b == b'\n').filter(|line| !line.is_empty()).filter_map(|line| serde_json::from_slice(line).ok())
}

/// The entries in the journal's last `bytes` (the line cut at the start dropped), oldest first.
fn read_last(root: &Path, bytes: u64) -> Vec<u8> {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut f) = std::fs::File::open(crate::state_dir::join(root, JOURNAL)) else { return Vec::new() };
    let len = f.metadata().map_or(0, |m| m.len());
    // Include a preceding newline so a complete first entry is not discarded.
    let from = len.saturating_sub(bytes.saturating_add(1));
    let mut raw = Vec::new();
    if f.seek(SeekFrom::Start(from)).and_then(|_| f.read_to_end(&mut raw)).is_err() {
        return Vec::new();
    }
    if from > 0 {
        let start = raw.iter().position(|&b| b == b'\n').map_or(raw.len(), |i| i + 1);
        raw.drain(..start);
    }
    raw
}

/// The user's files opened lately, newest first, once each, at most `limit`; gone files and the agent's own
/// (`editor.index_exclude`) left out.
pub fn opened(root: &Path, cfg: &Config, limit: usize) -> Vec<String> {
    // the `[[` list asks on every key: only the journal's end (thousands of its newest entries), not all 2 MB of it
    let mut out: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for e in entries(&read_last(root, 256 * 1024)).rev() {
        if out.len() >= limit {
            break;
        }
        if let UsageEvent::Open { path } = e.event {
            if seen.insert(path.clone()) && !cfg.is_agent_file(&path) && root.join(&path).is_file() {
                out.push(path);
            }
        }
    }
    out
}

/// The commands run lately (`GET /api/recent/commands`: the palette lists them first), newest first, once each, at
/// most `limit`.
pub fn commands(ws: &Workspace, limit: usize) -> Vec<String> {
    let newest = |bytes| {
        let mut out: Vec<String> = Vec::new();
        for e in entries(&read_last(ws.root(), bytes)).rev() {
            if out.len() >= limit {
                break;
            }
            if let UsageEvent::Command { id } = e.event {
                if !out.contains(&id) {
                    out.push(id);
                }
            }
        }
        out
    };
    // asked each time the palette opens: the journal's end first, all 2 MB of it only when that holds too few
    let out = newest(256 * 1024);
    if out.len() >= limit { out } else { newest(u64::MAX) }
}

/// The files to come back to (`GET /api/recent`: the palette, the phone's Home): [`opened`], then the ones changed
/// lately to fill up to `limit`.
pub fn recent(ws: &Workspace, limit: usize) -> Result<Vec<String>> {
    let cfg = ws.config()?;
    let mut out = opened(ws.root(), &cfg, limit);
    if out.len() >= limit {
        return Ok(out);
    }
    let mut changed: Vec<(std::time::SystemTime, String)> = crate::walk::files(ws.root(), &cfg)
        .filter(|(_, rel)| !cfg.is_agent_file(rel) && !out.contains(rel))
        .filter_map(|(abs, rel)| Some((std::fs::metadata(abs).ok()?.modified().ok()?, rel)))
        .collect();
    changed.sort_by_key(|b| std::cmp::Reverse(b.0));
    out.extend(changed.into_iter().map(|(_, rel)| rel).take(limit - out.len()));
    Ok(out)
}

#[cfg(test)]
mod recent_tests {
    use super::*;

    #[test]
    fn bounded_recent_reads_handle_exact_boundaries_and_partial_utf8() {
        let t = tempfile::tempdir().unwrap();
        let journal = crate::state_dir::join(t.path(), JOURNAL);
        std::fs::create_dir_all(journal.parent().unwrap()).unwrap();
        let last = "{\"t\":3,\"kind\":\"open\",\"path\":\"fin.md\"}\n";
        std::fs::write(&journal, format!("invalid\n{{\"t\":2,\"kind\":\"open\",\"path\":\"café\"}}\n{last}")).unwrap();
        for size in [last.len(), last.len() + 4] {
            assert_eq!(read_last(t.path(), size as u64), last.as_bytes());
        }
        assert_eq!(entries(&read_last(t.path(), u64::MAX)).rev().map(|e| e.t).collect::<Vec<_>>(), [3, 2]);
    }

    #[test]
    fn recent_puts_opened_files_first_then_changed_ones_and_skips_gone_files() {
        let t = tempfile::tempdir().unwrap();
        for f in ["a.md", "b.md", "c.md"] {
            std::fs::write(t.path().join(f), "x").unwrap();
        }
        let ws = Workspace::open(t.path()).unwrap();
        for p in ["b.md", "gone.md", "a.md", "b.md"] {
            record(&ws, UsageEvent::Open { path: p.into() }).unwrap();
        }
        let r = recent(&ws, 10).unwrap();
        assert_eq!(&r[..3], ["b.md", "a.md", "c.md"], "opened newest first, once each; then the rest by change: {r:?}");
        assert!(!r.contains(&"gone.md".to_string()));
        assert_eq!(recent(&ws, 1).unwrap(), ["b.md"]);
    }

    /// Over the cap the older half goes; the cut may fall inside a non-ASCII character.
    #[test]
    fn a_full_journal_is_halved_whatever_letters_it_holds() {
        let t = tempfile::tempdir().unwrap();
        let ws = Workspace::open(t.path()).unwrap();
        let journal = crate::state_dir::join(t.path(), JOURNAL);
        std::fs::create_dir_all(journal.parent().unwrap()).unwrap();
        // every byte offset of a line is tried as the middle by the varying lengths
        let mut text = String::new();
        let mut i = 0;
        while text.len() as u64 <= CAP_BYTES {
            text.push_str(&format!("{{\"t\":{i},\"kind\":\"open\",\"path\":\"Réunion é{}.md\"}}\n", "é".repeat(i % 7)));
            i += 1;
        }
        std::fs::write(&journal, &text).unwrap();
        record(&ws, UsageEvent::Open { path: "x.md".into() }).unwrap();
        assert!(std::fs::metadata(&journal).unwrap().len() < CAP_BYTES);
        assert!(std::fs::read_to_string(&journal).unwrap().lines().last().is_some_and(|l| l.contains("x.md")), "the new entry kept");
    }

    #[test]
    fn commands_are_the_ones_run_lately_newest_first_once_each() {
        let t = tempfile::tempdir().unwrap();
        let ws = Workspace::open(t.path()).unwrap();
        for id in ["a", "b", "a", "c"] {
            record(&ws, UsageEvent::Command { id: id.into() }).unwrap();
        }
        record(&ws, UsageEvent::Open { path: "x.md".into() }).unwrap();
        assert_eq!(commands(&ws, 10), ["c", "a", "b"]);
        assert_eq!(commands(&ws, 2), ["c", "a"]);
    }
}
