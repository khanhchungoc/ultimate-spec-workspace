/** The public demo: the spec browser on the sample files of `demo/workspace`. */
import { startDemo } from './demos/start.ts';

// `exhaustive` includes dot folders, such as `.agent-artifacts`.
startDemo('demo', 'RoomFlow demo', import.meta.glob<string>('../demo/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true }));
