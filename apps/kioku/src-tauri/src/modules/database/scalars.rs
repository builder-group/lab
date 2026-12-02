//! The string scalars of a YAML file with where each is, and a rewrite that gives some of them new values while
//! every other byte stays: what renames in `database.yaml` change line by line.

use kioku_format::yaml;
use serde_json::Value;
use yaml_rust2::parser::{Event, MarkedEventReceiver, Parser};
use yaml_rust2::scanner::{Marker, TScalarStyle};

/// `text` with each scalar of `edits` written with its new value as it was written, `doc` being `text` read as
/// YAML. `None` when the result doesn't read as `doc` with those values, so nothing is written wrong. Fails when a
/// scalar can't be changed in its lines.
pub fn rewrite(
    text: &str,
    doc: &Value,
    edits: &[(Scalar, String)],
) -> Result<Option<String>, String> {
    let mut out = text.to_string();
    let mut expected = doc.clone();
    let mut replacements = Vec::with_capacity(edits.len());
    for (scalar, next) in edits {
        replacements.push(replacement(text, scalar, next)?);
        expect(&mut expected, scalar, next);
    }
    replacements.sort_by_key(|(span, _)| std::cmp::Reverse(span.start));
    for (span, written) in replacements {
        out.replace_range(span, &written);
    }
    let read = yaml::to_json(&out).map_err(|e| e.to_string())?;
    return Ok((read == expected).then_some(out));
}

#[derive(Debug, Clone, PartialEq)]
pub enum Seg {
    Key(String),
    Index(usize),
}

/// A string scalar of the file: where it is, a mapping's key with the key last in its path, and where it starts
#[derive(Debug, Clone)]
pub struct Scalar {
    pub path: Vec<Seg>,
    pub value: String,
    pub style: TScalarStyle,
    pub is_key: bool,
    pub is_in_flow: bool,
    /// Its first byte: the quote, its first character, or in a block the first character of its text
    pub start: usize,
}

/// Every scalar of the file's first document, in the order they are written
pub fn scalars(text: &str) -> Result<Vec<Scalar>, String> {
    let bytes: Vec<usize> = text
        .char_indices()
        .map(|(at, _)| at)
        .chain([text.len()])
        .collect();
    let mut collect = Collect {
        text,
        bytes: &bytes,
        frames: Vec::new(),
        path: Vec::new(),
        found: Vec::new(),
    };
    Parser::new_from_str(text)
        .load(&mut collect, false)
        .map_err(|e| e.to_string())?;
    return Ok(collect.found);
}

enum Frame {
    Mapping {
        key: Option<String>,
        is_at_key: bool,
        is_flow: bool,
        has_seg: bool,
    },
    Sequence {
        next: usize,
        is_flow: bool,
        has_seg: bool,
    },
}

struct Collect<'a> {
    text: &'a str,
    /// The byte each character starts at, since the parser's marks count characters
    bytes: &'a [usize],
    frames: Vec<Frame>,
    path: Vec<Seg>,
    found: Vec<Scalar>,
}

impl Collect<'_> {
    /// The place of a node that starts now in its parent, which moves the parent on
    fn place(&mut self) -> Option<Seg> {
        return match self.frames.last_mut()? {
            Frame::Mapping { key, is_at_key, .. } => {
                if *is_at_key {
                    // A key that is itself a collection: what is in it names nothing
                    *is_at_key = false;
                    *key = None;
                    return None;
                }
                *is_at_key = true;
                key.take().map(Seg::Key)
            }
            Frame::Sequence { next, .. } => {
                *next += 1;
                Some(Seg::Index(*next - 1))
            }
        };
    }

    fn is_in_flow(&self) -> bool {
        return match self.frames.last() {
            Some(Frame::Mapping { is_flow, .. } | Frame::Sequence { is_flow, .. }) => *is_flow,
            None => false,
        };
    }

    fn opens_flow(&self, mark: Marker) -> bool {
        let at = self
            .bytes
            .get(mark.index())
            .copied()
            .unwrap_or(self.text.len());
        return self.is_in_flow() || self.text[at..].starts_with(['{', '[']);
    }
}

impl MarkedEventReceiver for Collect<'_> {
    fn on_event(&mut self, event: Event, mark: Marker) {
        let start = self
            .bytes
            .get(mark.index())
            .copied()
            .unwrap_or(self.text.len());
        match event {
            Event::Scalar(value, style, ..) => {
                let is_in_flow = self.is_in_flow();
                if let Some(Frame::Mapping { key, is_at_key, .. }) = self.frames.last_mut() {
                    if *is_at_key {
                        *is_at_key = false;
                        *key = Some(value.clone());
                        let mut path = self.path.clone();
                        path.push(Seg::Key(value.clone()));
                        self.found.push(Scalar {
                            path,
                            value,
                            style,
                            is_key: true,
                            is_in_flow,
                            start,
                        });
                        return;
                    }
                }
                let mut path = self.path.clone();
                path.extend(self.place());
                self.found.push(Scalar {
                    path,
                    value,
                    style,
                    is_key: false,
                    is_in_flow,
                    start,
                });
            }
            Event::MappingStart(..) | Event::SequenceStart(..) => {
                let is_flow = self.opens_flow(mark);
                let seg = self.place();
                let has_seg = seg.is_some();
                self.path.extend(seg);
                self.frames
                    .push(if matches!(event, Event::MappingStart(..)) {
                        Frame::Mapping {
                            key: None,
                            is_at_key: true,
                            is_flow,
                            has_seg,
                        }
                    } else {
                        Frame::Sequence {
                            next: 0,
                            is_flow,
                            has_seg,
                        }
                    });
            }
            Event::MappingEnd | Event::SequenceEnd => {
                let has_seg = match self.frames.pop() {
                    Some(Frame::Mapping { has_seg, .. } | Frame::Sequence { has_seg, .. }) => {
                        has_seg
                    }
                    None => false,
                };
                if has_seg {
                    self.path.pop();
                }
            }
            Event::Alias(_) => {
                self.place();
            }
            _ => {}
        }
    }
}

/// The bytes a scalar takes in `text` and what replaces them to give it `value`, written as it was: plain where it
/// can be, in its quotes, or as its block
pub fn replacement(
    text: &str,
    scalar: &Scalar,
    value: &str,
) -> Result<(std::ops::Range<usize>, String), String> {
    let rest = &text[scalar.start..];
    let unchangeable = || format!("{} can't be changed in its line", scalar.value);
    return match scalar.style {
        TScalarStyle::Plain => {
            // A plain scalar over several lines doesn't read as written
            if !rest.starts_with(&scalar.value) {
                return Err(unchangeable());
            }
            let end = scalar.start + scalar.value.len();
            Ok((
                scalar.start..end,
                yaml::string_scalar(value, scalar.is_in_flow),
            ))
        }
        TScalarStyle::SingleQuoted => {
            let end = scalar.start + quoted_len(rest, '\'').ok_or_else(unchangeable)?;
            let written = if value.contains(|c: char| c.is_control()) {
                serde_json::to_string(value).map_err(|e| e.to_string())?
            } else {
                format!("'{}'", value.replace('\'', "''"))
            };
            Ok((scalar.start..end, written))
        }
        TScalarStyle::DoubleQuoted => {
            let end = scalar.start + quoted_len(rest, '"').ok_or_else(unchangeable)?;
            Ok((
                scalar.start..end,
                serde_json::to_string(value).map_err(|e| e.to_string())?,
            ))
        }
        TScalarStyle::Literal | TScalarStyle::Folded => {
            let (body, indent) = block_body(text, scalar.start).ok_or_else(unchangeable)?;
            let lines: Vec<String> = value
                .trim_end_matches('\n')
                .split('\n')
                .map(|line| {
                    return if line.is_empty() {
                        String::new()
                    } else {
                        format!("{indent}{line}")
                    };
                })
                .collect();
            // A folded block reads one line break between lines as a space, and an empty line as a break
            let between = if scalar.style == TScalarStyle::Folded {
                "\n\n"
            } else {
                "\n"
            };
            Ok((body, lines.join(between)))
        }
    };
}

/// The length of a quoted scalar from its opening quote through its closing one
fn quoted_len(rest: &str, quote: char) -> Option<usize> {
    let mut chars = rest.char_indices().skip(1).peekable();
    while let Some((at, c)) = chars.next() {
        if quote == '"' && c == '\\' {
            chars.next();
            continue;
        }
        if c == quote {
            // `''` is a quote inside single quotes
            if quote == '\'' && chars.peek().is_some_and(|(_, next)| *next == '\'') {
                chars.next();
                continue;
            }
            return Some(at + c.len_utf8());
        }
    }
    return None;
}

/// A block scalar's lines, from the line its text starts at, `start`, up to its last line with text, and their indent
fn block_body(text: &str, start: usize) -> Option<(std::ops::Range<usize>, String)> {
    let body_start = text[..start].rfind('\n').map_or(0, |at| at + 1);
    let indent = &text[body_start..start];
    if indent.is_empty() || !indent.chars().all(|c| c == ' ') {
        return None;
    }
    let mut end = start;
    let mut at = body_start;
    for line in text[body_start..].split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        if !content.trim().is_empty() {
            if !content.starts_with(indent) {
                break;
            }
            end = at + content.len();
        }
        at += line.len();
    }
    return Some((body_start..end, indent.to_string()));
}

/// `expected` with the scalar renamed as `in_file` renames it in the text
fn expect(expected: &mut Value, scalar: &Scalar, value: &str) {
    let (last, parents) = match scalar.path.split_last() {
        Some(split) => split,
        None => return,
    };
    let mut node = expected;
    for seg in parents {
        node = match (seg, node) {
            (Seg::Key(key), Value::Object(map)) => match map.get_mut(key) {
                Some(next) => next,
                None => return,
            },
            (Seg::Index(i), Value::Array(items)) => match items.get_mut(*i) {
                Some(next) => next,
                None => return,
            },
            _ => return,
        };
    }
    match (last, node) {
        (Seg::Key(key), Value::Object(map)) if scalar.is_key => {
            if let Some(entry) = map.remove(key) {
                map.insert(value.to_string(), entry);
            }
        }
        (Seg::Key(key), Value::Object(map)) => {
            map.insert(key.clone(), Value::String(value.to_string()));
        }
        (Seg::Index(i), Value::Array(items)) => {
            if let Some(item) = items.get_mut(*i) {
                *item = Value::String(value.to_string());
            }
        }
        _ => {}
    }
}
