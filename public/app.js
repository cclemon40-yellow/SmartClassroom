let faceMesh;
let currentSessionId = null;

// 狀態管理
let userStatus = "Focused";
let currentScore = 0;
let isOnBreak = false;
let breakEndTime = 0;
let breakCooldownTime = 0;
let currentBreakText = "";
let smoothedScore = 100;   // 用來存放平滑後的分數
let sleepCounter = 0;      // 判斷是否真的在睡覺

let syncInterval = null;   // 🚀 取代 Worker，主程式專屬的同步計時器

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
    const minEAR = 0.14; // 閉眼底限 (越小代表判定越寬鬆)
    const maxEAR = 0.28; // 正常張眼值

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

    // 🚀 先騙過環境，避免 Electron 報錯
    window.module = undefined;
    window.exports = undefined;

    currentSessionId = sessionId;
    const videoElement = document.getElementById('input_video');
    const canvasElement = document.getElementById('output_canvas');
    const canvasCtx = canvasElement.getContext('2d');
    const absentOverlay = document.getElementById('absentOverlay'); 

    try {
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
        modelComplexity: 1  
    });

    // 🎯 當 AI 運算出結果時觸發此區域
    faceMesh.onResults((results) => {
        canvasCtx.save();
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
        canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

        if (isOnBreak) {
            userStatus = "On_Break";
            if (absentOverlay) absentOverlay.style.display = 'none'; // 暫離時隱藏沒臉警告
            drawOverlay(canvasCtx, currentBreakText, "#ffc107");
        } else if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
            
            // 🚀 抓到臉了，把「偵測不到人臉」的紅字隱藏
            if (absentOverlay) absentOverlay.style.display = 'none'; 
            
            const landmarks = results.multiFaceLandmarks[0];
            drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });

            const earScore = calculateEAR(landmarks);
            let instantScore = getFocusPercentage(earScore);

            // 平滑化公式 (LERP)
            smoothedScore = (smoothedScore * 0.8) + (instantScore * 0.2);
            currentScore = Math.round(smoothedScore);

            // 睡覺判定改為「連續性」
            if (earScore < 0.16) {
                sleepCounter++;
            } else {
                sleepCounter = 0;
            }

            // 只有連續偵測到閉眼超過 10 次 才顯示 Sleeping
            if (sleepCounter >= 10) {
                userStatus = "Sleeping";
            } else {
                userStatus = "Focused";
            }

            updateStatusBadge(userStatus, currentScore);
        } else {
            // 🚀 畫面上沒有臉，顯示「偵測不到人臉」
            if (absentOverlay) absentOverlay.style.display = 'flex'; 
            userStatus = "Absent";
            currentScore = 0;
            updateStatusBadge("Absent", 0);
        }

        canvasCtx.restore();
    });

    // 🚀 啟動原生攝影機與 AI 影像高速迴圈
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480 }
        });
        videoElement.srcObject = stream;
        
        // 關鍵修復：等攝影機準備好畫面，才開始運算 AI
        videoElement.onloadeddata = () => {
            videoElement.play();
            console.log("攝影機已就緒，啟動高速 AI 渲染迴圈...");

            // 建立專屬的 AI 處理迴圈
            async function aiLoop() {
                if (!currentSessionId) return; // 離開教室就停止
                
                updateTimers(); // 更新 UI 上的計時器

                try {
                    if (videoElement.readyState >= 2) {
                        await faceMesh.send({ image: videoElement });
                    }
                } catch (error) {
                    console.error("AI 偵測發生錯誤:", error);
                }
                
                // 使用瀏覽器最強的刷新機制呼叫下一幀
                requestAnimationFrame(aiLoop); 
            }
            
            aiLoop(); // 發動引擎
            
            // 🚀 關鍵修復：啟動主程式的每 5 秒 API 同步迴圈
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

// 🚀 強制發送 API 到後端，並檢查是否被老師踢出
async function forceUploadStatus(status, score) {
    if (!currentSessionId) return;
    try {
        const res = await fetch('http://localhost:3000/api/logs', {
            method: 'POST',
            mode: 'cors',
            headers: { 
                'Content-Type': 'application/json', 
                'Authorization': `Bearer ${localStorage.getItem('token')}` 
            },
            body: JSON.stringify({
                session_id: currentSessionId,
                user_id: localStorage.getItem('user_id'),
                score: status === 'On_Break' ? null : score,
                status: status
            })
        });

        const data = await res.json();

        // 🎯 關鍵修復：檢查後端是否回傳課程已結束的錯誤
        if (!res.ok) {
            // 如果後端回傳的是 ROOM_CLOSED，觸發強制下課
            if (data.error === 'ROOM_CLOSED' || data.message === 'ROOM_CLOSED') {
                handleClassEnded();
            } else {
                console.error("同步失敗：", data.error);
            }
        }
    } catch (err) { 
        console.error("強制同步發生網路錯誤", err); 
    }
}

// 🚀 處理被老師強制下課的 UI 邏輯
function handleClassEnded() {
    if (!currentSessionId) return; // 避免重複觸發
    
    currentSessionId = null; // 清除 ID，這會同時讓 AI 引擎的迴圈停止
    if (syncInterval) clearInterval(syncInterval); // 停止每 5 秒的同步

    alert("👨‍🏫 老師已結束本堂課程，辛苦了！將返回大廳。");
    
    // 最乾淨的退場方式：直接重新載入網頁，這會關閉攝影機並回到加入畫面
    window.location.reload(); 
}

// 🚀 啟動每 5 秒同步一次的迴圈
function startSyncLoop() {
    if (syncInterval) clearInterval(syncInterval);
    
    // 🎯 關鍵：加入教室的瞬間，立刻發送第一筆「報到」資料！
    forceUploadStatus(userStatus, currentScore);

    // 每 5 秒自動發送一次最新分數給老師
    syncInterval = setInterval(() => {
        if (!currentSessionId) {
            clearInterval(syncInterval);
            return;
        }
        // 如果不是在暫離狀態，才持續發送 AI 算出來的分數
        if (!isOnBreak) {
            forceUploadStatus(userStatus, currentScore);
        }
    }, 5000);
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