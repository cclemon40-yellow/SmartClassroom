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

// [API: 註冊]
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

// [API: 登入]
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

// [API: 修改個人名稱 - 需驗證密碼]
app.put('/api/users/profile', async (req, res) => {
    const { userId, newDisplayName, currentPassword } = req.body;
    
    db.get(`SELECT password FROM Users WHERE id = ?`, [userId], async (err, user) => {
        if (err || !user) return res.status(404).json({ error: "找不到使用者" });

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) return res.status(401).json({ error: "原密碼錯誤，拒絕修改" });

        db.run(`UPDATE Users SET display_name = ? WHERE id = ?`, [newDisplayName, userId], (err) => {
            if (err) return res.status(500).json({ error: "修改失敗" });
            res.json({ message: "代號修改成功！" });
        });
    });
});

// [API: 修改密碼]
app.put('/api/users/password', async (req, res) => {
    const { userId, currentPassword, newPassword } = req.body;

    if (!userId || !currentPassword || !newPassword) {
        return res.status(400).json({ error: "請填寫完整資訊" });
    }

    db.get(`SELECT password FROM Users WHERE id = ?`, [userId], async (err, user) => {
        if (err || !user) return res.status(404).json({ error: "找不到使用者" });

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) return res.status(401).json({ error: "原密碼錯誤，拒絕修改" });

        const hashedNewPassword = await bcrypt.hash(newPassword, 10);
        db.run(`UPDATE Users SET password = ? WHERE id = ?`, [hashedNewPassword, userId], (err) => {
            if (err) return res.status(500).json({ error: "密碼更新失敗" });
            res.json({ message: "密碼已成功變更！請重新登入。" });
        });
    });
});

// ==========================================
// B 區：房間與課堂管理
// ==========================================

// [API: 教師開課]
app.post('/api/rooms/create', (req, res) => {
    const { teacher_id, class_name } = req.body;
    const roomCode = generateRoomCode();
    // 這裡必須用 function(err) 才能拿得到 this.lastID
    db.run(`INSERT INTO Rooms (room_code, class_name, teacher_id, status) VALUES (?, ?, ?, 'active')`, 
    [roomCode, class_name, teacher_id], function(err) {
        if (err) return res.status(500).json({ error: "開課失敗" });
        res.json({ session_id: this.lastID, room_code: roomCode, class_name });
    });
});

// [API: 學生加入]
app.post('/api/rooms/join', (req, res) => {
    const { room_code } = req.body;
    db.get(`SELECT * FROM Rooms WHERE room_code = ? AND status = 'active'`, [room_code], (err, room) => {
        if (err || !room) return res.status(404).json({ error: "代碼無效或課堂已結束" });
        res.json({ session_id: room.session_id, class_name: room.class_name });
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});