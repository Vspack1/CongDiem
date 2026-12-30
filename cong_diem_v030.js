(function () {
  'use strict';
  // Cộng điểm 0.3.0: cộng điểm Vong Xuyên + ô lưu run, chỉ dùng API mod chính thức
  const ID = 'cong_diem', SLOTS = [0, 1, 2], LIMIT = 256 * 1024;
  let TT, MOD, out = null;

  const size = (s) => new TextEncoder().encode(s).length;
  const fail = (msg) => { out = { ok: false, msg }; };
  const done = (msg, extra) => { out = Object.assign({ ok: true, msg }, extra); };

  // Các ô số trong meta đang bằng đúng số điểm hiện có
  function find(obj, value, path, list) {
    if (!obj || typeof obj !== 'object') return list;
    for (const k of Object.keys(obj)) {
      const p = path.concat(k);
      if (obj[k] === value) list.push(p);
      else find(obj[k], value, p, list);
    }
    return list;
  }

  function addPoints(env, arg) {
    const parent = arg.path.slice(0, -1).reduce((o, k) => o && o[k], env.meta);
    const key = arg.path[arg.path.length - 1];
    if (!parent || parent[key] !== arg.have) return fail('Giá trị đã đổi, bấm Tìm lại.');
    parent[key] += arg.add;
    done('Đã cộng: ' + arg.path.join('.') + ' = ' + parent[key]);
  }

  // Đổi nội dung nhưng giữ nguyên object game đang tham chiếu
  function replace(target, source) {
    for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
    Object.assign(target, source);
  }

  const readSlots = (ctx) => {
    const d = ctx.metaData() || {};
    return SLOTS.map((i) => d['s' + i] || null);
  };
  const writeSlots = (ctx, slots) => SLOTS.forEach((i) => ctx.setMetaData('s' + i, slots[i]));

  function save(env, arg, ctx) {
    if (!env.run) return fail('Chưa ở trong kiếp nào.');
    const slots = readSlots(ctx);
    let snap;
    try {
      // Bỏ các ô lưu ra trước khi chụp meta, không thì bản lưu lồng vào nhau
      writeSlots(ctx, [null, null, null]);
      snap = JSON.stringify({ run: env.run, meta: env.meta });
    } finally {
      writeSlots(ctx, slots);
    }
    const next = slots.slice();
    next[arg.slot] = { name: String(arg.name || ''), at: new Date().toLocaleString(), snap };
    const total = size(JSON.stringify(next));
    if (total > LIMIT) return fail('Không lưu: cần ' + Math.ceil(total / 1024) + ' KB, game chỉ cho 256 KB.');
    writeSlots(ctx, next);
    done('Đã lưu ô ' + (arg.slot + 1) + ' (đang dùng ' + Math.ceil(total / 1024) + '/256 KB).');
  }

  function load(env, arg, ctx) {
    const slots = readSlots(ctx);
    const slot = slots[arg.slot];
    if (!slot) return fail('Ô trống.');
    if (!env.run) return fail('Vào một kiếp mới rồi mới khôi phục được.');
    const data = JSON.parse(slot.snap);
    if (!data.run || !data.meta) return fail('Bản lưu hỏng.');
    replace(env.run, data.run);
    replace(env.meta, data.meta);
    writeSlots(ctx, slots);
    done('Đã khôi phục ô ' + (arg.slot + 1) + '. Tải lại trang.');
  }

  function list(env, arg, ctx) {
    done('', { slots: readSlots(ctx).map((s) => s && { name: s.name, at: s.at }) });
  }

  function run(name, arg) {
    out = null;
    try {
      TT.game.modAction(ID, name, arg || {});
    } catch (e) {
      return { ok: false, msg: 'Lỗi: ' + e.message };
    }
    return out || { ok: false, msg: 'Game không chạy lệnh (xem Nhật ký mod).' };
  }

  function mount(host) {
    const d = host.ownerDocument;
    host.innerHTML = '';
    const make = (tag, text, parent) => {
      const el = d.createElement(tag);
      if (text) el.textContent = text;
      (parent || host).appendChild(el);
      return el;
    };
    const input = (label, type, value) => {
      const l = make('label', label + ' ');
      l.style.display = 'block';
      const i = make('input', '', l);
      i.type = type;
      i.value = value;
      return i;
    };
    make('b', 'Cộng điểm');
    const have = input('Điểm đang có', 'number', '');
    const add = input('Cộng thêm', 'number', '5000');
    const findBtn = make('button', 'Tìm ô điểm');
    const found = make('div');
    const msg = make('p');
    findBtn.onclick = () => {
      found.innerHTML = '';
      const v = Number(have.value), n = Number(add.value);
      const st = TT.state();
      if (!(v > 0) || !Number.isInteger(n) || n <= 0 || !st) { msg.textContent = 'Nhập số điểm lớn hơn 0.'; return; }
      const paths = find(st.meta, v, [], []);
      msg.textContent = paths.length ? 'Chọn đúng ô (xuất save trước):' : 'Không thấy ô nào bằng ' + v;
      paths.slice(0, 15).forEach((path) => {
        make('button', path.join('.'), found).onclick = () => {
          msg.textContent = run('add', { path, have: v, add: n }).msg;
          found.innerHTML = '';
        };
      });
    };
    make('b', 'Ô lưu run');
    const info = make('p');
    const box = make('div');
    const draw = () => {
      const r = run('list');
      box.innerHTML = '';
      if (!r.ok) { info.textContent = r.msg; return; }
      r.slots.forEach((s, i) => {
        const row = make('div', '', box);
        const name = make('input', '', row);
        name.placeholder = 'Ô ' + (i + 1);
        name.value = s ? s.name : '';
        make('div', s ? 'Cất lúc ' + s.at : 'Trống', row);
        make('button', 'Lưu', row).onclick = () => { info.textContent = run('save', { slot: i, name: name.value }).msg; draw(); };
        if (s) make('button', 'Khôi phục', row).onclick = () => { info.textContent = run('load', { slot: i }).msg; draw(); };
      });
    };
    make('button', 'Xem ô lưu').onclick = draw;
  }

  (window.tuTienMods = window.tuTienMods || []).push({
    id: ID, name: 'Cộng điểm', version: '0.3.0', apiVersion: 1,
    boot(tuTien, mod) {
      TT = tuTien;
      MOD = mod;
      mod.addAction('add', addPoints);
      mod.addAction('save', save);
      mod.addAction('load', load);
      mod.addAction('list', list);
      mod.ui.addPanel({ id: ID, title: 'Cộng điểm 0.3.0', mount });
    },
    ready() {},
  });
})();
