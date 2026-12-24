import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-gsd', 'RoomFlow GSD demo', import.meta.glob<string>('../../demo/gsd/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
