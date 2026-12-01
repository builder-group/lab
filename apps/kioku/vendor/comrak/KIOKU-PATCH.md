# Kioku's patch to comrak

This is comrak 1.2.0 as published on crates.io, with one opt-in option added. Kioku uses it through `[patch.crates-io]` in its `Cargo.toml`. It is meant to go upstream as a pull request, and Kioku goes back to the published crate once a release has it. Nothing else differs from upstream, and comrak's license, `COPYING`, applies to all of it.

## What changed

`options.extension.block_directive_require_name`, off by default:

- `src/parser/options.rs`: the option, with its documentation and a doc test.
- `src/parser/mod.rs`: with the option on, `detect_block_directive` opens a directive only on three or more colons followed by a letter, after optional spaces or tabs (`named_block_directive_fence`). The rest of the line is the info string and may hold colons. With it off, the generated scanner decides as before.
- `src/tests/block_directive.rs`: tests for both settings.

## Why

Kioku reads its containers, `:::toggle Title`, as comrak's block directives, so comrak decides where every block starts and ends. Two cases of comrak's opening rule, three or more colons and then no colon on the line, don't fit Kioku's grammar, and no reading of the tree afterwards can fix them:

- A title holding a colon, `:::toggle Day 1: arrival at 10:30`, doesn't open a directive, so its closing line opens one instead.
- A colon run that closes nothing, such as a stray `:::`, opens an unnamed directive that runs to the end of its parent and swallows everything after it.

Generic directives elsewhere, such as remark-directive and the CommonMark generic directives proposal, also require a name. Upstream's own tests rely on a bare `:::` opening, so it has to be an option rather than a change of behavior.

## For the upstream pull request

- Add the option to the CLI's extension list next to `block-directive`, and to `docs/extensions/block-directive.md`.
- Upstream may prefer the check as a `re2c` rule in `src/scanners.re`; the hand-written check avoids regenerating `src/scanners.rs` here.
