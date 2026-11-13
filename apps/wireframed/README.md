# Wireframed

Local-first wiring diagram editor for vans, boats and off-grid systems. Diagrams are stored in the browser's IndexedDB, with no accounts or external services.

```bash
pnpm install
pnpm start:dev   # http://localhost:3000
pnpm test
pnpm typecheck
pnpm engine:build   # compiles engine/ to public/engine, which needs Rust (rust-toolchain.toml)
FULL_SWEEP=1 pnpm test   # every brand, voltage, chemistry and standard, which takes several minutes
```

What the engine gets wrong today is in [docs/known-issues.md](docs/known-issues.md).
