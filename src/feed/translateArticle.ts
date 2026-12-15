import { config } from "../../package.json";
import { completeArticleDOI } from "../metadata/articleDOI";
import { getPref } from "../utils/prefs";
import { addKeywordTags } from "./keywordTags";
import { cachedTitle, needsTitle, target, writeTitle } from "./outputColumns";

// The menu reserves its whole selection. Background work reserves one item at a time.
export const pending = new Set<number>();

type AutomaticRun = { field: ReturnType<typeof target>; active: () => boolean };

// Both entry points use the same pipeline. Only the timer skips translated articles.
export async function translateArticle(item: Zotero.Item, automatic?: AutomaticRun) {
  const result = { translated: false, found: 0, written: 0, errors: 0 };
  function failed(error: unknown) {
    result.errors++;
    Zotero.logError(error instanceof Error ? error : new Error(String(error)));
  }

  const title = String(item.getField("title") || "").trim();
  if (automatic && (!title || !needsTitle(item, automatic.field))) return result;
  const active = () => {
    if (!automatic) return true;
    if (!automatic.active()) return false;
    const current = Zotero.Items.get(item.id);
    return !!current?.isFeedItem && !current.deleted && current.key === item.key &&
      String(current.getField("title") || "").trim() === title && needsTitle(current, automatic.field);
  };

  let doi: string | null = null;
  try {
    doi = await completeArticleDOI(item, active);
  } catch (error) {
    failed(error);
  }
  const keywordsEnabled = () => getPref("fetchKeywordTags") === true && active();
  if (doi && keywordsEnabled()) {
    try {
      const counts = await addKeywordTags(item, doi, keywordsEnabled);
      result.found = counts.found;
      result.written = counts.written;
      if (counts.error) failed(new Error(counts.error));
    } catch (error) {
      failed(error);
    }
  }
  // Missing DOI or a keyword lookup failure must not block the title.
  try {
    if (active()) result.translated = await translateTitle(item, automatic);
  } catch (error) {
    failed(error);
  }
  return result;
}

async function translateTitle(item: Zotero.Item, automatic?: AutomaticRun) {
  const title = String(item.getField("title") || "").trim();
  if (!title) return false;
  const field = automatic?.field ?? target("title");
  const service = getPref("translateSource");
  const source = Zotero.Utilities.Internal.md5(JSON.stringify([
    title, service, getPref("sourceLanguage"), getPref("targetLanguage"),
  ]));
  let translated = automatic && cachedTitle(item, field, source);
  if (!translated) {
    const task = await addon.api.translate(title, { pluginID: config.addonID, service, itemID: item.id });
    if (automatic && !automatic.active()) return false;
    translated = task.result?.replace(/\s+/g, " ").trim();
    if (task.status !== "success" || !translated) throw new Error("翻译服务未返回译文，请检查服务设置。");
  }

  // A feed may refresh or be edited while the request is in progress.
  const current = Zotero.Items.get(item.id);
  if (!current?.isFeedItem || current.deleted || current.key !== item.key ||
      String(current.getField("title")).trim() !== title) {
    throw new Error("订阅条目已更新或删除，请重新选择文章。");
  }
  if (automatic && !needsTitle(current, field)) return false;
  await writeTitle(current, translated, field, source);
  return true;
}
