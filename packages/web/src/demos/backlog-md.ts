import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-backlog-md', 'RoomFlow Backlog.md demo', import.meta.glob<string>('../../demo/backlog-md/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
