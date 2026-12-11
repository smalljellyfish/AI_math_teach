# AGENTS.md — `unfold-math-backend` 開發與前後端串接指南

本專案為「AI 立體展開與表面最短路徑探究學習網頁」（臺師大數學教育中心「AI 數學素養教學新進設計師競賽」）之獨立後端 API 服務，採用 **Node.js + TypeScript + Hono + Zod + `@google/genai` + Vitest**。

---

## 1. 常用開發指令

```bash
# 安裝依賴
npm install

# 建立環境變數設定（不填 GEMINI_API_KEY 亦可直接以高品質 Mock 引擎運行）
cp .env.example .env

# 啟動本地熱重載伺服器（預設 http://localhost:8787）
npm run dev

# 執行 TypeScript 嚴格型別與契約同步檢查
npm run typecheck

# 執行全部單元測試與 API 整合測試
npm test

# 編譯正式版並啟動
npm run build
npm run start
```

---

## 2. 核心架構與防幻覺規範

1. **確定性數學引擎優先（`src/math/`）**：
   - `cuboidEngine.ts`：計算長方體三條展開路徑（`front_right`、`front_top`、`right_top`）、平手判定（`optimalPathIds` / `hasTie`）、摺痕交點比例（`crossingRatio`）、LaTeX 公式，以及 2D 網格展開圖 3D 折疊重疊驗證（`validateCubeNet`）。
   - `cylinderEngine.ts`：計算圓柱側面展開路徑（預設半圓周 $\pi r$ 與高 $h$，同時提供 `Math.PI` 精確值與 $\pi \approx 3.14$ 近似值）及迷思對照距離。
   - `misconceptionRules.ts`：14 種確定性迷思分類器，絕不交由 LLM 判斷對錯或猜測數值。
2. **結構化輸出與自動降級（`src/ai/`）**：
   - `geminiClient.ts` 預設呼叫 `gemini-2.5-flash` 並使用 `responseMimeType: 'application/json'` + `responseSchema`，回傳後再經 `zod` 驗證與防爆雷二次審查（`containsSpoilerLeak`）。
   - 若未設定 `GEMINI_API_KEY`、`AI_MODE=mock`、連線逾時或 Schema 驗證失敗，一律自動無縫降級至 `mockCoach.ts`，並在 `meta.fallbackUsed` 標示。
   - `sceneActions` 永遠由確定性規則層提供，確保前端 Three.js 絕不收到非法場景指令。

---

## 3. 前後端型別契約與 Three.js 串接要點

### 3.1 零依賴前端型別檔
- 檔案位置：[`contracts/api.ts`](./contracts/api.ts)
- **鐵律**：`contracts/api.ts` 嚴禁 `import` 任何外部套件（不可引入 `zod`、`hono` 或 Node 內建模組）。修改 API 結構時，必須同步更新 `contracts/api.ts` 與 `src/schemas/apiSchemas.ts` 並執行 `npm run typecheck` 驗證雙向相容。

### 3.2 Three.js 右手座標系（Y-up）約定
- **長方體（`cuboid`）**：
  - `length` ($L$) 沿 $X$ 軸、`height` ($H$) 沿 $Y$ 軸、`width` ($W$) 沿 $Z$ 軸。
  - 起點 $A$ 位於前左下角 $(0, 0, W)$，終點 $B$ 位於後右上角 $(L, H, 0)$。
  - 三條路徑之對應兩股與摺痕交點：
    - `front_right`：兩股 $(L+W, H)$，共用「高 $H$」摺痕，`crossingRatio` $= \frac{L}{L+W}$
    - `front_top`：兩股 $(L, H+W)$，共用「長 $L$」摺痕，`crossingRatio` $= \frac{H}{H+W}$
    - `right_top`：兩股 $(W, L+H)$，共用「寬 $W$」摺痕，`crossingRatio` $= \frac{H}{L+H}$（對應 `['left', 'top']` 與等效 `['bottom', 'right']`）
  - **平手提醒**：正方體（$L=W=H$）三路皆最佳，正四角柱可能兩路平手；前端高亮最佳路徑時請讀取 `optimalPathIds` 陣列，而非只判斷單一 `optimalPathId`。
- **圓柱（`cylinder`）**：
  - 側面展開為寬 $2\pi r$、高 $h$ 之長方形。
  - 預設 `arcFraction = 0.5`（直徑對側），起點 `unfoldedRect.startPoint2D = (0, 0)`，終點 `unfoldedRect.endPoint2D = (πr, h)`。

### 3.3 `SceneAction` 驅動規則
前端收到 `coach/respond` 的 `sceneActions` 或 `challenge/generate` 的 `initialSceneActions` 後，請依陣列順序交給 Three.js 場景控制器執行（支援 `set_unfold`、`select_unfold_mode`、`highlight_faces`、`highlight_edge`、`show_path`、`compare_paths`、`highlight_net_cells`、`focus_camera`、`toggle_dimension_labels`、`reset_view`）。

---

## 4. API 端點速查

| Method & Path | 用途 | 說明 |
| :--- | :--- | :--- |
| `GET /health` | 服務與 AI 模式檢查 | 回傳目前 `aiMode`（`live` / `mock`）與模型名稱 |
| `POST /api/geometry/analyze` | 確定性幾何與展開圖檢核 | 零 LLM 延遲，供前端尺寸拉桿即時更新與 2D 展開圖重疊檢查 |
| `POST /api/coach/respond` | 蘇格拉底 AI 空間教練 | 回傳引導回覆、單一核心提問、確定性迷思診斷、`sceneActions` 與快捷回覆 |
| `POST /api/challenge/generate` | 108 課綱素養情境出題 | 先鎖定幾何尺寸與真值再生成情境題幹與三步驟探究任務 |
| `POST /api/report/summary` | 數學素養學習歷程報告 | 確定性統計正確率、迷思克服率與四大素養分數，並生成個人化回饋與教師建議 |

### 統一錯誤格式
所有 4xx/5xx 回應皆符合 `ApiErrorResponse`：
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "錯誤說明",
    "details": {}
  }
}
```

### CORS 與部署注意事項
- 本地開發預設允許 `http://localhost:5173`（Vite 預設埠號），可透過 `.env` 的 `ALLOWED_ORIGINS` 以逗號新增多組來源。
- `src/app.ts` 匯出標準 Web Fetch API 相容的 Hono `app`，可直接部署至 Vercel Functions 或 Cloudflare Workers；本地 Node.js 則由 `src/index.ts`（`@hono/node-server`）啟動。
