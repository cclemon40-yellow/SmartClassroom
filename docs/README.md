📂 Step 0: 建立專案資料夾結構 (環境地基) 在 VS Code 裡面開一個空資料夾，建立以下基本結構，讓前後端分離：
•	📁 SmartClassroom/
o	📁 public/ (放前端網頁的東西)
	📄 index.html (入口網站：登入/註冊、自動登入跳轉、修改代號介面)
	📄 student.html (學生端：上課與 AI 抓臉畫面)
	📄 teacher.html (教師端：戰情室儀表板與歷史紀錄)
	📄 app.js (前端共用邏輯與 AI 引擎)
	📄 style.css (輔助排版，主外觀由 Bootstrap CDN 負責)
o	📁 server/ (放後端跟資料庫的東西)
	📄 server.js (Node.js 伺服器主程式)
	📄 database.sqlite (之後自動生成的資料庫)
🟢 Step 1: 架設資料庫與三張核心資料表 (後端地基) 目標：建立能處理多對多、代碼回收與使用者代號的資料庫結構。
•	在 server.js 引入 SQLite，並建立以下三張表：
o	Users：存帳密、身分 (teacher/student) 以及 使用者代號 (display_name)、建立時間。
o	Rooms：存永久流水號 (session_id)、臨時加入碼 (room_code)、課堂名稱 (class_name)、狀態 (status)、開課教師 (teacher_id)。
o	Focus_Logs：存分數，並與 session_id 以及 學生 (user_id) 綁定（絕對不存真實名字）。
🟡 Step 2: 實作註冊登入、JWT驗證與房間生命週期 (前後端串接) 目標：完善帳號系統，老師能開課拿代碼，學生能輸代碼進教室。
•	後端 API： 寫出 /api/register (註冊)、/api/login (發放 JWT Token)、/api/users/profile (修改代號)、/api/rooms/create、/api/rooms/join。
•	前端介面 (index.html)：
o	套用 Bootstrap： 使用 Bootstrap 的 Card 與 Form 元件打造高質感登入介面。
o	保持登入： 網頁載入時檢查 localStorage 是否有 Token，若有則直接跳轉，免重新登入。
o	老師輸入「三甲_Python程式設計」按下開課，畫面上跳出「請學生輸入加入碼：ABC-123」。
o	學生輸入「ABC-123」，驗證成功後跳轉到 student.html，並在背景記錄這堂課的 session_id。
🟠 Step 3: 召喚攝影機與 AI 網格計分 (前端 AI 運算) 目標：學生進入教室後，啟動邊緣運算計算專注度，並處理例外狀況。
•	啟動鏡頭與模型 (app.js)： 引入 MediaPipe，開啟 Webcam 並將 468 個特徵點畫在 <canvas> 上。
•	撰寫數學公式： 實作 calculate_EAR() (打瞌睡) 與 calculate_MAR() (打哈欠)。
•	防呆機制 A (AI 判定無人)： 若 MediaPipe 連續 5 秒未偵測到臉部，自動將狀態設為 Absent (離開座位)，分數記 0 分。
•	防呆機制 B (學生暫離按鈕與防弊雙鎖)： 在 student.html 實作「暫離/上廁所」按鈕。點擊後暫停 AI 運算，發送 On_Break 狀態 (分數 null)。前端啟動雙重計時器：(1) 上限 5 分鐘，超時未歸自動判定為 Absent (0分)；(2) 點擊回來後，按鈕進入 20 分鐘冷卻時間 (Disabled)，防止惡意連刷。
•	防呆機制 D (主動離開按鈕)： 在 student.html 實作「🚪 離開教室」按鈕。點擊後發送 Left (早退) 狀態給後端，並透過 JS 關閉 Webcam 鏡頭釋放硬體資源，最後跳轉回首頁。
•	防呆機制 E (強制下課接收)： 每 5 秒傳送分數時，若收到後端回傳 ROOM_CLOSED 訊號，前端自動關閉 Webcam 鏡頭、跳出提示並跳轉回首頁，徹底保障隱私。
•	分數發送： 學生端每 5 秒用 fetch() 呼叫 POST /api/logs，把 { session_id, user_id, score, status } 存進資料庫。(需在 Headers 夾帶 JWT Token)
•	🚩 【驗證點】：資料庫裡的 Focus_Logs 開始增加數據，完美綁定在 session_id 與 user_id 之下，且能正確記錄 Absent、On_Break 與 Left 狀態。
🔴 Step 4: 教師端儀表板與數據隔離 (前端視覺化) 目標：老師看到專屬這堂課的學生動態，且畫面上顯示的是學生自訂的代號，並防範學生斷線。
•	後端讀取 API： 實作 GET /api/logs/:session_id。利用 SQL JOIN 語法，把 Focus_Logs 表跟 Users 表合併，回傳帶有學生 display_name 的資料給前端。
•	防呆機制 C (後端心跳偵測)： 在後端撈取資料時，判斷若某學生超過 15 秒未更新紀錄，則將其最後狀態強制標記為 Offline (斷線)。
•	動態圖表 (teacher.html)： 利用 Bootstrap 的網格系統 (Row/Col) 排版版面，引入 Chart.js，每 3 秒去後端撈取分數，畫出帶有學生代號的折線圖。如果有人睡著或斷線，介面亮起紅燈。
🟣 Step 5: 結束課程、代碼回收與歷史報表 (完美收尾) 目標：下課清空代碼，保留歷史紀錄供日後查閱。
•	結束課程按鈕： 老師點擊後，呼叫 POST /api/rooms/end，後端將該房間狀態改為 ended，並將 room_code 設為 NULL，釋放該代碼供未來的課堂使用。
•	產出報表： 使用 html2pdf.js 把畫面的圖表匯出成 PDF。
•	歷史紀錄介面： 在 teacher.html 側邊欄，呼叫 GET /api/history 撈取該老師過去開過的所有課程，點擊即可回顧當時的報表。
 
Users 表 (使用者帳號表)
欄位名稱	資料型態	屬性限制 (Constraints)	說明
id	INTEGER	PRIMARY KEY, AUTOINCREMENT	使用者永久流水號（系統內部認人的唯一標準）。
username	TEXT	UNIQUE, NOT NULL	登入用的帳號（設定 UNIQUE 確保帳號不會重複註冊）。
password	TEXT	NOT NULL	登入密碼（實務上後端會用 bcrypt 加密後再存入）。
display_name	TEXT	NOT NULL	使用者代號/暱稱。畫面上顯示的名字，允許使用者隨時修改。
role	TEXT	NOT NULL	身分識別。只能存 'teacher' 或 'student'。
created_at	DATETIME	DEFAULT CURRENT_TIMESTAMP	帳號建立時間（系統管理備用）。

 
Rooms 表 (課堂房間與歷史紀錄表)
欄位名稱	資料型態	屬性限制 (Constraints)	說明
session_id	INTEGER	PRIMARY KEY, AUTOINCREMENT	永久課堂編號。即使課程結束，歷史紀錄依然靠它綁定。
room_code	TEXT	UNIQUE	臨時加入碼 (如 ABC-123)。注意：這裡不能設定 NOT NULL，因為下課後我們要把它變成 NULL 來釋放代碼。
class_name	TEXT	NOT NULL	老師自訂的課堂名稱（例如：「大三_計算機網路」）。
teacher_id	INTEGER	NOT NULL, FOREIGN KEY	綁定 Users 表的 id。用來記錄這堂課是哪個老師開的。
status	TEXT	DEFAULT 'active'	房間狀態。只能存 'active' (上課中) 或 'ended' (已結束)。
created_at	DATETIME	DEFAULT CURRENT_TIMESTAMP	開課時間（歷史報表顯示用）。

 
Focus_Logs 表 (專注度分數紀錄表)
欄位名稱	資料型態	屬性限制 (Constraints)	說明
id	INTEGER	PRIMARY KEY, AUTOINCREMENT	紀錄的流水號。
session_id	INTEGER	NOT NULL, FOREIGN KEY	綁定 Rooms 表的 session_id。區分這筆分數是哪堂課的。
user_id	INTEGER	NOT NULL, FOREIGN KEY	綁定 Users 表的 id。絕對不存字串名字，這樣學生改 display_name 時，歷史紀錄才對得起來。
score	INTEGER	NOT NULL	專注度分數 (0~100)。
status	TEXT	NOT NULL	學生當下狀態（例如：'Focused', 'Sleeping', 'Yawning'）。
timestamp	DATETIME	DEFAULT CURRENT_TIMESTAMP	紀錄發生的精確時間點，用來畫 Chart.js 的 X 軸。

