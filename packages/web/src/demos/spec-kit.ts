import { startDemo } from './start.ts';

// `exhaustive` includes dot folders, such as `.kiro` and `.planning`.
startDemo('demo-spec-kit', 'RoomFlow Spec Kit demo', import.meta.glob<string>('../../demo/spec-kit/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
