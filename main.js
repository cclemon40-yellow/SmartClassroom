const { app, BrowserWindow, session, shell } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('ignore-gpu-blacklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.userAgentFallback = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

if (process.defaultApp) {
    if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('smartclass', process.execPath, [path.resolve(process.argv[1])]);
    }
} else {
    app.setAsDefaultProtocolClient('smartclass');
}

let mainWindow;
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();

            const url = commandLine.pop();
            if (url && url.startsWith('smartclass://')) {
                const params = url.replace('smartclass://', ''); 
                if (params.startsWith('login')) {
                    const search = params.substring(5);
                    mainWindow.loadURL(`https://smartclassroom-326o.onrender.com/${search}`);
                }
            }
        }
    });

    app.whenReady().then(() => {
        createWindow();
        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        title: "Smart Classroom Focus Tracker",
        autoHideMenuBar: true, 
        webPreferences: {
            nodeIntegration: false,    
            contextIsolation: true,    
            backgroundThrottling: false, 
            webSecurity: false
        }
    });

    session.defaultSession.setPermissionCheckHandler(() => true);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => callback(true));

    // 🚀 關鍵修改：攔截開啟外部瀏覽器時，偷偷加上 source=electron 暗號
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url.includes('google-auth.html')) {
            const finalUrl = url.includes('?') ? `${url}&source=electron` : `${url}?source=electron`;
            shell.openExternal(finalUrl); 
            return { action: 'deny' }; 
        }
        return { action: 'allow' };
    });

    mainWindow.loadURL('https://smartclassroom-326o.onrender.com').catch(() => {
        console.log("連線失敗");
    });
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});