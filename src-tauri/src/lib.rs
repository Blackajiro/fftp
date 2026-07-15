#![forbid(unsafe_code)]

mod ssh;

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use ssh::{ConnectInput, ConnectResult, DirectoryListing, TransferStatus, Workspace};
use tauri::Emitter;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};

#[derive(Default)]
struct AppState {
    workspaces: Mutex<HashMap<String, Arc<Workspace>>>,
    transfers: Arc<Mutex<HashMap<String, TransferStatus>>>,
    global_paused: Arc<Mutex<bool>>,
    transfer_limiter: Arc<ssh::TransferLimiter>,
}

#[derive(serde::Serialize)]
struct LocalEntry {
    name: String,
    path: String,
    kind: String, // "file" or "directory"
    size: u64,
    modified: u64, // timestamp
}

#[tauri::command]
async fn connect(
    input: ConnectInput,
    state: tauri::State<'_, AppState>,
) -> Result<ConnectResult, String> {
    let (result, workspace) = tauri::async_runtime::spawn_blocking(move || ssh::connect(input))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|error| error.to_string())?;

    if let Some((id, workspace)) = workspace {
        state
            .workspaces
            .lock()
            .map_err(|_| "Internal workspace lock failed".to_owned())?
            .insert(id, Arc::new(workspace));
    }
    Ok(result)
}

#[tauri::command]
fn disconnect(connection_id: String, state: tauri::State<'_, AppState>) -> Result<(), String> {
    state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed".to_owned())?
        .remove(&connection_id);
    Ok(())
}

#[tauri::command]
fn import_ssh_config() -> Result<Vec<ssh::ConnectionProfile>, String> {
    ssh::import_ssh_config()
}

#[tauri::command]
fn list_directory(
    connection_id: String,
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<DirectoryListing, String> {
    let workspaces = state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed")?;
    workspaces
        .get(&connection_id)
        .ok_or_else(|| "This connection is no longer active".to_owned())?
        .list_directory(&token)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_directory_path(
    connection_id: String,
    path: String,
    state: tauri::State<'_, AppState>,
) -> Result<ssh::DirectoryListing, String> {
    workspace(&state, &connection_id)?
        .list_directory_path(&path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn terminal_open(
    connection_id: String,
    columns: u32,
    rows: u32,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let workspaces = state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed")?;
    workspaces
        .get(&connection_id)
        .ok_or_else(|| "This connection is no longer active".to_owned())?
        .terminal_open(columns, rows)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn terminal_read(
    connection_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<u8>, String> {
    let workspaces = state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed")?;
    workspaces
        .get(&connection_id)
        .ok_or_else(|| "This connection is no longer active".to_owned())?
        .terminal_read()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn terminal_write(
    connection_id: String,
    data: Vec<u8>,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let workspaces = state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed")?;
    workspaces
        .get(&connection_id)
        .ok_or_else(|| "This connection is no longer active".to_owned())?
        .terminal_write(&data)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn terminal_resize(
    connection_id: String,
    columns: u32,
    rows: u32,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let workspaces = state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed")?;
    workspaces
        .get(&connection_id)
        .ok_or_else(|| "This connection is no longer active".to_owned())?
        .terminal_resize(columns, rows)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn terminal_open_directory(
    connection_id: String,
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    workspace(&state, &connection_id)?
        .terminal_open_directory(&token)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_directory(
    connection_id: String,
    parent_token: String,
    name: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    workspace(&state, &connection_id)?
        .create_directory(&parent_token, &name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_file(
    connection_id: String,
    parent_token: String,
    name: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    workspace(&state, &connection_id)?
        .create_file(&parent_token, &name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn rename_entry(
    connection_id: String,
    token: String,
    new_name: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    workspace(&state, &connection_id)?
        .rename_entry(&token, &new_name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_entry(
    connection_id: String,
    token: String,
    is_directory: bool,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    workspace(&state, &connection_id)?
        .delete_entry(&token, is_directory)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn upload_file(
    connection_id: String,
    local_path: String,
    destination_token: String,
    conflict_strategy: ssh::ConflictStrategy,
    transfer_id: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let workspace = workspace(&state, &connection_id)?;

    // Add transfer tracker
    {
        let mut transfers = state.transfers.lock().unwrap();
        transfers.insert(
            transfer_id.clone(),
            TransferStatus {
                is_paused: false,
                is_cancelled: false,
            },
        );
    }

    let transfers_clone = state.transfers.clone();
    let global_paused_clone = state.global_paused.clone();
    let transfer_limiter = state.transfer_limiter.clone();
    let transfer_id_clone = transfer_id.clone();
    let connection_id_clone = connection_id.clone();

    let res = tauri::async_runtime::spawn_blocking(move || {
        let context = ssh::TransferContext {
            app: &app,
            connection_id: &connection_id_clone,
            statuses: &transfers_clone,
            global_paused: &global_paused_clone,
            transfer_id: &transfer_id_clone,
            limiter: &transfer_limiter,
        };
        workspace.upload(&context, &local_path, &destination_token, conflict_strategy)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string());

    // Clean up transfer tracker when finished
    {
        let mut transfers = state.transfers.lock().unwrap();
        transfers.remove(&transfer_id);
    }
    res
}

#[tauri::command]
async fn check_remote_conflicts(
    connection_id: String,
    destination_token: String,
    local_paths: Vec<String>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<ssh::ConflictItem>, String> {
    let workspace = workspace(&state, &connection_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.check_conflicts(&local_paths, &destination_token)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn download_file(
    connection_id: String,
    remote_token: String,
    local_path: String,
    conflict_strategy: ssh::DownloadConflictStrategy,
    transfer_id: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    let workspace = workspace(&state, &connection_id)?;

    // Add transfer tracker
    {
        let mut transfers = state.transfers.lock().unwrap();
        transfers.insert(
            transfer_id.clone(),
            TransferStatus {
                is_paused: false,
                is_cancelled: false,
            },
        );
    }

    let transfers_clone = state.transfers.clone();
    let global_paused_clone = state.global_paused.clone();
    let transfer_limiter = state.transfer_limiter.clone();
    let transfer_id_clone = transfer_id.clone();
    let connection_id_clone = connection_id.clone();

    let res = tauri::async_runtime::spawn_blocking(move || {
        let context = ssh::TransferContext {
            app: &app,
            connection_id: &connection_id_clone,
            statuses: &transfers_clone,
            global_paused: &global_paused_clone,
            transfer_id: &transfer_id_clone,
            limiter: &transfer_limiter,
        };
        workspace.download(&context, &remote_token, &local_path, conflict_strategy)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string());

    // Clean up transfer tracker when finished
    {
        let mut transfers = state.transfers.lock().unwrap();
        transfers.remove(&transfer_id);
    }
    res
}

#[tauri::command]
async fn set_remote_permissions(
    connection_id: String,
    token: String,
    mode: u32,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let workspace = workspace(&state, &connection_id)?;
    tauri::async_runtime::spawn_blocking(move || workspace.set_permissions(&token, mode))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn pause_all_transfers(paused: bool, state: tauri::State<'_, AppState>) {
    let mut global = state.global_paused.lock().unwrap();
    *global = paused;
}

#[tauri::command]
fn cancel_transfer(transfer_id: String, state: tauri::State<'_, AppState>) {
    let mut transfers = state.transfers.lock().unwrap();
    if let Some(status) = transfers.get_mut(&transfer_id) {
        status.is_cancelled = true;
    }
}

#[tauri::command]
fn cancel_all_transfers(state: tauri::State<'_, AppState>) {
    let mut transfers = state.transfers.lock().unwrap();
    for status in transfers.values_mut() {
        status.is_cancelled = true;
    }
    let mut global = state.global_paused.lock().unwrap();
    *global = false;
}

// Local PC Filesystem Commands
#[tauri::command]
fn local_get_home_dir() -> Result<String, String> {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map_err(|_| "Could not find home directory".to_owned())
}

#[tauri::command]
fn local_list_directory(path: String) -> Result<Vec<LocalEntry>, String> {
    let dir_path = std::path::Path::new(&path);
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(dir_path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let metadata = entry.metadata().map_err(|error| error.to_string())?;
        let file_name = entry.file_name().to_string_lossy().into_owned();

        let kind = if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            "directory".to_string()
        } else {
            "file".to_string()
        };

        let size = metadata.len();
        let modified = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        entries.push(LocalEntry {
            name: file_name,
            path: entry.path().to_string_lossy().into_owned(),
            kind,
            size,
            modified,
        });
    }

    // Sort directories first, then files, alphabetically
    entries.sort_by(|a, b| {
        let a_is_dir = a.kind == "directory";
        let b_is_dir = b.kind == "directory";
        if a_is_dir != b_is_dir {
            b_is_dir.cmp(&a_is_dir)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });

    Ok(entries)
}

#[tauri::command]
fn local_path_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

fn local_child_path(parent: &str, name: &str) -> Result<std::path::PathBuf, String> {
    let path = std::path::Path::new(name);
    if name.is_empty()
        || path.is_absolute()
        || path.components().count() != 1
        || name == "."
        || name == ".."
    {
        return Err("Use a single file or folder name".to_owned());
    }
    Ok(std::path::Path::new(parent).join(path))
}

#[tauri::command]
fn local_create_directory(parent: String, name: String) -> Result<(), String> {
    let path = local_child_path(&parent, &name)?;
    std::fs::create_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_create_file(parent: String, name: String) -> Result<(), String> {
    let path = local_child_path(&parent, &name)?;
    std::fs::File::create(path)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_rename_entry(path: String, new_name: String) -> Result<(), String> {
    let source = std::path::Path::new(&path);
    let parent = source.parent().ok_or("No parent folder")?;
    let destination = local_child_path(&parent.to_string_lossy(), &new_name)?;
    std::fs::rename(source, destination).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_delete_entry(path: String, _is_directory: bool) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if p.is_dir() {
        std::fs::remove_dir_all(p).map_err(|e| e.to_string())
    } else {
        std::fs::remove_file(p).map_err(|e| e.to_string())
    }
}

fn copy_dir_all(
    src: impl AsRef<std::path::Path>,
    dst: impl AsRef<std::path::Path>,
) -> std::io::Result<()> {
    std::fs::create_dir_all(&dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_all(entry.path(), dst.as_ref().join(entry.file_name()))?;
        } else {
            std::fs::copy(entry.path(), dst.as_ref().join(entry.file_name()))?;
        }
    }
    Ok(())
}

fn local_transfer_destination(
    source: &std::path::Path,
    destination_directory: &str,
) -> Result<std::path::PathBuf, String> {
    if !source.exists() {
        return Err("Source does not exist".to_owned());
    }
    let destination_directory = std::path::Path::new(destination_directory);
    if !destination_directory.is_dir() {
        return Err("Destination is not a directory".to_owned());
    }
    if source.is_dir() {
        let source = source.canonicalize().map_err(|error| error.to_string())?;
        let destination = destination_directory
            .canonicalize()
            .map_err(|error| error.to_string())?;
        if destination.starts_with(&source) {
            return Err("Cannot move or copy a folder into itself".to_owned());
        }
    }
    let name = source.file_name().ok_or("Invalid source name")?;
    let destination = destination_directory.join(name);
    if destination.exists() {
        return Err("A destination item with the same name already exists".to_owned());
    }
    Ok(destination)
}

#[tauri::command]
fn local_move_entry(path: String, destination_directory: String) -> Result<(), String> {
    let source = std::path::Path::new(&path);
    let destination = local_transfer_destination(source, &destination_directory)?;
    std::fs::rename(source, destination).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_copy_entry(
    path: String,
    destination_directory: String,
    _is_directory: bool,
) -> Result<(), String> {
    let source = std::path::Path::new(&path);
    let destination = local_transfer_destination(source, &destination_directory)?;
    let is_dir = source.is_dir();
    if is_dir {
        copy_dir_all(source, &destination).map_err(|e| e.to_string())
    } else {
        std::fs::copy(source, destination)
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn move_remote_entry(
    connection_id: String,
    token: String,
    destination_directory_token: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let ws = workspace(&state, &connection_id)?;
    ws.move_entry(&token, &destination_directory_token)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_remote_entry(
    connection_id: String,
    token: String,
    destination_directory_token: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let ws = workspace(&state, &connection_id)?;
    ws.copy_entry(&token, &destination_directory_token)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_saved_password(profile_id: String) -> Result<String, String> {
    keyring::Entry::new("app.fftp.desktop", &profile_id)
        .map_err(|e| e.to_string())?
        .get_password()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_password(profile_id: String, secret: String) -> Result<(), String> {
    let entry = keyring::Entry::new("app.fftp.desktop", &profile_id).map_err(|e| e.to_string())?;
    if secret.is_empty() {
        let _ = entry.delete_credential();
    } else {
        entry.set_password(&secret).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn export_connections_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|error| error.to_string())
}

#[tauri::command]
fn import_connections_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|error| error.to_string())
}

fn workspace(state: &tauri::State<'_, AppState>, id: &str) -> Result<Arc<Workspace>, String> {
    state
        .workspaces
        .lock()
        .map_err(|_| "Internal workspace lock failed".to_owned())?
        .get(id)
        .cloned()
        .ok_or_else(|| "This connection is no longer active".to_owned())
}

fn open_browser_url(url: &str) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd")
        .args(&["/c", "start", url])
        .spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

#[tauri::command]
fn start_drag_files(
    app: tauri::AppHandle,
    window: tauri::Window,
    paths: Vec<String>,
) -> Result<(), String> {
    use base64::Engine;
    let files: Vec<std::path::PathBuf> = paths.into_iter().map(std::path::PathBuf::from).collect();

    let png_bytes = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAMklEQVR42mNk+M9QDzBgw8AfA4gQcAEg8AIGGABgBwGgAwDQDgDQDgDQDgDQDgDQDgDQAALs5J4T6hO1AAAAAElFTkSuQmCC")
        .map_err(|e| e.to_string())?;

    let drag_image = drag::Image::Raw(png_bytes);

    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let res = drag::start_drag(
            &window,
            drag::DragItem::Files(files),
            drag_image,
            |_, _| {},
            drag::Options::default(),
        );
        let _ = tx.send(res);
    })
    .map_err(|e| e.to_string())?;

    rx.recv()
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(AppState::default())
        .setup(|app| {
            // macOS App Menu
            #[cfg(target_os = "macos")]
            let app_submenu = SubmenuBuilder::new(app, "FFTP")
                .item(&PredefinedMenuItem::about(app, None, None)?)
                .separator()
                .item(&PredefinedMenuItem::services(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::hide(app, None)?)
                .item(&PredefinedMenuItem::hide_others(app, None)?)
                .item(&PredefinedMenuItem::show_all(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::quit(app, None)?)
                .build()?;

            // File Submenu
            let new_window = MenuItemBuilder::new("New Window")
                .id("new-window")
                .accelerator("CmdOrCtrl+T")
                .build(app)?;
            let close_window = PredefinedMenuItem::close_window(app, None)?;
            let file_submenu = SubmenuBuilder::new(app, "File")
                .item(&new_window)
                .item(&close_window)
                .build()?;

            // Connections Submenu
            let new_conn = MenuItemBuilder::new("New Connection")
                .id("new-connection")
                .accelerator("CmdOrCtrl+N")
                .build(app)?;
            let import_ssh = MenuItemBuilder::new("Import from SSH Config")
                .id("import-ssh")
                .build(app)?;
            let import_bookmarks = MenuItemBuilder::new("Import Connections JSON...")
                .id("import-bookmarks")
                .build(app)?;
            let export_bookmarks = MenuItemBuilder::new("Export Connections JSON...")
                .id("export-bookmarks")
                .build(app)?;
            let conn_submenu = SubmenuBuilder::new(app, "Connections")
                .item(&new_conn)
                .separator()
                .item(&import_ssh)
                .item(&import_bookmarks)
                .item(&export_bookmarks)
                .build()?;

            // Edit Submenu
            let edit_submenu = SubmenuBuilder::new(app, "Edit")
                .item(&PredefinedMenuItem::undo(app, None)?)
                .item(&PredefinedMenuItem::redo(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::cut(app, None)?)
                .item(&PredefinedMenuItem::copy(app, None)?)
                .item(&PredefinedMenuItem::paste(app, None)?)
                .item(&PredefinedMenuItem::select_all(app, None)?)
                .build()?;

            // View Submenu
            let toggle_sidebar = MenuItemBuilder::new("Toggle Sidebar")
                .id("toggle-sidebar")
                .accelerator("CmdOrCtrl+\\")
                .build(app)?;
            let view_file = MenuItemBuilder::new("File Explorer Mode")
                .id("view-file")
                .accelerator("CmdOrCtrl+1")
                .build(app)?;
            let view_split = MenuItemBuilder::new("Split Screen Mode")
                .id("view-split")
                .accelerator("CmdOrCtrl+2")
                .build(app)?;
            let view_terminal = MenuItemBuilder::new("Terminal Mode")
                .id("view-terminal")
                .accelerator("CmdOrCtrl+3")
                .build(app)?;
            let view_local = MenuItemBuilder::new("Local PC Mode")
                .id("view-local")
                .accelerator("CmdOrCtrl+4")
                .build(app)?;
            let view_submenu = SubmenuBuilder::new(app, "View")
                .item(&toggle_sidebar)
                .separator()
                .item(&view_file)
                .item(&view_split)
                .item(&view_terminal)
                .item(&view_local)
                .build()?;

            // Help Submenu
            let help_issue = MenuItemBuilder::new("Report Issue...")
                .id("help-issue")
                .build(app)?;
            let help_repo = MenuItemBuilder::new("GitHub Repository...")
                .id("help-repo")
                .build(app)?;
            let help_submenu = SubmenuBuilder::new(app, "Help")
                .item(&help_issue)
                .item(&help_repo)
                .build()?;

            let menu_builder = MenuBuilder::new(app);

            #[cfg(target_os = "macos")]
            let menu_builder = menu_builder.items(&[&app_submenu]);

            let menu = menu_builder
                .items(&[
                    &file_submenu,
                    &conn_submenu,
                    &edit_submenu,
                    &view_submenu,
                    &help_submenu,
                ])
                .build()?;

            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().0.as_str() {
            "new-window" => {
                let _ = app.emit("menu-new-window", ());
            }
            "new-connection" => {
                let _ = app.emit("menu-new-connection", ());
            }
            "import-ssh" => {
                let _ = app.emit("menu-import-ssh", ());
            }
            "import-bookmarks" => {
                let _ = app.emit("menu-import-bookmarks", ());
            }
            "export-bookmarks" => {
                let _ = app.emit("menu-export-bookmarks", ());
            }
            "toggle-sidebar" => {
                let _ = app.emit("menu-toggle-sidebar", ());
            }
            "view-file" => {
                let _ = app.emit("menu-view-file", ());
            }
            "view-split" => {
                let _ = app.emit("menu-view-split", ());
            }
            "view-terminal" => {
                let _ = app.emit("menu-view-terminal", ());
            }
            "view-local" => {
                let _ = app.emit("menu-view-local", ());
            }
            "help-issue" => {
                open_browser_url("https://github.com/fftp-app/fftp/issues");
            }
            "help-repo" => {
                open_browser_url("https://github.com/fftp-app/fftp");
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            connect,
            disconnect,
            import_ssh_config,
            list_directory,
            list_directory_path,
            terminal_open,
            terminal_read,
            terminal_write,
            terminal_resize,
            terminal_open_directory,
            create_directory,
            create_file,
            rename_entry,
            delete_entry,
            upload_file,
            check_remote_conflicts,
            download_file,
            set_remote_permissions,
            pause_all_transfers,
            cancel_transfer,
            cancel_all_transfers,
            local_get_home_dir,
            local_list_directory,
            local_path_exists,
            local_create_directory,
            local_create_file,
            local_rename_entry,
            local_delete_entry,
            get_saved_password,
            save_password,
            export_connections_file,
            import_connections_file,
            local_move_entry,
            local_copy_entry,
            move_remote_entry,
            copy_remote_entry,
            start_drag_files
        ])
        .run(tauri::generate_context!())
        .expect("FFTP failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_child_path_rejects_path_traversal() {
        assert!(local_child_path("/tmp", "report.txt").is_ok());
        assert!(local_child_path("/tmp", "../report.txt").is_err());
        assert!(local_child_path("/tmp", "/etc/passwd").is_err());
    }

    #[test]
    fn local_listing_reports_missing_directory() {
        assert!(local_list_directory("/definitely-not-a-real-fftp-directory".to_owned()).is_err());
    }

    #[test]
    fn local_transfer_rejects_existing_destination_and_descendants() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("source");
        let child = source.join("child");
        std::fs::create_dir_all(&child).unwrap();
        assert!(local_transfer_destination(&source, &child.to_string_lossy()).is_err());

        let destination = temp.path().join("destination");
        std::fs::create_dir_all(&destination).unwrap();
        std::fs::create_dir(destination.join("source")).unwrap();
        assert!(local_transfer_destination(&source, &destination.to_string_lossy()).is_err());
    }
}
