/* API 金鑰與 AI 設定的儲存。
   金鑰只放在使用者這台裝置的瀏覽器儲存(localStorage),不寫進程式、不匯出、不進命盤文字檔。
   瀏覽器擋住儲存時(隱私模式等)退回「只存在這次開啟的記憶體」,並提示使用者。 */
(function (root) {
  const ZW = (root.ZW = root.ZW || {});
  const AI = (ZW.AI = ZW.AI || {});
  const KEY_STORE = "ziwei.ai.keys.v1";
  const SET_STORE = "ziwei.ai.settings.v1";

  const mem = {};
  let persistent = true;
  function read(name) {
    try { const v = root.localStorage.getItem(name); return v == null ? null : v; }
    catch (e) { persistent = false; return mem[name] == null ? null : mem[name]; }
  }
  function write(name, value) {
    try { root.localStorage.setItem(name, value); }
    catch (e) { persistent = false; }
    mem[name] = value;
  }
  function parse(raw, fallback) { try { const v = JSON.parse(raw); return v == null ? fallback : v; } catch (e) { return fallback; } }

  const rid = () => {
    try { const a = new Uint32Array(2); root.crypto.getRandomValues(a); return a[0].toString(36) + a[1].toString(36); }
    catch (e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
  };

  /* 資料結構:{ id, label, key, enabled, status: "" | "ok" | "bad", note, models: [] | null, checkedAt } */
  AI.keys = {
    list() { const v = parse(read(KEY_STORE), []); return Array.isArray(v) ? v : []; },
    save(list) { write(KEY_STORE, JSON.stringify(list)); },
    get persistent() { return persistent; },

    /* 一次貼多組(換行、逗號、空白、分號分隔)。回傳 { added, duplicate, invalid } */
    addMany(text) {
      const parts = String(text || "").split(/[\s,;，、]+/).map((s) => s.trim()).filter(Boolean);
      const list = this.list();
      let added = 0, duplicate = 0, invalid = 0;
      parts.forEach((k) => {
        if (!/^[\x21-\x7e]{20,}$/.test(k)) { invalid++; return; }   // 金鑰只會是可見 ASCII 字元,至少 20 碼
        if (list.some((x) => x.key === k)) { duplicate++; return; }
        list.push({ id: rid(), label: "金鑰 " + (list.length + 1), key: k, enabled: true, status: "", note: "", models: null, checkedAt: 0 });
        added++;
      });
      if (added) this.save(list);
      return { added, duplicate, invalid };
    },
    update(id, patch) {
      const list = this.list(); const it = list.find((x) => x.id === id);
      if (it) { Object.assign(it, patch); this.save(list); }
      return it || null;
    },
    remove(id) { this.save(this.list().filter((x) => x.id !== id)); },
    clear() { this.save([]); },
    usable() { return this.list().filter((k) => k.enabled && k.status !== "bad"); },

    /* 畫面上只顯示頭 4 碼與末 4 碼 */
    mask(key) { return key.length <= 10 ? "••••" : key.slice(0, 4) + "••••••••" + key.slice(-4); }
  };

  const DEFAULTS = { enabled: false, model: "auto-free", fallback: true, mode: "overall" };
  AI.settings = {
    get() { return Object.assign({}, DEFAULTS, parse(read(SET_STORE), {})); },
    set(patch) { write(SET_STORE, JSON.stringify(Object.assign(this.get(), patch))); }
  };
})(typeof window !== "undefined" ? window : globalThis);
