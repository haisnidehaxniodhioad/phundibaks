/**
 * app.js ― 画面の組み立てと操作
 * 画面は4つ: ログイン → ホーム → トレーニング中 → 終了（保存）。保存のあとはコンディションの記録へ（condition.js・v33）
 * ほかに、体組成レポート（body.js）、自分のメニューの作成（mymenu.js）、スタッフ画面（staff.js）がある。
 * 状態はすべて S にまとめ、変わるたびに該当する画面を描き直す。
 * v20：見た目を Claude Design のレイアウト案 2a（やわらか）に変更。画面の下のバー（タブ・タイマー・保存ボタン）は dock.js、
 *      アイコンは icons.js。色や形は style.css の :root（--color-…）でまとめて変えられる。
 * トレーニング中の記録（draft）は端末に一時保存するので、画面を閉じても続きから再開できる。
 */
// アプリの版（画面の右上やログイン画面に表示される。更新が反映されたかの確認に使う）
var APP_VERSION = 'v110 2026-12-09';
// 利用者に見せるアプリの名前（v59）。config.js の APP_NAME は変えずに残し、画面の表示にはこちらを使う
var BRAND = 'RIKKIO CORE';   // v103：アプリの名前（ログイン画面の見出し）。ロゴの「RIKKIO」（チーム名）は変えない
/** v97：ロゴ（assets/logo）。v105：アプリのロゴ「RC｜RIKKIO CORE」に置きかえた（ファイル名は同じ）
 *   kind: 'frame'（フレーム型）か 'plain'（横型）。昼の色（白い地用）は logo-…purple.svg、夜の色（濃い地用）は logo-…white.svg（CSS の .logo-pair で切りかえる）
 *   icon.svg は RC のシンボル（スタッフ画面のタブレット幅の左上） */
var LOGO_VER = '105';
function logoHtml(kind, cls) {
  var f = kind === 'frame' ? 'logo-frame-' : 'logo-';
  return '<span class="logo-pair' + (cls ? ' ' + cls : '') + '"><img class="on-light" src="assets/logo/' + f + 'purple.svg?v=' + LOGO_VER + '" alt="RIKKIO CORE" onerror="logoErr(this)">' +
    '<img class="on-dark" src="assets/logo/' + f + 'white.svg?v=' + LOGO_VER + '" alt="" aria-hidden="true" onerror="logoErr(this)"></span>';
}
/** v97b：ロゴの画像が読めないとき。①GitHub で assets/logo フォルダに入らず、index.html と同じ場所に置かれた場合はそちらを読む
 *   ②それでも読めなければ、くずれた代わりの文字ではなく「RIKKIO」の文字を出す */
function logoErr(img) {
  if (!img.getAttribute('data-retry')) {
    img.setAttribute('data-retry', '1');
    img.src = img.getAttribute('src').replace('assets/logo/', '');
    return;
  }
  img.onerror = null;
  var pair = img.closest('.logo-pair');
  if (pair && !pair.querySelector('.logo-text')) pair.innerHTML = '<span class="logo-text">' + esc(BRAND) + '</span>';
  else if (!pair) img.style.display = 'none';
}
try { new Image().src = 'assets/logo/logo-purple.svg?v=' + LOGO_VER; } catch (e) {}   // 印刷のときにすぐ出るように先に読んでおく
// 記録し忘れた日の分を、何日前まで遡って入力できるか（v26）。Apps Script の 設定.gs の MAX_BACKDATE_DAYS と同じ数字にする
var MAX_BACKDATE_DAYS = 3;
var S = { token: null, home: null, draft: null, view: 'loading', tab: 'home' };   // tab：ホームの中のタブ（'home' / 'training'。v60）
var app = document.getElementById('app');

// ---------------- 共通の小さな道具 ----------------
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function msgHtml(type, text) { return text ? '<div class="msg ' + type + '">' + esc(text) + '</div>' : ''; }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function saveDraft() { if (S.draft) Store.set('draft', S.draft); else Store.remove('draft'); }
/** n日前の日付の表示（「10月27日（火）」）。n=0 は今日 */
function backdateLabel(n) {
  var d = new Date(); d.setDate(d.getDate() - n);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + '日月火水木金土'.charAt(d.getDay()) + '）';
}
function backdateWord(n) { return ['今日', '昨日', 'おととい', '3日前'][n] || n + '日前'; }
/** 新しく始めたトレーニングに「何日前の分か」を付ける（ホームで「記録し忘れた日の分」を選んでいたとき） */
function applyBackdate(dr) {
  if (S.backdate) { dr.backdate = S.backdate; S.backdate = 0; }
  return dr;
}
function latestOf(name) { return (S.home && S.home.latest && S.home.latest[name]) || null; }

// ---------------- 起動 ----------------
function init() {
  S.token = Store.get('token', null);
  S.draft = Store.get('draft', null);
  if (S.token) loadHome(); else renderLogin();
}

// ---------------- ログイン ----------------
function renderLogin(error) {
  S.view = 'login';
  // coachTop … ここにコーチ（アバター）が大きく出る（dock.js が移動する）
  app.innerHTML =
    '<div class="login">' +
    '<div class="login-hero"><span id="coachTop" class="coach-top coach-login"></span>' +
    '<div class="bubble bubble-center"><i>おかえり！IDとPINを入れてね。</i></div>' +
    '<h1 class="login-logo">' + logoHtml('plain') + '</h1></div>' +   // v105：横型ロゴ（keke さんの決定）。読めないときは logoErr が「RIKKIO CORE」の文字にする
    '<label for="lid">ID（英字と数字の6文字）</label><input id="lid" class="input-pill input-id" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="12" autocomplete="username" placeholder="例：K7M2QX">' +
    '<label for="lpin">PIN（6けたの数字）</label><input id="lpin" class="input-pill input-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password">' +
    msgHtml('error', error) +
    '<button class="btn btn-pill big block" data-act="login">ログイン</button>' +
    '<p class="muted small center">PINを忘れたときは、スタッフに聞いてね。<br>一度ログインすると、しばらくはこの端末で入力しなくて大丈夫。</p>' +
    '<p class="ver">' + esc(APP_VERSION) + '</p></div>';
}

/**
 * この端末の情報（v53）。ログインのときに送り、管理者が「スマホ・タブレット・PCで何台ログインしているか」を見られるようにする
 *   type：スマホ／タブレット／PC、os・br：OSとブラウザの名前、did：この端末の番号（はじめてのときに作って端末に保存）
 *   ※ 名前や場所などの個人の情報は送らない
 */
function deviceInfo() {
  var ua = navigator.userAgent || '', touch = (navigator.maxTouchPoints || 0) > 1;
  var ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch);   // iPadOS は Mac と同じ名前を名乗るので、タッチで見分ける
  var type = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) || /Tablet|Kindle|Silk/.test(ua) ? 'タブレット'
    : /iPhone|iPod|Android|Mobile/.test(ua) ? 'スマホ' : 'PC';
  var os = ipad ? 'iPadOS' : /iPhone|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  var br = /Line\//.test(ua) ? 'LINE' : /Instagram/.test(ua) ? 'Instagram' : /EdgiOS|Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung'
    : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  if (navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) br += (br ? '・' : '') + 'ホーム画面';
  var did = Store.get('deviceId', '');
  if (!/^[A-Za-z0-9]{8,40}$/.test(did)) {
    did = ''; var c = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var r = new Uint32Array(20); try { crypto.getRandomValues(r); } catch (e) { for (var i = 0; i < 20; i++) r[i] = Math.random() * 1e9; }
    for (var j = 0; j < 20; j++) did += c[r[j] % c.length];
    Store.set('deviceId', did);
  }
  return { type: type, os: os, br: br, did: did };
}

function doLogin() {
  var id = document.getElementById('lid').value.normalize('NFKC').replace(/\s/g, '').toUpperCase();   // v49：小文字・全角で入れても大丈夫
  var pin = document.getElementById('lpin').value.trim();
  app.querySelector('[data-act="login"]').disabled = true;
  Api.call('login', { id: id, pin: pin, device: deviceInfo() }).then(function (res) {
    S.token = res.token;
    Store.set('token', res.token);
    S.cond = null; Condition.draftFor('');   // v63：前にログインしていた人のコンディションの途中の内容は消す（ログアウトし忘れのとき）
    if (res.role === 'staff') { Staff.start(res.name); return; }   // スタッフはスタッフ画面へ（staff.js）
    if (res.home) { S.home = res.home; Store.set('home', res.home); renderHome(); return; }   // ホームのデータも一緒に届く
    loadHome();
  }).catch(function (err) { renderLogin(err.message); });
}

function logout() {
  if (S.draft && !confirm('途中のトレーニングの記録が消えます。ログアウトしますか？')) return;
  Api.call('logout', { token: S.token }).catch(function () {});
  S.token = null; S.home = null; S.draft = null;
  Store.remove('token'); Store.remove('draft'); Store.remove('home');
  S.cond = null; Store.remove('condDraft');   // v62：コンディションの途中の内容も、ほかの人に見えないよう消す
  renderLogin();
}

// ---------------- ホーム ----------------
function loadHome(notice) {
  // 前回のデータが端末にあれば、まずそれですぐ表示し、裏で最新のデータを取りに行く（待ち時間を感じにくくする）
  var cached = Store.get('home', null);
  if (cached && !S.home) S.home = cached;
  if (S.home && S.home.role === 'athlete') { if (S.view === 'home' && S.tab === 'training') Training.render(); else renderHome(notice); showSyncing(true); }   // v60：トレーニングのタブはそのまま
  else app.innerHTML = '<div class="loading">読み込み中…</div>';
  Api.call('home', { token: S.token }).then(function (res) {
    if (res.role === 'staff') { Staff.start(res.name); return; }
    S.home = res;
    Store.set('home', res);
    if (S.view === 'home' && S.tab === 'training') Training.render();   // v60：トレーニングのタブを開いていたら、そのタブのまま描き直す
    else if (S.view === 'home' || S.view === 'loading' || S.view === 'login') renderHome(notice);   // トレーニングを始めていたら描き直さない
    showSyncing(false);
  }).catch(function (err) {
    showSyncing(false);
    if (err.needLogin) { Store.remove('token'); S.token = null; renderLogin(err.message); return; }
    S.home = Store.get('home', null);   // 通信できないときは前回のデータで表示する
    if (S.home) renderHome(null, '最新のデータを取得できませんでした（' + err.message + '）。前回のデータを表示しています。');
    else app.innerHTML = msgHtml('error', err.message) + '<button class="btn block" data-act="reload">もう一度読み込む</button>';
  });
}

/** 「最新のデータを確認中…」の小さな表示 */
function showSyncing(on) {
  var el = document.getElementById('syncing');
  if (on && !el && S.view === 'home') app.insertAdjacentHTML('afterbegin', '<div id="syncing" class="muted small">最新のデータを確認中…</div>');
  if (!on && el) el.remove();
}

/** ホームの上の段：日付・ログアウトと、「ホーム／トレーニング」の切り替え（v60。トレーニングタブと共通） */
function homeTopHtml() {
  var now = new Date(), tr = S.tab === 'training';
  return '<div class="home-top"><span class="home-top-left">' + logoHtml('plain', 'home-logo') + '<span class="kicker">' + (now.getMonth() + 1) + '月' + now.getDate() + '日（' + '日月火水木金土'.charAt(now.getDay()) + '）</span></span>' +   // v106：ロゴは控えめに（日付の左に小さく）
    '<button class="btn ghost" data-act="logout">ログアウト</button></div>' +
    '<div class="tabs home-tabs" role="tablist"><button class="tab' + (tr ? '' : ' on') + '" data-act="home" role="tab" aria-selected="' + !tr + '">ホーム</button>' +
    '<button class="tab' + (tr ? ' on' : '') + '" data-act="trainingTab" role="tab" aria-selected="' + tr + '">トレーニング</button></div>';
}

/**
 * ホーム（v61：RIKKIO 段階3-A。スマホは1列のカード、768px以上は2列）
 *   上から：未送信の記録 → 途中の記録 → ① 今日のトレーニング → ② コンディション → ③ 今週の実施 → ④ 最新の身体データ → ⑤ お知らせ・コラム
 *   ①〜③はホームのデータ（S.home）ですぐ出す。④⑤はあとから読む（HomeLazy。読めなくてもホームは使える）
 *   ボタンの data-act は今までと同じ（startDay・condOpen・resume・discard・resend・speakSuggest・body・column）
 */
function renderHome(notice, warning) {
  S.view = 'home'; S.tab = 'home';
  var h = S.home;
  var pending = Store.get('pending', []);
  var now = new Date(), hour = now.getHours();
  var hello = hour < 10 ? 'おはよう' : hour < 18 ? 'こんにちは' : 'おつかれさま';
  var first = h.suggestion.order[0];

  var html = homeTopHtml();
  // 未送信の記録は、いちばん上
  if (pending.length) {
    html += '<div class="msg warn home-alert">まだ送信できていない記録が' + pending.length + '件あります。' +
      '<button class="btn sub block" data-act="resend">今すぐ送信する</button></div>';
  }
  html += msgHtml('ok', notice) + msgHtml('warn', warning);
  html += SoundSwitch.html(true);   // v100：音声・アラームの ON/OFF
  // コーチの出迎え（小さく。coachTop にアバターが出る。dock.js が移動する）
  html += '<div class="coach-hello home-hello"><span id="coachTop" class="coach-top"></span>' +
    '<div class="bubble bubble-left"><b>' + hello + '、' + esc(h.name) + 'さん！</b><i>' + esc(homeGreeting()) + '</i></div></div>';
  if (S.draft) {
    html += '<div class="hcard home-draft"><h2>途中のトレーニングがあります</h2><p class="muted">' + esc(S.draft.title) + '</p>' +
      '<div class="row"><button class="btn btn-pill" data-act="resume">' + Icon('play', 20) + '続きから</button>' +
      '<button class="btn ghost" data-act="discard">破棄</button></div></div>';
  }
  // v73：最近7日のスタッフからのいいね（getHome_ の likes。新しい順・3件まで）
  if (h.likes && h.likes.length) {
    html += '<section class="hcard home-likes"><div class="hcard-head"><span class="kicker">♥ スタッフからのいいね</span></div><ul class="like-list like-mine">' +
      h.likes.slice(0, 3).map(function (l) {
        var day = l.date ? Number(l.date.slice(5, 7)) + '/' + Number(l.date.slice(8, 10)) + 'の' : '';
        var phys = l.kind === 'inbody' || l.kind === 'weight';   // v76：InBody・体重の結果へのいいねは「からだ」へ
        return '<li><button class="link-row" data-act="' + (phys ? 'likeBody' : 'likeDay') + '" data-date="' + esc(l.date || '') + '" data-kind="' + esc(l.kind) + '">♥ <b>' + esc(l.staffName || 'スタッフ') + '</b>さんが' + day +
          (l.kind === 'condition' ? 'コンディション' : l.kind === 'inbody' ? 'InBodyの結果' : l.kind === 'weight' ? '体重の結果' : 'トレーニング') + 'にいいね' +
          (l.comment ? '「' + esc(l.comment) + '」' : '') + '</button></li>';
      }).join('') + '</ul></section>';
  }
  html += '<div class="home-grid">';

  // v104b：上の段に「今日のトレーニング」と「今日のコンディション」を同じ大きさで横に並べる（どちらもすぐ操作できる）。
  //   種目の一覧は、その下の「今日のメニュー」に移した（表示する情報は前と同じ）
  var c = h.condition, tile = '', menu = '';
  if (first) {
    var d0 = findDay(first), items = applySavedOrder(d0.items, d0.day);
    tile = '<section class="hcard home-today home-tile"><div class="hcard-head"><span class="kicker">今日のトレーニング</span></div>' +
      '<div class="today-title">Day' + d0.day + (d0.dayName ? '<span class="today-sub">' + esc(d0.dayName) + '</span>' : '') + '</div>' +
      '<p class="muted small tile-note">' + items.length + '種目</p>' +
      '<button class="btn btn-pill block" data-act="startDay" data-day="' + d0.day + '">' + Icon('play', 20) + '始める</button></section>';
    menu = '<section class="hcard home-menu"><div class="hcard-head"><span class="kicker">今日のメニュー</span>' +
      '<button class="btn ghost small" data-act="trainingTab">ほかのDay' + Icon('right', 16) + '</button></div>' +
      '<div class="today-row"><b>Day' + d0.day + (d0.dayName ? '　' + esc(d0.dayName) : '') + '</b>' +
      '<button class="btn ghost icon-btn" data-act="speakSuggest" aria-label="メニューを読み上げる">' + Icon('speaker', 22) + '</button></div>' +
      '<p class="muted small">' + esc(h.suggestion.reason) + '</p>' +
      '<table class="today-items line-table"><tbody>' + items.slice(0, 4).map(function (it) {
        return '<tr><td class="name">' + esc(it.name) + '</td><td class="r">' + (it.reps ? esc(it.reps) + ' × ' + esc(it.sets || 1) : '') + '</td></tr>';
      }).join('') + '</tbody></table>' + (items.length > 4 ? '<p class="muted small">＋' + (items.length - 4) + '種目</p>' : '') + '</section>';
  } else if (h.days.length) {
    tile = '<section class="hcard home-today home-tile"><div class="hcard-head"><span class="kicker">今日のトレーニング</span></div>' +
      '<div class="today-title today-done">今週は全部できたね！</div><p class="muted small tile-note">もう一度やるときや自分のメニューは、トレーニングのタブから始められるよ。</p>' +
      '<button class="btn sub btn-pill block" data-act="trainingTab">ほかのメニュー</button></section>';
  } else {   // チームのメニューが無い選手：上は「トレーニングのタブへ」、下に自分のメニュー
    tile = '<section class="hcard home-today home-tile"><div class="hcard-head"><span class="kicker">今日のトレーニング</span></div>' +
      '<p class="muted small tile-note">自分のメニューや白紙から始められるよ。</p><button class="btn btn-pill block" data-act="trainingTab">' + Icon('play', 20) + '始める</button></section>';
    menu = '<section class="hcard home-menu">' + MyMenu.homeCard() + '</section>';
  }
  // ② コンディション
  var condTile = '<section class="hcard home-cond home-tile"><div class="hcard-head"><span class="kicker">今日のコンディション</span></div>' +
    (c ? '<div class="cond-vals cond-vals-tile">' + [['全身', c.whole], ['上半身', c.upper], ['下半身', c.lower], ['動き', c.perf]].map(function (x) {
      return '<div><b>' + (x[1] === '' ? '-' : esc(x[1])) + '</b><span>' + x[0] + '</span></div>'; }).join('') + '</div>' +
      '<button class="btn sub btn-pill block" data-act="condOpen">直す</button>'
      : '<p class="tile-state"><span class="tag off">未入力</span></p><p class="muted small tile-note">疲れ具合と動きやすさを記録しよう。</p>' +
      '<button class="btn btn-pill block" data-act="condOpen">入力する</button>') + '</section>';
  html += '<div class="home-main">' + tile + condTile + '</div>' + menu;

  // ③ 今週の実施（Dayのスタンプ）
  if (h.days.length) {
    var doneN = h.days.filter(function (d) { return h.doneDays[d.day]; }).length;
    html += '<section class="hcard home-week"><div class="hcard-head"><span class="kicker">今週の実施</span><b class="accent-text">' + doneN + ' / ' + h.days.length + ' Day</b></div><div class="stamps">';
    h.days.forEach(function (d) {
      var done = h.doneDays[d.day], today = !done && d.day === first;
      html += '<div class="stamp' + (done ? ' done' : today ? ' today' : '') + '" title="Day' + d.day + (d.dayName ? ' ' + esc(d.dayName) : '') + '">' +
        '<span class="stamp-mark">' + (done ? Icon('check', 26) : d.day) + '</span>' +
        '<span class="stamp-label">' + (today ? '今日' : 'Day' + d.day) + '</span></div>';
    });
    html += '</div>' + (h.last ? '<p class="muted small">前回: ' + esc(h.last.date) + '（' + esc(h.last.type) + (h.last.day ? ' Day' + esc(h.last.day) : '') + '）</p>' : '') +
      '<button class="btn ghost small" data-act="records">記録を見る' + Icon('right', 16) + '</button></section>';
  }

  // ④ 最新の身体データ・⑤ お知らせ・コラム（あとから読む。高さを先に取っておく）
  html += '<section class="hcard home-body" id="homeBody">' + HomeLazy.bodyHtml() + '</section>';
  html += '<section class="hcard home-cols" id="homeCols">' + HomeLazy.colsHtml() + '</section>';
  html += '</div>';
  html += '<p class="ver">' + esc(APP_VERSION) + '</p>';
  app.innerHTML = html;
  HomeLazy.load();
}

/**
 * ホームの「最新の身体データ」「お知らせ・コラム」（v61）。ホームの表示を待たせないよう、描いたあとで読む。
 *   身体データ：myBody（コーチの質問と同じ QA.load('body')。読んだものは使い回す）
 *   コラム：columns（コラムのページと同じ Column.list。タグ「お知らせ」を先に）
 */
var HomeLazy = {
  bodyErr: false, colsErr: false, bodyBusy: false, colsBusy: false,
  head: function (title, act, label) {
    return '<div class="hcard-head"><span class="kicker">' + title + '</span>' + (act ? '<button class="btn ghost small" ' + act + '>' + label + Icon('right', 16) + '</button>' : '') + '</div>';
  },
  bodyHtml: function () {
    var head = HomeLazy.head('最新の身体データ', 'data-act="body"', 'からだ');
    var m = QA.data.body;
    if (!m) return head + '<p class="muted small home-wait">' + (HomeLazy.bodyErr ? '読み込めませんでした。「からだ」から見られるよ。' : '読み込み中…') + '</p>';
    var last = function (arr) { return (arr || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).pop(); };
    var ib = last(m.inbody), w = last(m.weight);
    if (!ib && !w) return head + '<p class="muted small home-wait">まだ記録がないよ。</p>';
    var num = function (v, unit, label) { return v === '' || v === undefined || v === null ? '' : '<div><b>' + esc(v) + '<small>' + unit + '</small></b><span>' + label + '</span></div>'; };
    var useIb = ib && (!w || ib.date >= w.date);
    var vals = useIb ? num(ib.weight, 'kg', '体重') + num(ib.lbm, 'kg', '除脂肪体重') + num(ib.ffmi, '', 'FFMI') : num(w.weight, 'kg', '体重');
    return head + '<button class="home-body-btn" data-act="body"><div class="cond-vals">' + vals + '</div>' +
      '<span class="muted small">' + esc((useIb ? ib.date : w.date).slice(5).replace('-', '/')) + (useIb ? ' InBody' : ' 体重') + '</span></button>';
  },
  colsHtml: function () {
    var head = HomeLazy.head('お知らせ・コラム', 'data-act="column"', 'すべて');
    var list = Column.list;
    if (!list) return head + '<p class="muted small home-wait">' + (HomeLazy.colsErr ? '読み込めませんでした。' : '読み込み中…') + '</p>';
    if (!list.length) return head + '<p class="muted small home-wait">まだコラムはないよ。</p>';
    var news = function (c) { return c.tag === 'お知らせ' ? 0 : 1; };
    var top = list.slice().sort(function (a, b) { return news(a) - news(b) || String(b.updated || '').localeCompare(String(a.updated || '')); }).slice(0, 3);
    return head + '<ul class="col-list home-col-list">' + top.map(function (c) {
      return '<li><button data-col="open" data-v="' + esc(c.id) + '">' + (c.tag === 'お知らせ' ? '<span class="tag">お知らせ</span>' : '') +
        '<span class="col-list-t">' + esc(c.title) + '</span>' + Icon('right', 18) + '</button></li>';
    }).join('') + '</ul>';
  },
  /** 読んでいなければ読む。読めたら、ホームを開いたままのときだけ書き直す */
  load: function () {
    var fill = function (id, fn) { var el = document.getElementById(id); if (el && S.view === 'home' && S.tab !== 'training') el.innerHTML = fn(); };
    if (!QA.data.body && !HomeLazy.bodyBusy && !HomeLazy.bodyErr) {
      HomeLazy.bodyBusy = true;
      QA.load('body').then(function () { HomeLazy.bodyBusy = false; fill('homeBody', HomeLazy.bodyHtml); })
        .catch(function () { HomeLazy.bodyBusy = false; HomeLazy.bodyErr = true; fill('homeBody', HomeLazy.bodyHtml); });
    }
    if (!Column.list && !HomeLazy.colsBusy && !HomeLazy.colsErr) {
      HomeLazy.colsBusy = true;
      Api.call('columns', { token: S.token, kind: 'page' }).then(function (res) { HomeLazy.colsBusy = false; Column.list = res.columns || []; fill('homeCols', HomeLazy.colsHtml); })
        .catch(function () { HomeLazy.colsBusy = false; HomeLazy.colsErr = true; fill('homeCols', HomeLazy.colsHtml); });
    }
  }
};

/** ホームの出迎えのひとこと */
function homeGreeting() {
  var h = S.home;
  if (S.draft) return '途中のトレーニングがあるよ。「続きから」で再開できるよ。';
  if (h.suggestion.order.length) return h.suggestion.reason.replace(/です。$/, 'だよ。');
  if (h.days.length) return '今週のメニューは全部できたね！';
  return h.myMenus && h.myMenus.length ? '保存したメニューから始められるよ。' : '自分のメニューを作って始めよう。';
}

function findDay(dayNo) { return S.home.days.filter(function (d) { return d.day === Number(dayNo); })[0]; }

function suggestText() {
  var h = S.home, d = findDay(h.suggestion.order[0]);
  return h.name + 'さん、' + h.suggestion.reason.replace(/Day(\d+)/g, 'デイ$1').replace(/です。/g, 'だよ。') + menuText(Speech.dayText(d.day), applySavedOrder(d.items, d.day));
}

/** メニューの中身を読み上げる文（「デイ2は、スクワット、ベンチプレス、懸垂の3種目です。」） */
function menuText(title, items) {
  var names = items.map(function (it) { return it.name; });
  if (!names.length) return '';
  return title + 'は、' + names.join('、') + 'の' + names.length + '種目だよ。';
}

/**
 * トレーニングを始めたときの案内。種目の一覧を伝えて、どれから始めるかを選んでもらう（順番は選手が決める）。
 * 選ばなければ、画面の上から順に進む。
 */
function announceStart(intro) {
  var remaining = remainingItems();
  var names = remaining.map(function (r) { return r.name; }).join('、');
  var say = remaining.length <= 1 ? intro + '最初は' + Speech.exerciseText(S.draft.items[0], latestOf(S.draft.items[0].name))
    : Speech.brief() ? intro + '今日は、' + names + 'の' + remaining.length + '種目。どれからやる？'   // 短め（画面にボタンが出る）
    : intro + '今日の種目は、' + names + 'の' + remaining.length + '種目です。どの種目から始めますか？画面で選ぶか、「' + remaining[0].name + 'から」のように話してね。';
  if (remaining.length > 1 && window.showRemaining) showRemaining(remaining, 'start');
  return say;
}

// ---------------- トレーニングの開始 ----------------
function makeItem(src, planned) {
  var last = latestOf(src.name);
  var setCount = planned ? (src.sets || 1) : 1;
  var sets = [];
  for (var i = 0; i < setCount; i++) sets.push({ w: last && last.max ? last.max : '', r: planned ? src.reps : '', done: false });
  return { name: src.name, category: src.category || '', planned: planned ? { reps: src.reps, sets: src.sets } : null,
           tempo: src.tempo || '', rest: src.rest || 0, rir: src.rir || '', sets: sets, method: 'タップ' };
}

function startDay(dayNo) {
  if (S.draft && !confirm('途中のトレーニングの記録を破棄して、新しく始めますか？')) return;
  var d = findDay(dayNo);
  var items = applySavedOrder(d.items, d.day);   // 自分で決めた並び順があれば、その順番で始める
  S.draft = { id: newId(), startedAt: new Date().toISOString(), type: 'チーム', menuId: S.home.menuId,
              day: d.day, dayName: d.dayName, title: 'Day' + d.day + (d.dayName ? '（' + d.dayName + '）' : ''),
              items: items.map(function (it) { return makeItem(it, true); }) };
  applyBackdate(S.draft);
  saveDraft();
  renderSession();
  Speech.speak(announceStart(Speech.dayText(d.day) + (S.draft.backdate ? '、' + backdateWord(S.draft.backdate) + 'の分を入れるよ。' : 'を始めるよ。')));
}

// ---------------- 自分で決めた種目の並び順 ----------------
// ▲▼で並べ替えると、その順番を「メニュー＋Day」ごとにこの端末に保存し、次回も同じ順番で始める。
function orderKey(day) { return 'order_' + (S.home && S.home.menuId) + '_' + day; }

/** 保存した並び順に並べ替える（保存に無い種目は、元の順番のまま後ろに付ける） */
function applySavedOrder(items, day) {
  var saved = Store.get(orderKey(day), null);
  if (!saved || !saved.length) return items.slice();
  return items.slice().sort(function (a, b) {
    var ia = saved.indexOf(a.name), ib = saved.indexOf(b.name);
    if (ia < 0) ia = 999 + items.indexOf(a);
    if (ib < 0) ib = 999 + items.indexOf(b);
    return ia - ib;
  });
}

/** 今の並び順を保存する（チームメニューのときだけ） */
function saveOrder() {
  if (!S.draft || S.draft.type !== 'チーム') return;
  Store.set(orderKey(S.draft.day), S.draft.items.filter(function (it) { return it.planned; }).map(function (it) { return it.name; }));
}

/** i番目の種目を上（-1）か下（+1）に動かす */
function moveItem(i, dir) {
  var items = S.draft.items, j = i + dir;
  if (j < 0 || j >= items.length) return;
  var tmp = items[i]; items[i] = items[j]; items[j] = tmp;
  if (window.VoiceUI) VoiceUI.undo = [];   // 並びが変わったので、音声の取り消し履歴は使えなくなる
  saveDraft(); saveOrder(); renderSession();
}

/** 自分で決めた並び順をやめて、メニューの元の順番に戻す */
function resetOrder() {
  var dr = S.draft, d = findDay(dr.day);
  Store.remove(orderKey(dr.day));
  var base = d.items.map(function (it) { return it.name; });
  dr.items.sort(function (a, b) {
    var ia = base.indexOf(a.name), ib = base.indexOf(b.name);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  if (window.VoiceUI) VoiceUI.undo = [];
  saveDraft(); renderSession();
}

function startFree() {
  if (S.draft && !confirm('途中のトレーニングの記録を破棄して、新しく始めますか？')) return;
  S.draft = { id: newId(), startedAt: new Date().toISOString(), type: '個別', title: '自分のメニュー', items: [] };
  applyBackdate(S.draft);
  saveDraft();
  renderSession();
}

// ---------------- トレーニング中 ----------------
/** まだ終わっていないセットがある最初の種目の番号 */
function currentIndex() {
  for (var i = 0; i < S.draft.items.length; i++) {
    if (S.draft.items[i].sets.some(function (s) { return !s.done; })) return i;
  }
  return -1;
}

/**
 * トレーニング中の画面（v20：レイアウト案 2a）
 *   上から：Day名と「何種目め / 全何種目」、進み具合のバー、今の種目のカード（大きく）、
 *   つぎにやる種目（押すとそれを次にやる）、終わった種目（「直す」で開いて直せる）、種目の追加。
 *   S.openItem … 終わった種目のうち、開いて直している種目の番号
 *   S.reorder  … 「順番を入れ替える」を開いているとき true（▲▼でいつもの順番を変える）
 */
function renderSession() {
  S.view = 'session';
  var dr = S.draft, cur = currentIndex(), n = dr.items.length;
  if (S.sessId !== dr.id) { S.sessId = dr.id; S.openItem = null; S.reorder = false; }   // 新しいトレーニングでは開いていた欄を閉じる
  var isDone = function (it) { return it.sets.every(function (s) { return s.done; }); };
  var doneCount = dr.items.filter(isDone).length;
  var head = !n ? '種目を追加しよう' : cur < 0 ? '全' + n + '種目おわり！' : (doneCount + 1) + '種目め / 全' + n + '種目';
  var html = '<div class="group"><div class="sess-head"><div><span class="kicker">' + esc(dr.title) + (dr.backdate ? '・<b class="late">' + backdateLabel(dr.backdate) + 'の分</b>' : '') + '</span><h1>' + head + '</h1></div>' +
    '<div class="row nowrap"><button class="btn ghost" data-act="home">ホーム</button>' +
    '<button class="btn sub btn-pill" data-act="finish">おわる</button></div></div>';
  if (n) {
    html += '<div class="progress" aria-hidden="true">' + dr.items.map(function (it, i) {
      return '<span class="' + (isDone(it) ? 'done' : i === cur ? 'now' : '') + '"></span>';
    }).join('') + '</div>';
  } else {
    html += '<p class="muted">下の欄から種目を追加してください。</p>';
  }
  html += '<div class="sess-timer idle" id="sessTimer" aria-live="polite"></div>';   // v104：休憩タイマーの枠（いつも出す。中身は Timer.renderTop）
  html += '</div>';

  // v61：今の種目（sess-main）と、つぎ・終わった種目・追加（sess-side）。768px以上は左に種目、右に今の種目
  html += '<div class="sess-grid"><div class="sess-main">';
  // 今の種目
  if (cur >= 0) html += exerciseCard(cur, true);
  else if (n) html += '<div class="card soft center"><b>すべての種目が終わったよ！</b><p class="muted small">右上の「おわる」を押して、保存してね。</p>' +
    '<button class="btn btn-pill block" data-act="finish">おわる（保存へ）</button></div>';

  html += '</div><div class="sess-side">';
  // v30：つぎにやる種目・終わった種目・種目を追加 は「種目」の1枚にまとめる
  html += '<div class="group">';
  // つぎにやる種目（押すと、その種目を次にやる）
  var rest = [];
  dr.items.forEach(function (it, i) { if (i !== cur && !isDone(it)) rest.push(i); });
  if (rest.length) {
    html += '<section class="sec"><div class="sec-head"><h2>つぎにやる種目</h2>' +
      (dr.items.length > 1 ? '<button class="btn ghost small" data-act="toggleReorder">' + (S.reorder ? '入れ替えを閉じる' : '順番を入れ替える') + '</button>' : '') + '</div>';
    if (S.reorder) html += reorderList();
    else html += '<div class="next-pills">' + rest.map(function (i) {
      var pl = dr.items[i].planned;   // v104：予定（回数×セット）も出して、選ぶときに確かめられるように
      return '<button class="btn sub btn-pill" data-act="pickNext" data-i="' + i + '">' + esc(dr.items[i].name) +
        (pl && pl.reps ? '<small class="next-plan">' + esc(pl.reps) + '回×' + esc(pl.sets) + '</small>' : '<small class="next-plan">' + dr.items[i].sets.length + 'セット</small>') + '</button>';
    }).join('') + '</div>';
    html += '</section>';
  } else if (S.reorder) {
    html += '<section class="sec"><div class="sec-head"><h2>種目の順番</h2><button class="btn ghost small" data-act="toggleReorder">閉じる</button></div>' + reorderList() + '</section>';
  }

  // 終わった種目（「直す」で開くと、重さ・回数を直せる）
  var fin = [];
  dr.items.forEach(function (it, i) { if (isDone(it)) fin.push(i); });
  if (fin.length) {
    html += '<section class="sec"><div class="sec-head"><h2>終わった種目</h2></div>';
    fin.forEach(function (i) {
      var it = dr.items[i];
      if (S.openItem === i) { html += exerciseCard(i, false); return; }
      html += '<div class="done-row"><span class="done-check">' + Icon('check', 18) + '</span><div class="done-text"><b>' + esc(it.name) + '</b>' +
        '<span class="muted small">' + esc(it.sets.map(function (s) { return (s.w !== '' ? s.w + '×' : '') + s.r; }).join('、')) + '</span></div>' +
        '<button class="btn ghost small" data-act="openItem" data-i="' + i + '">直す</button></div>';
    });
    html += '</section>';
  }

  html += '<div class="card soft"><label for="addName">種目を追加</label>' + quickAddHtml(S.draft.items.map(function (it) { return it.name; }), 'act') + '<div class="row nowrap">' +
    '<input id="addName" class="input-pill" list="exList" placeholder="例：デッドリフト" style="flex:1">' +
    '<button class="btn btn-pill" data-act="addItem">追加</button></div><datalist id="exList">' +
    S.home.exercises.map(function (e) { return '<option value="' + esc(e.name) + '">'; }).join('') + '</datalist></div></div>';
  html += '</div></div>';   // sess-side・sess-grid
  app.innerHTML = html;
  Timer.renderTop();   // v104：描き直したあとも、休憩タイマーの枠に今の状態を出す
}

/** 種目のカード（current：今の種目なら大きく、あとのセット数で励ます） */
function exerciseCard(i, current) {
  var dr = S.draft, it = dr.items[i], last = latestOf(it.name);
  var left = it.sets.filter(function (s) { return !s.done; }).length;
  var nowSet = current ? it.sets.findIndex(function (s) { return !s.done; }) : -1;   // v32：今やるセット（印を付ける）
  var html = '<div class="ex-card' + (current ? ' current' : '') + '">';
  html += '<div class="ex-head"><span class="ex-name">' + esc(it.name) + '</span>' +
    (it.category ? '<span class="tag">' + esc(it.category) + '</span>' : '') +
    (it.planned ? '' : '<span class="tag off">メニュー外</span>') +
    '<button class="btn ghost icon-btn ex-speak" data-act="speakItem" data-i="' + i + '" aria-label="読み上げる">' + Icon('speaker', 22) + '</button>' +
    (current ? '' : '<button class="btn ghost small" data-act="openItem" data-i="-1">閉じる</button>') + '</div>';
  if (it.planned) {
    html += '<div class="plan">目標 ' + it.planned.reps + '回×' + it.planned.sets + 'セット' +
      (it.rest ? '・レスト' + it.rest + '秒' : '') + (it.rir && it.rir !== '-' ? '・RIR' + esc(it.rir) : '') + '</div>';
    var tt = Speech.tempoText(it.tempo);
    if (tt) html += '<div class="muted small">テンポ ' + esc(it.tempo) + '：' + esc(tt) + '</div>';
  }
  html += '<div class="muted small">前回 ' + (last ? esc(last.sets) + '（' + esc(last.date) + '）' : '記録なし') + '</div>';
  if (current) {   // v104：セットの進み具合（終わったセット・今のセット）
    var doneSets = it.sets.length - left;
    html += '<div class="set-dots" aria-label="' + it.sets.length + 'セット中' + doneSets + 'セット終わり">' + it.sets.map(function (s, j) {
      return '<span class="' + (s.done ? 'done' : j === nowSet ? 'now' : '') + '"></span>'; }).join('') +
      '<b>' + doneSets + ' / ' + it.sets.length + 'セット</b></div>';
  }
  html += '<div class="set-list">';
  it.sets.forEach(function (s, j) {
    html += '<div class="set-row' + (s.done ? ' done' : '') + (j === nowSet ? ' now' : '') + '"><span class="set-no">' + (j + 1) + '</span>' +
      '<button class="step w-dn" data-act="wStep" data-i="' + i + '" data-j="' + j + '" data-d="-1" aria-label="重さを下げる">−</button>' +
      '<label class="num"><input type="number" inputmode="decimal" step="0.5" min="0" value="' + esc(s.w) + '" data-act="w" data-i="' + i + '" data-j="' + j + '" aria-label="重量"><span>kg</span></label>' +
      '<button class="step w-up" data-act="wStep" data-i="' + i + '" data-j="' + j + '" data-d="1" aria-label="重さを上げる">＋</button>' +
      // v106：回数も −／＋ で1回ずつ変えられる（スマホでは今のセットだけに出す。CSS）
      '<button class="step rstep r-dn" data-act="rStep" data-i="' + i + '" data-j="' + j + '" data-d="-1" aria-label="回数を減らす">−</button>' +
      '<label class="num reps"><input type="number" inputmode="numeric" min="0" value="' + esc(s.r) + '" data-act="r" data-i="' + i + '" data-j="' + j + '" aria-label="回数"><span>回</span></label>' +
      '<button class="step rstep r-up" data-act="rStep" data-i="' + i + '" data-j="' + j + '" data-d="1" aria-label="回数を増やす">＋</button>' +
      '<button class="check' + (s.done ? ' on' : '') + '" data-act="toggle" data-i="' + i + '" data-j="' + j + '" aria-label="' + (j + 1) + 'セット目をおわりにする">' + Icon('check', 24) + '</button></div>';
  });
  html += '</div>';
  if (current && left) html += '<div class="cheer">あと' + left + 'セット！</div>';
  html += '<div class="row ex-tools">' +
    '<button class="btn ghost small" data-act="addSet" data-i="' + i + '">＋セット</button>' +
    (it.sets.length > 1 ? '<button class="btn ghost small" data-act="removeSet" data-i="' + i + '">−セット</button>' : '') +
    (it.planned && dr.type === 'チーム' ? '' : '<button class="btn ghost small" data-act="removeItem" data-i="' + i + '">種目を削除</button>') + '</div></div>';
  return html;
}

/** 種目の順番を▲▼で入れ替える一覧（チームメニューは、変えた順番が次回も使われる） */
function reorderList() {
  var dr = S.draft;
  var html = '<div class="reorder">' + dr.items.map(function (it, i) {
    return '<div class="reorder-row"><span class="set-no">' + (i + 1) + '</span><span class="reorder-name">' + esc(it.name) + '</span>' +
      (i > 0 ? '<button class="btn ghost icon-btn" data-act="moveUp" data-i="' + i + '" aria-label="上へ">' + Icon('up', 20) + '</button>' : '<span class="icon-space"></span>') +
      (i < dr.items.length - 1 ? '<button class="btn ghost icon-btn" data-act="moveDown" data-i="' + i + '" aria-label="下へ">' + Icon('down', 20) + '</button>' : '<span class="icon-space"></span>') + '</div>';
  }).join('') + '</div>';
  if (dr.type === 'チーム') {
    html += '<p class="muted small">変えた順番はこの端末に保存され、次回もその順番で始まります。' +
      (Store.get(orderKey(dr.day), null) ? ' <button class="btn ghost small" data-act="resetOrder">元の順番に戻す</button>' : '') + '</p>';
  }
  return html;
}

function onSetInput(el) {
  var it = S.draft.items[el.dataset.i], s = it.sets[el.dataset.j];
  if (el.dataset.act === 'w') {
    s.w = el.value === '' ? '' : Number(el.value);
    // まだ重量が空のあとのセットにも同じ重量を入れておく（毎セット入力しなくて済むように）
    // 画面は描き直さず、入れた欄だけ書き換える（描き直すと、続けて押した ✓ のタップが消えてしまうため）
    for (var k = Number(el.dataset.j) + 1; k < it.sets.length; k++) {
      if (!it.sets[k].done && it.sets[k].w === '') {
        it.sets[k].w = s.w;
        var box = app.querySelector('input[data-act="w"][data-i="' + el.dataset.i + '"][data-j="' + k + '"]');
        if (box) box.value = s.w;
      }
    }
    saveDraft();
    return;
  }
  s.r = el.value === '' ? '' : Number(el.value);
  saveDraft();
}

function toggleSet(i, j) {
  var it = S.draft.items[i], s = it.sets[j];
  s.done = !s.done;
  saveDraft();
  renderSession();
  if (s.done) afterSetDone(i, '');
}

/**
 * セットが終わったあとの案内（レストタイマーと読み上げ）。
 * prefix: 先に読み上げる言葉（音声で記録したときの「〇〇を記録しました」など）
 */
function afterSetDone(i, prefix) {
  var it = S.draft.items[i];
  if (it.sets.every(function (x) { return x.done; })) {
    var next = currentIndex();
    if (next >= 0) {
      Timer.start(it.rest, '');
      // 種目が1つ終わるたびに、残りの種目を伝えて、次にやる種目を選んでもらう（順番は選手が決める）
      var remaining = remainingItems();
      var names = remaining.map(function (r) { return r.name; });
      Speech.speak(prefix + (Speech.brief()
        ? it.name + '、終わり！' + (names.length > 1 ? '残りは、' + names.join('、') + '。次はどれにする？' : 'あとは' + names[0] + 'だけ！')
        : it.name + '、おつかれさまでした。' + (names.length > 1 ? '残りは、' + names.join('、') + 'の' + names.length + '種目です。次はどれにしますか？'
                                                                : '残りは' + names[0] + 'だけです。')));
      if (window.showRemaining) showRemaining(remaining, names.length > 1 ? 'next' : 'last');
    } else {
      Timer.stop();
      Speech.speak(prefix + (Speech.brief() ? '全部終わり！おつかれさま。「おわる」で保存してね。' : 'すべての種目が終わりました。右上の「おわる」を押して、保存してください。'));
    }
  } else {
    if (it.rest) Timer.start(it.rest, '次のセットです。');
    if (prefix) Speech.speak(prefix + (it.rest ? 'レスト' + it.rest + (Speech.brief() ? '秒。' : '秒です。') : ''));
  }
}

/** まだ終わっていない種目の一覧（今の並び順。index は S.draft.items の中の位置） */
function remainingItems() {
  var list = [];
  S.draft.items.forEach(function (it, i) {
    if (it.sets.some(function (x) { return !x.done; })) list.push({ name: it.name, index: i });
  });
  return list;
}

/**
 * v110：最近やった種目のボタン（トレーニング中の「種目を追加」と、自分のメニューの編集）。1回押すだけで足せる
 *   並び：前回の記録（S.home.latest）の新しい順。もう入っている種目は出さない。最大6つ
 *   kind：'act'（トレーニング中。data-act="addQuick"）／'mm'（自分のメニュー。data-mm="addQuick"）
 */
function recentExercises(n, except) {
  var L = (S.home && S.home.latest) || {}, skip = {};
  (except || []).forEach(function (x) { skip[x] = true; });
  return Object.keys(L).filter(function (k) { return !skip[k] && L[k] && L[k].date; })
    .sort(function (a, b) { return L[a].date < L[b].date ? 1 : L[a].date > L[b].date ? -1 : a.localeCompare(b, 'ja'); }).slice(0, n || 6);
}
function quickAddHtml(except, kind) {
  var list = recentExercises(6, except);
  if (!list.length) return '';
  return '<div class="quick-add"><span class="muted small">最近やった種目</span><div class="quick-add-btns">' + list.map(function (n) {
    return '<button class="btn sub btn-pill small" data-' + (kind === 'mm' ? 'mm' : 'act') + '="addQuick" data-name="' + esc(n) + '">' + Icon('plus', 16) + esc(n) + '</button>';
  }).join('') + '</div></div>';
}

function addItem() {
  var name = document.getElementById('addName').value.trim();
  if (!name) return;
  var ex = findExercise(name);
  S.draft.items.push(makeItem({ name: ex ? ex.name : name, category: ex ? ex.category : '' }, false));
  saveDraft();
  renderSession();
}

/** 正式名か呼び方の候補から種目マスタの種目を探す */
function findExercise(name) {
  var norm = function (s) { return String(s).normalize('NFKC').replace(/[\s・\-ー_]/g, '').toLowerCase(); };
  var n = norm(name);
  return S.home.exercises.filter(function (e) {
    return norm(e.name) === n || e.aliases.split(/[、,，\/]/).some(function (a) { return a.trim() && norm(a) === n; });
  })[0] || null;
}

// ---------------- 終了と保存 ----------------
function renderFinish(error, notice) {
  S.view = 'finish';
  var dr = S.draft;
  var done = dr.items.filter(function (it) { return it.sets.some(function (s) { return s.done; }); });
  var setCount = done.reduce(function (n, it) { return n + it.sets.filter(function (s) { return s.done; }).length; }, 0);
  var minutes = dr.backdate ? (dr.minutes || '—') : Math.max(1, Math.round((Date.now() - new Date(dr.startedAt).getTime()) / 60000));
  var tile = function (num, unit) { return '<div class="stat"><b>' + num + '</b><span>' + unit + '</span></div>'; };
  var html = '<div class="group"><div class="fin-head"><span class="kicker">' + esc(dr.title) + (dr.backdate ? '・<b class="late">' + backdateLabel(dr.backdate) + 'の分</b>' : '') + '</span><h1>おつかれさま！</h1>' +
    '<div class="stats">' + tile(done.length, '種目') + tile(setCount, 'セット') + tile(minutes, '分') + '</div>' +
    '<p class="muted small">' + (done.length ? '✓を付けたセットだけが保存されます。' : '✓が付いたセットがまだありません。「トレーニングに戻る」で✓を付けてね。') + '</p></div>';
  // v106：今回やった種目の一覧（記録中の内容 S.draft をそのまま並べるだけ。新しい集計はしない）
  if (done.length) html += '<section class="fin-list"><div class="hcard-head"><span class="kicker">今回の記録</span></div><ul>' + done.map(function (it) {
    return '<li><b>' + esc(it.name) + '</b><span class="muted small">' + esc(it.sets.filter(function (x) { return x.done; }).map(function (x) { return (x.w !== '' ? x.w + 'kg×' : '') + x.r + '回'; }).join('、')) + '</span></li>';
  }).join('') + '</ul></section>';
  // 記録し忘れた日の分（カレンダーの日付から始めたとき）は、かかった時間を入れられる（v28：日付はカレンダーで選ぶので、ここでは選ばない）
  var bd = dr.backdate || 0;
  if (bd) html += '<section class="sec"><label for="finMinutes">かかった時間（分）<span class="muted small">　わかれば</span></label>' +
    '<input id="finMinutes" class="input-pill" type="number" inputmode="numeric" min="0" max="600" placeholder="例：60" value="' + esc(dr.minutes || '') + '"></section>';
  // v33：きつさ（sRPE）の入力はなくした。保存は画面の下の「記録を保存する」（dock.js）。保存のあとはコンディションの記録へ進める
  html += '<p class="muted small">保存すると、続けてコンディション（疲れ具合・動きやすさ）を記録できるよ。</p>';
  html += MyMenu.finishCard(dr, notice);   // 自分のメニューで記録したときは、その内容をメニューとして保存できる
  html += msgHtml('error', error);
  html += '<button class="btn ghost block" data-act="back">トレーニングに戻る</button></div>';
  app.innerHTML = html;
}

function buildPayload() {
  var dr = S.draft, startedAt = dr.startedAt, endedAt = new Date().toISOString(), extra = {};
  if (dr.backdate) {
    // 記録し忘れた日の分：その日の、トレーニングを始めた時刻にする（時間は入れた分。入れていなければ60分として送る）
    var t = new Date(); t.setDate(t.getDate() - dr.backdate);
    var s0 = new Date(dr.startedAt); t.setHours(s0.getHours(), s0.getMinutes(), 0, 0);
    var min = Number(dr.minutes) || 0;
    startedAt = t.toISOString(); endedAt = new Date(t.getTime() + (min || 60) * 60000).toISOString();
    extra = { backdated: dr.backdate, minutes: min || '', enteredAt: new Date().toISOString() };
  }
  var p = { id: dr.id, startedAt: startedAt, endedAt: endedAt, type: dr.type, menuId: dr.menuId,
    day: dr.day, dayName: dr.dayName, srpe: '', myMenuName: dr.myMenuName || '',
    items: dr.items.map(function (it) {
      return { name: it.name, planned: it.planned, rir: it.rir, method: it.method,
               sets: it.sets.filter(function (s) { return s.done; }).map(function (s) { return { w: s.w, r: s.r }; }) };
    }).filter(function (it) { return it.sets.length; }) };
  for (var k in extra) p[k] = extra[k];
  return p;
}

/** 終了画面の「かかった時間（分）」を記録に取り込む */
function readFinishMinutes() {
  var el = document.getElementById('finMinutes');
  if (el && S.draft) { S.draft.minutes = el.value === '' ? '' : Math.max(0, Math.min(600, Number(el.value) || 0)); saveDraft(); }
}

function save() {
  var payload = buildPayload();
  var pending = Store.get('pending', []);
  pending.push(payload);
  Store.set('pending', pending);           // 先に端末に残してから送る（送信に失敗しても消えない）
  S.draft = null; saveDraft(); Timer.stop();
  app.innerHTML = '<div class="loading">保存中…</div>';
  // その記録の日付（記録し忘れた日の分なら、その日。コンディションもその日の分として記録する）
  var trainingDate = payload.backdated ? Body.addDays(Body.today(), -payload.backdated) : Body.today();
  // v33：保存できたら、コンディションを記録するか「あとで」にするかを選ぶ画面へ（condition.js）
  sendPending().then(function (msg) { Condition.askAfterSave(msg, trainingDate); })
    .catch(function (err) {
      if (err.needLogin) { Store.remove('token'); S.token = null; renderLogin(err.message + '（記録は端末に残っています）'); return; }
      loadHome(null);
      setTimeout(function () { alert('送信できませんでした。記録は端末に残っているので、あとで「今すぐ送信する」を押してください。\n' + err.message); }, 300);
    });
}

/** 端末に残っている未送信の記録を、古い順に1件ずつ送る */
function sendPending() {
  var pending = Store.get('pending', []);
  if (!pending.length) return Promise.resolve('');
  return Api.call('saveSession', { token: S.token, session: pending[0] }).then(function (res) {
    QA.reset();   // 記録が増えたので、質問に答えるデータを次は読み直す（v31）
    pending.shift();
    Store.set('pending', pending);
    return pending.length ? sendPending() : res.message;
  });
}

// ---------------- レストタイマー ----------------
var Timer = {
  el: document.getElementById('timer'), left: 0, total: 0, handle: null, after: '', endAt: 0,
  start: function (sec, after) {
    this.stop();
    if (!sec) return;
    this.endAt = Date.now() + sec * 1000;   // 終わる時刻で数える（画面を消していてもずれにくい）
    this.total = sec;
    this.after = after || ''; this.update();
    var self = this;
    this.handle = setInterval(function () { self.update(); }, 250);
  },
  /** 残り時間を計算して表示し、残り3秒からは短い音、0になったらアラーム */
  update: function () {
    var left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000));
    if (left !== this.left && left > 0 && left <= 3) Sound.tick();
    this.left = left;
    if (left <= 0) { this.finish(); return; }
    this.render();
  },
  finish: function () {
    this.stop();
    Sound.alarm();
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    // レスト終了は声ではなくチャイムだけで知らせる（読み上げにしたい場合は Speech.speak('レスト終了。' + this.after) を足す）
  },
  addSeconds: function (sec) { this.endAt += sec * 1000; this.total += sec; this.update(); },
  stop: function () { clearInterval(this.handle); this.handle = null; this.el.innerHTML = ''; this.renderTop(); },
  /** 画面の下のバー（dock.js）に、丸い残り時間・「+30秒」「スキップ」を出す。2回目からは数字と輪だけ書き換える */
  render: function () {
    var m = Math.floor(this.left / 60), s = ('0' + (this.left % 60)).slice(-2);
    var p = Math.round(this.left / Math.max(1, this.total) * 100);
    if (!this.el.querySelector('.timer')) {
      this.el.innerHTML = '<div class="timer"><div class="timer-ring"><span class="time"></span></div><span class="timer-label">休けい</span>' +
        '<button class="btn sub btn-pill" data-act="plus30">+30秒</button><button class="btn sub btn-pill" data-act="skip">スキップ</button></div>';
    }
    this.el.querySelector('.time').textContent = m + ':' + s;
    this.el.querySelector('.timer-ring').style.setProperty('--p', p + '%');
    this.renderTop();
  },
  /**
   * v104：トレーニング画面の上の「休憩タイマー」の枠（#sessTimer）。休憩中は残り時間と「+30秒」「スキップ」、
   *   休憩していないときは案内を出す。下のバーのタイマー（Timer.el）と同じ時間を出す（選手画面では下のバーのタイマーは CSS で隠す）
   */
  renderTop: function () {
    var el = document.getElementById('sessTimer');
    if (!el) return;
    if (!this.handle) {
      el.className = 'sess-timer idle';
      el.innerHTML = '<span class="st-ic">' + Icon('clock', 20) + '</span><span class="st-msg">セットを終えると、休憩タイマーが始まるよ</span>';
      return;
    }
    if (!el.querySelector('.st-time')) {
      el.className = 'sess-timer on';
      el.innerHTML = '<div class="st-ring"><span class="st-time"></span></div><div class="st-text"><span class="st-label">休憩中</span>' +
        '<span class="st-sub muted small"></span></div><button class="btn sub btn-pill small" data-timer="plus30">+30秒</button>' +
        '<button class="btn sub btn-pill small" data-timer="skip">スキップ</button>';
    }
    var m = Math.floor(this.left / 60), sec = ('0' + (this.left % 60)).slice(-2);
    el.querySelector('.st-time').textContent = m + ':' + sec;
    el.querySelector('.st-ring').style.setProperty('--p', Math.round(this.left / Math.max(1, this.total) * 100) + '%');
    el.querySelector('.st-sub').textContent = this.total + '秒の休憩';
  }
};
// v104：上の枠の「+30秒」「スキップ」（下のバーのボタンと同じ働き）
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('#sessTimer [data-timer]');
  if (!t) return;
  if (t.dataset.timer === 'skip') Timer.stop();
  if (t.dataset.timer === 'plus30') Timer.addSeconds(30);
});
// 別のアプリから戻ってきたときに、残り時間をすぐ更新する（過ぎていればアラーム）
document.addEventListener('visibilitychange', function () { if (!document.hidden && Timer.handle) Timer.update(); });
Timer.el.addEventListener('click', function (e) {
  var t = e.target.closest('[data-act]');
  if (!t) return;
  if (t.dataset.act === 'skip') Timer.stop();
  if (t.dataset.act === 'plus30') Timer.addSeconds(30);
});

// ---------------- 操作の振り分け ----------------
// data-act の付いたボタンを押したときの動き。画面の下のバー（dock.js）のボタンもここを通る
app.addEventListener('click', function (e) {
  var t = e.target.closest('[data-act]');
  if (!t || t.tagName === 'INPUT') return;
  onAct(t);
});

function onAct(t) {
  var i = Number(t.dataset.i), j = Number(t.dataset.j), dr = S.draft;
  // トレーニング記録のカレンダーから「この日の分を追加」したとき（v27）：何日前の分かを覚えてから始める
  if (t.dataset.bd !== undefined && /startDay|startFree/.test(t.dataset.act)) S.backdate = Number(t.dataset.bd) || 0;
  switch (t.dataset.act) {
    case 'login': doLogin(); break;
    case 'logout': logout(); break;
    case 'reload': loadHome(); break;
    case 'resend': app.innerHTML = '<div class="loading">送信中…</div>';
      sendPending().then(function (m) { loadHome(m); }).catch(function (err) { loadHome(); alert(err.message); }); break;
    case 'resume': renderSession(); break;
    case 'discard': if (confirm('途中の記録を破棄しますか？')) { S.draft = null; saveDraft(); renderHome(); } break;
    case 'speakSuggest': Speech.speak(suggestText()); break;
    case 'startDay': startDay(t.dataset.day); break;
    case 'startFree': startFree(); break;
    case 'body': Body.showMine(); break;
    case 'pulse': if (window.Pulse) Pulse.showAthlete(); break;   // v90：選手のパルス（からだから独立）
    case 'records': History.show(); break;
    case 'phys': if (window.Phys) Phys.showMine(); break;   // v93：フィジカル測定（トレーニングのタブの中）
    case 'likeBody': Body.tab = t.dataset.kind === 'weight' ? 'weight' : 'inbody'; Body.showMine(); break;   // v76：InBody・体重へのいいね → からだ
    case 'likeDay':   // v73：ホームのいいねから、その日の記録へ
      var ld = t.dataset.date || '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(ld)) History.show(ld.slice(0, 7), function () { History.selected = ld; History.render(); });
      else History.show();
      break;
    case 'mypage': MyPage.show(); break;
    case 'column': Column.show(); break;   // v56：コラム（guidebook.js の後半）   // v47：マイページ（mypage.js）
    case 'guide': Guidebook.showAthlete(); break;   // v52：アプリの中の使い方（guidebook.js）
    case 'avatarSettings': if (window.Avatar && typeof Avatar.openAppearancePicker === 'function') Avatar.openAppearancePicker(); else alert('トレーナー設定を読み込めませんでした。ページを再読み込みしてください。'); break;
    case 'home': if (S.view === 'session') S.reorder = false;
      Timer.stop(); Speech.stop(); Body.closeHistory(); renderHome(); break;
    // v60：ホームの中のトレーニングタブ（mymenu.js の後半 Training）
    case 'trainingTab': Body.closeHistory(); Training.ex = null; Training.render(); window.scrollTo(0, 0); break;
    case 'trEx': Training.ex = t.dataset.name; Training.render();   // v106：種目の詳しい情報はライブラリの場所に出るので、そこまで動かす
      var det = document.querySelector('.tr-detail'); if (det && det.scrollIntoView) det.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0); break;
    case 'trBack': Training.ex = null; Training.libOpen = true; Training.render(); break;   // v106：戻ったときはライブラリを開いたまま
    case 'trDay': Training.openDay = Training.openDay === Number(t.dataset.day) || Training.openDay === t.dataset.day ? null : (isNaN(Number(t.dataset.day)) ? t.dataset.day : Number(t.dataset.day)); Training.render(); break;   // v106：Dayの行を押すと種目を開く・閉じる
    case 'speakItem': Speech.speak(Speech.exerciseText(dr.items[i], latestOf(dr.items[i].name), true)); break;   // 🔊 は短めの設定でも全部読む
    case 'speakCurrent': var c = currentIndex();
      Speech.speak(c < 0 ? 'すべての種目が終わっています。' : Speech.exerciseText(dr.items[c], latestOf(dr.items[c].name), true)); break;
    case 'speakNext': var cur = currentIndex(), nx = cur < 0 ? -1 : cur + 1;
      Speech.speak(nx > 0 && nx < dr.items.length ? '次は' + Speech.exerciseText(dr.items[nx], latestOf(dr.items[nx].name)) :
        (cur >= 0 ? '今の' + dr.items[cur].name + 'が最後の種目です。' : 'すべての種目が終わっています。')); break;
    case 'wStep': var s = dr.items[i].sets[j];
      // 空欄のときは、ひとつ前のセットの重量から増減する
      var base = s.w !== '' ? Number(s.w) : (j > 0 ? Number(dr.items[i].sets[j - 1].w) || 0 : 0);
      s.w = Math.max(0, Math.round((base + Number(t.dataset.d) * S.home.weightStep) * 10) / 10);
      saveDraft(); renderSession(); break;
    case 'rStep': var sr = dr.items[i].sets[j];   // v106：回数を1回ずつ増減（空欄のときは、ひとつ前のセットの回数から）
      var rb = sr.r !== '' ? Number(sr.r) : (j > 0 ? Number(dr.items[i].sets[j - 1].r) || 0 : 0);
      sr.r = Math.max(0, Math.round(rb + Number(t.dataset.d))); saveDraft(); renderSession(); break;
    case 'toggle': toggleSet(i, j); break;
    case 'addSet': var arr = dr.items[i].sets, lastSet = arr[arr.length - 1];
      arr.push({ w: lastSet.w, r: lastSet.r, done: false }); saveDraft(); renderSession(); break;
    case 'removeSet': dr.items[i].sets.pop(); saveDraft(); renderSession(); break;
    case 'removeItem': dr.items.splice(i, 1); saveDraft(); renderSession(); break;
    case 'moveUp': moveItem(i, -1); break;
    case 'moveDown': moveItem(i, 1); break;
    case 'resetOrder': if (confirm('メニューの元の順番に戻しますか？')) resetOrder(); break;
    case 'addItem': addItem(); break;
    case 'addQuick': var qex = findExercise(t.dataset.name);   // v110：最近やった種目のボタン
      S.draft.items.push(makeItem({ name: qex ? qex.name : t.dataset.name, category: qex ? qex.category : '' }, false)); saveDraft(); renderSession(); break;
    case 'finish': renderFinish(); break;
    // v33：コンディション（condition.js）
    case 'condOpen': Condition.open(S.view === 'afterSave' ? S.condDate : null); break;
    case 'condLater': Condition.later(); break;
    case 'condOpenDate': Condition.open(t.dataset.date); break;
    case 'condPick': Condition.readComment(); S.cond[t.dataset.k] = Number(t.dataset.v); Condition.render(); break;
    case 'condSave': Condition.save(); break;
    case 'back': renderSession(); break;
    case 'save': readFinishMinutes(); save(); break;
    // v20：トレーニング中の画面（つぎにやる種目・終わった種目を直す・順番の入れ替え）
    case 'pickNext': moveToCurrent(i);
      if (VoiceUI.box.querySelector('[data-remain]')) VoiceUI.box.hidden = true;
      Speech.speak('次は' + Speech.exerciseText(dr.items[currentIndex()], latestOf(dr.items[currentIndex()].name))); break;
    case 'openItem': S.openItem = i >= 0 ? i : null; renderSession(); break;
    case 'toggleReorder': S.reorder = !S.reorder; renderSession(); break;
  }
}
app.addEventListener('change', function (e) {
  if (e.target.dataset.act === 'w' || e.target.dataset.act === 'r') onSetInput(e.target);
});
app.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && S.view === 'login') doLogin();
});

// すべてのファイル（mymenu.js・avatar.js など）を読み込んでから始める
document.addEventListener('DOMContentLoaded', init);

/**
 * v102：新しい版の自動更新（ホーム画面に追加したアプリでも、古い版のまま残らないように）
 *   アプリを開いたとき・アプリに戻ってきたとき・開いたままなら30分ごとに、GitHub の index.html を
 *   キャッシュを使わずに読み、app.js の ?v= が今の版と違えば、自動で読み込み直す。
 *   ・記録の入力中・取り込みの途中・文字の入力中などは待って、終わって安全な画面になったら読み込み直す（AutoUpdate.safe）
 *   ・同じ版への読み込み直しは5分に1回まで（スマホのキャッシュが残っていても、くり返し読み込み直さないように）
 *   ・版を出すときは、これまでどおり index.html の ?v= を変えるだけでよい（増えるファイルはない）
 */
var AutoUpdate = {
  next: '', lastCheck: 0, timer: null,
  /** 今動いている版（index.html の app.js?v=○○） */
  current: function () {
    var el = document.querySelector('script[src*="app.js?v="]');
    return el ? el.getAttribute('src').split('?v=')[1] : '';
  },
  check: function (force) {
    var now = Date.now();
    if (!window.fetch || !AutoUpdate.current() || (!force && now - AutoUpdate.lastCheck < 60 * 1000)) return;
    AutoUpdate.lastCheck = now;
    fetch('index.html?check=' + now, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      var m = html.match(/app\.js\?v=([^"'&]+)/);
      if (!m || m[1] === AutoUpdate.current()) return;
      AutoUpdate.next = m[1];
      AutoUpdate.apply();
    }).catch(function () { /* 電波が無いときは何もしない（次の機会に確かめる） */ });
  },
  /** 読み込み直しても困らない画面か（入力の途中・保存の途中は待つ） */
  safe: function () {
    if (document.hidden) return false;
    if (['session', 'finish', 'afterSave', 'condition', 'mymenu'].indexOf(S.view) >= 0) return false;   // トレーニングの記録・コンディション・メニュー作成の途中
    if (S.view === 'staff' && ['menuImport', 'roster', 'columns', 'pulseImport'].indexOf(Staff.page) >= 0) return false;
    if (window.RecEdit && RecEdit.cur) return false;   // v107：保存した記録を直している途中   // 取り込み・編集のページ
    if (S.condTalk || (typeof VoiceInputActive === 'function' && VoiceInputActive())) return false;   // 声で入力している途中
    if ((window.Phys && Phys.imp) || (window.StaffBody && StaffBody.parsed) || (window.StaffList && StaffList.edit)) return false;   // 取り込み・チーム分けの途中
    var b = document.body.classList;
    if (b.contains('report-modal-open') || b.contains('printing')) return false;   // 小さな画面（履歴・PDFの選択）・印刷の途中
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;   // 文字を入れている途中
    return true;
  },
  apply: function () {
    if (!AutoUpdate.next) return;
    var key = 'autoUpdateTried', tried = null;
    try { tried = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    if (tried && tried.v === AutoUpdate.next && Date.now() - tried.at < 5 * 60 * 1000) return;   // さっき試したばかり
    if (!AutoUpdate.safe()) {   // 安全な画面になるまで、5秒ごとに見る
      if (!AutoUpdate.timer) AutoUpdate.timer = setInterval(AutoUpdate.apply, 5000);
      return;
    }
    clearInterval(AutoUpdate.timer); AutoUpdate.timer = null;
    try { localStorage.setItem(key, JSON.stringify({ v: AutoUpdate.next, at: Date.now() })); } catch (e) {}
    var note = document.createElement('div');
    note.className = 'auto-update-note'; note.textContent = '新しい版に更新しています…';
    document.body.appendChild(note);
    // URL に版を付けて開き直す（スマホが覚えている古い index.html を使わせないため）
    setTimeout(function () { location.replace(location.pathname + '?v=' + encodeURIComponent(AutoUpdate.next)); }, 600);
  }
};
window.addEventListener('load', function () { setTimeout(function () { AutoUpdate.check(true); }, 3000); });
document.addEventListener('visibilitychange', function () { if (!document.hidden) { AutoUpdate.check(); if (AutoUpdate.next) AutoUpdate.apply(); } });
setInterval(function () { AutoUpdate.check(); }, 30 * 60 * 1000);
