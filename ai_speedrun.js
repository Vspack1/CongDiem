// AI Speedrun 0.6.0 — Vạn Kiếp Tu Tiên (mod API v1).
// Tên hàm game lấy từ mã nguồn mod Trainer, Trợ Lý Gọn và Hỗ Trợ Tân Thủ; chưa chạy thử trong game thật.
(function () {
const VERSION = '0.6.0';
(window.tuTienMods = window.tuTienMods || []).push({
  id: 'ai_speedrun',
  name: 'AI Speedrun',
  version: VERSION,
  apiVersion: 1,
  ready(tt, mod) {
    let timer = null, turns = 0, hunts = 0, last = '', repeats = 0, box = {}, visited = {};
    const G = () => tt.game;

    // Bản game có thể để module ở tt.src['core/…'] (Trainer) hoặc tt.core['…'] (Trợ Đạo)
    function findFn(path, name) {
      const direct = [tt.src && tt.src['core/' + path], tt.core && tt.core[path], tt.core];
      for (const m of direct) if (m && typeof m[name] === 'function') return m[name];
      for (const all of [tt.src, tt.core])
        for (const m of Object.values(all || {})) if (m && typeof m[name] === 'function') return m[name];
      return null;
    }
    const state = () => (typeof tt.state === 'function' && tt.state()) || G().state;
    const content = () => tt.content || G().env.content;

    const log = (s) => {
      if (!box.log) return;
      box.log.textContent = (s + '\n' + box.log.textContent).slice(0, 3000);
    };
    const stop = (why) => {
      clearTimeout(timer);
      timer = null;
      if (!why) return;
      log('DỪNG: ' + why);
      if (mod.log) mod.log('AI Speedrun dừng: ' + why);
      if (mod.ui.toast) mod.ui.toast('AI dừng: ' + why);
    };
    // Game không ném lỗi ra ngoài mà ghi vào state.error
    const call = (fn) => {
      const before = state().error;
      fn(G());
      const after = state().error;
      if (after && after !== before) throw new Error(String(after.message || after));
    };

    const settings = () => {
      const o = (state().meta.settings || {})['tu-tien:combat-automation'];
      const ok = o && Array.isArray(o.skillPriority);
      return Object.assign({}, ok ? o : { usePills: false, useTalismans: false, skillPriority: [] },
        { enabled: true, autoEndTurn: true });
    };

    function fight(run) {
      const tran = run.tran;
      if (tran.ketThuc) {
        call((g) => g.xongTran());
        turns = 0;
        return log('Xong trận: ' + tran.ketThuc);
      }
      if (!box.fight.checked) return stop('đang có trận, bạn tự đánh');
      if (tran.pvp) return stop('trận đấu đặc biệt, bạn tự đánh');
      if (!(run.nhanVat.thuongThe < 2)) return stop('đang thương nặng, thua là chết');
      // Đầu trận: chỉ đánh khi game dự đoán thắng
      if (!turns) {
        const d = G().duKienTran();
        if (!d || !d.thang) return stop('game dự đoán không thắng, bạn tự xử (bỏ chạy)');
        if (d.duocTocChien) {
          log('Tốc chiến');
          return call((g) => g.tocChienTran());
        }
      }
      if (++turns > 200) return stop('trận quá 200 lượt');
      if (!tran.daGiaoChien) return call((g) => g.hanhDongTran({ loai: 'giao_chien' }));
      const next = findFn('combat/playerAutomation', 'nextAutomatedAction');
      const act = next && next(tran, content(), settings());
      if (!act) return stop('AI không chọn được chiêu, bạn tự đánh');
      call((g) => g.hanhDongTran(act));
    }

    // Chỉ đánh ở mức rủi ro người chơi cho phép
    const allowed = (level) => level === 'an_toan' || (level === 'ngang_suc' && box.even.checked);
    const plain = (t) => String(t || '').replace(/[\ue000-\uf8ff]/g, '');

    function event() {
      const v = G().encounterView();
      if (!v) return stop('sự kiện lạ, không đọc được');
      if (v.waiting === 'enemy_escape') return call((g) => g.choosePursuit('release'));
      if (v.waiting) return stop('sự kiện cần bạn quyết: ' + v.waiting);
      if (v.done) return call((g) => g.closeEncounter());
      if (!box.events.checked) return stop('có sự kiện, bạn tự chọn');
      // Bỏ lựa chọn cần xác nhận, tốn đồ hoặc quá nguy hiểm
      const ok = (v.choices || []).filter((c) => c.available && !c.xacNhan && !(c.vat || []).length &&
        (!c.risk || allowed(c.risk.level)));
      const nv = state().run.nhanVat;
      const leave = nv.canhGioi >= 1 && ok.find((c) => /Xuất quan/i.test(plain(c.text)));
      const pick = leave || ok.find((c) => c.risk) || ok.find((c) => !c.thoat && !c.check) ||
        ok.find((c) => c.thoat) || ok[0];
      if (!pick) return stop('không có lựa chọn an toàn, bạn tự chọn');
      const sig = v.id + '#' + pick.index;
      repeats = sig === last ? repeats + 1 : 0;
      last = sig;
      if (repeats >= 5) return stop('sự kiện lặp lại, bạn tự chọn');
      log('Sự kiện: ' + plain(pick.text));
      call((g) => g.choose(pick.index));
    }

    function readyForBreakthrough(nv) {
      const need = findFn('kernel/realms', 'tuViCan');
      if (!need) return false;
      const max = (tt.core && tt.core['kernel/realms'] || tt.src && tt.src['core/kernel/realms'] || {}).TIEU_MAX;
      return nv.tuVi >= need(nv.canhGioi, nv.tieuCanhGioi) && nv.tieuCanhGioi >= (max === undefined ? 3 : max);
    }

    function hunt(run) {
      if (!box.hunt.checked || run.nhanVat.thuongThe > 0 || hunts >= 5) return false;
      if (typeof G().huntTargets !== 'function' || G().targetHuntBlock()) return false;
      const target = (G().huntTargets() || []).find((t) => {
        const r = G().huntRisk(t.id, false);
        return r && allowed(r.level);
      });
      if (!target) return false;
      hunts++;
      log('Săn yêu thú');
      call((g) => g.targetedHunt(target.id, false));
      return true;
    }

    function sit(run) {
      const years = Number(box.years.value);
      if (!(years >= 1 && years <= 100)) return stop('số năm phải từ 1 tới 100');
      const nv = run.nhanVat;
      const maxAge = findFn('character/character', 'thoNguyenToiDa');
      if (maxAge) {
        if (!(maxAge(nv) - nv.tuoi > years + 5)) return stop('thọ còn ít');
      } else if (years > 1) {
        return stop('không đọc được thọ nguyên: để 1 năm');
      }
      const key = () => {
        const n = state().run.nhanVat;
        return n.canhGioi + '/' + n.tieuCanhGioi + '/' + n.tuVi;
      };
      const before = key();
      call((g) => g.beQuan());
      try {
        call((g) => g.nhapDinh({ nam: years, dan: [], luyenHoa: false, nextMinorRealm: false, untilExhausted: false }));
      } catch (e) {
        G().nhapDinh(null);
        throw e;
      }
      hunts = 0;
      log('Bế quan, tu vi ' + key());
      if (!state().run.active && !state().run.tran && key() === before) stop('tu vi không tăng: cần đi nơi khác hoặc phá bình cảnh');
    }

    // Đi tới địa danh gần nhất, đủ an toàn, lâu chưa ghé
    function travel(run) {
      const years = findFn('world/travel', 'travelYears');
      const danger = findFn('encounter/do_hiem', 'mucHiem');
      const chenh = findFn('encounter/do_hiem', 'shownChenh');
      if (!years || !danger || !chenh || typeof G().readCtx !== 'function' || typeof G().travelTo !== 'function')
        return stop('bản game này không đọc được bản đồ, bấm Chẩn đoán gửi mình');
      const ctx = G().readCtx();
      const near = () => {
        let best = null;
        for (const slot of ctx.run.daKhamPha) {
          if (slot === run.viTri || run.nam - visited[slot] < 5) continue;
          const info = ctx.world.info(slot);
          if (!info || !info.diaDanh) continue;
          const level = danger(chenh(ctx, ctx.run, slot));
          if (!level || !allowed(level.id)) continue;
          const y = years(ctx, slot);
          if (!(y >= 0 && y <= 3) || (G().travelBlockReason && G().travelBlockReason(slot))) continue;
          if (!best || y < best.y) best = { slot, y, name: info.ten };
        }
        return best;
      };
      let to = near();
      if (!to) {
        visited = {};
        to = near();
      }
      if (!to) return stop('không có chỗ an toàn nào gần đây, bạn tự đi');
      const maxAge = findFn('character/character', 'thoNguyenToiDa');
      if (maxAge && !(maxAge(run.nhanVat) - run.nhanVat.tuoi > to.y + 5)) return stop('thọ còn ít');
      visited[run.viTri] = visited[to.slot] = run.nam;
      hunts = 0;
      log('Đi tới ' + (to.name || to.slot));
      call((g) => g.travelTo(to.slot));
      const now = state().run;
      if (now.viTri !== to.slot && !now.active && !now.tran && !now.bienCo) stop('không đi được tới ' + (to.name || to.slot));
    }

    // Chỉ đọc bí cảnh và chỉ đường ra: chưa biết lệnh di chuyển của game nên không tự đi
    function exitInfo() {
      const v = typeof G().realmTripView === 'function' && G().realmTripView();
      if (!v) return 'Không đọc được bí cảnh.';
      const trip = state().run.realmTrip || {};
      const zones = v.zones || [];
      const known = (z) => z.seen !== 'hidden';
      const name = (z) => (z.name && z.name !== '?' ? z.name : z.kindName || z.id);
      const gate = trip.ext && trip.ext.gate && zones.find((z) => z.id === trip.ext.gate);
      const doors = gate ? [gate] : zones.filter((z) => z.kind === 'cua' && known(z));
      const lines = ['Còn ' + Math.max(0, v.limit - v.day) + '/' + v.limit + ' ngày'];
      lines.push(doors.length
        ? 'Cửa ra: ' + doors.map((z) => name(z) + (known(z) ? '' : ' (chưa tìm thấy)')).join(', ')
        : 'Chưa thấy cửa ra, đi mở thêm bản đồ');
      for (const a of v.actions || [])
        if (a.action === 'exit') lines.push((a.disabled ? 'Chưa ra được: ' + a.disabled : 'Ra được ngay: ' + a.label));
      return lines.join('\n');
    }

    function realm() {
      log(exitInfo());
      stop('đang trong bí cảnh, bạn tự đi (gặp trận hay sự kiện thì bấm Chạy để AI lo)');
    }

    function step() {
      const run = state().run;
      if (!run || !run.nhanVat || run.ketThuc) return stop('không có kiếp đang chơi');
      if (run.tran) return fight(run);
      turns = 0;
      if (run.active) return event();
      if (run.bienCo) return stop('có biến cố, bạn tự chọn');
      if (run.realmTrip) return realm();
      if (readyForBreakthrough(run.nhanVat)) {
        if (typeof G().dotPha === 'function') G().dotPha();
        return stop('đủ tu vi đại đột phá: bạn chuẩn bị đan rồi bấm đột phá');
      }
      if (hunt(run)) return;
      // Bế quan chỉ để lên Luyện Khí hoặc dưỡng thương, còn lại đi tìm sự kiện
      if (run.nhanVat.canhGioi < 1 || run.nhanVat.thuongThe > 0 || !box.travel.checked) return sit(run);
      travel(run);
    }

    function loop() {
      try {
        step();
      } catch (e) {
        stop('lỗi: ' + (e && e.message || e));
      }
      if (timer !== null) timer = setTimeout(loop, 800);
    }

    function apiNames(obj) {
      const names = new Set();
      for (let o = obj; o && o !== Object.prototype; o = Object.getPrototypeOf(o))
        Object.getOwnPropertyNames(o).forEach((k) => names.add(k));
      return [...names];
    }

    mod.ui.addPanel({
      id: 'ai_speedrun',
      title: 'AI Speedrun ' + VERSION,
      mount(host) {
        host.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:8px;min-width:240px">' +
          '<label>Số năm mỗi lần bế quan <input data-k="years" type="number" value="1" min="1" max="100" style="width:4em"></label>' +
          '<label><input data-k="fight" type="checkbox" checked> Tự đánh</label>' +
          '<label><input data-k="events" type="checkbox" checked> Tự chọn sự kiện</label>' +
          '<label><input data-k="hunt" type="checkbox" checked> Tự săn yêu</label>' +
          '<label><input data-k="travel" type="checkbox" checked> Tự đi tìm sự kiện</label>' +
          '<label><input data-k="even" type="checkbox"> Dám đánh trận ngang sức (vàng)</label>' +
          '<button data-k="start">▶ Chạy</button><button data-k="halt">■ Dừng</button>' +
          '<button data-k="exit">Tìm cửa ra bí cảnh</button>' +
          '<button data-k="api">Chẩn đoán (gửi cho Claude)</button>' +
          '<textarea data-k="out" rows="3" readonly></textarea>' +
          '<pre data-k="log" style="white-space:pre-wrap;max-height:160px;overflow:auto;margin:0"></pre></div>';
        box = {};
        host.querySelectorAll('[data-k]').forEach((el) => { box[el.dataset.k] = el; });
        box.start.onclick = () => {
          if (timer !== null) return;
          turns = hunts = repeats = 0;
          last = '';
          visited = {};
          log('Bắt đầu');
          timer = setTimeout(loop, 0);
        };
        box.halt.onclick = () => stop('bạn bấm dừng');
        box.exit.onclick = () => {
          try {
            log(state().run.realmTrip ? exitInfo() : 'Đang không ở trong bí cảnh');
          } catch (e) {
            log('lỗi: ' + e.message);
          }
        };
        box.api.onclick = () => {
          const mods = (all) => Object.fromEntries(Object.keys(all || {}).map((k) => [k, Object.keys(all[k] || {})]));
          let trip = null;
          try {
            trip = G().realmTripView ? G().realmTripView() : null;
          } catch (e) {
            trip = String(e);
          }
          box.out.value = JSON.stringify({
            trip,
            mod: VERSION,
            game: tt.gameVersion,
            tt: Object.keys(tt),
            actions: apiNames(G() || {}),
            src: mods(tt.src),
            core: mods(tt.core),
          });
          box.out.select();
          if (navigator.clipboard) navigator.clipboard.writeText(box.out.value).catch(() => {});
        };
      },
    });
  },
});
})();