/**
 * mymenu.js ― 自分のメニュー（マイメニュー）の作成・保存・開始（Phase 3f）
 *
 *   ホームの「自分のメニュー」カード: 保存したメニューから始める／編集／新しく作る／白紙から記録する
 *   作成・編集の画面（S.view = 'mymenu'）: メニューの名前と、種目・セット数・回数・レスト
 *   終了画面: 自分のメニューで記録したとき、その内容をメニューとして保存（または元のメニューを更新）
 *   保存先はマイメニューシート（サーバーの マイメニュー.gs）。スタッフ画面の選手詳細でも見られる。
 *
 *   保存したメニューから始めると、種目・セット数・回数が予定として入り、重量は前回の記録が入る（Dayと同じ）。
 */
var MyMenu = {
  list: function () { return (S.home && S.home.myMenus) || []; },
  find: function (id) { return MyMenu.list().filter(function (m) { return m.id === id; })[0] || null; },
  /** v64：種目が1つも入っていないメニューか（名前の無い行だけのときも空とみなす） */
  isEmpty: function (m) { return !m || !(m.items || []).some(function (it) { return it && String(it.name || '').trim(); }); },

  // ---------------- ホームのカード ----------------
  homeCard: function (noBlank) {   // v61：noBlank＝「白紙から記録する」を出さない（トレーニングのタブでは別の欄にある）
    var list = MyMenu.list();
    return '<section class="sec"><div class="sec-head"><h2>自分のメニュー</h2><button class="btn ghost small" data-mm="new">' + Icon('plus', 18) + '作る</button></div>' +
      (list.length ? list.map(function (m) {
        var empty = MyMenu.isEmpty(m);   // v64：種目が空のメニューは「始める」を出さず、空だとわかるように
        return '<div class="mm-row' + (empty ? ' mm-empty' : '') + '"><span class="mm-icon">' + Icon('barbell', 26) + '</span>' +
          '<div class="mm-text"><b>' + esc(m.name) + '</b><span class="small">' + (empty ? '種目がまだ入っていないよ。「編集」で足してね' : (m.items || []).map(function (it) { return esc(it.name); }).join('・')) + '</span></div>' +
          '<button class="btn ghost small" data-mm="edit" data-id="' + esc(m.id) + '">編集</button>' +
          (empty ? '' : '<button class="btn mm-play" data-mm="start" data-id="' + esc(m.id) + '" aria-label="' + esc(m.name) + 'を始める">' + Icon('play', 22) + '</button>') + '</div>';
      }).join('') : '<p class="muted small">よくやるメニューを保存しておくと、次からここで選んで同じ種目・セット数で始められます。</p>') +
      (noBlank ? '' : '<button class="btn ghost block" data-act="startFree">白紙から記録する</button>' +
      '<p class="muted small">白紙から記録したときも、終わったあとの画面でその内容をメニューとして保存できます。</p>') + '</section>';
  },

  /** 保存したメニューで始める（text は音声で始めたときの聞き取った文） */
  start: function (id, text) {
    var m = MyMenu.find(id);
    if (!m) return;
    if (MyMenu.isEmpty(m)) {   // v64：種目が空のメニューでは始めない（画面のエラーを防ぐ）。データはそのまま
      var msg = '「' + m.name + '」には種目がまだ入っていないよ。「編集」で種目を足すか、「白紙から記録する」で始めてね。';
      if (text) reply(text, msg, true); else { VoiceUI.show('', msg, true); Speech.speak(msg); }
      return;
    }
    if (S.draft && !confirm('途中のトレーニングの記録を破棄して、新しく始めますか？')) return;
    S.draft = { id: newId(), startedAt: new Date().toISOString(), type: '個別', title: m.name, myMenuId: m.id, myMenuName: m.name,
                items: m.items.map(function (it) {
                  var ex = findExercise(it.name);
                  return makeItem({ name: ex ? ex.name : it.name, category: ex ? ex.category : '', reps: it.reps, sets: it.sets, rest: it.rest }, true);
                }) };
    applyBackdate(S.draft);   // 記録し忘れた日の分を選んでいたら、その日の記録にする（v26）
    saveDraft();
    renderSession();
    Avatar.feedback('success');
    var say = announceStart(Talk.ok() + m.name + 'を始めるよ。');   // 種目の一覧を伝えて、どれから始めるか選んでもらう（app.js）
    if (text) reply(text, say); else Speech.speak(say);
  },

  // ---------------- 作成・編集の画面 ----------------
  /** id があればそのメニューを編集、無ければ新しく作る。items を渡すとその内容で作り始める */
  edit: function (id, items, name) {
    var m = id ? MyMenu.find(id) : null;
    S.edit = { id: m ? m.id : '', name: m ? m.name : (name || ''),
               items: (m ? (MyMenu.isEmpty(m) ? [{ name: '', sets: 3, reps: 10, rest: 60 }] : m.items) : items || [{ name: '', sets: 3, reps: 10, rest: 60 }]).map(function (it) {   // v64：空のメニューは1行目を用意
                 return { name: it.name, sets: it.sets, reps: it.reps, rest: it.rest || 0 };
               }) };
    MyMenu.renderEdit();
  },

  renderEdit: function (error) {
    S.view = 'mymenu';
    var e = S.edit;
    var num = function (cls, i, v, label, max) {
      return '<label class="mm-num"><span>' + label + '</span><input type="number" inputmode="numeric" min="0" max="' + max + '" class="' + cls + '" data-i="' + i + '" value="' + esc(v) + '"></label>';
    };
    // 「保存する」は画面の下のバー（dock.js）にある
    // v30：名前と種目は1枚のカードにまとめる
    var html = '<div class="group"><div class="topbar"><h1>' + (e.id ? 'メニューを編集' : 'メニューを作る') + '</h1><button class="btn ghost" data-mm="cancel">やめる</button></div>' +
      msgHtml('error', error) +
      '<label for="mmName">メニューの名前</label><input id="mmName" class="input-pill" maxlength="30" placeholder="例：上半身A" value="' + esc(e.name) + '">' +
      '<p class="muted small">「' + esc(e.name || '上半身A') + 'を始める」と話しかけると始まります。</p>' +
      '<section class="sec"><h2>種目</h2>' + e.items.map(function (it, i) {
        // v106：パソコンでは左の取っ手をつかんで並べ替えられる（スマホは今までどおり ▲▼）
        return '<div class="mm-item" data-mm-row="' + i + '"><div class="row nowrap"><span class="mm-drag" draggable="true" data-i="' + i + '" title="ドラッグで並べ替え" aria-hidden="true"></span><span class="mm-no">' + (i + 1) + '</span>' +
          '<input class="mm-name" data-i="' + i + '" list="exList" placeholder="種目名" value="' + esc(it.name) + '" style="flex:1">' +
          (i > 0 ? '<button class="btn ghost icon-btn" data-mm="up" data-i="' + i + '" aria-label="上へ">' + Icon('up', 20) + '</button>' : '') +
          (i < e.items.length - 1 ? '<button class="btn ghost icon-btn" data-mm="down" data-i="' + i + '" aria-label="下へ">' + Icon('down', 20) + '</button>' : '') +
          '<button class="btn ghost icon-btn danger-text" data-mm="del" data-i="' + i + '" aria-label="消す">' + Icon('trash', 20) + '</button></div>' +
          '<div class="mm-nums">' + num('mm-sets', i, it.sets, 'セット', 6) + num('mm-reps', i, it.reps, '回数', 100) + num('mm-rest', i, it.rest, 'レスト(秒)', 900) + '</div></div>';
      }).join('') +
      quickAddHtml(e.items.map(function (it) { return it.name; }), 'mm') +   // v110：最近やった種目を1回押すだけで足す
      '<button class="btn sub btn-pill block" data-mm="add">' + Icon('plus', 18) + '種目を追加</button>' +
      '<datalist id="exList">' + S.home.exercises.map(function (x) { return '<option value="' + esc(x.name) + '">'; }).join('') + '</datalist></section>' +
      // v106：入れ終わったところ（画面のいちばん下）にも保存のボタン（下のバーの「保存する」と同じ動き）
      '<button class="btn big block mm-save-bottom" data-mm="save">' + Icon('check', 20) + '保存する</button>' +
      (e.id ? '<button class="btn ghost block danger-text" data-mm="remove">このメニューを消す</button>' : '') + '</div>';
    app.innerHTML = html;
  },

  /** 入力欄の内容を S.edit に取り込む（行の追加・並べ替えの前に呼ぶ） */
  readForm: function () {
    var e = S.edit, el = document.getElementById('mmName');
    if (el) e.name = el.value;
    var val = function (cls, i) { var x = app.querySelector('.' + cls + '[data-i="' + i + '"]'); return x ? x.value : ''; };
    e.items.forEach(function (it, i) {
      it.name = val('mm-name', i).trim(); it.sets = Number(val('mm-sets', i)) || 1; it.reps = Number(val('mm-reps', i)) || 0; it.rest = Number(val('mm-rest', i)) || 0;
    });
  },

  save: function () {
    MyMenu.readForm();
    var e = S.edit, items = e.items.filter(function (it) { return it.name; });
    if (!e.name.trim()) return MyMenu.renderEdit('メニューの名前を入れてください。');
    if (!items.length) return MyMenu.renderEdit('種目を1つ以上入れてください。');
    items.forEach(function (it) { var ex = findExercise(it.name); if (ex) it.name = ex.name; });   // 呼び方の候補で入れた名前は正式名にそろえる
    document.querySelectorAll('[data-mm="save"]').forEach(function (b) { b.disabled = true; });   // 二重に押されないように
    MyMenu.send({ id: e.id, name: e.name.trim(), items: items }).then(function (res) {
      S.edit = null;
      renderHome('「' + res.menu.name + '」を保存しました。');
      Avatar.feedback('success');
      Speech.speak(Talk.ok() + res.menu.name + 'を保存したよ。次からホームで選んで始められるよ。');
    }).catch(function (err) { MyMenu.renderEdit(err.message); });
  },

  remove: function () {
    var e = S.edit;
    if (!confirm('「' + e.name + '」を消しますか？（これまでの記録は消えません）')) return;
    Api.call('deleteMyMenu', { token: S.token, id: e.id }).then(function (res) {
      S.home.myMenus = res.myMenus; Store.set('home', S.home); S.edit = null;
      renderHome('メニューを消しました。');
    }).catch(function (err) { MyMenu.renderEdit(err.message); });
  },

  /** サーバーに保存して、ホームのデータ（端末に保存しているもの）も新しくする */
  send: function (menu) {
    return Api.call('saveMyMenu', { token: S.token, menu: menu }).then(function (res) {
      S.home.myMenus = res.myMenus; Store.set('home', S.home);
      return res;
    });
  },

  // ---------------- 終了画面から保存 ----------------
  /** 今回のトレーニングの内容（✓を付けたセットがある種目）をメニューの形にする */
  fromDraft: function (dr) {
    return dr.items.filter(function (it) { return it.sets.some(function (s) { return s.done; }); }).map(function (it) {
      var done = it.sets.filter(function (s) { return s.done; });
      return { name: it.name, sets: done.length, reps: Number(done[done.length - 1].r) || (it.planned ? it.planned.reps : 0), rest: it.rest || 0 };
    });
  },

  /** 終了画面に出すカード（自分のメニューで記録したときだけ） */
  finishCard: function (dr, notice) {
    if (dr.type !== '個別') return '';
    var items = MyMenu.fromDraft(dr);
    if (!items.length) return '';
    var src = dr.myMenuId ? MyMenu.find(dr.myMenuId) : null;
    return '<section class="mm-finish"><div class="mm-finish-head"><span class="mm-icon">' + Icon('bookmark', 24) + '</span><b>今日の内容を自分のメニューに保存</b></div>' + msgHtml('ok', notice) +
      '<p class="small">' + items.map(function (it) { return esc(it.name) + ' ' + it.reps + '回×' + it.sets; }).join('・') + '</p>' +
      (src ? '<button class="btn sub btn-pill block" data-mm="saveFinish" data-over="1">「' + esc(src.name) + '」を今日の内容で更新する</button>' : '') +
      '<label for="mmFinishName">' + (src ? '別の名前で保存' : 'メニューの名前') + '</label><div class="row nowrap">' +
      '<input id="mmFinishName" class="input-pill" maxlength="30" placeholder="例：上半身A" style="flex:1"><button class="btn sub btn-pill" data-mm="saveFinish">保存</button></div>' +
      '<p class="muted small">保存すると、次からホームで選んで同じ種目・セット数で始められます（トレーニングの記録の保存は下の「記録を保存する」）。</p></section>';
  },

  saveFromFinish: function (overwrite) {
    var dr = S.draft, src = overwrite && dr.myMenuId ? MyMenu.find(dr.myMenuId) : null;
    var nameEl = document.getElementById('mmFinishName');
    var name = src ? src.name : (nameEl ? nameEl.value.trim() : '');
    if (!name) { alert('メニューの名前を入れてください。'); if (nameEl) nameEl.focus(); return Promise.resolve(); }
    return MyMenu.send({ id: src ? src.id : '', name: name, items: MyMenu.fromDraft(dr) }).then(function (res) {
      dr.myMenuId = res.menu.id; dr.myMenuName = res.menu.name; dr.title = res.menu.name; saveDraft();
      renderFinish(null, '「' + res.menu.name + '」を保存しました。');
      return res;
    }).catch(function (err) { alert('保存できませんでした：' + err.message); });
  },

  /** 終了画面で「マイメニューに保存」と話したとき */
  voiceSaveFromFinish: function (text) {
    var dr = S.draft;
    if (dr.type !== '個別' || !MyMenu.fromDraft(dr).length) return reply(text, '自分のメニューで記録したときに保存できるよ。', true);
    if (dr.myMenuId && MyMenu.find(dr.myMenuId)) {
      return MyMenu.saveFromFinish(true).then(function (res) { if (res) reply(text, Talk.ok() + res.menu.name + 'を今日の内容で更新したよ。'); });
    }
    var el = document.getElementById('mmFinishName');
    if (el) el.focus();
    reply(text, 'メニューの名前を入れて「保存」を押してね。');
  }
};

// data-mm の付いたボタンを押したときの動き。画面の下のバー（dock.js）の「保存する」もここを通る
app.addEventListener('click', function (e) {
  var t = e.target.closest('[data-mm]');
  if (t) MyMenu.onClick(t);
});

// v106：パソコンのドラッグで種目の順番を入れ替える（並べ替えたあとは ▲▼ と同じく readForm → renderEdit）
MyMenu.dragFrom = null;
app.addEventListener('dragstart', function (e) {
  var h = e.target.closest && e.target.closest('.mm-drag');
  if (!h || S.view !== 'mymenu') return;
  MyMenu.dragFrom = Number(h.dataset.i);
  try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(MyMenu.dragFrom)); var row = h.closest('.mm-item'); if (row && e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(row, 20, 20); } catch (err) {}
  var r = h.closest('.mm-item'); if (r) r.classList.add('dragging');
});
app.addEventListener('dragover', function (e) {
  if (MyMenu.dragFrom === null || S.view !== 'mymenu') return;
  var row = e.target.closest && e.target.closest('.mm-item'); if (!row) return;
  e.preventDefault();
  Array.prototype.forEach.call(app.querySelectorAll('.mm-item.drop'), function (x) { if (x !== row) x.classList.remove('drop'); });
  row.classList.add('drop');
});
app.addEventListener('drop', function (e) {
  if (MyMenu.dragFrom === null || S.view !== 'mymenu') return;
  var row = e.target.closest && e.target.closest('.mm-item'); e.preventDefault();
  var from = MyMenu.dragFrom, to = row ? Number(row.dataset.mmRow) : from; MyMenu.dragFrom = null;
  if (from === to || isNaN(to)) { MyMenu.renderEdit(); return; }
  MyMenu.readForm(); var ed = S.edit, it = ed.items.splice(from, 1)[0]; ed.items.splice(to, 0, it); MyMenu.renderEdit();
});
app.addEventListener('dragend', function () {
  if (MyMenu.dragFrom === null) return;
  MyMenu.dragFrom = null;
  Array.prototype.forEach.call(app.querySelectorAll('.mm-item.drop, .mm-item.dragging'), function (x) { x.classList.remove('drop', 'dragging'); });
});

MyMenu.onClick = function (t) {
  var i = Number(t.dataset.i), ed = S.edit;
  if (t.dataset.bd !== undefined && t.dataset.mm === 'start') S.backdate = Number(t.dataset.bd) || 0;   // カレンダーから追加（v27）
  switch (t.dataset.mm) {
    case 'start': MyMenu.start(t.dataset.id); break;
    case 'edit': MyMenu.edit(t.dataset.id); break;
    case 'new': MyMenu.edit(null); break;
    case 'cancel': S.edit = null; renderHome(); break;
    case 'add': MyMenu.readForm(); var last = ed.items[ed.items.length - 1];
      ed.items.push({ name: '', sets: last ? last.sets : 3, reps: last ? last.reps : 10, rest: last ? last.rest : 60 }); MyMenu.renderEdit();
      var inputs = app.querySelectorAll('.mm-name'); if (inputs.length) inputs[inputs.length - 1].focus(); break;
    case 'del': MyMenu.readForm(); ed.items.splice(i, 1); if (!ed.items.length) ed.items.push({ name: '', sets: 3, reps: 10, rest: 60 }); MyMenu.renderEdit(); break;
    case 'up': case 'down': MyMenu.readForm(); var j = i + (t.dataset.mm === 'up' ? -1 : 1);
      var tmp = ed.items[i]; ed.items[i] = ed.items[j]; ed.items[j] = tmp; MyMenu.renderEdit(); break;
    case 'save': MyMenu.save(); break;
    case 'addQuick': MyMenu.readForm();   // v110：最近やった種目のボタン（空の行があればそこに入れる）
      var lastRow = ed.items[ed.items.length - 1], empty = ed.items.filter(function (x) { return !x.name; })[0];
      if (empty) empty.name = t.dataset.name;
      else ed.items.push({ name: t.dataset.name, sets: lastRow ? lastRow.sets : 3, reps: lastRow ? lastRow.reps : 10, rest: lastRow ? lastRow.rest : 60 });
      MyMenu.renderEdit(); break;
    case 'remove': MyMenu.remove(); break;
    case 'saveFinish': MyMenu.saveFromFinish(t.dataset.over === '1'); break;
  }
};

/**
 * ===== v60：ホームの中の「トレーニング」タブ（RIKKIO 段階2） =====
 *   画面名（S.view）は 'home' のまま。S.tab（'home' / 'training'）で描き分ける。
 *   こうすると、声の操作・覚えた言い回し（画面＝home）・Apps Script は今のまま使える。
 *   中身：今日のメニュー → Dayを選ぶ → 自分のメニュー（白紙から記録するも含む）→ 種目一覧 → 種目の詳しい情報
 *   始める・記録・保存は、今までの startDay・startFree・MyMenu.start をそのまま使う。
 *   種目の情報は、今あるデータ（ホームのデータ・前回の記録・myStats の自己ベストと順位）だけを出す。
 */
var Training = {
  /** v93：トレーニングのタブの中の切り替え（記録のタブをまとめた。keke さんの決定） */
  segHtml: function (on) {
    return '<div class="tabs tr-seg" role="tablist">' + [['menu', 'trainingTab', 'メニュー'], ['records', 'records', '記録'], ['phys', 'phys', 'フィジカル測定']].map(function (t) {
      return '<button class="tab' + (on === t[0] ? ' on' : '') + '" data-act="' + t[1] + '" role="tab" aria-selected="' + (on === t[0]) + '">' + t[2] + '</button>';
    }).join('') + '</div>';
  },
  ex: null,   // 詳しい情報を開いている種目の名前（null＝種目一覧）
  statsErr: false,

  /** トレーニングタブを描く（v61：左＝メニュー（Day・自分のメニュー・白紙から）、右＝種目一覧か種目の詳しい情報。スマホは1列） */
  render: function () {
    S.view = 'home'; S.tab = 'training';
    var h = S.home, html = homeTopHtml() + Training.segHtml('menu');   // v93：メニュー｜記録｜フィジカル測定
    if (S.draft) {
      html += '<div class="hcard home-draft"><h2>途中のトレーニングがあります</h2><p class="muted">' + esc(S.draft.title) + '</p>' +
        '<div class="row"><button class="btn btn-pill" data-act="resume">' + Icon('play', 20) + '続きから</button>' +
        '<button class="btn ghost" data-act="discard">破棄</button></div></div>';
    }
    var order = h.suggestion.order, first = order[0];
    var left = '';
    // v106：縦に ① 今日のおすすめ → ② チームメニュー（Day一覧）→ ③ 自分のメニュー → ④ 白紙から → ⑤ 種目ライブラリ（統合指示書 3-2）
    if (h.days.length) {
      // ① 今日のおすすめ（独立した大きめの表示）
      left += '<section class="hcard tr-menu tr-rec"><div class="hcard-head"><span class="kicker">今日のおすすめ</span></div>';
      if (first) {
        var d0 = findDay(first);
        left += '<div class="tr-day-title">Day' + d0.day + (d0.dayName ? '　' + esc(d0.dayName) : '') + '</div><p class="muted small">' + esc(h.suggestion.reason) + '・' + d0.items.length + '種目</p>' +
          '<button class="btn btn-pill big block" data-act="startDay" data-day="' + d0.day + '">' + Icon('play', 22) + 'はじめる</button>';
      } else {
        left += '<p class="tr-alldone"><b>今週のメニューは全部できたね！</b><br><span class="muted small">もう一度やるときは、下のDayから始めてね。</span></p>';
      }
      left += '</section>';
      // ② チームメニュー（横長の行。行を押すと、そのDayの種目が開く。開いているDayは画面の中だけで覚える）
      left += '<section class="hcard tr-team"><div class="hcard-head"><span class="kicker">チームメニュー</span><span class="small muted">' + h.days.length + 'Day</span></div><div class="tr-days">' + h.days.map(function (d) {
        var done = h.doneDays[d.day], rank = order.indexOf(d.day), open = Training.openDay === d.day;
        return '<div class="tr-day-row' + (d.day === first ? ' rec' : '') + (open ? ' open' : '') + '"><span class="tr-rank">' + (rank >= 0 ? rank + 1 : '') + '</span>' +
          '<button class="tr-day-text tr-day-toggle" data-act="trDay" data-day="' + d.day + '" aria-expanded="' + open + '"><b>Day' + d.day + (d.dayName ? ' ' + esc(d.dayName) : '') + '</b>' +
          '<span class="small muted">' + esc([rank === 0 ? 'おすすめ' : rank > 0 ? 'おすすめ' + (rank + 1) + '番め' : '', done ? '済み（' + String(done).slice(5).replace('-', '/') + '）' : '', d.weekday ? '推奨 ' + d.weekday + '曜' : '', d.items.length + '種目'].filter(String).join('・')) + '</span></button>' +
          '<button class="btn sub btn-pill small" data-act="startDay" data-day="' + d.day + '">' + (done ? 'もう一度' : '始める') + '</button>' +
          (open ? '<ul class="tr-day-items">' + applySavedOrder(d.items, d.day).map(function (it) {
            return '<li><span>' + esc(it.name) + '</span><span class="muted small">' + (it.reps ? esc(it.reps) + '回×' + esc(it.sets || 1) : '') + '</span></li>'; }).join('') + '</ul>' : '') + '</div>';
      }).join('') + '</div></section>';
    }
    // ③ 自分のメニュー（作る・編集・始めるは今までの部品）
    left += '<section class="hcard tr-mymenu">' + MyMenu.homeCard(true) + '</section>';   // v104b：チームのDayと見分けやすいよう印を付ける（CSS）
    // ④ 白紙から始める
    left += '<section class="hcard tr-blank"><div class="hcard-head"><span class="kicker">白紙から始める</span></div>' +
      '<p class="muted small">メニューを決めずに、やった種目を記録するよ。終わったあとにメニューとして保存もできるよ。</p>' +
      '<button class="btn sub btn-pill block" data-act="startFree">白紙から記録する</button></section>';
    // ⑤ 種目ライブラリ（最初は閉じておく。種目を選んでいるときは、その種目の詳しい情報）。一覧・検索の中身は今のまま（保留の案）
    var lib = Training.ex ? Training.detailHtml(Training.ex)
      : '<details class="tr-lib"' + (Training.libOpen ? ' open' : '') + '><summary class="tr-lib-head">' + Icon('book', 18) + '種目ライブラリ<span class="small muted">' + Training.exercises().length + '種目</span></summary>' + Training.listHtml() + '</details>';
    html += '<div class="tr-grid tr-stack' + (Training.ex ? ' tr-has-detail' : '') + '"><div class="tr-left">' + left + '</div><div class="tr-right">' + lib + '</div></div>';
    html += '<p class="ver">' + esc(APP_VERSION) + '</p>';
    app.innerHTML = html;
    if (!Training.ex && Training.part) Training.filter('');   // v110：部位で絞っていたら、描き直したあとも絞る
    if (Training.ex) Training.loadStats();
  },

  /** 種目一覧（名前で探せる） */
  // v110：種目ライブラリは部位ごとのまとまり（押すと開く）＋名前の検索＋部位で絞るボタン（keke さんの決定：種目一覧 A・検索 C の代わりの案）
  PARTS: ['上半身', '下半身', '全身', 'その他'],
  part: '',          // 部位で絞る（'' ＝すべて）。画面の中だけで覚える
  openParts: {},     // 開いている部位のまとまり
  listHtml: function () {
    var list = Training.exercises();
    if (!list.length) return '';
    var groups = {};
    list.forEach(function (e) { var k = Training.PARTS.indexOf(e.part) >= 0 ? e.part : 'その他'; (groups[k] = groups[k] || []).push(e); });
    var chip = function (k, label) { return '<button class="tr-chip' + (Training.part === k ? ' on' : '') + '" data-trpart="' + k + '" aria-pressed="' + (Training.part === k) + '">' + label + '</button>'; };
    return '<section class="hcard tr-list"><div class="hcard-head"><span class="kicker">種目一覧</span><span class="small muted">' + list.length + '種目</span></div>' +
      '<input id="trSearch" type="search" placeholder="種目名で探す" autocomplete="off" aria-label="種目名で探す">' +
      '<div class="tr-chips" role="group" aria-label="部位で絞る">' + chip('', 'すべて') + Training.PARTS.filter(function (k) { return k !== 'その他' && groups[k]; }).map(function (k) { return chip(k, k); }).join('') + '</div>' +
      '<div class="tr-ex-list">' + Training.PARTS.filter(function (k) { return groups[k]; }).map(function (k) {
        return '<details class="tr-grp" data-part="' + k + '"' + (Training.openParts[k] ? ' open' : '') + '><summary class="tr-grp-head"><b>' + k + '</b><span class="small muted tr-grp-n">' + groups[k].length + '</span></summary>' +
          groups[k].map(function (e) {
            return '<button class="tr-ex" data-act="trEx" data-name="' + esc(e.name) + '" data-part="' + k + '" data-key="' + esc(Training.searchKey(e.name + ' ' + (e.aliases || ''))) + '">' +
              '<span class="tr-ex-name">' + esc(e.name) + '</span><span class="small muted">' + esc(e.category || '') + '</span>' + Icon('right', 16) + '</button>';
          }).join('') + '</details>';
      }).join('') + '</div><p class="muted small tr-ex-none" hidden>見つかりませんでした。</p></section>';
  },

  /** 種目一覧：今のメニューの種目と種目マスタ（同じ名前は1つ）。部位 → 名前 の順 */
  exercises: function () {
    var h = S.home, map = {};
    (h.exercises || []).forEach(function (e) { if (e.name) map[e.name] = { name: e.name, part: e.part || '', category: e.category || '', aliases: e.aliases || '' }; });
    h.days.forEach(function (d) { d.items.forEach(function (it) {
      var e = map[it.name] || (map[it.name] = { name: it.name, part: '', category: '', aliases: '' });
      if (!e.category && it.category) e.category = it.category;
    }); });
    var order = { '下半身': 1, '上半身': 2, '全身': 3 };
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return (order[a.part] || 9) - (order[b.part] || 9) || String(a.name).localeCompare(b.name, 'ja');
    });
  },

  /** 種目の詳しい情報（今あるデータだけ。取れない項目は出さない） */
  detailHtml: function (name) {
    var h = S.home, e = Training.exercises().filter(function (x) { return x.name === name; })[0] || { name: name, part: '', category: '' };
    var uses = [];
    h.days.forEach(function (d) { d.items.forEach(function (it) { if (it.name === name) uses.push({ d: d, it: it }); }); });
    var last = latestOf(name);
    var meta = [e.part ? '部位：' + e.part : '', e.category ? 'カテゴリー：' + e.category : ''].filter(String).join('　');
    var html = '<section class="hcard tr-detail"><button class="btn ghost" data-act="trBack">' + Icon('left', 18) + '種目ライブラリ</button>' +
      '<h1 class="tr-ex-title">' + esc(name) + '</h1>' + (meta ? '<p class="muted small">' + esc(meta) + '</p>' : '');
    // 説明文・動画は今は無いので出さない（入れるようになったら、この場所に出す）
    html += '<div class="tr-media" hidden></div>';
    if (uses.length) {
      html += '<div class="tr-sec"><h2>メニュー上の回数・セット</h2>' + uses.map(function (u) {
        var it = u.it, parts = [it.reps ? it.reps + '回 × ' + (it.sets || 1) + 'セット' : '', it.tempo ? 'テンポ ' + it.tempo : '', it.rest ? 'レスト ' + it.rest + '秒' : '', it.rir && it.rir !== '-' ? 'RIR ' + it.rir : ''].filter(String);
        return '<p class="tr-line"><b>Day' + u.d.day + (u.d.dayName ? '（' + esc(u.d.dayName) + '）' : '') + '</b><br>' + esc(parts.join('・') || '―') + '</p>';
      }).join('') + '</div>';
    }
    if (last) html += '<div class="tr-sec"><h2>前回の記録</h2><p class="tr-line">' + esc(last.date) + '　' + esc(last.sets) + '</p></div>';
    html += '<div class="tr-sec" id="trStats">' + Training.statsHtml(name) + '</div>';
    html += uses.map(function (u) {
      return '<button class="btn btn-pill block" data-act="startDay" data-day="' + u.d.day + '">' + Icon('play', 20) + 'この種目があるDay' + u.d.day + 'を始める</button>';
    }).join('');
    return html + '</section>';
  },

  /** 自己ベスト・順位（myStats。コーチの質問と同じデータ。無いときは何も出さない） */
  statsHtml: function (name) {
    if (!QA.fresh('stats')) return Training.statsErr ? '' : '<h2>自己ベスト・順位</h2><p class="muted small">読み込み中…</p>';
    var st = QA.data.stats, e = st.training && st.training.exercises && st.training.exercises[name];
    if (!e || (!e.best && !e.rank)) return '';
    var out = '<h2>自己ベスト・順位</h2>';
    if (e.best) out += '<p class="tr-line">自己ベスト　<b>' + esc(e.best.w) + 'kg' + (e.best.r ? ' × ' + esc(e.best.r) + '回' : '') + '</b>（' + esc(e.best.date) + '）</p>';
    if (e.rank) out += '<p class="tr-line">チーム内の順位　<b>' + esc(e.rank.of) + '人中' + esc(e.rank.rank) + '位</b>（最近' + Math.round((st.rankDays || 92) / 30) + 'か月の最高重量）</p>';
    return out;
  },

  /** 自己ベスト・順位のデータを読み込んで、開いたままなら書き直す */
  loadStats: function () {
    if (QA.fresh('stats')) return;
    var name = Training.ex;
    QA.load('stats').then(function () {
      var box = document.getElementById('trStats');
      if (box && Training.ex === name) box.innerHTML = Training.statsHtml(name);
    }).catch(function () {
      Training.statsErr = true;   // 読めないときは自己ベスト・順位の欄を出さない
      var box = document.getElementById('trStats');
      if (box) box.innerHTML = '';
    });
  },

  /**
   * 検索用の文字（v67）：VoiceParser.norm のあと、ひらがなをカタカナにそろえる（「すくわっと」でも「スクワット」が見つかる）。
   *   種目名・保存データは変えない。漢字の種目名の読みは推測しない（読みのデータが無いので、漢字は漢字で探す）
   */
  searchKey: function (s) {
    return VoiceParser.norm(s).replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
  },

  /** 種目一覧の絞り込み（画面は描き直さない：入力中の文字が消えないように） */
  /** v110：名前（q）と部位（Training.part）で絞る。探しているときは、当てはまる種目があるまとまりを開く */
  filter: function (q) {
    var key = Training.searchKey(q || ''), part = Training.part, shown = 0, active = !!key || !!part;
    app.querySelectorAll('.tr-ex').forEach(function (b) {
      var ok = (!key || b.dataset.key.indexOf(key) >= 0) && (!part || b.dataset.part === part);
      b.hidden = !ok; if (ok) shown++;
    });
    app.querySelectorAll('.tr-grp').forEach(function (g) {
      var n = g.querySelectorAll('.tr-ex:not([hidden])').length;
      g.hidden = n === 0;
      var cnt = g.querySelector('.tr-grp-n'); if (cnt) cnt.textContent = active ? n + ' / ' + g.querySelectorAll('.tr-ex').length : g.querySelectorAll('.tr-ex').length;
      if (active) g.open = n > 0; else g.open = !!Training.openParts[g.dataset.part];
    });
    var none = app.querySelector('.tr-ex-none'); if (none) none.hidden = shown > 0;
  }
};
app.addEventListener('input', function (e) { if (e.target.id === 'trSearch') Training.filter(e.target.value); });
// v110：部位で絞るボタン・まとまりの開閉（開いたまとまりは画面の中だけで覚える）
app.addEventListener('click', function (e) {
  var c = e.target.closest('[data-trpart]');
  if (!c) return;
  Training.part = Training.part === c.dataset.trpart ? '' : c.dataset.trpart;
  app.querySelectorAll('[data-trpart]').forEach(function (b) { var on = b.dataset.trpart === Training.part; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  var q = document.getElementById('trSearch'); Training.filter(q ? q.value : '');
});
app.addEventListener('toggle', function (e) {
  var g = e.target;
  if (!g.classList || !g.classList.contains('tr-grp')) return;
  var q = document.getElementById('trSearch');
  if (!(q && q.value) && !Training.part) Training.openParts[g.dataset.part] = g.open;   // 探しているときの自動の開閉は覚えない
}, true);
