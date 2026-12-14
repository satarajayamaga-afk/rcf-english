/* Builds one detail page per published premium collection, the same way
   tools/book-pages/gen.js does for books.
   Writes _src/pages/premium-pages.json. Run from the repo root:
       node tools/premium-pages/gen.js

   Why a page each rather than everything on the shelf: nineteen full
   descriptions and a hundred and fourteen sample thumbnails on one page is
   a wall to scroll past. The shelf card carries the cover, the tags, the
   price and the Buy button; the description and the sample pages live
   here, behind "Read about this collection". The card links to
   premium-resources/<id>/ and this file is what puts a page there, so
   publishing a collection without re-running this leaves a dead link that
   the build's own link checker reports. */
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const SRC = path.join(ROOT, "data", "premium-products.json");
const OUT = path.join(ROOT, "_src", "pages", "premium-pages.json");

const readJson = p => JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));

function fit(s, limit) {
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:-]$/, "").trim();
}

/* The build uses metaTitle verbatim, so the 60-character limit is enforced
   here. Nineteen collections share long, near-identical names, so the most
   specific form that fits wins and a collision falls back to the full
   title rather than to a vaguer one. */
function metaTitle(title, taken) {
  const SUFFIX = " | RCF English";
  const LIMIT = 60;
  const candidates = [];
  if ((title + SUFFIX).length <= LIMIT) candidates.push(title + SUFFIX);
  if (title.length <= LIMIT) candidates.push(title);
  candidates.push(fit(title, LIMIT));
  for (const c of candidates) {
    if (c.length <= LIMIT && c.length > 10 && !taken.has(c)) { taken.add(c); return c; }
  }
  let base = fit(title, LIMIT), n = 2;
  while (taken.has(base) && n < 20) { base = fit(title, LIMIT - 4) + " (" + n + ")"; n++; }
  taken.add(base);
  return base;
}

/* 120-160 characters, whole sentences only: a description cut mid-clause
   reads as broken in a search result. */
function metaDescription(desc, title) {
  const flat = desc.replace(/\s+/g, " ").trim();
  const sentences = flat.match(/[^.]+\./g) || [flat];
  let out = "";
  for (const s of sentences) {
    if ((out + s).length > 158) break;
    out += s;
  }
  out = out.trim();
  if (out.length < 70) out = (flat.slice(0, 155).trim() + ".").replace(/\.\.$/, ".");
  if (out.length < 50) out = `${title} from RCF English. ${out}`.trim();
  return out;
}

/* One long paragraph is as hard to read on a page as it was on a card. */
function paragraphs(desc) {
  const flat = desc.replace(/\s+/g, " ").trim();
  const sentences = flat.match(/[^.]+\./g);
  if (!sentences || sentences.length < 3) return [flat];
  const matched = sentences.join("");
  const tail = flat.slice(matched.length).trim();
  if (tail) sentences.push(" " + tail);
  const out = [];
  let buf = "";
  for (const s of sentences) {
    buf += s;
    if (buf.length > 300) { out.push(buf.trim()); buf = ""; }
  }
  if (buf.trim()) {
    if (buf.trim().length < 90 && out.length) out[out.length - 1] += " " + buf.trim();
    else out.push(buf.trim());
  }
  return out;
}

const data = readJson(SRC);
const products = data.products.filter(p => p.published !== false);
if (!products.length) throw new Error("no published premium products");

const seen = new Set();
const takenTitles = new Set();
const pages = [];
const warnings = [];

for (const p of products) {
  if (!p.id) throw new Error(`product ${p.code} has no id`);
  if (seen.has(p.id)) throw new Error(`duplicate product id: ${p.id}`);
  seen.add(p.id);
  if (!p.description) { warnings.push(`${p.code} has no description`); continue; }

  /* Which shelf this collection sits on. A product may belong to both
     audiences, and then both are offered. */
  const cats = Array.isArray(p.category) ? p.category : [p.category].filter(Boolean);
  const shelves = [];
  if (cats.includes("teacher")) shelves.push({ title: "English Teacher Resources", url: "premium-resources/teachers/", text: ["Every paid collection for teachers: worksheets, reading comprehension, lesson plans and classroom resources."] });
  if (cats.includes("student")) shelves.push({ title: "Student Resources", url: "premium-resources/student/", text: ["Every paid collection for learners and their parents, grouped by grade and skill."] });
  if (!shelves.length) shelves.push({ title: "Premium Resources", url: "premium-resources/", text: ["All paid resource collections from RCF English."] });

  const blocks = [
    /* The card carries the cover, the price, the Buy button and - because
       this IS the collection's own page - its sample pages. The page never
       restates them, so the two can never disagree. */
    { type: "premium-products", ids: [p.id], heading: "The collection" },
    /* The prose block reads "text", not "body". */
    { type: "prose", heading: "What is in it", text: paragraphs(p.description) }
  ];

  /* The nearest grades, not the first three in the file: a teacher looking
     at Grade 11 is far more likely to want 10 and 12 than 6, 7 and 8. The
     grade is read off the id, which ends in it. */
  const gradeOf = id => { const m = String(id).match(/(\d+)$/); return m ? +m[1] : 0; };
  const here = gradeOf(p.id);
  const siblings = products
    .filter(o => o.id !== p.id && o.resourceType === p.resourceType && o.skill === p.skill)
    .sort((a, b) => Math.abs(gradeOf(a.id) - here) - Math.abs(gradeOf(b.id) - here))
    .slice(0, 3)
    .map(o => o.id)
    .sort((a, b) => gradeOf(a) - gradeOf(b));
  if (siblings.length) {
    blocks.push({
      type: "premium-products",
      ids: siblings,
      heading: "Other grades",
      intro: ["The same collection, built for a different grade."]
    });
  }

  const payBlock = {
    type: "payment-instructions",
    purpose: "publication",
    heading: "How to buy this collection",
    eyebrow: "Bank transfer",
    intro: [`Open the panel below when you are ready to buy. Quote the product code ${p.code} so we know which collection you have paid for.`]
  };
  if (p.whatsappInternational && p.whatsappDisplay) {
    payBlock.whatsappInternational = p.whatsappInternational;
    payBlock.whatsappDisplay = p.whatsappDisplay;
  }
  blocks.push(payBlock);

  blocks.push({ type: "cards", heading: "Keep looking", columns: "2", items: shelves });

  /* Not .toLowerCase(): the audience strings carry proper nouns and
     abbreviations that folding the case would mangle. */
  const heroBits = [
    p.audience ? `For ${p.audience}.` : "",
    p.quantity ? `${p.quantity[0].toUpperCase()}${p.quantity.slice(1)}.` : "",
    p.price || ""
  ].filter(Boolean);

  pages.push({
    slug: `premium-resources/${p.id}`,
    title: p.title,
    metaTitle: metaTitle(p.title, takenTitles),
    description: metaDescription(p.description, p.title),
    tags: [p.grade, p.skill, p.resourceType, "Premium Resources"].filter(Boolean),
    hero: {
      text: heroBits.join(" "),
      buttons: [{ label: "All premium resources", url: "premium-resources/", style: "btn--ghost-light" }]
    },
    blocks
  });
}

fs.writeFileSync(OUT, "﻿" + JSON.stringify({ pages }, null, 2).replace(/\n/g, "\r\n") + "\r\n", "utf8");
console.log(`pages written: ${pages.length}`);
const long = pages.filter(p => p.metaTitle.length > 60);
console.log(`meta titles over 60: ${long.length}`);
console.log(`duplicate meta titles: ${pages.length - new Set(pages.map(p => p.metaTitle)).size}`);
console.log(`duplicate descriptions: ${pages.length - new Set(pages.map(p => p.description)).size}`);
const dlen = pages.map(p => p.description.length);
console.log(`description length: ${Math.min(...dlen)} to ${Math.max(...dlen)}`);
warnings.forEach(w => console.log(`WARNING: ${w}`));
