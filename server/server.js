const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

// ☁️ 引入 Firebase Admin SDK
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth'); 
const fs = require('fs');

// 🚀 強制去根目錄讀取 Render 放入的金鑰檔案 (修復崩潰問題)
const keyPath = path.join(process.cwd(), 'firebase-key.json');
const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

// ☁️ 初始化 Firebase 引擎
initializeApp({
    credential: cert(serviceAccount)
});
const db = getFirestore();

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET_KEY = "smart_classroom_key_2026";

// 🌐 允許跨網域請求 (CORS)
app.use(cors({
    origin: ['http://localhost:3000', 'https://smartclassroom-326o.onrender.com'], 
    credentials: true
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

function generateRoomCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ==========================================
// A 區：帳號與安全管理
// ==========================================

app.post('/api/register', async (req, res) => {
    const { username, password, display_name, role } = req.body;
    try {
        const usersRef = db.collection('Users');
        const snapshot = await usersRef.where('username', '==', username).get();
        if (!snapshot.empty) return res.status(400).json({ error: "帳號已被使用！" });

        const hashedPassword = await bcrypt.hash(password, 10);
        await usersRef.add({ 
            username, 
            password: hashedPassword, 
            display_name, 
            role,
            created_at: FieldValue.serverTimestamp() 
        });
        res.json({ message: "註冊成功！" });
    } catch (e) { 
        console.error(e);
        res.status(500).json({ error: "伺服器錯誤" }); 
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const snapshot = await db.collection('Users').where('username', '==', username).get();
        if (snapshot.empty) return res.status(401).json({ error: "帳號不存在" });

        const userDoc = snapshot.docs[0];
        const user = userDoc.data();
        const userId = userDoc.id; 

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(401).json({ error: "密碼錯誤" });

        const token = jwt.sign({ id: userId, role: user.role }, SECRET_KEY, { expiresIn: '24h' });
        res.json({ token, role: user.role, display_name: user.display_name, user_id: userId, id: userId });
    } catch (e) { res.status(500).json({ error: "伺服器連線錯誤" }); }
});

app.post('/api/login/google', async (req, res) => {
    const { idToken, role } = req.body;
    try {
        const decodedToken = await getAuth().verifyIdToken(idToken);
        const { uid, name, email } = decodedToken;

        const userRef = db.collection('Users').doc(uid);
        const userDoc = await userRef.get();

        let userRole = role || 'student'; 

        if (!userDoc.exists) {
            await userRef.set({
                username: email,
                display_name: name || 'Google User',
                role: userRole,
                created_at: FieldValue.serverTimestamp(),
                auth_provider: 'google'
            });
        } else {
            userRole = userDoc.data().role;
        }

        const token = jwt.sign({ id: uid, role: userRole }, SECRET_KEY, { expiresIn: '24h' });
        res.json({ token, role: userRole, display_name: userDoc.exists ? userDoc.data().display_name : (name || 'Google User'), user_id: uid, id: uid });

    } catch (e) {
        console.error("Google 登入驗證失敗:", e);
        res.status(401).json({ error: "Google 驗證失敗" });
    }
});

app.put('/api/users/profile', async (req, res) => {
    const { id, userId, display_name, new_password, current_password } = req.body;
    const targetId = id || userId;

    if (!targetId) return res.status(400).json({ error: "缺少使用者 ID" });
    if (!current_password) return res.status(400).json({ error: "必須輸入目前密碼以驗證身分" });

    try {
        const userRef = db.collection('Users').doc(targetId);
        const userDoc = await userRef.get();
        
        if (!userDoc.exists) return res.status(404).json({ error: "找不到使用者" });
        
        if (userDoc.data().auth_provider === 'google' && !userDoc.data().password) {
            return res.status(400).json({ error: "Google 登入帳號目前無法在此修改密碼，請透過 Google 更改。" });
        }
        
        const isMatch = await bcrypt.compare(current_password, userDoc.data().password);
        if (!isMatch) return res.status(401).json({ error: "目前密碼輸入錯誤，驗證失敗" });
        
        let updates = {};
        if (display_name) updates.display_name = display_name;
        if (new_password) updates.password = await bcrypt.hash(new_password, 10);

        if (Object.keys(updates).length === 0) return res.status(400).json({ error: "沒有提供要修改的內容" });

        await userRef.update(updates);
        res.json({ message: "資料修改成功！請記住您的新密碼。" });
    } catch (e) { res.status(500).json({ error: "資料庫寫入失敗" }); }
});

// ==========================================
// B 區：房間、課堂與報表管理
// ==========================================

app.post('/api/rooms/create', async (req, res) => {
    const { teacher_id, class_name } = req.body;
    const roomCode = generateRoomCode();
    try {
        const roomRef = await db.collection('Rooms').add({
            room_code: roomCode,
            class_name,
            teacher_id,
            status: 'active',
            created_at: FieldValue.serverTimestamp()
        });
        res.json({ session_id: roomRef.id, room_code: roomCode, class_name });
    } catch (e) { res.status(500).json({ error: "開課失敗" }); }
});

app.post('/api/rooms/join', async (req, res) => {
    const { room_code } = req.body;
    try {
        const snapshot = await db.collection('Rooms')
            .where('room_code', '==', room_code)
            .where('status', '==', 'active').get();
            
        if (snapshot.empty) return res.status(404).json({ error: "代碼無效或課程已結束" });
        
        const roomDoc = snapshot.docs[0];
        res.json({ session_id: roomDoc.id, class_name: roomDoc.data().class_name });
    } catch (e) { res.status(500).json({ error: "伺服器錯誤" }); }
});

app.post('/api/rooms/end', async (req, res) => {
    const { session_id } = req.body;
    try {
        await db.collection('Rooms').doc(session_id).update({
            status: 'ended',
            room_code: null
        });
        res.json({ message: "課程已結束，代碼已回收" });
    } catch (e) { res.status(500).json({ error: "結課失敗" }); }
});

app.post('/api/rooms/toggle_pause', async (req, res) => {
    const { session_id, status } = req.body;
    try {
        await db.collection('Rooms').doc(session_id).update({ status });
        res.json({ message: "狀態已更新" });
    } catch (e) { res.status(500).json({ error: "狀態切換失敗" }); }
});

app.get('/api/history/rooms', async (req, res) => {
    const teacherId = req.headers['x-teacher-id']; 
    if (!teacherId) return res.status(400).json({ error: "缺少教師 ID" });

    try {
        const snapshot = await db.collection('Rooms')
            .where('teacher_id', '==', teacherId)
            .orderBy('created_at', 'desc').get();
            
        const rooms = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                session_id: doc.id,
                ...data,
                created_at: data.created_at ? data.created_at.toDate().toISOString() : new Date().toISOString()
            };
        });
        res.json(rooms);
    } catch (e) { 
        console.error(e);
        res.status(500).json({ error: "讀取歷史課程失敗" }); 
    }
});

// 📊 報表 API 1：學生個人平均分數 (給表格使用)
app.get('/api/reports/:session_id', async (req, res) => {
    const sessionId = req.params.session_id;
    try {
        const logsSnap = await db.collection('Focus_Logs').where('session_id', '==', sessionId).get();
        const studentStats = {};

        logsSnap.forEach(doc => {
            const data = doc.data();
            const uid = data.user_id;
            if (!studentStats[uid]) {
                studentStats[uid] = { sum: 0, count: 0, lastTime: 0, finalStatus: '未知' };
            }
            if (data.score !== null) {
                studentStats[uid].sum += data.score;
                studentStats[uid].count += 1;
            }
            const logTime = data.timestamp ? data.timestamp.toDate().getTime() : 0;
            if (logTime >= studentStats[uid].lastTime) {
                studentStats[uid].lastTime = logTime;
                studentStats[uid].finalStatus = data.status;
            }
        });

        const results = [];
        for (const [uid, stats] of Object.entries(studentStats)) {
            const userDoc = await db.collection('Users').doc(uid).get();
            const displayName = userDoc.exists ? userDoc.data().display_name : '未知';
            const avgScore = stats.count > 0 ? Math.round(stats.sum / stats.count) : 0;

            results.push({
                user_id: uid,
                display_name: displayName,
                avg_score: avgScore,
                final_status: stats.finalStatus
            });
        }
        res.json(results);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "讀取報表失敗" });
    }
});

// 📈 報表 API 2：全班時間軸走勢圖 (給 Chart.js 使用)
app.get('/api/reports/:session_id/timeline', async (req, res) => {
    const sessionId = req.params.session_id;

    try {
        const logsSnap = await db.collection('Focus_Logs').where('session_id', '==', sessionId).get();

        const rawLogs = [];
        logsSnap.forEach(doc => {
            const data = doc.data();
            if (data.score !== null && data.timestamp) {
                rawLogs.push({
                    score: data.score,
                    time: data.timestamp.toDate()
                });
            }
        });

        rawLogs.sort((a, b) => a.time - b.time);

        const timeData = new Map(); 

        rawLogs.forEach(log => {
            const hours = log.time.getHours().toString().padStart(2, '0');
            const minutes = log.time.getMinutes().toString().padStart(2, '0');
            const timeKey = `${hours}:${minutes}`; 

            if (!timeData.has(timeKey)) {
                timeData.set(timeKey, { sum: 0, count: 0 });
            }
            const stats = timeData.get(timeKey);
            stats.sum += log.score;
            stats.count += 1;
        });

        const labels = [];
        const dataPoints = [];

        timeData.forEach((stats, timeKey) => {
            labels.push(timeKey);
            dataPoints.push(Math.round((stats.sum / stats.count) * 10) / 10);
        });

        res.json({ labels, dataPoints });

    } catch (e) { 
        console.error(e);
        res.status(500).json({ error: "生成時間軸數據失敗" }); 
    }
});

// ==========================================
// C 區：數據傳輸與戰情室
// ==========================================

app.post('/api/logs', async (req, res) => {
    const { session_id, user_id, score, status } = req.body;
    try {
        const roomDoc = await db.collection('Rooms').doc(session_id).get();
        if (!roomDoc.exists) return res.status(404).json({ error: "找不到房間" });
        
        const roomData = roomDoc.data();
        if (roomData.status === 'ended') return res.status(403).json({ error: "ROOM_CLOSED" });

        const serverTime = FieldValue.serverTimestamp();
        
        await db.collection('Focus_Logs').add({
            session_id, user_id, score, status, timestamp: serverTime
        });

        await db.collection('Rooms').doc(session_id).collection('Latest_Status').doc(user_id).set({
            score, status, timestamp: serverTime, user_id
        });

        res.json({ message: "更新成功", room_status: roomData.status });
    } catch (e) { res.status(500).json({ error: "紀錄失敗" }); }
});

app.get('/api/logs/:session_id', async (req, res) => {
    const sessionId = req.params.session_id;
    try {
        const snapshot = await db.collection('Rooms').doc(sessionId).collection('Latest_Status').get();
        
        const results = await Promise.all(snapshot.docs.map(async (doc) => {
            const data = doc.data();
            
            const userDoc = await db.collection('Users').doc(data.user_id).get();
            const displayName = userDoc.exists ? userDoc.data().display_name : '未知';

            const logTime = data.timestamp ? data.timestamp.toDate().getTime() : Date.now();
            const diffSeconds = Math.floor((Date.now() - logTime) / 1000);

            let currentStatus = data.status;
            let currentScore = data.score;

            if (diffSeconds > 15 && currentStatus !== 'Left' && currentStatus !== 'On_Break') {
                currentStatus = 'Offline';
                currentScore = null;
            }

            return {
                display_name: displayName,
                score: currentScore,
                status: currentStatus,
                timestamp: data.timestamp ? data.timestamp.toDate().toISOString() : new Date().toISOString(),
                diff_seconds: diffSeconds
            };
        }));

        res.json(results);
    } catch (e) { 
        console.error(e);
        res.status(500).json({ error: "讀取失敗" }); 
    }
});

async function cleanupGhostRooms() {
    try {
        const snapshot = await db.collection('Rooms').where('status', '==', 'active').get();
        const batch = db.batch();
        snapshot.docs.forEach(doc => {
            batch.update(doc.ref, { status: 'ended', room_code: null });
        });
        await batch.commit();
        if(!snapshot.empty) console.log(`🧹 系統重啟：已清理 ${snapshot.size} 間幽靈教室`);
    } catch (e) {
        console.error("清理幽靈教室失敗", e);
    }
}
cleanupGhostRooms();

app.listen(PORT, '0.0.0.0', () => {
    console.log(`☁️ 雲端核心已啟動！通訊埠: ${PORT}`);
});