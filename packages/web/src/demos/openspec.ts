import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-openspec', 'RoomFlow OpenSpec demo', import.meta.glob<string>('../../demo/openspec/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
