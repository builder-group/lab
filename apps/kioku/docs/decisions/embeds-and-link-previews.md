# Bookmarks and Embeds Are Fetched Once, and YouTube and Refused PDFs Show Through a Local Server

Date: 2026-12-01
Last reviewed: 2026-12-10
Status: accepted

## Context

People keep web links in their pages as Notion's bookmarks, the card with a title, description and image, and as embeds, a video, a map or a song in the page. A workspace is plain files read offline and by other tools, and opening a page shouldn't contact other sites. Kioku's window is a WKWebView on `tauri://localhost`.

Two constraints shaped this:

- Since mid-2025 YouTube refuses to play in a frame whose page sends no `Referer`, showing "Error 153". WebKit sends none from a `tauri://` page, whatever the frame's `referrerpolicy`. YouTube's terms ask an app to identify itself with a Referer of `https://<bundle id>`, which a frame inside the window can't send. A spike in the native app confirmed this, and that a page on `http://127.0.0.1` framing YouTube plays.
- Tauri's own drag-and-drop handler takes every drag from outside the window, so a file dragged from Finder never reached the page.

## Options Considered

### Fetch a link's preview every time a page opens

Always current, but every open contacts every linked site, and an offline page shows nothing. Not chosen.

### A `:::bookmark` directive holding a link, a description and an image

Reads better on GitHub, but a directive's blocks belong to the editor and stay editable as blocks, where a card is one thing. Not chosen.

### A fence of YAML, ` ```kioku-bookmark `

Holds every field by its name, but a link then is data that GitHub and Obsidian show as a code block nobody can click, in a page whose other links are links. Not chosen.

### The whole window on an http origin

Serving the frontend from a loopback server, as `tauri-plugin-localhost` does, gives every frame a Referer. It moves the window's storage to a port that must never change, opens IPC to a remote origin, and gives up Tauri's asset handler. Too much for one block. Not chosen.

### A Referer added to YouTube's requests

AFFiNE, an Electron app, adds a made-up `Referer` in `onBeforeSendHeaders`. WKWebView can't rewrite a frame's request headers or take over `http`. Not possible here.

## Decision

- **Links, fetched once.** A bookmark is a link alone in its paragraph with `{show=card}` and an embed one with `{show=embed}`, see [links shown as a card or a frame](../../crates/kioku-markdown/SPEC.md#41-links-shown-as-a-card-or-a-frame): the link as pasted, with what its page said when the block was made, its title as the link's text, its description as the link's title, and an image and an icon as attributes. Elsewhere it is the link. Rust fetches the page once, in `link_previews::preview`, when the block is made from a link or its link changes, and on Refresh preview, and keeps the image and icon as files beside the page through `pages::apply`. Opening a page never fetches.
- **An embed keeps the link, not the frame.** The window works out the frame from the link for the sites it knows, YouTube, Vimeo, Loom, Spotify, Google Maps and Figma, and `/embed` frames any `https` page as it is. The paste menu offers Embed only for the sites Kioku knows. Every frame is sandboxed, popups go to the browser, and nothing navigates the window.
- **Embeds load as Notion's do, or on a click.** Every embed, a video included, loads its frame as it comes into view, and a video is the site's own player, which waits for its own play button. Kioku settings › General › Load embeds, a setting of this Mac, can make every embed wait for a click instead, so opening a page contacts no other site; a video then shows its stored poster, and the click plays it at once. An embed that waits, on click, offline or for a site that can't play here, says why and what to do in the same placeholder for every kind.
- **A site that refuses frames says so.** As a frame of any page or a PDF on the web would load, Rust's `link_previews::refuses_frames` asks the site once per address while the window runs and reads its answer's `frame-ancestors`, or without one its `X-Frame-Options`. A site that refuses gets the same placeholder with Open in browser in the frame's place, never a blank frame. The sites Kioku knows are framed as they allow and aren't asked. The question contacts only the site the frame would load anyway, and only on the public internet: an address on this Mac or its network, also one a redirect leads to, is never asked, so a link can't have Kioku reach a device a web page couldn't.
- **A refused PDF shows in the app's viewer.** Notion shows a PDF whose site refuses frames in its own viewer. Kioku's `link_previews::pdf` fetches it once the window asks, keeps it in memory, the last few only, and serves it from the player's server on `127.0.0.1` under a number, which only the app's window may frame, so the window's PDF viewer shows it as it shows a workspace's PDF. The server serves only PDFs the window asked for, never another address, and only what starts as a PDF, up to 48 MB, fetched from the public internet as the frame question asks; anything else keeps the placeholder. A PDF it keeps is served again without a fetch, and one it let go is fetched again off the server's thread, so the player waits for none.
- **YouTube through a local page.** Kioku serves one page on `127.0.0.1`, at a port picked when it starts, from `link_previews::player`. It takes only a checked video id, a start in seconds and whether to play at once, builds YouTube's address in Rust, names the app in `widget_referrer`, and only the app's window may frame it (`frame-ancestors`). When it isn't running, a YouTube embed says the video plays in the browser and offers Open in browser.
- **An embed's tools sit where an image's do.** Its hover toolbar is in the frame's top-right corner on its plate, as every media block's and Notion's embed's, over the site's own title strip, which it covers only while the pointer is over the frame. It sat under the frame at the caption's line first, to keep the site's title in view; one place for every media block's tools reads more consistent than that, and a caption needs no room kept beside it.
- **Files from Finder reach the page.** The window turns Tauri's drag-and-drop handler off, so a drop from Finder is the web's drop with the files' bytes, as in the browser build. Added files go to Rust as the request's raw body, `add_file_bytes`, so a large file isn't a list of numbers in JSON.

## Consequences

- A preview can go stale; Refresh preview fetches it again. A replaced preview's old image stays in the page's folder until someone deletes it.
- Previews' images are in the repository: about 30 KB for a YouTube thumbnail, at most 1 MB for any other, which is skipped when larger. Kioku has no image library to make them smaller.
- YouTube sees `http://127.0.0.1:<port>/` as the Referer, not the `https://<bundle id>` its terms ask of apps. It plays today; if YouTube refuses it, its player shows YouTube's error, and the toolbar's Open in browser plays it there. Its developer policies don't allow a nested frame used to hide where a player is shown; this one exists to send a Referer and names the app.
- The port changes at every start, so YouTube's remembered volume and captions don't carry over. A fixed port is one any process could take first.
- Embeds must be checked in a build with the frontend embedded, `cargo build --features tauri/custom-protocol`: `tauri dev` runs on http, where YouTube plays without the local page, and so do the e2e tests.
- Any local process can fetch the player page and the PDFs the window asked for, by guessing their numbers. It serves no files, workspace data or commands, answers only by its own address, builds its one frame from a checked id, and a PDF it serves is one Rust fetched without cookies, which anyone could fetch from its site.
