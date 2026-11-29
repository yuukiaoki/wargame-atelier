# wargame-atelier バックエンド設計書

作成日：2026-11-29（無料枠などの数値は同日に Cloudflare 公式ドキュメントで確認）

## 1. 目的と範囲

### 目的

- セーブデータを端末間で引き継げるようにする（iPhone ⇔ PC）。現状の localStorage 保存は端末・ブラウザごとに閉じており、これが最大の制約になっている。
- 『宰相』第1部の結果（現在は localStorage キー `oxenstierna.part1.result.v1` に保存）を、端末を問わず第2部へ引き継げるようにする。
- 将来の記録・ランキング、非同期対戦のための土台（認証とユーザー単位のデータ保存）を用意する。

### やること

- OAuth ログイン（パスワードは自前で持たない）
- セーブデータの保存・読込・一覧・削除の API
- 既存3ゲーム＋今後の新作（ポワティエ1356、ケーニヒグレーツ1866）への共通クライアント組み込み

### やらないこと

- ゲーム本体のサーバ化（ゲームは今まで通り静的サイトで完結させる）
- リアルタイム対戦、チャット、マッチング
- パスワード認証、メールアドレスによる登録
- ランキング・対戦記録の実装（スキーマの土台だけ用意し、実装は Phase 3 以降）

### 大原則

**バックエンドが落ちていても、ゲーム本体は今まで通り遊べること。** API は「あれば便利な追加機能」に徹し、ゲームの起動・プレイ・ローカル保存は API に依存させない。

## 2. 全体構成

```
[ iPhone / PC のブラウザ ]
        │
        │ ① ゲーム本体（静的 HTML/JS）
        ▼
GitHub Pages ──────────────── yuukiaoki.github.io/wargame-atelier/
        │
        │ ② セーブ同期・ログイン状態の確認（fetch、任意）
        ▼
Hono API（Cloudflare Workers）── https://<サブドメイン>.workers.dev
        │                （または独自ドメインの api.〜）
        ├── D1（SQLite）… users / sessions / saves
        │
        │ ③ ログイン時だけ OAuth 通信
        ▼
GitHub / Google の認可サーバ
```

- フロント（GitHub Pages）と API（Workers）は**別オリジン・別サイト**になる。これが認証設計（§4）の要点になる。
- API が応答しない場合、フロントは自動で「ローカル保存のみ」モードに落ちる（§9）。

## 3. 技術選定と根拠

| 要素 | 選定 | 根拠 |
|---|---|---|
| フレームワーク | Hono | Workers を第一の実行環境として設計された軽量フレームワーク。CORS（`hono/cors`）、Cookie、JWT 等の標準部品が揃う |
| 実行環境 | Cloudflare Workers（無料プラン） | 無料枠が個人利用に十分大きく、サーバ管理が不要。デプロイは Wrangler CLI |
| DB | Cloudflare D1（SQLite） | Workers と同一基盤で運用が一本化できる。セーブは小規模な JSON で、リレーショナルな複雑さは不要だが、ユーザー単位の管理には SQL が扱いやすい |
| OAuth 実装 | `@hono/oauth-providers`（Hono 公式ミドルウェア集 honojs/middleware の一部）または `arctic` | 前者は GitHub／Google 対応が数行で済む。後者は認可コード＋PKCE の流れを自分で制御でき、セッション発行方式を自由に設計できる。本設計の「受け渡しコード方式」（§4）を素直に実装できるのは `arctic` 型の自前フロー。**推奨は arctic ＋ 自前セッション** |
| セッション | 独自の不透明トークン（D1 に保存） | 失効（ログアウト、端末紛失時）が即座に効く。JWT は失効管理が弱いため本用途では採らない |

### 無料枠（2026-11-29 に公式ドキュメントで確認）

Workers Free プラン：

- リクエスト **100,000 回/日**（アカウント全体、00:00 UTC リセット。超過時は Error 1027 で停止し、課金は発生しない）
- CPU 時間 **10 ms/リクエスト**（認証処理を含む API でも、D1 クエリ数回＋トークン検証程度なら収まる想定。ただし OAuth のトークン交換は外部通信待ちであり CPU にはほぼ算入されない）
- サブリクエスト 50 回/実行
- Workers Logs：200,000 イベント/日、保持 3 日

D1（Workers Free）：

- 読み取り **500 万行/日**、書き込み **10 万行/日**（超過すると当日中はクエリが失敗する）
- ストレージ **合計 5 GB**、データベースは 10 個まで、1 DB あたり最大 500 MB
- 1 回の Worker 実行あたりのクエリ数 50 まで
- Time Travel（ポイントインタイム復旧）保持 7 日

想定利用量：個人利用では 1 プレイあたりの API 呼び出しは数回〜数十回、セーブ書き込みも数行規模。無料枠に対して桁違いに小さい。

出典：

- Workers 制限：https://developers.cloudflare.com/workers/platform/limits/
- Workers 料金・無料枠：https://developers.cloudflare.com/workers/platform/pricing/
- D1 料金・無料枠：https://developers.cloudflare.com/d1/platform/pricing/

## 4. 認証設計

### 4.1 前提となる問題：フロントと API が別サイト

- フロント：`yuukiaoki.github.io`（GitHub Pages）
- API：`<名前>.workers.dev`（Workers の既定ドメイン）

両者は登録ドメインが異なる「別サイト」になる。このため、API の Cookie をフロントからの fetch で使うには `SameSite=None; Secure` が必須になるが、**Safari（iPhone）の ITP はサードパーティ Cookie を強く制限**しており、主利用端末が iPhone である本プロジェクトでは Cookie 方式は不安定になる。

### 4.2 方式比較

| 方式 | 仕組み | 長所 | 短所 | 判定 |
|---|---|---|---|---|
| A. Cookie（SameSite=None） | API ドメインの Cookie でセッション管理 | ブラウザ標準の動き | Safari ITP で不安定。CSRF 対策が別途必要 | ✕ 採らない |
| B. Authorization ヘッダ（Bearer トークン） | トークンをフロントの localStorage に保持し、`fetch` のヘッダで送る | 別サイトでも確実に動く。CSRF の実害がほぼない | トークン保管が localStorage になる（XSS には弱いが、配信物は自作の静的ファイルのみでリスクは限定的） | **◎ 推奨** |
| C. 独自ドメインで同一サイト化 | フロントを `games.<独自ドメイン>`（GitHub Pages へ CNAME）、API を `api.<独自ドメイン>` に置く | 同一サイトになるため Cookie（SameSite=Lax）が使え、最も素直 | 独自ドメインの取得・維持が必要 | ○ ドメインを持つなら有力 |

### 4.3 推奨フロー（方式 B）

ログインの受け渡しに、短命の「受け渡しコード」を使う（長い有効期間のトークンを URL に載せないため）。

1. ゲーム画面の「ログイン」ボタンを押すと、API の `GET /auth/github/login` へ遷移する
2. API は `state` を生成して一時 Cookie（API ドメイン内のみで使うので問題なし）に保存し、GitHub の認可画面へリダイレクトする
3. ユーザーが認可すると API の `GET /auth/github/callback` に戻る。API は `state` を検証し、認可コードをトークンに交換し、ユーザー情報を取得して users テーブルを作成／更新する
4. API はセッションを発行し（DB にはハッシュのみ保存）、**60 秒有効・1 回限りの受け渡しコード**を発行して、フロントへリダイレクトする：`https://yuukiaoki.github.io/wargame-atelier/?login_code=XXXX#...`（コードは URL フラグメント側に載せ、サーバへ送られない形にする）
5. フロント JS が `POST /auth/exchange` にコードを送り、セッショントークンと交換して localStorage に保存する
6. 以後の API 呼び出しは `Authorization: Bearer <トークン>` で行う

セッション仕様：

- トークンは 256 bit のランダム値。DB には SHA-256 ハッシュのみ保存する（DB が漏れてもトークン自体は漏れない）
- 有効期限 30 日、利用のたびに延長するスライディング方式
- ログアウト時はそのセッション行を削除し、即時失効させる
- Google を使う場合も同じ流れ（認可コード＋PKCE）

### 4.4 独自ドメイン案（方式 C の具体化）

独自ドメインを Cloudflare に載せられる場合は、次の構成が可能で、Cookie 方式に切り替えられる：

- `games.<ドメイン>` → GitHub Pages（CNAME、カスタムドメイン設定）
- `api.<ドメイン>` → Workers（Custom Domain / Route）

この場合も当面は方式 B のままで問題なく、移行は後からでも可能。**ドメインの有無で API の基本設計は変えない**（変わるのはホスト名と、将来 Cookie 化できる余地だけ）。

## 5. API 設計

ベース URL：`https://<apiホスト>`、パスは `/api` と `/auth` から始める。レスポンスは JSON。エラーは `{ "error": { "code": "...", "message": "..." } }` 形式で統一する。

### 5.1 認証系

| メソッドとパス | 認証 | 内容 |
|---|---|---|
| `GET /auth/github/login` | 不要 | GitHub 認可へリダイレクト（`state` 発行）。Google 版は `/auth/google/login` |
| `GET /auth/github/callback` | 不要 | 認可コードを受け取り、ユーザー作成＋セッション発行＋受け渡しコード付きでフロントへリダイレクト |
| `POST /auth/exchange` | 不要 | 受け渡しコード（60 秒・1 回限り）をセッショントークンに交換。レスポンス：`{ "token": "...", "expires_at": "...", "user": { "display_name": "..." } }` |
| `POST /auth/logout` | 必要 | 現在のセッションを失効 |
| `GET /api/me` | 必要 | 自分のユーザー情報（表示名、プロバイダ、作成日）を返す。ログイン状態の確認用 |

### 5.2 セーブ系

セーブは「ゲーム ID × スロット」で管理し、payload の中身はサーバでは解釈しない。

| メソッドとパス | 認証 | 内容 |
|---|---|---|
| `GET /api/saves?game=<game_id>` | 必要 | 自分のセーブ一覧（メタ情報のみ。payload は含めない）。`game` 省略時は全ゲーム分 |
| `GET /api/saves/:game_id/:slot` | 必要 | セーブ本体（payload を含む）を取得 |
| `PUT /api/saves/:game_id/:slot` | 必要 | セーブを保存（新規・上書き共通）。リクエスト：`{ "title": "任意の表示名", "payload_version": 1, "payload": { ...ゲーム側 JSON... } }` |
| `DELETE /api/saves/:game_id/:slot` | 必要 | セーブを削除 |

| 項目 | 値 |
|---|---|
| `game_id` | フォルダ名と一致させる：`okehazama-1560`、`thirty-years-war-1630`、`oxenstierna`、将来の `poitiers-1356`、`koniggratz-1866` |
| `slot` | ゲーム側が決める自由な文字列（英数字・ハイフン、32 字まで）。例：`autosave`、`slot1`、`part1-result` |
| payload 上限 | 1 セーブあたり 512 KB（D1 の行サイズ上限 2 MB に対して余裕を持たせる） |
| スロット数の目安 | 1 ゲームあたり 20 件程度を上限として API で制限 |

### 5.3 バージョニング方針

- **payload の中身のバージョンはゲーム側が管理する。** `payload_version` はゲーム側 JSON の形式バージョン（例：`oxenstierna.part1.result.v1` の「v1」に相当する整数）で、サーバは保存と返却だけを行う
- 形式変更時の移行（マイグレーション）はゲーム側 JS が読込時に行う。サーバ側で変換はしない
- API 自体のバージョンは、当面はパスに含めず、破壊的変更が必要になった時点で `/api/v2` を併設する方針とする（個人利用で利用者は自分だけのため、過剰な互換維持はしない）

### 5.4 ヘルスチェック

| メソッドとパス | 認証 | 内容 |
|---|---|---|
| `GET /api/health` | 不要 | `{ "ok": true }` を返す。フロントの「API が生きているか」判定と、障害確認用 |

## 6. DB スキーマ（D1 / SQLite）

```sql
-- ユーザー（OAuth プロバイダの識別子で一意）
CREATE TABLE users (
  id               TEXT PRIMARY KEY,            -- UUID
  provider         TEXT NOT NULL,               -- 'github' | 'google'
  provider_user_id TEXT NOT NULL,               -- プロバイダ側のユーザーID（GitHub の数値ID等）
  display_name     TEXT,                        -- 表示名（プロバイダから取得）
  avatar_url       TEXT,
  email            TEXT,                        -- 取得できた場合のみ保存（最小化のため任意）
  created_at       TEXT NOT NULL,               -- ISO 8601 (UTC)
  last_login_at    TEXT,
  UNIQUE (provider, provider_user_id)
);

-- セッション（トークン自体は保存せずハッシュのみ）
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,                -- SHA-256(トークン) の hex 文字列
  user_id      TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- ログイン受け渡しコード（60秒・1回限り）
CREATE TABLE login_codes (
  code_hash  TEXT PRIMARY KEY,                  -- SHA-256(コード) の hex 文字列
  user_id    TEXT NOT NULL REFERENCES users(id),
  session_token_hash TEXT NOT NULL,             -- 紐づくセッション
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- セーブデータ
CREATE TABLE saves (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL REFERENCES users(id),
  game_id         TEXT NOT NULL,                -- 'oxenstierna' 等
  slot            TEXT NOT NULL,                -- 'part1-result' 等
  title           TEXT,                         -- 表示名（任意）
  payload         TEXT NOT NULL,                -- ゲーム側 JSON をそのまま格納（サーバは解釈しない）
  payload_version INTEGER NOT NULL DEFAULT 1,   -- ゲーム側の形式バージョン
  byte_size       INTEGER NOT NULL,             -- payload のバイト数（上限チェックと一覧表示用）
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (user_id, game_id, slot)
);
CREATE INDEX idx_saves_user_game ON saves(user_id, game_id);
```

Phase 3 用の土台（今回は作成しない）：対戦・スコア記録用の `results` テーブル（user_id、game_id、結果 JSON、played_at）を同じ流儀で追加できる。ランキングは results の集計で実現する想定。

## 7. 既存3ゲームへの組み込み方針

### 7.1 現状（実装を確認した実在のキー）

| キー | 使っている場所 | 内容 |
|---|---|---|
| `okehazama1560.sound` | 3 本すべての `js/sound.js`（LS_KEY。コードがコピー共通のため全ゲームで同じキー） | サウンド ON/OFF 設定（`"1"` = オン） |
| `oxenstierna.part1.result.v1` | `games/oxenstierna/js/game.js` の `saveResult()` | 『宰相』第1部の最終結果 JSON（score、rank、breakdown、treasury、trust、people、cohesion、areas 等。第2部への引き継ぎ用） |

なお、現状では**どのゲームにも途中セーブ機能はない**（保存されるのは音設定と『宰相』の結果のみ）。したがって「セーブ同期」の実現には、ゲーム側に状態のシリアライズ追加が必要なゲームがある（§7.3）。

### 7.2 共通クライアント

- `shared/js/cloud-save.js` を新設し、各ゲームは `<script>` で読み込む（ビルド不要の現行構成に合わせ、素の JS で書く）
- 役割：ログイン状態の保持（トークンは localStorage キー `wargame-atelier.auth.v1`）、`exchange` 処理、セーブの GET/PUT/DELETE ラッパ、API 障害時の自動フォールバック
- API のベース URL はこのファイル内の定数 1 か所に集約する（ホスト名が決まったら差し替えるだけにする）
- 各ゲームのエンジン（`js/game.js`）には最小限のフックだけを足す。ゲームロジックは API を知らない形を保つ

### 7.3 ゲーム別の組み込み

| ゲーム | 組み込み内容 |
|---|---|
| 『宰相』 | 最優先。`saveResult()` で localStorage に書くのに加えて、ログイン済みなら `PUT /api/saves/oxenstierna/part1-result` にも保存する。第2部（未制作）は起動時に API → localStorage の順で結果を探す |
| 桶狭間 1560 | 途中セーブ機能が未実装のため、Phase 2 では対象外とするか、状態シリアライズを追加してから同期対象にする（要判断。まず『宰相』で型を作る） |
| 三十年戦争 1630–32 | 同上 |
| 音設定（`okehazama1560.sound`） | 端末ごとの好みの問題であり、同期対象にしない（現状のまま） |

### 7.4 localStorage との併用・移行方針

- **localStorage は常に「一次保存」として残す。** API はその複製・引き継ぎ先という位置づけにし、既存キーの意味と形式は変えない
- ログイン時：ローカルにあってクラウドにないセーブはアップロードを提案（自動で上書きはしない）
- 競合時（両方にあり内容が違う場合）：`updated_at` の新しい方を正とし、古い方は上書き前に確認を出す。自動マージはしない
- ログアウトしてもローカルのセーブは消さない

## 8. セキュリティ考慮事項

- **CSRF**：Bearer ヘッダ方式のため、Cookie 起因の CSRF は原理的に発生しない。OAuth フローの `state` 検証は必須とする。将来 Cookie 方式（方式 C）に移る場合は SameSite と Origin 検証を併用する
- **トークン保管**：セッショントークンは DB にハッシュのみ保存。フロントでは localStorage に保存する（XSS リスクはあるが、配信物は自作の静的ファイルのみで、外部スクリプトを読み込まない現行方針を維持することで抑える）。受け渡しコードは 60 秒・1 回限りとし、URL フラグメントで渡す（サーバログや Referer に残らない）
- **CORS**：許可 Origin は `https://yuukiaoki.github.io` のみに限定する（独自ドメイン採用時はそのオリジンに差し替え／追加）
- **レート制限**：認証系エンドポイントとセーブ書き込みに簡易制限を設ける（D1 のカウンタ、または Cloudflare 側のレート制限ルールの併用）。個人利用規模では過剰な装備は不要だが、ログイン試行の無制限化だけは避ける
- **個人情報の最小化**：保存するのはプロバイダのユーザー ID、表示名、アバター URL のみを基本とし、メールアドレスは取得できても保存しない選択も可能にする（§6 では任意項目とした）。プロバイダのアクセストークンは保存しない（ログイン時のユーザー情報取得にだけ使い、破棄する）
- **認可**：すべてのセーブ操作は「自分のデータのみ」を SQL の `user_id` 条件で強制する。他人のセーブの存在自体を返さない
- **シークレット管理**：OAuth の client secret は Wrangler の secret（`wrangler secret put`）で管理し、コードやリポジトリに含めない

## 9. デプロイと運用

### デプロイ手順の概要

1. Cloudflare アカウントで D1 データベースを作成（`wrangler d1 create wargame-atelier`）
2. スキーマを適用（`wrangler d1 migrations apply`、マイグレーションファイルは API プロジェクト内に保管）
3. OAuth アプリを登録：GitHub の Settings → Developer settings → OAuth Apps で、コールバック URL に `https://<apiホスト>/auth/github/callback` を設定し、client id / secret を取得
4. シークレットを登録（`wrangler secret put GITHUB_CLIENT_SECRET` 等）
5. デプロイ（`wrangler deploy`）。API のコードは wargame-atelier とは別フォルダ（例：`~/workspace/wargame-atelier-api/`）で管理し、このリポジトリ（静的サイト）には含めない

### 運用

- コスト：想定利用量では無料枠内（§3）。超過しても課金ではなく当日停止（リクエストは 00:00 UTC リセット、D1 は日次枠リセット）で、**金銭的な事故は起きない設計**
- ログ：Workers Logs（無料枠は保持 3 日）で十分。エラー時はフロント側にも「同期できませんでした（ローカルには保存済み）」と表示する
- バックアップ：D1 の Time Travel（7 日）＋、必要に応じて `wrangler d1 export` で SQL を手元に落とせる

### 障害時のフォールバック

- フロントは API 呼び出しにタイムアウト（例：5 秒）を設け、失敗したら黙ってローカル保存のみで続行する
- ログイン状態が確認できない場合も、ゲームの起動・プレイは一切妨げない
- API が落ちている間に行ったセーブは localStorage に残り、復旧後のログイン時にアップロードできる（§7.4）

## 10. 段階導入計画

### Phase 1：基盤＋認証

- API プロジェクトの雛形、D1 スキーマ適用、GitHub OAuth ログイン一連（login → callback → exchange → /api/me → logout）の実装
- ポータル（`index.html`）にログイン状態表示とログイン／ログアウトボタンを設置して動作確認する（ゲーム本体にはまだ触らない）

### Phase 2：セーブ同期

- `shared/js/cloud-save.js` を作成し、『宰相』の第1部結果（`oxenstierna.part1.result.v1`）をクラウド保存・読込できるようにする（第2部制作時の受け口もこの形に合わせる）
- 桶狭間・三十年戦争への展開は、両ゲームへの途中セーブ機能の追加とセットで別途判断する
- 新作2本（ポワティエ、ケーニヒグレーツ）は、最初から cloud-save 前提で設計する

### Phase 3：記録・対戦の土台（実装は将来）

- `results` テーブルの追加、対戦・クリア記録の保存、ランキング表示
- 非同期対戦（相手のセーブ／記録を参照する形式）の検討

## 11. 未決定事項（ユーザー判断が必要な点）

- [ ] **Cloudflare アカウントの有無**：持っていなければ新規作成が必要（Workers/D1 の利用前提）
- [ ] **独自ドメインの有無と採用可否**：持っていれば方式 C（Cookie 方式・同一サイト化）の余地がある。なければ workers.dev ドメインで開始する
- [ ] **OAuth プロバイダの選択**：GitHub のみ／Google のみ／両方。当面は GitHub のみで十分（日常的に使っているアカウントであり、OAuth アプリ登録も簡単）。Google は後付け可能
- [ ] **API のホスト名**：workers.dev のアカウントサブドメイン名（Cloudflare 登録時に決まる／変更可否は登録時に確認）
- [ ] **利用者の範囲**：自分専用とするか、他人もログイン可能にするか。自分専用なら、許可する provider_user_id のホワイトリスト方式にするのが安全
- [ ] **メールアドレスを保存するか**：最小化の観点では「保存しない」が無難（§8）。表示名だけで実用上の問題はない
- [ ] **桶狭間・三十年戦争に途中セーブ機能を追加するか**（§7.3）：追加しない場合、この 2 本はセーブ同期の対象外のままになる
- [ ] **セーブ上限の最終値**：1 セーブ 512 KB、1 ゲーム 20 スロットという目安でよいか

---

## 設計の要点（まとめ）

- 本体は静的のまま、Hono（Workers）＋ D1 の小さな API が「認証＋セーブ」だけを担い、API が落ちてもゲームは遊べる
- 認証は OAuth（GitHub 推奨）に寄せ、パスワードは持たない。フロントと API が別サイトになるため、Cookie ではなく Bearer トークン方式とし、ログイン受け渡しは 60 秒・1 回限りのコードで行う
- セーブは game_id × slot で汎用管理し、payload の中身とバージョンはゲーム側が管理する（新作にもそのまま使える）
- 想定利用量は無料枠（Workers 10 万リクエスト/日、D1 読み 500 万行/日・書き 10 万行/日・5 GB）に対して桁違いに小さく、超過しても課金ではなく当日停止で済む

---

## 追記：Phase 1 実装に伴う設計差異（2026-11-29）

Phase 1（基盤＋認証＋セーブ API）を `backend/` フォルダに実装した際の、本書との差異を記録する。本文の他の部分は書き換えていない。

1. **API コードの配置**：§9 では API を別フォルダ（例：`~/workspace/wargame-atelier-api/`）で管理する想定だったが、実装は本リポジトリ内の `backend/` に配置した（ユーザー指示による）。静的サイト側のファイルとは分離されており、デプロイは `backend/` で `wrangler deploy` を実行する。
2. **セッションの発行タイミング**：§6 の `login_codes.session_token_hash` は実装では設けていない。トークンのハッシュのみを保存する原則では、callback 時点で発行したセッションの生トークンを exchange 時点で返却できないため、**セッションは `/auth/exchange` の処理時点で発行する**方式に変更した。`login_codes` は user_id と有効期限のみを持ち、コード消費と同時にセッションを作成する。セキュリティ特性（コード 60 秒・1 回限り、トークンはハッシュのみ保存、30 日スライディング）は変わらない。
3. **OAuth state の検証**：§4.3 の「state を一時 Cookie に保存」に加え、state 自体に HMAC 署名（`<nonce>.<署名>` 形式）を付け、Cookie が使えない環境でも改ざん検証が効くようにした。Cookie が存在する場合は nonce の一致も必須とする。
4. **メールアドレス**：§6 で任意項目としていた `users.email` は、ユーザー決定（保存しない）により常に NULL とし、列のみ残している。GitHub のメール取得用スコープも要求しない。
5. **未決定事項の確定内容**（§11 への回答）：Cloudflare アカウントあり／独自ドメインなし（workers.dev 運用）／OAuth は GitHub のみ／利用範囲は自分専用で `ALLOWED_GITHUB_USER_IDS` によるホワイトリスト方式／セーブ上限は 1 件 512 KB・1 ゲーム 20 スロット（§5.2 の目安どおり）。
6. **配置の再変更**（2026-11-29）：上記 1 の配置はその後のユーザー決定により変更され、バックエンドは独立リポジトリ `yuukiaoki/wargame-atelier-backend`（ローカル：`~/workspace/wargame-atelier-backend/`）へ分離された。wargame-atelier 側にバックエンドのコードは残っていない（本書のみ）。§9 の当初想定（別フォルダで管理）に沿う形になった。
