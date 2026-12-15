import { config } from "../../package.json";
import { getString } from "../utils/locale";
import { getPref, setPref } from "../utils/prefs";
import { target } from "./outputColumns";
import { pending, translateArticle } from "./translateArticle";

const observers: symbol[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let nextCheck: Date | undefined;
let running = false;
let cancelled = false;
let lastResult = "";

function intervalMinutes() {
  const value = Number(getPref("autoTranslateMinutes"));
  return Number.isInteger(value) && value >= 1 && value <= 10080 ? value : 30;
}

function enabled() {
  return observers.length > 0 && getPref("autoTranslate") === true;
}

function renderStatus() {
  const win = addon.data.prefs.window;
  if (!win || win.closed) return;
  const status = win.document.getElementById(config.addonRef + "-autoTranslateStatus");
  if (!status) return;
  const next = nextCheck ? getString("auto-translate-next", {
    args: { time: nextCheck.toLocaleString() },
  }) : "";
  status.textContent = enabled() ? [lastResult, next].filter(Boolean).join(" ") : "";
}

function schedule() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  nextCheck = undefined;
  if (!enabled()) {
    cancelled = true;
    lastResult = "";
  } else if (!running) {
    const delay = intervalMinutes() * 60_000;
    nextCheck = new Date(Date.now() + delay);
    timer = setTimeout(runAutoTranslate, delay);
  }
  renderStatus();
}

export function startAutoTranslate() {
  if (observers.length) return;
  for (const key of ["autoTranslate", "autoTranslateMinutes"]) {
    observers.push(Zotero.Prefs.registerObserver(`${config.prefsPrefix}.${key}`, schedule, true));
  }
  schedule();
}

export function stopAutoTranslate() {
  for (const id of observers.splice(0)) Zotero.Prefs.unregisterObserver(id);
  schedule();
}

export function bindAutoTranslate(doc: Document) {
  const input = doc.getElementById(config.addonRef + "-autoTranslateMinutes") as HTMLInputElement;
  input.value = String(intervalMinutes());
  input.addEventListener("change", () => {
    if (input.validity.valid) setPref("autoTranslateMinutes", input.valueAsNumber);
    input.value = String(intervalMinutes());
  });
  renderStatus();
}

async function runAutoTranslate() {
  timer = undefined;
  nextCheck = undefined;
  if (running || !enabled()) return;
  running = true;
  cancelled = false;
  let count = 0, errors = 0;
  function progress() {
    lastResult = getString("auto-translate-running", { args: { count, errors } });
    renderStatus();
  }
  function failed(error: unknown) {
    errors++;
    Zotero.logError(error instanceof Error ? error : new Error(String(error)));
    progress();
  }
  try {
    progress();
    const field = target("title");
    const active = () => !cancelled && getPref("feedTitleColumn") === field;
    let checked = 0;
    for (const feed of Zotero.Libraries.getAll()) {
      if (!active()) return;
      if (feed.libraryType !== "feed") continue;
      try {
        await feed.waitForDataLoad("item");
        if (!active()) return;
        const items = await Zotero.Items.getAll(feed.libraryID, true, false);
        for (const item of items) {
          // Cached hits can otherwise keep the UI busy for an entire large feed.
          if (++checked % 100 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (!active()) return;
          if (!item.isFeedItem || item.deleted || !item.isRegularItem() || pending.has(item.id)) continue;
          pending.add(item.id);
          try {
            const result = await translateArticle(item, { field, active });
            if (result.translated) count++;
            errors += result.errors;
            if (result.translated || result.errors) progress();
          } catch (error) {
            failed(error);
          } finally {
            pending.delete(item.id);
          }
        }
      } catch (error) {
        failed(error);
      }
    }
  } catch (error) {
    failed(error);
  } finally {
    running = false;
    lastResult = cancelled ? "" : getString("auto-translate-finished", {
      args: { time: new Date().toLocaleString(), count, errors },
    });
    schedule();
  }
}
