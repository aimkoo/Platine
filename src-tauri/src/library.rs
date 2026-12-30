//! Bibliothèque : SQLite pour les métadonnées, un dossier pour la musique et les pochettes.
//! Aucun lien avec Tauri ici : ce module servira tel quel sur mobile.

use std::{
    collections::HashSet,
    fs::{self, File},
    io::{Cursor, ErrorKind},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::Duration,
};

use lofty::{
    config::WriteOptions,
    file::{AudioFile, FileType, TaggedFileExt},
    picture::{MimeType, Picture, PictureType},
    probe::Probe,
    tag::{Accessor, ItemKey, Tag, TagExt, TagType},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{measure::measure, opus};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// Une entrée par version du schéma. Une entrée publiée ne change plus : on en ajoute une.
const MIGRATIONS: &[&str] = &[
    include_str!("schema.sql"),
    // v0.3 : évite de télécharger deux fois la même vidéo.
    "ALTER TABLE tracks ADD COLUMN youtube_id TEXT",
    // v0.4 : favoris, historique et playlists.
    include_str!("schema-0.4.sql"),
    // v0.5 : volume et forme d'onde. `wave` NULL : titre pas encore mesuré.
    "ALTER TABLE tracks ADD COLUMN loudness REAL;
     ALTER TABLE tracks ADD COLUMN peak REAL;
     ALTER TABLE tracks ADD COLUMN wave TEXT",
    // Extension du fichier dans `music` : `mp3` ou `opus`.
    "ALTER TABLE tracks ADD COLUMN format TEXT NOT NULL DEFAULT 'mp3'",
];

/// En dessous, un MP3 convertible ne gagnerait presque rien : il reste tel quel. En kbit/s.
const HEAVY: u32 = 220;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub disc_no: Option<u32>,
    pub track_no: Option<u32>,
    pub duration_ms: i64,
    pub added_at: i64,
    pub liked_at: Option<i64>,
    pub play_count: i64,
    pub last_played_at: Option<i64>,
    pub youtube_id: Option<String>,
    #[serde(flatten)]
    pub sound: Sound,
    /// Chemins absolus, recalculés à chaque lecture : le dossier de l'app peut changer (iOS).
    pub path: PathBuf,
    pub cover: Option<PathBuf>,
}

/// Résultat de `measure`, absent tant que le titre n'a pas été mesuré.
#[derive(Debug, Default, Serialize)]
pub struct Sound {
    loudness: Option<f64>,
    peak: Option<f64>,
    wave: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Measured {
    id: i64,
    #[serde(flatten)]
    sound: Sound,
}

/// Titre dont le MP3 vient d'être remplacé.
#[derive(Debug, Serialize)]
pub struct Lightened {
    id: i64,
    path: PathBuf,
    /// Octets gagnés.
    saved: u64,
}

/// Ce que l'éditeur de tags peut changer. Sans `cover`, la pochette reste la même.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tags {
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    disc_no: Option<u32>,
    track_no: Option<u32>,
    cover: Option<PathBuf>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    id: i64,
    name: String,
    track_ids: Vec<i64>,
}

#[derive(Debug, PartialEq)]
pub enum Import {
    Added,
    Duplicate,
}

pub struct Library {
    conn: Mutex<Connection>,
    dir: PathBuf,
}

impl Library {
    pub fn open(dir: PathBuf) -> Result<Self> {
        for name in ["music", "covers"] {
            fs::create_dir_all(dir.join(name))?;
        }
        let mut conn = Connection::open(dir.join("library.db"))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", true)?;
        migrate(&mut conn)?;
        let library = Self { conn: Mutex::new(conn), dir };
        library.drop_replaced(None)?;
        Ok(library)
    }

    /// Les seuls dossiers que l'interface a le droit de lire.
    pub fn media_dirs(&self) -> [PathBuf; 2] {
        [self.dir.join("music"), self.dir.join("covers")]
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().expect("verrou SQLite empoisonné")
    }

    fn music(&self, sha256: &str, format: &str) -> PathBuf {
        self.dir.join("music").join(format!("{sha256}.{format}"))
    }

    pub fn tracks(&self) -> Result<Vec<Track>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, album_artist, disc_no, track_no, duration_ms, added_at, sha256, cover,
                    liked_at, ifnull(play_count, 0), last_played_at, loudness, peak, wave, youtube_id, format
             FROM tracks LEFT JOIN
                  (SELECT track_id, count(*) AS play_count, max(played_at) AS last_played_at
                   FROM plays GROUP BY track_id) ON track_id = id
             ORDER BY added_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Track {
                id: r.get(0)?,
                title: r.get(1)?,
                artist: r.get(2)?,
                album: r.get(3)?,
                album_artist: r.get(4)?,
                disc_no: r.get(5)?,
                track_no: r.get(6)?,
                duration_ms: r.get(7)?,
                added_at: r.get(8)?,
                path: self.music(&r.get::<_, String>(9)?, &r.get::<_, String>(18)?),
                cover: r.get::<_, Option<String>>(10)?.map(|c| self.dir.join("covers").join(c)),
                liked_at: r.get(11)?,
                play_count: r.get(12)?,
                last_played_at: r.get(13)?,
                sound: Sound { loudness: r.get(14)?, peak: r.get(15)?, wave: r.get(16)? },
                youtube_id: r.get(17)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Identifiants des titres trouvés, du plus pertinent au moins pertinent.
    pub fn search(&self, query: &str) -> Result<Vec<i64>> {
        // Chaque mot devient un préfixe entre guillemets : la saisie n'atteint jamais la syntaxe FTS5.
        let query = query
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| !word.is_empty())
            .map(|word| format!("\"{word}\"*"))
            .collect::<Vec<_>>()
            .join(" ");
        if query.is_empty() {
            return Ok(vec![]);
        }
        let conn = self.conn();
        let mut stmt =
            conn.prepare("SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ?1 ORDER BY rank LIMIT 500")?;
        let ids = stmt.query_map([query], |r| r.get(0))?;
        Ok(ids.collect::<rusqlite::Result<_>>()?)
    }

    /// Vidéos YouTube déjà importées.
    pub fn youtube_ids(&self) -> Result<Vec<String>> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT youtube_id FROM tracks WHERE youtube_id IS NOT NULL")?;
        let ids = stmt.query_map([], |r| r.get(0))?;
        Ok(ids.collect::<rusqlite::Result<_>>()?)
    }

    /// Copie le fichier dans la bibliothèque : l'original peut ensuite être déplacé ou supprimé.
    pub fn import(&self, source: &Path, youtube_id: Option<&str>) -> Result<Import> {
        let bytes = fs::read(source)?;
        let sha256 = hex_sha256(&bytes);
        let known =
            self.conn().query_row("SELECT 1 FROM tracks WHERE sha256 = ?1", [&sha256], |_| Ok(())).optional()?;
        if known.is_some() {
            return Ok(Import::Duplicate);
        }

        let format = if source.extension().is_some_and(|e| e.eq_ignore_ascii_case("opus")) { "opus" } else { "mp3" };
        let file = Probe::new(Cursor::new(&bytes)).set_file_type(file_type(format)).read()?;
        let duration_ms = i64::try_from(file.properties().duration().as_millis())?;
        if duration_ms == 0 {
            return Err("aucun son dans ce fichier".into());
        }
        let tag = file.primary_tag().or_else(|| file.first_tag());
        let text = |value: Option<&str>| value.map(str::trim).filter(|v| !v.is_empty()).map(str::to_owned);

        // Sans tags, on lit « Artiste - Titre.mp3 ».
        let stem = source.file_stem().unwrap_or_default().to_string_lossy();
        let (name_artist, name_title) = match stem.split_once(" - ") {
            Some((artist, title)) => (artist.trim(), title.trim()),
            None => ("", stem.trim()),
        };
        let title = text(tag.and_then(|t| t.title()).as_deref()).unwrap_or_else(|| name_title.to_owned());
        let artist = text(tag.and_then(|t| t.artist()).as_deref()).unwrap_or_else(|| name_artist.to_owned());
        let album = text(tag.and_then(|t| t.album()).as_deref()).unwrap_or_default();
        let album_artist = text(tag.and_then(|t| t.get_string(ItemKey::AlbumArtist))).unwrap_or_else(|| artist.clone());
        let cover = tag.map(|t| self.save_cover(t)).transpose()?.flatten();

        write_atomic(&self.music(&sha256, format), &bytes)?;
        let inserted = self.conn().execute(
            "INSERT INTO tracks (sha256, title, artist, album, album_artist, disc_no, track_no, duration_ms, cover,
                                 youtube_id, format)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) ON CONFLICT (sha256) DO NOTHING",
            params![
                sha256,
                title,
                artist,
                album,
                album_artist,
                tag.and_then(|t| t.disk()),
                tag.and_then(|t| t.track()),
                duration_ms,
                cover,
                youtube_id,
                format
            ],
        )?;
        Ok(if inserted == 1 { Import::Added } else { Import::Duplicate })
    }

    // ponytail: pochette stockée en taille d'origine, générer des miniatures si les grilles rament.
    fn save_cover(&self, tag: &Tag) -> Result<Option<String>> {
        let pictures = tag.pictures();
        let Some(picture) =
            pictures.iter().find(|p| p.pic_type() == PictureType::CoverFront).or_else(|| pictures.first())
        else {
            return Ok(None);
        };
        let extension = match picture.mime_type() {
            Some(MimeType::Jpeg) => "jpg",
            Some(MimeType::Png) => "png",
            _ => return Ok(None),
        };
        let name = format!("{}.{extension}", hex_sha256(picture.data()));
        let path = self.dir.join("covers").join(&name);
        if !path.exists() {
            write_atomic(&path, picture.data())?;
        }
        Ok(Some(name))
    }

    /// Supprime la copie de la bibliothèque, jamais le fichier d'origine.
    pub fn delete(&self, id: i64) -> Result<()> {
        let conn = self.conn();
        let (sha256, cover): (String, Option<String>) =
            conn.query_row("SELECT sha256, cover FROM tracks WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        // Les deux : un MP3 remplacé pendant sa lecture attend encore d'être effacé.
        for format in ["mp3", "opus"] {
            remove_if_present(&self.music(&sha256, format))?;
        }
        conn.execute("DELETE FROM tracks WHERE id = ?1", [id])?;
        self.drop_unused_cover(&conn, cover)
    }

    fn drop_unused_cover(&self, conn: &Connection, cover: Option<String>) -> Result<()> {
        let Some(cover) = cover else { return Ok(()) };
        let used: bool =
            conn.query_row("SELECT EXISTS (SELECT 1 FROM tracks WHERE cover = ?1)", [&cover], |r| r.get(0))?;
        if used { Ok(()) } else { remove_if_present(&self.dir.join("covers").join(cover)) }
    }

    /// Corrige les tags dans la base et dans la copie du fichier, jamais dans l'original.
    /// `sha256` ne change pas : il reconnaît le fichier importé, pour refuser un doublon.
    pub fn edit(&self, id: i64, tags: &Tags) -> Result<()> {
        let [title, artist, album, album_artist] =
            [&tags.title, &tags.artist, &tags.album, &tags.album_artist].map(|value| value.trim());
        if title.is_empty() {
            return Err("le titre est vide".into());
        }
        let album_artist = if album_artist.is_empty() { artist } else { album_artist };

        let conn = self.conn();
        let (sha256, old_cover, format): (String, Option<String>, String) =
            conn.query_row("SELECT sha256, cover, format FROM tracks WHERE id = ?1", [id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?;
        let path = self.music(&sha256, &format);
        let mut bytes = fs::read(&path)?;
        let mut tag = tag_of(&bytes, &format)?;
        for (key, value) in [
            (ItemKey::TrackTitle, title),
            (ItemKey::TrackArtist, artist),
            (ItemKey::AlbumTitle, album),
            (ItemKey::AlbumArtist, album_artist),
        ] {
            tag.remove_key(key);
            if !value.is_empty() {
                tag.insert_text(key, value.to_owned());
            }
        }
        match tags.disc_no {
            Some(number) => tag.set_disk(number),
            None => tag.remove_disk(),
        }
        match tags.track_no {
            Some(number) => tag.set_track(number),
            None => tag.remove_track(),
        }
        let cover = match &tags.cover {
            Some(image) => {
                let mut picture = Picture::from_reader(&mut File::open(image)?)?;
                if !matches!(picture.mime_type(), Some(MimeType::Jpeg | MimeType::Png)) {
                    return Err("la pochette doit être une image JPEG ou PNG".into());
                }
                picture.set_pic_type(PictureType::CoverFront);
                tag.remove_picture_type(PictureType::CoverFront);
                tag.push_picture(picture);
                self.save_cover(&tag)?
            }
            None => old_cover.clone(),
        };

        write_tag(&mut bytes, &tag)?;
        write_atomic(&path, &bytes)?;
        conn.execute(
            "UPDATE tracks SET title = ?2, artist = ?3, album = ?4, album_artist = ?5, disc_no = ?6, track_no = ?7,
                               cover = ?8 WHERE id = ?1",
            params![id, title, artist, album, album_artist, tags.disc_no, tags.track_no, cover],
        )?;
        self.drop_unused_cover(&conn, old_cover)
    }

    pub fn set_liked(&self, id: i64, liked: bool) -> Result<()> {
        self.conn().execute("UPDATE tracks SET liked_at = iif(?2, unixepoch(), NULL) WHERE id = ?1", (id, liked))?;
        Ok(())
    }

    pub fn record_play(&self, id: i64) -> Result<()> {
        self.conn().execute("INSERT INTO plays (track_id) VALUES (?1)", [id])?;
        Ok(())
    }

    /// Mesure un titre qui ne l'a pas encore été, `first` avant les autres. `None` : il n'en reste aucun.
    /// Sans `ffmpeg`, un titre en Opus attend.
    pub fn measure_next(&self, first: Option<i64>, ffmpeg: &Path) -> Result<Option<Measured>> {
        let next: Option<(i64, String, String)> = self
            .conn()
            .query_row(
                "SELECT id, sha256, format FROM tracks WHERE wave IS NULL AND (format = 'mp3' OR ?2)
                 ORDER BY id = ?1 DESC, id DESC LIMIT 1",
                (first, ffmpeg.exists()),
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let Some((id, sha256, format)) = next else { return Ok(None) };
        // Un fichier illisible est noté comme mesuré, sinon il reviendrait sans fin.
        let found = measure(&self.music(&sha256, &format), ffmpeg).unwrap_or_default();
        let sound = Sound { loudness: found.loudness, peak: Some(found.peak), wave: Some(found.wave) };
        self.conn().execute(
            "UPDATE tracks SET loudness = ?2, peak = ?3, wave = ?4 WHERE id = ?1",
            (id, sound.loudness, sound.peak, &sound.wave),
        )?;
        Ok(Some(Measured { id, sound }))
    }

    /// Convertit en Opus le premier MP3 lourd après le titre `after`. `None` : il n'en reste aucun.
    /// Le MP3 n'est effacé qu'à l'appel suivant, et jamais pendant sa lecture : la musique ne se coupe pas.
    // ponytail: un MP3 abîmé est réessayé à chaque lancement, le noter dans la base s'il y en a beaucoup.
    pub fn lighten_next(&self, after: i64, playing: Option<i64>, ffmpeg: &Path) -> Result<Option<Lightened>> {
        self.drop_replaced(playing)?;
        let waiting: Vec<(i64, String, i64)> = self
            .conn()
            .prepare("SELECT id, sha256, duration_ms FROM tracks WHERE format = 'mp3' AND id > ?1 ORDER BY id")?
            .query_map([after], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (id, sha256, duration_ms) in waiting {
            let mp3 = self.music(&sha256, "mp3");
            // La taille écarte presque tout sans ouvrir le fichier. Une grosse pochette peut la gonfler.
            let kbps = |bytes: u64| bytes * 8 / duration_ms.unsigned_abs().max(1);
            if fs::metadata(&mp3).map_or(0, |m| kbps(m.len())) < HEAVY.into() || bitrate(&mp3).unwrap_or(0) < HEAVY {
                continue;
            }
            let partial = self.music(&sha256, "part");
            let light = opus::encode(ffmpeg, &mp3, &partial).and_then(|()| Ok(fs::read(&partial)?));
            remove_if_present(&partial)?;
            // Un MP3 que ffmpeg ne sait pas lire reste tel quel, et n'arrête pas les autres.
            let Ok(light) = light else { continue };
            if let Some(done) = self.replace(id, &sha256, light)? {
                return Ok(Some(done));
            }
        }
        Ok(None)
    }

    /// Met `light` à la place du MP3, avec ses tags et sa pochette. Refuse s'il manque du son.
    fn replace(&self, id: i64, sha256: &str, mut light: Vec<u8>) -> Result<Option<Lightened>> {
        // Verrou tenu jusqu'au bout : l'éditeur de tags ou une suppression ne peuvent pas passer entre les deux.
        let conn = self.conn();
        let Ok(heavy) = fs::read(self.music(sha256, "mp3")) else { return Ok(None) };
        let length = |bytes: &[u8], format| -> Result<Duration> {
            Ok(Probe::new(Cursor::new(bytes)).set_file_type(file_type(format)).read()?.properties().duration())
        };
        let gap = length(&heavy, "mp3")?.abs_diff(length(&light, "opus")?);
        if gap.as_millis() > 200 {
            return Ok(None);
        }
        let mut tag = tag_of(&heavy, "mp3")?;
        tag.re_map(TagType::VorbisComments);
        write_tag(&mut light, &tag)?;
        let Some(saved) = (heavy.len() as u64).checked_sub(light.len() as u64) else { return Ok(None) };
        let path = self.music(sha256, "opus");
        write_atomic(&path, &light)?;
        conn.execute("UPDATE tracks SET format = 'opus' WHERE id = ?1", [id])?;
        Ok(Some(Lightened { id, path, saved }))
    }

    /// Efface les MP3 déjà remplacés, sauf celui du titre `playing` : l'interface le lit encore.
    fn drop_replaced(&self, playing: Option<i64>) -> Result<()> {
        let conn = self.conn();
        let replaced: HashSet<String> = conn
            .prepare("SELECT sha256 FROM tracks WHERE format = 'opus' AND id IS NOT ?1")?
            .query_map([playing], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for file in fs::read_dir(self.dir.join("music"))?.flatten().map(|entry| entry.path()) {
            let name = file.file_stem().and_then(|stem| stem.to_str());
            if file.extension().is_some_and(|e| e == "mp3") && name.is_some_and(|name| replaced.contains(name)) {
                // Fichier occupé : il partira au prochain passage.
                let _ = fs::remove_file(file);
            }
        }
        Ok(())
    }

    pub fn playlists(&self) -> Result<Vec<Playlist>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, name, (SELECT json_group_array(track_id ORDER BY position) FROM playlist_tracks
                               WHERE playlist_id = id) FROM playlists",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, String>(2)?)))?;
        rows.map(|row| {
            let (id, name, ids) = row?;
            Ok(Playlist { id, name, track_ids: serde_json::from_str(&ids)? })
        })
        .collect()
    }

    /// Crée la playlist sans `id`, sinon la remplace : ajout, retrait et tri passent tous par ici.
    pub fn save_playlist(&self, id: Option<i64>, name: &str, track_ids: &[i64]) -> Result<i64> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let id = match id {
            Some(id) => {
                tx.execute("UPDATE playlists SET name = ?2 WHERE id = ?1", (id, name))?;
                tx.execute("DELETE FROM playlist_tracks WHERE playlist_id = ?1", [id])?;
                id
            }
            None => {
                tx.execute("INSERT INTO playlists (name) VALUES (?1)", [name])?;
                tx.last_insert_rowid()
            }
        };
        for (position, track_id) in (0i64..).zip(track_ids) {
            tx.prepare_cached("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)")?
                .execute((id, track_id, position))?;
        }
        tx.commit()?;
        Ok(id)
    }

    pub fn delete_playlist(&self, id: i64) -> Result<()> {
        self.conn().execute("DELETE FROM playlists WHERE id = ?1", [id])?;
        Ok(())
    }
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let version: u32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version as usize > MIGRATIONS.len() {
        return Err("la base vient d'une version plus récente de Platine".into());
    }
    for (sql, next) in MIGRATIONS.iter().zip(1u32..).skip(version as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", next)?;
        tx.commit()?;
    }
    Ok(())
}

/// Liste les MP3 des chemins donnés, dossiers compris, et les dossiers illisibles.
pub fn find_mp3(paths: Vec<PathBuf>) -> (Vec<PathBuf>, Vec<(PathBuf, String)>) {
    let (mut stack, mut found, mut failed) = (paths, vec![], vec![]);
    while let Some(path) = stack.pop() {
        if path.is_dir() {
            match fs::read_dir(&path) {
                // Liens et jonctions ignorés : ils peuvent former une boucle.
                Ok(entries) => stack.extend(
                    entries.flatten().filter(|e| e.file_type().is_ok_and(|t| !t.is_symlink())).map(|e| e.path()),
                ),
                Err(e) => failed.push((path, e.to_string())),
            }
        } else if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp3")) {
            found.push(path);
        }
    }
    found.sort();
    (found, failed)
}

fn file_type(format: &str) -> FileType {
    if format == "opus" { FileType::Opus } else { FileType::Mpeg }
}

fn bitrate(mp3: &Path) -> Result<u32> {
    let file = Probe::open(mp3)?.set_file_type(FileType::Mpeg).read()?;
    Ok(file.properties().audio_bitrate().unwrap_or(0))
}

/// Tags du fichier, prêts à être changés puis réécrits par `write_tag`.
fn tag_of(bytes: &[u8], format: &str) -> Result<Tag> {
    let kind = file_type(format).primary_tag_type();
    let file = Probe::new(Cursor::new(bytes)).set_file_type(file_type(format)).read()?;
    let mut tag = file.primary_tag().or_else(|| file.first_tag()).cloned().unwrap_or_else(|| Tag::new(kind));
    tag.re_map(kind);
    Ok(tag)
}

fn write_tag(bytes: &mut Vec<u8>, tag: &Tag) -> Result<()> {
    let mut file = Cursor::new(std::mem::take(bytes));
    tag.save_to(&mut file, WriteOptions::default())?;
    *bytes = file.into_inner();
    Ok(())
}

/// Range un fichier téléchargé dans son album, avant son import. `cover` remplace l'image du fichier si elle est lisible.
pub fn tag_album(file: &Path, album: &str, artist: &str, track_no: Option<u32>, cover: Option<&[u8]>) -> Result<()> {
    let mut bytes = fs::read(file)?;
    let mut tag = tag_of(&bytes, "opus")?;
    tag.insert_text(ItemKey::AlbumTitle, album.to_owned());
    tag.insert_text(ItemKey::AlbumArtist, artist.to_owned());
    if tag.artist().is_none() {
        tag.insert_text(ItemKey::TrackArtist, artist.to_owned());
    }
    if let Some(number) = track_no {
        tag.set_track(number);
    }
    if let Some(mut picture) = cover.and_then(|mut image| Picture::from_reader(&mut image).ok()) {
        picture.set_pic_type(PictureType::CoverFront);
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(picture);
    }
    write_tag(&mut bytes, &tag)?;
    Ok(fs::write(file, bytes)?)
}

pub fn hex_sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Une coupure en pleine écriture ne laisse jamais un fichier tronqué sous son nom final.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let partial = path.with_extension("part");
    fs::write(&partial, bytes)?;
    Ok(fs::rename(partial, path)?)
}

pub fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// MP3 silencieux : trames MPEG-1 Layer III, 128 kbit/s, 44,1 kHz, 26 ms chacune.
    fn silence(frames: usize) -> Vec<u8> {
        let mut frame = vec![0u8; 417];
        frame[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x00]);
        frame.repeat(frames)
    }

    fn workspace(name: &str) -> (PathBuf, Library) {
        let root = std::env::temp_dir().join(format!("platine-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("src/sous-dossier")).unwrap();
        let library = Library::open(root.join("data")).unwrap();
        (root, library)
    }

    #[test]
    fn import_search_delete() {
        let (root, library) = workspace("cycle");
        let tagged = root.join("src/sous-dossier/x.MP3");
        fs::write(&tagged, silence(80)).unwrap();
        let mut tag = Tag::new(TagType::Id3v2);
        tag.set_title("Été indien".into());
        tag.set_artist("Zoé feat. Max".into());
        tag.set_album("Démo".into());
        tag.set_track(3);
        tag.insert_text(ItemKey::AlbumArtist, "Zoé".into());
        tag.push_picture(
            Picture::unchecked(vec![1, 2, 3]).pic_type(PictureType::CoverFront).mime_type(MimeType::Png).build(),
        );
        tag.save_to_path(&tagged, WriteOptions::default()).unwrap();
        let bare = root.join("src/Nina - Sans tag.mp3");
        fs::write(&bare, silence(40)).unwrap();
        fs::write(root.join("src/notes.txt"), "rien").unwrap();
        fs::write(root.join("src/faux.mp3"), "pas du mp3").unwrap();

        let (files, failed) = find_mp3(vec![root.join("src")]);
        assert_eq!((files.len(), failed.len()), (3, 0));
        assert_eq!(library.import(&tagged, None).unwrap(), Import::Added);
        assert_eq!(library.import(&bare, Some("abc")).unwrap(), Import::Added);
        assert_eq!(library.import(&tagged, None).unwrap(), Import::Duplicate);
        assert!(library.import(&root.join("src/faux.mp3"), None).is_err());

        assert_eq!(library.youtube_ids().unwrap(), ["abc"]);

        let tracks = library.tracks().unwrap();
        assert_eq!(tracks.len(), 2);
        let (nina, zoe) = (&tracks[0], &tracks[1]);
        assert_eq!((nina.artist.as_str(), nina.title.as_str()), ("Nina", "Sans tag"));
        assert_eq!((nina.youtube_id.as_deref(), &zoe.youtube_id), (Some("abc"), &None));
        assert_eq!((zoe.title.as_str(), zoe.album_artist.as_str(), zoe.track_no), ("Été indien", "Zoé", Some(3)));
        assert!((2000..2200).contains(&zoe.duration_ms), "durée {}", zoe.duration_ms);
        assert!(zoe.path.exists() && zoe.cover.as_ref().unwrap().exists());

        assert_eq!(library.search("ete zoe").unwrap(), [zoe.id]);
        assert_eq!(library.search("  \"-* ").unwrap(), [0i64; 0]);
        assert_eq!(library.search("nin\" OR (").unwrap(), [0i64; 0]);

        library.delete(zoe.id).unwrap();
        assert!(!zoe.path.exists() && !zoe.cover.as_ref().unwrap().exists());
        assert!(tagged.exists(), "l'original doit rester");
        assert!(library.search("ete").unwrap().is_empty());
        drop(library);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn edit_tags_like_play_and_playlists() {
        let (root, library) = workspace("edition");
        let (a, b) = (root.join("src/Nina - A.mp3"), root.join("src/B.mp3"));
        fs::write(&a, silence(80)).unwrap();
        fs::write(&b, silence(40)).unwrap();
        library.import(&a, None).unwrap();
        library.import(&b, None).unwrap();
        let find = |title: &str| library.tracks().unwrap().into_iter().find(|t| t.title == title).unwrap();
        let (id, other) = (find("A").id, find("B").id);

        // Une vraie image PNG n'est pas nécessaire : seule la signature du format est lue.
        let png = |name: &str, end: u8| {
            let path = root.join(name);
            fs::write(&path, [b"\x89PNG\r\n\x1a\n".as_slice(), &[end]].concat()).unwrap();
            Some(path)
        };
        let tags = |title: &str, cover| Tags {
            title: title.into(),
            artist: "Zoé".into(),
            album: "Été".into(),
            track_no: Some(4),
            cover,
            ..Tags::default()
        };
        library.edit(id, &tags("  Août ", png("1.png", 1))).unwrap();
        let first = find("Août");
        assert_eq!((first.artist.as_str(), first.album_artist.as_str(), first.track_no), ("Zoé", "Zoé", Some(4)));
        assert_eq!(library.search("aout ete").unwrap(), [id]);
        library.edit(id, &tags("Août", png("2.png", 2))).unwrap();
        assert!(!first.cover.unwrap().exists() && find("Août").cover.unwrap().exists());
        assert!(library.edit(id, &tags(" ", None)).is_err());
        fs::write(root.join("faux.png"), "texte").unwrap();
        assert!(library.edit(id, &tags("Raté", Some(root.join("faux.png")))).is_err());

        // Le MP3 porte les nouveaux tags, garde son audio, et l'original reste un doublon.
        let copy = root.join("src/copie.mp3");
        fs::copy(find("Août").path, &copy).unwrap();
        assert_eq!(library.import(&copy, None).unwrap(), Import::Added);
        let twins: Vec<_> = library.tracks().unwrap().into_iter().filter(|t| t.title == "Août").collect();
        assert_eq!(twins.len(), 2);
        assert!(twins.iter().all(|t| t.album == "Été" && t.cover.is_some() && t.duration_ms == first.duration_ms));
        assert_eq!(fs::read(&a).unwrap(), silence(80), "l'original doit rester intact");
        assert_eq!(library.import(&a, None).unwrap(), Import::Duplicate);

        // Chaque titre est mesuré une fois, celui demandé en premier. Un silence n'a pas de volume.
        let measured: Vec<_> = std::iter::from_fn(|| library.measure_next(Some(id), Path::new("")).unwrap()).collect();
        assert_eq!((measured.len(), measured[0].id), (3, id));
        assert!(library.tracks().unwrap().iter().all(|t| t.sound.loudness.is_none() && t.sound.wave.is_some()));

        library.set_liked(id, true).unwrap();
        library.record_play(id).unwrap();
        library.record_play(id).unwrap();
        let played = library.tracks().unwrap().into_iter().find(|t| t.id == id).unwrap();
        assert!(played.liked_at.is_some() && played.play_count == 2 && played.last_played_at.is_some());
        library.set_liked(id, false).unwrap();
        assert!(library.tracks().unwrap().iter().all(|t| t.liked_at.is_none()));

        let list = library.save_playlist(None, "Route", &[id, other]).unwrap();
        library.save_playlist(Some(list), "Nuit", &[other, id]).unwrap();
        assert!(library.save_playlist(Some(list), "Nuit", &[id, id]).is_err());
        assert_eq!(
            library.playlists().unwrap(),
            [Playlist { id: list, name: "Nuit".into(), track_ids: vec![other, id] }]
        );
        library.delete(other).unwrap();
        assert_eq!(library.playlists().unwrap()[0].track_ids, [id]);
        library.delete_playlist(list).unwrap();
        assert!(library.playlists().unwrap().is_empty());
        drop(library);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn downloaded_songs_join_their_album() {
        let (root, library) = workspace("album");
        let cover: &[u8] = b"\x89PNG\r\n\x1a\nalbum";
        for number in [2, 1] {
            let file = root.join(format!("{number}.opus"));
            fs::copy("tests/ton.opus", &file).unwrap();
            // Une pochette illisible ne bloque pas l'import.
            let cover = if number == 1 { cover } else { b"<html>" };
            tag_album(&file, "Été", "Zoé", Some(number), Some(cover)).unwrap();
            assert_eq!(library.import(&file, None).unwrap(), Import::Added);
        }
        let mut tracks = library.tracks().unwrap();
        tracks.sort_by_key(|t| t.track_no);
        assert_eq!(tracks.iter().map(|t| t.track_no).collect::<Vec<_>>(), [Some(1), Some(2)]);
        assert!(tracks.iter().all(|t| t.album == "Été" && t.album_artist == "Zoé" && !t.artist.is_empty()));
        assert!(fs::read(tracks[0].cover.as_ref().unwrap()).unwrap() == cover);
        drop(library);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn opus_takes_the_place_of_a_heavy_mp3() {
        let (root, library) = workspace("opus");
        // Deux fichiers de 3 s, le plus lourd en MP3.
        let (mp3, light) = (root.join("src/lourd.mp3"), fs::read("tests/ton.opus").unwrap());
        fs::write(&mp3, silence(115)).unwrap();
        library.import(&mp3, None).unwrap();
        let track = |library: &Library| library.tracks().unwrap().remove(0);
        let before = track(&library);
        let image = root.join("1.png");
        fs::write(&image, b"\x89PNG\r\n\x1a\n1").unwrap();
        let tags = |title: &str, cover| Tags { title: title.into(), artist: "Zoé".into(), cover, ..Tags::default() };
        library.edit(before.id, &tags("Août", Some(image))).unwrap();
        let sha256 = before.path.file_stem().unwrap().to_str().unwrap();

        // Il manque du son : le MP3 reste.
        fs::write(&before.path, silence(400)).unwrap();
        assert!(library.replace(before.id, sha256, light.clone()).unwrap().is_none());
        assert_eq!(track(&library).path, before.path);
        fs::write(&before.path, silence(115)).unwrap();
        library.edit(before.id, &tags("Août", track(&library).cover)).unwrap();

        // Le MP3 qui joue reste lisible jusqu'au passage suivant.
        let done = library.replace(before.id, sha256, light).unwrap().unwrap();
        assert!(done.saved > 1_000 && done.path.exists());
        library.lighten_next(0, Some(before.id), Path::new("")).unwrap();
        assert!(before.path.exists());
        library.lighten_next(0, None, Path::new("")).unwrap();
        assert!(!before.path.exists());

        // Les tags et la pochette ont suivi, dans la base et dans le fichier.
        let after = track(&library);
        assert_eq!((after.path == done.path, after.title.as_str(), after.cover.is_some()), (true, "Août", true));
        let copy = root.join("copie.opus");
        fs::copy(&after.path, &copy).unwrap();
        assert_eq!(library.import(&copy, None).unwrap(), Import::Added);
        let twin = library.tracks().unwrap().into_iter().find(|t| t.id != after.id).unwrap();
        assert_eq!((twin.title.as_str(), twin.artist.as_str(), &twin.cover), ("Août", "Zoé", &after.cover));
        assert!(twin.path.extension().unwrap() == "opus" && twin.duration_ms.abs_diff(after.duration_ms) < 200);

        // L'éditeur sait écrire dans un Opus, l'original reste un doublon, et sans ffmpeg la mesure attend.
        library.edit(twin.id, &tags("Mai", None)).unwrap();
        let mai = tag_of(&fs::read(&twin.path).unwrap(), "opus").unwrap();
        assert_eq!((mai.title().as_deref(), mai.pictures().len()), (Some("Mai"), 1));
        assert_eq!(library.import(&mp3, None).unwrap(), Import::Duplicate);
        assert!(library.measure_next(None, Path::new("absent.exe")).unwrap().is_none());
        library.delete(after.id).unwrap();
        assert!(!after.path.exists() && twin.path.exists());
        drop(library);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reopen_keeps_data_and_refuses_newer_schema() {
        let (root, library) = workspace("migration");
        let file = root.join("src/a.mp3");
        fs::write(&file, silence(40)).unwrap();
        library.import(&file, None).unwrap();
        // Ramène la base à l'état laissé par la v0.2.
        library
            .conn()
            .execute_batch(
                "DROP TABLE plays; DROP TABLE playlist_tracks; DROP TABLE playlists;
                 ALTER TABLE tracks DROP COLUMN loudness; ALTER TABLE tracks DROP COLUMN peak;
                 ALTER TABLE tracks DROP COLUMN wave; ALTER TABLE tracks DROP COLUMN liked_at; ALTER TABLE tracks DROP COLUMN youtube_id;
                 ALTER TABLE tracks DROP COLUMN format;
                 PRAGMA user_version = 1",
            )
            .unwrap();
        drop(library);

        let library = Library::open(root.join("data")).unwrap();
        assert_eq!((library.tracks().unwrap().len(), library.youtube_ids().unwrap().len()), (1, 0));
        library.conn().pragma_update(None, "user_version", 99).unwrap();
        drop(library);
        assert!(Library::open(root.join("data")).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
