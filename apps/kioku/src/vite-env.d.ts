/// <reference types="vite/client" />

interface ImportMetaEnv {
	/** Address of `kioku serve` for the web build, see src/environment/host/bridge.ts */
	readonly VITE_KIOKU_BRIDGE?: string;
	/** `1` in the release build `pnpm bench` times, which keeps `whenIdle`, see src/lib/idle.ts */
	readonly VITE_KIOKU_BENCH?: string;
}

/** Defined by Vite at build time, see vite.config.ts */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
