import { target, writeKeywords } from "./outputColumns";


export async function addKeywordTags(item: Zotero.Item, doi: string, active: () => boolean) {
  const field = target("keywords");
  const url = item.getField("url");
  const result = await addon.api.getKeywordsByDOI(doi);
  if (!active() || target("keywords") !== field) return { found: 0, written: 0 };
  if (result.status === "unavailable") throw new Error("关键词服务暂时不可用，请稍后重试。");
  if (!result.keywords.length) return { found: 0, written: 0 };

  const found = result.keywords.length;
  try {
    const current = Zotero.Items.get(item.id);
    if (!current?.isFeedItem || current.deleted || current.getField("url") !== url
      || (current.getField("DOI") && Zotero.Utilities.cleanDOI(String(current.getField("DOI")))?.toLowerCase() !== doi.toLowerCase())) {
      throw new Error("订阅条目已更新，请重试。");
    }
    const written = writeKeywords(current, result.keywords, field);
    if (written) await current.saveTx();
    return { found, written };
  } catch (error) {
    return { found, written: 0, error: String(error) };
  }
}
