let faceMesh;
let currentSessionId = null;

// 狀態管理
let userStatus = "Focused";
let currentScore = 0;
let isOnBreak = false;
let breakEndTime = 0;
let breakCooldownTime = 0;
let currentBreakText = "";
let blinkBufferCounter = 0;
const BLINK_THRESHOLD = 5; // 連續偵測到 5 次閉眼才算真的閉眼
let smoothedScore = 100; // 用來存放平滑後的分數
let sleepCounter = 0;    // 判斷是否真的在睡覺

// ==========================================
// 🚀 終極背景守護神：雙引擎 Worker
// ==========================================
const workerCode = `
    let uploadInterval;
    let aiInterval;
    let config = { origin: '', token: '', session_id: null, user_id: null, score: 0, status: 'Focused' };

    self.onmessage = function(e) {
        if (e.data.action === 'start') {
            config.origin = e.data.origin;
            config.token = e.data.token;
            config.session_id = e.data.session_id;
            config.user_id = e.data.user_id;
            
            // 引擎 1：每 1 秒喚醒主進程執行 AI 偵測 (確保縮小時不斷線)
            aiInterval = setInterval(() => {
                self.postMessage({ action: 'ai_tick' });
            }, 40);

            // 引擎 2：每 5 秒主動發送數據至後端
            uploadInterval = setInterval(async () => {
                if (!config.session_id) return;
                try {
                    await fetch(config.origin + '/api/logs', {
                        method: 'POST',
                        mode: 'cors',
                        headers: { 
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ' + config.token 
                        },
                        body: JSON.stringify({
                            session_id: config.session_id,
                            user_id: config.user_id,
                            score: config.status === 'On_Break' ? null : config.score,
                            status: config.status
                        })
                    });
                } catch (err) { console.error("Worker 背景發送失敗", err); }
            }, 5000);

        } else if (e.data.action === 'update_state') {
            config.score = e.data.score;
            config.status = e.data.status;
        } else if (e.data.action === 'stop') {
            clearInterval(uploadInterval);
            clearInterval(aiInterval);
        }
    };
`;
const workerBlob = new Blob([workerCode], { type: 'application/javascript' });
const heartbeatWorker = new Worker(URL.createObjectURL(workerBlob));

function updateWorkerState(status, score) {
    heartbeatWorker.postMessage({ action: 'update_state', status: status, score: score });
}

// ==========================================
// 🧮 核心演算法：EAR (眼睛長寬比) 與分數轉換
// ==========================================

function dist(a, b) {
    return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
}

function calculateEAR(landmarks) {
    const p2_p6 = dist(landmarks[159], landmarks[145]);
    const p3_p5 = dist(landmarks[158], landmarks[153]);
    const p1_p4 = dist(landmarks[33], landmarks[133]);
    return (p2_p6 + p3_p5) / (2.0 * p1_p4);
}

function getFocusPercentage(ear) {
    // 🎯 核心調整：
    // 把 0.21 設為「0%」(閉眼)
    // 把 0.30 設為「100%」(張眼)

    const minEAR = 0.18; // 🚀 閉眼底限 (原本是 0.15)
    const maxEAR = 0.28; // 🚀 正常張眼值

    let percent = ((ear - minEAR) / (maxEAR - minEAR)) * 100;

    // 限制範圍在 0 ~ 100 之間
    if (percent > 100) percent = 100;
    if (percent < 0) percent = 0;

    return Math.round(percent);
}

// ==========================================
// 📷 攝影機與 AI 引擎初始化
// ==========================================

async function startAICamera(sessionId) {
    console.log("AI 引擎啟動中...");

    // 🚀 先騙過環境
    window.module = undefined;
    window.exports = undefined;

    currentSessionId = sessionId;
    const videoElement = document.getElementById('input_video');
    const canvasElement = document.getElementById('output_canvas');
    const canvasCtx = canvasElement.getContext('2d');

    try {
        // 🎯 這裡的版本號必須跟 HTML 載入的一致
        faceMesh = new FaceMesh({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`;
            }
        });
    } catch (e) {
        console.error("FaceMesh 建立失敗:", e);
        return;
    }

    faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
        modelComplexity: 1         // 🎯 關鍵：0 代表最輕量模型（速度最快），1 是平衡
    });

    faceMesh.onResults((results) => {
        canvasCtx.save();
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
        canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

        if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
            const landmarks = results.multiFaceLandmarks[0];
            drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });

            const earScore = calculateEAR(landmarks);

            // 🎯 核心改進：計算當下的即時分數
            let instantScore = getFocusPercentage(earScore);

            // 🎯 核心改進：平滑化公式 (LERP)
            // 新分數 = 舊分數 * 0.8 + 新抓到的分數 * 0.2
            // 這樣數值就會「慢慢滑動」而不是「瞬間跳變」
            smoothedScore = (smoothedScore * 0.8) + (instantScore * 0.2);
            currentScore = Math.round(smoothedScore);

            // 🚀 睡覺判定改為「連續性」
            if (earScore < 0.20) {
                sleepCounter++;
            } else {
                sleepCounter = 0;
            }

            // 只有連續偵測到閉眼超過 10 次 (約 0.4 秒) 才顯示 Sleeping
            if (sleepCounter >= 10) {
                userStatus = "Sleeping";
            } else {
                userStatus = "Focused";
            }

            updateStatusBadge(userStatus, currentScore);
        } else {
            userStatus = "Absent";
            currentScore = 0;
            updateStatusBadge("Absent", 0);
        }

        updateWorkerState(userStatus, currentScore);
        canvasCtx.restore();
    });

    // 啟動攝影機
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480 }
        });
        videoElement.srcObject = stream;
        videoElement.play();
        console.log("攝影機已就緒");
    } catch (err) {
        console.error("相機啟動失敗:", err);
        alert("無法啟動攝影機，請檢查權限！");
        return;
    }

    // 啟動背景同步
    heartbeatWorker.postMessage({
        action: 'start',
        origin: 'http://localhost:3000',
        token: localStorage.getItem('token'),
        session_id: currentSessionId,
        user_id: localStorage.getItem('user_id')
    });
}

// ==========================================
// ⏲️ 計時器與狀態更新
// ==========================================

let isProcessingAI = false;
heartbeatWorker.onmessage = async function (e) {
    if (e.data.action === 'ai_tick') {
        updateTimers();

        const videoElement = document.getElementById('input_video');
        if (!isProcessingAI && videoElement && videoElement.readyState >= 2) {
            isProcessingAI = true;
            try {
                if (faceMesh) await faceMesh.send({ image: videoElement });
            } catch (err) { console.error("AI 運算失敗", err); }
            isProcessingAI = false;
        }
    }
};

async function forceUploadStatus(status, score) {
    updateWorkerState(status, score);
    try {
        await fetch('http://localhost:3000/api/logs', {
            method: 'POST',
            mode: 'cors',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('token')}` },
            body: JSON.stringify({
                session_id: currentSessionId,
                user_id: localStorage.getItem('user_id'),
                score: score,
                status: status
            })
        });
    } catch (err) { console.error("強制同步失敗", err); }
}

function handleBreak() {
    if (Date.now() < breakCooldownTime) {
        alert("冷卻中！請稍候再試。");
        return;
    }
    isOnBreak = true;
    userStatus = "On_Break";
    breakEndTime = Date.now() + (5 * 60 * 1000);
    breakCooldownTime = Date.now() + (20 * 60 * 1000);

    document.getElementById('breakBtn').style.display = 'none';
    document.getElementById('returnBtn').style.display = 'inline-block';

    forceUploadStatus("On_Break", null);
}

function returnFromBreak() {
    isOnBreak = false;
    userStatus = "Focused";
    document.getElementById('returnBtn').style.display = 'none';
    document.getElementById('breakBtn').style.display = 'inline-block';

    forceUploadStatus("Focused", 100);
}

function updateTimers() {
    const now = Date.now();
    if (isOnBreak) {
        const remainMs = breakEndTime - now;
        if (remainMs <= 0) {
            returnFromBreak();
            alert("暫離結束，系統已恢復監控！");
        } else {
            const mins = Math.floor(remainMs / 60000);
            const secs = Math.floor((remainMs % 60000) / 1000);
            currentBreakText = `☕ 暫離中 (${mins}:${secs < 10 ? '0' : ''}${secs})`;
            const cdTimer = document.getElementById('cooldownTimer');
            if (cdTimer) cdTimer.innerText = currentBreakText;
        }
    } else {
        if (now < breakCooldownTime) {
            const remain = Math.ceil((breakCooldownTime - now) / 60000);
            const cdTimer = document.getElementById('cooldownTimer');
            if (cdTimer) cdTimer.innerText = `冷卻中: ${remain} 分鐘`;
        } else {
            const cdTimer = document.getElementById('cooldownTimer');
            if (cdTimer) cdTimer.innerText = "";
        }
    }
}

function updateStatusBadge(status, score) {
    const badge = document.getElementById('statusBadge');
    if (!badge) return;
    badge.innerText = `狀態：${status} (${score !== null ? score : '--'}%)`;
    if (status === 'Focused') badge.className = 'badge fs-6 bg-success shadow-sm';
    else if (status === 'On_Break') badge.className = 'badge fs-6 text-dark bg-warning shadow-sm';
    else badge.className = 'badge fs-6 bg-danger shadow-sm';
}

function drawOverlay(ctx, text, color) {
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = color;
    ctx.font = "bold 32px Arial";
    ctx.textAlign = "center";
    ctx.fillText(text, 320, 240);
}