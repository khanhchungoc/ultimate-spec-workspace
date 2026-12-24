import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-ai-dlc', 'RoomFlow AI-DLC demo', import.meta.glob<string>('../../demo/ai-dlc/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
