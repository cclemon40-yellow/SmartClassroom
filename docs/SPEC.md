Project: Smart Classroom Focus Tracker (智慧線上教室 - SaaS 企業版桌面應用程式)
1. 系統概述
(Overview) 本系統為前後端分離架構，並透過 Electron.js 封裝為跨平台桌面應用程式 (Desktop App)。為解決現代瀏覽器在切換視窗時的「背景休眠與 GPU 限制」，系統利用 Electron 關閉背景節流 (backgroundThrottling: false)，確保學生在使用 Google Meet 等通訊軟體並將本系統縮小至工具列時，AI 鏡頭與心跳傳輸仍能強制全速運行。
具備完整的「JWT保持登入系統」、「個人代號自訂功能」與「課堂代碼生成與回收機制」。前端介面全面導入 Bootstrap 框架打造現代化響應式 UI，並使用 MediaPipe 執行邊緣運算計算專注度。系統內建完善的例外處理機制（包含 AI 臉部追蹤失效判定、具備超時懲罰與冷卻機制的學生暫離設計、主動離開資源釋放、強制下課連動關閉鏡頭、與後端心跳斷線偵測）。資料庫採用關聯式設計，分數紀錄僅綁定永久 user_id 與 session_id，確保代碼可重複使用、學生隨時改名不影響歷史紀錄，達成商用級的多租戶資料隔離。
2. 專案架構
(File Structure) /SmartClassroom ├── /public │ ├── index.html (入口：註冊/登入、個人資料修改、開課/加入介面) │ ├── teacher.html (教師端：戰情室儀表板與歷史紀錄) │ ├── student.html (學生端：Webcam畫面、狀態顯示、暫離按鈕與離開按鈕) │ ├── app.js (前端邏輯與 MediaPipe AI 演算法) │ └── style.css (自訂樣式微調，主體排版依賴 Bootstrap) ├── /server │ ├── server.js (Node.js/Express 伺服器) │ └── database.sqlite (SQLite 自動生成) ├── main.js (Electron 主進程：負責創建桌面視窗、權限請求與系統底層整合) └── package.json (專案依賴與 Electron 打包設定)
3. 技術堆疊與資料庫結構
(Tech Stack & SQLite Schema) 桌面應用封裝： electron, electron-builder (將 Web 專案打包為 Windows .exe 或 Mac .dmg，並突破背景休眠限制)。 **前端儲存：**使用 localStorage 儲存 JWT Token 達成保持登入。 前端套件： Bootstrap 5 (CDN, 負責 UI 排版), MediaPipe Face Mesh。 後端技術： Node.js, express, sqlite3, cors, jsonwebtoken, bcrypt。
需建立三張關聯式資料表：
1.	Users
o	id (INTEGER PRIMARY KEY AUTOINCREMENT)
o	username (TEXT UNIQUE) - 登入用帳號
o	password (TEXT)
o	display_name (TEXT) - 使用者代號 (介面顯示用，允許修改)
o	role (TEXT: 'teacher' 或 'student')
o	created_at (DATETIME DEFAULT CURRENT_TIMESTAMP)
2.	Rooms (課堂與歷史紀錄表)
o	session_id (INTEGER PRIMARY KEY AUTOINCREMENT)
o	room_code (TEXT) - 供學生加入的 6碼代碼，結束後設為 NULL
o	class_name (TEXT) - 老師自訂的課堂名稱
o	teacher_id (INTEGER) - 綁定 Users表的教師 ID
o	status (TEXT: 'active' 或 'ended')
o	created_at (DATETIME DEFAULT CURRENT_TIMESTAMP)
3.	Focus_Logs (專注度紀錄表)
o	id (INTEGER PRIMARY KEY AUTOINCREMENT)
o	session_id (INTEGER) - 綁定 Rooms表
o	user_id (INTEGER) - 綁定 Users表的學生 ID
o	score (INTEGER) - 專注度分數 (0-100，若為 Absent, On_Break 或 Left 則可為 null)
o	status (TEXT) - 狀態 (Focused, Sleeping, Absent, On_Break, Offline, Left)
o	timestamp (DATETIME DEFAULT CURRENT_TIMESTAMP)
4. 核心 API 規格
(Backend in server.js) 所有 B 與 C 區塊的 API 請求，前端需在 Header 帶入 Authorization: Bearer <token> 進行身分驗證。
A. 帳號、登入與代號管理
•	POST /api/register: 寫入帳密、display_name 與 role。
•	POST /api/login: 驗證成功後，回傳 JWT Token (內含 id, role, display_name)。
•	PUT /api/users/profile: 允許使用者修改密碼或 display_name。
B. 房間生命週期
•	POST /api/rooms/create: 教師傳入 class_name。後端生成隨機 6 碼 room_code 寫入 Rooms 表，回傳 room_code 與 session_id。
•	POST /api/rooms/join: 學生傳入 room_code。查詢 status 為 'active' 的房間，回傳對應的 session_id。
•	POST /api/rooms/end: 教師傳入 session_id。將該房間 status 改為 'ended'，並更新 room_code = NULL (釋放代碼)。
•	GET /api/history: 撈取 Rooms 表中該老師的所有歷史課程清單。
C. 數據傳輸與 SQL JOIN 讀取
•	POST /api/logs: 學生端傳入 { session_id, user_id, score, status } 並 INSERT寫入。若查詢該 session_id 的 status已為 'ended'，則拒絕寫入並回傳 ROOM_CLOSED 錯誤。
•	GET /api/logs/:session_id: 教師端撈取即時數據。後端需使用 JOIN 語法將 user_id 替換為 display_name。需同時實作心跳偵測邏輯，若特定 user_id 超過 15 秒未更新 timestamp，且非處於 On_Break 狀態，回傳狀態標記為 Offline。
•	GET /api/reports/:session_id: 生成特定課程的學生專注度總結報表。
5. 實作任務清單
(Execution Tasks) 請按照以下順序逐步實作：
•	Task 1: 建立基礎專案結構，安裝 express, cors, sqlite3, jsonwebtoken, bcrypt。建立 SQLite 三張表。
•	Task 2: 實作註冊、登入 (JWT 簽發) 與 localStorage 自動登入判斷邏輯。引入 Bootstrap 快速刻出專業的登入/註冊表單卡片。實作「修改代號與密碼」介面。
•	Task 3: 實作 index.html 的「教師開課」與「學生輸入代碼加入」邏輯及對應 API。
•	Task 4: 實作 student.html，引入 MediaPipe 繪製 468 網格。實作 AI計分演算法、「無臉偵測(Absent)」邏輯與「暫離(On_Break)」按鈕（包含 5分鐘超時懲罰與 20 分鐘按鈕冷卻機制），並實作「離開教室(Left)」按鈕與關閉鏡頭邏輯。每 5 秒夾帶 Token 傳送分數至後端，並實作防呆攔截與 sendBeacon 遺言機制。
•	Task 5: 實作 teacher.html，利用 Bootstrap Grid 排版戰情室，每 3 秒 GET 數據更新表格，並具備異常警報(包含斷線 Offline 與早退 Left 提示)。實作心跳偵測與強制下課聯動。
•	Task 6: 實作歷史紀錄列表，並使用 html2pdf.js 匯出包含平均專注度分數的 PDF 報表。
•	Task 7: (桌面化升級) 導入 Electron.js 框架，撰寫 main.js 主進程，設定 webPreferences: { backgroundThrottling: false } 以突破瀏覽器背景休眠限制。最後使用 electron-builder 將專案打包為獨立運作的桌面執行檔 (.exe)。

