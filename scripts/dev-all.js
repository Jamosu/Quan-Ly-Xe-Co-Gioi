const { spawn, execFileSync } = require('child_process');
const path = require('path');

const children = ['dev:backend', 'dev:frontend'].map(script => spawn(process.execPath, [process.env.npm_execpath, 'run', script], {
  cwd: path.resolve(__dirname, '..'), stdio: 'inherit', windowsHide: true,
}));
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else child.kill('SIGTERM');
    } catch { /* The owned child may already have exited. */ }
  }
  process.exitCode = code;
}
children.forEach(child => {
  child.once('exit', code => stop(code || 0));
  child.once('error', error => { console.error(error.message); stop(1); });
});
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
