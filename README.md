# Lab

Experimental applications and product prototypes maintained by builder.group.

| App                                                 | Stack                                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Dérive](apps/derive/README.md)                     | Native iOS app that sends you out to explore, starting with a colour hunt    |
| [Kairos](apps/kairos/README.md)                     | Expo and React Native interval timer for iPhone                              |
| [Kioku](apps/kioku/README.md)                       | Tauri prototype of a local-first, git-backed notes app with agent review     |
| [LearnLinesFaster](apps/learnlinesfaster/README.md) | React Router web app with Vercel deployment                                  |
| [MidiMarble](apps/midimarble/README.md)             | Tauri, React, Rust and Blender desktop app for marble-run music shorts       |
| [SelfieMirror](apps/selfiemirror/ios/README.md)     | Native iOS app that aligns handheld mirror photos into a video, on device    |
| [Wireframed](apps/wireframed/README.md)             | Local-first web app for wiring diagrams of vans, boats and off-grid systems  |
| [Yadori](apps/yadori/README.md)                     | Tauri, React, and Rust desktop app for designing a van's wiring and plumbing |

### Archived

Retired apps live in git tags, not in the tree. Browse one on GitHub through its link, or open it locally with `git worktree add <folder> archive/<name>`.

| App                                                                                                                | What it was                                                 |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| [GazeGames](https://github.com/builder-group/lab/tree/archive/gazegames/apps/_archive/gazegames)                   | React Router web app                                        |
| [Isshin](https://github.com/builder-group/lab/tree/archive/isshin/apps/_archive/isshin)                            | Tauri and React Router desktop app with SQLite              |
| [Kairos on Expo 54](https://github.com/builder-group/lab/tree/archive/kairos_expo-54/apps/_archive/kairos_expo-54) | Kairos before its current version                           |
| [MidiMarble v2](https://github.com/builder-group/lab/tree/archive/midimarble-v2/apps/_archive/midimarble-v2)       | First browser MidiMarble: TanStack Start, Three.js, Rapier  |
| [MidiMarble v3](https://github.com/builder-group/lab/tree/archive/midimarble-v3/apps/_archive/midimarble-v3)       | Browser studio for marble-run films with General MIDI audio |
| [NoDox](https://github.com/builder-group/lab/tree/archive/nodox/apps/_archive/nodox)                               | Native macOS virtual camera prototype, discontinued         |
| [Tabby Tap](https://github.com/builder-group/lab/tree/archive/tabbytap/apps/_archive/tabbytap)                     | Native macOS keyboard companion, a friend of Bongo Cat      |
| [Yadori v1](https://github.com/builder-group/lab/tree/archive/yadori-v1/apps/_archive/yadori-v1)                   | First Yadori: local macOS planner for portable-home builds  |

## Development

See [package.json](package.json) for supported Node.js versions. Corepack selects the declared pnpm version.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Run an app with `pnpm --filter <app-name> start:dev`. See its README for platform-specific setup.
