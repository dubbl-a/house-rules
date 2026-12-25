// Mode bits do not stop root, so a test that needs a file it cannot read, write or run
// takes these options. A cloud session's container runs as root; CI does not, and runs them all.
export const NOT_ROOT = { skip: process.getuid?.() === 0 ? 'running as root: chmod does not block it (CI runs it as another user)' : false };
