import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-kiro', 'RoomFlow Kiro demo', import.meta.glob<string>('../../demo/kiro/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
