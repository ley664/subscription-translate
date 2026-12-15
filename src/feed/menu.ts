import { notify } from "../utils/notify";
import { pending, translateArticle } from "./translateArticle";
import { config } from "../../package.json";

const menuLabel = "订阅翻译";

function selectedArticles(items?: Zotero.Item[]) {
  return items?.every(item => item.isFeedItem && item.isRegularItem()) ? items : [];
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
        let translated = 0, found = 0, written = 0;
        try {
          for (const item of items) {
            try {
              const result = await translateArticle(item);
              if (result.translated) translated++;
              found += result.found;
              written += result.written;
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
