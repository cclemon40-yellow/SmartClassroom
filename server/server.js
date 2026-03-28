const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

db.serialize(() => {
    db.run("PRAGMA foreign_keys = ON");
    // 建立 Users 表
    db.run(`CREATE TABLE IF NOT EXISTS Users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    // 建立 Rooms 表
    db.run(`CREATE TABLE IF NOT EXISTS Rooms (
        session_id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT UNIQUE,
        class_name TEXT NOT NULL,
        teacher_id INTEGER NOT NULL,
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (teacher_id) REFERENCES Users(id)
    )`);
    // 建立 Focus_Logs 表
    db.run(`CREATE TABLE IF NOT EXISTS Focus_Logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        score INTEGER,
        status TEXT NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES Rooms(session_id),
        FOREIGN KEY (user_id) REFERENCES Users(id)
    )`);
    console.log("✅ [Task 1 Success] 資料庫與三張核心資料表已建置完成！");
});