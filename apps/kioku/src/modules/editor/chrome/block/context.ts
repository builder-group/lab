import type { BlockRegistry } from '../../spec/registry';
import type { TBlockChromeEnv, TBlockChromeHost } from '../chrome-host';
import type { TAttached } from './attached';
import type { BlockHistory } from './BlockHistory';
import type { BlockSelection } from './BlockSelection';

/**
 * What the block chrome's parts share, which `BlockChromeCx` makes once: the editor and its frame as they come and go,
 * the blocks' specs, the blocks selected, the steps of the editor's history that change other pages too, and the
 * page and app around the editor. Each part takes it and what is
 * its own besides, such as the parts it hands work to.
 */
export interface TBlockContext {
	readonly attached: TAttached;
	readonly registry: BlockRegistry;
	readonly selection: BlockSelection;
	readonly history: BlockHistory;
	readonly host: TBlockChromeHost;
	readonly env: TBlockChromeEnv;
}
