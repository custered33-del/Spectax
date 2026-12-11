/**
 * Spectax for Windows: the Spectax web app in its own window.
 *
 * The page knows it's the desktop app from "SpectaxDesktop" in the user agent
 * (no install screen, the big-screen layout). F11 or the full-screen button
 * fills the screen. Links to other sites open in the normal browser.
 */
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');

const HOME = 'https://custered33-del.github.io/Spectax/';

// Videos start with sound, like an app should
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function open() {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#0a0a0a',
    title: 'Spectax',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.removeMenu();
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} SpectaxDesktop/${app.getVersion()}`);

  const inside = (url) => url.startsWith(HOME);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !inside(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (inside(url)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3: cancelled by a newer load
    win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0a0a0a;color:#fff;font-family:Segoe UI,sans-serif;text-align:center">
          <div><h1 style="font-size:26px">Can't reach Spectax</h1><p style="color:#aaa">Check your internet connection.</p>
          <button onclick="location.href='${HOME}'" style="margin-top:12px;font-size:16px;padding:10px 26px;border-radius:999px;border:0;background:#fff;color:#000;font-weight:600;cursor:pointer">Try again</button></div></body>`),
    );
  });
  win.loadURL(HOME);
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
