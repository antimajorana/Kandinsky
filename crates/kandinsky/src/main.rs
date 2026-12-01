//! `kandinsky`: the CLI face of the command registry. Talks to a running server when there is one
//! (so the UI updates live), otherwise works on the files directly — Kandinsky never has to run.
use anyhow::{bail, Context, Result};
use kandinsky_core::api::{CaptureResult, ServerFile, Today};
use kandinsky_core::{capture, commands, today, workspace, Workspace};
use clap::{Parser, Subcommand};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;

mod mcp;

#[derive(Parser)]
#[command(name = "kandinsky", version, about = "Kandinsky workspace: serve, capture, run commands, open files")]
struct Cli {
    /// Workspace folder (default: nearest ancestor with `.kandinsky/`, else the current dir).
    #[arg(long, global = true)]
    workspace: Option<PathBuf>,
    #[command(subcommand)]
    action: Action,
}

#[derive(Subcommand)]
enum ServerAction {
    /// What is set: the sign-in mode, whether a password is set, the tokens, the sessions.
    Status,
    /// Set or change the owner's password (asked on the terminal, or read from stdin when piped).
    Password,
    /// A device token for an app (the phone: `--scope capture`); printed once.
    Token {
        name: String,
        #[arg(long, value_enum, default_value = "capture")]
        scope: TokenScope,
    },
    /// Remove a device token by its name.
    Revoke { name: String },
    /// End every browser's session (device tokens stay).
    SignOutAll,
    /// The sign-in gate's bypass key (asked on the terminal, or read from stdin): Kandinsky's apps that hold it get their
    /// device token with it, without the gate's page or Kandinsky's password.
    GateKey {
        /// The header the gate checks the key in.
        #[arg(long, default_value = "X-Api-Key")]
        header: String,
        /// Forget the key: the apps sign in on a page again.
        #[arg(long)]
        forget: bool,
    },
}

#[derive(Clone, Copy, clap::ValueEnum)]
enum TokenScope {
    Capture,
    Full,
}

#[derive(Subcommand)]
enum Action {
    /// Serve a workspace over HTTP/WS on 127.0.0.1; with `--listen`, to the network, everyone signed in (docs/guides/SERVER.md).
    Serve {
        dir: Option<PathBuf>,
        #[arg(long, default_value_t = 7717)]
        port: u16,
        /// Server mode: listen on this address (e.g. 0.0.0.0:7700), with the sign-in of `kandinsky server`.
        #[arg(long)]
        listen: Option<std::net::SocketAddr>,
        /// Server mode, several vaults: every folder in DIR is a vault at /v/<folder>/ (a container's /vaults).
        #[arg(long, requires = "listen", conflicts_with = "dir")]
        vaults_in: Option<PathBuf>,
        /// Server mode, several vaults: NAME=PATH, repeatable; served at /v/NAME/.
        #[arg(long = "vault", value_name = "NAME=PATH", requires = "listen", conflicts_with = "dir")]
        vaults: Vec<String>,
    },
    /// Server mode's sign-in: the password, device tokens, sessions (kept in ~/.config/kandinsky and ~/.local/state/kandinsky).
    Server {
        #[command(subcommand)]
        action: ServerAction,
    },
    /// Append a timestamped line to today's log (reads stdin when no text is given).
    Capture { text: Vec<String> },
    /// Run a command by id, e.g. `kandinsky cmd notify '{"title":"done"}'`.
    Cmd { id: String, args: Option<String> },
    /// Open a file in the running Kandinsky UI.
    Open {
        path: PathBuf,
        #[arg(long)]
        line: Option<u32>,
    },
    /// Print today's focus, log, open tasks and activity.
    Today,
    /// Make the note (`<paper>/<citekey>.md`) of every reference that has none, so every paper is a file `[[citekey]]`
    /// links to; the vault's `literature` template shapes them, notes already there are never touched. The same as
    /// `kandinsky plugin call catalog-papers notes` (the Zotero sync command runs it after each sync).
    PaperNotes,
    /// Run an MCP server on stdio for Claude Code (register in `.mcp.json`).
    Mcp,
    /// Print the guide to extending Kandinsky from inside a vault (pages, commands, plugins) — for
    /// people and for AI agents; `--develop` prints the guide to changing Kandinsky itself.
    Guide {
        #[arg(long)]
        develop: bool,
    },
    /// Plugins of this vault: install (copied into .kandinsky/plugins/), update, remove, list.
    Plugin {
        #[command(subcommand)]
        action: PluginAction,
    },
    /// Drawings made small (docs/design/DESIGN-drawing-size.md): compact JSON, pen points rounded, pictures at most
    /// 2000 px (opaque ones as JPEG). Says what it would do; `--apply` does it, originals copied to .kandinsky/trash/ first.
    Drawings {
        #[arg(long)]
        apply: bool,
    },
    /// Audit indexed Markdown notes' frontmatter against `properties.yaml` and the vault link index.
    PropertiesAudit {
        /// Also flag properties not declared in `properties.yaml`.
        #[arg(long)]
        strict: bool,
        /// Print machine-readable JSON instead of human lines.
        #[arg(long)]
        json: bool,
        /// Exit 0 even when note issues or schema problems are found.
        #[arg(long)]
        no_fail: bool,
    },
    /// Migrate a local Zotero database (`zotero.sqlite` + `storage/` + linked attachments, collections, notes &
    /// highlights) into this vault's `catalog-papers` library without copying PDFs already in `external_pdf_roots`.
    /// Dry-run by default; pass `--apply` to write notes.
    ImportZotero {
        /// Explicit Zotero data folder (default: auto-discover from Windows/macOS/Linux Zotero profile `prefs.js`).
        #[arg(long)]
        zotero: Option<PathBuf>,
        /// Explicit Zotero linked-attachment base folder (`extensions.zotero.baseAttachmentPath`).
        #[arg(long)]
        base_attachments: Option<PathBuf>,
        /// Write `<citekey>.md` notes, `pdf-marks` annotations and `refs/refs.bib` (without `--apply`, prints dry-run report).
        #[arg(long)]
        apply: bool,
        /// Print full JSON report.
        #[arg(long)]
        json: bool,
    },
    /// Capture a paper from a `kandinsky://capture-paper?...` URI, DOI, arXiv ID, or web URL into `catalog-papers`.
    CapturePaper {
        /// URI, DOI, arXiv ID, or URL to add.
        target: String,
    },
    /// Scan configured `external_pdf_roots` recursively for PDFs, indexing papers and `@book` entries in place
    /// without copying files and deriving collections from subfolders. Dry-run by default; pass `--apply` or
    /// `--dry-run=false` to write notes and update `refs.bib`.
    ScanExternalRoots {
        /// Write `<citekey>.md` notes and update `refs/refs.bib` (without `--apply`, defaults to dry-run preview).
        #[arg(long, conflicts_with = "dry_run")]
        apply: bool,
        /// Preview without writing (`true` by default; pass `--dry-run=false` to apply changes).
        #[arg(long, num_args = 0..=1, default_missing_value = "true", conflicts_with = "apply")]
        dry_run: Option<bool>,
        /// Scan only this configured external PDF root (for example `../Library/Papers`).
        #[arg(long)]
        root: Option<String>,
        /// Delay in milliseconds between remote metadata lookups.
        #[arg(long)]
        rate_limit_ms: Option<u64>,
        /// Cap on remote metadata lookups during this scan.
        #[arg(long)]
        max_lookups: Option<usize>,
        /// Rename scanned PDFs in place inside their current subfolder (`--rename` / `--rename=false`; defaults to plugin setting `rename_on_scan`).
        #[arg(long, num_args = 0..=1, default_missing_value = "true")]
        rename: Option<bool>,
        /// Print full JSON report.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand)]
enum PluginAction {
    /// Copy a plugin into the vault from a folder, a git address or a .zip / .tar.gz. It arrives
    /// switched on (--off keeps it off, to read what it may do first).
    Install {
        from: String,
        /// The plugin's folder name in the vault (default: the last part of `from`).
        #[arg(long)]
        id: Option<String>,
        /// Keep it switched off, to read what it may do first.
        #[arg(long)]
        off: bool,
    },
    /// Install again from where the plugin came; the vault's own settings are kept, the old copy goes to .kandinsky/trash/.
    Update { id: String },
    /// Move a plugin's folder to .kandinsky/trash/.
    Remove { id: String },
    /// The plugins of this vault, whether they are on, and what each may do.
    List,
    /// Ask a plugin's helper, in the running Kandinsky: `kandinsky plugin call catalog-papers import '{"path": "x.pdf"}'`.
    /// The answer is printed as JSON.
    Call {
        id: String,
        method: String,
        /// The method's parameters, a JSON object.
        params: Option<String>,
    },
}

/// What a plugin asks to be allowed, in plain words (the same sentence Settings shows).
fn may(p: &kandinsky_core::plugins::Permissions, helper: bool) -> String {
    let mut parts = Vec::new();
    if p.net.iter().any(|h| h == "*") {
        parts.push("talk to any server on the network".into());
    } else if !p.net.is_empty() {
        parts.push(format!("talk to {}", p.net.join(", ")));
    }
    if p.secrets {
        parts.push("keep secrets (outside the vault)".into());
    }
    if helper {
        parts.push("run a program of its own".into());
    }
    if parts.is_empty() { "nothing outside the page".into() } else { parts.join(" · ") }
}

fn plugin_action(ws: &Workspace, action: PluginAction) -> Result<()> {
    use kandinsky_core::plugin_install::{self as inst, Source};
    let root = ws.root();
    let report = |verb: &str, r: &inst::Installed| {
        println!("{verb} {} — {}{}", r.id, r.title, r.version.as_deref().map(|v| format!(" v{v}")).unwrap_or_default());
        println!("  may: {}", may(&r.permissions, r.has_helper));
        if let Some(old) = &r.replaced {
            println!("  the copy it replaced is in {old}");
        }
        if !r.adopted.is_empty() {
            println!("  took over the plugins it replaces (settings and secrets kept); moved to the trash: {}", r.adopted.join(", "));
        }
    };
    match action {
        PluginAction::Install { from, id, off } => {
            let r = inst::install(root, &Source::parse(&from), id.as_deref(), false)?;
            report("installed", &r);
            if off {
                inst::set_off(root, &r.id, true)?;
                println!("  kept switched off: switch it on in Settings → Plugins");
            } else {
                println!("  switched on");
            }
        }
        PluginAction::Update { id } => {
            let r = inst::update(root, &id)?;
            report("updated", &r);
            println!("  {}", if r.on { "still switched on" } else { "still switched off" });
        }
        PluginAction::Remove { id } => println!("removed {id}: its folder is in {}", inst::remove(root, &id)?),
        PluginAction::Call { .. } => unreachable!("answered by the running Kandinsky, before"),
        PluginAction::List => {
            let off = ws.config()?.effective_plugins_off();
            for p in kandinsky_core::plugins::list(root) {
                let state = if p.error.is_some() { "broken" } else if off.contains(&p.id) { "off" } else { "on" };
                println!("{:<8}{} — {}{}", state, p.id, p.title, p.version.as_deref().map(|v| format!(" v{v}")).unwrap_or_default());
                match &p.error {
                    Some(e) => println!("        {e}"),
                    None => {
                        println!("        may: {}", may(&p.permissions, p.has_helper));
                        if let Some(from) = &p.from {
                            println!("        from: {from}  (kandinsky plugin update {})", p.id);
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

// The guides travel inside the binary, so every vault has them whatever is installed where.
const GUIDE_EXTENDING: &str = include_str!("../../../docs/guides/EXTENDING.md");
const GUIDE_DEVELOPING: &str = include_str!("../../../docs/guides/DEVELOPING.md");

fn workspace_root(flag: Option<PathBuf>) -> Result<PathBuf> {
    if let Some(p) = flag {
        return Ok(p);
    }
    let cwd = std::env::current_dir()?;
    Ok(workspace::find_root(&cwd).unwrap_or(cwd))
}

/// The folder `kandinsky serve` serves when none is named: the vault around the current folder, or the current folder —
/// never the home folder itself, which a newcomer's first `kandinsky serve` would otherwise index whole and write into.
fn serve_root(flag: Option<PathBuf>) -> Result<PathBuf> {
    let root = workspace_root(flag.clone())?;
    let home = std::env::var_os("HOME").map(PathBuf::from).and_then(|h| h.canonicalize().ok());
    let is_home = home.is_some_and(|h| root.canonicalize().is_ok_and(|r| r == h));
    // a vault from before the rename has `.atlas/`: the core renames it when it serves the vault (state_dir.rs)
    let is_vault = workspace::is_vault(&root);
    if flag.is_none() && is_home && !is_vault {
        anyhow::bail!("no vault here: name the folder to serve, e.g. `kandinsky serve ~/Notes` (a new folder becomes a new vault)");
    }
    if !is_vault {
        eprintln!("kandinsky: {} is not a vault yet: Kandinsky adds its .kandinsky/ folder and a Home.page there", root.display());
    }
    Ok(root)
}

/// A live server for this workspace: `server.json` exists, and the port answers for our root.
pub(crate) struct Server {
    base: String,
    http: reqwest::Client,
}

/// What [`Server::reach`] found.
pub(crate) enum Reach {
    Live(Server),
    /// A core serves this workspace but turns this program away; its reason.
    Refused(String),
    Absent,
}

/// Who this program is to the core (`x-kandinsky-client`): "mcp" while `kandinsky mcp` runs, so a server can refuse agents.
pub(crate) static CLIENT: std::sync::OnceLock<&'static str> = std::sync::OnceLock::new();

impl Server {
    pub(crate) async fn find(ws: &Workspace) -> Option<Self> {
        match Self::reach(ws).await {
            Reach::Live(s) => Some(s),
            Reach::Refused(_) | Reach::Absent => None,
        }
    }

    /// The core serving this workspace: live, there but turning this program away (its words), or not running.
    pub(crate) async fn reach(ws: &Workspace) -> Reach {
        let Some(sf) = std::fs::read_to_string(ws.cache_dir().join("server.json")).ok().and_then(|t| serde_json::from_str::<ServerFile>(&t).ok()) else {
            return Reach::Absent;
        };
        let base = format!("http://127.0.0.1:{}{}", sf.port, sf.path);
        let Some(http) = Self::client(sf.port) else { return Reach::Absent };
        let Ok(resp) = http.get(format!("{base}/api/workspace")).header("x-kandinsky", "1").header(kandinsky_core::legacy::HEADER, "1").timeout(Duration::from_millis(800)).send().await else {
            return Reach::Absent;
        };
        if matches!(resp.status(), reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN) {
            let body: Value = resp.json().await.unwrap_or_default();
            return Reach::Refused(body["error"].as_str().unwrap_or("refused").to_string());
        }
        match resp.json::<Value>().await {
            Ok(info) if info["root"].as_str() == Some(&*ws.root().to_string_lossy()) => Reach::Live(Self { base, http }),
            _ => Reach::Absent,
        }
    }

    /// A client that signs in as this program: `kandinsky mcp` as its agent (KANDINSKY_AGENT_TOKEN, put in the agent's MCP
    /// config by Settings → Agents), anything else with this machine's key (auth.rs `local_key_file`).
    fn client(port: u16) -> Option<reqwest::Client> {
        let mut h = reqwest::header::HeaderMap::new();
        let agent = (CLIENT.get() == Some(&"mcp")).then(|| kandinsky_core::env::var("AGENT_TOKEN")).flatten().filter(|t| !t.trim().is_empty());
        if let Some(key) = agent.or_else(|| kandinsky_core::auth::local_key(port)) {
            h.insert(reqwest::header::AUTHORIZATION, format!("Bearer {}", key.trim()).parse().ok()?);
        }
        if let Some(c) = CLIENT.get() {
            h.insert(kandinsky_core::auth::CLIENT_HEADER, reqwest::header::HeaderValue::from_static(c));
        }
        reqwest::Client::builder().use_preconfigured_tls(kandinsky_core::tls_chain::config()).timeout(Duration::from_secs(40)).default_headers(h).build().ok()
    }

    pub(crate) async fn get(&self, path: &str) -> Result<Value> {
        let resp = self.http.get(format!("{}{path}", self.base)).header("x-kandinsky", "1").header(kandinsky_core::legacy::HEADER, "1").send().await?;
        Ok(resp.error_for_status()?.json().await?)
    }

    /// A JSON body to `path`, waiting up to `timeout` for the answer; a refused request carries the core's own words.
    pub(crate) async fn post(&self, path: &str, body: &Value, timeout: Duration) -> Result<Value> {
        let resp = self.http.post(format!("{}{path}", self.base)).header("x-kandinsky", "1").header(kandinsky_core::legacy::HEADER, "1").json(body).timeout(timeout).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            return Err(anyhow::anyhow!("{status}: {}", resp.text().await.unwrap_or_default()));
        }
        // a route that answers 204 (a tick) has no body: null, not a parse error
        let text = resp.text().await?;
        Ok(if text.trim().is_empty() { Value::Null } else { serde_json::from_str(&text)? })
    }

    #[expect(dead_code)]
    pub(crate) async fn put(&self, path: &str, body: &Value) -> Result<Value> {
        let resp = self.http.put(format!("{}{path}", self.base)).header("x-kandinsky", "1").header(kandinsky_core::legacy::HEADER, "1").json(body).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            return Err(anyhow::anyhow!("{status}: {}", resp.text().await.unwrap_or_default()));
        }
        let text = resp.text().await?;
        Ok(if text.trim().is_empty() { Value::Null } else { serde_json::from_str(&text)? })
    }

    pub(crate) async fn cmd(&self, id: &str, args: Value) -> Result<Value> {
        let resp: Value = self
            .http
            .post(format!("{}/api/cmd/{id}", self.base))
            .header("x-kandinsky", "1").header(kandinsky_core::legacy::HEADER, "1")
            .json(&json!({ "args": args }))
            .send()
            .await?
            .json()
            .await
            .context("server reply")?;
        unwrap_cmd(resp)
    }
}

/// Every folder of `dir` (hidden ones aside) as a vault named after it, in name order.
fn vaults_in_dir(dir: &Path) -> Result<Vec<kandinsky_core::server::Served>> {
    let mut out: Vec<_> = std::fs::read_dir(dir)
        .with_context(|| format!("--vaults-in {}", dir.display()))?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()) && !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| kandinsky_core::server::Served { name: e.file_name().to_string_lossy().into_owned(), root: e.path() })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    anyhow::ensure!(!out.is_empty(), "no vault folders in {}", dir.display());
    Ok(out)
}

/// `kandinsky server …`: the same Auth the server and Settings → Server use (a running server reads the password at once,
/// tokens when it starts again — or make them in Settings, which changes the running one).
fn server_action(action: &ServerAction) -> Result<()> {
    use kandinsky_core::auth::{Auth, Scope};
    let auth = Auth::load()?;
    match action {
        ServerAction::Status => {
            let s = auth.settings();
            println!("gate key: {}", s.gate_key.as_ref().map_or("not set".to_string(), |g| format!("set, in {}", g.header)));
            println!("sign-in: {:?}; password: {}; trusted proxies: [{}]; plain HTTP from others: {}; AI agents: {}", s.auth, if s.password_hash.is_some() { "set" } else { "not set" }, s.trusted_proxies.iter().map(ToString::to_string).collect::<Vec<_>>().join(", "), s.allow_plain_http, if s.mcp { "on" } else { "off" });
            for t in auth.tokens() {
                println!("  token {:<16} {:?}, last used {}", t.name, t.scope, t.last_used.map_or("never".into(), |u| chrono::DateTime::from_timestamp(u as i64, 0).map_or(u.to_string(), |d| d.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string())));
            }
            println!("{} browser session(s); files: {} and {}", auth.session_count(), kandinsky_core::auth::settings_file().display(), kandinsky_core::auth::state_file().display());
            if let Some(why) = auth.not_ready() {
                println!("not ready to serve: {why}");
            }
        }
        ServerAction::Password => {
            let current = auth.settings().password_hash.is_some().then(|| ask("Current password: ")).transpose()?;
            let new = ask("New password (10 characters or more): ")?;
            if std::io::IsTerminal::is_terminal(&std::io::stdin()) && ask("Again: ")? != new {
                anyhow::bail!("the two differ: nothing changed");
            }
            auth.set_password(current.as_deref(), &new)?;
            println!("password set ({})", kandinsky_core::auth::settings_file().display());
        }
        ServerAction::Token { name, scope } => {
            let scope = match scope {
                TokenScope::Capture => Scope::Capture,
                TokenScope::Full => Scope::Full,
            };
            let token = auth.add_token(name, scope)?;
            eprintln!("token for “{name}” ({scope:?}) — shown once, give it to the app:");
            println!("{token}");
        }
        ServerAction::Revoke { name } => {
            anyhow::ensure!(auth.revoke_token(name), "no token named “{name}”");
            println!("revoked “{name}”");
        }
        ServerAction::SignOutAll => println!("{} session(s) ended", auth.sign_out_everywhere()),
        ServerAction::GateKey { header, forget: true } => {
            auth.set_gate_key(header, None)?;
            println!("gate key forgotten");
        }
        ServerAction::GateKey { header, forget: false } => {
            auth.set_gate_key(header, Some(&ask("The gate's bypass key: ")?))?;
            println!("gate key set: apps sending it in {header} get their token ({})", kandinsky_core::auth::settings_file().display());
        }
    }
    Ok(())
}

/// A line from the terminal with the echo off (stty), or from stdin when it is not a terminal (scripts, tests).
fn ask(prompt: &str) -> Result<String> {
    use std::io::{BufRead, IsTerminal, Write};
    let tty = std::io::stdin().is_terminal();
    if tty {
        eprint!("{prompt}");
        std::io::stderr().flush()?;
        let _ = std::process::Command::new("stty").arg("-echo").stdin(std::process::Stdio::inherit()).status();
    }
    let mut line = String::new();
    let read = std::io::stdin().lock().read_line(&mut line);
    if tty {
        let _ = std::process::Command::new("stty").arg("echo").stdin(std::process::Stdio::inherit()).status();
        eprintln!();
    }
    read?;
    Ok(line.trim_end_matches(['\n', '\r']).to_string())
}

fn unwrap_cmd(resp: Value) -> Result<Value> {
    match resp["ok"].as_bool() {
        Some(true) => Ok(resp["result"].clone()),
        _ => bail!("{}", resp["error"].as_str().unwrap_or("command failed")),
    }
}

fn print_value(v: &Value) {
    match v {
        Value::String(s) => println!("{s}"),
        Value::Null => {}
        v => println!("{}", serde_json::to_string_pretty(v).unwrap_or_default()),
    }
}

fn print_today(t: &Today) {
    println!("# Today {}\n", t.date);
    match &t.focus.text {
        Some(text) if !text.trim().is_empty() => println!("## Focus ({})\n{}\n", t.focus.path, text.trim_end()),
        _ => println!("## Focus ({}) — empty\n", t.focus.path),
    }
    match &t.log.text {
        Some(text) => println!("## Log ({})\n{}\n", t.log.path, text.trim_end()),
        None => println!("## Log ({}) — nothing captured yet\n", t.log.path),
    }
    println!("## Open tasks ({})", t.tasks.len());
    for task in t.tasks.iter().take(30) {
        println!("- [ ] {}  ({}:{})", task.text, task.path, task.line);
    }
    if t.tasks.len() > 30 {
        println!("  … {} more", t.tasks.len() - 30);
    }
    println!("\n## Since yesterday: {} commits, {} changed files", t.activity.commits.len(), t.activity.changed.len());
    for c in &t.activity.commits {
        println!("  {} {}", c.hash, c.subject);
    }
    for c in t.activity.changed.iter().take(15) {
        println!("  ~ {}", c.path);
    }
}

/// `kandinsky open` takes paths relative to the cwd; the API wants them relative to the workspace.
fn to_workspace_rel(ws: &Workspace, path: &Path) -> Result<String> {
    let abs = std::env::current_dir()?.join(path);
    let abs = abs.canonicalize().with_context(|| format!("{}", abs.display()))?;
    abs.strip_prefix(ws.root())
        .map(|_| ws.rel(&abs))
        .map_err(|_| anyhow::anyhow!("{} is outside the workspace {}", abs.display(), ws.root().display()))
}

#[tokio::main]
async fn main() -> Result<()> {
    let cli = Cli::parse();
    if let Action::Server { action } = &cli.action {
        return server_action(action);
    }
    if let Action::Serve { dir, port, listen, vaults_in, vaults } = &cli.action {
        use kandinsky_core::server::{Listen, Served, Vaults};
        let what = if let Some(dir) = vaults_in {
            Vaults::Many(vaults_in_dir(dir)?)
        } else if !vaults.is_empty() {
            let named = vaults.iter().map(|v| {
                let (name, path) = v.split_once('=').ok_or_else(|| anyhow::anyhow!("--vault {v}: NAME=PATH"))?;
                Ok(Served { name: name.to_string(), root: PathBuf::from(path) })
            });
            Vaults::Many(named.collect::<Result<_>>()?)
        } else {
            Vaults::One(match dir {
                Some(d) => d.clone(),
                None => serve_root(cli.workspace.clone())?,
            })
        };
        if let Vaults::Many(list) = &what {
            for v in list {
                eprintln!("kandinsky: vault “{}” at /v/{}/ ({})", v.name, v.name, v.root.display());
            }
        }
        let handle = match listen {
            None => kandinsky_core::server::serve_vaults(what, Listen::Local(*port, kandinsky_core::local_lock::Lock::from_env())).await?,
            Some(addr) => {
                let auth = kandinsky_core::auth::Auth::load()?;
                eprintln!("kandinsky: server mode, sign-in: {:?} ({})", auth.settings().auth, kandinsky_core::auth::settings_file().display());
                kandinsky_core::server::serve_vaults(what, Listen::Server { addr: *addr, auth: Box::new(auth) }).await?
            }
        };
        // locked (KANDINSKY_LOCAL_LOCK=1): the address with a one-time code, the only way a browser gets in
        let at = listen.map_or_else(|| handle.open_url(), |a| format!("http://{a}/ (and this machine: {})", handle.url()));
        eprintln!("kandinsky: serving {} at {at}", handle.info().root.display());
        tokio::signal::ctrl_c().await?;
        eprintln!("kandinsky: shutting down");
        return handle.shutdown().await;
    }

    if let Action::Guide { develop } = cli.action {
        print!("{}", if develop { GUIDE_DEVELOPING } else { GUIDE_EXTENDING });
        return Ok(());
    }
    let ws = Workspace::open(workspace_root(cli.workspace)?)?;
    // this process writes the vault too (drawings, plugins, a capture with no core running, MCP): a mirrored
    // vault's writes take the server's lease here as they do in the serving core
    kandinsky_core::mirror_guard::install_for_mirror(&ws);
    if let Action::Mcp = cli.action {
        return mcp::serve(ws).await;
    }
    if let Action::Drawings { apply } = cli.action {
        let r = tokio::task::block_in_place(|| kandinsky_core::drawing_compact::compact_all(ws.root(), &ws.config()?, apply))?;
        let mb = |b: u64| b as f64 / 1e6;
        for (path, before, after) in &r.drawings {
            println!("{} {path}: {:.1} MB → {:.1} MB", if apply { "compacted" } else { "would compact" }, mb(*before), mb(*after));
        }
        let (b, a) = r.drawings.iter().fold((0, 0), |(b, a), d| (b + d.1, a + d.2));
        match r.snapshot {
            Some(s) => println!("{} drawings, {:.1} MB → {:.1} MB; the originals: {s}", r.drawings.len(), mb(b), mb(a)),
            None if apply => println!("nothing to compact"),
            None => println!("{} drawings, {:.1} MB → {:.1} MB — run again with --apply", r.drawings.len(), mb(b), mb(a)),
        }
        return Ok(());
    }
    let call = match &cli.action {
        Action::Plugin { action: PluginAction::Call { id, method, params } } => Some((id.clone(), method.clone(), params.clone())),
        Action::PaperNotes => Some(("catalog-papers".into(), "notes".into(), None)),
        _ => None,
    };
    if let Some((id, method, params)) = call {
        let params: Value = match params {
            Some(p) => serde_json::from_str(&p).context("params must be JSON")?,
            None => json!({}),
        };
        // a helper calls back into its vault's core, so it runs in the running Kandinsky (the window's or `kandinsky serve`'s)
        let Some(s) = Server::find(&ws).await else { bail!("Kandinsky is not running for {}: open the vault (or `kandinsky serve` it) first", ws.root().display()) };
        let v = s.post(&format!("/api/plugins/{id}/helper"), &json!({ "method": method, "params": params, "timeout_secs": 3600 }), Duration::from_secs(3605)).await?;
        print_value(&v);
        return Ok(());
    }
    if let Action::Plugin { action } = cli.action {
        let replaced = match &action {
            PluginAction::Update { id } | PluginAction::Remove { id } => Some(id.clone()),
            _ => None,
        };
        plugin_action(&ws, action)?; // files only: works with or without a running Kandinsky
        // a running Kandinsky would go on calling the old helper program: stop it, the next call starts the new one
        if let (Some(id), Some(s)) = (replaced, Server::find(&ws).await) {
            match s.post(&format!("/api/plugins/{id}/helper/stop"), &json!({}), Duration::from_secs(5)).await {
                Ok(_) => println!("  the running Kandinsky starts its new helper on the next call"),
                Err(e) => println!("  the running Kandinsky still has the old helper ({e}): restart the plugin in Settings"),
            }
        }
        return Ok(());
    }
    if let Action::PropertiesAudit { strict, json: as_json, no_fail } = cli.action {
        let report = kandinsky_core::properties_audit::audit(ws.root(), &ws.config()?, strict);
        if as_json {
            println!("{}", serde_json::to_string_pretty(&report)?);
        } else {
            for p in &report.spec_problems {
                eprintln!("[spec] {p}");
            }
            for i in &report.issues {
                println!("{}:{} [{:?}] {} — {}", i.path, i.line, i.kind, i.key, i.message);
            }
            println!(
                "{} notes scanned, {} issue(s){}",
                report.notes_scanned,
                report.issues.len(),
                if report.spec_found { format!(" ({})", report.spec_path) } else { " (no properties.yaml found)".into() }
            );
        }
        if !no_fail && (!report.issues.is_empty() || !report.spec_problems.is_empty()) {
            std::process::exit(1);
        }
        return Ok(());
    }
    if let Action::ImportZotero { zotero, base_attachments, apply, json: as_json } = cli.action {
        let params = json!({
            "dry_run": !apply,
            "data_dir": zotero.map(|p| p.to_string_lossy().into_owned()),
            "base_attachment_path": base_attachments.map(|p| p.to_string_lossy().into_owned()),
        });
        let v = call_plugin_method(&ws, "catalog-papers", "import_zotero", params).await?;
        if as_json {
            print_value(&v);
        } else {
            println!(
                "{} Zotero migration: {} item(s), {} linked PDF(s) in place, {} storage PDF(s) {}, {} collection(s), {} reading note(s), {} pdf-marks annotation(s)",
                if apply { "Applied" } else { "Dry-run" },
                v["total_items"].as_u64().unwrap_or(0),
                v["linked_pdfs_in_place"].as_u64().unwrap_or(0),
                v["storage_pdfs_copied"].as_u64().unwrap_or(0),
                if apply { "copied" } else { "to copy" },
                v["collections_mapped"].as_u64().unwrap_or(0),
                v["notes_imported"].as_u64().unwrap_or(0),
                v["annotations_imported"].as_u64().unwrap_or(0),
            );
            if let Some(warns) = v["warnings"].as_array() {
                for w in warns.iter().filter_map(Value::as_str).take(20) {
                    println!("  warning: {w}");
                }
            }
            if !apply {
                println!("Run again with --apply to write notes into {}", ws.root().display());
            }
        }
        return Ok(());
    }
    if let Action::ScanExternalRoots { apply, dry_run, root, rate_limit_ms, max_lookups, rename, json: as_json } = cli.action {
        let is_dry_run = if apply { false } else { dry_run.unwrap_or(true) };
        let mut map = serde_json::Map::new();
        map.insert("dry_run".into(), Value::Bool(is_dry_run));
        if let Some(r) = root.filter(|s| !s.trim().is_empty()) {
            map.insert("root".into(), Value::String(r));
        }
        if let Some(ms) = rate_limit_ms {
            map.insert("rate_limit_ms".into(), json!(ms));
        }
        if let Some(max) = max_lookups {
            map.insert("max_lookups".into(), json!(max));
        }
        if let Some(ren) = rename {
            map.insert("rename".into(), Value::Bool(ren));
        }
        let v = call_plugin_method(&ws, "catalog-papers", "scan_external_roots", Value::Object(map)).await?;
        if as_json {
            print_value(&v);
        } else {
            let count_of = |k: &str| -> u64 {
                v[k].as_u64().or_else(|| v[k].as_array().map(|a| a.len() as u64)).unwrap_or(0)
            };
            let applied = !v["dry_run"].as_bool().unwrap_or(is_dry_run);
            let renamed = count_of("renamed");
            let renamed_part = if renamed > 0 { format!(", {renamed} renamed") } else { String::new() };
            println!(
                "{} external roots scan: {} root(s), {} PDF(s) — {} created, {} updated, {} moved, {} unchanged, {} enriched{renamed_part}, {} skipped, {} error(s)",
                if applied { "Applied" } else { "Dry-run" },
                count_of("roots_scanned"),
                count_of("total_pdfs"),
                count_of("created"),
                count_of("updated"),
                count_of("moved"),
                count_of("unchanged"),
                count_of("enriched"),
                count_of("skipped"),
                count_of("errors"),
            );
            if let Some(items) = v["items"].as_array() {
                for item in items.iter().take(50) {
                    let action = item["action"].as_str().unwrap_or("?");
                    let key = item["citekey"].as_str().unwrap_or("");
                    let title = item["title"].as_str().unwrap_or("");
                    let kind = item["kind"].as_str().unwrap_or("");
                    let bibtex_type = item["bibtex_type"].as_str().unwrap_or("");
                    let pdf_ref = item["pdf_ref"].as_str().or_else(|| item["pdf_path"].as_str()).unwrap_or("");
                    let renamed_from = item["renamed_from"].as_str().filter(|s| !s.is_empty());
                    if let Some(err) = item["error"].as_str().filter(|s| !s.is_empty()) {
                        println!("  [{action}] {pdf_ref} — error: {err}");
                    } else if action != "unchanged" || renamed_from.is_some() {
                        if let Some(old_ref) = renamed_from {
                            println!("  [{action}] {key} ({kind} / @{bibtex_type}): {title} — {old_ref} -> {pdf_ref}");
                        } else {
                            println!("  [{action}] {key} ({kind} / @{bibtex_type}): {title} — {pdf_ref}");
                        }
                    }
                }
                if items.len() > 50 {
                    println!("  … {} more item(s) (pass --json for full list)", items.len() - 50);
                }
            }
            if !applied {
                println!("Run again with --apply to write notes into {}", ws.root().display());
            }
        }
        return Ok(());
    }
    if let Action::CapturePaper { target } = cli.action {
        let parsed = parse_capture_paper_target(&target);
        let v = call_plugin_method(&ws, "catalog-papers", "add", parsed).await?;
        print_value(&v);
        return Ok(());
    }
    let server = Server::find(&ws).await;
    match cli.action {
        Action::Serve { .. } | Action::Server { .. } | Action::Mcp | Action::Guide { .. } | Action::Plugin { .. } | Action::PaperNotes | Action::Drawings { .. } | Action::PropertiesAudit { .. } | Action::ImportZotero { .. } | Action::ScanExternalRoots { .. } | Action::CapturePaper { .. } => unreachable!("handled above"),
        Action::Capture { text } => {
            let text = if text.is_empty() { std::io::read_to_string(std::io::stdin())? } else { text.join(" ") };
            let r: CaptureResult = match &server {
                Some(s) => serde_json::from_value(s.cmd("capture", json!({ "text": text })).await?)?,
                None => capture::capture_unserved(ws.root(), &ws.config()?, &text)?,
            };
            println!("{}:{}", r.path, r.line);
        }
        Action::Cmd { id, args } => {
            let args: Value = match args {
                Some(a) => serde_json::from_str(&a).context("args must be a JSON object")?,
                None => json!({}),
            };
            let v = match &server {
                Some(s) => s.cmd(&id, args).await?,
                // No UI: run locally; UI-only commands (open/notify/focus) then report no listener.
                None => {
                    let bus = kandinsky_core::events::EventBus::default();
                    commands::run(&ws, &bus, commands::Command::resolve(ws.root(), &id, args)?).await?
                }
            };
            print_value(&v);
        }
        Action::Open { path, line } => {
            let Some(s) = &server else { bail!("Kandinsky is not running for {}", ws.root().display()) };
            let rel = to_workspace_rel(&ws, &path)?;
            s.cmd("open", json!({ "path": rel, "line": line })).await?;
        }
        Action::Today => print_today(&today::today(ws.root(), &ws.config()?)?),
    }
    Ok(())
}

pub(crate) struct HelpersGuard(pub(crate) kandinsky_core::helper::Helpers);

impl Drop for HelpersGuard {
    fn drop(&mut self) {
        self.0.shutdown();
    }
}

/// Local helper manager wired to an in-process vault router so offline plugin callbacks work,
/// guaranteed to stop all helpers and break the router cycle when dropped.
pub(crate) fn standalone_helpers(ws: &Workspace) -> (kandinsky_core::helper::Helpers, HelpersGuard) {
    let bus = kandinsky_core::events::EventBus::default();
    let local = kandinsky_core::helper::Helpers::new(ws.root(), bus.clone());
    local.answer_with(kandinsky_core::server::standalone_helper_router(ws.clone(), bus, local.clone()));
    let guard = HelpersGuard(local.clone());
    (local, guard)
}

/// Calls a plugin helper method through the running Kandinsky server when open, else in a local helper process.
async fn call_plugin_method(ws: &Workspace, id: &str, method: &str, params: Value) -> Result<Value> {
    if let Some(s) = Server::find(ws).await {
        return s.post(&format!("/api/plugins/{id}/helper"), &json!({ "method": method, "params": params, "timeout_secs": 3600 }), Duration::from_secs(3605)).await;
    }
    let cfg = ws.config()?;
    let store = kandinsky_core::secrets::Store::for_vault(ws.root());
    let full = kandinsky_core::plugin_tools::page_call_params(ws.root(), &cfg, &store, id, params)?;
    let (local, _guard) = standalone_helpers(ws);
    Ok(local.call(id, method, full, Duration::from_secs(3600)).await?)
}

/// Parses either a `kandinsky://capture-paper?url=...&doi=...&title=...` bookmarklet URI or a plain DOI/arXiv/URL string.
fn parse_capture_paper_target(raw: &str) -> Value {
    let t = raw.trim();
    if t.starts_with("kandinsky://capture-paper") || t.starts_with("kandinsky://paper") {
        if let Ok(u) = reqwest::Url::parse(t) {
            let mut map = serde_json::Map::new();
            for (k, v) in u.query_pairs() {
                if !v.trim().is_empty() {
                    map.insert(k.into_owned(), Value::String(v.into_owned()));
                }
            }
            let best = map.get("doi").or_else(|| map.get("arxiv")).or_else(|| map.get("url")).or_else(|| map.get("id")).or_else(|| map.get("title")).cloned();
            if let Some(id_val) = best {
                map.entry("id".to_string()).or_insert(id_val);
            }
            return Value::Object(map);
        }
    }
    json!({ "id": t })
}
