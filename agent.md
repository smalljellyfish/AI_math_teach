# 前端開發 Agent 任務指令書（Google Antigravity 專用）
專案名稱：`unfold-math-frontend`（AI 立體展開與表面最短路徑探究學習網頁）

> **給 Antigravity Agent 的前置指令：**
> 開始寫任何程式碼前，請先完整閱讀本文件與專案內的 `src/contracts/api.ts`（由後端提供的零依賴型別契約）。請先輸出你的實作計畫，待確認後再依步驟建立檔案，並在每個階段結束後執行 `npm run typecheck` 與 `npm run build` 驗證。

---

## 1. 專案目標與教學原則

本專案為「AI 數學素養教學新進設計師競賽」前端應用，搭配獨立後端 `unfold-math-backend`（`http://localhost:8787`）運作。

* **非純評量原則**：嚴禁做成傳統刷題測驗系統（不放計分板、星等、倒數計時器或「答錯了」紅叉叉）。
* **核心體驗**：透過「3D 立體操作 ↔ 2D 同步表徵 ↔ 蘇格拉底 AI 教練」三者即時連動，讓國中生在 10 分鐘～一節課內自主探究**長方體展開與最短路徑**、**2D 展開圖 3D 折疊驗證**與**圓柱側面展開**。
* **單一真實來源**：所有幾何數值、平手判定、展開圖重疊偵測與迷思分類皆由後端決定，前端**絕不自行硬寫重複的幾何公式或猜測答案**。

---

## 2. 技術棧與環境規範

* **框架與語言**：Vue 3 + **TypeScript** + Vite（一律使用 `<script setup lang="ts">`）
* **樣式**：Tailwind CSS（高對比、淺色系教室友善配色，適配電腦與 iPad 橫向螢幕）
* **3D 引擎**：原生 `three`（搭配 `OrbitControls`）。**嚴禁安裝 TresJS、Pinia、Vue Router 或肥大的 UI 元件庫**。
* **契約檔規範**：將後端的 `api.ts` 完整放置於 `src/contracts/api.ts`，**嚴禁修改其型別定義**，所有 API 請求、回應與元件 Props 一律直接從該檔 `import type`。
* **Vite 開發代理（`vite.config.ts`）**：
  * 前端開發埠號固定為 `5173`（符合後端 CORS 預設允許清單 `http://localhost:5173`）。
  * 設定 `/api` 與 `/health` 代理至 `http://localhost:8787`。

---

## 3. 嚴格工程防呆守則（必須遵守）

1. **禁止將 Three.js 物件放入 Vue 響應式系統**：`scene`、`camera`、`renderer`、`controls`、`mesh` 一律以普通區域變數（`let`）管理，**絕不可**放入 `ref()` 或 `reactive()`。
2. **WebGL 資源完整釋放**：在 `onBeforeUnmount` 必須執行 `cancelAnimationFrame`、`ResizeObserver.disconnect()`、`controls.dispose()` 與 `renderer.dispose()`。
3. **Three.js 右手座標系（Y-up）嚴格對齊後端**：
   * **長方體（`cuboid`）**：`length` ($L$) 沿 $X$ 軸、`height` ($H$) 沿 $Y$ 軸、`width` ($W$) 沿 $Z$ 軸。起點 $A = (0, 0, W)$（前左下），終點 $B = (L, H, 0)$（後右上）。
   * **路徑 ID 必須精確使用**：`'front_right'`、`'front_top'`、`'right_top'`（其中 `'right_top'` 對應 `['left', 'top']` 與等效 `['bottom', 'right']`）。
   * **平手高亮處理**：高亮最佳路徑時，必須讀取 `optimalPathIds` 陣列（支援正方體三路平手或正四角柱兩路平手），不可只判斷單一 `optimalPathId`。
   * **圓柱（`cylinder`）**：半徑 `radius` ($r$)、高 `height` ($h$)，預設 `arcFraction = 0.5`，側面展開為寬 $2\pi r$、高 $h$ 之長方形。
4. **3D 視覺清晰度**：背景採極淺灰白 `#F8FAFC` 配淡色格線地板；所有立體與展開面皆需加上深色外框線（`EdgesGeometry` + `LineSegments`）。

---

## 4. 專案目錄結構

```text
├── vite.config.ts                # 埠號 5173 + /api 與 /health 代理至 http://localhost:8787
├── src/
│   ├── contracts/
│   │   └── api.ts                # 後端提供之零依賴型別契約（唯讀，不可修改）
│   ├── services/
│   │   └── apiClient.ts          # 封裝 5 支後端 API + 統一 ApiErrorResponse 錯誤處理 + 離線降級 Mock
│   ├── three/
│   │   └── sceneController.ts    # 純 TS 封裝 Three.js 場景、長方體/圓柱展開與 10 種 SceneAction 執行器
│   ├── components/
│   │   ├── TopNavBar.vue         # 頂部列：形狀切換（長方體 / 圓柱）、5 階段探究進度條、後端連線狀態
│   │   ├── Scene3D.vue           # 左側 65%：掛載 sceneController + 底部懸浮鏡頭與展開進度工具列
│   │   ├── Sync2DPanel.vue       # 右上 35%：尺寸拉桿、三路徑比較、2D 展開圖 5x5 網格拼貼（NetCell）
│   │   ├── AiCoachPanel.vue      # 右下 65%：蘇格拉底 AI 教練、快捷回覆膠囊、SceneAction 執行回饋
│   │   └── ReportModal.vue       # 階段 5 概念總結：呼叫 /api/report/summary 呈現四大素養與個人化概念卡
│   └── App.vue                   # 全螢幕單頁 (h-dvh) 雙欄骨架、全域狀態與 LearningEvent 紀錄
```

---

## 5. 功能與 API 串接規格

### A. 整體版面（`App.vue`）
* 鎖定 `h-dvh w-screen overflow-hidden flex flex-col`，確保整頁不出現捲軸，僅右下角 `AiCoachPanel` 對話區內部捲動（各層 Flex/Grid 容器皆需加 `min-h-0`）。
* 12 欄響應式 Grid：電腦／橫向平板左側 8 欄為 `Scene3D.vue`，右側 4 欄上下分割為 `Sync2DPanel.vue` 與 `AiCoachPanel.vue`。
* 啟動時呼叫 `GET /health` 並在 `TopNavBar` 顯示目前後端狀態（`live` / `mock` / 離線）。

### B. 5 階段探究流程（對齊 `InquiryStage`）
頂部進度條嚴格對應 `api.ts` 之 `InquiryStage`：
1. `observe_3d`（觀察立體）
2. `select_net`（挑選／拼貼展開圖）
3. `unfold_compare`（展開與路徑比較）
4. `calculate_path`（畢氏定理建模）
5. `reflect`（反思與概念報告）

並提供「生成素養情境任務」按鈕，呼叫 `POST /api/challenge/generate`，將回傳的 `storyContext`、`inquiryTasks` 與 `dimensions` 載入畫面，並依序執行 `initialSceneActions`。

### C. 3D 場景控制器與 `SceneAction` 協議（`sceneController.ts` + `Scene3D.vue`）
* 底部懸浮工具列（觸控按鈕至少 `44×44px`）：
  * 鏡頭預設（對齊 `CameraPreset`）：`isometric`、`front`、`top`、`side`、`net_2d`
  * 展開進度滑桿（`unfoldProgress`: `0`～`1`）
  * 重設視角（`reset_view`）與尺寸標註開關（`toggle_dimension_labels`）
* **必須完整實作 `api.ts` 定義的 10 種 `SceneAction` 執行器**（收到 `coach/respond` 的 `sceneActions` 或 `challenge/generate` 的 `initialSceneActions` 時依序執行）：
  `set_unfold`、`select_unfold_mode`、`highlight_faces`、`highlight_edge`、`show_path`、`compare_paths`、`highlight_net_cells`、`focus_camera`、`toggle_dimension_labels`、`reset_view`。

### D. 2D 同步操作區（`Sync2DPanel.vue`）
* **長方體模式（`cuboid`）**：
  * `length`、`width`、`height` 三組拉桿（拖曳即時更新 3D，放開 `@change` 或 debounce 150ms 呼叫 `POST /api/geometry/analyze`）。
  * 顯示 `paths` 三條展開路徑資訊（依 `optimalPathIds` 高亮最佳路徑，支援平手標示）。
  * 內建「2D 展開圖拼貼」切換頁籤：提供可點擊之 `5×5` 網格，轉換為 `netCells: NetCell[]`（`{ row, col }`）送交 `POST /api/geometry/analyze`；依 `netValidation.overlappingCells` 標示橘紅重疊警示並同步觸發 3D 摺疊視覺化。
* **圓柱模式（`cylinder`）**：
  * `radius`、`height` 拉桿與 `arcFraction`（`0.5` 半圈 / `1.0` 全圈）切換，顯示 `unfoldedRect` 展開長方形與 `approx314Distance` / `exactDistance`。

### E. 蘇格拉底 AI 教練與學習報告（`AiCoachPanel.vue` + `ReportModal.vue`）
* 呼叫 `POST /api/coach/respond` 時，自動夾帶目前 `shape`、`dimensions`、`stage`、`sceneState`、`studentAttempt` 與 `conversationHistory`。
* 畫面分區呈現 `reply`、`guidingQuestion`、可選的 `formulaHintLatex`，並在輸入框上方渲染後端回傳的 `quickReplies` 快捷膠囊按鈕。
* 收到 `sceneActions` 時，自動執行（或提供「重播教練示範」按鈕）。
* 每次互動將結果記錄至 `events: LearningEvent[]`；進入 `reflect` 階段點擊「產生學習概念卡」時，呼叫 `POST /api/report/summary` 並以 `ReportModal.vue` 呈現 `competencyScores`、`conceptualTakeaway`、`strengths` 與 `nextChallengeRecommendation`。

---

## 6. 執行步驟與驗收標準

1. 初始化 Vue 3 + TypeScript + Vite + Tailwind CSS + Three.js 專案，確認 `src/contracts/api.ts` 已就位且未做任何修改。
2. 實作 `vite.config.ts` 與 `src/services/apiClient.ts`（當本地 `8787` 後端未啟動時，能優雅提示並提供型別相容的 Fallback Mock，確保單獨開前端也能展示）。
3. 實作 `src/three/sceneController.ts` 與五個 Vue 元件。
4. 執行以下指令驗證並修復所有錯誤：
   ```bash
   npm run typecheck
   npm run build
   ```
5. **最終驗收清單**：
   * 零 TypeScript 錯誤，且完全使用 `src/contracts/api.ts` 型別。
   * 長方體與圓柱皆可於 3D 旋轉、切換鏡頭並平滑調整展開進度 `0→1`。
   * 2D 網格可點選 6 格送出 `NetCell[]`，並正確呈現合法／重疊狀態。
   * AI 教練可正常收發對話、顯示 `quickReplies`，且 `sceneActions` 能實際驅動左側 Three.js 畫面。