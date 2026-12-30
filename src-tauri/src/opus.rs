//! Opus par ffmpeg : à qualité égale, un fichier deux fois plus léger qu'un MP3 à 320 kbit/s. PC seulement.

use std::{
    io::{BufReader, Read},
    path::Path,
    process::Stdio,
};

use crate::{library::Result, youtube::command};

/// Mesuré sur des MP3 à 320 kbit/s : le bruit ajouté reste au niveau d'un MP3 VBR V2. À 128k, il double.
const BITRATE: &str = "160k";

pub fn encode(ffmpeg: &Path, mp3: &Path, to: &Path) -> Result<()> {
    let mut ffmpeg = command(ffmpeg);
    // Priorité basse, sans fenêtre : la conversion passe après la musique et les jeux.
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut ffmpeg, 0x0800_4000);
    ffmpeg.args(["-v", "error", "-y", "-i"]).arg(mp3);
    ffmpeg.args(["-map", "0:a:0", "-c:a", "libopus", "-b:a", BITRATE, "-f", "opus"]).arg(to);
    let output = ffmpeg.output()?;
    if output.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().into()) }
}

/// Donne le son par morceaux de 26 ms, en stéréo à 48 kHz : une heure de musique ne tient pas en mémoire.
pub fn decode(ffmpeg: &Path, opus: &Path, mut hear: impl FnMut(&[f32]) -> Result<()>) -> Result<()> {
    const CHUNK: u64 = 1248 * 2 * 4;
    let mut child = command(ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(opus)
        .args(["-f", "f32le", "-ac", "2", "-ar", "48000", "-"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut sound = BufReader::new(child.stdout.take().expect("sortie demandée"));
    let mut bytes = vec![];
    while sound.by_ref().take(CHUNK).read_to_end(&mut bytes)? > 0 {
        let samples: Vec<f32> = bytes.as_chunks().0.iter().map(|b| f32::from_le_bytes(*b)).collect();
        hear(&samples)?;
        bytes.clear();
    }
    child.wait()?;
    Ok(())
}
