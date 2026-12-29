mod library;
mod youtube;

use std::path::PathBuf;

use library::{Import, Library, Track, find_mp3};
use serde::Serialize;
use tauri::{Manager, State, ipc::Channel};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use youtube::Youtube;

type CommandResult<T> = Result<T, String>;

#[derive(Serialize)]
struct Failure {
    file: PathBuf,
    error: String,
}

#[derive(Default, Serialize)]
struct ImportReport {
    added: usize,
    duplicates: usize,
    failed: Vec<Failure>,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

#[tauri::command(async)]
fn list_tracks(library: State<Library>) -> CommandResult<Vec<Track>> {
    library.tracks().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn search_tracks(library: State<Library>, query: String) -> CommandResult<Vec<i64>> {
    library.search(&query).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn delete_track(library: State<Library>, id: i64) -> CommandResult<()> {
    library.delete(id).map_err(|e| e.to_string())
}

/// Un fichier illisible n'arrête pas l'import : il est signalé dans le rapport.
#[tauri::command(async)]
fn import_paths(library: State<Library>, paths: Vec<PathBuf>, progress: Channel<Progress>) -> ImportReport {
    let (files, unreadable) = find_mp3(paths);
    let total = files.len();
    let mut report = ImportReport {
        failed: unreadable.into_iter().map(|(file, error)| Failure { file, error }).collect(),
        ..Default::default()
    };
    for (i, file) in files.into_iter().enumerate() {
        match library.import(&file, None) {
            Ok(Import::Added) => report.added += 1,
            Ok(Import::Duplicate) => report.duplicates += 1,
            Err(e) => report.failed.push(Failure { file, error: e.to_string() }),
        }
        let _ = progress.send(Progress { done: i + 1, total });
    }
    report
}

#[tauri::command(async)]
fn youtube_ready(youtube: State<Youtube>) -> bool {
    youtube.ready()
}

#[tauri::command(async)]
fn youtube_install(youtube: State<Youtube>, events: Channel<youtube::Event>) -> CommandResult<()> {
    youtube.install(|event| drop(events.send(event))).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_import(
    library: State<Library>,
    youtube: State<Youtube>,
    url: String,
    events: Channel<youtube::Event>,
) -> CommandResult<youtube::Report> {
    youtube.import(&library, &url, |event| drop(events.send(event))).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_cancel(youtube: State<Youtube>) {
    youtube.cancel();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            match Library::open(app.path().app_data_dir()?) {
                Ok(library) => {
                    // Après la création des dossiers : Tauri compare des chemins réels, liens résolus.
                    for dir in library.media_dirs() {
                        app.asset_protocol_scope().allow_directory(dir, false)?;
                    }
                    app.manage(library);
                    // Dossier local, pas itinérant : 135 Mo d'exécutables n'ont rien à faire dans un profil réseau.
                    app.manage(Youtube::new(app.path().app_local_data_dir()?.join("tools")));
                }
                // Sans ce message, l'app se fermerait sans rien dire.
                Err(e) => {
                    let handle = app.handle().clone();
                    app.dialog()
                        .message(format!("Impossible d'ouvrir ta bibliothèque : {e}"))
                        .kind(MessageDialogKind::Error)
                        .show(move |_| handle.exit(1));
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_tracks,
            search_tracks,
            delete_track,
            import_paths,
            youtube_ready,
            youtube_install,
            youtube_import,
            youtube_cancel
        ])
        .run(tauri::generate_context!())
        .expect("échec du lancement de Platine");
}
