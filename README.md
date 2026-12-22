# 規律｜一週排程與打卡

依照班表和課表自動排出一週的實驗室、讀書、健身、打球時間，每天打卡、看連續天數，週末回顧計畫和實際的落差。

## 在電腦上試跑
在這個資料夾打開終端機（檔案總管網址列輸入 `powershell` 按 Enter），執行：

```
python serve.py
```

再用瀏覽器打開 http://localhost:8080 。
沒有 Python 的話，可以改用 `npx serve`（需要先裝 Node.js）。

## 用 Claude Code 繼續開發
```
cd "$env:USERPROFILE\Desktop\habit-planner"
claude
```
Claude Code 會先讀 `CLAUDE.md`，裡面有專案說明和開發路線圖。可以直接跟它說「做路線圖的第 2 步」。

## 裝到 Android 手機
PWA 要放在 https 網址上才能安裝，最簡單的是 GitHub Pages（路線圖第 2 步）：
1. 把這個資料夾推到 GitHub 的一個 repo。
2. repo 的 Settings → Pages → Source 選 `main` 分支、根目錄。
3. 用手機 Chrome 打開 `https://你的帳號.github.io/repo名稱/`，右上選單 →「安裝應用程式」或「加到主畫面」。

## 資料
打卡紀錄只存在手機瀏覽器裡。換手機或清除瀏覽器資料前，到「設定 → 備份」先匯出。
