//! Import YouTube : pilote yt-dlp et ffmpeg, téléchargés au premier usage.
//! PC seulement : iOS interdit de lancer un programme externe.

use std::{
    collections::HashSet,
    ffi::{OsStr, OsString},
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Mutex, MutexGuard, RwLock},
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Url;

use crate::library::{Import, Library, Result, hex_sha256, remove_if_present, tag_album};

/// YouTube change souvent : toujours la dernière version de yt-dlp, comparée par empreinte.
const YT_DLP: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
/// Versions figées : l'empreinte écrite ici est la seule acceptée.
const FFMPEG: (&str, &str) = (
    "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
    "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
);
/// YouTube exige un moteur JavaScript. Node est 10 fois plus rapide et passe avant s'il est installé.
// ponytail: QuickJS (2 Mo) met environ 18 s par vidéo sur un PC sans Node, passer à Deno (44 Mo) si ça gêne.
const QUICKJS: (&str, &str) = (
    "https://github.com/quickjs-ng/quickjs/releases/download/v0.19.0/qjs-windows-x86_64.exe",
    "b1315b129faab4fd7fa466946289f33446917476e86cbb5ad523124318e6628c",
);
/// Pour la barre de progression seulement.
const FFMPEG_BYTES: u64 = 119_500_000;
const QUICKJS_BYTES: u64 = 2_000_000;
const TOTAL_BYTES: u64 = 145_200_000;

/// Suite probable d'un texte, comme dans la barre de recherche de YouTube. Sans compte ni clé.
const SUGGEST: &str = "https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=fr&oe=utf-8";

/// « Top quotidien des clips musicaux – France », tenu par YouTube.
const CHARTS: &str = "https://www.youtube.com/playlist?list=PL4fGSI1pDJn4jkpIghTDva5AhM3tkkwc9";
/// Recherche de YouTube Music, réduite aux albums par `ALBUMS_ONLY`. yt-dlp la lit aussi, mais sans titre ni pochette.
const MUSIC: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
/// Contenu d'un album, réduit à un champ court : seule compte sa présence. Un album réservé aux abonnés
/// de YouTube Music Premium répond sans contenu.
const CONTENTS: &str = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false&fields=contents.twoColumnBrowseResultsRenderer.secondaryContents.sectionListRenderer.trackingParams";
/// La recherche lit la page suivante tant qu'elle a moins d'albums gratuits que ça, sans dépasser `PAGES`.
const ENOUGH_ALBUMS: usize = 15;
const PAGES: usize = 5;
const ALBUMS_ONLY: &str = "EgWKAQIYAWoKEAkQChAFEAMQBA==";
/// Début de l'identifiant d'une playlist faite par YouTube pour un album officiel.
const ALBUM_ID: &str = "OLAK5uy_";
/// Les plus longs coffrets dépassent 200 titres.
const ALBUM_SIZE: u32 = 300;

/// Une grille de deux, trois, quatre ou six colonnes reste pleine.
const SEARCH_SIZE: u32 = 24;

/// « (Official Video) », « [Clip officiel] », « (Lyrics) »…
const TITLE_NOISE: &str =
    r"(?i)\s*[\(\[](official|officiel|clip|lyrics?|paroles|audio|visuali[sz]er|music video|hd|hq|4k)\b[^)\]]*[\)\]]";
/// « Artiste - Titre » devient deux tags, sauf si YouTube donne déjà le vrai titre (`track`) :
/// la tabulation ajoutée devant empêche alors l'expression de correspondre.
const SPLIT_TITLE: &str = "%(track&\t|)s%(title)s:^(?P<meta_artist>[^\\t]+?) [-–—] (?P<meta_title>.+)$";

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Event {
    Tools { done: u64, total: u64 },
    Title { title: String, index: u32, count: u32 },
    Percent { percent: f32 },
    Added,
}

#[derive(Default, Serialize)]
pub struct Report {
    added: usize,
    failed: Vec<String>,
    cancelled: bool,
}

/// Une ligne de yt-dlp, au format demandé par `--print` et `--progress-template`.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Line {
    title: Option<String>,
    playlist_index: Option<u32>,
    n_entries: Option<u32>,
    percent: Option<f32>,
    id: Option<String>,
    filepath: Option<PathBuf>,
}

/// Vidéo trouvée par une recherche. Un direct n'a pas de durée : il est écarté à la lecture.
#[derive(Debug, Deserialize, Serialize)]
pub struct Video {
    id: String,
    title: String,
    duration: f64,
    channel: Option<String>,
    view_count: Option<u64>,
    /// Place dans l'album ou la playlist, à partir de 1.
    playlist_index: Option<u32>,
}

/// Albums gratuits d'une recherche. `paid` compte ceux qui demandent un abonnement, écartés.
#[derive(Default, Serialize)]
pub struct Albums {
    list: Vec<Album>,
    paid: usize,
}

/// Album officiel, trouvé par une recherche. `id` est celui de la playlist de ses titres.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Album {
    id: String,
    title: String,
    artist: String,
    /// « Album », « EP » ou « Single ».
    kind: String,
    /// Vide si YouTube ne la donne pas.
    year: String,
    cover: String,
}

/// Album que rejoignent les titres d'un import.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumTags {
    title: String,
    artist: String,
    cover: String,
    /// Pour un titre téléchargé seul. Sinon, sa place dans la playlist.
    track_no: Option<u32>,
}

#[derive(Default)]
struct Running {
    pid: Option<u32>,
    cancelled: bool,
}

pub struct Youtube {
    dir: PathBuf,
    /// Un seul travail à la fois : les imports partagent le dossier temporaire.
    job: Mutex<()>,
    running: Mutex<Running>,
    /// Windows refuse de remplacer un programme qui tourne : partagé par les recherches, exclusif pour une mise à jour.
    yt_dlp: RwLock<()>,
}

impl Youtube {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, job: Mutex::default(), running: Mutex::default(), yt_dlp: RwLock::default() }
    }

    fn tool(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    pub fn ready(&self) -> bool {
        ["yt-dlp.exe", "ffmpeg.exe", "qjs.exe"].iter().all(|name| self.tool(name).exists())
    }

    pub fn ffmpeg(&self) -> PathBuf {
        self.tool("ffmpeg.exe")
    }

    fn lock_job(&self) -> Result<MutexGuard<'_, ()>> {
        self.job.try_lock().map_err(|_| "un import YouTube est déjà en cours".into())
    }

    fn running(&self) -> MutexGuard<'_, Running> {
        self.running.lock().expect("verrou YouTube empoisonné")
    }

    pub fn install(&self, on_event: impl Fn(Event)) -> Result<()> {
        let _job = self.lock_job()?;
        self.prepare(&on_event).map(drop)
    }

    /// Installe les outils manquants, met yt-dlp à jour, et rend un dossier temporaire vide.
    fn prepare(&self, on_event: &impl Fn(Event)) -> Result<PathBuf> {
        let tmp = self.dir.join("tmp");
        if tmp.exists() {
            fs::remove_dir_all(&tmp)?;
        }
        fs::create_dir_all(&tmp)?;
        let progress = |done| on_event(Event::Tools { done, total: TOTAL_BYTES });

        if !self.tool("ffmpeg.exe").exists() {
            let zip = tmp.join("ffmpeg.zip");
            download(FFMPEG.0, FFMPEG.1, &zip, progress)?;
            let mut tar = command("tar");
            tar.arg("-xf").arg(&zip).arg("-C").arg(&tmp).args(["--strip-components=2", "*/bin/ffmpeg.exe"]);
            run(&mut tar)?;
            fs::rename(tmp.join("ffmpeg.exe"), self.tool("ffmpeg.exe"))?;
            fs::remove_file(zip)?;
        }
        if !self.tool("qjs.exe").exists() {
            download(QUICKJS.0, QUICKJS.1, &tmp.join("qjs.exe"), |n| progress(FFMPEG_BYTES + n))?;
            fs::rename(tmp.join("qjs.exe"), self.tool("qjs.exe"))?;
        }

        let yt_dlp = self.tool("yt-dlp.exe");
        let installed = fs::read(&yt_dlp).ok().map(|bytes| hex_sha256(&bytes));
        let sums = match run(&mut curl(&format!("{YT_DLP}/SHA2-256SUMS"))) {
            // GitHub injoignable : la version déjà là fera l'affaire.
            Err(_) if installed.is_some() => return Ok(tmp),
            sums => sums?,
        };
        let latest = published_hash(&sums, "yt-dlp.exe").ok_or("empreinte de yt-dlp introuvable")?;
        if installed.as_deref() != Some(latest) {
            let new = tmp.join("yt-dlp.exe");
            let before = FFMPEG_BYTES + QUICKJS_BYTES;
            download(&format!("{YT_DLP}/yt-dlp.exe"), latest, &new, |n| progress(before + n))?;
            let _free = self.yt_dlp.write();
            fs::rename(new, yt_dlp)?;
        }
        Ok(tmp)
    }

    fn yt_dlp(&self) -> Command {
        let mut yt_dlp = command(self.tool("yt-dlp.exe"));
        yt_dlp.args(["--ignore-config", "--encoding", "utf-8", "--socket-timeout", "15", "--cache-dir"]);
        yt_dlp.arg(self.dir.join("cache"));
        yt_dlp
    }

    /// Au plus `limit` vidéos d'une recherche ou d'une playlist, sans ouvrir la page de chacune.
    fn list(&self, target: &str, limit: u32) -> Result<Vec<Video>> {
        let _busy = self.yt_dlp.read();
        let mut yt_dlp = self.yt_dlp();
        yt_dlp.args(["--flat-playlist", "--playlist-end", &limit.to_string()]).args([
            "--print",
            "%(.{id,title,duration,channel,view_count,playlist_index})j",
            "--",
            target,
        ]);
        run(&mut yt_dlp).map(|lines| videos_in(&lines))
    }

    pub fn suggest(query: &str) -> Result<Vec<String>> {
        let url = Url::parse_with_params(SUGGEST, [("q", query)])?;
        ideas_in(&run(curl(url.as_str()).args(["--max-time", "4"]))?)
    }

    /// Musiques du même style : la vidéo, puis le « mix » que YouTube en tire. Seule s'il n'en a pas, hors musique surtout.
    pub fn similar(&self, id: &str, limit: u32) -> Result<Vec<Video>> {
        if id.len() != 11 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) {
            return Err("identifiant de vidéo invalide".into());
        }
        self.list(&format!("https://www.youtube.com/watch?v={id}&list=RDAMVM{id}"), limit.min(100))
    }

    /// Clips les plus vus du jour en France. Ne dépend de rien de ce que l'on écoute.
    pub fn charts(&self) -> Result<Vec<Video>> {
        self.list(CHARTS, 100)
    }

    pub fn search(&self, query: &str) -> Result<Vec<Video>> {
        let search = || self.list(&format!("ytsearch{SEARCH_SIZE}:{query}"), SEARCH_SIZE);
        // Un yt-dlp trop vieux ne comprend plus YouTube : une mise à jour, puis un second essai.
        search().or_else(|first| {
            let updated = self.lock_job().and_then(|_job| self.prepare(&|_| ()));
            updated.and_then(|_| search()).map_err(|_| {
                let message = first.to_string();
                errors_in(&message).into_iter().next().unwrap_or(message).into()
            })
        })
    }

    pub fn albums(query: &str) -> Result<Albums> {
        let mut albums = Albums::default();
        let mut seen = HashSet::new();
        let mut ask = serde_json::json!({ "query": query, "params": ALBUMS_ONLY });
        for _ in 0..PAGES {
            let answer = music(MUSIC, &[ask])?.remove(0);
            let page: Vec<_> = albums_in(&answer).into_iter().filter(|album| seen.insert(album.id.clone())).collect();
            for (album, free) in page.iter().zip(are_free(&page)?) {
                if free { albums.list.push(album.clone()) } else { albums.paid += 1 }
            }
            let mut next = vec![];
            find_all(&answer, "nextContinuationData", &mut next);
            let Some(next) = next.first().filter(|_| albums.list.len() < ENOUGH_ALBUMS) else { break };
            ask = serde_json::json!({ "continuation": next["continuation"] });
        }
        albums.list.sort_by_key(|album| album.kind == "Single");
        Ok(albums)
    }

    /// Titres d'un album, dans l'ordre.
    pub fn album(&self, id: &str) -> Result<Vec<Video>> {
        if !is_album(id) {
            return Err("identifiant d'album invalide".into());
        }
        self.list(&format!("https://www.youtube.com/playlist?list={id}"), ALBUM_SIZE)
    }

    /// Un échec sur un titre n'arrête pas une playlist : il est signalé dans le rapport.
    /// Avec `album`, les titres en prennent le nom, l'artiste, la pochette et leur numéro.
    pub fn import(
        &self,
        library: &Library,
        url: &str,
        album: Option<AlbumTags>,
        on_event: impl Fn(Event),
    ) -> Result<Report> {
        let url = video_url(url)?;
        let _job = self.lock_job()?;
        *self.running() = Running::default();
        let tmp = self.prepare(&on_event)?;

        // yt-dlp saute tout seul les vidéos listées ici.
        let known = tmp.join("known.txt");
        fs::write(&known, library.youtube_ids()?.iter().map(|id| format!("youtube {id}\n")).collect::<String>())?;

        let mut quickjs = OsString::from("quickjs:");
        quickjs.push(self.tool("qjs.exe"));
        let mut yt_dlp = self.yt_dlp();
        yt_dlp
            .args(["--no-playlist", "--match-filters", "!is_live"])
            .args(["--js-runtimes", "node", "--js-runtimes"])
            .arg(quickjs)
            .arg("--ffmpeg-location")
            .arg(self.ffmpeg())
            .arg("--download-archive")
            .arg(&known)
            .arg("--paths")
            .arg(&tmp)
            .args(["--output", "%(id)s.%(ext)s", "--format", "bestaudio[acodec=opus]/bestaudio/best"])
            // YouTube sert déjà de l'Opus : la piste est gardée telle quelle, sans perte et sans l'alourdir.
            // Le débit ne sert qu'aux rares vidéos qui n'en ont pas.
            .args(["--extract-audio", "--audio-format", "opus", "--audio-quality", "160K"])
            .args(["--embed-metadata", "--embed-thumbnail", "--convert-thumbnails", "jpg"])
            .args(["--replace-in-metadata", "title", TITLE_NOISE, "", "--parse-metadata", SPLIT_TITLE])
            .args(["--no-simulate", "--progress", "--newline"])
            .args(["--print", "before_dl:%(.{title,playlist_index,n_entries})j"])
            .args(["--progress-template", "download:{\"percent\":%(progress._percent)s}"])
            .args(["--print", "after_move:%(.{id,filepath,playlist_index})j"])
            .args(["--", url.as_str()])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = {
            // Verrou tenu pendant le lancement : une annulation ne peut pas passer entre les deux.
            let mut running = self.running();
            if running.cancelled {
                return Ok(Report { cancelled: true, ..Report::default() });
            }
            let child = yt_dlp.spawn()?;
            running.pid = Some(child.id());
            child
        };
        // Lue à part : une sortie d'erreur pleine bloquerait yt-dlp.
        let mut stderr = child.stderr.take().expect("sortie d'erreur demandée");
        let errors = thread::spawn(move || {
            let mut bytes = vec![];
            let _ = stderr.read_to_end(&mut bytes);
            errors_in(&String::from_utf8_lossy(&bytes))
        });

        // Sans la pochette de l'album, chaque titre garde la miniature de sa vidéo.
        let cover = album.as_ref().and_then(|album| picture(&album.cover));
        let mut report = Report::default();
        for line in BufReader::new(child.stdout.take().expect("sortie demandée")).lines() {
            let Ok(line) = line else { break };
            let Ok(line) = serde_json::from_str::<Line>(&line) else { continue };
            if let Some(title) = line.title {
                let (index, count) = (line.playlist_index.unwrap_or(1), line.n_entries.unwrap_or(1));
                on_event(Event::Title { title, index, count });
            } else if let Some(percent) = line.percent {
                on_event(Event::Percent { percent });
            } else if let Some(file) = line.filepath {
                let tagged = album.as_ref().map_or(Ok(()), |album| {
                    let number = album.track_no.or(line.playlist_index);
                    tag_album(&file, &album.title, &album.artist, number, cover.as_deref())
                });
                match tagged.and_then(|()| library.import(&file, line.id.as_deref())) {
                    Ok(Import::Added) => {
                        report.added += 1;
                        on_event(Event::Added);
                    }
                    Ok(Import::Duplicate) => {}
                    Err(e) => report.failed.push(e.to_string()),
                }
                // Le dossier temporaire est vidé au prochain import : un échec ici est sans gravité.
                let _ = remove_if_present(&file);
            }
        }
        let status = child.wait()?;
        {
            let mut running = self.running();
            running.pid = None;
            report.cancelled = running.cancelled;
        }
        if !report.cancelled {
            report.failed.extend(errors.join().unwrap_or_default());
            if !status.success() && report.failed.is_empty() {
                report.failed.push(format!("yt-dlp s'est arrêté ({status})"));
            }
        }
        Ok(report)
    }

    pub fn cancel(&self) {
        let mut running = self.running();
        running.cancelled = true;
        if let Some(pid) = running.pid {
            // /T : yt-dlp.exe se relance lui-même et lance ffmpeg, il faut arrêter toute la famille.
            let _ = command("taskkill").args(["/T", "/F", "/PID", &pid.to_string()]).output();
        }
    }
}

/// N'accepte que l'adresse d'une vidéo ou d'une playlist : une chaîne entière ferait des milliers de fichiers.
fn video_url(input: &str) -> Result<Url> {
    let input = input.trim();
    let url = if input.contains("://") { Url::parse(input) } else { Url::parse(&format!("https://{input}")) };
    let url = url.map_err(|_| "ce lien n'est pas valide")?;
    let host = url.host_str().unwrap_or_default();
    let short = host == "youtu.be";
    if !matches!(url.scheme(), "http" | "https") || !(short || host == "youtube.com" || host.ends_with(".youtube.com"))
    {
        return Err("ce lien ne vient pas de YouTube".into());
    }
    let path = url.path();
    let known = ["/watch", "/playlist", "/shorts/", "/live/"].iter().any(|start| path.starts_with(start));
    if known || (short && path.len() > 1) {
        Ok(url)
    } else {
        Err("colle le lien d'une vidéo ou d'une playlist".into())
    }
}

fn is_album(id: &str) -> bool {
    id.starts_with(ALBUM_ID) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

/// Toutes les valeurs rangées sous `key`, à n'importe quelle profondeur : YouTube déplace souvent ses blocs.
fn find_all<'a>(value: &'a Value, key: &str, found: &mut Vec<&'a Value>) {
    match value {
        Value::Object(fields) => {
            for (name, inner) in fields {
                if name == key {
                    found.push(inner);
                }
                find_all(inner, key, found);
            }
        }
        Value::Array(items) => items.iter().for_each(|item| find_all(item, key, found)),
        _ => {}
    }
}

/// Un album illisible est sauté. Les singles passent après les albums, sans autre changement d'ordre.
fn albums_in(answer: &Value) -> Vec<Album> {
    let all = |value, key| {
        let mut found = vec![];
        find_all(value, key, &mut found);
        found
    };
    all(answer, "musicResponsiveListItemRenderer")
        .into_iter()
        .filter_map(|item| {
            // Première colonne : le titre. Deuxième : « Album • Artiste • 2001 ».
            let column = |i: usize| -> Option<String> {
                let runs = &item["flexColumns"][i]["musicResponsiveListItemFlexColumnRenderer"]["text"]["runs"];
                Some(runs.as_array()?.iter().filter_map(|run| run["text"].as_str()).collect())
            };
            let details = column(1)?;
            let mut details: Vec<&str> = details.split(" • ").collect();
            let year = details.pop_if(|last| last.len() == 4 && last.bytes().all(|b| b.is_ascii_digit()));
            let id = all(item, "playlistId").into_iter().filter_map(Value::as_str).find(|id| is_album(id))?;
            let pictures = all(item, "thumbnails").into_iter().next()?.as_array()?;
            Some(Album {
                id: id.into(),
                title: column(0)?,
                kind: details.first()?.to_string(),
                artist: details[1..].join(", "),
                year: year.unwrap_or_default().into(),
                cover: pictures.last()?["url"].as_str()?.into(),
            })
        })
        .collect()
}

/// Pochette d'un album. L'adresse vient de la page : seul le serveur d'images de YouTube est accepté.
fn picture(url: &str) -> Option<Vec<u8>> {
    let url = Url::parse(url).ok()?;
    if url.scheme() != "https" || !url.host_str()?.ends_with(".googleusercontent.com") {
        return None;
    }
    let output = curl(url.as_str()).args(["--max-time", "20"]).output().ok()?;
    output.status.success().then_some(output.stdout)
}

/// Sans doublon : la page repère chaque vidéo à son identifiant.
fn videos_in(lines: &str) -> Vec<Video> {
    let mut seen = HashSet::new();
    let videos = lines.lines().filter_map(|line| serde_json::from_str::<Video>(line).ok());
    videos.filter(|video| seen.insert(video.id.clone())).collect()
}

/// `["texte tapé", ["idée", "autre idée"], …]`
fn ideas_in(answer: &str) -> Result<Vec<String>> {
    let answer: Vec<Value> = serde_json::from_str(answer)?;
    Ok(serde_json::from_value(answer.into_iter().nth(1).ok_or("réponse inattendue")?)?)
}

/// « ERROR: [youtube] abc: Video unavailable » donne « Video unavailable ».
/// Les détails techniques et l'invitation à écrire aux auteurs de yt-dlp sont retirés.
fn errors_in(stderr: &str) -> Vec<String> {
    let errors = stderr.lines().filter_map(|line| line.strip_prefix("ERROR: "));
    errors
        .map(|e| if e.starts_with('[') { e.split_once(": ").map_or(e, |(_, message)| message) } else { e })
        .map(|e| if e.contains("Music Premium members") { "Réservé aux abonnés de YouTube Music Premium" } else { e })
        .map(|e| {
            ["; please report", " (caused by "].iter().fold(e, |e, end| e.split(end).next().unwrap_or(e)).to_owned()
        })
        .collect()
}

fn published_hash<'a>(sums: &'a str, name: &str) -> Option<&'a str> {
    sums.lines().find_map(|line| line.split_once("  ").filter(|(_, file)| *file == name).map(|(hash, _)| hash))
}

pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    command.stdin(Stdio::null());
    // Sans cela, une fenêtre noire s'ouvre à chaque lancement.
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
    command
}

/// `curl` et `tar` sont fournis avec Windows 10 et 11.
/// Pose les questions à YouTube Music dans une seule connexion. Une réponse par question, dans l'ordre.
fn music(url: &str, asks: &[Value]) -> Result<Vec<Value>> {
    let transfer = |ask: &Value| {
        let mut body = ask.clone();
        let client = serde_json::json!({ "clientName": "WEB_REMIX", "clientVersion": "1.20260101.01.00", "hl": "fr" });
        body["context"] = serde_json::json!({ "client": client });
        // Une chaîne JSON protège les guillemets comme curl les attend.
        let (url, body) = (Value::from(url), Value::from(body.to_string()));
        let limits = "fail\nproto = \"=https\"\nretry = 2\nmax-time = 15";
        format!("url = {url}\ndata = {body}\nheader = \"Content-Type: application/json\"\n{limits}\n")
    };
    let config = asks.iter().map(transfer).collect::<Vec<_>>().join("next\n");
    // Par l'entrée standard : en argument, curl perdrait les accents.
    let mut curl = command("curl");
    curl.args(["--silent", "--show-error", "--config", "-"]);
    let mut child = curl.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    child.stdin.take().expect("entrée demandée").write_all(config.as_bytes())?;
    let output = child.wait_with_output()?;
    let answers: Vec<Value> =
        serde_json::Deserializer::from_slice(&output.stdout).into_iter().collect::<std::result::Result<_, _>>()?;
    // Une question sans réponse décalerait toutes les suivantes.
    if answers.len() != asks.len() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().into());
    }
    Ok(answers)
}

/// Pour chaque album, s'il s'écoute sans abonnement.
fn are_free(albums: &[Album]) -> Result<Vec<bool>> {
    let asks: Vec<_> = albums.iter().map(|a| serde_json::json!({ "browseId": format!("VL{}", a.id) })).collect();
    // Quatre par connexion : une page entière prend le temps de quatre réponses.
    let answers = thread::scope(|scope| {
        let jobs: Vec<_> =
            asks.chunks(4).map(|asks| scope.spawn(|| music(CONTENTS, asks).map_err(|e| e.to_string()))).collect();
        jobs.into_iter().map(|job| job.join().expect("tri des albums")).collect::<std::result::Result<Vec<_>, _>>()
    })?;
    Ok(answers.iter().flatten().map(|answer| answer.get("contents").is_some()).collect())
}

fn curl(url: &str) -> Command {
    let mut curl = command("curl");
    curl.args(["--fail", "--silent", "--show-error", "--location", "--proto", "=https", "--retry", "2"]);
    curl.args(["--connect-timeout", "15", url]);
    curl
}

fn run(command: &mut Command) -> Result<String> {
    let output = command.output()?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().into())
    }
}

fn download(url: &str, sha256: &str, to: &Path, progress: impl Fn(u64)) -> Result<()> {
    let mut child = curl(url).arg("--output").arg(to).stderr(Stdio::piped()).spawn()?;
    while child.try_wait()?.is_none() {
        progress(fs::metadata(to).map_or(0, |m| m.len()));
        thread::sleep(Duration::from_millis(200));
    }
    let output = child.wait_with_output()?;
    if !output.status.success() {
        return Err(format!("téléchargement impossible : {}", String::from_utf8_lossy(&output.stderr).trim()).into());
    }
    verify(to, sha256)
}

/// Un fichier inattendu est supprimé, jamais lancé.
fn verify(file: &Path, sha256: &str) -> Result<()> {
    if hex_sha256(&fs::read(file)?) == sha256 {
        return Ok(());
    }
    remove_if_present(file)?;
    Err(format!("empreinte inattendue, fichier refusé : {}", file.display()).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_youtube_videos_and_playlists() {
        for ok in [
            "https://www.youtube.com/watch?v=SkVqJ1SGeL0",
            " youtu.be/SkVqJ1SGeL0?t=3 ",
            "https://music.youtube.com/playlist?list=PL1",
            "https://m.youtube.com/shorts/abc",
        ] {
            assert!(video_url(ok).is_ok(), "{ok}");
        }
        for bad in [
            "",
            "--exec=calc",
            "file:///C:/Windows/win.ini",
            "https://youtube.com.pirate.net/watch?v=1",
            "https://notyoutube.com/watch?v=1",
            "https://www.youtube.com/@chaine",
            "https://youtu.be/",
        ] {
            assert!(video_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn reads_yt_dlp_output() {
        let stderr = "WARNING: rien\nERROR: [youtube] abc: Private video. Sign in\r\nERROR: Postprocessing: raté\n\
                      ERROR: [youtube] abc: This video is only available to Music Premium members\n\
                      ERROR: [youtube] abc: Pas de réseau (caused by X('y')); please report this issue on Z\n";
        let premium = "Réservé aux abonnés de YouTube Music Premium";
        assert_eq!(errors_in(stderr), ["Private video. Sign in", "Postprocessing: raté", premium, "Pas de réseau"]);
        let sums = "aa  yt-dlp\nbb  yt-dlp.exe\ncc  yt-dlp.exe.sig\n";
        assert_eq!(published_hash(sums, "yt-dlp.exe"), Some("bb"));
        assert_eq!(published_hash(sums, "yt-dlp_x86.exe"), None);
        let videos = videos_in(
            "{\"id\": \"a\", \"title\": \"Été\", \"duration\": 242, \"channel\": \"Zoé\", \"view_count\": 12}\n\
             {\"id\": \"a\", \"title\": \"Encore\", \"duration\": 1}\n\
             {\"id\": \"direct\", \"title\": \"Radio\", \"channel\": \"Zoé\"}\nWARNING\n",
        );
        assert_eq!((videos.len(), videos[0].title.as_str(), videos[0].duration), (1, "Été", 242.0));
    }

    #[test]
    fn reads_suggestions_and_refuses_a_forged_id() {
        let ideas = ideas_in(r#"["été", ["été indien", "été 90"], [], {"google:suggestsubtypes": [[512], [512]]}]"#);
        assert_eq!(ideas.unwrap(), ["été indien", "été 90"]);
        assert!(ideas_in("<html>").is_err() && ideas_in("{}").is_err() && ideas_in("[]").is_err());
        let youtube = Youtube::new(PathBuf::from("absent"));
        for id in ["", "court", "SkVqJ1SGeL0&list=PL1", "--exec=calc", "éééééa"] {
            assert_eq!(youtube.similar(id, 25).unwrap_err().to_string(), "identifiant de vidéo invalide", "{id}");
        }
    }

    #[test]
    #[ignore = "appelle YouTube"]
    fn keeps_free_albums() {
        let albums = Youtube::albums("jul rien à prouver").unwrap();
        eprintln!("{} gratuits, {} masqués", albums.list.len(), albums.paid);
        assert!(albums.paid > 0 && !albums.list.is_empty());
        assert!(albums.list.iter().all(|a| a.title != "Rien à prouver" || a.artist != "JUL"));
        assert_eq!(Youtube::albums("daft punk discovery").unwrap().list[0].title, "Discovery");
    }

    #[test]
    fn reads_albums() {
        let item = |title: &str, details: &[&str], list: &str| {
            let runs = |texts: &[&str]| {
                let runs: Vec<_> = texts.iter().map(|text| serde_json::json!({ "text": text })).collect();
                serde_json::json!({ "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": runs } } })
            };
            serde_json::json!({ "musicResponsiveListItemRenderer": {
                "flexColumns": [runs(&[title]), runs(details)],
                "thumbnail": { "thumbnails": [{ "url": "https://a/petite" }, { "url": "https://a/grande" }] },
                "overlay": { "play": { "playlistId": list } },
                "menu": [{ "playlistId": format!("RDAMPL{list}") }],
            } })
        };
        let answer = serde_json::json!({ "contents": [{ "deep": [
            item("Seul", &["Single", " • ", "Zoé", " et ", "Léo", " • ", "2020"], "OLAK5uy_a-1"),
            item("Été", &["Album", " • ", "Zoé", " • ", "2001"], "OLAK5uy_b_2"),
            item("Sans année", &["EP", " • ", "Zoé"], "OLAK5uy_c"),
            item("Playlist d'un fan", &["Album", " • ", "Zoé", " • ", "2001"], "PL1"),
            { "musicResponsiveListItemRenderer": { "autre": 1 } },
        ] }] });
        let albums = albums_in(&answer);
        let read: Vec<_> =
            albums.iter().map(|a| [&a.title, &a.artist, &a.kind, &a.year, &a.id].map(String::as_str)).collect();
        assert_eq!(
            read,
            [
                ["Seul", "Zoé et Léo", "Single", "2020", "OLAK5uy_a-1"],
                ["Été", "Zoé", "Album", "2001", "OLAK5uy_b_2"],
                ["Sans année", "Zoé", "EP", "", "OLAK5uy_c"],
            ]
        );
        assert_eq!(albums[0].cover, "https://a/grande");
        assert_eq!(albums_in(&serde_json::json!({})), []);
        for id in ["", "PL1", "OLAK5uy_a&x=1", "OLAK5uy_ é"] {
            assert!(!is_album(id), "{id}");
        }
        for url in ["http://yt3.googleusercontent.com/a", "https://googleusercontent.com.pirate.net/a", "file:///C:/a"]
        {
            assert!(picture(url).is_none(), "{url}");
        }
    }

    #[test]
    fn deletes_a_file_with_the_wrong_hash() {
        let file = std::env::temp_dir().join(format!("platine-empreinte-{}", std::process::id()));
        fs::write(&file, "abc").unwrap();
        verify(&file, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad").unwrap();
        assert!(verify(&file, "00").is_err());
        assert!(!file.exists());
    }
}
