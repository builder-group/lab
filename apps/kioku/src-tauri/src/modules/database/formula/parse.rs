//! Reads a formula's text into an `Expr`. A name the language doesn't know is an error here, so a formula that
//! parses only fails on its values.

use super::functions::is_function;
use std::ops::Range;

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Number(f64),
    Text(String),
    Bool(bool),
    /// `[a, b]`
    List(Vec<Expr>),
    /// `prop("Name")` of the row the formula runs on
    Prop(String),
    /// `page.prop("Name")`, a property of a related row, such as `current.prop("Done")` in `map`
    PropOf(Box<Expr>, String),
    /// `current`, `index` or a name `let` gives a value
    Var(String),
    /// `let(name, value, body)` and `lets(a, 1, b, 2, body)`
    Let(Vec<(String, Expr)>, Box<Expr>),
    /// A function, also written as a method: `x.f(a)` is `f(x, a)`
    Call(String, Vec<Expr>),
    Not(Box<Expr>),
    Negate(Box<Expr>),
    Binary(Op, Box<Expr>, Box<Expr>),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Op {
    Or,
    And,
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
    Add,
    Subtract,
    Multiply,
    Divide,
    Remainder,
    Power,
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Text(String),
    Name(String),
    Symbol(&'static str),
}

/// Names that read as values without being bound: the item and its position in `map`, `filter` and the like
const ITEM_NAMES: [&str; 2] = ["current", "index"];

pub fn parse(source: &str) -> Result<Expr, String> {
    if source.trim().is_empty() {
        return Err("The formula is empty".into());
    }
    let tokens = tokenize(source)?
        .into_iter()
        .map(|(token, _)| token)
        .collect();
    let mut parser = Parser {
        tokens,
        at: 0,
        bound: Vec::new(),
    };
    let expr = parser.ternary()?;
    if let Some(token) = parser.peek() {
        return Err(format!("Unexpected {}", describe(token)));
    }
    return Ok(expr);
}

/// A property a formula names, `prop("Name")` of the row it runs on or `page.prop("Name")` of another, with the byte
/// span of its quoted name in the formula's text
#[derive(Debug, Clone, PartialEq)]
pub struct PropName {
    pub name: String,
    pub span: Range<usize>,
}

/// Every property `source` names through `prop`, in the order they are written, which is the order `parse` makes
/// their `Expr::Prop` and `Expr::PropOf` in
pub fn prop_names(source: &str) -> Result<Vec<PropName>, String> {
    let tokens = tokenize(source)?;
    let mut names = Vec::new();
    for window in tokens.windows(4) {
        if let [(Token::Name(prop), _), (Token::Symbol("("), _), (Token::Text(name), span), (Token::Symbol(")"), _)] =
            window
        {
            if prop == "prop" {
                names.push(PropName {
                    name: name.clone(),
                    span: span.clone(),
                });
            }
        }
    }
    return Ok(names);
}

/// The formula's tokens, each with its byte span in `source`
fn tokenize(source: &str) -> Result<Vec<(Token, Range<usize>)>, String> {
    const SYMBOLS: [&str; 25] = [
        "==", "!=", "<=", ">=", "&&", "||", "<", ">", "+", "-", "*", "/", "%", "^", "(", ")", "[",
        "]", ",", "!", "=", "?", ":", ".", "≠",
    ];
    let chars: Vec<char> = source.chars().collect();
    // The byte each character starts at, and the text's end
    let bytes: Vec<usize> = source
        .char_indices()
        .map(|(at, _)| at)
        .chain([source.len()])
        .collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    'outer: while i < chars.len() {
        let c = chars[i];
        let start = bytes[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        // Notion's comments, `/* … */`
        if c == '/' && chars.get(i + 1) == Some(&'*') {
            i += 2;
            while i < chars.len() && !(chars[i] == '*' && chars.get(i + 1) == Some(&'/')) {
                i += 1;
            }
            i += 2;
            continue;
        }
        if c == '"' || c == '\'' || c == '“' {
            let close = if c == '“' { '”' } else { c };
            let mut text = String::new();
            i += 1;
            while i < chars.len() && chars[i] != close {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    i += 1;
                    // `\n` and `\t` as in Notion's text, other escaped characters as themselves
                    text.push(match chars[i] {
                        'n' => '\n',
                        't' => '\t',
                        other => other,
                    });
                    i += 1;
                    continue;
                }
                text.push(chars[i]);
                i += 1;
            }
            if i >= chars.len() {
                return Err("Text is missing its closing quote".into());
            }
            i += 1;
            tokens.push((Token::Text(text), start..bytes[i]));
            continue;
        }
        if c.is_ascii_digit() || (c == '.' && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit()))
        {
            let first = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            // An exponent, `1e3` or `2.5E-2`
            if matches!(chars.get(i), Some('e' | 'E')) {
                let digits_at = if matches!(chars.get(i + 1), Some('+' | '-')) {
                    i + 2
                } else {
                    i + 1
                };
                if chars.get(digits_at).is_some_and(|d| d.is_ascii_digit()) {
                    i = digits_at;
                    while i < chars.len() && chars[i].is_ascii_digit() {
                        i += 1;
                    }
                }
            }
            let text: String = chars[first..i].iter().collect();
            let number = text
                .parse()
                .map_err(|_| format!("{text} is not a number"))?;
            tokens.push((Token::Number(number), start..bytes[i]));
            continue;
        }
        if c.is_alphabetic() || c == '_' {
            let first = i;
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            tokens.push((
                Token::Name(chars[first..i].iter().collect()),
                start..bytes[i],
            ));
            continue;
        }
        for symbol in SYMBOLS {
            let matches = symbol
                .chars()
                .enumerate()
                .all(|(k, s)| chars.get(i + k) == Some(&s));
            if matches {
                i += symbol.chars().count();
                tokens.push((Token::Symbol(symbol), start..bytes[i]));
                continue 'outer;
            }
        }
        return Err(format!("Unexpected {c}"));
    }
    return Ok(tokens);
}

fn describe(token: &Token) -> String {
    return match token {
        Token::Number(n) => n.to_string(),
        Token::Text(t) => format!("\"{t}\""),
        Token::Name(n) => n.clone(),
        Token::Symbol(s) => s.to_string(),
    };
}

struct Parser {
    tokens: Vec<Token>,
    at: usize,
    /// Names `let` and `lets` bind around the part being read
    bound: Vec<String>,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        return self.tokens.get(self.at);
    }

    fn peek_at(&self, ahead: usize) -> Option<&Token> {
        return self.tokens.get(self.at + ahead);
    }

    fn next(&mut self) -> Option<Token> {
        let token = self.tokens.get(self.at).cloned();
        self.at += 1;
        return token;
    }

    fn is_symbol(&self, symbol: &str) -> bool {
        return matches!(self.peek(), Some(Token::Symbol(s)) if *s == symbol);
    }

    fn expect(&mut self, symbol: &str) -> Result<(), String> {
        return match self.next() {
            Some(Token::Symbol(s)) if s == symbol => Ok(()),
            _ => Err(format!("Expected {symbol}")),
        };
    }

    /// `condition ? then : else`, the loosest form, read right to left
    fn ternary(&mut self) -> Result<Expr, String> {
        let condition = self.expression(0)?;
        if !self.is_symbol("?") {
            return Ok(condition);
        }
        self.at += 1;
        let then = self.ternary()?;
        self.expect(":")?;
        let otherwise = self.ternary()?;
        return Ok(Expr::Call("if".into(), vec![condition, then, otherwise]));
    }

    fn binary_op(&self) -> Option<(Op, u8)> {
        return match self.peek()? {
            Token::Symbol("||") => Some((Op::Or, 1)),
            Token::Name(n) if n == "or" => Some((Op::Or, 1)),
            Token::Symbol("&&") => Some((Op::And, 2)),
            Token::Name(n) if n == "and" => Some((Op::And, 2)),
            Token::Symbol("==") | Token::Symbol("=") => Some((Op::Equal, 3)),
            Token::Symbol("!=") | Token::Symbol("≠") => Some((Op::NotEqual, 3)),
            Token::Symbol("<") => Some((Op::Less, 4)),
            Token::Symbol("<=") => Some((Op::LessEqual, 4)),
            Token::Symbol(">") => Some((Op::Greater, 4)),
            Token::Symbol(">=") => Some((Op::GreaterEqual, 4)),
            Token::Symbol("+") => Some((Op::Add, 5)),
            Token::Symbol("-") => Some((Op::Subtract, 5)),
            Token::Symbol("*") => Some((Op::Multiply, 6)),
            Token::Symbol("/") => Some((Op::Divide, 6)),
            Token::Symbol("%") => Some((Op::Remainder, 6)),
            Token::Symbol("^") => Some((Op::Power, 7)),
            _ => None,
        };
    }

    fn expression(&mut self, min: u8) -> Result<Expr, String> {
        let mut left = self.unary()?;
        while let Some((op, precedence)) = self.binary_op() {
            if precedence <= min {
                break;
            }
            self.at += 1;
            // `^` groups to the right, `2 ^ 3 ^ 2` is `2 ^ 9`
            let right = if op == Op::Power {
                self.expression(precedence - 1)?
            } else {
                self.expression(precedence)?
            };
            left = Expr::Binary(op, Box::new(left), Box::new(right));
        }
        return Ok(left);
    }

    fn unary(&mut self) -> Result<Expr, String> {
        return match self.peek() {
            Some(Token::Symbol("!")) => {
                self.at += 1;
                Ok(Expr::Not(Box::new(self.unary()?)))
            }
            Some(Token::Name(n)) if n == "not" => {
                self.at += 1;
                Ok(Expr::Not(Box::new(self.unary()?)))
            }
            Some(Token::Symbol("-")) => {
                self.at += 1;
                Ok(Expr::Negate(Box::new(self.unary()?)))
            }
            Some(Token::Symbol("+")) => {
                self.at += 1;
                Ok(Expr::Call("unaryPlus".into(), vec![self.unary()?]))
            }
            _ => self.postfix(),
        };
    }

    /// Methods after a value: `prop("Name").upper()`, `current.prop("Done")`
    fn postfix(&mut self) -> Result<Expr, String> {
        let mut value = self.primary()?;
        while self.is_symbol(".") {
            self.at += 1;
            let Some(Token::Name(name)) = self.next() else {
                return Err("Expected a function's name after .".into());
            };
            let args = if self.is_symbol("(") {
                self.at += 1;
                self.arguments()?
            } else {
                Vec::new()
            };
            value = call(&name, value, args)?;
        }
        return Ok(value);
    }

    /// The arguments after `(`, up to and with the closing `)`
    fn arguments(&mut self) -> Result<Vec<Expr>, String> {
        let mut args = Vec::new();
        if !self.is_symbol(")") {
            loop {
                args.push(self.ternary()?);
                if self.is_symbol(",") {
                    self.at += 1;
                    continue;
                }
                break;
            }
        }
        self.expect(")")?;
        return Ok(args);
    }

    fn primary(&mut self) -> Result<Expr, String> {
        return match self.next() {
            Some(Token::Number(n)) => Ok(Expr::Number(n)),
            Some(Token::Text(t)) => Ok(Expr::Text(t)),
            Some(Token::Symbol("(")) => {
                let inner = self.ternary()?;
                self.expect(")")?;
                Ok(inner)
            }
            Some(Token::Symbol("[")) => {
                let mut items = Vec::new();
                if !self.is_symbol("]") {
                    loop {
                        items.push(self.ternary()?);
                        if self.is_symbol(",") {
                            self.at += 1;
                            continue;
                        }
                        break;
                    }
                }
                self.expect("]")?;
                Ok(Expr::List(items))
            }
            Some(Token::Name(name)) => self.name(name),
            Some(token) => Err(format!("Unexpected {}", describe(&token))),
            None => Err("The formula ends too early".into()),
        };
    }

    fn name(&mut self, name: String) -> Result<Expr, String> {
        if !self.is_symbol("(") {
            return match name.as_str() {
                "true" => Ok(Expr::Bool(true)),
                "false" => Ok(Expr::Bool(false)),
                _ if self.bound.contains(&name) || ITEM_NAMES.contains(&name.as_str()) => {
                    Ok(Expr::Var(name))
                }
                // Notion's constants, also written without parentheses
                "pi" | "e" => Ok(Expr::Call(name, Vec::new())),
                _ => Err(format!("Unknown name {name}")),
            };
        }
        self.at += 1;
        if name == "let" || name == "lets" {
            return self.binding(&name);
        }
        let args = self.arguments()?;
        if name == "prop" {
            return match args.as_slice() {
                [Expr::Text(property)] => Ok(Expr::Prop(property.clone())),
                _ => Err("prop() takes a property name in quotes".into()),
            };
        }
        if !is_function(&name) {
            return Err(format!("Unknown function {name}"));
        }
        return Ok(Expr::Call(name, args));
    }

    /// `let(name, value, body)` or `lets(a, 1, b, 2, body)`, after the `(`. Each name is bound in the values after
    /// it and in the body.
    fn binding(&mut self, function: &str) -> Result<Expr, String> {
        let mut pairs = Vec::new();
        let depth = self.bound.len();
        loop {
            let is_name = matches!(self.peek(), Some(Token::Name(_)))
                && matches!(self.peek_at(1), Some(Token::Symbol(",")));
            if !is_name || (function == "let" && pairs.len() == 1) {
                break;
            }
            let Some(Token::Name(name)) = self.next() else {
                break;
            };
            self.at += 1;
            let value = self.ternary()?;
            self.expect(",")?;
            self.bound.push(name.clone());
            pairs.push((name, value));
        }
        if pairs.is_empty() {
            return Err(format!("{function}() starts with a name and its value"));
        }
        let body = self.ternary();
        self.bound.truncate(depth);
        let body = body?;
        self.expect(")")?;
        return Ok(Expr::Let(pairs, Box::new(body)));
    }
}

/// `value.name(args)`: a function with the value first, or a related row's property
fn call(name: &str, value: Expr, args: Vec<Expr>) -> Result<Expr, String> {
    if name == "prop" {
        return match args.as_slice() {
            [Expr::Text(property)] => Ok(Expr::PropOf(Box::new(value), property.clone())),
            _ => Err("prop() takes a property name in quotes".into()),
        };
    }
    if !is_function(name) {
        return Err(format!("Unknown function {name}"));
    }
    let mut all = vec![value];
    all.extend(args);
    return Ok(Expr::Call(name.to_string(), all));
}
