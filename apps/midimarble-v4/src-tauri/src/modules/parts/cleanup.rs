//! Turns the notes Basic Pitch hears in one part into strikes a marble can play. Basic Pitch hears every overtone and the
//! octave above a bass note, so notes starting within 60 ms are one strike, of which a melodic part keeps the top note and
//! the bass the bottom one; quiet notes and notes more than an octave from the part's middle pitch go. On the Jingle Bells
//! render this took the melody from F1 0.83 to 0.97 and the bass from 0.64 to 0.95, keeping 98 to 100 % of the notes.

use super::basic_pitch::HeardNote;

/// Notes starting this close are one strike
pub const STRIKE_WINDOW: f64 = 0.06;
/// Basic Pitch's own amplitude, 0 to 1, under which a note is too quiet to be the part's
pub const MIN_AMPLITUDE: f32 = 0.25;
/// Semitones from the part's middle pitch beyond which a note is another part's or an overtone
pub const PITCH_SPAN: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Keep {
    Top,
    Bottom,
}

pub fn clean_notes(notes: &[HeardNote], keep: Keep) -> Vec<HeardNote> {
    let mut loud: Vec<HeardNote> = notes.iter().filter(|note| note.amplitude >= MIN_AMPLITUDE).cloned().collect();
    loud.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut strikes: Vec<HeardNote> = Vec::new();
    let mut group: Vec<HeardNote> = Vec::new();
    let mut finish = |group: &mut Vec<HeardNote>| {
        // The first of equal pitches wins, as Python's max and min do
        let chosen = group.iter().fold(None::<&HeardNote>, |best, note| match best {
            Some(held) if (keep == Keep::Top && note.pitch <= held.pitch) || (keep == Keep::Bottom && note.pitch >= held.pitch) => Some(held),
            _ => Some(note),
        });
        if let Some(note) = chosen {
            strikes.push(note.clone());
        }
        group.clear();
    };
    for note in loud {
        if let Some(first) = group.first() {
            if note.start - first.start > STRIKE_WINDOW {
                finish(&mut group);
            }
        }
        group.push(note);
    }
    finish(&mut group);
    if strikes.is_empty() {
        return strikes;
    }
    let middle = median(strikes.iter().map(|note| f64::from(note.pitch)).collect());
    return strikes.into_iter().filter(|note| (f64::from(note.pitch) - middle).abs() <= PITCH_SPAN).collect();
}

fn median(mut values: Vec<f64>) -> f64 {
    values.sort_by(f64::total_cmp);
    let middle = values.len() / 2;
    return if values.len() % 2 == 1 { values[middle] } else { (values[middle - 1] + values[middle]) / 2.0 };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(start: f64, pitch: u8, amplitude: f32) -> HeardNote {
        return HeardNote { start, end: start + 0.2, pitch, amplitude };
    }

    #[test]
    fn a_strike_keeps_its_top_note_for_a_melody_and_its_bottom_note_for_the_bass() {
        // A bass note heard with the octave above, and a melody note with a fifth under it
        let heard = [note(1.0, 48, 0.6), note(1.03, 36, 0.5), note(2.0, 50, 0.6), note(2.05, 38, 0.7)];
        let pitches = |notes: Vec<HeardNote>| notes.iter().map(|note| note.pitch).collect::<Vec<_>>();
        assert_eq!(pitches(clean_notes(&heard, Keep::Bottom)), vec![36, 38]);
        assert_eq!(pitches(clean_notes(&heard, Keep::Top)), vec![48, 50]);
    }

    #[test]
    fn a_strike_is_counted_from_its_first_note() {
        // 0.05 s steps chain past 60 ms from the first note, so the third starts a new strike
        let heard = [note(1.0, 60, 0.6), note(1.05, 62, 0.6), note(1.1, 64, 0.6)];
        let starts: Vec<f64> = clean_notes(&heard, Keep::Top).iter().map(|note| note.start).collect();
        assert_eq!(starts, vec![1.05, 1.1]);
    }

    #[test]
    fn quiet_and_far_off_notes_go() {
        let heard = [note(0.0, 60, 0.6), note(0.5, 62, 0.1), note(1.0, 64, 0.6), note(1.5, 90, 0.9), note(2.0, 62, 0.5)];
        let pitches: Vec<u8> = clean_notes(&heard, Keep::Top).iter().map(|note| note.pitch).collect();
        assert_eq!(pitches, vec![60, 64, 62]);
    }

    #[test]
    fn nothing_heard_is_nothing_kept() {
        assert!(clean_notes(&[], Keep::Top).is_empty());
        assert!(clean_notes(&[note(0.0, 60, 0.1)], Keep::Top).is_empty());
    }
}
