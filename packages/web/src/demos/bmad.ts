import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-bmad', 'RoomFlow BMAD demo', import.meta.glob<string>('../../demo/bmad/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
