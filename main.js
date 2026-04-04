const { app, BrowserWindow, session } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('ignore-gpu-blacklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

function createWindow() {
    // 建立瀏覽器視窗
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: false,    // 🚀 改成 false (這是關鍵！)
            contextIsolation: true,    // 🚀 改成 true
            backgroundThrottling: false,
            webSecurity: false
        }
    });

    // 🚀 自動處理攝影機與媒體權限 (解決部分 Windows 系統卡權限問題)
    session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
        if (permission === 'media' || permission === 'mediaMainFrameOnly') return true;
        return true;
    });

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        if (permission === 'media') return callback(true);
        callback(true);
    });

    // 讀取進入點檔案
    win.loadFile(path.join(__dirname, 'public/index.html'));

    // 開發階段建議開啟：自動打開開發者工具，方便看有沒有報錯
    // win.webContents.openDevTools();

    // 移除預設選單列 (視需求開啟)
    // win.setMenu(null); 
}

// 當 Electron 準備好時執行
app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
        // 在 macOS 上，當點擊圖示且沒有視窗時重開一個
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

// 當所有視窗關閉時退出程式 (除了 Mac 系統外)
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});