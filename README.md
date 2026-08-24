# NightDim

Windows / macOS 用のナイトモード常駐アプリです。
**OS の輝度下限よりさらに画面を暗くし**、同時に**暖色（オレンジ寄り）**へ調整します。

- 全ディスプレイに対応（モニタの抜き差し・解像度変更に自動追従）
- クリックは完全に素通しするので、操作の邪魔になりません
- トレイ／メニューバー常駐、グローバルショートカット、時刻スケジュール（フェード付き）

## 使い方

```bash
npm install
npm start
```

初回起動時に設定ウィンドウが開きます。以降はトレイ（macOS はメニューバー）の月アイコンから操作します。

### 配布用のビルド

```bash
npm run dist:win
```

```bash
npm run dist:mac
```

`dist/` に Windows は NSIS インストーラ、macOS は dmg が出力されます。
macOS 版は `LSUIElement` 指定で Dock に出ないメニューバーアプリになります。

### 自動ビルド（GitHub Actions）

`.github/workflows/build.yml` が、`main` への push・PR・手動実行のたびに Windows と macOS のインストーラをビルドし、Actions の成果物として 14 日間保存します。

`v` で始まるタグを push すると、さらに GitHub Release を作成してインストーラを添付します。

```bash
npm version patch && git push --follow-tags
```

出力されるファイル:

| プラットフォーム | ファイル | 備考 |
| --- | --- | --- |
| Windows | `NightDim Setup x.y.z.exe` | NSIS インストーラ（x64、約 99MB）。Windows on ARM では x64 エミュレーションで動作します |
| macOS | `NightDim-x.y.z.dmg` / `NightDim-x.y.z-arm64.dmg` | Intel / Apple Silicon それぞれの dmg |

**コード署名はしていません。** そのため初回起動時に Windows では SmartScreen の警告が、macOS では「開発元を確認できません」という警告が出ます。署名する場合は、Windows は `CSC_LINK` / `CSC_KEY_PASSWORD`、macOS は `CSC_LINK` / `CSC_KEY_PASSWORD` / `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` をリポジトリの Secrets に登録し、ワークフローの `CSC_IDENTITY_AUTO_DISCOVERY: false` と `package.json` の `build.mac.identity: null` を外してください。

### アイコンを作り直す

```bash
npm run icons
```

`scripts/make-icons.js` が依存パッケージなしで PNG を生成します。

## 操作

| 操作 | 既定のキー |
| --- | --- |
| オン / オフ | `Ctrl(⌘) + Alt(⌥) + N` |
| 明るく（+5%） | `Ctrl(⌘) + Alt(⌥) + ↑` |
| 暗く（−5%） | `Ctrl(⌘) + Alt(⌥) + ↓` |

**画面が暗すぎて操作できなくなった場合**でも、上記のショートカットかトレイメニューから必ず戻せます。
オーバーレイの合計不透明度は 96% で頭打ちになるため、完全な真っ暗にはなりません。

## 設定項目

| 項目 | 説明 |
| --- | --- |
| 明るさ | 5〜100%。OS の輝度スライダーを最小にした状態からさらに暗くできます |
| 色温度 | 1900K〜6500K。小さいほど暖色 |
| 色の効き具合 | 暖色フィルタの強さ。強いほど黒が少し浮きます（後述） |
| スケジュール | 開始・終了時刻と、切り替えにかける時間（0〜120分のフェード） |
| タスクバー / メニューバーも暗くする | オフにするとワークエリアのみを覆います |
| ログイン時に自動起動 | OS のログイン項目に登録します |

設定は `settings.json`（Windows: `%APPDATA%\NightDim\`、macOS: `~/Library/Application Support/NightDim/`）に保存されます。

## しくみと制約

各ディスプレイの上に、**クリックが素通りする半透明のフルスクリーンウィンドウ**を最前面（screen-saver レベル）で重ねています。
その中に 2 枚のレイヤーを置き、次の順で合成しています。

```
合成結果 = ( 画面 × (1 − tint.a) + tint色 × tint.a ) × (1 − dim.a)
```

- **減光レイヤー（dim）** … 純黒なので、黒は黒のまま画面全体を暗くできます
- **暖色レイヤー（tint）** … 白色点が指定した色温度になるよう、色と不透明度を `src/color.js` で計算しています

### 暖色にすると黒がわずかに浮きます

OS のウィンドウ合成は「通常合成」だけで、**乗算合成は使えません**。
そのため、白を暖色にしつつ黒を完全な黒に保つことは原理的に不可能です（Android のブルーライトフィルタも同じ制約を持っています）。

「色の効き具合」スライダーがこのトレードオフの調整つまみです。

- 100% … 白色点は正確に目標の色温度になるが、黒が最も強く浮く
- 0% … 黒は完全に保たれるが、暖色にならない（純粋な減光のみ）
- 既定の 65% あたりが実用的なバランスです

黒の浮きを一切許容できない場合は、ハードウェアのガンマランプ（Windows: `SetDeviceGammaRamp`、macOS: `CGSetDisplayTransferByFormula`）を使う実装が必要です。真の乗算になる代わりに、ネイティブモジュール（`koffi` など）への依存が増え、Windows 10 以降ではガンマ範囲の制限、HDR 有効時は無効化、といった環境依存の問題が出ます。本アプリは環境を選ばないオーバーレイ方式を採用しています。

### そのほか覚えておくとよい点

- 排他フルスクリーンのゲームや一部の DRM 保護された映像プレーヤーの上には重ねられないことがあります
- Windows のログイン画面／UAC のセキュアデスクトップ、macOS のログイン画面は暗くなりません
- オーバーレイはウィンドウ合成の一部なので、**画面全体のスクリーンショットや画面共有には写り込みます**（Windows 11 で確認済み）。特定ウィンドウだけを共有する場合は写りません

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `src/main.js` | メインプロセス。オーバーレイ管理、トレイ、IPC、ショートカット |
| `src/color.js` | 色温度 → RGB 変換と、2 レイヤーの計算 |
| `src/schedule.js` | 時刻からフェード係数を求める |
| `src/store.js` | 設定の読み書き |
| `src/overlay.html` | 画面に重ねるオーバーレイ本体 |
| `src/panel.html` / `panel.css` / `panel.js` | 設定ウィンドウ |
| `scripts/make-icons.js` | アイコン PNG の生成 |
