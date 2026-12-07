import { notify } from "../utils/notify";
import { target, writeTitle } from "./outputColumns";
import { completeArticleDOI } from "../metadata/articleDOI";
import { addKeywordTags } from "./keywordTags";
import { config } from "../../package.json";
import { getPref } from "../utils/prefs";

const menuLabel = "订阅翻译";

const pending = new Set<number>();

function selectedArticles(items?: Zotero.Item[]) {
  return items?.every(item => item.isFeedItem && item.isRegularItem()) ? items : [];
}

async function translateTitle(item: Zotero.Item) {
  const title = String(item.getField("title") || "").trim();
  if (!title) return false;
  const field = target("title");
  const task = await addon.api.translate(title, {
    pluginID: config.addonID,
    service: getPref("translateSource") as string,
    itemID: item.id,
  });
  const translated = task.result?.replace(/\s+/g, " ").trim();
  if (task.status !== "success" || !translated) throw new Error("翻译服务未返回译文，请检查服务设置。");

  // A feed may refresh while the request is in progress.
  const current = Zotero.Items.get(item.id);
  if (!current?.isFeedItem || current.deleted || String(current.getField("title")).trim() !== title) {
    throw new Error("订阅条目已更新或删除，请重新选择文章。");
  }
  await writeTitle(current, translated, field);
  return true;
}

export function registerFeedMenu() {
  Zotero.MenuManager.registerMenu({
    menuID: config.addonRef + "-feed-title",
    pluginID: config.addonID,
    target: "main/library/item",
    menus: [{
      menuType: "menuitem",
      icon: `chrome://${config.addonRef}/content/icons/feed-menu.png`,
      onShowing(_event, context) {
        const items = selectedArticles(context.items);
        context.menuElem.setAttribute("label", menuLabel);
        context.setVisible(items.length > 0);
        context.setEnabled(items.length > 0 && items.every(item => !pending.has(item.id)));
      },
      async onCommand(_event, context) {
        const items = selectedArticles(context.items);
        if (!items.length || items.some(item => pending.has(item.id))) return;
        for (const item of items) pending.add(item.id);
        const fetchKeywords = Boolean(getPref("fetchKeywordTags"));
        let translated = 0, found = 0, written = 0;
        try {
          for (const item of items) {
            let doi: string | null = null;
            try {
              doi = await completeArticleDOI(item);
            } catch (error) {
              Zotero.logError(error instanceof Error ? error : new Error(String(error)));
            }
            if (fetchKeywords && doi) {
              try {
                const counts = await addKeywordTags(item, doi);
                found += counts.found;
                written += counts.written;
                if (counts.error) Zotero.logError(new Error(counts.error));
              } catch (error) {
                Zotero.logError(error instanceof Error ? error : new Error(String(error)));
              }
            }
            try {
              if (await translateTitle(item)) translated++;
            } catch (error) {
              Zotero.logError(error instanceof Error ? error : new Error(String(error)));
            }
          }
        } finally {
          for (const item of items) pending.delete(item.id);
        }
        notify(`已翻译 ${translated} 篇；抓取 ${found} 个关键词，写入 ${written} 个。`);
      },
    }],
  });
}
