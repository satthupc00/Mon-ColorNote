// M TriNote — tiến trình chính của Electron (PC)
const { app, BrowserWindow, ipcMain, safeStorage, shell, screen, clipboard } = require('electron');
// Giữ thư mục dữ liệu từ trước khi đổi tên app, để không mất cài đặt và dữ liệu cũ (KEEP-OLD)
app.setPath('userData', require('path').join(app.getPath('appData'), 'Mon TriNote')); // KEEP-OLD
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { autoUpdater } = require('electron-updater');

const userDir = app.getPath('userData');
const winStateFile = path.join(userDir, 'window.json');
const keyFile = path.join(userDir, 'vault.key');
let win;
// màu thanh điều khiển cửa sổ (thu nhỏ / phóng to / đóng) theo theme của app
const BAR = { dark: { color: '#1B1D23', symbolColor: '#ECEDF1' }, light: { color: '#F3F5F9', symbolColor: '#2A2D35' } };
const themeFile = path.join(userDir, 'theme.txt');
const savedTheme = () => { try { return fs.readFileSync(themeFile, 'utf8') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } };

function loadWinState() {
  try {
    const s = JSON.parse(fs.readFileSync(winStateFile, 'utf8'));
    const area = screen.getDisplayMatching(s).workArea;
    if (s.x >= area.x - 50 && s.y >= area.y - 50) return s;
    return { width: s.width, height: s.height, maximized: s.maximized };
  } catch { return { width: 1180, height: 760 }; }
}

function createWindow() {
  const st = loadWinState();
  win = new BrowserWindow({
    ...st, minWidth: 420, minHeight: 560,
    title: 'M TriNote', backgroundColor: BAR[savedTheme()].color, autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { ...BAR[savedTheme()], height: 58 },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  if (st.maximized) win.maximize();
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  const save = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getNormalBounds();
    try { fs.writeFileSync(winStateFile, JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch {}
  };
  win.on('close', save);
}

// ---------- Windows Hello (vân tay / khuôn mặt) qua PowerShell ----------
function windowsHello(reason) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve('UNAVAILABLE');
    const script = path.join(__dirname, 'hello.ps1').replace('app.asar', 'app.asar.unpacked');
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, reason || 'M TriNote'],
      { windowsHide: true, timeout: 120000 }, (err, out) => {
        if (err) return resolve('ERROR');
        resolve(String(out).trim().split(/\r?\n/).pop());
      });
    // đưa hộp thoại Windows Hello lên trên cửa sổ app
    setTimeout(() => { try { win.blur(); } catch {} }, 400);
  });
}
ipcMain.handle('bio:available', async () => (await windowsHello('check')) !== 'UNAVAILABLE' ? true : false);
ipcMain.handle('bio:verify', async (_e, reason) => (await windowsHello(reason)) === 'Verified');

// ---------- Khóa két (master key) cất bằng safeStorage của Windows ----------
ipcMain.handle('key:save', (_e, b64) => {
  if (!safeStorage.isEncryptionAvailable()) return false;
  fs.writeFileSync(keyFile, safeStorage.encryptString(b64)); return true;
});
ipcMain.handle('key:load', () => {
  try { return safeStorage.decryptString(fs.readFileSync(keyFile)); } catch { return null; }
});
ipcMain.handle('key:clear', () => { try { fs.unlinkSync(keyFile); } catch {} return true; });

// ---------- Tự cập nhật từ GitHub Releases ----------
autoUpdater.autoDownload = false;
const send = (ev, data) => { if (win && !win.isDestroyed()) win.webContents.send('upd', { ev, ...data }); };
autoUpdater.on('update-available', i => send('available', { version: i.version }));
autoUpdater.on('update-not-available', () => send('latest'));
autoUpdater.on('download-progress', p => send('progress', { percent: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', i => send('downloaded', { version: i && i.version }));
autoUpdater.on('error', e => send('error', { message: String(e && e.message || e) }));
ipcMain.handle('upd:check', async () => {
  if (!app.isPackaged) { send('latest'); return; }
  try { await autoUpdater.checkForUpdates(); } catch (e) { send('error', { message: String(e.message || e) }); }
});
ipcMain.handle('upd:download', () => autoUpdater.downloadUpdate());
ipcMain.handle('upd:install', () => autoUpdater.quitAndInstall(true, true));
ipcMain.handle('app:version', () => app.getVersion());
// dán từ Word: hình nằm trong file tạm (file:///...clip_image001.png) — đọc giúp trang web
ipcMain.handle('clip:readImage', (_e, fileUrl) => {
  try {
    const p = require('url').fileURLToPath(fileUrl);
    const ext = path.extname(p).toLowerCase().slice(1);
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[ext];
    if (!mime || fs.statSync(p).size > 25 * 1024 * 1024) return null;
    return `data:${mime};base64,` + fs.readFileSync(p).toString('base64');
  } catch { return null; }
});
// nút "Dán hình": lấy hình đang có trong clipboard (ảnh chụp màn hình, copy từ Photoshop…)
ipcMain.handle('clip:image', () => { const im = clipboard.readImage(); return im.isEmpty() ? null : im.toDataURL(); });
ipcMain.handle('app:theme', (_e, t) => {
  const b = BAR[t] || BAR.dark;
  try { fs.writeFileSync(themeFile, t); } catch {}
  if (win && !win.isDestroyed()) { win.setBackgroundColor(b.color); try { win.setTitleBarOverlay({ ...b, height: 58 }); } catch {} }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

// Mất shortcut trong Start Menu thì tạo lại khi mở app, để gõ tên trong Start là tìm ra.
// (Bộ cài không tạo lại shortcut khi cập nhật.) Chỉ chạy với bản đã cài, bỏ qua bản DEV / portable.
require('electron').app.whenReady().then(() => {
  const { app, shell } = require('electron'), fs = require('fs'), path = require('path');
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const dir = path.dirname(process.execPath), name = 'M TriNote.lnk';
    if (!fs.readdirSync(dir).some(f => /^uninstall .*\.exe$/i.test(f))) return;
    const menus = [app.getPath('appData'), process.env.ProgramData || 'C:\\ProgramData']
      .map(d => path.join(d, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    const has = (d, deep) => {
      try { return fs.readdirSync(d, { withFileTypes: true }).some(e => e.isDirectory() ? deep && has(path.join(d, e.name), false) : e.name.toLowerCase() === name.toLowerCase()); } catch { return false; }
    };
    if (menus.some(d => has(d, true))) return;
    fs.mkdirSync(menus[0], { recursive: true });
    shell.writeShortcutLink(path.join(menus[0], name), 'create', { target: process.execPath, cwd: dir, appUserModelId: 'com.mondiro.trinote' });
  } catch (e) { console.error('start menu shortcut:', e); }
});
