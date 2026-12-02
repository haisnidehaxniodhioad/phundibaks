/**
 * speech.js ― 読み上げ（音声合成）と、読み上げる文章の組み立て
 * あわせて、レスト終了のアラーム音（Sound）もここにまとめている。
 */
var Speech = {
  supported: 'speechSynthesis' in window,
  unlocked: false,
  micEndedAt: 0,   // 音声認識が終わった時刻（voice.js が記録する）

  /**
   * 声の速さ（トレーナー設定で選ぶ。この端末に保存）。数字を大きくすると速くなる（1 がふつうの速さ）。
   */
  RATES: [
    // v25：差が大きすぎたので幅を狭めた（iPhone は数字を少し変えただけでも速さが大きく変わる）
    { key: 'slow', label: 'ゆっくり', rate: 0.92 },
    { key: 'normal', label: 'ふつう', rate: 1.0 },
    { key: 'fast', label: 'やや速い', rate: 1.08 },
    { key: 'faster', label: '速い', rate: 1.16 }
  ],
  rateKey: 'normal',
  storageKey: 'trainingVoiceRate',
  rate: function () {
    var k = this.rateKey, r = this.RATES.filter(function (x) { return x.key === k; })[0];
    return r ? r.rate : 1.0;
  },
  setRate: function (key) {
    if (!this.RATES.some(function (x) { return x.key === key; })) return;
    this.rateKey = key;
    try { localStorage.setItem(this.storageKey, key); } catch (e) {}
  },

  /**
   * 男性・女性で声を変える（Phase 3v）。
   * 端末に入っている日本語の声から、男性・女性の声を名前で探して使う（見つからなければ、ふつうの声のまま高さだけ変える）。
   *   男性の声の名前の例：Otoya（iPhone）、Ichiro・Keita（Windows）
   *   女性の声の名前の例：Kyoko（iPhone）、Haruka・Ayumi・Nanami（Windows）、Google 日本語（Android など）
   * 高さ（pitch）は 1 がふつう。男性は低め、女性は少し高めにする。
   */
  MALE_VOICE: /otoya|ichiro|keita|daichi|takumi|hattori|hiroshi|male|男性/i,
  FEMALE_VOICE: /kyoko|haruka|ayumi|nanami|sayaka|mizuki|o-ren|aoi|female|女性|google/i,
  // 自然に聞こえる声の印（iPhone の「拡張」「プレミアム」、Edge の「Natural」「Online」など）
  GOOD_VOICE: /enhanced|premium|拡張|プレミアム|natural|neural|online/i,
  voices: [],
  voiceKey: 'trainingVoiceName_',   // 選んだ声の名前（男性・女性それぞれ、この端末に保存）
  loadVoices: function () {
    if (!this.supported) return;
    this.voices = window.speechSynthesis.getVoices().filter(function (v) { return /^ja/i.test(v.lang); });
  },
  /** 男性・女性に合う声に点数を付けて、いちばん良い声を選ぶ（自然な声・その性別の名前ほど高い） */
  bestVoice: function (male) {
    var self = this, re = male ? this.MALE_VOICE : this.FEMALE_VOICE, best = null, bestScore = -1;
    this.voices.forEach(function (v) {
      if (male && /female|女性/i.test(v.name)) return;
      var score = (re.test(v.name) ? 3 : 0) + (self.GOOD_VOICE.test(v.name) ? 2 : 0) + (v.localService === false ? 1 : 0);
      if (!re.test(v.name)) score -= 2;   // 性別がわからない声は、ほかに無いときだけ使う
      if (score > bestScore) { best = v; bestScore = score; }
    });
    return bestScore >= 1 ? best : null;
  },
  /** 選んで保存してある声（「おすすめ」のときは空） */
  chosenName: function (gender) {
    try { return localStorage.getItem(this.voiceKey + gender) || ''; } catch (e) { return ''; }
  },
  setVoiceName: function (gender, name) {
    try { if (name) localStorage.setItem(this.voiceKey + gender, name); else localStorage.removeItem(this.voiceKey + gender); } catch (e) {}
  },
  /** 今のトレーナー（男性・女性）に合う声と高さ */
  voiceSetting: function () {
    var male = !(window.Avatar && Avatar.currentGender === 'female');
    if (!this.voices.length) this.loadVoices();
    var name = this.chosenName(male ? 'male' : 'female');
    var picked = name ? this.voices.filter(function (v) { return v.name === name; })[0] : null;
    var hit = picked || this.bestVoice(male);
    var matches = hit && (male ? this.MALE_VOICE : this.FEMALE_VOICE).test(hit.name);
    // 声の高さを大きく変えると機械っぽさが増すので、その性別の声があれば高さはそのまま（1）にする。
    // iPhone のブラウザは女性の声（Kyoko）しか使えないことが多い。そのときの男性コーチは、少しだけ低くして差をつける（v24）
    return { voice: hit, pitch: male ? (matches ? 1 : 0.88) : 1 };
  },

  /**
   * 話す長さ（トレーナー設定で選ぶ。この端末に保存）。
   *   short … 短め（テンポ・余力などの細かい説明は、聞かれたとき・🔊を押したときだけ）
   *   normal … ふつう（今までどおり、全部読む）
   */
  LENGTHS: [{ key: 'short', label: '短め' }, { key: 'normal', label: 'くわしく' }],
  lengthKey: 'short',
  lengthStorage: 'trainingVoiceLength',
  brief: function () { return this.lengthKey === 'short'; },
  setLength: function (key) {
    if (key !== 'short' && key !== 'normal') return;
    this.lengthKey = key;
    try { localStorage.setItem(this.lengthStorage, key); } catch (e) {}
  },

  /** 読み替え辞書（readings.js）で、読み間違えやすい言葉を読み方に置き換える。画面の文字は変えない */
  readable: function (text) {
    var s = String(text || '');
    var list = (window.READINGS || []).slice().sort(function (a, b) { return b[0].length - a[0].length; });
    list.forEach(function (r) { if (r[0]) s = s.split(r[0]).join(r[1]); });
    return s;
  },

  /**
   * 文を「。」「！」「？」で区切って、1文ずつ読む（単調にならないよう、文の終わり方で高さを少し変える）。
   *   ！で終わる文 … 少し高く・少し速く（励まし・ほめ言葉が明るく聞こえる）
   *   ？で終わる文 … 少しだけ高く
   * 短すぎる文（4文字未満）は次の文とつなげる。
   */
  sentences: function (text) {
    // かぎかっこの中の「？」「！」では区切らない（「次は？」のような例を、文の途中で切らないため）。かぎかっこは読まないので最後に消す
    var parts = text.replace(/([。！？!?])(?![」』])\s*/g, '$1\n').split('\n')
      .map(function (x) { return x.replace(/[」』]\s*[「『]/g, '、').replace(/[「」『』]/g, '').trim(); }).filter(Boolean), out = [];
    parts.forEach(function (p) {
      if (out.length && out[out.length - 1].length < 4) out[out.length - 1] += p; else out.push(p);
    });
    return out;
  },

  /**
   * 文章を読み上げる。前の読み上げが残っていれば止めてから読む。
   * iPhoneは、マイクを使った直後に読み上げると声が出ないことがあるため、少し待ってから読む。
   */
  speak: function (text, fromTap) {
    if (!this.supported || !text) return;
    if (!Speech.voiceOn) {   // v100：音声OFFのときは読まない（返事の文字は今までどおり画面に出る）
      if (window.Avatar && typeof Avatar.finishFeedbackAfterSpeech === 'function') Avatar.finishFeedbackAfterSpeech();
      return;
    }
    if (fromTap) this.unlocked = true;   // タップから直接の読み上げで、以降の自動読み上げも使えるようになる
    var wait = Date.now() - this.micEndedAt < 1000 ? 450 : 0;
    var run = function () {
      var vs = Speech.voiceSetting(), rate = Speech.rate(), list = Speech.sentences(Speech.readable(text));
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();   // iPhoneで読み上げが「一時停止」のまま止まるのを防ぐ
      // アバターの口を動かす（avatar.js）。最後の文を読み終わったら止める
      if (window.Avatar) Avatar.talk(true, text);
      list.forEach(function (part, k) {
        var u = new SpeechSynthesisUtterance(part);
        u.lang = 'ja-JP';
        try { if (vs.voice) u.voice = vs.voice; } catch (e) { /* 声を選べない端末では、ふつうの声のまま */ }
        var lift = /[！!]$/.test(part) ? 0.08 : /[？?]$/.test(part) ? 0.04 : 0;
        u.pitch = Math.min(2, vs.pitch + lift);
        u.rate = rate * (/[！!]$/.test(part) ? 1.02 : 1);
        u.volume = 1;
        u.onstart = function () { Speech.unlocked = true; };
        if (window.Avatar) {
          u.onboundary = function () { Avatar.pulse(); };
          if (k === list.length - 1) {
            u.onend = u.onerror = function () {
              Avatar.talk(false);
              if (typeof Avatar.finishFeedbackAfterSpeech === 'function') Avatar.finishFeedbackAfterSpeech();
            };
          }
        }
        window.speechSynthesis.speak(u);
      });
    };
    if (wait) setTimeout(run, wait); else run();
  },

  // v100：AIアシスタント（コーチ）の声の ON/OFF。端末に保存（trainingVoiceOn。'0' なら OFF）
  voiceOn: true,
  setVoiceOn: function (on) {
    this.voiceOn = !!on;
    try { localStorage.setItem('trainingVoiceOn', on ? '1' : '0'); } catch (e) {}
    if (!on) this.stop();
  },

  stop: function () { if (this.supported) window.speechSynthesis.cancel(); if (window.Avatar) Avatar.talk(false); },

  /**
   * iPhoneは「画面をタップした瞬間」に一度読み上げておかないと、
   * あとから（音声認識のあとやタイマーで）自動で読み上げられない。
   * そこでタップのたびに、まだ準備できていなければ、ほぼ無音の短い読み上げをしておく。
   * 空白だけの文はiPhoneに無視されるため、「ん」を最小音量で読む。実際に読み上げが始まったら準備完了とする。
   */
  unlock: function () {
    Sound.prepare();
    if (this.unlocked || !this.supported || this.unlocking) return;
    var self = this;
    this.unlocking = true;
    var u = new SpeechSynthesisUtterance('ん');
    u.lang = 'ja-JP';
    u.volume = 0.01;
    u.rate = 2;
    u.onstart = function () { self.unlocked = true; };
    u.onend = u.onerror = function () { self.unlocking = false; };
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(u);
    setTimeout(function () { self.unlocking = false; }, 1500);
  },

  /** 「Day2」を読み上げで「デイ2」と読ませる */
  dayText: function (day) { return 'デイ' + day; },

  /**
   * テンポの表記を、読み上げ・表示用の説明にする。
   *   '203' → 2秒で下ろし、止めずに、3秒で上げる
   *   'X'   → できるだけ素早く、爆発的に
   */
  tempoText: function (tempo) {
    var t = String(tempo || '').trim().toUpperCase();
    if (!t || t === '-') return '';
    if (t === 'X') return 'できるだけ素早く、爆発的に行います';
    if (!/^[0-9X]{3,4}$/.test(t)) return 'テンポは' + t;
    var down = t[0], pause = t[1], up = t[2];
    var parts = [];
    parts.push(down === 'X' || down === '0' ? '素早く下ろし' : down + '秒で下ろし');
    parts.push(pause === '0' ? '止めずに' : (pause === 'X' ? '止めずに' : pause + '秒止めて'));
    parts.push(up === 'X' || up === '0' ? '素早く上げます' : up + '秒で上げます');
    return parts.join('、');
  },

  /** 種目の内容を読み上げる文章にする */
  exerciseText: function (item, latest, full) {
    var brief = this.brief() && !full;   // 短めの設定でも、full=true（🔊ボタン・「今の種目」）のときは全部読む
    var s = item.name + '。';
    // メニューの種目は reps/sets、トレーニング中の種目は planned.reps/planned.sets に予定が入っている
    var reps = item.reps || (item.planned && item.planned.reps);
    var sets = item.sets && !Array.isArray(item.sets) ? item.sets : (item.planned && item.planned.sets);
    if (reps && sets) s += reps + '回を' + sets + 'セット。';
    if (!brief) {
      if (item.rest) s += 'レストは' + item.rest + '秒。';
      var tempo = this.tempoText(item.tempo);
      if (tempo) s += tempo + '。';
      if (item.rir && item.rir !== '-') s += '余力は' + item.rir + '回残します。';
    }
    if (latest && latest.sets) {
      // 前回の1セット目だけを読む（例: 「60kg×8」→「前回は60キロで8回でした」）
      var first = latest.sets.split(',')[0].trim();
      var m = first.match(/^(?:([\d.]+)kg)?×(\d+)$/);
      if (m) s += '前回は' + (m[1] ? m[1] + 'キロで' : '') + m[2] + '回だったよ。';
    }
    return s;
  }
};

/**
 * アラーム音（v101：keke さんが選んだ効果音のファイルを鳴らす）
 *   Sound.tick()  … 残り3秒からの、少し遠くで鳴るような「ピッ」（assets/sound/tick.mp3。v101b で変更）
 *   Sound.alarm() … レスト終了の「ピピッ」×3（assets/sound/alarm.mp3。約2.6秒）
 *   効果音：OtoLogic（https://otologic.jp） Clock-Alarm03-01(Mid-Loop)・Clock-Alarm03-10(Far-Mid-Loop) の最初の1音 を、長さと音量を調整して使用（CC BY 4.0）
 *   音を変えたいときは assets/sound の2つのファイルを同じ名前で置きかえ、SOUND_VER を上げる。
 *   ファイルが読めないとき（読み込み中・GitHubにフォルダが無いなど）は、前の版の音（下の ALARM_MELODY）を鳴らす。
 * 音が出ないときは、スマホのマナーモード（消音スイッチ）と音量を確認する。
 */
var SOUND_VER = 2;
var SOUND_FILES = { alarm: 'alarm.mp3', tick: 'tick.mp3' };
// 前の版の音（効果音のファイルが読めないときだけ使う）
var ALARM_MELODY = [
  // [鳴らし始める時刻(秒), 音の高さ(Hz), 長さ(秒)]  C5=523, E5=659, G5=784, C6=1047
  [0.00, 523, 0.5], [0.15, 659, 0.5], [0.30, 784, 0.5], [0.45, 1047, 0.9],
  [1.20, 523, 0.5], [1.35, 659, 0.5], [1.50, 784, 0.5], [1.65, 1047, 1.2]
];

var Sound = {
  ctx: null,
  buf: {}, loading: false,
  prepare: function () {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.note(0, 440, 0.01, 0.0001);   // 無音に近い音を一度鳴らして、音を出せる状態にする
      this.load();
    } catch (e) { /* 音が出せない端末では何もしない */ }
  },
  /** v101：効果音のファイルを1回だけ読み込んで、すぐ鳴らせる形（AudioBuffer）にしておく。assets/sound に無ければ index.html と同じ場所を読む */
  load: function () {
    if (this.loading || !this.ctx || !window.fetch) return;
    this.loading = true;
    var self = this;
    Object.keys(SOUND_FILES).forEach(function (k) {
      var get = function (dir) {
        return fetch(dir + SOUND_FILES[k] + '?v=' + SOUND_VER).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      };
      get('assets/sound/').catch(function () { return get(''); }).then(function (ab) {
        // Safari の古い版は decodeAudioData が Promise を返さないので、コールバックの形で呼ぶ
        return new Promise(function (ok, ng) { self.ctx.decodeAudioData(ab, ok, ng); });
      }).then(function (b) { self.buf[k] = b; }).catch(function () { /* 読めなければ前の版の音を使う */ });
    });
  },
  /** 読み込んだ効果音を鳴らす。まだ無ければ false（呼んだ側で前の版の音を鳴らす） */
  playFile: function (k, volume) {
    if (!this.ctx || !this.buf[k]) return false;
    var src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = this.buf[k]; g.gain.value = volume;
    src.connect(g); g.connect(this.ctx.destination); src.start(this.ctx.currentTime + 0.01);
    return true;
  },
  /**
   * 鐘やマリンバのような音を1つ鳴らす（基音＋少し高い倍音を重ね、すっと減衰させる）
   * start: 何秒後に鳴らすか / freq: 音の高さ / length: 余韻の長さ / volume: 音量(0〜1)
   */
  note: function (start, freq, length, volume) {
    if (!this.ctx) return;
    var ctx = this.ctx, t = ctx.currentTime + start;
    [[1, 1], [2, 0.35], [3, 0.12]].forEach(function (h) {   // [倍音, 音量の割合]
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * h[0];
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume * h[1], t + 0.01);   // すぐに立ち上がる
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);         // ゆっくり消える
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t); osc.stop(t + length + 0.05);
    });
  },
  // v100：アラーム音（残り3秒の音・レスト終了）の ON/OFF。端末に保存（trainingAlarmOn。'0' なら OFF）。OFF でもバイブは鳴る
  on: true,
  setOn: function (on) { this.on = !!on; try { localStorage.setItem('trainingAlarmOn', on ? '1' : '0'); } catch (e) {} },
  tick: function () { if (!this.on) return; this.prepare(); if (!this.playFile('tick', 0.9)) this.note(0, 880, 0.25, 0.25); },
  alarm: function () {
    if (!this.on) return;
    this.prepare();
    if (this.playFile('alarm', 1)) return;
    var self = this;
    ALARM_MELODY.forEach(function (n) { self.note(n[0], n[1], n[2], 0.5); });
  }
};

/**
 * v100：音声・アラームの ON/OFF スイッチ（選手のホーム・スタッフのダッシュボードの上）
 *   SoundSwitch.html(alarm) … alarm が true ならアラームのスイッチも出す
 *   押したら Speech.setVoiceOn / Sound.setOn で端末に保存（ほかの画面のスイッチも同じ値になる）
 */
var SoundSwitch = {
  item: function (key, label, on) {
    return '<label class="snd-sw"><input type="checkbox" role="switch" data-sound="' + key + '"' + (on ? ' checked' : '') + '>' +
      '<span class="snd-track" aria-hidden="true"><span class="snd-knob"></span></span><span class="snd-label">' + label + '<b>' + (on ? 'ON' : 'OFF') + '</b></span></label>';
  },
  html: function (alarm) {
    return '<div class="snd-bar">' + SoundSwitch.item('voice', '音声', Speech.voiceOn) + (alarm ? SoundSwitch.item('alarm', 'アラーム', Sound.on) : '') + '</div>';
  }
};
document.addEventListener('change', function (e) {
  var t = e.target;
  if (!t || !t.getAttribute || !t.hasAttribute('data-sound')) return;
  if (t.getAttribute('data-sound') === 'voice') Speech.setVoiceOn(t.checked); else Sound.setOn(t.checked);
  var b = t.parentNode.querySelector('.snd-label b'); if (b) b.textContent = t.checked ? 'ON' : 'OFF';
  if (t.getAttribute('data-sound') === 'alarm' && t.checked) Sound.tick();   // ONにしたら音のお試し
});
try { if (localStorage.getItem('trainingVoiceOn') === '0') Speech.voiceOn = false; } catch (e) {}
try { if (localStorage.getItem('trainingAlarmOn') === '0') Sound.on = false; } catch (e) {}

// 保存しておいた声の速さを読み込む。声の一覧はあとから届くことがあるので、届いたら読み直す
try { var savedRate = localStorage.getItem(Speech.storageKey); if (savedRate) Speech.setRate(savedRate); } catch (e) {}
try { var savedLen = localStorage.getItem(Speech.lengthStorage); if (savedLen) Speech.setLength(savedLen); } catch (e) {}
if (Speech.supported) {
  Speech.loadVoices();
  if ('onvoiceschanged' in window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function () { Speech.loadVoices(); };
}

// 最初のタップで、読み上げとアラーム音を使える状態にする（iPhone対策）
['touchend', 'click'].forEach(function (ev) {
  document.addEventListener(ev, function () { if (!VoiceInputActive()) Speech.unlock(); }, { capture: true });
});

/** 音声認識の最中かどうか（聞き取り中に読み上げると、その声を拾ってしまうため） */
function VoiceInputActive() { return typeof VoiceInput !== 'undefined' && !!VoiceInput.active; }
