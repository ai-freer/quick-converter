const { app, BrowserWindow, dialog, ipcMain, Menu, shell, nativeImage, nativeTheme, powerSaveBlocker } = require('electron');
const fs = require('node:fs/promises');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const mediaEngine = require('./core/media.cjs');

let win, source, cover, directory, directoryChosen = false, capabilities = {}, currentJob, lastOutput, importing = false;
let preferences = {};
let previewRequest, coverRequest, frameDirectory;
let filmstripRequest, filmstrip;
let frameStepper, stepRequest;
const readyHardware = mediaEngine.detectHardware().then(value => { capabilities = value; return value; });
const uiFile = path.join(__dirname, '../renderer-dist/index.html');
const wire = (channel, handler) => ipcMain.handle(channel, async (event, ...args) => {
  if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求');
  try { return { ok: true, value: await handler(...args) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
const assertIdle = () => { if (currentJob || importing || coverRequest) throw new Error('请等待当前操作完成'); };
const jobOptions = options => ({ ...options, coverPath: options.useCover && cover ? cover.path : undefined });
const preferencesFile = () => path.join(app.getPath('userData'), 'preferences.json');
async function savePreferences(changes) {
  preferences = { ...preferences, ...changes };
  await fs.writeFile(preferencesFile(), JSON.stringify(preferences));
}
const destination = () => ({ directory, followSource: !directoryChosen });

async function setCover(next) {
  const previous = cover;
  cover = next;
  if (previous?.time !== undefined) await fs.rm(previous.path, { force: true }).catch(() => {});
  return cover;
}

async function importSource(file) {
  assertIdle();
  previewRequest?.abort();
  importing = true;
  try {
    const info = await mediaEngine.probe(file);
    if (!info.video && !info.audio) throw new Error('这个文件不包含可处理的视频或音频');
    filmstripRequest?.abort();
    filmstrip = undefined;
    stepRequest?.abort();
    frameStepper = info.video ? mediaEngine.createFrameStepper(info) : undefined;
    if (cover?.time !== undefined) await setCover(null);
    source = info;
    if (!directoryChosen) directory = path.dirname(file);
    lastOutput = null;
    return { ...info, ...destination(), url: pathToFileURL(file).href };
  } finally { importing = false; }
}

wire('environment', async () => ({ capabilities: await readyHardware, ...destination(), version: app.getVersion(), platform: process.platform, arch: process.arch }));
wire('choose-source', async () => {
  assertIdle();
  const result = await dialog.showOpenDialog(win, { title: '选择视频或音频', properties: ['openFile'], filters: [
    { name: '视频和音频', extensions: ['mp4', 'mov', 'mkv', 'm4v', 'webm', 'avi', 'ts', 'mts', 'mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg'] },
    { name: '所有文件', extensions: ['*'] },
  ] });
  return result.canceled ? null : importSource(result.filePaths[0]);
});
wire('import-file', importSource);
wire('choose-cover', async () => {
  assertIdle();
  const result = await dialog.showOpenDialog(win, { title: '选择片头封面', properties: ['openFile'], filters: [{ name: '封面图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  if (result.canceled) return null;
  const file = result.filePaths[0];
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error('无法读取这张图片，请选择 PNG、JPEG 或 WebP');
  return setCover({ path: file, name: path.basename(file), url: img.resize({ width: 320 }).toDataURL() });
});
wire('preview-frame', async seconds => {
  assertIdle();
  previewRequest?.abort();
  const controller = new AbortController();
  previewRequest = controller;
  try {
    const jpeg = await mediaEngine.captureFrame(source, seconds, { signal: controller.signal });
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } finally {
    if (previewRequest === controller) previewRequest = undefined;
  }
});
wire('step-cover-frame', async (seconds, direction) => {
  assertIdle();
  if (!frameStepper) throw new Error('请先导入视频');
  stepRequest?.abort();
  const controller = new AbortController();
  stepRequest = controller;
  try {
    return await frameStepper(seconds, direction, controller.signal);
  } finally {
    if (stepRequest === controller) stepRequest = undefined;
  }
});
wire('cover-filmstrip', async () => {
  assertIdle();
  if (!source?.video) return [];
  if (filmstrip) return filmstrip;

  filmstripRequest?.abort();
  const controller = new AbortController();
  filmstripRequest = controller;
  try {
    const frames = await mediaEngine.captureFilmstrip(source, controller.signal);
    if (!controller.signal.aborted) filmstrip = frames;
    return frames;
  } finally {
    if (filmstripRequest === controller) filmstripRequest = undefined;
  }
});
wire('choose-frame-cover', async seconds => {
  assertIdle();
  previewRequest?.abort();
  stepRequest?.abort();
  frameDirectory ??= mkdtempSync(path.join(app.getPath('temp'), 'quick-converter-cover-'));
  const file = path.join(frameDirectory, `${randomUUID()}.png`);
  coverRequest = new AbortController();
  try {
    await mediaEngine.captureFrame(source, seconds, { output: file, signal: coverRequest.signal });
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) throw new Error('无法读取选中的视频帧');
    return await setCover({ path: file, time: seconds, name: '视频截帧', url: image.resize({ width: 320 }).toDataURL() });
  } catch (error) {
    await fs.rm(file, { force: true });
    throw error;
  } finally {
    coverRequest = undefined;
  }
});
wire('clear-cover', () => { assertIdle(); return setCover(null); });
wire('choose-directory', async () => {
  assertIdle();
  const result = await dialog.showOpenDialog(win, { title: '选择保存位置', defaultPath: directory, properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled) return null;
  directory = result.filePaths[0];
  directoryChosen = true;
  await savePreferences({ directory });
  return destination();
});
wire('use-source-directory', async () => {
  assertIdle();
  if (!source) throw new Error('请先导入文件');
  directory = path.dirname(source.path);
  directoryChosen = false;
  await savePreferences({ directory: undefined });
  return destination();
});
wire('plan', async options => {
  if (!source) return null;
  const job = mediaEngine.plan(source, jobOptions(options), await readyHardware);
  const { args, ...publicPlan } = job;
  if (job.compareEngines) publicPlan.route = '速度优先 · 导出时比较可用引擎';
  return publicPlan;
});
wire('export', async options => {
  assertIdle();
  if (!source) throw new Error('请先拖入视频');
  previewRequest?.abort();
  filmstripRequest?.abort();
  stepRequest?.abort();
  const controller = new AbortController();
  currentJob = controller;
  lastOutput = null;
  let blocker;
  try {
    const opts = jobOptions(options);
    const job = mediaEngine.plan(source, opts, await readyHardware);
    const base = path.basename(source.path, path.extname(source.path));
    const target = await dialog.showSaveDialog(win, {
      title: '导出到', defaultPath: path.join(directory, `${base}_导出.${job.extension}`),
      filters: [{ name: job.extension.toUpperCase(), extensions: [job.extension] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (target.canceled || !target.filePath || controller.signal.aborted) return null;
    let output = target.filePath;
    if (path.extname(output).toLowerCase() !== `.${job.extension}`) output += `.${job.extension}`;
    // A changed extension may refer to a file the save panel never confirmed.
    if (output !== target.filePath && await mediaEngine.fingerprint(output)) throw new Error('添加扩展名后的目标文件已存在，请选择新文件名');
    const expectedTarget = await mediaEngine.fingerprint(output);
    blocker = powerSaveBlocker.start('prevent-app-suspension');
    const result = await mediaEngine.exportFile({ media: source, options: opts, capabilities, output,
      expectedTarget, signal: controller.signal, onProgress: progress => {
        if (!win?.isDestroyed()) {
          win.webContents.send('progress', progress);
          if (progress.seconds !== undefined) win.setProgressBar(progress.duration ? Math.min(0.99, progress.seconds / progress.duration) : 2);
        }
      },
    });
    lastOutput = result.path;
    return result;
  } finally {
    currentJob = null;
    if (blocker !== undefined) powerSaveBlocker.stop(blocker);
    if (!win?.isDestroyed()) win.setProgressBar(-1);
  }
});
wire('cancel', () => { currentJob?.abort(); });
wire('reveal', () => { if (lastOutput) shell.showItemInFolder(lastOutput); });
wire('reveal-source', () => { if (source?.path) shell.showItemInFolder(source.path); });

function createWindow() {
  win = new BrowserWindow({ width: 1240, height: 860, minWidth: 960, minHeight: 720,
    title: 'Quick Converter', backgroundColor: windowColor(), titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 18 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true }));
  win.on('close', event => {
    if (!currentJob) return;
    event.preventDefault();
    dialog.showMessageBox(win, { type: 'question', message: '转换仍在进行，要取消并关闭吗？', buttons: ['继续转换', '取消并关闭'], defaultId: 0, cancelId: 0 }).then(async ({ response }) => {
      if (response !== 1) return;
      currentJob?.abort();
      const timer = setInterval(() => { if (!currentJob) { clearInterval(timer); win.close(); } }, 100);
    });
  });
  win.loadFile(uiFile);
}

const THEMES = [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']];
const windowColor = () => nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ececef';
function setTheme(theme) {
  nativeTheme.themeSource = theme;
  return savePreferences({ theme }).catch(() => {});
}
function buildMenu() {
  const current = nativeTheme.themeSource;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Quick Converter', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '显示', submenu: [
      { label: '外观', enabled: false },
      ...THEMES.map(([theme, label]) => ({ id: `theme-${theme}`, label, type: 'radio', checked: current === theme, click: () => setTheme(theme) })),
      { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
  ]));
}
nativeTheme.on('updated', () => { if (win && !win.isDestroyed()) win.setBackgroundColor(windowColor()); });

app.whenReady().then(async () => {
  directory = app.getPath('downloads');
  try {
    preferences = JSON.parse(await fs.readFile(preferencesFile(), 'utf8')) || {};
  } catch { /* First launch. */ }
  if (THEMES.some(([theme]) => theme === preferences.theme)) nativeTheme.themeSource = preferences.theme;
  try {
    if (typeof preferences.directory === 'string') { await fs.access(preferences.directory); directory = preferences.directory; directoryChosen = true; }
  } catch { /* A removed output directory. */ }
  buildMenu();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  previewRequest?.abort();
  filmstripRequest?.abort();
  stepRequest?.abort();
  coverRequest?.abort();
  if (frameDirectory) {
    try { rmSync(frameDirectory, { recursive: true, force: true }); } catch { /* System temp cleanup can retry. */ }
  }
});
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
