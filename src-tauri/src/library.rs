//! Bibliothèque : SQLite pour les métadonnées, un dossier pour les MP3 et les pochettes.
//! Aucun lien avec Tauri ici : ce module servira tel quel sur mobile.

use std::{
    fs,
    io::{Cursor, ErrorKind},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};

use lofty::{
    file::{AudioFile, FileType, TaggedFileExt},
    picture::{MimeType, PictureType},
    probe::Probe,
    tag::{Accessor, ItemKey, Tag},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// Une entrée par version du schéma. Une entrée publiée ne change plus : on en ajoute une.
const MIGRATIONS: &[&str] = &[
    include_str!("schema.sql"),
    // v0.3 : évite de télécharger deux fois la même vidéo.
    "ALTER TABLE tracks ADD COLUMN youtube_id TEXT",
];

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
    /// Chemins absolus, recalculés à chaque lecture : le dossier de l'app peut changer (iOS).
    pub path: PathBuf,
    pub cover: Option<PathBuf>,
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
        Ok(Self { conn: Mutex::new(conn), dir })
    }

    /// Les seuls dossiers que l'interface a le droit de lire.
    pub fn media_dirs(&self) -> [PathBuf; 2] {
        [self.dir.join("music"), self.dir.join("covers")]
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().expect("verrou SQLite empoisonné")
    }

    fn music(&self, sha256: &str) -> PathBuf {
        self.dir.join("music").join(format!("{sha256}.mp3"))
    }

    pub fn tracks(&self) -> Result<Vec<Track>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, album_artist, disc_no, track_no, duration_ms, added_at, sha256, cover
             FROM tracks ORDER BY added_at DESC, id DESC",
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
                path: self.music(&r.get::<_, String>(9)?),
                cover: r.get::<_, Option<String>>(10)?.map(|c| self.dir.join("covers").join(c)),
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

    /// Copie le MP3 dans la bibliothèque : l'original peut ensuite être déplacé ou supprimé.
    pub fn import(&self, source: &Path, youtube_id: Option<&str>) -> Result<Import> {
        let bytes = fs::read(source)?;
        let sha256 = hex_sha256(&bytes);
        let known =
            self.conn().query_row("SELECT 1 FROM tracks WHERE sha256 = ?1", [&sha256], |_| Ok(())).optional()?;
        if known.is_some() {
            return Ok(Import::Duplicate);
        }

        let file = Probe::new(Cursor::new(&bytes)).set_file_type(FileType::Mpeg).read()?;
        let duration_ms = i64::try_from(file.properties().duration().as_millis())?;
        if duration_ms == 0 {
            return Err("aucun son MP3 dans ce fichier".into());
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

        write_atomic(&self.music(&sha256), &bytes)?;
        let inserted = self.conn().execute(
            "INSERT INTO tracks (sha256, title, artist, album, album_artist, disc_no, track_no, duration_ms, cover,
                                 youtube_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT (sha256) DO NOTHING",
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
                youtube_id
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
        remove_if_present(&self.music(&sha256))?;
        conn.execute("DELETE FROM tracks WHERE id = ?1", [id])?;
        if let Some(cover) = cover {
            let used: bool =
                conn.query_row("SELECT EXISTS (SELECT 1 FROM tracks WHERE cover = ?1)", [&cover], |r| r.get(0))?;
            if !used {
                remove_if_present(&self.dir.join("covers").join(cover))?;
            }
        }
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
    use lofty::{config::WriteOptions, picture::Picture, tag::TagExt, tag::TagType};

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
    fn reopen_keeps_data_and_refuses_newer_schema() {
        let (root, library) = workspace("migration");
        let file = root.join("src/a.mp3");
        fs::write(&file, silence(40)).unwrap();
        library.import(&file, None).unwrap();
        // Ramène la base à l'état laissé par la v0.2.
        library.conn().execute_batch("ALTER TABLE tracks DROP COLUMN youtube_id; PRAGMA user_version = 1").unwrap();
        drop(library);

        let library = Library::open(root.join("data")).unwrap();
        assert_eq!((library.tracks().unwrap().len(), library.youtube_ids().unwrap().len()), (1, 0));
        library.conn().pragma_update(None, "user_version", 99).unwrap();
        drop(library);
        assert!(Library::open(root.join("data")).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
