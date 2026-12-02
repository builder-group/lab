/**
 * What the e2e suites share, from one place: the `test` with its fixtures and the window's checks, calls to Rust,
 * the window's parts and the steps through them, workspaces and agents, and page files read back. Each concern
 * lives in its own file under `support/`.
 */
export { expect } from '@playwright/test';
export { toggle } from '../../src/modules/editor/testing/markdown';
export * from './support/actions';
export * from './support/calls';
export * from './support/fixtures';
export * from './support/layout';
export * from './support/locators';
export * from './support/page-files';
export * from './support/png';
export * from './support/workspace';
