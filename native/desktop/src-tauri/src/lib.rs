use tauri::{webview::NewWindowResponse, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

fn is_internal_webview_url(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => {
            if url.host_str() == Some("tauri.localhost") && url.port().is_none() {
                return true;
            }
            #[cfg(debug_assertions)]
            {
                if matches!(url.host_str(), Some("localhost" | "127.0.0.1")) {
                    return true;
                }
            }
            false
        }
        _ => false,
    }
}

fn is_internal_blob_url(url: &Url) -> bool {
    if url.scheme() != "blob" {
        return false;
    }
    let raw = url.as_str();
    raw.starts_with("blob:http://tauri.localhost/")
        || raw.starts_with("blob:https://tauri.localhost/")
        || raw.starts_with("blob:tauri://localhost/")
}

fn is_external_http_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && !is_internal_webview_url(url)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let nav_handle = app.handle().clone();
            let popup_handle = app.handle().clone();

            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("FinDeck")
                .inner_size(1280.0, 820.0)
                .min_inner_size(380.0, 600.0)
                .center()
                .resizable(true)
                .on_navigation(move |url| {
                    if is_internal_webview_url(url) || is_internal_blob_url(url) {
                        return true;
                    }
                    if is_external_http_url(url) {
                        let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                })
                .on_new_window(move |url, _features| {
                    if is_internal_blob_url(&url) {
                        return NewWindowResponse::Allow;
                    }
                    if is_external_http_url(&url) {
                        let _ = popup_handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FinDeck desktop application");
}
