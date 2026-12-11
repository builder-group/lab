//! The apps `kioku app new` and `kioku mcp`'s `create_app` start from: a blank one built here, and the example apps of
//! the developers' workspace, `tests/playground/workspace/.kioku/apps/`, so the examples and the templates are one
//! set of files.

use kioku_format::apps::APPS_FOLDER;

/// The templates by name, in the order they are offered
pub const NAMES: [&str; 3] = ["blank", "weather", "habits"];

/// Every file of the developers' workspace's example apps, as `(app id, path, text)`, which `build.rs` embeds
const EXAMPLES: &[(&str, &str, &str)] = include!(concat!(env!("OUT_DIR"), "/example_apps.rs"));

/// An example app's files, by path in its folder; none while the workspace doesn't have it
fn example(id: &str) -> Vec<(String, String)> {
    return EXAMPLES
        .iter()
        .filter(|(app, _, _)| *app == id)
        .map(|(_, path, text)| (path.to_string(), text.to_string()))
        .collect();
}

/// The Weather example's files, which `get_app_guide` shows whole
pub fn weather() -> Vec<(String, String)> {
    return example("example.weather");
}

/// The files of a new app `id` called `name` from the template `template`, by path in the workspace; `None` for a
/// template that isn't one, or an example this build doesn't have
pub fn files(template: &str, id: &str, name: &str) -> Option<Vec<(String, String)>> {
    let files = match template {
        "blank" => blank(),
        "weather" => renamed(example("example.weather"), "example.weather", id, name),
        "habits" => renamed(example("example.habits"), "example.habits", id, name),
        _ => return None,
    };
    if files.is_empty() {
        return None;
    }
    let files = match template {
        "blank" => renamed(files, "example.hello", id, name),
        _ => files,
    };
    return Some(
        files
            .into_iter()
            .map(|(path, text)| (format!("{APPS_FOLDER}/{id}/{path}"), text))
            .collect(),
    );
}

/// The example's files with its id and name made the new app's
fn renamed(
    files: Vec<(String, String)>,
    from: &str,
    id: &str,
    name: &str,
) -> Vec<(String, String)> {
    return files
        .into_iter()
        .map(|(path, text)| {
            let mut text = text.replace(from, id);
            if path == "app.yaml" {
                text = text
                    .lines()
                    .map(|line| match line.strip_prefix("name: ") {
                        Some(_) => {
                            format!("name: {}", kioku_format::yaml::string_scalar(name, false))
                        }
                        None => line.to_string(),
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
                    + "\n";
            }
            return (path, text);
        })
        .collect();
}

/// The smallest app: one block that shows a line of its own data and saves it
fn blank() -> Vec<(String, String)> {
    let manifest = r#"id: example.hello
name: Hello
version: 0.1.0
description: A block that keeps a line of text in the page.
icon: sparkles
api: 1
blocks:
  - name: hello
    label: Hello
    description: A line of text kept in the block's own data.
    entry: hello.html
    height: 72
    examples:
      - "```example.hello.hello@1\ntext: Hello from my first app\n```\n"
"#;
    let html = r#"<!doctype html>
<html>
	<head>
		<meta charset="utf-8" />
		<script type="module" src="hello.js"></script>
	</head>
	<body>
		<label class="kioku-field">
			<span>Text</span>
			<input id="text" placeholder="Say something" />
		</label>
	</body>
</html>
"#;
    let js = r#"// The block's data is the YAML in its fence; this block keeps one key, `text`.
const input = document.getElementById('text');

await kioku.ready();
const read = await kioku.block.data();
if (read.ok) {
	input.value = read.value.text ?? '';
} else {
	console.error(read.message);
}

// Saved when the field loses focus or Enter is pressed: one Undo step in the page
input.addEventListener('change', async () => {
	const saved = await kioku.block.setData({ text: input.value });
	if (!saved.ok) {
		console.error(saved.message);
	}
});
"#;
    return vec![
        ("app.yaml".to_string(), manifest.to_string()),
        ("hello.html".to_string(), html.to_string()),
        ("hello.js".to_string(), js.to_string()),
    ];
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_template_makes_an_app_without_problems() {
        for template in NAMES {
            // An example the developers' workspace doesn't have yet makes nothing
            let Some(files) = files(template, "acme.thing", "My: thing") else {
                assert_ne!(template, "blank");
                continue;
            };
            let manifest = files
                .iter()
                .find(|(path, _)| path.ends_with("/app.yaml"))
                .unwrap();
            assert!(
                manifest.0.starts_with(".kioku/apps/acme.thing/"),
                "{}",
                manifest.0
            );
            let (read, problems) = kioku_format::apps::read(&manifest.1, "acme.thing");
            assert!(problems.is_empty(), "{template}: {problems:#?}");
            assert_eq!(read.unwrap().name, "My: thing");
            assert!(
                files.iter().all(|(_, text)| !text.contains("example.")),
                "{template}"
            );
        }
        assert!(files("other", "acme.thing", "x").is_none());
    }
}
