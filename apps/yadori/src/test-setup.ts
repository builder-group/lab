import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initCoreSync } from '@/environment/core';

// Tests run the real core
initCoreSync(readFileSync(fileURLToPath(new URL('./environment/core/wasm/core_bg.wasm', import.meta.url))));
