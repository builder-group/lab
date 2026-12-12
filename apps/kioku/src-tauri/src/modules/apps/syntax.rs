//! Whether an app's script parses, asked of macOS's JavaScriptCore, the engine the app's frame runs it in, so
//! `check_app` names a syntax error before a person opens the page and sees an empty block. It only parses: nothing of
//! the app runs.
//!
//! JavaScriptCore's public C API checks a classic script's syntax, and an app's scripts are modules. So the check
//! reads a module as the body of an async function in strict mode, the module's own rules but for its imports and
//! exports, which it writes out as blanks of the same length first, keeping every line and column where it was.

/// The first syntax error in a module script, as `line N: message`; `None` when it parses, or where there is no
/// JavaScriptCore to ask
pub fn module_error(text: &str) -> Option<String> {
    let script = format!(
        "(async function () {{ 'use strict'; {}\n}});",
        as_script(text)
    );
    return engine::syntax_error(&script);
}

/// The module's text with its `import` and `export` declarations written as spaces, and `import.meta` as an
/// expression of the same length, which a function body takes
fn as_script(text: &str) -> String {
    let mut out: Vec<char> = text.chars().collect();
    let chars = out.clone();
    let mut i = 0;
    while i < chars.len() {
        let at_statement = is_statement_start(&chars, i);
        if at_statement && word_at(&chars, i, "import") && !next_is(&chars, i + 6, &['(', '.']) {
            let end = import_end(&chars, i + 6);
            blank(&mut out, i, end);
            i = end;
            continue;
        }
        if at_statement && word_at(&chars, i, "export") {
            let rest = i + 6;
            let next = skip_space(&chars, rest);
            if word_at(&chars, next, "default") {
                // An expression or a declaration as a value: `void function () {}` reads as both
                let end = next + 7;
                replace(&mut out, i, end, "void");
                i = end;
            } else if next < chars.len() && (chars[next] == '{' || chars[next] == '*') {
                let end = import_end(&chars, next);
                blank(&mut out, i, end);
                i = end;
            } else {
                blank(&mut out, i, rest);
                i = rest;
            }
            continue;
        }
        if word_at(&chars, i, "import.meta") {
            replace(&mut out, i, i + 11, "({}).meta");
            i += 11;
            continue;
        }
        i += 1;
    }
    return out.into_iter().collect();
}

/// Whether `chars[i]` starts a statement as far as the check needs: the text's start, or after a line's indent
fn is_statement_start(chars: &[char], i: usize) -> bool {
    let mut j = i;
    while j > 0 {
        j -= 1;
        match chars[j] {
            ' ' | '\t' => continue,
            '\n' | ';' | '}' => return true,
            _ => return false,
        }
    }
    return true;
}

/// Whether `word` stands at `i`, not as part of a longer name
fn word_at(chars: &[char], i: usize, word: &str) -> bool {
    let len = word.chars().count();
    if i + len > chars.len() || chars[i..i + len].iter().copied().ne(word.chars()) {
        return false;
    }
    let is_name = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    let before = i == 0 || !is_name(chars[i - 1]);
    let after = i + len == chars.len() || !is_name(chars[i + len]);
    return before && after;
}

fn next_is(chars: &[char], i: usize, any: &[char]) -> bool {
    let next = skip_space(chars, i);
    return next < chars.len() && any.contains(&chars[next]);
}

fn skip_space(chars: &[char], mut i: usize) -> usize {
    while i < chars.len() && chars[i].is_whitespace() {
        i += 1;
    }
    return i;
}

/// The end of an import or a re-export from `i`: past the module's name, its closing quote, and a `;` after it, or
/// past the `}` of an export list without one
fn import_end(chars: &[char], mut i: usize) -> usize {
    let mut braces = 0;
    while i < chars.len() {
        match chars[i] {
            '{' => braces += 1,
            '}' => {
                braces -= 1;
                if braces == 0 {
                    let after = skip_space(chars, i + 1);
                    if !word_at(chars, after, "from") {
                        return end_of_statement(chars, i + 1);
                    }
                }
            }
            quote @ ('\'' | '"') if braces == 0 => {
                let close = chars[i + 1..]
                    .iter()
                    .position(|&c| c == quote)
                    .map_or(chars.len(), |p| i + 1 + p + 1);
                return end_of_statement(chars, close);
            }
            _ => {}
        }
        i += 1;
    }
    return chars.len();
}

fn end_of_statement(chars: &[char], i: usize) -> usize {
    let mut j = i;
    while j < chars.len() && (chars[j] == ' ' || chars[j] == '\t') {
        j += 1;
    }
    return if j < chars.len() && chars[j] == ';' {
        j + 1
    } else {
        i
    };
}

/// Spaces from `start` to `end`, keeping line breaks
fn blank(out: &mut [char], start: usize, end: usize) {
    let end = end.min(out.len());
    for c in &mut out[start..end] {
        if *c != '\n' {
            *c = ' ';
        }
    }
}

/// `with` padded with spaces in place of `start..end`, which is at least as long
fn replace(out: &mut [char], start: usize, end: usize, with: &str) {
    blank(out, start, end);
    for (offset, c) in with.chars().enumerate() {
        out[start + offset] = c;
    }
}

#[cfg(target_os = "macos")]
mod engine {
    //! JavaScriptCore's C API, the few calls the check needs
    use std::ffi::{c_char, c_void, CString};
    use std::ptr;

    type Context = *mut c_void;
    type JsString = *mut c_void;
    type Value = *const c_void;

    #[link(name = "JavaScriptCore", kind = "framework")]
    extern "C" {
        fn JSGlobalContextCreate(class: *const c_void) -> Context;
        fn JSGlobalContextRelease(context: Context);
        fn JSStringCreateWithUTF8CString(text: *const c_char) -> JsString;
        fn JSStringRelease(string: JsString);
        fn JSStringGetMaximumUTF8CStringSize(string: JsString) -> usize;
        fn JSStringGetUTF8CString(string: JsString, buffer: *mut c_char, size: usize) -> usize;
        fn JSCheckScriptSyntax(
            context: Context,
            script: JsString,
            source_url: JsString,
            starting_line: i32,
            exception: *mut Value,
        ) -> bool;
        fn JSValueToStringCopy(context: Context, value: Value, exception: *mut Value) -> JsString;
        fn JSValueToObject(context: Context, value: Value, exception: *mut Value) -> *mut c_void;
        fn JSObjectGetProperty(
            context: Context,
            object: *mut c_void,
            name: JsString,
            exception: *mut Value,
        ) -> Value;
        fn JSValueToNumber(context: Context, value: Value, exception: *mut Value) -> f64;
    }

    pub fn syntax_error(script: &str) -> Option<String> {
        let text = CString::new(script.replace('\0', " ")).ok()?;
        // SAFETY: each call gets live pointers made here, and every string and the context are released before return
        unsafe {
            let context = JSGlobalContextCreate(ptr::null());
            if context.is_null() {
                return None;
            }
            let source = JSStringCreateWithUTF8CString(text.as_ptr());
            let mut exception: Value = ptr::null();
            let parses = JSCheckScriptSyntax(context, source, ptr::null_mut(), 1, &mut exception);
            JSStringRelease(source);
            let found = if parses || exception.is_null() {
                None
            } else {
                let message = string_of(context, exception);
                let line = line_of(context, exception);
                Some(match line {
                    Some(line) => format!("line {line}: {message}"),
                    None => message,
                })
            };
            JSGlobalContextRelease(context);
            return found;
        }
    }

    /// SAFETY: `context` and `value` are live
    unsafe fn string_of(context: Context, value: Value) -> String {
        let string = JSValueToStringCopy(context, value, ptr::null_mut());
        if string.is_null() {
            return String::new();
        }
        let size = JSStringGetMaximumUTF8CStringSize(string);
        let mut buffer = vec![0u8; size.max(1)];
        let written = JSStringGetUTF8CString(string, buffer.as_mut_ptr().cast(), size);
        JSStringRelease(string);
        buffer.truncate(written.saturating_sub(1));
        return String::from_utf8_lossy(&buffer).into_owned();
    }

    /// The exception's `line`, the script's own lines as they were, since the wrapper adds none
    unsafe fn line_of(context: Context, value: Value) -> Option<u32> {
        let object = JSValueToObject(context, value, ptr::null_mut());
        if object.is_null() {
            return None;
        }
        let name = CString::new("line").ok()?;
        let key = JSStringCreateWithUTF8CString(name.as_ptr());
        let line = JSObjectGetProperty(context, object, key, ptr::null_mut());
        JSStringRelease(key);
        let line = JSValueToNumber(context, line, ptr::null_mut());
        return (line.is_finite() && line >= 1.0).then_some(line as u32);
    }
}

#[cfg(not(target_os = "macos"))]
mod engine {
    pub fn syntax_error(_script: &str) -> Option<String> {
        return None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_module_that_parses_has_no_error() {
        let text = "import { a, b } from './shared.js';\nimport * as all from \"./all.js\";\nimport './side.js';\nimport {\n  c,\n} from './c.js';\n\nexport const x = await a();\nexport default function () {}\nexport { b };\nexport * from './more.js';\nconst url = import.meta.url;\nconst later = await import('./later.js');\nfor await (const line of all.lines()) console.log(line);\n";
        assert_eq!(module_error(text), None, "{}", as_script(text));
    }

    #[test]
    fn a_syntax_error_names_its_line() {
        let text = "import { a } from './a.js';\n\nconst x = ;\n";
        let error = module_error(text).unwrap();
        assert!(error.starts_with("line 3: "), "{error}");
    }

    #[test]
    fn a_module_is_strict() {
        assert!(module_error("with (Math) { max(1, 2); }\n").is_some());
    }
}
