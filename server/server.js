const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

const app = express();
const PORT = 3000;
const SECRET_KEY = "smart_classroom_key_2026";

// 中間件設定
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// 連接資料庫
const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

// 輔助函式：生成隨機 6 碼
function generateRoomCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ==========================================
// A 區：帳號與安全管理
// ==========================================

app.post('/api/register', async (req, res) => {
    const { username, password, display_name, role } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        db.run(`INSERT INTO Users (username, password, display_name, role) VALUES (?, ?, ?, ?)`, 
        [username, hashedPassword, display_name, role], (err) => {
            if (err) return res.status(400).json({ error: "帳號已被使用！" });
            res.json({ message: "註冊成功！" });
        });
    } catch (e) { res.status(500).json({ error: "伺服器錯誤" }); }
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get(`SELECT * FROM Users WHERE username = ?`, [username], async (err, user) => {
        if (err || !user) return res.status(401).json({ error: "帳號不存在" });
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(401).json({ error: "密碼錯誤" });
        const token = jwt.sign({ id: user.id, role: user.role }, SECRET_KEY, { expiresIn: '24h' });
        res.json({ token, role: user.role, display_name: user.display_name, user_id: user.id });
    });
});

app.put('/api/users/profile', async (req, res) => {
    // 🚀 接收所有可能的參數 (相容 id 與 userId)
    const { id, userId, display_name, new_password, current_password } = req.body;
    
    const targetId = id || userId;

    if (!targetId) return res.status(400).json({ error: "缺少使用者 ID" });
    if (!current_password) return res.status(400).json({ error: "必須輸入目前密碼以驗證身分" });

    // 1. 先從資料庫抓出該使用者，確認舊密碼
    db.get(`SELECT * FROM Users WHERE id = ?`, [targetId], async (err, user) => {
        if (err || !user) return res.status(404).json({ error: "找不到使用者" });
        
        // 驗證目前密碼是否正確
        const isMatch = await bcrypt.compare(current_password, user.password);
        if (!isMatch) return res.status(401).json({ error: "目前密碼輸入錯誤，驗證失敗" });
        
        // 2. 智慧判斷要更新哪些欄位
        let updates = [];
        let params = [];

        // 如果有傳新名字
        if (display_name) {
            updates.push("display_name = ?");
            params.push(display_name);
        }

        // 🚀 關鍵修復：如果有傳新密碼，一定要先 Hash 加密再存！
        if (new_password) {
            const hashedPwd = await bcrypt.hash(new_password, 10);
            updates.push("password = ?");
            params.push(hashedPwd);
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: "沒有提供要修改的內容" });
        }

        // 組裝 SQL
        const sql = `UPDATE Users SET ${updates.join(", ")} WHERE id = ?`;
        params.push(targetId);

        db.run(sql, params, function(err) {
            if (err) {
                console.error("SQL Error:", err);
                return res.status(500).json({ error: "資料庫寫入失敗" });
            }
            res.json({ message: "資料修改成功！請記住您的新密碼。" });
        });
    });
});

app.put('/api/users/password', async (req, res) => {
    const { id, userId, current_password, currentPassword, new_password, newPassword } = req.body;
    
    const targetId = id || userId;
    const targetOldPwd = current_password || currentPassword;
    const targetNewPwd = new_password || newPassword;

    db.get(`SELECT password FROM Users WHERE id = ?`, [targetId], async (err, user) => {
        if (err || !user) return res.status(404).json({ error: "找不到使用者" });
        
        const isMatch = await bcrypt.compare(targetOldPwd, user.password);
        if (!isMatch) return res.status(401).json({ error: "目前密碼錯誤" });
        
        const hashedNewPassword = await bcrypt.hash(targetNewPwd, 10);
        db.run(`UPDATE Users SET password = ? WHERE id = ?`, [hashedNewPassword, targetId], (err) => {
            if (err) return res.status(500).json({ error: "密碼更新失敗" });
            res.json({ message: "密碼更新成功！" });
        });
    });
});

// ==========================================
// B 區：房間與課堂管理
// ==========================================

app.post('/api/rooms/create', (req, res) => {
    const { teacher_id, class_name } = req.body;
    const roomCode = generateRoomCode();
    db.run(`INSERT INTO Rooms (room_code, class_name, teacher_id, status) VALUES (?, ?, ?, 'active')`, 
    [roomCode, class_name, teacher_id], function(err) {
        if (err) return res.status(500).json({ error: "開課失敗" });
        res.json({ session_id: this.lastID, room_code: roomCode, class_name });
    });
});

app.post('/api/rooms/join', (req, res) => {
    const { room_code } = req.body;
    db.get(`SELECT * FROM Rooms WHERE room_code = ? AND status = 'active'`, [room_code], (err, room) => {
        if (err || !room) return res.status(404).json({ error: "代碼無效" });
        res.json({ session_id: room.session_id, class_name: room.class_name });
    });
});

app.post('/api/rooms/end', (req, res) => {
    const { session_id } = req.body;
    const sql = `UPDATE Rooms SET status = 'ended', room_code = NULL WHERE session_id = ?`;
    db.run(sql, [session_id], function(err) {
        if (err) return res.status(500).json({ error: "結課失敗" });
        res.json({ message: "代碼已回收" });
    });
});

// 🚀 老師切換課程暫停/恢復
app.post('/api/rooms/toggle_pause', (req, res) => {
    const { session_id, status } = req.body;
    db.run(`UPDATE Rooms SET status = ? WHERE session_id = ?`, [status, session_id], function(err) {
        if (err) return res.status(500).json({ error: "狀態切換失敗" });
        res.json({ message: "狀態已更新" });
    });
});

// [Task 6-1: 取得教師歷史課程清單]
app.get('/api/history/rooms', (req, res) => {
    // 假設你在前端發送請求時，有把 teacher_id 放在 headers 或用 token 解析 (這裡示範用 headers 傳)
    const teacherId = req.headers['x-teacher-id']; 
    if (!teacherId) return res.status(400).json({ error: "缺少教師 ID" });

    // 撈取該老師建立的房間，按照建立時間倒序排列
    db.all(`SELECT * FROM Rooms WHERE teacher_id = ? ORDER BY created_at DESC`, [teacherId], (err, rooms) => {
        if (err) return res.status(500).json({ error: "讀取歷史課程失敗" });
        res.json(rooms);
    });
});

// [Task 6-2: 生成特定課程的學生成績報表]
app.get('/api/reports/:session_id', (req, res) => {
    const sessionId = req.params.session_id;

    // 🚀 SQL 黑魔法：計算每個學生的平均分數，並找出最後一次的狀態當作「最終狀態」
    const sql = `
        SELECT 
            u.display_name,
            ROUND(AVG(f.score), 1) as avg_score,
            (SELECT status FROM Focus_Logs WHERE session_id = f.session_id AND user_id = f.user_id ORDER BY id DESC LIMIT 1) as final_status
        FROM Focus_Logs f
        JOIN Users u ON f.user_id = u.id
        WHERE f.session_id = ? 
          AND f.score IS NOT NULL  -- 不把暫離或離開的 null 算進平均分數裡
        GROUP BY f.user_id
        ORDER BY avg_score DESC
    `;

    db.all(sql, [sessionId], (err, rows) => {
        if (err) return res.status(500).json({ error: "生成報表失敗" });
        res.json(rows);
    });
});

// ==========================================
// C 區：數據傳輸與戰情室 (核心 Bug 修正區)
// ==========================================

// [C-1: 學生傳送紀錄]
app.post('/api/logs', (req, res) => {
    const { session_id, user_id, score, status } = req.body;
    db.get(`SELECT status FROM Rooms WHERE session_id = ?`, [session_id], (err, room) => {
        if (err || !room) return res.status(404).json({ error: "找不到房間" });
        if (room.status === 'ended') return res.status(403).json({ error: "ROOM_CLOSED" });

        const sql = `INSERT INTO Focus_Logs (session_id, user_id, score, status) VALUES (?, ?, ?, ?)`;
        db.run(sql, [session_id, user_id, score, status], function(err) {
            if (err) return res.status(500).json({ error: "紀錄失敗" });
            res.json({ message: "更新成功", room_status: room.status });
        });
    });
});

// [C-2: 教師取得即時數據 - 修正暫離判定]
app.get('/api/logs/:session_id', (req, res) => {
    const sessionId = req.params.session_id;
    const sql = `
        SELECT 
            u.display_name, f.score, f.status, f.timestamp,
            CAST(STRFTIME('%s', 'now') - STRFTIME('%s', f.timestamp) AS INTEGER) AS diff_seconds
        FROM Focus_Logs f
        JOIN Users u ON f.user_id = u.id
        WHERE f.id IN (
            SELECT MAX(id) FROM Focus_Logs WHERE session_id = ? GROUP BY user_id
        )
    `;

    db.all(sql, [sessionId], (err, rows) => {
        if (err) return res.status(500).json({ error: "讀取失敗" });

        const processedLogs = rows.map(log => {
            // 【修正關鍵】：若狀態為 On_Break，不執行 15 秒斷線判定
            if (log.diff_seconds > 15 && log.status !== 'Left' && log.status !== 'On_Break') {
                log.status = 'Offline';
                log.score = null;
            }
            return log;
        });
        res.json(processedLogs);
    });
});

// ==========================================
// 系統初始化
// ==========================================

db.run(`UPDATE Rooms SET status = 'ended', room_code = NULL WHERE status = 'active'`, (err) => {
    if (!err) console.log("🧹 系統重啟：已清理幽靈教室");
});

app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});