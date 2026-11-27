/// <reference types="vite/client" />

interface ImportMetaEnv {
	/** Address of `kioku serve` for the web build, see src/environment/host/http.ts */
	readonly VITE_KIOKU_BRIDGE?: string;
}
