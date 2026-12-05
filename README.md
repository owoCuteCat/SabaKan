<p align="center">
  <img src="resources/icon.png" width="96" alt="" />
</p>

<h1 align="center">SabaKan</h1>

<p align="center">
  誰でもかんたんに、自分の PC で Minecraft（Java 版）サーバーを立てられる Windows アプリ<br />
  A Windows app that lets anyone host a Minecraft: Java Edition server on their own PC
</p>

## できること

- バニラ / Fabric / Forge / NeoForge のサーバーを、種類とバージョンを選ぶだけで作成（1.16.5〜最新）
- Java の自動導入。Java のことを知らなくても大丈夫
- 家の外の友達とつなぐ：UPnP の自動ポート開放、playit.gg の設定手順の案内、外から入れるかの確認
- Mod の検索・導入・更新を Modrinth から。前提 Mod も自動で入る
- サーバーで使えないクライアント専用 Mod を自動ではじく。起動する前に、足りない前提 Mod を知らせる
- Modrinth の Mod パック（.mrpack）からサーバーを作成。サーバーパック（zip）の取り込み、友達用 .mrpack の書き出し
- Mod を zip にまとめて、ギガファイル便などで友達に送れる（CurseForge の Mod も）
- バックアップと復元（自動・停止したとき・手動）、異常終了したときの自動再起動
- 止まった原因を表示し、「空いているポートに変える」「足りない Mod を入れる」などのボタンで直せる
- アプリの自動アップデート
- 日本語 / English、ライト / ダークモード

## 開発する人へ

必要なもの：[Node.js](https://nodejs.org/)（LTS 版）、Git、Windows 10 / 11

```powershell
npm install      # 初回だけ
npm run dev      # 開発モードで起動（保存すると画面が自動で更新される）
```

| コマンド            | 内容                                            |
| ------------------- | ----------------------------------------------- |
| `npm run dev`       | 開発モードで起動                                |
| `npm test`          | テスト                                          |
| `npm run lint`      | コードのチェック                                |
| `npm run typecheck` | 型のチェック                                    |
| `npm run format`    | コードの整形                                    |
| `npm run build:win` | Windows 用インストーラーを `dist/` に作る       |
| `npm run icons`     | `resources/icon.svg` からアイコン画像を作り直す |

### リリースの手順

1. `package.json` の `version` を上げる
2. `git tag v0.1.0` → `git push --tags`
3. GitHub Actions がインストーラーを作り、Releases に下書きを作る
4. 下書きを確認して「Publish release」

## 「Windows によって PC が保護されました」と出たら

SabaKan は無料で配布しているため、有料のコード署名をしていません。そのため初回起動時に Windows SmartScreen の警告が出ることがあります。

「詳細情報」→「実行」を押すと起動できます。

## ライセンス

[MIT](LICENSE)

---

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
Minecraft 公式の製品ではありません。Mojang および Microsoft が承認・関与しているものではありません。
