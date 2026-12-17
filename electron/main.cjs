const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.setName('TaxVault Pro');
app.setAppUserModelId('com.taxvaultpro.desktop');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow = null;
  let apiServer = null;
  let isQuitting = false;
  let appOrigin = '';
  let dataDirectory = '';

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  function configureLocalData() {
    const portableDirectory = process.env.PORTABLE_EXECUTABLE_DIR;
    dataDirectory = portableDirectory
      ? path.join(portableDirectory, 'TaxVault Pro Data')
      : app.getPath('userData');
    fs.mkdirSync(dataDirectory, { recursive: true });

    const databasePath = path.join(dataDirectory, 'vat_database.db');
    if (!fs.existsSync(databasePath)) {
      const legacyDirectories = [
        portableDirectory,
        path.dirname(process.execPath),
        process.cwd(),
      ].filter(Boolean);
      const legacyDatabase = [...new Set(legacyDirectories)]
        .map((directory) => path.join(directory, 'vat_database.db'))
        .find((candidate) => candidate !== databasePath && fs.existsSync(candidate) && fs.statSync(candidate).size > 0);

      if (legacyDatabase) fs.copyFileSync(legacyDatabase, databasePath);
    }

    process.env.VAT_DATABASE_PATH = databasePath;
    process.env.TAXVAULT_STATIC_DIR = path.join(app.getAppPath(), 'dist');
    process.env.TAXVAULT_DESKTOP = '1';
    process.env.NODE_ENV = 'production';
    process.env.HOST = '127.0.0.1';
    process.env.PORT = '0';
  }

  function installApplicationMenu() {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: 'Tệp',
        submenu: [
          {
            label: 'Mở thư mục dữ liệu',
            click: () => shell.openPath(dataDirectory),
          },
          { type: 'separator' },
          { role: 'quit', label: 'Thoát TaxVault Pro' },
        ],
      },
      { label: 'Chỉnh sửa', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'Cửa sổ', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    ]));
  }

  async function createMainWindow() {
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 1050,
      minHeight: 720,
      show: false,
      icon: path.join(process.resourcesPath, 'taxvault-pro.ico'),
      title: 'TaxVault Pro — Quản lý kho VAT',
      backgroundColor: '#f8fafc',
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      try {
        if (new URL(url).protocol === 'https:') shell.openExternal(url);
      } catch {
        // Reject invalid or non-HTTPS external navigation.
      }
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (url !== appOrigin && !url.startsWith(`${appOrigin}/`)) event.preventDefault();
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    mainWindow.on('closed', () => { mainWindow = null; });
    await mainWindow.loadURL(appOrigin);
  }

  app.whenReady().then(async () => {
    try {
      configureLocalData();
      installApplicationMenu();
      const serverBundle = path.join(app.getAppPath(), 'dist', 'server.cjs');
      const { startServer } = require(serverBundle);
      apiServer = await startServer();
      const address = apiServer.address();
      if (!address || typeof address === 'string') throw new Error('Không lấy được cổng máy chủ nội bộ.');
      appOrigin = `http://127.0.0.1:${address.port}`;
      await createMainWindow();
    } catch (error) {
      dialog.showErrorBox('TaxVault Pro không khởi động được', error instanceof Error ? error.message : String(error));
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && apiServer) createMainWindow();
  });

  app.on('before-quit', (event) => {
    if (!apiServer || isQuitting) return;
    event.preventDefault();
    isQuitting = true;
    apiServer.close(() => app.quit());
  });
}
