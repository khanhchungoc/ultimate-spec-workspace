import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-superpowers', 'RoomFlow Superpowers demo', import.meta.glob<string>('../../demo/superpowers/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
