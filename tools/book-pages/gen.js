/* Builds one detail page per published book, the way a retailer's shelf
   links each cover to its own product page.
   Writes _src/pages/book-pages.json. Run from the repo root:
       node tools/book-pages/gen.js
   The shelf card links to rcf-publications/<id>/, and this file is what
   puts a page there. Publish a book without re-running this and the
   build's own link checker will report the dead link, so the two cannot
   drift apart silently. */
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const SRC = path.join(ROOT, "data", "publications.json");
const OUT = path.join(ROOT, "_src", "pages", "book-pages.json");

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

/* A <title> is used verbatim by the build, so it is cut here, not there.
   Cut at the colon first - "The Prince and the Pauper: A Complete Study
   Guide" keeps the part a reader searches for - and only fall back to a
   word-boundary cut when there is no colon to use. */
function fit(s, limit) {
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:-]$/, "").trim();
}

/* A <title> is used verbatim by the build, so it is cut here, not there.
   Cut at the colon first - "The Prince and the Pauper: A Complete Study
   Guide" keeps the part a reader searches for - but back off to the full
   title when the short form would collide with another book. Two pages
   titled "A/L English Literature" help nobody, least of all a reader
   choosing between them in a search result. */
const stripParen = s => s.replace(/\s*\([^)]*\)\s*$/, "").trim();

/* Two editions of one book differ only in the bracket at the end -
   "(English Medium)" against "(Sinhala Medium)". Dropping the bracket to
   shorten the title made them collide, and whichever was generated second
   fell back to a vaguer form, so one page said which edition it was and
   the other did not. Where a title without its bracket is shared, the
   bracket IS the distinguishing part and has to be kept. */
let sharedStems = new Set();
function noteSharedStems(titles) {
  const seen = new Map();
  for (const t of titles) {
    const s = stripParen(t);
    if (s !== t) seen.set(s, (seen.get(s) || 0) + 1);
  }
  sharedStems = new Set([...seen].filter(([, n]) => n > 1).map(([s]) => s));
}

function metaTitle(title, taken) {
  const SUFFIX = " | RCF Publications";
  const LIMIT = 60;
  /* Two books can share everything before the colon - 'Grade 6 English,
     New Syllabus' names both the First Term workbook and its lesson plan
     book. Taking the short form first and then dropping the suffix to break
     the tie left the second page titled almost exactly like the first and
     with no brand on it. So try the MOST specific form that fits before any
     shorter one, and prefer a longer, self-explaining title over a vague one
     that happens to carry the suffix. */
  const noParen = stripParen(title);
  const short = title.includes(":") ? title.split(":")[0].trim() : title;
  const paren = (title.match(/\(([^)]*)\)\s*$/) || [])[1];
  const bases = sharedStems.has(noParen)
    ? [...new Set([title, paren ? `${short} (${paren})` : short, short])]
    : [...new Set([noParen, short, title])];
  const candidates = [];
  for (const b of bases) {
    if ((b + SUFFIX).length <= LIMIT) candidates.push(b + SUFFIX);
    if (b.length <= LIMIT) candidates.push(b);
  }
  candidates.push(fit(title, LIMIT));
  for (const c of candidates) {
    if (c.length <= LIMIT && c.length > 10 && !taken.has(c)) { taken.add(c); return c; }
  }
  let base = fit(title, LIMIT), n = 2;
  while (taken.has(base) && n < 20) { base = fit(title, LIMIT - 4) + " (" + n + ")"; n++; }
  taken.add(base);
  return base;
}

/* Meta descriptions want 120-160 characters. Whole sentences only: a
   description chopped mid-clause reads as broken in a search result. */
function metaDescription(desc, title) {
  const sentences = desc.replace(/\s+/g, " ").match(/[^.]+\./g) || [desc];
  let out = "";
  for (const s of sentences) {
    if ((out + s).length > 158) break;
    out += s;
  }
  out = out.trim();
  if (out.length < 70) out = (desc.replace(/\s+/g, " ").slice(0, 155).trim() + ".").replace(/\.\.$/, ".");
  if (out.length < 50) out = `${title}, published by RCF Publications. ${out}`.trim();
  return out;
}

function paragraphs(desc) {
  /* The descriptions are one long paragraph. Break them for reading: a
     900-character block on a page of its own is as hard to read as it
     was on the card. */
  /* Keep the tail. Eleven descriptions end without a full stop, and
     matching only sentences threw that last fragment away without a word,
     so the book page quietly showed less than the data held. */
  const flat = desc.replace(/\s+/g, " ").trim();
  const sentences = flat.match(/[^.]+\./g);
  if (!sentences || sentences.length < 4) return [flat];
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
const books = data.books.filter(b => b.published === true);
if (!books.length) throw new Error("no published books");

const seen = new Set();
const takenTitles = new Set();
noteSharedStems(books.map(b => b.title));
const pages = [];
const warnings = [];

for (const b of books) {
  if (!b.id) throw new Error(`book ${b.code} has no id`);
  if (seen.has(b.id)) throw new Error(`duplicate book id: ${b.id}`);
  seen.add(b.id);
  if (!b.description) { warnings.push(`${b.code} has no description`); continue; }

  /* Every other title in the category, not a sample: a reader on one study
     guide should see all the others. */
  const sameCategory = books
    .filter(o => o.id !== b.id && o.category === b.category)
    .map(o => o.id);
  /* A book alone in its category would show nothing, so its record may name
     its nearest companions in "related". */
  const companions = (b.related || []).filter(id => id !== b.id && books.some(o => o.id === id));
  const siblings = sameCategory.length ? sameCategory : companions;

  /* A series listing stands for one ebook per grade, not a single book, so
     its page says "series" wherever a book page says "book". */
  const isSeries = b.kind === "series";
  const noun = isSeries ? "series" : "book";

  const blocks = [
    /* The card itself carries the cover, the price and the Buy button, so
       the page never restates them and they can never disagree. */
    { type: "publications-catalogue", bookIds: [b.id], heading: isSeries ? "The series" : "The book" },
    /* The prose block reads "text", not "body". Written as "body" it built
       without a warning and left every book page showing an "About this
       book" heading with nothing under it. */
    { type: "prose", heading: `About this ${noun}`, text: paragraphs(b.description) }
  ];

  if (siblings.length) {
    blocks.push({
      type: "relatedBooks",
      books: siblings,
      heading: sameCategory.length ? "Others in this category" : "Related books",
      text: [sameCategory.length ? `More ${b.category.toLowerCase()} from RCF Publications.` : "More from RCF Publications for the same readers."]
    });
  }

  /* A book ordered on its own WhatsApp number must send its receipt to
     that same number. Pointing the panel at the house number would have a
     buyer order on one line and pay to another. */
  const payBlock = { type: "payment-instructions", purpose: "publication", heading: isSeries ? "How to buy from this series" : "How to buy this book",
                eyebrow: "Bank transfer",
                intro: [isSeries
                  ? `Open the panel below when you are ready to buy. Quote the product code ${b.code} and the grade or grades you want, so we know which books you have paid for.`
                  : `Open the panel below when you are ready to buy. Quote the product code ${b.code} so we know which book you have paid for.`] };
  if (b.whatsappInternational && b.whatsappDisplay) {
    payBlock.whatsappInternational = b.whatsappInternational;
    payBlock.whatsappDisplay = b.whatsappDisplay;
  }
  blocks.push(payBlock);

  blocks.push({ type: "cards", heading: "Keep looking", columns: "2", items: [
    { title: "All RCF Publications", url: "rcf-publications/", text: ["Every published title: school support books, study guides, grammar, spoken English and teacher lesson plan books."] },
    { title: "Free lesson plans and resources", url: "teacher-resources/", text: ["Free material for teachers, including five complete lessons from each Teacher's Lesson Plan Book."] }
  ] });

  /* Not .toLowerCase(): the audience strings carry proper nouns and
     abbreviations - "G.C.E. Advanced Level", "A/L English Literature",
     "Grade 6 English" - and folding the case turned them into "g.c.e.
     advanced level" on every book page. A capital after "For" reads
     perfectly well; a mangled abbreviation does not. */
  const heroBits = [b.audience ? `For ${b.audience}.` : "", b.pages ? `${b.pages} pages.` : "", b.price || ""].filter(Boolean);

  pages.push({
    slug: `rcf-publications/${b.id}`,
    title: b.title,
    metaTitle: metaTitle(b.title, takenTitles),
    description: metaDescription(b.description, b.title),
    ...(b.ogImage ? { ogImage: b.ogImage, ogImageAlt: b.ogImageAlt } : {}),
    tags: [b.category, "RCF Publications", b.author].filter(Boolean),
    hero: { text: heroBits.join(" "), buttons: [
      { label: "All publications", url: "rcf-publications/", style: "btn--ghost-light" }
    ] },
    blocks
  });
}

/* Checks that would otherwise only show up as a bad page. */
const longTitles = pages.filter(p => p.metaTitle.length > 60);
const badDesc = pages.filter(p => p.description.length < 70 || p.description.length > 165);
const dupTitle = new Map();
for (const p of pages) dupTitle.set(p.metaTitle, (dupTitle.get(p.metaTitle) || 0) + 1);
const dupes = [...dupTitle.entries()].filter(([, n]) => n > 1);

const out = {
  _readme: [
    "GENERATED FILE - do not edit by hand.",
    "Written by tools/book-pages/gen.js from data/publications.json.",
    "One detail page for every published book, at rcf-publications/<id>/.",
    "Add or change a book in data/publications.json, then re-run:",
    "    node tools/book-pages/gen.js",
    "and build. The cover and title on the shelf link to these pages."
  ],
  pages
};
fs.writeFileSync(OUT, "﻿" + JSON.stringify(out, null, 2).replace(/\n/g, "\r\n") + "\r\n", "utf8");

console.log(`pages written: ${pages.length}`);
console.log(`metaTitles over 60 chars: ${longTitles.length}`);
longTitles.forEach(p => console.log(`   ${p.metaTitle.length}  ${p.metaTitle}`));
console.log(`meta descriptions outside 70-165: ${badDesc.length}`);
badDesc.forEach(p => console.log(`   ${p.description.length}  ${p.slug}`));
console.log(`duplicate titles: ${dupes.length}`);
dupes.forEach(([t, n]) => console.log(`   x${n}  ${t}`));
warnings.forEach(w => console.log(`WARNING: ${w}`));
