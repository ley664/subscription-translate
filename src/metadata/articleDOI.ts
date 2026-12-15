function urlDOI(url: string): string | null {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    return Zotero.Utilities.cleanDOI(decodeURI(new (Zotero.getMainWindow().URL)(url).pathname));
  } catch {
    return null;
  }
}

function pageDOI(doc: Document | null): string | null {
  if (!doc) return null;
  for (const meta of Array.from(doc.querySelectorAll("head meta[content]")) as Element[]) {
    const key = meta.getAttribute("name") || meta.getAttribute("property") || "";
    if (!/^(citation_doi|dc[.:]identifier(?:[.:]doi)?|dc[.:]source[.:]doi|prism[.:]doi|doi)$/i.test(key)) continue;
    const doi = Zotero.Utilities.cleanDOI(meta.getAttribute("content") || "");
    if (doi) return doi;
  }
  return urlDOI(doc.querySelector('head link[rel="canonical"]')?.getAttribute("href") || "");
}

interface Work {
  DOI: string;
  title?: string[];
  resource?: { primary?: { URL?: string } };
}

async function lookupPublisherURL(url: string, title: string) {
  if (!title.trim()) return null;
  const response = await Zotero.HTTP.request("GET",
    "https://api.crossref.org/works?rows=5&query.title=" + encodeURIComponent(title),
    { responseType: "json", timeout: 10000 });
  const URL = Zotero.getMainWindow().URL;
  const source = new URL(url);
  const normalize = (text: string) => text.replace(/<[^>]+>/g, "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const matches = new Set<string>();
  for (const work of (response.response?.message?.items || []) as Work[]) {
    const link = work.resource?.primary?.URL;
    if (!link || !work.title?.some(t => normalize(t) === normalize(title))) continue;
    let publisher: URL;
    try { publisher = new URL(link); } catch { continue; }
    const path = publisher.pathname.replace(/\/+$/, "");
    const sourcePath = source.pathname.replace(/\/+$/, "");
    if (publisher.hostname !== source.hostname || !path || !sourcePath) continue;
    if (sourcePath !== path && !sourcePath.endsWith(path) && !path.endsWith(sourcePath)) continue;
    const doi = Zotero.Utilities.cleanDOI(work.DOI);
    if (doi) matches.add(doi);
  }
  return matches.size === 1 ? [...matches][0] : null;
}

export async function completeArticleDOI(item: Zotero.Item, active: () => boolean): Promise<string | null> {
  const original = String(item.getField("DOI") || "");
  if (original) return Zotero.Utilities.cleanDOI(original);
  const url = String(item.getField("url") || "");
  if (!/^https?:\/\//i.test(url)) return null;
  const title = String(item.getField("title") || "");
  let doi = urlDOI(url);
  if (!doi) {
    try {
      const response = await Zotero.HTTP.request("GET", url, { responseType: "document", timeout: 8000 });
      doi = pageDOI(response.response) || urlDOI(response.responseURL);
    } catch (error) {
      Zotero.debug(String(error));
    }
    if (!doi && active()) doi = await lookupPublisherURL(url, title);
  }
  if (!active()) return null;
  const current = Zotero.Items.get(item.id);
  if (!current?.isFeedItem || current.deleted || current.getField("url") !== url || current.getField("title") !== title) return null;
  const existing = String(current.getField("DOI") || "");
  if (existing) return Zotero.Utilities.cleanDOI(existing);
  if (doi && Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID("DOI"), current.itemTypeID)) {
    current.setField("DOI", doi);
    await current.saveTx();
  }
  return doi;
}
