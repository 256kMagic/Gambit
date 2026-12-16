const { app } = require('electron');
const childProcess = require('node:child_process');
app.whenReady().then(() => {
  const t = Date.now();
  const child = childProcess.execFile('git', ['-c', 'credential.interactive=never', 'credential', 'fill'], {
    windowsHide: true, timeout: 10000, encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' }
  }, (error, stdout, stderr) => {
    console.log('ms', Date.now() - t, 'error', error && (error.code + ' ' + error.signal + ' ' + error.message.split('\n')[0]));
    console.log('password present:', /^password=.+$/m.test(stdout), 'stderr:', String(stderr).slice(0, 300));
    console.log('env keys:', Object.keys(process.env).filter(k => /^(GIT|GCM|HOME|ELECTRON|NODE)/i.test(k)).join(','));
    app.exit(0);
  });
  child.stdin.end('protocol=https\nhost=github.com\n\n');
});
