let faceMesh;
let currentSessionId = null;

// 狀態管理
let userStatus = "Focused";
let currentScore = 100;
let isOnBreak = false;
let breakEndTime = 0;
let breakCooldownTime = 0;
let currentBreakText = "";
let smoothedScore = 100;   // 用來存放平滑後的分數
let sleepCounter = 0;      // 判斷是否真的在睡覺
let absentCounter = 0;  // 用來計算「失去人臉」的幀數
let lastBlinkTime = Date.now(); // 紀錄最後一次眨眼的時間
let syncInterval = null;   // 主程式專屬的同步計時器
let isRoomPaused = false; // 🚀 紀錄目前房間是否被老師暫停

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

    // ==========================================
    // 🚀 關鍵修復：每次進教室，強制重置所有全域變數！
    // 避免上一堂課的殘留數據引發「初見殺」
    // ==========================================
    userStatus = "Focused";
    currentScore = 100;
    smoothedScore = 100;
    sleepCounter = 0;
    absentCounter = 0;
    lastBlinkTime = Date.now(); // 👈 最重要的一行：進教室這一刻重新對時！
    isOnBreak = false;
    isRoomPaused = false;
    // ==========================================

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

        if (isRoomPaused) {
            userStatus = "Class_Paused";
            if (absentOverlay) absentOverlay.style.display = 'none';
            // 蓋上藍色的暫停畫面
            drawOverlay(canvasCtx, "⏸️ 課程已暫停，請休息", "#17a2b8");
            updateStatusBadge("Class_Paused", null);
            canvasCtx.restore();
            return; // 🎯 直接結束這次運算，不扣分、不抓臉
        }

        if (isOnBreak) {
            userStatus = "On_Break";
            if (absentOverlay) absentOverlay.style.display = 'none';
            drawOverlay(canvasCtx, currentBreakText, "#ffc107");
        } else if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {

            // 🚀 關鍵修復：如果是「剛進教室(分數為0)」或「剛回到座位(失去人臉超過15幀)」，重置作弊計時器！
            if (currentScore === 0 || absentCounter > 15) {
                lastBlinkTime = Date.now();
            }

            // 🚀 找到臉了，重置失去人臉的計數器
            absentCounter = 0;
            if (absentOverlay) absentOverlay.style.display = 'none';

            const landmarks = results.multiFaceLandmarks[0];
            drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });

            const earScore = calculateEAR(landmarks);
            let instantScore = getFocusPercentage(earScore);

            // 1. 擴大眨眼捕捉範圍
            if (earScore < 0.22) {
                sleepCounter++;
                lastBlinkTime = Date.now(); // 🚀 只要有閉眼/眨眼動作，立刻刷新計時器！
            } else {
                sleepCounter = 0;
            }

            // ==========================================
            // 🚨 活體偵測 (防照片作弊機制)
            // ==========================================
            const timeSinceLastBlink = Date.now() - lastBlinkTime;

            // 如果超過 20 秒 (20000 毫秒) 完全沒眨眼
            if (timeSinceLastBlink > 20000) {
                userStatus = "Absent"; // 視同不在座位上
                currentScore = 0;
                smoothedScore = 0;

                // 替換覆蓋層的文字，警告學生
                if (absentOverlay) {
                    absentOverlay.innerHTML = '<h2 class="text-danger fw-bold">⚠️ 偵測到靜止畫面</h2><p class="text-white">請保持正常眨眼，勿使用照片遮擋</p>';
                    absentOverlay.style.display = 'flex';
                }

                updateStatusBadge("⚠️ 疑似作弊", 0);
                canvasCtx.restore();
                return; // 🎯 直接中斷，不把這個假臉算進歷史分數
            } else {
                // 如果恢復正常，把覆蓋層文字改回原本的「偵測不到人臉」備用
                if (absentOverlay) {
                    absentOverlay.innerHTML = '<h2 class="text-danger fw-bold">⚠️ 偵測不到人臉</h2><p class="text-white">請確保臉部在鏡頭範圍內</p>';
                }
            }
            // ==========================================

            // 2. 眨眼防抖 (容許最多 6 幀的眨眼時間)
            if (sleepCounter > 0 && sleepCounter < 6) {
                instantScore = 100;
            }

            // 3. 🚀 「不對稱」平滑化：回升快，掉分慢！
            if (instantScore >= currentScore) {
                smoothedScore = (smoothedScore * 0.5) + (instantScore * 0.5); // 張開眼睛時，分數快速回血
            } else {
                smoothedScore = (smoothedScore * 0.95) + (instantScore * 0.05); // 閉眼時，分數慢慢扣
            }
            currentScore = Math.round(smoothedScore);

            if (sleepCounter >= 15) { // 稍微放寬一點睡覺的判定時間
                userStatus = "Sleeping";
            } else {
                userStatus = "Focused";
            }

            updateStatusBadge(userStatus, currentScore);

        } else {
            // 🚀 關鍵修復：容忍短暫的「失去人臉」
            absentCounter++;

            // 只有連續失去人臉超過 15 幀 (大約 0.5 秒)，才判定為 Absent
            // 如果只是眨眼造成的瞬間偵測不到，就不會閃紅燈！
            if (absentCounter > 15) {
                if (absentOverlay) absentOverlay.style.display = 'flex';
                userStatus = "Absent";
                currentScore = 0;
                smoothedScore = 0; // 分數徹底歸零
                updateStatusBadge("Absent", 0);
            }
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

            videoElement.onloadeddata = null;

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
        const res = await fetch('http://192.168.0.112:3000/api/logs', {
            method: 'POST',
            mode: 'cors',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({
                session_id: currentSessionId,
                user_id: localStorage.getItem('id'),
                score: status === 'On_Break' ? null : score,
                status: status
            })
        });

        const data = await res.json();

        // 🚀 新增：每次同步時，接收老師是否有按暫停
        if (res.ok && data.room_status) {
            isRoomPaused = (data.room_status === 'paused');
        }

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

    forceUploadStatus(userStatus, currentScore);

    syncInterval = setInterval(() => {
        if (!currentSessionId) {
            clearInterval(syncInterval);
            return;
        }
        // 🚀 修改後：管你有沒有暫離，都要持續同步！
        // 這樣暫離狀態才能傳出去，且關課指令才能傳進來
        forceUploadStatus(userStatus, currentScore);
    }, 5000);
}

function handleBreak() {
    if (Date.now() < breakCooldownTime) {
        if (typeof showMessage === 'function') {
            showMessage("⏳ 冷卻中！請稍候再試。", false);
        }
        return;
    }
    isOnBreak = true;
    userStatus = "On_Break";
    breakEndTime = Date.now() + (5 * 60 * 1000);
    breakCooldownTime = Date.now() + (20 * 60 * 1000);

    // 🎯 關鍵修復：改用 classList 移除 d-none，按鈕才會真的現身！
    document.getElementById('breakBtn').classList.add('d-none');
    document.getElementById('returnBtn').classList.remove('d-none');

    forceUploadStatus("On_Break", null);
}

function returnFromBreak() {
    isOnBreak = false;
    userStatus = "Focused";

    // 🎯 關鍵修復：切換回來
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
            if (typeof showMessage === 'function') {
                showMessage("🏃‍♂️ 暫離結束，系統已自動恢復監控！", true);
            }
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
    // 1. 先畫半透明黑底 (這個沒有左右之分，直接畫)
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(0, 0, 640, 480);

    // 2. 儲存畫筆狀態
    ctx.save();

    // 3. 把畫筆水平翻轉 (故意畫反)
    ctx.scale(-1, 1);

    // 4. 設定文字樣式 (套用 V2.0 科技字體)
    ctx.fillStyle = color;
    ctx.font = "bold 32px 'Share Tech Mono', 'Inter', sans-serif";
    ctx.textAlign = "center";

    // 5. 畫上文字！注意：因為畫布 X 軸反轉了，原本的 320 必須變成 -320
    ctx.fillText(text, -320, 240);

    // 6. 恢復畫筆狀態，以免影響到後續 AI 臉部網格的繪製
    ctx.restore();
}