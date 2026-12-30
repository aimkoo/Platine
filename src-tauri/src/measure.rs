//! Écoute un titre en entier pour en tirer son volume perçu, sa crête et sa forme d'onde.

use std::{fs, io::Cursor, path::Path};

use ebur128::{Channel, EbuR128, Mode};
use symphonia::{
    core::{
        errors::Error,
        formats::{TrackType, probe::Hint},
        io::MediaSourceStream,
    },
    default::{get_codecs, get_probe},
};

use crate::{library::Result, opus};

const BARS: usize = 110;

#[derive(Debug, Default)]
pub struct Measure {
    /// LUFS (norme EBU R128). Absent pour un silence.
    pub loudness: Option<f64>,
    /// Plus fort échantillon, 1.0 au maximum du format.
    pub peak: f64,
    /// Une hauteur par barre, de `0` à `z`. Vide si le fichier est illisible.
    pub wave: String,
}

#[derive(Default)]
struct Ear {
    meter: Option<EbuR128>,
    /// Une valeur par trame de 26 ms.
    levels: Vec<f32>,
}

impl Ear {
    fn hear(&mut self, samples: &[f32], channels: u32, rate: u32) -> Result<()> {
        if self.meter.is_none() {
            let mut new = EbuR128::new(channels, rate, Mode::I | Mode::SAMPLE_PEAK)?;
            if channels == 1 {
                new.set_channel(0, Channel::DualMono)?; // un titre mono sort des deux enceintes
            }
            self.meter = Some(new);
        }
        if let Some(meter) = self.meter.as_mut().filter(|m| m.channels() == channels && m.rate() == rate) {
            meter.add_frames_f32(samples)?;
            self.levels.push((samples.iter().map(|s| s * s).sum::<f32>() / samples.len().max(1) as f32).sqrt());
        }
        Ok(())
    }

    fn conclude(self) -> Result<Measure> {
        let meter = self.meter.ok_or("aucun son décodé")?;
        let peaks = (0..meter.channels()).map(|c| meter.sample_peak(c)).collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(Measure {
            loudness: Some(meter.loudness_global()?).filter(|l| l.is_finite()),
            peak: peaks.into_iter().fold(0.0, f64::max),
            wave: wave(&self.levels),
        })
    }
}

pub fn measure(path: &Path, ffmpeg: &Path) -> Result<Measure> {
    let mut ear = Ear::default();
    if path.extension().is_some_and(|e| e == "opus") {
        opus::decode(ffmpeg, path, |samples| ear.hear(samples, 2, 48000))?;
        return ear.conclude();
    }
    // Lu d'un coup : le fichier reste libre pour l'éditeur de tags pendant le calcul.
    let stream = MediaSourceStream::new(Box::new(Cursor::new(fs::read(path)?)), Default::default());
    let mut format =
        get_probe().probe(Hint::new().with_extension("mp3"), stream, Default::default(), Default::default())?;
    let track = format.default_track(TrackType::Audio).ok_or("aucune piste audio")?;
    let params = track.codec_params.as_ref().and_then(|p| p.audio()).ok_or("format audio inconnu")?;
    let mut decoder = get_codecs().make_audio_decoder(params, &Default::default())?;
    let track_id = track.id;

    let mut samples: Vec<f32> = vec![];
    // Une fin de fichier abîmée n'annule pas ce qui a déjà été écouté.
    while let Ok(Some(packet)) = format.next_packet() {
        if packet.track_id != track_id {
            continue;
        }
        let audio = match decoder.decode(&packet) {
            Ok(audio) => audio,
            Err(Error::DecodeError(_)) => continue,
            Err(_) => break,
        };
        let (channels, rate) = (u32::try_from(audio.spec().channels().count())?, audio.spec().rate());
        audio.copy_to_vec_interleaved(&mut samples);
        ear.hear(&samples, channels, rate)?;
    }
    ear.conclude()
}

fn wave(levels: &[f32]) -> String {
    let bars: Vec<f32> = (0..BARS)
        .map(|i| {
            let from = i * levels.len() / BARS;
            let to = ((i + 1) * levels.len() / BARS).max(from + 1).min(levels.len());
            levels[from..to].iter().sum::<f32>() / (to - from) as f32
        })
        .collect();
    let top = bars.iter().copied().fold(f32::MIN_POSITIVE, f32::max);
    // La puissance creuse les écarts : un titre très compressé donnerait sinon un simple rectangle.
    bars.iter().map(|b| char::from_digit(((b / top).powf(1.6) * 35.0).round() as u32, 36).unwrap_or('0')).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `ton.mp3` : 440 Hz, 3 s, volume montant pendant 1,5 s. ffmpeg y mesure -43,5 LUFS et une crête à -41,5 dB.
    #[test]
    fn measures_a_tone() {
        let tone = measure(Path::new("tests/ton.mp3"), Path::new("")).unwrap();
        assert!((tone.loudness.unwrap() + 43.5).abs() < 0.3);
        assert!((0.0080..0.0088).contains(&tone.peak));
        assert_eq!(tone.wave.len(), BARS);
        assert!(tone.wave.starts_with('0') && tone.wave[60..100].chars().all(|c| c >= 'x'), "{}", tone.wave);
        assert!(measure(Path::new("Cargo.toml"), Path::new("")).is_err());
    }

    /// Le même son en Opus donne la même mesure. Lancer avec `FFMPEG=…\ffmpeg.exe cargo test --lib -- --ignored`.
    #[test]
    #[ignore = "demande ffmpeg"]
    fn measures_the_same_tone_in_opus() {
        let ffmpeg = std::env::var_os("FFMPEG").expect("chemin de ffmpeg dans FFMPEG");
        let tone = measure(Path::new("tests/ton.opus"), Path::new(&ffmpeg)).unwrap();
        assert!((tone.loudness.unwrap() + 43.5).abs() < 0.5, "{:?}", tone.loudness);
        assert!((0.0075..0.0095).contains(&tone.peak), "{}", tone.peak);
        assert!(tone.wave.starts_with('0') && tone.wave[60..100].chars().all(|c| c >= 'v'), "{}", tone.wave);
    }
}
