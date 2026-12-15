import { getPref, setPref } from "../utils/prefs";

type Output = "abstractNote" | "shortTitle" | "extra" | "tags" | "styleTags" | "styleRemark" | "citationKey";
type Purpose = "title" | "keywords";

interface ColumnChoice {
  value: string;
  label: string;
  group: string;
  readOnly?: boolean;
}

function choices(purpose: Purpose): ColumnChoice[] {
  const fields = purpose === "title" ? ["abstractNote", "shortTitle", "extra"] : ["tags", "extra"];
  if (purpose === "keywords" && Zotero.ItemFields.getID("citationKey")) fields.push("citationKey");
  const options: ColumnChoice[] = fields.filter(value => value === "tags" || Zotero.ItemFields.getID(value)).map(value => ({
    group: "Zotero 条目",
    value, label: value === "tags" ? "条目标签（写入条目）" : Zotero.ItemFields.getLocalizedString(value),
  }));
  const registry = Zotero.ItemTreeManager as typeof Zotero.ItemTreeManager & {
    getCustomColumns?(): { dataKey: string; label: string; pluginID: string }[];
  };
  for (const col of registry?.getCustomColumns?.() ?? []) {
    const value = col.dataKey === "zoterostyle-textTags" ? "styleTags"
      : col.dataKey === "zoterostyle-remark" ? "styleRemark" : col.dataKey;
    const readOnly = value === col.dataKey;
    const label = col.dataKey === "zoterostyle-tags" ? "彩色标签标记" : (col.label || col.dataKey);
    options.push({ value, readOnly, group: col.pluginID, label });
  }
  return options;
}

function prefKey(purpose: Purpose) {
  return purpose === "title" ? "feedTitleColumn" : "feedKeywordColumn";
}

export function target(purpose: Purpose): Output {
  const value = getPref(prefKey(purpose)) as Output;
  if (!choices(purpose).some(option => option.value === value && !option.readOnly)) throw new Error("所选输出列不可用，请在设置中重新选择。");
  return value;
}

export function bindOutputColumns(doc: Document, prefix: string) {
  const names = new Map<string, string>();
  const fills: (() => void)[] = [];
  async function refresh() {
    fills.forEach(fill => fill());
    try {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const addons: { id: string; name: string }[] = await AddonManager.getAddonsByTypes(["extension"]);
      names.clear();
      for (const addon of addons) {
        const short = addon.id.split("@")[0];
        if (short && addons.filter(a => a.id.split("@")[0] === short).length === 1) names.set(short, addon.name);
      }
      for (const addon of addons) names.set(addon.id, addon.name);
      fills.forEach(fill => fill());
    } catch (error) {
      Zotero.debug(String(error));
    }
  }
  for (const purpose of ["title", "keywords"] as const) {
    const select = doc.getElementById(prefix + "-" + prefKey(purpose)) as HTMLSelectElement;
    let previous = "";
    const fill = () => {
      const selected = String(getPref(prefKey(purpose)));
      const options = choices(purpose);
      const signature = JSON.stringify([options, selected, options.map(field => names.get(field.group))]);
      if (signature === previous) return;
      previous = signature;
      select.replaceChildren();
      const groups = new Map<string, HTMLOptGroupElement>();
      for (const field of options) {
        let group = groups.get(field.group);
        if (!group) {
          group = doc.createElementNS("http://www.w3.org/1999/xhtml", "optgroup") as HTMLOptGroupElement;
          group.label = names.get(field.group) || field.group;
          groups.set(field.group, group);
          select.appendChild(group);
        }
        const opt = doc.createElementNS("http://www.w3.org/1999/xhtml", "option") as HTMLOptionElement;
        opt.value = field.value;
        opt.textContent = field.label;
        opt.disabled = !!field.readOnly;
        group.appendChild(opt);
      }
      select.value = selected;
    };
    fills.push(fill);
    select.addEventListener("pointerdown", fill);
    select.addEventListener("focus", fill);
    select.addEventListener("change", () => setPref(prefKey(purpose), select.value));
  }
  void refresh();
  doc.getElementById("zotero-prefpane-" + prefix)?.addEventListener("showing", refresh);
}

const legacyTitlePrefix = "【标题译文】";
const keywordPrefix = "【订阅关键词】";

function historyKey(item: Zotero.Item, field: Output) {
  return `lastFeedTitle.${item.libraryID}.${item.key}.${field}`;
}

function matchesTitle(text: string, previous: unknown) {
  return text.startsWith(legacyTitlePrefix) || (!!previous && text === previous);
}

// A feed refresh can replace local fields with the publisher's metadata.
export function cachedTitle(item: Zotero.Item, field: Output, source: string) {
  const key = historyKey(item, field);
  if (getPref(key + ".source") !== source) return;
  const stored = getPref(key);
  if (typeof stored !== "string" || !stored) return;
  if (field !== "styleTags") return stored;
  const prefix = stylePrefix();
  return stored.startsWith(prefix) ? stored.slice(prefix.length) : undefined;
}

// A feed's original abstract, metadata and keyword tags are not title translations.
export function needsTitle(item: Zotero.Item, field: Output) {
  const previous = getPref(historyKey(item, field));
  if (field === "styleTags") {
    const legacy = stylePrefix() + legacyTitlePrefix;
    return !item.getTags().some(t => t.tag === previous || t.tag.startsWith(legacy));
  }
  const name = field === "styleRemark" ? "extra" : field;
  if (!Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(name), item.itemTypeID)) return false;
  const text = String(item.getField(name) || "");
  // Older versions did not keep a history for this single-value field.
  if (field === "shortTitle") return !text.trim();
  if (field === "abstractNote") return !matchesTitle(text.split(/\r?\n/, 1)[0], previous);
  const lines = text.split(/\r?\n/);
  const values = field === "styleRemark"
    ? (lines.find(s => s.startsWith("remark:"))?.slice(7).trim() || "").split(" ｜ ")
    : lines;
  return !values.some(value => matchesTitle(value, previous));
}

function stylePrefix() {
  return String(Zotero.Prefs.get("extensions.zotero.zoterostyle.textTagsColumn.prefix", true) ?? "#");
}

function writeRemark(item: Zotero.Item, marker: string, value: string) {
  const line = String(item.getField("extra") || "").split(/\r?\n/).find(s => s.startsWith("remark:"));
  const parts = (line?.slice(7).trim() || "").split(" ｜ ").filter(Boolean);
  const index = parts.findIndex(part => part.startsWith(marker));
  if (index < 0) parts.push(marker + value);
  else parts[index] = marker + value;
  return writeLine(item, "remark:", " " + parts.join(" ｜ "));
}

export async function writeTitle(item: Zotero.Item, value: string, field: Output, source: string) {
  // Remember what this plugin wrote so later translations can replace it without a visible marker.
  const key = historyKey(item, field);
  const previous = getPref(key);
  let changed: boolean;
  let stored = value;
  if (field === "styleTags") {
    const prefix = stylePrefix();
    stored = prefix + value;
    const obsolete = item.getTags().filter(t => t.type === 1 && t.tag !== stored &&
      (t.tag === previous || t.tag.startsWith(prefix + legacyTitlePrefix)));
    for (const old of obsolete) item.removeTag(old.tag);
    changed = (!item.getTags().some(t => t.tag === stored) && item.addTag(stored, 1)) || obsolete.length > 0;
  } else if (field === "styleRemark") {
    const line = String(item.getField("extra") || "").split(/\r?\n/).find(s => s.startsWith("remark:"));
    const parts = (line?.slice(7).trim() || "").split(" ｜ ").filter(Boolean);
    const index = parts.findIndex(part => matchesTitle(part, previous));
    if (index >= 0) parts[index] = value;
    else if (!parts.includes(value)) parts.push(value);
    changed = writeLine(item, "remark:", " " + parts.join(" ｜ "));
  } else if (field === "shortTitle") {
    changed = setField(item, field, value);
  } else if (field === "extra") {
    const lines = String(item.getField(field) || "").split(/\r?\n/);
    const index = lines.findIndex(line => matchesTitle(line, previous));
    if (index >= 0) lines[index] = value;
    else if (!lines.includes(value)) {
      if (!lines[lines.length - 1]) lines.pop();
      lines.push(value);
    }
    changed = setField(item, field, lines.join("\n"));
  } else {
    const before = String(item.getField("abstractNote") || "");
    const first = before.split(/\r?\n/, 1)[0];
    const original = matchesTitle(first, previous) || first === value
      ? before.slice(first.length).replace(/^\r?\n(?:\r?\n)?/, "") : before;
    changed = setField(item, "abstractNote", value + (original ? "\n\n" + original : ""));
  }
  if (changed) await item.saveTx();
  if (stored !== previous) setPref(key, stored);
  if (getPref(key + ".source") !== source) setPref(key + ".source", source);
}

function setField(item: Zotero.Item, field: string, value: string) {
  if (!Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(field), item.itemTypeID)) {
    throw new Error("当前条目类型不支持所选列：" + field);
  }
  if (String(item.getField(field) || "") === value) return false;
  item.setField(field, value);
  return true;
}

function writeLine(item: Zotero.Item, prefix: string, value: string) {
  const lines = String(item.getField("extra") || "").split(/\r?\n/);
  const index = lines.findIndex(line => line.startsWith(prefix));
  if (index >= 0) lines[index] = prefix + value;
  else if (lines.length === 1 && !lines[0]) lines[0] = prefix + value;
  else lines.push(prefix + value);
  return setField(item, "extra", lines.join("\n"));
}

export function writeKeywords(item: Zotero.Item, terms: string[], field: Output) {
  if (field === "styleRemark") return writeRemark(item, keywordPrefix, terms.join("; ")) ? terms.length : 0;
  if (field === "citationKey" || field === "extra") {
    const value = terms.join("; ");
    if (field === "citationKey") {
      const existing = String(item.getField(field) || "");
      if (existing && existing !== value) throw new Error("引用关键词列已有引用键，已保留原值。");
      return setField(item, field, value) ? terms.length : 0;
    }
    return writeLine(item, keywordPrefix, value) ? terms.length : 0;
  }
  const prefix = field === "styleTags"
    ? stylePrefix() : "";
  const normalize = (s: string) => s.trim().normalize("NFC").toLowerCase();
  const existing = new Set(item.getTags().map(({ tag }) => normalize(tag)));
  let added = 0;
  for (const term of terms) {
    const tag = prefix + term;
    const key = normalize(tag);
    if (!existing.has(key) && item.addTag(tag, 1)) {
      existing.add(key);
      added++;
    }
  }
  return added;
}
