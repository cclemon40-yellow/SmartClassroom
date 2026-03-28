const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = 3000;
const SECRET_KEY = "smart_classroom_key_2026"; // 你的專屬密鑰

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

// --- [API 1: 註冊] ---
app.post('/api/register', (req, res) => {
    const { username, password, display_name, role } = req.body;
    const sql = `INSERT INTO Users (username, password, display_name, role) VALUES (?, ?, ?, ?)`;
    
    db.run(sql, [username, password, display_name, role], function(err) {
        if (err) return res.status(400).json({ error: "帳號已被使用！" });
        res.json({ message: "註冊成功！" });
    });
});

// --- [API 2: 登入] ---
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const sql = `SELECT * FROM Users WHERE username = ? AND password = ?`;

    db.get(sql, [username, password], (err, user) => {
        if (err || !user) return res.status(401).json({ error: "帳號或密碼錯誤" });

        // 登入成功，發放 JWT 通行證
        const token = jwt.sign(
            { id: user.id, role: user.role, name: user.display_name },
            SECRET_KEY,
            { expiresIn: '24h' }
        );
        res.json({ message: "登入成功", token, role: user.role });
    });
});

app.listen(PORT, () => console.log(`🚀 伺服器已啟動: http://localhost:${PORT}`));