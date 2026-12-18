// Side-effect import for tests that build real temp git repos.
// A machine-wide `core.autocrlf=true` (Windows default) rewrites checked-out files to CRLF and makes
// clean files look modified, so pin it off for git processes spawned by these tests and the code they call.
if (!process.env.GIT_CONFIG_COUNT) {
  process.env.GIT_CONFIG_COUNT = '1';
  process.env.GIT_CONFIG_KEY_0 = 'core.autocrlf';
  process.env.GIT_CONFIG_VALUE_0 = 'false';
}
