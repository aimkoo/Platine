ALTER TABLE tracks ADD COLUMN liked_at INTEGER;   -- NULL : pas dans les favoris

CREATE TABLE plays (
  id        INTEGER PRIMARY KEY,
  track_id  INTEGER NOT NULL REFERENCES tracks ON DELETE CASCADE,
  played_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX plays_track ON plays(track_id, played_at);

CREATE TABLE playlists (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE playlist_tracks (
  playlist_id INTEGER NOT NULL REFERENCES playlists ON DELETE CASCADE,
  track_id    INTEGER NOT NULL REFERENCES tracks ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, track_id)         -- un titre n'y figure qu'une fois
) WITHOUT ROWID;
CREATE INDEX playlist_tracks_track ON playlist_tracks(track_id);
