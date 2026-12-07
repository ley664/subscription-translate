type KeywordSource = "pubmed" | "openalex";
type Attempt = {
  source: KeywordSource;
  status: "found" | "empty" | "unavailable";
  httpStatus?: number;
};

interface KeywordResult {
  doi: string;
  status: "found" | "empty" | "unavailable";
  keywords: string[];
  kind: "record-keywords" | "inferred-topics" | null;
  source: KeywordSource | null;
  attempts: Attempt[];
}

function normalizeDoi(input: string): string {
  let doi = String(input ?? "").trim();
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(doi)) {
    doi = decodeURIComponent(new URL(doi).pathname.slice(1));
  }
  doi = doi.replace(/^doi:\s*/i, "").trim().toLowerCase();
  if (!/^10\.\d{4,9}\/\S+$/u.test(doi) || /[\u0000-\u001f\u007f]/u.test(doi)) {
    throw new TypeError("Expected a DOI or doi.org URL");
  }
  return doi;
}

function uniqueTerms(values: string[]): string[] {
  const terms = new Map<string, string>();
  for (const value of values) {
    const term = value.trim().replace(/\s+/g, " ");
    if (term && !terms.has(term.toLowerCase())) terms.set(term.toLowerCase(), term);
  }
  return [...terms.values()];
}

// Space requests across all lookups to respect anonymous E-utilities limits.
let nextPubMedRequest = 0;
async function requestPubMed(path: string, responseType: "json" | "document") {
  const now = Date.now();
  const start = Math.max(now, nextPubMedRequest);
  nextPubMedRequest = start + 400;
  if (start > now) await Zotero.Promise.delay(start - now);
  return Zotero.HTTP.request("GET",
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/" + path,
    { timeout: 8000, responseType });
}

async function pubmedKeywords(doi: string): Promise<string[]> {
  const search = await requestPubMed(
    "esearch.fcgi?db=pubmed&retmode=json&term=" + encodeURIComponent(doi + "[doi]"), "json");
  const ids = search.response?.esearchresult?.idlist;
  if (!Array.isArray(ids) || !ids.every(id => /^\d+$/.test(id))) {
    throw new Error("Unexpected PubMed search response");
  }
  if (!ids.length) return [];
  const record = await requestPubMed(
    "efetch.fcgi?db=pubmed&id=" + ids.join(",") + "&retmode=xml", "document");
  const xml: Document | null = record.response;
  if (xml?.documentElement?.localName !== "PubmedArticleSet" || xml.querySelector("ERROR")) {
    throw new Error("Unexpected PubMed record response");
  }
  for (const article of Array.from(xml.getElementsByTagName("PubmedArticle")) as Element[]) {
    const identifiers = article.querySelectorAll('PubmedData > ArticleIdList > ArticleId[IdType="doi"]');
    if (![...identifiers].some(id => id?.textContent?.trim().toLowerCase() === doi)) continue;
    return uniqueTerms([...article.querySelectorAll("MedlineCitation > KeywordList > Keyword")]
      .map(node => node?.textContent || ""));
  }
  return [];
}

async function openalexKeywords(doi: string): Promise<string[]> {
  const path = doi.split("/").map(encodeURIComponent).join("/");
  const response = await Zotero.HTTP.request("GET",
    "https://api.openalex.org/works/https://doi.org/" + path + "?select=doi,keywords",
    { timeout: 8000, responseType: "json", successCodes: [200, 404] });
  if (response.status === 404) return [];
  const work = response.response;
  if (normalizeDoi(work?.doi) !== doi || !Array.isArray(work.keywords)) {
    throw new Error("Unexpected OpenAlex work response");
  }
  return uniqueTerms(work.keywords.map((entry: { display_name: string }) => entry.display_name));
}

export async function getKeywordsByDOI(input: string): Promise<KeywordResult> {
  const doi = normalizeDoi(input);
  const attempts: Attempt[] = [];
  for (const source of ["pubmed", "openalex"] as const) {
    try {
      const keywords = await (source === "pubmed" ? pubmedKeywords(doi) : openalexKeywords(doi));
      attempts.push({ source, status: keywords.length ? "found" : "empty" });
      if (keywords.length) {
        return { doi, status: "found", keywords, source, attempts,
          kind: source === "pubmed" ? "record-keywords" : "inferred-topics" };
      }
    } catch (error) {
      const httpStatus = (error as { status?: number } | null)?.status;
      attempts.push({ source, status: "unavailable", ...(httpStatus ? { httpStatus } : {}) });
    }
  }
  const status = attempts.some(attempt => attempt.status === "unavailable") ? "unavailable" : "empty";
  return { doi, status, keywords: [], source: null, kind: null, attempts };
}

