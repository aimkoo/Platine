mod library;
mod measure;
mod opus;
mod youtube;

use std::path::PathBuf;

use library::{Import, Library, Lightened, Measured, Playlist, Tags, Track, find_mp3};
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

#[tauri::command(async)]
fn edit_track(library: State<Library>, id: i64, tags: Tags) -> CommandResult<()> {
    library.edit(id, &tags).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn set_liked(library: State<Library>, id: i64, liked: bool) -> CommandResult<()> {
    library.set_liked(id, liked).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn record_play(library: State<Library>, id: i64) -> CommandResult<()> {
    library.record_play(id).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn measure_next(
    library: State<Library>,
    youtube: State<Youtube>,
    first: Option<i64>,
) -> CommandResult<Option<Measured>> {
    library.measure_next(first, &youtube.ffmpeg()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn lighten_next(
    library: State<Library>,
    youtube: State<Youtube>,
    after: i64,
    playing: Option<i64>,
) -> CommandResult<Option<Lightened>> {
    library.lighten_next(after, playing, &youtube.ffmpeg()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_playlists(library: State<Library>) -> CommandResult<Vec<Playlist>> {
    library.playlists().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn save_playlist(library: State<Library>, id: Option<i64>, name: String, track_ids: Vec<i64>) -> CommandResult<i64> {
    library.save_playlist(id, &name, &track_ids).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn delete_playlist(library: State<Library>, id: i64) -> CommandResult<()> {
    library.delete_playlist(id).map_err(|e| e.to_string())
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
fn youtube_search(youtube: State<Youtube>, query: String) -> CommandResult<Vec<youtube::Video>> {
    youtube.search(&query).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_suggest(query: String) -> CommandResult<Vec<String>> {
    Youtube::suggest(&query).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_similar(youtube: State<Youtube>, id: String, limit: u32) -> CommandResult<Vec<youtube::Video>> {
    youtube.similar(&id, limit).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_charts(youtube: State<Youtube>) -> CommandResult<Vec<youtube::Video>> {
    youtube.charts().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_albums(query: String) -> CommandResult<youtube::Albums> {
    Youtube::albums(&query).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_album(youtube: State<Youtube>, id: String) -> CommandResult<Vec<youtube::Video>> {
    youtube.album(&id).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_import(
    library: State<Library>,
    youtube: State<Youtube>,
    url: String,
    album: Option<youtube::AlbumTags>,
    events: Channel<youtube::Event>,
) -> CommandResult<youtube::Report> {
    youtube.import(&library, &url, album, |event| drop(events.send(event))).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn youtube_cancel(youtube: State<Youtube>) {
    youtube.cancel();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // En premier. Fenêtre cachée près de l'horloge : relancer Platine la rouvre, au lieu d'en lancer un deuxième.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show().and_then(|()| window.unminimize()).and_then(|()| window.set_focus());
            }
        }))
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
            edit_track,
            set_liked,
            record_play,
            measure_next,
            lighten_next,
            list_playlists,
            save_playlist,
            delete_playlist,
            import_paths,
            youtube_ready,
            youtube_install,
            youtube_search,
            youtube_suggest,
            youtube_similar,
            youtube_charts,
            youtube_albums,
            youtube_album,
            youtube_import,
            youtube_cancel
        ])
        .run(tauri::generate_context!())
        .expect("échec du lancement de Platine");
}
