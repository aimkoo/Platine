CREATE TABLE tracks (
  id           INTEGER PRIMARY KEY,
  sha256       TEXT NOT NULL UNIQUE,          -- anti-doublon, et nom du fichier : music/<sha256>.mp3
  title        TEXT NOT NULL,
  artist       TEXT NOT NULL DEFAULT '',
  album        TEXT NOT NULL DEFAULT '',
  album_artist TEXT NOT NULL DEFAULT '',
  disc_no      INTEGER,
  track_no     INTEGER,
  duration_ms  INTEGER NOT NULL,
  cover        TEXT,                          -- nom de fichier dans covers/
  added_at     INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE VIRTUAL TABLE tracks_fts USING fts5(
  title, artist, album, content='tracks', content_rowid='id',
  tokenize="unicode61 remove_diacritics 2"
);
CREATE TRIGGER tracks_ai AFTER INSERT ON tracks BEGIN
  INSERT INTO tracks_fts(rowid,title,artist,album) VALUES (new.id,new.title,new.artist,new.album);
END;
CREATE TRIGGER tracks_ad AFTER DELETE ON tracks BEGIN
  INSERT INTO tracks_fts(tracks_fts,rowid,title,artist,album) VALUES ('delete',old.id,old.title,old.artist,old.album);
END;
CREATE TRIGGER tracks_au AFTER UPDATE OF title,artist,album ON tracks BEGIN
  INSERT INTO tracks_fts(tracks_fts,rowid,title,artist,album) VALUES ('delete',old.id,old.title,old.artist,old.album);
  INSERT INTO tracks_fts(rowid,title,artist,album) VALUES (new.id,new.title,new.artist,new.album);
END;
