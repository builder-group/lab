# The Window Runs Only Its Own Code, and Frames Only Other Origins

Date: 2026-12-01
Last reviewed: 2026-12-01
Status: accepted

## Context

Kioku's window holds a person's notes and can call every command Rust has. Pages show content Kioku didn't write: images and media from the workspace and the web, other sites' pages in embeds, and Markdown from other apps and agents. A content security policy keeps a mistake in the window, such as HTML from a page reaching the DOM, from running code or loading what it likes, and decides which frames a page can hold.

Tauri sets the policy, `app.security.csp` in `tauri.conf.json`, as a header on the pages it serves from `tauri://localhost`, and adds the hashes of inline scripts and nonces for inline styles of the HTML it embeds. It doesn't set it on a dev server's pages, so `tauri dev`, `dev:web` and the e2e tests on Vite would run without one.

What the window needs, found by building it and reading the bundle:

- No `eval`. KaTeX, Mermaid, CodeMirror and ProseMirror don't use it; lodash inside Mermaid names `Function('return this')` only as a fallback a browser never reaches. Shiki and `@pierre/diffs` run on Shiki's JavaScript regex engine, so no WebAssembly either.
- Inline styles. KaTeX, Mermaid and Shiki write `style` attributes into HTML, and CodeMirror and Mermaid add `<style>` elements. Nonces or hashes can't cover attributes, and a browser ignores `'unsafe-inline'` once a directive has one.
- Media from `kioku-file:`, `data:` and the web: images, video, audio and PDFs may be links.
- Frames: the PDF block frames a `kioku-file:` or `https` file, embeds frame known sites and any `https` page, and YouTube plays through Kioku's page on `http://127.0.0.1` at a port picked at start.
- Fonts bundled with the app, some of KaTeX's inlined as `data:`.

## Options Considered

### No policy

What Kioku had. Nothing limits what a stray script or element could load or run. Not chosen.

### Nonces for styles

The strictest `style-src`, but the libraries above set style attributes, which only `'unsafe-inline'` allows. Not possible here.

### Embeds without `allow-same-origin`

A frame with an opaque origin can't keep a session or use its storage, which Google Maps, Spotify and Figma rely on, and many pages break on their first `localStorage` call. Not chosen; the frame stays on its own origin instead, which can't be the window's, see below.

## Decision

- **One policy, in `tauri.conf.json`.** `csp` is the built app's. `devCsp` is the same with what development needs: the dev bridge on `http://127.0.0.1` and Vite's websocket. Vite sends `devCsp` as a header with every page it serves, its `script-src` with the hashes of the page's two inline scripts, the theme script and React's refresh preamble, worked out when the dev server starts, so `tauri dev`, `dev:web` and the e2e tests run under it, and the e2e page fixture fails a test on anything the policy refuses.
- **Only the app's scripts.** `script-src 'self'`, with the hash Tauri adds for the inline theme script in `index.html`. No `unsafe-eval` and no `wasm-unsafe-eval`; a library that needs either comes with a decision here.
- **Inline styles.** `style-src 'self' 'unsafe-inline'`, and `dangerousDisableAssetCspModification: ["style-src"]` so a `<style>` in `index.html` never gets a nonce that would turn `'unsafe-inline'` off. Styles can't run code.
- **Media.** `img-src` and `media-src` allow the app, `kioku-file:`, `data:`, `blob:` and `https:`, since a page may link images and media on the web. `connect-src` allows IPC (`ipc:` and `http://ipc.localhost`), `kioku-file:` and `https:`, which Copy image fetches.
- **Frames only of other origins.** `frame-src kioku-file: https: http://127.0.0.1:*`, never `'self'`, so no frame can load the window's own origin. That makes `allow-scripts allow-same-origin` in an embed's sandbox safe: the pair lets a frame lift its sandbox only when it is same-origin with the window. Embeds keep scripts and their own storage, and have no `allow-top-navigation`.
- **Nothing else.** `object-src 'none'`, `base-uri 'self'`, `form-action 'none'` and `frame-ancestors 'none'`, which a header carries.
- **Frames can't call Rust.** Tauri injects its IPC script and the key every call must carry into the main frame only. A call that does reach it from a frame is judged by the frame's own address, and the capability in `capabilities/default.json` lists no remote URLs, so it is refused. Tauri counts any registered scheme as the app's own, `kioku-file:` too, so `kioku-file:` serves only media: an image carries `default-src 'none'`, and players and the PDF viewer run none of a file's scripts.
- **`kioku-file:` serves only the open workspace.** A path is decoded once, must lie under a workspace opened in this run, names a media file, and has no `..`, hidden part or symbolic link below the workspace, see `files::resolve` and `workspace::media`. `kioku-file:` is another origin to the window, so an answer names the window's origin in `Access-Control-Allow-Origin` when the window asked, as Copy image does, and no other.

## Consequences

- A library that evaluates code or compiles WebAssembly fails in the window and in the e2e tests until this decision and the policy change. Shiki's Oniguruma engine is one.
- The built app is checked in a build with the frontend embedded, `cargo build --features tauri/custom-protocol`: the dev policy runs on `http://localhost` and differs in scripts.
- A page's links to images and media on the web load when the page opens; `http:` ones don't load in the built app.
- An embedded page can still show a workspace image whose full path it knows, and learn whether it exists, but can't read it.
- The PDF block frames its file without a sandbox, since a sandbox turns plugins off and WebKit shows a PDF in a frame through one. A PDF linked from the web is another origin, so it can't reach the window or call Rust, but a page served in its place could navigate the window after a click.
