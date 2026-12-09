import React from 'react';

/**
 * Goes to a setting by its entry's id, such as an embed's Change in Settings going to Load embeds, in the place of the
 * setting's scope, Kioku settings or the workspace's. The shell fills it, see `ShellCx.openSetting`, since a page
 * can't know the window's places.
 */
export const OpenSettingContext = React.createContext<(id: string) => void>(() => {});
