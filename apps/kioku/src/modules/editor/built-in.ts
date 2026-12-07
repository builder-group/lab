import { BUILT_IN_BLOCKS } from './blocks';
import { BlockRegistry } from './spec/registry';

/**
 * The registry of the built-in blocks, which an editor reads unless it is given another, as a test's or one with
 * blocks of a workspace's own would be
 */
export const BUILT_IN_REGISTRY = new BlockRegistry(BUILT_IN_BLOCKS);
