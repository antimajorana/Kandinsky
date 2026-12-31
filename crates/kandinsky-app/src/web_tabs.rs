//! Windows browser tabs are child HWNDs. Web content never receives Tauri IPC or the editor's profile.
//! Wry objects stay on the UI thread, keyed by their owner and a mount-specific id (not the URL).
use kandinsky_core::platform::dirs::{app, Base};
use serde::Deserialize;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::HashMap;
use tauri::{Manager, Url, WebviewWindow};
use webview2_com::{
    ClearBrowsingDataCompletedHandler,
    Microsoft::Web::WebView2::Win32::{ICoreWebView2Profile2, ICoreWebView2_13},
};
use windows_core::Interface;
use wry::{MemoryUsageLevel, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

type Key = (String, String);
thread_local! {
    static GENERATION: RefCell<HashMap<String, u64>> = RefCell::new(HashMap::new());
    static TABS: RefCell<HashMap<Key, WebView>> = RefCell::new(HashMap::new());
}

pub fn allow(application: &tauri::App, url: &Url) -> tauri::Result<()> {
    let cap = tauri::ipc::CapabilityBuilder::new("web-tabs")
        .local(cfg!(debug_assertions))
        .webview("main")
        .webview("guest-*")
        .remote(format!("{}/*", url.origin().ascii_serialization()))
        .permission("allow-native-web")
        .permission("allow-schedule-reminders");
    application.add_capability(cap)
}

pub fn forget_window(label: &str) {
    GENERATION.with(|current| *current.borrow_mut().entry(label.to_owned()).or_default() += 1);
    let _removed = TABS.with(|tabs| tabs.borrow_mut().extract_if(|(owner, _), _| owner == label).collect::<Vec<_>>());
}

fn address(raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

#[derive(Deserialize)]
pub struct Bounds {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

impl Bounds {
    fn rect(self) -> wry::Rect {
        wry::Rect {
            position: wry::dpi::PhysicalPosition::new(self.x.min(65535) as i32, self.y.min(65535) as i32).into(),
            size: wry::dpi::PhysicalSize::new(self.width.clamp(1, 65535), self.height.clamp(1, 65535)).into(),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Request {
    Mount { url: String, bounds: Bounds },
    Place { bounds: Bounds },
    Navigate { url: String },
    Hide,
    Close,
    Back,
    Forward,
    Reload,
    Status,
    Article { request: u32 },
    Find { text: String, step: i32 },
    Findend,
    Forget,
}

fn emit(parent: &WebviewWindow, id: &str, data: Value) {
    let detail = json!({"id": id, "data": data});
    let _ = parent.eval(format!("window.dispatchEvent(new CustomEvent('kandinsky-native-page',{{detail:{detail}}}))"));
}

fn build(parent: &WebviewWindow, id: &str, url: &str, bounds: Bounds) -> wry::Result<WebView> {
    let mut profile = WebContext::new(Some(app(Base::State).join("web-tabs")));
    let event = || {
        let (window, tab) = (parent.clone(), id.to_owned());
        move |value| emit(&window, &tab, value)
    };
    let (page, title, popup, edit) = (event(), event(), event(), event());
    WebViewBuilder::new_with_web_context(&mut profile)
        .with_additional_browser_args("--winhttp-proxy-resolver")
        .with_bounds(bounds.rect())
        .with_visible(false)
        .with_focused(false)
        .with_url(url)
        .with_navigation_handler(|s| address(&s).is_some())
        .with_on_page_load_handler(move |phase, location| {
            if let Some(u) = address(&location) {
                page(json!({"url":u.as_str(), "loading":matches!(phase, wry::PageLoadEvent::Started)}));
            }
        })
        .with_document_title_changed_handler(move |s| title(json!({"title":s.chars().take(240).collect::<String>()})))
        .with_new_window_req_handler(move |target, _| {
            if let Some(u) = address(&target) {
                popup(json!({"open":u.as_str()}));
            }
            wry::NewWindowResponse::Deny
        })
        // A web page can only mark itself as in use. No commands, credentials or form text cross this channel.
        .with_initialization_script_for_main_only(
            "addEventListener('input',()=>window.ipc.postMessage('editing'),{once:true,capture:true});",
            false,
        )
        .with_ipc_handler(move |message| {
            if message.body() == "editing" {
                edit(json!({"editing":true}));
            }
        })
        .build_as_child(parent)
}

fn perform(parent: &WebviewWindow, id: &str, request: Request) -> anyhow::Result<Value> {
    let key = (parent.label().to_string(), id.to_owned());
    if let Request::Mount { url, bounds } = request {
        let uri = address(&url).ok_or_else(|| anyhow::anyhow!("Expected a web address"))?;
        // WebView2 pumps messages during creation. Never hold the tab map across that call.
        let current = || GENERATION.with(|map| map.borrow().get(&key.0).copied().unwrap_or_default());
        let before = current();
        let view = build(parent, id, uri.as_str(), bounds)?;
        anyhow::ensure!(before == current(), "Window changed during browser startup");
        TABS.with(|tabs| tabs.borrow_mut().insert(key, view));
        return Ok(Value::Null);
    }
    if matches!(request, Request::Close) {
        TABS.with(|tabs| tabs.borrow_mut().remove(&key));
        return Ok(Value::Null);
    }
    TABS.with(|tabs| {
        let views = tabs.borrow();
        let view = views.get(&key).ok_or_else(|| anyhow::anyhow!("This browser tab is no longer open"))?;
        match request {
            Request::Place { bounds } => {
                view.set_bounds(bounds.rect())?;
                view.set_visible(true)?;
                let _ = view.set_memory_usage_level(MemoryUsageLevel::Normal);
            }
            Request::Hide => {
                view.set_visible(false)?;
                let _ = view.set_memory_usage_level(MemoryUsageLevel::Low);
            }
            // SAFETY: the live WebView2 controller belongs to this UI thread. The BOOL outputs are valid for the call.
            Request::Back => unsafe { view.webview().GoBack()? },
            Request::Forward => unsafe { view.webview().GoForward()? },
            Request::Reload => view.reload()?,
            Request::Navigate { url } => view.load_url(address(&url).ok_or_else(|| anyhow::anyhow!("Expected a web address"))?.as_str())?,
            Request::Status => {
                let (mut back, mut forward) = (windows_core::BOOL::default(), windows_core::BOOL::default());
                unsafe {
                    view.webview().CanGoBack(&mut back)?;
                    view.webview().CanGoForward(&mut forward)?;
                }
                return Ok(json!({"url":view.url()?, "back":back.as_bool(), "forward":forward.as_bool()}));
            }
            Request::Article { .. } | Request::Find { .. } => {
                let serial = if let Request::Article { request } = &request { Some(*request) } else { None };
                let script = match request {
                    Request::Find { text, step } => format!(
                        "(()=>{{const t={},s=document.body?.innerText||''; if(!t)return 0; if({step})window.find(t,false,{step}<0,true);return s.toLowerCase().split(t.toLowerCase()).length-1;}})()",
                        json!(text)),
                    _ => include_str!("article.js").to_owned(),
                };
                let (window, tab) = (parent.clone(), id.to_owned());
                let field = if serial.is_some() { "article" } else { "found" };
                let source = view.url()?;
                view.evaluate_script_with_callback(&script, move |result| {
                    let value = serde_json::from_str::<Value>(&result).unwrap_or_default();
                    emit(&window, &tab, json!({ (field):value, "source":source, "request":serial }));
                })?;
            }
            Request::Findend => view.evaluate_script("getSelection()?.removeAllRanges()")?,
            Request::Mount { .. } | Request::Close | Request::Forget => unreachable!(),
        }
        Ok(Value::Null)
    })
}

fn clear(parent: &WebviewWindow, complete: tokio::sync::oneshot::Sender<Result<(), String>>) -> anyhow::Result<()> {
    anyhow::ensure!(TABS.with(|tabs| tabs.borrow().is_empty()), "Close web tabs before clearing site data.");
    let blank = build(parent, "clear", "about:blank", Bounds { x: 0, y: 0, width: 1, height: 1 })?;
    // SAFETY: this is a WebView2 child on its owning UI thread. Keep it alive until WebView2 reports
    // completion and clear only the dedicated browsing profile, never the editor, drafts or preferences.
    unsafe {
        let profile = blank.webview().cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile2>()?;
        profile.ClearBrowsingDataAll(&ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
            let _held = blank;
            let _ = complete.send(result.map_err(|e| e.to_string()));
            Ok(())
        })))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn native_web(window: WebviewWindow, id: String, request: Request) -> Result<Value, String> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err("Invalid tab identifier".into());
    }
    if matches!(request, Request::Forget) {
        let (ready, wait) = tokio::sync::oneshot::channel();
        let (done, completion) = tokio::sync::oneshot::channel();
        let parent = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = ready.send(clear(&parent, done).map_err(|e| e.to_string()));
            })
            .map_err(|e| e.to_string())?;
        wait.await.map_err(|_| "Window closed".to_string())??;
        tokio::time::timeout(std::time::Duration::from_secs(30), completion)
            .await
            .map_err(|_| "Site data clearing timed out".to_string())?
            .map_err(|_| "The browser closed before clearing site data".to_string())??;
        return Ok(Value::Null);
    }
    let (send, receive) = tokio::sync::oneshot::channel();
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = send.send(perform(&parent, &id, request).map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    receive.await.map_err(|_| "Window closed".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_web_addresses_without_credentials() {
        assert!(address("https://example.org/a?b=c#d").is_some());
        for s in [
            "https://user:secret@example.org",
            "file:///C:/test",
            "javascript:void(0)",
            "data:text/html,test",
            "kandinsky://capture",
        ] {
            assert!(address(s).is_none());
        }
    }
}
