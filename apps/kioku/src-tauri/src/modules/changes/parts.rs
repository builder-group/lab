//! A file's change split into parts that the review shows, keeps and discards one at a time, each credited to who
//! made it.
//!
//! `split` cuts the change from the text before to the text now into pieces: unchanged stretches and changed
//! parts. A frontmatter change is one part, shown as property changes, and the body splits by lines, with each
//! ` ```kioku.view ` block a part of its own so the review can say what the view becomes. Joining every piece's
//! text before gives the old text, and its text now the new one.
//!
//! A part's id is made from its two texts, so the same change has the same id on every read, and a part keeps its id
//! while other parts are discarded or kept around it. Acting on parts by id is checked against the file as it was
//! split, see `commands::discard_parts`.
//!
//! `credit` names who made each part, along the texts the file went through: the last version, the file without the
//! credited writes (`Attribution::before`), as the newest agent or outside change wrote it and as it is now. A line is
//! the author's of the step that brought it in, and a removed line of the step that took it out.

use super::diff::{diff, Run};
use crate::modules::database::view_blocks::{self, ViewBlock};
use crate::modules::files;
use kioku_format::frontmatter;
use kioku_format::views::is_view_block;
use kioku_markdown::BlockKind;
use serde::Serialize;

/// Lines of a text, counted from 0, `end` not included
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
pub struct Lines {
    pub start: u32,
    pub end: u32,
}

/// Who made a part
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum PartAuthor {
    You,
    /// An agent's session, by the name its MCP client gives
    Agent {
        agent: String,
        session: String,
    },
    /// Something outside Kioku, which can't be named
    Outside,
}

/// Whose a part is: yours, an agent's where any agent wrote in it, or made outside Kioku where something outside
/// Kioku did
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum PartKind {
    Yours,
    Agent,
    Outside,
}

/// One changed part of a file
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChangePart {
    pub id: String,
    /// Where it is in the text before and in the text now
    pub before_lines: Lines,
    pub after_lines: Lines,
    pub before: String,
    pub after: String,
    /// The frontmatter's change, which the review shows as property changes
    pub is_properties: bool,
    /// A ` ```kioku.view ` block's change, which the review says in words
    pub view: Option<ViewPart>,
    pub kind: PartKind,
    /// Agents first, in the order they last wrote, then you
    pub authors: Vec<PartAuthor>,
}

/// A ` ```kioku.view ` block's change, the block before and now as the page reads it (`view_blocks::read`), `None`
/// where it is new or removed
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
pub struct ViewPart {
    pub before: Option<ViewBlock>,
    pub after: Option<ViewBlock>,
}

/// A stretch of a file's change in order: unchanged text, or a changed part
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Piece {
    Same {
        text: String,
        /// Unchanged frontmatter, which the review doesn't show as text
        #[serde(rename = "isFrontmatter")]
        is_frontmatter: bool,
    },
    Change {
        // Boxed, as a list holds many pieces and most are the small `Same`
        part: Box<ChangePart>,
    },
}

impl Piece {
    pub fn part(&self) -> Option<&ChangePart> {
        return match self {
            Piece::Change { part } => Some(part),
            Piece::Same { .. } => None,
        };
    }
}

/// The text the pieces join to, each part as `pick` takes it: its text before or now
pub fn join<'a>(pieces: &'a [Piece], pick: impl Fn(&'a ChangePart) -> &'a str) -> String {
    return pieces
        .iter()
        .map(|piece| match piece {
            Piece::Same { text, .. } => text.as_str(),
            Piece::Change { part } => pick(part),
        })
        .collect();
}

// MARK: - Splitting

/// The change from `before` to `after` in pieces, each part yours until `credit` says otherwise
pub fn split(before: &str, after: &str) -> Vec<Piece> {
    let (front_before, body_before) = split_frontmatter(before);
    let (front_after, body_after) = split_frontmatter(after);
    let mut out = Out::default();
    if front_before == front_after {
        if !front_before.is_empty() {
            out.same(front_before, true);
        }
    } else {
        out.change(front_before, front_after, true, false);
    }
    split_body(&mut out, body_before, body_after);
    let mut pieces = out.pieces;
    give_ids(&mut pieces);
    return pieces;
}

/// The frontmatter with its `---` lines, and the rest, as `frontmatter::split` reads them
fn split_frontmatter(text: &str) -> (&str, &str) {
    return match frontmatter::split(text) {
        Some(split) => (&text[..text.len() - split.body.len()], split.body),
        None => ("", text),
    };
}

/// Pieces being made, with the line each side is at
#[derive(Default)]
struct Out {
    pieces: Vec<Piece>,
    before_line: u32,
    after_line: u32,
}

impl Out {
    fn same(&mut self, text: &str, is_frontmatter: bool) {
        let count = line_count(text);
        self.before_line += count;
        self.after_line += count;
        self.pieces.push(Piece::Same {
            text: text.to_string(),
            is_frontmatter,
        });
    }

    fn change(&mut self, before: &str, after: &str, is_properties: bool, is_view: bool) {
        let before_lines = Lines {
            start: self.before_line,
            end: self.before_line + line_count(before),
        };
        let after_lines = Lines {
            start: self.after_line,
            end: self.after_line + line_count(after),
        };
        self.before_line = before_lines.end;
        self.after_line = after_lines.end;
        self.pieces.push(Piece::Change {
            part: Box::new(ChangePart {
                id: String::new(),
                before_lines,
                after_lines,
                before: before.to_string(),
                after: after.to_string(),
                is_properties,
                view: is_view.then(|| ViewPart {
                    before: view_of(before),
                    after: view_of(after),
                }),
                kind: PartKind::Yours,
                authors: vec![PartAuthor::You],
            }),
        });
    }
}

/// Text by lines, with each view block as one piece. Neighboring removals and additions are one change.
fn split_body(out: &mut Out, before: &str, after: &str) {
    let old = pieces(before);
    let new = pieces(after);
    let (mut i, mut j) = (0, 0);
    let mut run: Option<(usize, usize, usize, usize)> = None;
    let end_run = |out: &mut Out, run: &mut Option<(usize, usize, usize, usize)>| {
        if let Some((from_i, to_i, from_j, to_j)) = run.take() {
            for (removed, added) in split_at_views(&old[from_i..to_i], &new[from_j..to_j]) {
                // A view is a piece of its own, so it is a run's first piece on either side
                let is_view = [&removed, &added]
                    .iter()
                    .any(|side| side.first().is_some_and(|piece| starts_view_block(piece)));
                out.change(&removed.concat(), &added.concat(), false, is_view);
            }
        }
    };
    for step in diff(&old, &new) {
        match step {
            Run::Same(n) => {
                end_run(out, &mut run);
                out.same(&old[i..i + n].concat(), false);
                i += n;
                j += n;
            }
            Run::Removed(n) => {
                let (from_i, _, from_j, to_j) = run.unwrap_or((i, i, j, j));
                run = Some((from_i, i + n, from_j, to_j));
                i += n;
            }
            Run::Added(n) => {
                let (from_i, to_i, from_j, _) = run.unwrap_or((i, i, j, j));
                run = Some((from_i, to_i, from_j, j + n));
                j += n;
            }
        }
    }
    end_run(out, &mut run);
}

/// Lines with their line endings, with each ` ```kioku.view ` block as one piece
fn pieces(text: &str) -> Vec<&str> {
    let mut result: Vec<&str> = Vec::new();
    let mut view: Option<usize> = None;
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let end = at + line.len();
        match view {
            Some(start) if line.trim_end() == "```" => {
                result.push(&text[start..end]);
                view = None;
            }
            Some(_) => {}
            None if starts_view_block(line) => view = Some(at),
            None => result.push(line),
        }
        at = end;
    }
    if let Some(start) = view {
        result.push(&text[start..]);
    }
    return result;
}

/// The view block a piece of a page is, as the page reads it, `None` for an empty piece
fn view_of(piece: &str) -> Option<ViewBlock> {
    return kioku_markdown::parse(piece)
        .blocks
        .iter()
        .find_map(|block| match &block.kind {
            BlockKind::FencedBlock { name, text, .. } if is_view_block(name) => {
                Some(view_blocks::read(text))
            }
            _ => None,
        });
}

/// Whether a piece of a page starts a ` ```kioku.view ` block
fn starts_view_block(text: &str) -> bool {
    return text
        .strip_prefix("```")
        .and_then(|rest| rest.split(char::is_whitespace).next())
        .is_some_and(is_view_block);
}

/// A changed run split so each view block is a change of its own. Both sides keep their order, so the parts' texts
/// before still join to the old text and their texts now to the new one.
fn split_at_views<'a>(before: &[&'a str], after: &[&'a str]) -> Vec<(Vec<&'a str>, Vec<&'a str>)> {
    let old = Segments::of(before);
    let new = Segments::of(after);
    let count = old.views.len().max(new.views.len());
    if count == 0 {
        return vec![(before.to_vec(), after.to_vec())];
    }
    let mut result = Vec::new();
    for i in 0..=count {
        result.push((old.text_at(i, count), new.text_at(i, count)));
        if i < count {
            let view =
                |side: &Segments<'a>| side.views.get(i).map(|v| vec![*v]).unwrap_or_default();
            result.push((view(&old), view(&new)));
        }
    }
    result.retain(|(b, a)| !b.is_empty() || !a.is_empty());
    return result;
}

struct Segments<'a> {
    /// The text before the first view, between views, and after the last
    text: Vec<Vec<&'a str>>,
    views: Vec<&'a str>,
}

impl<'a> Segments<'a> {
    fn of(side: &[&'a str]) -> Segments<'a> {
        let mut segments = Segments {
            text: vec![Vec::new()],
            views: Vec::new(),
        };
        for piece in side {
            if starts_view_block(piece) {
                segments.views.push(piece);
                segments.text.push(Vec::new());
            } else if let Some(last) = segments.text.last_mut() {
                last.push(piece);
            }
        }
        return segments;
    }

    /// Text after this side's last view waits for the end, after the other side's remaining views
    fn text_at(&self, i: usize, count: usize) -> Vec<&'a str> {
        let index = if i == count {
            self.views.len()
        } else if i < self.views.len() {
            i
        } else {
            return Vec::new();
        };
        return self.text.get(index).cloned().unwrap_or_default();
    }
}

/// How many lines a text has, a last line without a line ending counting too
fn line_count(text: &str) -> u32 {
    return text.split_inclusive('\n').count() as u32;
}

/// Ids from each part's texts, with the parts that have the same texts told apart by their order
fn give_ids(pieces: &mut [Piece]) {
    let mut seen: Vec<String> = Vec::new();
    for piece in pieces.iter_mut() {
        if let Piece::Change { part } = piece {
            let key = format!(
                "{}\0{}\0{}",
                if part.is_properties { "p" } else { "t" },
                part.before,
                part.after
            );
            let hash = files::blob_id(key.as_bytes())[..12].to_string();
            let repeat = seen.iter().filter(|h| **h == hash).count();
            part.id = if repeat == 0 {
                hash.clone()
            } else {
                format!("{hash}-{repeat}")
            };
            seen.push(hash);
        }
    }
}

// MARK: - Credits

/// Who made a file's change not in a version yet
pub enum Credit {
    /// The person alone
    You,
    /// Agents' sessions or outside changes wrote in it, oldest first, each with the file as it last wrote it, `None`
    /// when it deleted it. `before` is the file without any of their writes, empty when there was no file and `None`
    /// when not known.
    Agents {
        sessions: Vec<Session>,
        before: Option<String>,
    },
}

/// One agent session's writes to a file, or the changes made outside Kioku
pub struct Session {
    pub agent: String,
    pub session: String,
    pub written: Option<String>,
    pub is_outside: bool,
}

impl Session {
    fn author(&self) -> PartAuthor {
        if self.is_outside {
            return PartAuthor::Outside;
        }
        return PartAuthor::Agent {
            agent: self.agent.clone(),
            session: self.session.clone(),
        };
    }
}

/// Credits each part of the change from `head`, the text before, to `now`, see the module's comment
pub fn credit(pieces: &mut [Piece], head: &str, now: &str, credit: &Credit) {
    let (sessions, before) = match credit {
        Credit::You => return,
        Credit::Agents { sessions, before } => (sessions, before),
    };
    let newest = sessions.last().and_then(|s| s.written.as_deref());
    let (Some(before), Some(written)) = (before.as_deref(), newest) else {
        // Without the file before the agents' writes, every part is theirs, and yours too when you wrote since
        let mut authors: Vec<PartAuthor> = sessions.iter().map(Session::author).collect();
        if newest != Some(now) {
            authors.push(PartAuthor::You);
        }
        set_authors(pieces, |_| authors.clone());
        return;
    };
    let blame = Blame::along(
        head,
        &[
            (before, Step::You),
            (written, Step::Agents),
            (now, Step::You),
        ],
    );
    let head_lines: Vec<&str> = head.split_inclusive('\n').collect();
    let now_lines: Vec<&str> = now.split_inclusive('\n').collect();
    let written: Vec<Vec<&str>> = sessions
        .iter()
        .map(|s| {
            s.written
                .as_deref()
                .unwrap_or("")
                .split_inclusive('\n')
                .collect()
        })
        .collect();
    set_authors(pieces, |part| {
        let mut by_you = false;
        // Which session each of the agents' lines is from, by index
        let mut from: Vec<usize> = Vec::new();
        for line in part.after_lines.start..part.after_lines.end {
            match blame.now.get(line as usize) {
                Some(Origin::By(Step::You)) => by_you = true,
                Some(Origin::By(Step::Agents)) => {
                    let text = now_lines.get(line as usize).copied().unwrap_or("");
                    // The first to have it brought it in; the ones after only kept it
                    from.push(
                        written
                            .iter()
                            .position(|w| w.contains(&text))
                            .unwrap_or(sessions.len() - 1),
                    );
                }
                _ => {}
            }
        }
        for line in part.before_lines.start..part.before_lines.end {
            match blame.removed.get(line as usize).copied().flatten() {
                Some(Step::You) => by_you = true,
                Some(Step::Agents) => {
                    let text = head_lines.get(line as usize).copied().unwrap_or("");
                    from.push(
                        written
                            .iter()
                            .position(|w| !w.contains(&text))
                            .unwrap_or(sessions.len() - 1),
                    );
                }
                None => {}
            }
        }
        let mut authors: Vec<PartAuthor> = sessions
            .iter()
            .enumerate()
            .filter(|(i, _)| from.contains(i))
            .map(|(_, s)| s.author())
            .collect();
        if by_you || authors.is_empty() {
            authors.push(PartAuthor::You);
        }
        return authors;
    });
}

fn set_authors(pieces: &mut [Piece], authors_of: impl Fn(&ChangePart) -> Vec<PartAuthor>) {
    for piece in pieces.iter_mut() {
        if let Piece::Change { part } = piece {
            part.authors = authors_of(part);
            part.kind = if part.authors.contains(&PartAuthor::Outside) {
                PartKind::Outside
            } else if part
                .authors
                .iter()
                .any(|a| matches!(a, PartAuthor::Agent { .. }))
            {
                PartKind::Agent
            } else {
                PartKind::Yours
            };
        }
    }
}

/// Who made a step from one text the file went through to the next
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    You,
    Agents,
}

/// Where a line of a text came from: a line of the text before the change, or a step that brought it in
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Origin {
    Head(usize),
    By(Step),
}

/// Lines followed along the texts a file went through
struct Blame {
    /// Where each line of the last text came from
    now: Vec<Origin>,
    /// The step that took out each line of the first text, if one did
    removed: Vec<Option<Step>>,
}

impl Blame {
    fn along(head: &str, steps: &[(&str, Step)]) -> Blame {
        let mut lines: Vec<&str> = head.split_inclusive('\n').collect();
        let mut origins: Vec<Origin> = (0..lines.len()).map(Origin::Head).collect();
        let mut removed: Vec<Option<Step>> = vec![None; lines.len()];
        for (text, step) in steps {
            let next: Vec<&str> = text.split_inclusive('\n').collect();
            let mut next_origins = Vec::with_capacity(next.len());
            let mut i = 0;
            for run in diff(&lines, &next) {
                match run {
                    Run::Same(n) => {
                        next_origins.extend_from_slice(&origins[i..i + n]);
                        i += n;
                    }
                    Run::Removed(n) => {
                        for origin in &origins[i..i + n] {
                            if let Origin::Head(line) = origin {
                                removed[*line].get_or_insert(*step);
                            }
                        }
                        i += n;
                    }
                    Run::Added(n) => next_origins.extend((0..n).map(|_| Origin::By(*step))),
                }
            }
            lines = next;
            origins = next_origins;
        }
        return Blame {
            now: origins,
            removed,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(pieces: &[Piece]) -> Vec<&ChangePart> {
        return pieces.iter().filter_map(Piece::part).collect();
    }

    #[test]
    fn a_change_splits_into_parts_whose_texts_join_to_both_sides() {
        let before = "---\nStatus: Reading\n---\nOne\n\nTwo\n\nThree\n";
        let after = "---\nStatus: Done\n---\nOne\n\nTwo changed\n\nThree\n\nFour\n";
        let pieces = split(before, after);
        assert_eq!(join(&pieces, |p| &p.before), before);
        assert_eq!(join(&pieces, |p| &p.after), after);
        let parts = parts(&pieces);
        assert_eq!(parts.len(), 3);
        assert!(parts[0].is_properties);
        assert_eq!(parts[1].before, "Two\n");
        assert_eq!(parts[1].after, "Two changed\n");
        assert_eq!(parts[1].before_lines, Lines { start: 5, end: 6 });
        assert_eq!(parts[1].after_lines, Lines { start: 5, end: 6 });
        assert_eq!(parts[2].before_lines, Lines { start: 8, end: 8 });
        assert_eq!(parts[2].after_lines, Lines { start: 8, end: 10 });
    }

    #[test]
    fn a_part_holds_only_what_changed_and_never_a_block_that_stays() {
        // A change's name, its texts before and after, and its parts as (before, after)
        type Case<'a> = (&'a str, &'a str, &'a str, &'a [(&'a str, &'a str)]);
        let cases: [Case; 6] = [
            (
                "a list item removed above a paragraph that stays and a to-do added under it",
                "Tomatoes along the fence.\n\n- Peas by the gate\n\nWater on Sundays.\n",
                "Tomatoes along the sunny fence.\n\nWater on Sundays.\n\n- [ ] Mulch in May\n",
                &[
                    (
                        "Tomatoes along the fence.\n",
                        "Tomatoes along the sunny fence.\n",
                    ),
                    ("- Peas by the gate\n\n", ""),
                    ("", "\n- [ ] Mulch in May\n"),
                ],
            ),
            (
                "a list item changed",
                "- Peas\n- Beans\n- Corn\n",
                "- Peas\n- Broad beans\n- Corn\n",
                &[("- Beans\n", "- Broad beans\n")],
            ),
            (
                "a block moved",
                "One.\n\nTwo.\n\nThree.\n",
                "Two.\n\nThree.\n\nOne.\n",
                &[("One.\n\n", ""), ("", "\nOne.\n")],
            ),
            (
                "the first block removed",
                "One.\n\nTwo.\n\nThree.\n",
                "Two.\n\nThree.\n",
                &[("One.\n\n", "")],
            ),
            (
                "a paragraph changed right after a heading",
                "## Plan\n\nOne.\n\nTwo.\n",
                "## Plan\n\nOne, changed.\n\nTwo.\n",
                &[("One.\n", "One, changed.\n")],
            ),
            (
                "a paragraph added right after a heading",
                "## Plan\n\nOne.\n",
                "## Plan\n\nNew.\n\nOne.\n",
                &[("", "New.\n\n")],
            ),
        ];
        for (name, before, after, expected) in cases {
            let pieces = split(before, after);
            assert_eq!(join(&pieces, |p| &p.before), before, "{name}");
            assert_eq!(join(&pieces, |p| &p.after), after, "{name}");
            let found: Vec<(&str, &str)> = parts(&pieces)
                .iter()
                .map(|p| (p.before.as_str(), p.after.as_str()))
                .collect();
            assert_eq!(found, expected.to_vec(), "{name}");
        }
    }

    #[test]
    fn unchanged_frontmatter_is_its_own_piece() {
        let pieces = split("---\nA: 1\n---\nOne\n", "---\nA: 1\n---\nOne\nTwo\n");
        assert_eq!(
            pieces[0],
            Piece::Same {
                text: "---\nA: 1\n---\n".to_string(),
                is_frontmatter: true
            }
        );
    }

    #[test]
    fn a_view_block_is_a_part_of_its_own() {
        let view = |name: &str| {
            return format!(
                "```kioku.view@1\nviews:\n  - name: {name}\n    database: books\n```\n"
            );
        };
        let before = format!("Intro\n{}Outro\n", view("Open"));
        let after = format!("Intro changed\n{}Outro\n", view("Done"));
        let pieces = split(&before, &after);
        let parts = parts(&pieces);
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0].after, "Intro changed\n");
        assert!(parts[0].view.is_none());
        let view_part = parts[1].view.as_ref().unwrap();
        let names = |block: &Option<ViewBlock>| match block {
            Some(ViewBlock::Views { views, .. }) => views[0].name.clone(),
            other => panic!("{other:?} lists no view"),
        };
        assert_eq!(names(&view_part.before), "Open");
        assert_eq!(names(&view_part.after), "Done");
        assert_eq!(parts[1].before, view("Open"));
        assert_eq!(parts[1].after, view("Done"));
        assert_eq!(join(&pieces, |p| &p.after), after);
    }

    #[test]
    fn ids_come_from_the_texts_so_they_stay_while_other_parts_change() {
        let before = "One\n\nTwo\n\nThree\n";
        let first = split(before, "One!\n\nTwo\n\nThree!\n");
        let again = split(before, "One!\n\nTwo\n\nThree!\n");
        let without_one = split(before, "One\n\nTwo\n\nThree!\n");
        let ids = |pieces: &[Piece]| -> Vec<String> {
            pieces
                .iter()
                .filter_map(Piece::part)
                .map(|p| p.id.clone())
                .collect()
        };
        assert_eq!(ids(&first), ids(&again));
        assert_eq!(ids(&without_one), ids(&first)[1..].to_vec());
        // The same change twice still has two ids
        let twice = split("a\nx\nb\nx\n", "a\ny\nb\ny\n");
        let twice = ids(&twice);
        assert_eq!(twice.len(), 2);
        assert_ne!(twice[0], twice[1]);
    }

    fn session(name: &str, written: &str) -> Session {
        return Session {
            agent: "Claude Code".to_string(),
            session: name.to_string(),
            written: Some(written.to_string()),
            is_outside: false,
        };
    }

    fn agent(name: &str) -> PartAuthor {
        return PartAuthor::Agent {
            agent: "Claude Code".to_string(),
            session: name.to_string(),
        };
    }

    #[test]
    fn parts_are_credited_to_whoever_wrote_their_lines() {
        let head = "One\n\nTwo\n\nThree\n\nFour\n\nFive\n";
        // You typed in One before the agents, s1 changed Two, you typed in Three between, s2 removed Four, and you
        // typed in Five after them, and in Two where s1 wrote
        let before = "One typed\n\nTwo\n\nThree typed\n\nFour\n\nFive\n";
        let s1 = "One typed\n\nTwo by s1\n\nThree typed\n\nFour\n\nFive\n";
        let s2 = "One typed\n\nTwo by s1\n\nThree typed\n\n\nFive\n";
        let now = "One typed\n\nTwo by s1\nand you\n\nThree typed\n\n\nFive typed\n";
        let mut pieces = split(head, now);
        let credit_ = Credit::Agents {
            sessions: vec![session("s1", s1), session("s2", s2)],
            before: Some(before.to_string()),
        };
        credit(&mut pieces, head, now, &credit_);
        let found: Vec<(String, PartKind, Vec<PartAuthor>)> = parts(&pieces)
            .into_iter()
            .map(|p| (p.after.clone(), p.kind, p.authors.clone()))
            .collect();
        assert_eq!(
            found,
            vec![
                ("One typed\n".into(), PartKind::Yours, vec![PartAuthor::You]),
                (
                    "Two by s1\nand you\n".into(),
                    PartKind::Agent,
                    vec![agent("s1"), PartAuthor::You]
                ),
                (
                    "Three typed\n".into(),
                    PartKind::Yours,
                    vec![PartAuthor::You]
                ),
                ("".into(), PartKind::Agent, vec![agent("s2")]),
                (
                    "Five typed\n".into(),
                    PartKind::Yours,
                    vec![PartAuthor::You]
                ),
            ]
        );
    }

    #[test]
    fn without_the_text_before_the_agents_every_part_is_theirs() {
        let mut pieces = split("One\n", "One!\n");
        let credit_ = Credit::Agents {
            sessions: vec![session("s1", "One!\n")],
            before: None,
        };
        credit(&mut pieces, "One\n", "One!\n", &credit_);
        assert_eq!(parts(&pieces)[0].authors, vec![agent("s1")]);
    }

    #[test]
    fn an_outside_change_is_credited_beside_the_persons_typing() {
        // Outside Kioku wrote the second line, then the person typed the fourth
        let (head, written, now) = (
            "One\nTwo\nThree\nFour\n",
            "One\nTWO\nThree\nFour\n",
            "One\nTWO\nThree\nFour typed\n",
        );
        let mut pieces = split(head, now);
        let outside = Session {
            agent: "Outside Kioku".to_string(),
            session: "outside".to_string(),
            written: Some(written.to_string()),
            is_outside: true,
        };
        let credit_ = Credit::Agents {
            sessions: vec![outside],
            before: Some(head.to_string()),
        };
        credit(&mut pieces, head, now, &credit_);
        let found: Vec<(PartKind, Vec<PartAuthor>)> = parts(&pieces)
            .into_iter()
            .map(|p| (p.kind, p.authors.clone()))
            .collect();
        assert_eq!(
            found,
            vec![
                (PartKind::Outside, vec![PartAuthor::Outside]),
                (PartKind::Yours, vec![PartAuthor::You]),
            ]
        );
    }
}
