/* Build the RCF Journal pages from data/journal.json.
   Writes _src/pages/journal.json: the index, one page per section, and one
   page per article. Run this, then build.cmd. */
const fs = require("fs");
const ROOT = "C:/Users/Rohana/Desktop/RCF-English/";

const read = (p) => JSON.parse(fs.readFileSync(ROOT + p, "utf8").replace(/^\uFEFF/, ""));
const j = read("data/journal.json");
const sections = j.sections;
const all = (j.articles || []).filter((a) => a.published !== false);

/* Newest first, and a piece with no date cannot be placed in time, so it is
   refused rather than quietly dated today. */
const warnings = [];
for (const a of all) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a.date || ""))) warnings.push(`${a.id}: no valid date, so it is left out`);
  if (!sections.some((s) => s.key === a.section)) warnings.push(`${a.id}: section "${a.section}" is not one of the four`);
}
const live = all.filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || "")) && sections.some((s) => s.key === a.section));
live.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));

const longDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  return `${d} ${months[m - 1]} ${y}`;
};
const words = (a) => (a.body || []).reduce((n, part) => {
  const bits = [].concat(part.text || [], part.bullets || [], part.quote || []);
  return n + bits.join(" ").split(/\s+/).filter(Boolean).length;
}, 0);
const minutes = (n) => Math.max(1, Math.round(n / 200));

/* An article's body, turned into the blocks the site already knows. */
const bodyBlocks = (a) => {
  const out = [];
  for (const part of a.body || []) {
    if (part.quote) { out.push({ type: "quote", text: part.quote, source: part.source || "" }); continue; }
    const b = { type: "prose" };
    if (part.heading) { b.heading = part.heading; b.level = "h2"; }
    if (part.text) b.text = [].concat(part.text);
    if (part.bullets) b.bullets = [].concat(part.bullets);
    out.push(b);
  }
  return out;
};

const pages = [];

/* ---- the index ---- */
const indexBlocks = [];
if (live.length) {
  indexBlocks.push({
    type: "cards",
    heading: "Latest",
    level: "h2",
    columns: "2",
    items: live.slice(0, 4).map((a) => ({
      title: a.title,
      url: `journal/${a.id}/`,
      more: "Read this",
      text: [a.standfirst || "", `*${longDate(a.date)} · ${minutes(words(a))} min read*`].filter(Boolean),
    })),
  });
  for (const s of sections) {
    const mine = live.filter((a) => a.section === s.key);
    if (!mine.length) continue;
    indexBlocks.push({
      type: "cards",
      heading: s.title,
      level: "h2",
      columns: "2",
      variant: s.key === "examinations" || s.key === "trends" ? "tint" : undefined,
      intro: [s.blurb],
      items: mine.map((a) => ({
        title: a.title,
        url: `journal/${a.id}/`,
        more: "Read this",
        text: [a.standfirst || "", `*${longDate(a.date)}*`].filter(Boolean),
      })),
    });
  }
} else {
  indexBlocks.push({
    type: "callout",
    style: "note",
    title: "The first piece is being written",
    text: [
      "This is where writing on English teaching and on education more widely will appear: one piece a month, dated and signed.",
      "Until then, the [articles for teachers](teacher-resources/elt-articles/) collect practical pieces from *English Teaching Forum*, with the whole of each article attached, and the [updates page](updates/) carries what is new on this site.",
    ],
  });
}
indexBlocks.push({
  type: "prose",
  heading: "About the Journal",
  level: "h2",
  text: [
    "The rest of this site is reference material: it is meant to be found again, and it does not change much. The Journal is the part that is written at a particular moment and signed by the person who wrote it.",
    "It is not an academic journal. There are no volume numbers and nothing here is peer-reviewed. It is a section of a website where a teacher writes about teaching, examinations, and what is changing in education.",
    "Where an article summarises somebody else's published work, it belongs in the [articles for teachers](teacher-resources/elt-articles/) instead, where the author and the journal are credited and the original is attached.",
  ],
});
indexBlocks.push({ type: "share", heading: "Share the Journal" });

pages.push({
  slug: "journal",
  title: "RCF Journal",
  metaTitle: "RCF Journal | Writing on English Teaching and Education",
  description: "Writing on English language teaching and on education more widely: classroom practice, examinations and policy, and education in Sri Lanka.",
  keywords: "English language teaching articles, ELT writing, education in Sri Lanka, English teaching method, examination policy",
  kicker: "Articles and comment",
  kind: "page",
  schema: "WebPage",
  hero: { text: "Writing on English language teaching and on education more widely. One piece a month, dated and signed." },
  blocks: indexBlocks,
});

/* ---- one page per article ---- */
for (const a of live) {
  const n = words(a);
  const blocks = [];
  blocks.push({
    type: "prose",
    text: [`*By ${a.author}. Published ${longDate(a.date)}.${a.updated ? ` Revised ${longDate(a.updated)}.` : ""} About ${minutes(n)} minutes to read.*`],
  });
  blocks.push(...bodyBlocks(a));
  blocks.push({ type: "share", heading: "Share this article" });
  const others = (a.related || []).map((id) => live.find((x) => x.id === id)).filter(Boolean);
  const fallback = live.filter((x) => x.id !== a.id && x.section === a.section).slice(0, 3);
  const pointTo = (others.length ? others : fallback).slice(0, 3);
  if (pointTo.length) {
    blocks.push({
      type: "cards",
      heading: "Also in the Journal",
      level: "h2",
      columns: "3",
      items: pointTo.map((x) => ({ title: x.title, url: `journal/${x.id}/`, more: "Read this", text: [x.standfirst || ""] })),
    });
  }

  const sec = sections.find((s) => s.key === a.section);
  pages.push({
    slug: `journal/${a.id}`,
    title: a.title,
    metaTitle: `${a.title} | RCF Journal`.length <= 60 ? `${a.title} | RCF Journal` : a.title,
    description: (a.standfirst || a.title).slice(0, 165),
    keywords: (a.tags || []).join(", "),
    kicker: "RCF Journal",
    kind: "page",
    schema: "Article",
    author: a.author,
    datePublished: a.date,
    ...(a.updated ? { dateModified: a.updated } : {}),
    breadcrumbs: [{ label: "RCF Journal", url: "journal/" }],
    backTo: { label: "RCF Journal", url: "journal/" },
    hero: { text: a.standfirst || "" },
    blocks,
  });
  if (n && n < 700) warnings.push(`${a.id}: only about ${n} words, against a floor of 700 - a page this thin will not rank, and AdSense policy is against advertising on it`);
}

const out = { _generated: "Written by tools/journal-pages/gen.js from data/journal.json. Do not edit by hand.", pages };
fs.writeFileSync(ROOT + "_src/pages/journal.json", "\uFEFF" + JSON.stringify(out, null, 2).replace(/\n/g, "\r\n") + "\r\n", "utf8");

console.log(`articles: ${all.length} (${live.length} placed)`);
console.log(`pages written: ${pages.length}`);
for (const w of warnings) console.log("WARNING: " + w);
