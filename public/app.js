let faceMesh;
let currentSessionId = null;

// ==========================================
// 狀態管理 (預設滿分，避免開局送0分)
// ==========================================
let userStatus = "Focused";
let currentScore = 100;    // 🚀 已修復：預設為 100，防止第一秒的幽靈 0 分
let isOnBreak = false;
let breakEndTime = 0;
let breakCooldownTime = 0;
let currentBreakText = "";
let smoothedScore = 100;   
let sleepCounter = 0;      
let absentCounter = 0;  
let lastBlinkTime = Date.now(); 
let syncInterval = null;   
let isRoomPaused = false; 

// 🚀 新增：控制網格顯示的開關變數
let showMesh = true;       

// ==========================================
// 核心演算法：EAR (眼睛長寬比) 與分數轉換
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
    const minEAR = 0.14; 
    const maxEAR = 0.25; // 🚀 已修復：調降滿分標準，貼近亞洲人眼型

    let percent = ((ear - minEAR) / (maxEAR - minEAR)) * 100;
    if (percent > 100) percent = 100;
    if (percent < 0) percent = 0;
    return Math.round(percent);
}

// 🚀 新增：切換網格顯示的函數
function toggleMesh() {
    showMesh = !showMesh;
    const btn = document.getElementById('toggleMeshBtn');
    if (btn) {
        btn.innerHTML = showMesh ? '👁️ 隱藏網格' : '🙈 顯示網格';
    }
}

// ==========================================
// 📷 攝影機與 AI 引擎初始化
// ==========================================

async function startAICamera(sessionId) {
    console.log("AI 引擎啟動中...");
    window.module = undefined;
    window.exports = undefined;

    currentSessionId = sessionId;
    
    // 🚀 已修復：每次進教室，強制重置所有全域變數，洗白上一堂課的殘留狀態
    userStatus = "Focused";
    currentScore = 100;     
    smoothedScore = 100;
    sleepCounter = 0;
    absentCounter = 0;
    lastBlinkTime = Date.now(); 
    isOnBreak = false;
    isRoomPaused = false;
    showMesh = true; // 進教室預設顯示網格確認對焦

    const videoElement = document.getElementById('input_video');
    const canvasElement = document.getElementById('output_canvas');
    const canvasCtx = canvasElement.getContext('2d');
    const absentOverlay = document.getElementById('absentOverlay');

    try {
        faceMesh = new FaceMesh({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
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
        modelComplexity: 1
    });

    faceMesh.onResults((results) => {
        canvasCtx.save();
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
        canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

        if (isRoomPaused) {
            userStatus = "Class_Paused";
            if (absentOverlay) absentOverlay.style.display = 'none';
            drawOverlay(canvasCtx, "⏸️ 課程已暫停，請休息", "#17a2b8");
            updateStatusBadge("Class_Paused", null);
            canvasCtx.restore();
            return; 
        }

        if (isOnBreak) {
            userStatus = "On_Break";
            if (absentOverlay) absentOverlay.style.display = 'none';
            drawOverlay(canvasCtx, currentBreakText, "#ffc107");
        } else if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {

            // 🚀 已修復：如果是剛進教室或剛回座位，重置作弊計時器
            if (currentScore === 0 || absentCounter > 15) {
                lastBlinkTime = Date.now();
            }

            absentCounter = 0;
            if (absentOverlay) absentOverlay.style.display = 'none';

            const landmarks = results.multiFaceLandmarks[0];
            
            // 🚀 新增：只有當 showMesh 是 true 時，才把網格畫上去！
            if (showMesh) {
                drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });
            }

            const earScore = calculateEAR(landmarks);
            let instantScore = getFocusPercentage(earScore);

            if (earScore < 0.22) {
                sleepCounter++;
                lastBlinkTime = Date.now(); 
            } else {
                sleepCounter = 0;
            }

            // 🚨 活體偵測 (防照片作弊機制)
            // ==========================================
            // 🚨 活體偵測 (防照片作弊機制) - 修復閃退版
            // ==========================================
            
            // 1. 宣告狀態鎖 (加在迴圈外層，避免每次重置)
            if (typeof window.isCheatWarningActive === 'undefined') {
                window.isCheatWarningActive = false;
            }

            const timeSinceLastBlink = Date.now() - lastBlinkTime;
            
            // 2. 判斷是否觸發警告鎖
            if (timeSinceLastBlink > 20000) {
                window.isCheatWarningActive = true; 
            }

            // 3. 如果鎖被啟動了，強制執行警告邏輯
            if (window.isCheatWarningActive) {
                userStatus = "Absent"; 
                currentScore = 0;
                smoothedScore = 0;
                
                // 強制顯示警告，並阻止其他邏輯關閉它
                if (absentOverlay) {
                    absentOverlay.innerHTML = '<h2 class="text-danger fw-bold">⚠️ 偵測到靜止畫面</h2><p class="text-white">請看著鏡頭並「眨眼」以解除鎖定</p>';
                    absentOverlay.style.display = 'flex';
                }
                updateStatusBadge("⚠️ 疑似作弊", 0);

                // 4. 解鎖條件：偵測到眨眼動作 (EAR 下降)
                if (earScore < 0.22) {
                    window.isCheatWarningActive = false; // 解除鎖定！
                    lastBlinkTime = Date.now();          // 重置計時器
                    if (absentOverlay) absentOverlay.style.display = 'none'; // 關閉警告
                    if (typeof showMessage === 'function') showMessage("✅ 活體檢測通過，已恢復監控！", true);
                }
                
                canvasCtx.restore();
                return; // 鎖定狀態下，跳過後續常規分數計算
            } 
            // 5. 確保沒有鎖定時，不會出現奇怪的文字
            else {
                if (absentOverlay && absentOverlay.style.display === 'flex' && userStatus !== 'Absent') {
                    absentOverlay.style.display = 'none';
                }
                if (absentOverlay) {
                    absentOverlay.innerHTML = '<h2 class="text-danger fw-bold">⚠️ 偵測不到人臉</h2><p class="text-white">請確保臉部在鏡頭範圍內</p>';
                }
            }

            if (sleepCounter > 0 && sleepCounter < 6) {
                instantScore = 100;
            }

            if (instantScore >= currentScore) {
                smoothedScore = (smoothedScore * 0.5) + (instantScore * 0.5); 
            } else {
                smoothedScore = (smoothedScore * 0.95) + (instantScore * 0.05); 
            }
            currentScore = Math.round(smoothedScore);

            if (sleepCounter >= 15) { 
                userStatus = "Sleeping";
            } else {
                userStatus = "Focused";
            }
            updateStatusBadge(userStatus, currentScore);

        } else {
            absentCounter++;
            if (absentCounter > 15) {
                if (absentOverlay) absentOverlay.style.display = 'flex';
                userStatus = "Absent";
                currentScore = 0;
                smoothedScore = 0; 
                updateStatusBadge("Absent", 0);
            }
        }
        canvasCtx.restore();
    });

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480 }
        });
        videoElement.srcObject = stream;

        videoElement.onloadeddata = () => {
            // 🚀 已修復：解除綁定，防止搶跑與雙重觸發 Bug
            videoElement.onloadeddata = null; 

            videoElement.play();
            console.log("攝影機已就緒，啟動高速 AI 渲染迴圈...");

            async function aiLoop() {
                if (!currentSessionId) return; 
                updateTimers(); 
                try {
                    if (videoElement.readyState >= 2) {
                        await faceMesh.send({ image: videoElement });
                    }
                } catch (error) { console.error("AI 偵測發生錯誤:", error); }
                requestAnimationFrame(aiLoop);
            }

            aiLoop(); 
            startSyncLoop();
        };
    } catch (err) {
        console.error("相機啟動失敗:", err);
        alert("無法啟動攝影機，請檢查權限！");
        return;
    }
}

// ==========================================
// ⏲️ API 同步與狀態更新
// ==========================================

async function forceUploadStatus(status, score) {
    if (!currentSessionId) return;
    try {
        const res = await fetch('https://smartclassroom-326o.onrender.com/api/logs', {
            method: 'POST',
            mode: 'cors',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('token')}` },
            body: JSON.stringify({
                session_id: currentSessionId,
                user_id: localStorage.getItem('id'),
                score: status === 'On_Break' ? null : score,
                status: status
            })
        });

        const data = await res.json();
        if (res.ok && data.room_status) isRoomPaused = (data.room_status === 'paused');
        if (!res.ok && (data.error === 'ROOM_CLOSED' || data.message === 'ROOM_CLOSED')) handleClassEnded();
    } catch (err) { console.error("強制同步發生網路錯誤", err); }
}

function handleClassEnded() {
    if (!currentSessionId) return; 
    currentSessionId = null; 
    if (syncInterval) clearInterval(syncInterval); 
    alert("👨‍🏫 老師已結束本堂課程，辛苦了！將返回大廳。");
    window.location.reload();
}

function startSyncLoop() {
    if (syncInterval) clearInterval(syncInterval);
    forceUploadStatus(userStatus, currentScore);
    syncInterval = setInterval(() => {
        if (!currentSessionId) {
            clearInterval(syncInterval);
            return;
        }
        forceUploadStatus(userStatus, currentScore);
    }, 5000);
}

function handleBreak() {
    if (Date.now() < breakCooldownTime) {
        if (typeof showMessage === 'function') showMessage("⏳ 冷卻中！請稍候再試。", false);
        return;
    }
    isOnBreak = true;
    userStatus = "On_Break";
    breakEndTime = Date.now() + (5 * 60 * 1000);
    breakCooldownTime = Date.now() + (20 * 60 * 1000);

    document.getElementById('breakBtn').classList.add('d-none');
    document.getElementById('returnBtn').classList.remove('d-none');
    forceUploadStatus("On_Break", null);
}

function returnFromBreak() {
    isOnBreak = false;
    userStatus = "Focused";
    document.getElementById('returnBtn').classList.add('d-none');
    document.getElementById('breakBtn').classList.remove('d-none');
    forceUploadStatus("Focused", 100);
}

function updateTimers() {
    const now = Date.now();
    if (isOnBreak) {
        const remainMs = breakEndTime - now;
        if (remainMs <= 0) {
            returnFromBreak();
            if (typeof showMessage === 'function') showMessage("🏃‍♂️ 暫離結束，系統已自動恢復監控！", true);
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
    else if (status === 'Class_Paused') badge.className = 'badge fs-6 bg-info shadow-sm';
    else if (status === 'On_Break') badge.className = 'badge fs-6 text-dark bg-warning shadow-sm';
    else badge.className = 'badge fs-6 bg-danger shadow-sm';
}

function drawOverlay(ctx, text, color) {
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(0, 0, 640, 480);
    ctx.save();
    ctx.scale(-1, 1);
    ctx.fillStyle = color;
    ctx.font = "bold 32px 'Share Tech Mono', 'Inter', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(text, -320, 240);
    ctx.restore();
}