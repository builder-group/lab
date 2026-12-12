import React from 'react';
import { useIsReadOnly } from '../workspace';

// Whether the place a view shows in is locked, such as a locked page holding a view block
const LockedContext = React.createContext(false);

/** Marks a view and everything it draws as locked, such as a view block in a locked page, see `useIsViewReadOnly` */
export const ViewLocked = LockedContext;

/**
 * Whether a database's view, its rows and its cells can't change here: the workspace is read-only (`useIsReadOnly`),
 * or the view shows in a locked page (`ViewLocked`). The one answer every part of a view asks.
 */
export function useIsViewReadOnly(): boolean {
	const isLocked = React.use(LockedContext);
	return useIsReadOnly() || isLocked;
}
