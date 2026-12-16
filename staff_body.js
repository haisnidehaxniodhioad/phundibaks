/**
 * staff_body.js ― スタッフ画面の「InBody」タブと「体重」タブ（Phase 3c）
 *
 * InBodyタブ: 体組成Excel（InBody結果）の取り込み、ランキング（FFMI・除脂肪体重・体脂肪率・体重）、
 *             フィジカルレポートのPDF（学年まとめ）、Excel（ランキング・最新値）
 * 体重タブ  : 体重管理表の取り込み、測定日ごとの体重一覧（未測定は赤・前回比・4週前比）、
 *             体重レポートのPDF（学年まとめ）、Excel（一覧・全履歴）
 * InBodyタブの一番下に「基準の設定（全員共通）」（body_base.js・Phase 3e）。
 * v39：InBody・体重タブで選手の名前を押すと、その選手のフィジカルレポート（InBody／体重）を直接開く（staff.js の Staff.openReport）。
 * 取り込みは、それぞれのタブで対応するファイルだけを受け付ける（違うファイルを選ぶと知らせる）。
 */
var StaffBody = {
  kind: 'inbody', parsed: null, fileName: '', importDate: '', result: '', openImport: false,
  metric: 'ffmi', rankDate: '', weightDate: '', weightSort: 'roster',
  rankMode: 'day',   // v111：測定日を選んだとき 'day'＝その日に測った人だけ（最初）／'latest'＝その日以前の各自の最新

  /** v111：ランキングに使う1人の記録（list は日付の古い順）。date が無ければ最新、date があれば rankMode で決める */
  rankRec: function (list, date) {
    if (date && StaffBody.rankMode === 'day') return list.filter(function (r) { return r.date === date; }).pop() || null;
    var l = list.filter(function (r) { return !date || r.date <= date; });
    return l[l.length - 1] || null;
  },
  /** v111：ランキングの対象の説明（「2026-11-28に測った人」など） */
  rankWhat: function (date) {
    if (!date) return '最新の記録';
    return StaffBody.rankMode === 'day' ? date + 'に測った人' : date + '以前の最新の記録';
  },

  render: function (kind) {
    StaffBody.kind = kind;
    if (!Staff.body) {
      app.innerHTML = Staff.frame('<div class="loading">読み込み中…</div>');
      Staff.loadBody().then(function () { StaffBody.render(kind); }).catch(Staff.fail);
      return;
    }
    // v65：いちばん上に最新の状況。v71：取り込みはそのすぐ下（いちばん下だと見つけにくかったため）
    var view = kind === 'weight' ? StaffBody.weightView() : StaffBody.inbodyView() + BodyBase.teamCard();
    app.innerHTML = Staff.frame(StaffBody.summaryCard(kind) + StaffBody.importCard(kind) + view);
    if (StaffBody.openImport) {   // v71：管理・設定の「取り込み」から来たときは、取り込みを開いてそこまで動く
      StaffBody.openImport = false;
      var card = document.querySelector('.import-card');
      if (card) { card.open = true; setTimeout(function () { card.scrollIntoView({ block: 'start' }); window.scrollBy(0, -130); }, 0); }
    }
  },

  /** v65：最新の状況（測定日・測った人数・平均）。推移は選手名から開くフィジカルレポートで見る */
  summaryCard: function (kind) {
    var people = StaffBody.people(), key = kind === 'weight' ? 'weight' : 'inbody';
    var last = function (a) { var l = a[key].filter(function (r) { return kind !== 'weight' || r.src !== '本人'; }); return l.length ? l.reduce(function (x, y) { return y.date >= x.date ? y : x; }) : null; };
    var latest = people.map(last).filter(Boolean);
    var day = latest.map(function (r) { return r.date; }).sort().pop() || '';
    var onDay = latest.filter(function (r) { return r.date === day; }).length;
    var avg = function (k) { var v = latest.map(function (r) { return Body.num(r[k]); }).filter(function (x) { return x !== null; }); return v.length ? (v.reduce(function (s, x) { return s + x; }, 0) / v.length).toFixed(1) : '-'; };
    var box = function (label, val) { return '<div class="kpi"><span class="small muted">' + label + '</span><b>' + val + '</b></div>'; };
    var md = day ? esc(day.slice(5).replace('-', '/')) : 'なし';
    var who = (Staff.filter.grade || '全学年') + (Staff.filter.team ? '・' + Staff.filter.team + 'チーム' : '');
    return '<div class="card data-sum"><h2>' + (kind === 'weight' ? '体重' : 'InBody') + 'の最新の状況</h2><div class="kpi-grid">' +
      box('いちばん新しい測定日', md) + box('その日に測った人', onDay + ' / ' + people.length + '人') +
      (kind === 'weight' ? box('体重の平均（各選手の最新）', avg('weight') + 'kg') :
        box('FFMIの平均（各選手の最新）', avg('ffmi')) + box('体脂肪率の平均', avg('fat') + '%')) + '</div>' +
      '<p class="muted small">' + esc(who) + '・在籍中の選手。選手名を押すと、その選手のフィジカルレポート（推移のグラフ）を開きます。' + (kind === 'weight' ? '本人が入れた体重は測定日に数えません。' : '') + '</p></div>';
  },

  /** 絞り込み後の選手（在籍中のみ）。withCoach＝学生コーチへ移った人（選手のころの記録）も入れる（v114） */
  people: function (withCoach) {
    var f = Staff.filter;
    return Staff.body.athletes.filter(function (a) { return (a.active || (withCoach && a.coach)) && !StaffQA.isTest(a) && (!f.grade || a.grade === f.grade) && (!f.team || a.team === f.team); });   // v87：テスト用を除く
  },
  /** v114：学生コーチへ移った人を入れるのは、測定日を選んで「この日に測った人だけ」のとき（各自の最新を並べるときは入れない） */
  withCoach: function (date) { return !!date && StaffBody.rankMode === 'day'; },

  // ---------------- 取り込み ----------------
  importCard: function (kind) {
    var label = kind === 'weight' ? '体重管理表' : '体組成Excel（InBody結果）';
    var p = StaffBody.parsed && StaffBody.parsed.kind === kind ? StaffBody.parsed : null;
    var hasData = Staff.body.athletes.some(function (a) { return kind === 'weight' ? a.weight.length : a.inbody.length; });
    var open = p || StaffBody.result || !hasData ? ' open' : '';   // まだ記録が無いときは最初から開いておく
    var html = '<details class="card import-card"' + open + '><summary><b>' + Icon('download', 18) + ' ' + label + 'を取り込む</b></summary>' +
      '<p class="muted small">ファイルを選ぶと読み取り、Excelに入っているすべての測定日を取り込みます（同じ選手・同じ日は上書き）。ファイルはこの端末の中で読むだけで、保存はしません。</p>' +
      '<input type="file" accept=".xlsx,.xls" data-sb="file">';
    if (StaffBody.result) html += '<div class="msg ok">' + esc(StaffBody.result) + '</div>';
    if (p) {
      var roster = Staff.body.athletes.map(function (a) { return String(a.name).normalize('NFKC').replace(/\s/g, ''); });
      var date = StaffBody.importDate;
      var target = p.records.filter(function (r) { return !date || r.date === date; });
      var names = uniq(target.map(function (r) { return r.name; }));
      var unknown = names.filter(function (n) { return roster.indexOf(String(n).normalize('NFKC').replace(/\s/g, '')) < 0; });
      html += '<p><b>' + esc(StaffBody.fileName) + '</b>　測定日 ' + p.dates.length + '日分</p>' +
        '<label>取り込む測定日（ふつうは「すべての日付」のままでよい）</label><select class="sel" data-sb="importDate"><option value="">すべての日付（' + p.dates.length + '日分）</option>' +
        p.dates.slice().reverse().map(function (d) { return '<option' + (d === date ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select>' +
        '<p>取り込み対象：<b>' + target.length + '件</b>（' + names.length + '人）</p>' +
        (unknown.length ? '<div class="msg warn">選手マスタに無い名前（取り込まれません）：' + esc(unknown.join('、')) + '</div>' : '') +
        (p.warnings.length ? '<details class="msg warn"><summary>注意 ' + p.warnings.length + '件（範囲外の値・表記ゆれなど）</summary><div class="small">' +
          p.warnings.slice(0, 200).map(esc).join('<br>') + '</div></details>' : '') +
        '<button class="btn block big" data-sb="doImport"' + (target.length ? '' : ' disabled') + '>この内容で取り込む</button>';
    }
    return html + '</details>';
  },

  onFile: function (input) {
    var file = input.files && input.files[0], kind = StaffBody.kind;
    if (!file) return;
    StaffBody.fileName = file.name; StaffBody.importDate = ''; StaffBody.result = '';
    app.innerHTML = Staff.frame('<div class="loading">読み取り中…</div>');
    Importer.readFile(file).then(function (rows) {
      var parsed = Importer.parse(rows);
      if (parsed.kind !== kind) {
        StaffBody.parsed = null;
        StaffBody.result = '';
        StaffBody.render(kind);
        alert(parsed.kind === 'weight' ? 'このファイルは体重管理表のようです。「体重」タブで取り込んでください。'
                                       : 'このファイルは体組成Excel（InBody結果）のようです。「InBody」タブで取り込んでください。');
        return;
      }
      StaffBody.parsed = parsed;
      StaffBody.render(kind);
    }).catch(Staff.fail);
  },

  doImport: function () {
    var p = StaffBody.parsed, date = StaffBody.importDate, kind = StaffBody.kind;
    var rows = p.records.filter(function (r) { return !date || r.date === date; });
    if (!confirm((date || 'すべての日付') + ' の ' + rows.length + '件を取り込みます。同じ選手・同じ日の記録は上書きされます。よろしいですか？')) return;
    app.innerHTML = Staff.frame('<div class="loading">取り込み中…（件数が多いと数十秒かかります）</div>');
    Api.call('importBody', { token: S.token, kind: kind, fileName: StaffBody.fileName, rows: rows }).then(function (res) {
      Staff.body = null; StaffBody.parsed = null; StaffBody.weightDateSet = false;   // 取り込み後は最新の測定日を表示し直す
      StaffBody.result = '取り込みました：追加 ' + res.added + '件、上書き ' + res.updated + '件' +
        (res.skipped ? '、範囲外でスキップ ' + res.skipped + '件' : '') +
        (res.unknown.length ? '。選手マスタに無い名前：' + res.unknown.join('、') : '') +
        (res.duplicated.length ? '。同姓同名のため取り込めなかった名前：' + res.duplicated.join('、') : '');
      StaffBody.render(kind);
    }).catch(Staff.fail);
  },

  // ---------------- InBodyタブ ----------------
  inbodyView: function () {
    var metric = StaffBody.metric, date = StaffBody.rankDate, f = Staff.filter, people = StaffBody.people(StaffBody.withCoach(date));   // v114
    var dates = uniq([].concat.apply([], Staff.body.athletes.map(function (a) { return a.inbody.map(function (r) { return r.date; }); }))).sort().reverse();
    var rows = people.map(function (a) {
      var r = StaffBody.rankRec(a.inbody.filter(function (r) { return r[metric] !== ''; }), date);   // v111
      return r ? { id: a.id, name: a.name, grade: a.grade, value: r[metric], date: r.date } : null;
    }).filter(Boolean).sort(function (x, y) { return y.value - x.value; });
    var labels = { weight: '体重（InBody）', fat: '体脂肪率', lbm: '除脂肪体重', ffmi: 'FFMI' };   // 体重→体脂肪率→除脂肪体重→FFMIの順
    StaffBody.rankRows = rows.map(function (r, i) { return { rank: i > 0 && rows[i - 1].value === r.value ? '' : i + 1, id: r.id, name: r.name, grade: r.grade, value: r.value, date: r.date }; });
    StaffBody.rankTitle = labels[metric];
    StaffBody.rankSub = (f.grade || '全学年') + '・' + StaffBody.rankWhat(date) + '・' + rows.length + '人';

    var html = '<div class="card"><h2>InBodyのランキング</h2><div class="row">' +
      '<select class="sel" data-sb="metric">' + Object.keys(labels).map(function (k) { return '<option value="' + k + '"' + (metric === k ? ' selected' : '') + '>' + labels[k] + '</option>'; }).join('') + '</select>' +
      '<select class="sel" data-sb="rankDate"><option value="">最新の記録</option>' + dates.map(function (d) { return '<option' + (d === date ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select>' +
      Staff.select('grade', '学年', uniq(Staff.body.athletes.map(function (a) { return a.grade; }))) + '</div>' +
      // v111：測定日を選んだときは「この日に測った人だけ／全員の最新」を切り替える（掲示物・PDF・Excel も同じ）
      (date ? '<div class="tabs rank-mode" role="radiogroup" aria-label="ランキングの対象">' + [['day', 'この日に測った人だけ'], ['latest', '全員の最新（この日まで）']].map(function (m) {
        return '<button class="tab' + (StaffBody.rankMode === m[0] ? ' on' : '') + '" data-sb="rankMode" data-v="' + m[0] + '" role="radio" aria-checked="' + (StaffBody.rankMode === m[0]) + '">' + m[1] + '</button>'; }).join('') + '</div>' : '') +
      '<p class="muted small">' + (date ? (StaffBody.rankMode === 'day' ? date + 'に測った人だけで並べます（測っていない人は入りません）。' : date + '以前の、各選手のいちばん新しい記録で並べます。') : '各選手のいちばん新しい記録で並べます。測定日を選ぶと、その日に測った人だけのランキングにできます。') +
      '掲示物・PDF・Excel も同じ対象で作ります。選手名を押すと個別のレポートを表示します。</p>' +
      '<div class="row"><button class="btn sub" data-sb="xRankPdf">' + Icon('file', 18) + 'ランキングをPDF</button><button class="btn sub" data-sb="xRankXlsx">' + Icon('sheet', 18) + 'ランキングをExcel</button></div>' +
      // v83：FFMIランキングの掲示物（A3横・全員）。学年・項目の選択に関係なく、全員のFFMI（測定日の選択は使う）
      '<div class="row"><button class="btn sub" data-sb="xPosterWeight">' + Icon('file', 18) + 'FFMIランキング掲示（A3・ウェイトルーム用）</button><button class="btn sub" data-sb="xPosterDining">' + Icon('file', 18) + 'FFMIランキング掲示（A3・食堂用・説明つき）</button></div>' +
      '<div class="row"><button class="btn sub" data-sb="xReportsPdf">' + Icon('file', 18) + '学年のフィジカルレポートをまとめてPDF保存</button>' +
      '<button class="btn sub" data-sb="xLatestXlsx">' + Icon('sheet', 18) + '表示中の選手のInBody最新値をExcel</button></div></div>';
    html += '<div class="card"><div class="table-scroll"><table class="tbl"><tr><th>順位</th><th>選手</th><th>学年</th><th>' + esc(labels[metric]) + '</th><th>測定日</th></tr>' +
      StaffBody.rankRows.map(function (r) {
        return '<tr><td>' + r.rank + '</td><td><button class="link" data-staff="openReport" data-v="' + esc(r.id) + '" data-tab="inbody">' + esc(r.name) + '</button></td><td>' + esc(r.grade) +
          '</td><td><b>' + esc(r.value) + '</b></td><td class="small">' + esc(r.date) + '</td></tr>';
      }).join('') + '</table></div>' + (rows.length ? '' : '<p class="muted">InBodyの記録がありません。「取り込む」から体組成Excelを取り込んでください。</p>') + '</div>';
    return StaffBody.teamCompHtml(StaffBody.compPeople(), date) + html;   // v74：全員の体組成の比較（ランキングの上）。v75：学年・ポジション・チームはグラフ専用の絞り込み
  },

  // ---------------- v74：全員の体組成の比較（除脂肪体重×FFMI。学年カラー） ----------------
  //   学年カラーは「入学した年度」で決まり、学年が上がっても変わらない（4年ごとにくり返す）。
  //   2026年度：4年（2023年度入学）＝黄、3年（2024）＝青、2年（2025）＝赤、1年（2026）＝緑。
  //   新入生は、前の年度の4年生（卒業した学年）と同じ色になる（2027年度入学＝黄）。
  //   ★ 色や基準の年度を変えるときは GRADE_COLORS・GRADE_COLOR_BASE を書きかえる
  GRADE_COLOR_BASE: 2023,   // この年度に入学した学年が GRADE_COLORS[0]（黄）
  GRADE_COLORS: [{ name: '黄', c: '#E8A800' }, { name: '青', c: '#2F6FD6' }, { name: '赤', c: '#D93F3F' }, { name: '緑', c: '#2E9E55' }],
  compNames: true,
  compF: { grade: '', position: '', team: '' },   // v75：グラフ専用の絞り込み（学年・ポジション・チーム。空＝すべて）
  /** v75：グラフに出す選手（在籍中＋グラフ専用の絞り込み。ポジションの「内野手」は一塁〜遊撃） */
  compPeople: function () {
    var f = StaffBody.compF, inf = (window.StaffList && StaffList.INFIELD) || ['一塁手', '二塁手', '三塁手', '遊撃手'];
    return Staff.body.athletes.filter(function (a) {
      if (!a.active || StaffQA.isTest(a)) return false;   // v87：テスト用を除く
      if (f.grade && a.grade !== f.grade) return false;
      if (f.position && !(f.position === '内野手' ? inf.indexOf(a.position) >= 0 : a.position === f.position)) return false;
      return !f.team || a.team === f.team;
    });
  },
  /** v75：グラフ専用の絞り込みの選択肢（在籍中の選手から作る） */
  compFilterHtml: function () {
    var all = Staff.body.athletes.filter(function (a) { return a.active; }), f = StaffBody.compF;
    var vals = function (k) { return uniq(all.map(function (a) { return a[k] || ''; })).filter(String); };
    var grades = window.StaffList ? StaffList.gradeOrder(vals('grade')) : vals('grade').sort().reverse();
    var positions = window.StaffList ? StaffList.posOrder(vals('position')) : vals('position');
    var teams = vals('team').sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    var sel = function (k, label, list, extra) {
      return '<select class="sel" data-sb="comp" data-k="' + k + '" aria-label="' + label + '"><option value="">' + label + '：すべて</option>' + (extra || '') +
        list.map(function (v) { return '<option value="' + esc(v) + '"' + (f[k] === v ? ' selected' : '') + '>' + esc(k === 'team' ? v + 'チーム' : v) + '</option>'; }).join('') + '</select>';
    };
    return '<div class="row tc-filter">' + sel('grade', '学年', grades) +
      sel('position', 'ポジション', positions, '<option value="内野手"' + (f.position === '内野手' ? ' selected' : '') + '>内野手（一塁〜遊撃）</option>') +
      sel('team', 'チーム', teams) + '</div>';
  },
  /** 今の年度（4月始まり） */
  fiscalYear: function () { var d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; },
  /** 選手の入学年度（入学年度の列が空なら学年から逆算。わからなければ 0） */
  enrollOf: function (a) {
    if (Number(a.enrollYear)) return Number(a.enrollYear);
    var m = /([1-6])/.exec(String(a.grade || ''));
    return m ? StaffBody.fiscalYear() - Number(m[1]) + 1 : 0;
  },
  /** 学年カラー（入学年度から。わからなければ灰色） */
  gradeColor: function (a) {
    var y = StaffBody.enrollOf(a);
    if (!y) return { name: '灰', c: '#8A90A6' };
    return StaffBody.GRADE_COLORS[(((y - StaffBody.GRADE_COLOR_BASE) % 4) + 4) % 4];
  },
  /** 表示中の選手（学年・チームの絞り込み）の、いちばん新しい（date があればその日以前の）除脂肪体重とFFMI */
  teamCompPoints: function (people, date) {
    return people.map(function (a) {
      var list = (a.inbody || []).filter(function (r) { return Body.num(r.lbm) !== null && Body.num(r.ffmi) !== null && (!date || r.date <= date); });
      var r = list[list.length - 1];
      if (!r) return null;
      var y = StaffBody.enrollOf(a), g = y ? StaffBody.fiscalYear() - y + 1 : 0;
      return { id: a.id, name: a.name, grade: a.grade || (g >= 1 && g <= 4 ? g + '年' : y ? y + '年度入学' : ''), gnum: g, color: StaffBody.gradeColor(a).c,
               lbm: Body.num(r.lbm), ffmi: Body.num(r.ffmi), fat: Body.num(r.fat), date: r.date };
    }).filter(Boolean);
  },
  teamCompHtml: function (people, date) {
    var pts = StaffBody.teamCompPoints(people, date), c = Body.chart;
    var html = '<div class="card team-comp"><h2>体組成の比較（除脂肪体重×FFMI）</h2>' +
      StaffBody.compFilterHtml() +
      '<p class="muted small">' + esc([StaffBody.compF.grade || '全学年', StaffBody.compF.position, StaffBody.compF.team ? StaffBody.compF.team + 'チーム' : ''].filter(String).join('・')) + '・在籍中・' +
      (date ? date + '以前の' : '') + 'いちばん新しいInBodyの記録・' + pts.length + '人。測定日は下のランキングの選択と同じです。丸を押すと、その選手のフィジカルレポートを開きます。</p>';
    if (!pts.length) return html + '<p class="muted">表示できる記録がありません（除脂肪体重とFFMIの両方がある記録が必要です）。</p></div>';
    // 凡例（表示中の学年だけ。4年→1年）
    var seen = {};
    pts.slice().sort(function (a, b) { return b.gnum - a.gnum; }).forEach(function (p) { var k = p.grade || '学年不明'; if (!seen[k]) seen[k] = p.color; });
    html += '<div class="legends tc-legend">' + Object.keys(seen).map(function (k) { return '<span class="legend"><i style="background:' + seen[k] + '"></i>' + esc(k) + '</span>'; }).join('') + '</div>' +
      '<label class="check-line small"><input type="checkbox" data-sb="compNames"' + (StaffBody.compNames ? ' checked' : '') + '> 名前を表示</label>' +
      StaffBody.teamCompSvg(pts) + StaffBody.zoneCountHtml(pts) +
      (StaffBody.compHidden ? '<p class="muted small">名前が重なるため、' + StaffBody.compHidden + '人の名前は出していません（丸を押すか、下の「数値の一覧」で確かめられます）。</p>' : '') +
      '<p class="muted small">点線は今の基準線（除脂肪体重' + Number(c.lean).toFixed(1) + 'kg・FFMI' + Number(c.ffmi).toFixed(1) + '）の位置です（InBodyの下の「基準の設定」で変えられます）。赤い点線はFFMI' + Body.f0(Body.FFMI_MUST) + '（全員が超えたい目標）です。</p>' +
      '<details class="tc-table"><summary>数値の一覧（' + pts.length + '人）</summary><div class="table-scroll"><table class="tbl"><tr><th>選手</th><th>学年</th><th>測定日</th><th>除脂肪体重(kg)</th><th>FFMI</th><th>体脂肪率(%)</th><th>区分</th></tr>' +
      pts.slice().sort(function (a, b) { return b.gnum - a.gnum || String(a.name).localeCompare(String(b.name), 'ja'); }).map(function (p) {
        return '<tr><td><i class="tc-dot" style="background:' + p.color + '"></i><button class="link" data-staff="openReport" data-v="' + esc(p.id) + '" data-tab="inbody">' + esc(p.name) + '</button></td><td>' + esc(p.grade || '-') + '</td>' +
          '<td class="small">' + esc(p.date) + '</td><td>' + p.lbm.toFixed(1) + '</td><td>' + p.ffmi.toFixed(1) + '</td><td>' + (p.fat === null ? '-' : p.fat.toFixed(1)) + '</td><td class="small">' + esc(Body.zoneName(Body.zoneOf(p.lbm, p.ffmi))) + (Body.ffmiOk(p.ffmi) ? '' : '<br><span class="must-mini">FFMI' + Body.f0(Body.FFMI_MUST) + '以下</span>') + '</td></tr>';
      }).join('') + '</table></div></details></div>';
    return html;
  },
  /** v76：フィジカルレポートの比較グラフ用（スタッフ画面）。その選手と同じ区分（投手／野手）の在籍中の選手の、最新の除脂肪体重・FFMI（名前は入れない） */
  peersOf: function (c) {
    if (!Staff.body || !c) return null;
    var groupOf = function (a) { return String(a.position || '').trim() === '投手' ? '投手' : '野手'; }, me = c.id;
    var group = groupOf(c), points = [];
    Staff.body.athletes.forEach(function (a) {
      if (groupOf(a) !== group || (!a.active && a.id !== me)) return;
      var list = (a.inbody || []).filter(function (r) { return Body.num(r.lbm) !== null && Body.num(r.ffmi) !== null; }), r = list[list.length - 1];
      if (!r) return;
      if (a.id !== me && !String(a.grade || '').trim() && !Number(a.enrollYear)) return;   // v82：学年も入学年度も無い人（テスト用）は入れない
      // v82：選手の画面（Apps Script の bodyPeers_）と同じく、ほかの選手の値は丸め（除脂肪体重 1kg・FFMI 0.2）、学年は持たない（PDFは選手に渡すことがあるため）
      points.push(a.id === me ? { lbm: Body.num(r.lbm), ffmi: Body.num(r.ffmi), me: true } : { lbm: Math.round(Body.num(r.lbm)), ffmi: Math.round(Body.num(r.ffmi) * 5) / 5, me: false });
    });
    var MIN = 5;   // 本人以外がこの人数より少ないときは、本人の点だけ
    if (points.filter(function (p) { return !p.me; }).length < MIN) return { group: group, points: points.filter(function (p) { return p.me; }), few: true, min: MIN, self: 'この選手' };
    return { group: group, points: points, self: 'この選手' };
  },
  /** v77：4つの区分ごとの人数（表示中の選手） */
  zoneCountHtml: function (pts) {
    var n = { best: 0, next: 0, short: 0, low: 0 };
    pts.forEach(function (p) { n[Body.zoneOf(p.lbm, p.ffmi)]++; });
    return '<div class="zone-counts">' + ['best', 'next', 'short', 'low'].map(function (k) {
      return '<span class="zone-count ' + Body.ZONES[k].cls + '">' + esc(Body.zoneName(k)) + '<b>' + n[k] + '人</b></span>'; }).join('') +
      // v91：FFMI21を超えていない人数
      '<span class="zone-count must-ng">FFMI' + Body.f0(Body.FFMI_MUST) + '以下<b>' + pts.filter(function (p) { return !Body.ffmiOk(p.ffmi); }).length + '人</b></span></div>';
  },
  /** 散布図（横＝除脂肪体重、縦＝FFMI。軸は基準線と全員が入るように広げる）。名前は重ならない位置を探して置く */
  teamCompSvg: function (pts) {
    var narrow = window.innerWidth < 600;   // スマホは図を小さく作って、文字が小さくなりすぎないようにする
    var W = narrow ? 380 : 720, H = narrow ? 420 : 480, L = 36, R = 12, T = 12, B = 38, c = Body.chart;
    var xMin = Math.min(50, Math.floor((c.lean - 15) / 5) * 5), xMax = Math.max(85, Math.ceil((c.lean + 15) / 5) * 5), yMin = Math.min(18, Math.floor(c.ffmi - 3)), yMax = Math.max(25, Math.ceil(c.ffmi + 3));
    pts.forEach(function (p) {
      xMin = Math.min(xMin, Math.floor((p.lbm - 3) / 5) * 5); xMax = Math.max(xMax, Math.ceil((p.lbm + 3) / 5) * 5);
      yMin = Math.min(yMin, Math.floor(p.ffmi - 1)); yMax = Math.max(yMax, Math.ceil(p.ffmi + 1));
    });
    var sx = function (v) { return L + (W - L - R) * (v - xMin) / (xMax - xMin); }, sy = function (v) { return T + (H - T - B) * (1 - (v - yMin) / (yMax - yMin)); };
    var svg = '<svg class="chart team-comp-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="除脂肪体重とFFMIの散布図">', v;
    var zone = Body.zoneSvg(sx, sy, xMin, xMax, yMin, yMax, L, T, W - R, H - B, true); svg += zone.svg;   // v77：4つの区分の色分け
    for (v = Math.ceil(xMin / 5) * 5; v <= xMax; v += 5) svg += '<line x1="' + sx(v) + '" x2="' + sx(v) + '" y1="' + T + '" y2="' + (H - B) + '" class="grid"/><text x="' + sx(v) + '" y="' + (H - B + 15) + '" class="axis" text-anchor="middle">' + v + '</text>';
    for (v = Math.ceil(yMin); v <= yMax; v += 1) svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(v) + '" y2="' + sy(v) + '" class="grid"/><text x="' + (L - 6) + '" y="' + (sy(v) + 4) + '" class="axis" text-anchor="end">' + v + '</text>';
    svg += '<line x1="' + sx(c.lean) + '" x2="' + sx(c.lean) + '" y1="' + T + '" y2="' + (H - B) + '" class="center-line"/>' +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(c.ffmi) + '" y2="' + sy(c.ffmi) + '" class="center-line"/>' +
      '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" class="axis" text-anchor="middle">除脂肪体重(kg)</text>' +
      '<text x="12" y="' + ((T + H - B) / 2) + '" class="axis" text-anchor="middle" transform="rotate(-90 12 ' + ((T + H - B) / 2) + ')">FFMI</text>';
    // 丸（あとで名前を重ならないように置くため、丸の位置を先に覚える）
    var boxes = [], dots = pts.map(function (p) { return { p: p, x: sx(p.lbm), y: sy(p.ffmi) }; });
    dots.forEach(function (d) { boxes.push({ x1: d.x - 7, y1: d.y - 7, x2: d.x + 7, y2: d.y + 7 }); });
    boxes = boxes.concat(zone.boxes);   // v77：区分の言葉にも名前を重ねない
    svg += zone.text;
    var hit = function (b) { return boxes.some(function (o) { return b.x1 < o.x2 && o.x1 < b.x2 && b.y1 < o.y2 && o.y1 < b.y2; }); };
    var labels = '', lines = '';
    StaffBody.compHidden = 0;
    if (StaffBody.compNames) {
      // v76：名前どうし・丸と重ならない場所を、丸の近くから順に遠くへ探す（離れたときは細い線で丸とつなぐ）。どこにも置けない名前は出さない（重ねない）
      var textW = function (t) { return String(t).split('').reduce(function (w, ch) { return w + (/[\x00-\x7F]/.test(ch) ? 8 : 13); }, 0) + 6; };   // 少し広めに見積もる（字の形の差で重ならないように）
      dots.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (d) {
        var w = textW(d.p.name), h = 16, placed = false;
        var tries = [[9, -2, 'start'], [-9, -2, 'end'], [0, -12, 'middle'], [0, 18, 'middle'], [9, 10, 'start'], [-9, 10, 'end'], [9, -14, 'start'], [-9, -14, 'end']];
        for (var ring = 1; ring <= 7; ring++) for (var k = 0; k < 16; k++) {   // 2周目からは、丸のまわりの16方向を少しずつ遠くへ
          var ang = Math.PI * 2 * k / 16, dist = 14 + ring * 13;
          tries.push([Math.cos(ang) * dist, Math.sin(ang) * dist, Math.cos(ang) > 0.3 ? 'start' : Math.cos(ang) < -0.3 ? 'end' : 'middle', true]);
        }
        for (var i = 0; i < tries.length && !placed; i++) {
          var t = tries[i], tx = d.x + t[0], ty = d.y + t[1] + 4;
          var x1 = t[2] === 'start' ? tx - 2 : t[2] === 'end' ? tx - w + 2 : tx - w / 2, b = { x1: x1, y1: ty - h + 4, x2: x1 + w, y2: ty + 4 };
          if (b.x1 < L || b.x2 > W - R + 10 || b.y1 < 0 || b.y2 > H - B + 2 || hit(b)) continue;
          boxes.push(b); placed = true;
          if (t[3]) {   // 離れた名前は、名前の箱のいちばん近い点と丸を線でつなぐ
            var lx = Math.max(b.x1, Math.min(d.x, b.x2)), ly = Math.max(b.y1, Math.min(d.y, b.y2));
            lines += '<line x1="' + d.x.toFixed(1) + '" y1="' + d.y.toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="tc-leader"/>';
          }
          labels += '<text x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" class="tc-label" text-anchor="' + t[2] + '">' + esc(d.p.name) + '</text>';
        }
        if (!placed) StaffBody.compHidden++;
      });
    }
    svg += lines;
    dots.forEach(function (d) {
      var p = d.p;
      svg += '<circle cx="' + d.x.toFixed(1) + '" cy="' + d.y.toFixed(1) + '" r="6.5" fill="' + p.color + '" class="tc-dot-svg" data-staff="openReport" data-v="' + esc(p.id) + '" data-tab="inbody"><title>' +
        esc(p.name + '（' + (p.grade || '-') + '）' + p.date + '　除脂肪体重' + p.lbm.toFixed(1) + 'kg・FFMI' + p.ffmi.toFixed(1) + (p.fat !== null ? '・体脂肪率' + p.fat.toFixed(1) + '%' : '')) + '</title></circle>';
    });
    return svg + labels + '</svg>';
  },

  // ---------------- 体重タブ ----------------
  /** 指定した測定日の体重一覧（日付を空にすると各選手の最新） */
  weightRows: function () {
    var date = StaffBody.weightDate;
    return StaffBody.people().map(function (a) {
      var w = a.weight, cur = null, idx = -1;
      for (var i = w.length - 1; i >= 0; i--) { if (!date ? true : w[i].date === date) { cur = w[i]; idx = i; break; } }
      var prev = idx > 0 ? w[idx - 1] : null;
      var st = cur ? Body.weightStats(w.slice(0, idx + 1)) : null;
      var r1 = function (v) { return Math.round(v * 10) / 10; };
      return { id: a.id, name: a.name, grade: a.grade, team: a.team, date: cur ? cur.date : '', weight: cur ? cur.weight : null,
               prevDate: prev ? prev.date : '', diff: cur && prev ? r1(cur.weight - prev.weight) : '',
               diff4w: cur && st && st.w4 ? r1(cur.weight - st.w4.weight) : '' };
    });
  },

  weightView: function () {
    // 測定日の一覧は、チームで測った日（体重管理表・InBody）だけ。選手本人が毎日入れた体重の日は出さない（v46）
    var dates = uniq([].concat.apply([], Staff.body.athletes.map(function (a) { return a.weight.filter(function (r) { return r.src !== '本人'; }).map(function (r) { return r.date; }); }))).sort().reverse();
    if (StaffBody.weightDate === null || (StaffBody.weightDate && dates.indexOf(StaffBody.weightDate) < 0)) StaffBody.weightDate = '';
    if (!StaffBody.weightDateSet && dates.length) { StaffBody.weightDate = dates[0]; StaffBody.weightDateSet = true; }   // 最初は最新の測定日
    var rows = StaffBody.weightRows(), sort = StaffBody.weightSort;
    if (sort === 'heavy') rows.sort(function (a, b) { return (b.weight || 0) - (a.weight || 0); });
    else if (sort === 'up') rows.sort(function (a, b) { return (b.diff === '' ? -99 : b.diff) - (a.diff === '' ? -99 : a.diff); });
    else if (sort === 'down') rows.sort(function (a, b) { return (a.diff === '' ? 99 : a.diff) - (b.diff === '' ? 99 : b.diff); });
    else rows.sort(function (a, b) { return (a.weight === null ? 0 : 1) - (b.weight === null ? 0 : 1) || String(a.grade).localeCompare(b.grade, 'ja') || String(a.name).localeCompare(b.name, 'ja'); });
    StaffBody.weightList = rows;
    var missing = rows.filter(function (r) { return r.weight === null; }).length;
    var html = '<div class="card"><h2>体重一覧</h2><div class="row">' +
      '<select class="sel" data-sb="weightDate"><option value="">各選手の最新の記録</option>' + dates.map(function (d) { return '<option' + (d === StaffBody.weightDate ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select>' +
      '<select class="sel" data-sb="weightSort">' + [['roster', '未測定→学年・名前順'], ['heavy', '体重の重い順'], ['up', '前回より増えた順'], ['down', '前回より減った順']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      Staff.select('grade', '学年', uniq(Staff.body.athletes.map(function (a) { return a.grade; }))) + '</div>' +
      '<p class="small">表示 ' + rows.length + '人' + (StaffBody.weightDate ? ' ／ <b class="ng-text">未測定 ' + missing + '人</b>' : '') + '</p>' +
      '<div class="row"><button class="btn sub" data-sb="xWeightPdf">' + Icon('file', 18) + '一覧をPDF</button><button class="btn sub" data-sb="xWeightXlsx">' + Icon('sheet', 18) + '一覧をExcel</button>' +
      '<button class="btn sub" data-sb="xWeightAllXlsx">' + Icon('sheet', 18) + '全員の体重の全履歴をExcel</button></div>' +
      '<div class="row"><button class="btn sub" data-sb="xWeightReportsPdf">' + Icon('file', 18) + '学年の体重レポートをまとめてPDF保存</button></div></div>';
    html += '<div class="card"><div class="table-scroll"><table class="tbl"><tr><th>選手</th><th>学年</th><th>体重</th><th>前回比</th><th>4週前比</th><th>測定日</th></tr>' +
      rows.map(function (r) {
        var fmt = function (d) { return d === '' ? '-' : (d > 0 ? '▲' : d < 0 ? '▼' : '±') + Math.abs(d); };
        return '<tr class="' + (r.weight === null ? 'row-ng' : '') + '"><td><button class="link" data-staff="openReport" data-v="' + esc(r.id) + '" data-tab="weight">' + esc(r.name) + '</button></td><td>' + esc(r.grade) +
          '</td><td><b>' + (r.weight === null ? '未測定' : esc(r.weight)) + '</b></td><td>' + fmt(r.diff) + '</td><td>' + fmt(r.diff4w) + '</td><td class="small">' + esc(r.date || '-') + '</td></tr>';
      }).join('') + '</table></div>' + (dates.length ? '' : '<p class="muted">体重の記録がありません。「取り込む」から体重管理表を取り込んでください。</p>') + '</div>';
    return html;
  }
};

// 操作の振り分け（InBody・体重タブ）
app.addEventListener('click', function (e) {
  var t = e.target.closest('[data-sb]');
  if (!t || S.view !== 'staff' || t.tagName === 'SELECT' || t.tagName === 'INPUT') return;
  var people = Staff.body ? StaffBody.people() : [], label = Staff.filter.grade || '全学年';
  switch (t.dataset.sb) {
    case 'doImport': StaffBody.doImport(); break;
    case 'rankMode': StaffBody.rankMode = t.dataset.v === 'latest' ? 'latest' : 'day'; StaffBody.render(StaffBody.kind); break;   // v111
    case 'xRankPdf': Export.rankingPdf(StaffBody.rankTitle, StaffBody.rankSub, StaffBody.rankRows); break;
    case 'xRankXlsx': Export.rankingExcel(StaffBody.rankTitle, StaffBody.rankRows); break;
    case 'xPosterWeight': Export.ffmiPoster('weight'); break;   // v83
    case 'xPosterDining': Export.ffmiPoster('dining'); break;
    case 'xReportsPdf': Export.bulkDialog('inbody'); break;
    case 'xLatestXlsx': Export.excel('inbody_latest_' + Export.today() + '.xlsx', [{ name: 'InBody最新値', rows: Export.inbodyLatestRows(people) }]); break;
    case 'xWeightPdf': Export.weightTablePdf(StaffBody.weightDate, label + '・' + StaffBody.weightList.length + '人', StaffBody.weightList); break;
    case 'xWeightXlsx': Export.weightTableExcel(StaffBody.weightDate, StaffBody.weightList); break;
    case 'xWeightAllXlsx': Export.weightPivotExcel(people); break;
    case 'xWeightReportsPdf': Export.bulkDialog('weight'); break;
  }
});
app.addEventListener('change', function (e) {
  var t = e.target;
  if (S.view !== 'staff' || !t.dataset.sb) return;
  if (t.dataset.sb === 'file') return StaffBody.onFile(t);
  if (t.dataset.sb === 'importDate') StaffBody.importDate = t.value;
  if (t.dataset.sb === 'metric') StaffBody.metric = t.value;
  if (t.dataset.sb === 'rankDate') StaffBody.rankDate = t.value;
  if (t.dataset.sb === 'weightDate') StaffBody.weightDate = t.value;
  if (t.dataset.sb === 'weightSort') StaffBody.weightSort = t.value;
  if (t.dataset.sb === 'compNames') StaffBody.compNames = t.checked;   // v74：体組成の比較の名前
  if (t.dataset.sb === 'comp') StaffBody.compF[t.dataset.k] = t.value;   // v75：体組成の比較の絞り込み
  StaffBody.render(StaffBody.kind);
});

/**
 * ============================================================================
 * v111：データ分析の「チームの推移」（keke さんの決定。計画_チームの推移レポート）
 * ============================================================================
 *   ・まとめ方：チーム全体／学年別／チーム別／ポジション別（今の所属。在籍中の選手だけ・テスト用は入れない）
 *   ・体組成（InBody）：測定日ごと（その年度）。平均に入れるのは「その日に測った人だけ」。各点に人数
 *       測定日＝在籍中の選手の中で MIN_DAY 人以上が測った日（1人だけ測った日などは点にしない）
 *       あわせて「FFMI21をこえた人・22以上の人の割合」と「前回の測定日からの変化（両方の日に測った同じ人だけ）」
 *   ・体重：週ごと（直近12週。‹ › で前の12週）。その週で「いちばん多くの人が測った日」の値だけを使う（同じ人数ならあとの日）
 *       ※ この決まりはこの画面だけ。選手1人ずつの体重レポート（週平均）は今のまま
 *   ・画面は1つのグラフに線を重ねる（カテゴリーごと＋全体）＋数字の表。PDF（A4）・Excel は画面で選んだ内容
 *   ・v112：体組成は 体重・体脂肪率・除脂肪体重・FFMI の4つを全部並べる（PDF は A4縦2枚・Excel は項目ごとのシート）
 *   ・データは今ある staffBody（Staff.body）から画面で計算する（Apps Script は変えない）
 *   ★ 測定日とみなす人数は MIN_DAY、体重の週の数は WEEKS、ポジションの分け方は POS を書きかえる
 */
var StaffTrend = {
  kind: 'inbody',      // 'inbody' / 'weight'
  group: 'all',        // 'all' / 'grade' / 'team' / 'position'
  // v112：体組成は4つの項目（体重・体脂肪率・除脂肪体重・FFMI）をいつも全部並べる（keke さんの決定）。並び順は ORDER
  fy: 0,               // 体組成の年度（0＝今の年度）
  page: 0,             // 体重：0＝直近12週、1＝その前の12週 …
  MIN_DAY: 3,
  WEEKS: 12,
  POS: [['投手', ['投手']], ['捕手', ['捕手']], ['内野手', ['一塁手', '二塁手', '三塁手', '遊撃手']], ['外野手', ['外野手']]],
  METRICS: { ffmi: ['FFMI', ''], lbm: ['除脂肪体重', 'kg'], fat: ['体脂肪率', '%'], weight: ['体重（InBody）', 'kg'] },
  ORDER: ['weight', 'fat', 'lbm', 'ffmi'],   // v112：体組成の項目を並べる順（★ここで並びを変えられる）
  GROUPS: [['all', 'チーム全体'], ['grade', '学年別'], ['team', 'チーム別'], ['position', 'ポジション別']],
  OTHER_COLORS: ['#4B2789', '#2F6FD6', '#D93F3F', '#2E9E55', '#E8A800', '#0E8A8A', '#B4527A', '#7A6A2E'],

  people: function () { return Staff.body.athletes.filter(function (a) { return (a.active || a.coach) && !StaffQA.isTest(a); }); },   // v114：学生コーチへ移った人の選手のころの測定も入れる
  /** 選手のカテゴリー名 */
  groupOf: function (a) {
    var g = StaffTrend.group;
    if (g === 'grade') return a.grade || '学年なし';
    if (g === 'team') return a.team ? a.team + 'チーム' : 'チームなし';
    if (g === 'position') { var hit = StaffTrend.POS.filter(function (p) { return p[1].indexOf(a.position) >= 0; })[0]; return hit ? hit[0] : 'その他'; }
    return '';
  },
  /** カテゴリーの一覧（並び順）と色。全体は先頭 */
  groupsOf: function (people) {
    var g = StaffTrend.group, out = [{ key: '全体', label: 'チーム全体', color: 'var(--color-text, #24212A)', all: true, people: people }];   // 全体は文字の色（夜の色でも見える）
    if (g === 'all') return out;
    var by = {};
    people.forEach(function (a) { var k = StaffTrend.groupOf(a); (by[k] = by[k] || []).push(a); });
    var keys = Object.keys(by);
    if (g === 'grade') keys = window.StaffList ? StaffList.gradeOrder(keys) : keys.sort().reverse();
    else if (g === 'position') keys.sort(function (x, y) { var o = function (k) { var i = StaffTrend.POS.map(function (p) { return p[0]; }).indexOf(k); return i < 0 ? 9 : i; }; return o(x) - o(y); });
    else keys.sort(function (x, y) { return (x === 'チームなし') - (y === 'チームなし') || x.localeCompare(y, 'ja'); });
    keys.forEach(function (k, i) {
      var color = g === 'grade' ? StaffBody.gradeColor(by[k][0]).c : StaffTrend.OTHER_COLORS[i % StaffTrend.OTHER_COLORS.length];
      out.push({ key: k, label: k, color: color, people: by[k] });
    });
    return out;
  },
  r1: function (v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; },

  // ---------------- 体組成（測定日ごと） ----------------
  /** 測定日の一覧（MIN_DAY 人以上が測った日。古い順） */
  inbodyDays: function (people) {
    var cnt = {};
    people.forEach(function (a) { var seen = {}; a.inbody.forEach(function (r) { if (!seen[r.date]) { seen[r.date] = 1; cnt[r.date] = (cnt[r.date] || 0) + 1; } }); });
    return Object.keys(cnt).filter(function (d) { return cnt[d] >= StaffTrend.MIN_DAY; }).sort();
  },
  fyOf: function (d) { var y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return m >= 4 ? y : y - 1; },
  recOn: function (a, d) { return a.inbody.filter(function (r) { return r.date === d; }).pop() || null; },
  /** m＝項目（weight・fat・lbm・ffmi）。v112 から項目を引数で受け取る */
  inbodyData: function (m) {
    var people = StaffTrend.people(), allDays = StaffTrend.inbodyDays(people);
    var fys = uniq(allDays.map(StaffTrend.fyOf)).sort().reverse(), fy = StaffTrend.fy || fys[0] || StaffBody.fiscalYear();
    var days = allDays.filter(function (d) { return StaffTrend.fyOf(d) === fy; });
    var groups = StaffTrend.groupsOf(people);
    groups.forEach(function (g) {
      g.cells = days.map(function (d) {
        var prev = allDays[allDays.indexOf(d) - 1] || '';
        var vals = [], ffmis = [], diffs = [];
        g.people.forEach(function (a) {
          var r = StaffTrend.recOn(a, d); if (!r) return;
          var v = Body.num(r[m]); if (v !== null) vals.push(v);
          var f = Body.num(r.ffmi); if (f !== null) ffmis.push(f);
          var p = prev ? StaffTrend.recOn(a, prev) : null, pv = p ? Body.num(p[m]) : null;
          if (v !== null && pv !== null) diffs.push(v - pv);
        });
        return { date: d, prev: prev, avg: StaffTrend.r1(Body.avg(vals)), n: vals.length, fn: ffmis.length,
          over21: ffmis.filter(function (f) { return Body.ffmiOk(f); }).length, over22: ffmis.filter(function (f) { return Math.round(f * 10) / 10 >= 22; }).length,
          diff: diffs.length ? Math.round(Body.avg(diffs) * 100) / 100 : null, dn: diffs.length };
      });
    });
    return { days: days, fy: fy, fys: fys, groups: groups };
  },

  // ---------------- 体重（週ごと・その週でいちばん多くの人が測った日） ----------------
  weightData: function () {
    var people = StaffTrend.people(), W = StaffTrend.WEEKS;
    var endWeek = Body.addDays(Body.weekOf(Body.today()), -7 * W * StaffTrend.page);
    var weeks = []; for (var i = W - 1; i >= 0; i--) weeks.push(Body.addDays(endWeek, -7 * i));
    var hasOlder = people.some(function (a) { return a.weight.some(function (r) { return r.date < weeks[0]; }); });
    var cols = weeks.map(function (w) {
      var end = Body.addDays(w, 6), cnt = {};
      people.forEach(function (a) { var seen = {}; a.weight.forEach(function (r) { if (r.date >= w && r.date <= end && Body.num(r.weight) !== null && !seen[r.date]) { seen[r.date] = 1; cnt[r.date] = (cnt[r.date] || 0) + 1; } }); });
      var day = Object.keys(cnt).sort(function (x, y) { return cnt[y] - cnt[x] || (x < y ? 1 : -1); })[0] || '';   // 同じ人数ならあとの日
      return { week: w, end: end, day: day, dayN: day ? cnt[day] : 0 };
    });
    var groups = StaffTrend.groupsOf(people);
    groups.forEach(function (g) {
      g.cells = cols.map(function (c) {
        var vals = c.day ? g.people.map(function (a) { var r = a.weight.filter(function (x) { return x.date === c.day; }).pop(); return r ? Body.num(r.weight) : null; }).filter(function (v) { return v !== null; }) : [];
        return { date: c.day, avg: StaffTrend.r1(Body.avg(vals)), n: vals.length };
      });
    });
    return { cols: cols, groups: groups, hasOlder: hasOlder, hasNewer: StaffTrend.page > 0 };
  },

  // ---------------- グラフ（線を重ねる。SVG） ----------------
  chartSvg: function (labels, groups, unit, print) {
    var narrow = !print && (window.innerWidth || 800) < 600;   // スマホは横を詰めて、文字が小さくなりすぎないように
    var W = narrow ? 400 : 680, H = narrow ? 260 : 300, L = narrow ? 40 : 52, R = 12, T = 18, B = 34;
    var vals = [].concat.apply([], groups.map(function (g) { return g.cells.map(function (c) { return c.avg; }); })).filter(function (v) { return v !== null; });
    if (!vals.length) return '<p class="muted">この期間の記録がありません。</p>';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = Math.max(0.5, (hi - lo) * 0.15);
    lo = Math.floor((lo - pad) * 2) / 2; hi = Math.ceil((hi + pad) * 2) / 2;
    var n = labels.length, x = function (i) { return n === 1 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1); }, y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
    var step = (hi - lo) / 4, svg = '<svg class="trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="推移のグラフ">';
    for (var k = 0; k <= 4; k++) { var v = lo + step * k; svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="tg-grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" class="tg-y">' + v.toFixed(1) + '</text>'; }
    var every = Math.ceil(n / (narrow ? 5 : 8));
    labels.forEach(function (lb, i) { if (i % every === 0 || i === n - 1) svg += '<text x="' + x(i) + '" y="' + (H - B + 18) + '" class="tg-x">' + esc(lb) + '</text>'; });
    groups.slice().reverse().forEach(function (g) {   // 全体はいちばん上に描く
      var pts = g.cells.map(function (c, i) { return c.avg === null ? null : [x(i), y(c.avg)]; });
      var d = '', on = false;
      pts.forEach(function (p) { if (!p) return; d += (on ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); on = true; });   // 記録の無い点はとばしてつなぐ
      svg += '<path d="' + d + '" fill="none" style="stroke:' + g.color + '" stroke-width="' + (g.all ? 3.2 : 2.2) + '"' + (g.all ? '' : ' stroke-opacity="0.9"') + '/>';
      pts.forEach(function (p) { if (p) svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (g.all ? 4 : 3.2) + '" style="fill:' + g.color + '"/>'; });
    });
    svg += '<text x="' + L + '" y="12" class="tg-unit">' + esc(unit || '') + '</text></svg>';
    var legend = '<div class="trend-legend">' + groups.map(function (g) { return '<span><i style="background:' + g.color + '"></i>' + esc(g.label) + '（' + g.people.length + '人）</span>'; }).join('') + '</div>';
    return svg + legend;
  },
  /** 表：行＝カテゴリー、列＝測定日／週。cell(c) が中身の HTML を返す */
  tableHtml: function (heads, groups, cell) {
    return '<div class="table-scroll"><table class="tbl trend-tbl"><tr><th></th>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' +
      groups.map(function (g) { return '<tr' + (g.all ? ' class="trend-all"' : '') + '><th><i class="tl-dot" style="background:' + g.color + '"></i>' + esc(g.label) + '</th>' + g.cells.map(function (c) { return '<td>' + cell(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
  },
  sign: function (v, d) { return v === null ? '-' : (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d === undefined ? 1 : d); },
  pct: function (a, b) { return b ? Math.round(a / b * 100) + '%' : '-'; },

  /** 画面とPDFの中身（print＝PDF用） */
  bodyHtml: function (print) {
    var groupName = StaffTrend.GROUPS.filter(function (g) { return g[0] === StaffTrend.group; })[0][1];
    var n = function (c) { return c.n ? '<span class="tn">n=' + c.n + '</span>' : ''; };
    if (StaffTrend.kind === 'weight') {
      var w = StaffTrend.weightData();
      var heads = w.cols.map(function (c) { return Body.dShort(c.week) + '週' + (c.day ? '<span class="tn">' + Body.dShort(c.day) + '（' + c.dayN + '人）</span>' : '<span class="tn">記録なし</span>'); });
      StaffTrend.last = { title: 'チームの推移（体重・週ごと）', sub: groupName + '・' + Body.dShort(w.cols[0].week) + '〜' + Body.dShort(w.cols[w.cols.length - 1].end) + '・各週でいちばん多くの人が測った日の値', data: w };
      return '<h3 class="trend-h">体重の平均（週ごと）</h3>' + StaffTrend.chartSvg(w.cols.map(function (c) { return Body.dShort(c.week); }), w.groups, 'kg', print) +
        StaffTrend.tableHtml(heads, w.groups, function (c) { return c.avg === null ? '-' : '<b>' + c.avg.toFixed(1) + '</b>' + n(c); }) +
        '<p class="muted small">各週で、いちばん多くの人が体重を測った日（表の見出しの日付）の値だけで平均しています（同じ人数ならあとの日）。ほかの日の値は使いません。在籍中の選手だけ・カテゴリーは今の所属です。</p>';
    }
    // v112：体組成は4つの項目を全部並べる。inbodyParts が項目ごとの HTML（PDF のページ分けに使う）
    var parts = StaffTrend.inbodyParts(print);
    return parts.map(function (x) { return x.html; }).join('');
  },
  /** 体組成の中身を項目ごとに分けて返す：[{ key, html }]（最後に FFMI の割合と説明） */
  inbodyParts: function (print) {
    var groupName = StaffTrend.GROUPS.filter(function (g) { return g[0] === StaffTrend.group; })[0][1];
    var n = function (c) { return c.n ? '<span class="tn">n=' + c.n + '</span>' : ''; };
    var data = {}, out = [];
    StaffTrend.ORDER.forEach(function (k) { data[k] = StaffTrend.inbodyData(k); });
    var d = data[StaffTrend.ORDER[0]];
    StaffTrend.last = { title: 'チームの推移（InBody）', sub: groupName + '・' + d.fy + '年度・' + d.days.length + '回の測定・その日に測った人だけの平均', data: d, all: data };
    if (!d.days.length) return [{ key: 'none', html: '<p class="muted">' + d.fy + '年度の測定日（' + StaffTrend.MIN_DAY + '人以上が測った日）がありません。</p>' }];
    var heads = d.days.map(function (x) { return Body.dShort(x); });
    StaffTrend.ORDER.forEach(function (k) {
      var m = StaffTrend.METRICS[k], g = data[k].groups, dg = 2, good = k === 'fat' ? -1 : 1;   // 体脂肪率は下がると緑
      out.push({ key: k, html: '<section class="trend-sec" id="trend-' + k + '"><h3 class="trend-h trend-mh">' + esc(m[0]) + '</h3>' +
        '<div class="trend-sub">平均（測定日ごと）</div>' + StaffTrend.chartSvg(heads, g, m[1], print) +
        StaffTrend.tableHtml(heads, g, function (c) { return c.avg === null ? '-' : '<b>' + c.avg.toFixed(1) + '</b>' + n(c); }) +
        '<div class="trend-sub">前回の測定日からの変化（両方を測った同じ人だけ）</div>' +
        StaffTrend.tableHtml(heads, g, function (c) { return c.diff === null ? '-' : '<b class="' + (c.diff * good > 0 ? 'up' : c.diff * good < 0 ? 'down' : '') + '">' + StaffTrend.sign(c.diff, dg) + '</b><span class="tn">' + c.dn + '人</span>'; }) +
        '</section>' });
    });
    out.push({ key: 'ratio', html: '<section class="trend-sec" id="trend-ratio"><h3 class="trend-h trend-mh">FFMI 21をこえた人・22以上の人の割合</h3>' +
      StaffTrend.tableHtml(heads, data.ffmi.groups, function (c) { return c.fn ? '<b>' + StaffTrend.pct(c.over21, c.fn) + '</b><span class="tn">22以上 ' + StaffTrend.pct(c.over22, c.fn) + '</span>' : '-'; }) +
      '<p class="muted small">測定日＝在籍中の選手のうち' + StaffTrend.MIN_DAY + '人以上がInBodyを測った日。平均・割合は、その日に測った人だけで出しています（n＝人数）。前回からの変化は、1つ前の測定日と両方を測った人だけの平均の差です（体脂肪率は%の差）。在籍中の選手だけ・カテゴリーは今の所属です。</p></section>' });
    return out;
  },

  render: function () {
    if (!Staff.body) {
      app.innerHTML = Staff.frame('<div class="loading">読み込み中…</div>');
      Staff.loadBody().then(function () { if (Staff.tab === 'trend') StaffTrend.render(); }).catch(Staff.fail);
      return;
    }
    var T = StaffTrend, tab = function (attr, val, cur, label) { return '<button class="tab' + (cur === val ? ' on' : '') + '" data-tr="' + attr + '" data-v="' + val + '">' + label + '</button>'; };
    var html = '<div class="card trend-card"><h2>チームの推移</h2>' +
      '<div class="tabs trend-kind">' + tab('kind', 'inbody', T.kind, '体組成（InBody）') + tab('kind', 'weight', T.kind, '体重（週ごと）') + '</div>' +
      '<div class="tabs trend-group">' + T.GROUPS.map(function (g) { return tab('group', g[0], T.group, g[1]); }).join('') + '</div><div class="row trend-ctl">';
    var body = T.bodyHtml(false);   // 先に作る（年度の選択肢を知るため）
    if (T.kind === 'inbody') {
      var d = T.last.data;
      html += (d.fys.length > 1 ? '<select class="sel" data-tr="fy" aria-label="年度">' + d.fys.map(function (y) { return '<option value="' + y + '"' + (y === d.fy ? ' selected' : '') + '>' + y + '年度</option>'; }).join('') + '</select>' : '');
    } else {
      var w = T.last.data;
      html += '<button class="btn ghost" data-tr="page" data-v="1"' + (w.hasOlder ? '' : ' disabled') + '>‹ 前の12週</button><b class="trend-range">' + esc(T.last.sub.split('・')[1]) + '</b>' +
        '<button class="btn ghost" data-tr="page" data-v="-1"' + (w.hasNewer ? '' : ' disabled') + '>次の12週 ›</button>';
    }
    if (T.kind === 'inbody' && T.last.data.days.length) {   // v112：項目へ飛ぶボタン（4つとも下に並んでいる）
      html += '<span class="trend-jump"><span class="muted small">項目へ：</span>' + T.ORDER.map(function (k) { return '<button class="chip" data-tr="jump" data-v="' + k + '">' + esc(T.METRICS[k][0].replace('（InBody）', '')) + '</button>'; }).join('') +
        '<button class="chip" data-tr="jump" data-v="ratio">FFMIの割合</button></span>';
    }
    html += '</div><div class="row"><button class="btn sub" data-tr="pdf">' + Icon('file', 18) + 'PDFで保存</button><button class="btn sub" data-tr="xlsx">' + Icon('sheet', 18) + 'Excelで保存</button></div></div>';
    app.innerHTML = Staff.frame(html + '<div class="card trend-body">' + body + '</div>');
  },

  pdf: function () {
    if (StaffTrend.kind === 'weight') {
      var html = Export.head(StaffTrend.last.title, StaffTrend.last.sub) + '<div class="trend-print">' + StaffTrend.bodyHtml(true) + '</div>';
      return Export.print('チームの推移_体重_' + Export.today(), [html]);
    }
    // v112：体組成は A4縦2ページ（1枚目：体重・体脂肪率、2枚目：除脂肪体重・FFMI・FFMIの割合）
    var parts = StaffTrend.inbodyParts(true), L = StaffTrend.last;
    var page = function (list, no) { return Export.head(L.title + (parts.length > 1 ? '（' + no + '/2）' : ''), L.sub) + '<div class="trend-print trend-two">' + list.map(function (x) { return x.html; }).join('') + '</div>'; };
    var pages = parts.length > 1 ? [page(parts.slice(0, 2), 1), page(parts.slice(2), 2)] : [page(parts, 1)];
    Export.print('チームの推移_体組成_' + Export.today(), pages);
  },
  xlsx: function () {
    StaffTrend.bodyHtml(true);
    var L = StaffTrend.last, g = L.data.groups, sheets = [];
    var plain = function (s) { return String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
    if (StaffTrend.kind === 'weight') {
      var heads = L.data.cols.map(function (c) { return c.week + '週'; });
      sheets.push({ name: '体重の平均', rows: [['カテゴリー', '人数'].concat(heads)].concat(g.map(function (x) { return [x.label, x.people.length].concat(x.cells.map(function (c) { return c.avg === null ? '' : c.avg; })); })) });
      sheets.push({ name: '測った人数', rows: [['カテゴリー'].concat(heads)].concat(g.map(function (x) { return [x.label].concat(x.cells.map(function (c) { return c.n; })); })) });
      sheets.push({ name: '使った日', rows: [['週の始まり', '使った日（いちばん多くの人が測った日）', 'その日に測った人数']].concat(L.data.cols.map(function (c) { return [c.week, c.day || '記録なし', c.dayN]; })) });
    } else {
      // v112：項目ごとに1枚（平均・測った人数・前回からの変化）と、FFMI21・22の割合
      var hd = L.data.days, row = function (x, f) { return x.cells.map(function (c) { var v = f(c); return v === null || v === undefined ? '' : v; }); };
      StaffTrend.ORDER.forEach(function (k) {
        var gg = L.all[k].groups, name = StaffTrend.METRICS[k][0].replace('（InBody）', '');
        sheets.push({ name: name, rows: [['平均（その日に測った人だけ）', '人数'].concat(hd)].concat(gg.map(function (x) { return [x.label, x.people.length].concat(row(x, function (c) { return c.avg; })); }))
          .concat([[], ['測った人数', ''].concat(hd)]).concat(gg.map(function (x) { return [x.label, ''].concat(row(x, function (c) { return c.n; })); }))
          .concat([[], ['前回からの変化（同じ人だけ）', ''].concat(hd)]).concat(gg.map(function (x) { return [x.label, ''].concat(row(x, function (c) { return c.diff; })); })) });
      });
      sheets.push({ name: 'FFMI21・22の割合', rows: [['カテゴリー', '項目'].concat(hd)].concat([].concat.apply([], L.all.ffmi.groups.map(function (x) {
        return [[x.label, 'FFMI21をこえた人（%）'].concat(x.cells.map(function (c) { return c.fn ? Math.round(c.over21 / c.fn * 100) : ''; })),
                [x.label, 'FFMI22以上の人（%）'].concat(x.cells.map(function (c) { return c.fn ? Math.round(c.over22 / c.fn * 100) : ''; })),
                [x.label, 'FFMIを測った人数'].concat(x.cells.map(function (c) { return c.fn; }))];
      }))) });
    }
    sheets.unshift({ name: '説明', rows: [[L.title], [plain(L.sub)], ['作成日', Export.today()]] });
    Export.excel('team_trend_' + (StaffTrend.kind === 'weight' ? 'weight' : 'inbody') + '_' + Export.today() + '.xlsx', sheets);
  }
};
app.addEventListener('click', function (e) {
  var t = e.target.closest('[data-tr]');
  if (!t || S.view !== 'staff' || Staff.tab !== 'trend' || t.tagName === 'SELECT' || t.disabled) return;
  var k = t.dataset.tr, v = t.dataset.v;
  if (k === 'kind') StaffTrend.kind = v;
  else if (k === 'group') StaffTrend.group = v;
  else if (k === 'page') StaffTrend.page = Math.max(0, StaffTrend.page + Number(v));
  else if (k === 'pdf') return StaffTrend.pdf();
  else if (k === 'xlsx') return StaffTrend.xlsx();
  else if (k === 'jump') {   // v112：その項目までスクロール（上の帯の下に来るように）
    var el = document.getElementById('trend-' + v), band = document.querySelector('.coach-band');
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.pageYOffset - (band ? band.offsetHeight : 0) - 12, behavior: 'smooth' });
    return;
  }
  else return;
  StaffTrend.render();
});
app.addEventListener('change', function (e) {
  var t = e.target;
  if (S.view !== 'staff' || Staff.tab !== 'trend' || !t.dataset.tr) return;
  if (t.dataset.tr === 'fy') StaffTrend.fy = Number(t.value);
  StaffTrend.render();
});
