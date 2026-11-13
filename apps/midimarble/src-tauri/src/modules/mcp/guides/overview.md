# MidiMarble

A song plays; marbles play its notes; you build the track they fall through; then you make the film. You work in the person's open app: every edit shows live in their window as one Undo step named "Agent: …".

## The work, in order

1. **Read.** This guide, then the topic you need: `building-a-track`, `film-look`, `assets`, `words` (the names to use with the person). Then `get_state` with `only` (below). `get_state.agentFolder` is the project's agent folder: read its `AGENTS.md` for the goal and rules and `references/` for the look.
2. **Song.** `run_command('file.importMidi', { path })` adds a MIDI file or a recording; for a recording, `song.splitParts` and `song.giveMarble`. See building-a-track, Songs.
3. **Track.** `run_command('build.track')` builds it all; poll `build.status` every 15 to 30 s. Or shape a stretch with a Pattern, asked first with `dryRun: true`. Read the hit summary in every reply and fix problems before going on. See building-a-track.
4. **Look.** Theme, wall, lights, Decor, titles and camera; less Decor is usually better. See film-look.
5. **Check moments.** `preview_frame(time)` for a still, `preview_clip({ from, to })` for timing; `run_command('play.range', { from, to })` plays it for the person.
6. **Draft, then Final.** `run_command('file.export', { quality: 'draft' })` checks the whole film with its full look. `file.export` starts the film at once and answers with `estimate`: tell the person, and `film.cancelExport` stops it if they'd rather not wait. A Final takes about five times a Draft. Poll `export.status` about every minute. See film-look, Export.

## Tools

- `get_guide(topic)`: these guides.
- `get_state({ only?, marbleId?, from?, to?, offset?, limit? })`: the open project.
- `list_commands(filter?)`: every command `run_command` takes, with `canRun` and, for one with arguments, `needs`; also `skins`, every skin by part with the Pack it comes from.
- `run_command(id, args?)`: any ⌘K command and the agents' own, such as `project.execute`, `build.status` and `export.status`. `args.select` (keys from `get_state`) sets the selection first; a command that opens a panel for the person takes `args.path` or what `list_commands` says it needs.
- `preview_frame(time, quality?)`: one Blender frame as an image, `draft` quick or `blender` larger.
- `preview_clip({ from, to, fps? })`: a stretch as one contact sheet of frames with their times. See film-look, Judging it.
- `add_asset`: a Blender model as a skin or Decor. See assets.

## get_state

All of it is large on a song of hundreds of notes, so name what you need: `get_state({ only: ['problems'] })`.

- `songs` answers as `song` (`song.songs[]`); `layers` holds `titles` and `groups` (Patterns).
- `problems`: the hit summary, problems and tips. `build`: `building` and `lastBuild`. `marbles`, `songs`, `selection`. `film`: theme, wall, lights, image, camera, decor, titles, quality. Any top-level field by name, such as `lastBuild`, `gravity` or `patterns`.
- Only when named: `pieces`, every track piece's `id`, `type`, `place` (free, plays or follows), `x`, `y`, `angle`, a platform's `length`, `marbleId`, `hitId`, `time` and `groupId`, to place words or Decor beside platforms; `decorItems`, every Decor item with its `id`.
- `marbleId`, `from` and `to` (seconds) narrow `hitList` and `pieces` to one marble and a stretch; `offset` and `limit` page each `hitList`, and `hitListPage` says `{ offset, shown, of }`: `get_state({ only: ['marbles'], marbleId, from: 20, to: 30 })`.

## How edits work

- Change the film only through these tools, never by editing `project.json`: the app holds it in memory and saves over your edit. Files you own go in the agent folder: `notes/` for what you decide, `references/`, `scratch/`.
- Each call is one Undo step. A reply gives `changed`, `hits`, `problems` and `errors`; `changed: false` means nothing changed. Every command checks its ids and fields, and a wrong one changes nothing and says why.
- `run_command('edit.undo')` takes back the last Undo step, your whole last call when it was yours, and names it in `undid`; `edit.redo` brings it back (`redid`). Undo the person's own steps only when they ask.
- Only the track changes hits. Skins, themes, Decor, lights and shots never change the physics.
- Commands open their workspace themselves: Track (`view.track`) builds, Film (`view.film`) dresses.

## Projects and files

- `file.importMidi` makes a project when none is open; with one open it adds the song beside its songs, and `{ path, newProject: true }` makes a new project for it.
- `file.open`, `file.new` and `file.close` refuse while there are unsaved changes: `file.save` first, `run_command('file.close', { discard: true })` to drop them, or ask the person.
- A project never saved needs `file.save` with `path`, an absolute path ending in `.marble`. `run_command('file.saveAs', { path })` saves under a new name and the project takes it. `{ type: 'updateProject', patch: { title } }` renames without moving.

## The person is working with you

- **"This", "here" and "these" mean the selection**: read `get_state.selection`. A hit has its `marble`, `time`, `note`, `status`, `dot` and `platform` (`id`, `x`, `y`, `angle`, `length`, or null); a piece has its place, `angle`, `length`, `params` and `hit`. An empty list is the Scene: they mean the whole film, or ask. Each item's `key` works in `args.select`.
- **Stop.** While you work the window shows a Stop button. A reply saying they pressed Stop means stop: what you did stays. Tell them where things stand and wait.
- **Busy.** If a reply says the person is busy, wait a moment and try again; don't undo their edits.
- `run_command('agent.setReferences', { paths, text })` keeps images and words they give you for the look; the window has no panel for them, so tell them what you stored.
