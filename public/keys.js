const mac = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
export const primaryKey = mac ? '⌘' : 'Ctrl';
export const altKey = mac ? '⌥' : 'Alt';
