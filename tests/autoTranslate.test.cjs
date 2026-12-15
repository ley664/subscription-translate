const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const { config } = require("../package.json");

// Run the built plugin with an offline Zotero host and a controllable clock.
const source = path => readFileSync(`build/addon/${path}`, "utf8");
const prefix = config.prefsPrefix + ".";

function article(id, fields = {}, libraryID = 2) {
  return {
    id, key: "K" + id, libraryID, isFeedItem: true, isRegularItem: () => true,
    itemTypeID: 1, tags: [], saves: 0,
    fields: { title: "Article " + id, ...fields },
    getField(k) { return this.fields[k] ?? ""; },
    setField(k, v) { this.fields[k] = v; },
    getTags() { return this.tags; },
    addTag(tag, type) { this.tags.push({ tag, type }); return true; },
    async saveTx() { this.saves++; },
  };
}

async function host(items = [], settings = {}) {
  const timers = new Map(), observers = new Map(), requests = [], errors = [], prefs = {};
  vm.runInNewContext(source("prefs.js"), { pref: (k, v) => { prefs[k] = v; } });
  function set(key, value) {
    prefs[key] = value;
    for (const [name, cb] of observers.values()) if (key === name) cb(value);
  }
  const change = (key, value) => set(prefix + key, value);
  for (const [key, value] of Object.entries(settings)) change(key, value);
  const Zotero = {
    Utilities: {
      Internal: { md5: s => require("node:crypto").createHash("md5").update(s).digest("hex") },
      cleanDOI: s => String(s).match(/10\.\d{4,9}\/\S+/)?.[0] ?? null,
    },
    getMainWindow: () => ({ URL }),
    locale: "zh-CN", debug() {}, logError: e => errors.push(String(e)),
    Prefs: {
      get: key => prefs[key], set, clear: key => delete prefs[key],
      registerObserver(key, cb) { const id = Symbol(); observers.set(id, [key, cb]); return id; },
      unregisterObserver: id => observers.delete(id),
    },
    ItemFields: { getID: id => id, getLocalizedString: id => id, isValidForType: () => true },
    ItemTreeManager: { getCustomColumns: () => [
      { dataKey: "zoterostyle-textTags" }, { dataKey: "zoterostyle-remark" },
    ] },
    Libraries: { getAll: () => ["user", "group", "feed", "feed"].map((libraryType, libraryID) =>
      ({ libraryType, libraryID, async waitForDataLoad() {} })) },
    Items: {
      getAll: async id => items.filter(i => i.libraryID === id),
      get: id => items.find(i => i.id === id),
    },
    PreferencePanes: { register() {} },
    MenuManager: { registerMenu(options) { Zotero.menu = options.menus[0]; } },
  };
  const ctx = {
    Zotero, rootURI: "test:///",
    Localization: class {
      formatMessagesSync([{ id, args }]) { return [{ value: id + JSON.stringify(args) }]; }
    },
    setTimeout(cb, delay) {
      if (delay === 0) return setImmediate(cb);
      const id = Symbol();
      timers.set(id, { cb: () => { timers.delete(id); return cb(); }, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
  };
  ctx._globalThis = ctx;
  vm.runInNewContext(source("chrome/content/scripts/subscriptiontranslate.js"), ctx);
  await ctx.startupPromise;
  const addon = Zotero[config.addonInstance];
  addon.api.translate = async (title, { itemID }) => {
    requests.push(itemID);
    return { status: "success", result: "译文 " + itemID };
  };
  function timer() {
    assert.equal(timers.size, 1);
    return [...timers.values()][0];
  }
  return { Zotero, addon, requests, errors, change, prefs, timers, timer, observers, tick: () => timer().cb() };
}

test("starts disabled, follows interval changes and cleans up on shutdown", async () => {
  const h = await host();
  assert.equal(h.timers.size, 0);
  h.change("autoTranslate", true);
  assert.equal(h.timer().delay, 30 * 60000);
  h.change("autoTranslateMinutes", 1);
  assert.equal(h.timer().delay, 60000);
  h.change("autoTranslateMinutes", 0);
  assert.equal(h.timer().delay, 30 * 60000);
  h.addon.hooks.stopAutoTranslate();
  assert.equal(h.timers.size + h.observers.size, 0);
});

test("scans read and unread feeds, preserving abstracts and skipping existing translations", async () => {
  const items = [
    article(1, { abstractNote: "Original" }),
    article(2, { abstractNote: "【标题译文】旧版译文" }),
    article(3, { abstractNote: "既有译文\n\nOther text" }),
    article(4, { title: " " }),
    { ...article(5), deleted: true },
    { ...article(6), isFeedItem: false },
    { ...article(7), isRegularItem: () => false },
    article(8, {}, 0), article(9, {}, 1),
    { ...article(10, {}, 3), isRead: true },
  ];
  const h = await host(items, { autoTranslate: true, "lastFeedTitle.2.K3.abstractNote": "既有译文" });
  await h.tick();
  await h.tick();
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.requests, [1, 10]);
  assert.equal(items[0].fields.abstractNote, "译文 1\n\nOriginal");
  assert.equal(items[0].saves, 1);
  items.push(article(11, {}, 3));
  await h.tick();
  assert.deepEqual(h.requests, [1, 10, 11]);
});

test("the timer fills DOI without querying keywords unless enabled", async () => {
  const a = article(1, { url: "https://doi.org/10.1234/one" });
  const items = [a];
  const h = await host(items, { autoTranslate: true, feedKeywordColumn: "extra" });
  const lookups = [];
  h.addon.api.getKeywordsByDOI = async doi => {
    lookups.push(doi);
    return { status: "found", keywords: ["one", "two"] };
  };
  await h.tick();
  assert.equal(a.fields.DOI, "10.1234/one");
  assert.deepEqual(lookups, []);
  h.change("fetchKeywordTags", true);
  const b = article(2, { url: "https://doi.org/10.1234/two", extra: "existing" });
  const c = article(3, { DOI: "10.1234/three" });
  const d = article(4, { url: "https://doi.org/10.1234/four", abstractNote: "【标题译文】已有" });
  items.push(b, c, d);
  await h.tick();
  await h.tick();
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.requests, [1, 2, 3]);
  assert.deepEqual(lookups, ["10.1234/two", "10.1234/three"]);
  assert.equal(b.fields.DOI, "10.1234/two");
  assert.equal(b.fields.extra, "existing\n【订阅关键词】one; two");
  assert.equal(c.fields.extra, "【订阅关键词】one; two");
  assert.equal(d.saves, 0);
});

test("automated and manual processing share keyword and title output settings", async () => {
  const a = article(1, { url: "https://doi.org/10.1234/paper" });
  const h = await host([a], { autoTranslate: true, fetchKeywordTags: true, feedTitleColumn: "shortTitle" });
  const notices = [];
  h.Zotero.ProgressWindow = class {
    show() {} changeHeadline() {} startCloseTimer() {}
    addDescription(text) { notices.push(text); }
  };
  const lookups = [];
  h.addon.api.getKeywordsByDOI = async doi => {
    lookups.push(doi);
    return { status: "found", keywords: ["alpha", "beta"] };
  };
  await h.tick();
  assert.equal(a.fields.shortTitle, "译文 1");
  assert.deepEqual(a.tags.map(t => t.tag), ["alpha", "beta"]);
  assert.deepEqual(notices, []);
  await h.Zotero.menu.onCommand(null, { items: [a] });
  assert.deepEqual(h.requests, [1, 1]);
  assert.deepEqual(lookups, ["10.1234/paper", "10.1234/paper"]);
  assert.deepEqual(a.tags.map(t => t.tag), ["alpha", "beta"]);
  assert.match(notices[0], /已翻译 1 篇.*抓取 2 个关键词.*写入 0 个/);
});

test("DOI and keyword lookup errors do not interrupt title translation", async () => {
  const a = article(1, { url: "https://example.invalid/paper" });
  const b = article(2, { DOI: "10.1234/two" });
  const h = await host([a, b], { autoTranslate: true, fetchKeywordTags: true });
  const lookups = [];
  h.Zotero.HTTP = { request: async () => { throw new Error("offline"); } };
  h.addon.api.getKeywordsByDOI = async doi => {
    lookups.push(doi);
    return { status: "unavailable", keywords: [] };
  };
  await h.tick();
  assert.deepEqual(lookups, ["10.1234/two"]);
  assert.deepEqual(h.requests, [1, 2]);
  assert.equal(h.errors.length, 2);
  assert.equal(a.fields.abstractNote, "译文 1");
  assert.equal(b.fields.abstractNote, "译文 2");
});

test("disabling keyword fetching during lookup discards keywords but keeps the title", async () => {
  const a = article(1, { DOI: "10.1234/example" });
  const h = await host([a], { autoTranslate: true, fetchKeywordTags: true });
  h.addon.api.getKeywordsByDOI = async () => {
    h.change("fetchKeywordTags", false);
    return { status: "found", keywords: ["unused"] };
  };
  await h.tick();
  assert.deepEqual(a.tags, []);
  assert.deepEqual(h.requests, [1]);
  assert.deepEqual(h.errors, []);
});

test("disabling the timer during DOI lookup prevents subsequent writes and requests", async () => {
  const a = article(1, { url: "https://example.invalid/paper" });
  const h = await host([a], { autoTranslate: true, fetchKeywordTags: true });
  h.Zotero.HTTP = { request: async () => {
    h.change("autoTranslate", false);
    return { response: null, responseURL: "https://doi.org/10.1234/paper" };
  } };
  await h.tick();
  assert.equal(a.saves, 0);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.errors, []);
});

test("restores a cleared translation after RSS refresh only for unchanged input", async () => {
  const a = article(1);
  const h = await host([a], { autoTranslate: true });
  await h.tick();
  a.fields.abstractNote = "Updated abstract";
  await h.tick();
  assert.equal(a.fields.abstractNote, "译文 1\n\nUpdated abstract");
  assert.equal(h.requests.length, 1);
  a.fields.title = "Revised";
  a.fields.abstractNote = "";
  await h.tick();
  assert.equal(h.requests.length, 2);
  h.change("targetLanguage", "fr-FR");
  a.fields.abstractNote = "";
  await h.tick();
  assert.equal(h.requests.length, 3);
});

test("preserves existing short titles, metadata, remarks and tags", async () => {
  const a = article(1, { shortTitle: "Existing", extra: "note\nremark: other" });
  a.tags.push({ tag: "#keyword" });
  const h = await host([a], { autoTranslate: true, feedTitleColumn: "shortTitle" });
  await h.tick();
  assert.equal(h.requests.length, 0);
  assert.equal(a.fields.shortTitle, "Existing");
  a.fields.shortTitle = "";
  for (const column of ["shortTitle", "extra", "styleRemark", "styleTags"]) {
    h.change("feedTitleColumn", column);
    await h.tick();
    await h.tick();
  }
  assert.deepEqual(h.errors, []);
  assert.equal(h.requests.length, 4);
  assert.equal(a.fields.shortTitle, "译文 1");
  assert.equal(a.fields.extra, "note\nremark: other ｜ 译文 1\n译文 1");
  assert.deepEqual(a.tags.map(t => t.tag), ["#keyword", "#译文 1"]);
});

test("a failed request is retried next round without blocking other articles", async () => {
  const h = await host([article(1), article(2)], { autoTranslate: true });
  const translate = h.addon.api.translate;
  h.addon.api.translate = async (...args) => {
    const result = await translate(...args);
    return h.requests.length === 1 ? { status: "fail" } : result;
  };
  await h.tick();
  await h.tick();
  assert.equal(h.errors.length, 1);
  assert.deepEqual(h.requests, [1, 2, 1]);
});

test("a pending request locks the menu, and disabling cancels the rest of the run", async () => {
  const a = article(1);
  const h = await host([a, article(2)], { autoTranslate: true });
  const started = Promise.withResolvers(), response = Promise.withResolvers();
  h.addon.api.translate = () => { started.resolve(); return response.promise; };
  const run = h.tick();
  await started.promise;
  function menuEnabled() {
    let enabled;
    h.Zotero.menu.onShowing(null, {
      items: [a], menuElem: { setAttribute() {} }, setVisible() {}, setEnabled(v) { enabled = v; },
    });
    return enabled;
  }
  assert.equal(menuEnabled(), false);
  assert.equal(h.timers.size, 0);
  h.change("autoTranslate", false);
  response.resolve({ status: "success", result: "outdated" });
  await run;
  assert.equal(a.saves, 0);
  assert.equal(menuEnabled(), true);
  assert.equal(h.timers.size, 0);
});

test("a changed article or a newly filled short title is protected during a request", async () => {
  const a = article(1), b = article(2);
  const h = await host([a, b], { autoTranslate: true, feedTitleColumn: "shortTitle" });
  h.addon.api.translate = async (_, { itemID }) => {
    if (itemID === 1) a.fields.shortTitle = "Keep me";
    else b.fields.title = "Updated";
    return { status: "success", result: "old" };
  };
  await h.tick();
  assert.equal(a.saves + b.saves, 0);
  assert.equal(a.fields.shortTitle, "Keep me");
});

test("a long scan lets the UI stop the run between batches", async () => {
  const items = Array.from({ length: 1000 }, (_, id) => article(id, { shortTitle: "Existing" }));
  items.push(article(1001));
  const h = await host(items, { autoTranslate: true, feedTitleColumn: "shortTitle" });
  setImmediate(() => h.change("autoTranslate", false));
  await h.tick();
  assert.deepEqual(h.requests, []);
  assert.equal(h.timers.size, 0);
});

test("settings schedule the first check after a full interval and repeat after completion", async () => {
  const h = await host([article(1)]);
  const xhtml = source("chrome/content/preferences.xhtml");
  const controls = new Map();
  function getElementById(id) {
    if (!controls.has(id)) controls.set(id, {
      addEventListener(name, fn) { this[name] = fn; }, replaceChildren() {}, appendChild() {},
    });
    return controls.get(id);
  }
  const doc = {
    getElementById, querySelector: selector => getElementById(selector.slice(1)),
    querySelectorAll: () => [], createElementNS: () => ({ appendChild() {} }),
  };
  doc.defaultView = { document: doc };
  h.addon.data.ztoolkit.UI.replaceElement = () => {};
  h.addon.hooks.onPrefsLoad({ target: { ownerDocument: doc } });
  function control(name) {
    const id = config.addonRef + "-" + name;
    assert.ok(xhtml.includes(`id="${id}"`));
    return getElementById(id);
  }
  assert.ok(xhtml.includes(`preference="${prefix}autoTranslate"`));
  const input = control("autoTranslateMinutes");
  const status = control("autoTranslateStatus");
  assert.doesNotMatch(xhtml, /<button[^>]*autoTranslate/);
  assert.equal(input.value, "30");
  assert.equal(status.textContent, "");
  input.validity = { valid: true };
  input.valueAsNumber = 15;
  input.change();
  h.change("autoTranslate", true);
  assert.deepEqual(h.requests, []);
  assert.match(status.textContent, /auto-translate-next/);
  assert.equal(h.timer().delay, 15 * 60000);
  const prior = h.timer();
  await h.tick();
  assert.notEqual(h.timer(), prior);
  assert.equal(h.timer().delay, 15 * 60000);
  assert.deepEqual(h.requests, [1]);
  assert.match(status.textContent, /auto-translate-finished/);
  h.change("autoTranslate", false);
  assert.equal(status.textContent, "");
  assert.equal(h.timers.size, 0);
});
