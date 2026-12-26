// Ends a test browser together with its helper processes. proc.kill() alone ends only the main process on Windows; the GPU and page
// processes could stay behind and held up to 3 GB of memory each.
const { execFileSync } = require('child_process');
module.exports = function killTree(proc) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', timeout: 8000 }); } catch { /* already gone */ }
  try { proc.kill(); } catch { /* already gone */ }
};
