/// <reference types="vite/client" />

interface ImportMetaEnv {
	/** Address of `kioku serve` for the web build, see src/environment/host/bridge.ts */
	readonly VITE_KIOKU_BRIDGE?: string;
}

/** Defined by Vite at build time, see vite.config.ts */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
