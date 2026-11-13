# `@lab/midimarble`

MidiMarble is a local macOS app for making marble-run music shorts: song notes become pieces on a wall, a real-physics marble plays each note on time, and Blender renders the film. People build by hand or with agents connected over MCP. Read [docs/progress.md](docs/progress.md) first, then [docs/ux.md](docs/ux.md), [docs/words.md](docs/words.md) and [docs/architecture.md](docs/architecture.md).

## Run it

```sh
pnpm install                                   # from the repository root
zsh scripts/splitter/fetch-onnxruntime.sh      # once per checkout, for Split into Parts
pnpm --filter @lab/midimarble start:dev
```

Blender must be installed for Film and exports. [docs/architecture.md](docs/architecture.md), Running and checking, lists the checks and the release build.
