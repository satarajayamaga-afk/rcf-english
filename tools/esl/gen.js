// Builds the international ESL section under global-english/esl/ from the
// lesson files in tools/esl/lessons/. Every page follows STANDARD.md.
// Usage: node tools/esl/gen.js
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const BASE = "global-english/esl";
const load = (dir) => fs.existsSync(path.join(__dirname, dir))
  ? fs.readdirSync(path.join(__dirname, dir)).filter((f) => f.endsWith(".js")).map((f) => require(path.join(__dirname, dir, f)))
  : [];
const LESSONS = load("lessons");
// The CEFR grammar plans, parsed from Markdown rather than written as modules.
// They are grouped into units (Present Tenses, Past Tenses, ...) with one plan
// per level, so each unit gets its own hub under lesson-plans/.
const GRAMMAR = fs.existsSync(path.join(__dirname, "grammar/index.js")) ? require("./grammar") : [];
const { withThe, sentenceCase, padTo, PLAN_TAILS } = require("./text");
const COLLECTIONS = load("collections");
const GUIDES = load("guides");
// A worksheet may stand on its own, with no lesson plan behind it.
const EXTRA_WORKSHEETS = load("worksheets");
const REVIEWED = "22 September 2026";

const GE = { label: "Global English", url: "global-english/" };
const ESL = { label: "ESL Teaching Resources", url: BASE + "/" };
const LP = { label: "Lesson plans", url: BASE + "/lesson-plans/" };
const WS = { label: "Worksheets", url: BASE + "/worksheets/" };
const AD = { type: "adslot", placement: "between" };
const iso = (min) => `PT${min}M`;
const P = (obj, key, fallback) => (obj[key] === undefined ? fallback : obj[key]);
// The sections of the worksheets index, in the order they appear.
const SKILLS = [
  ["grammar", "Grammar worksheets", "One structure each, practised from controlled tasks to free writing. Most have a full lesson plan behind them."],
  ["vocabulary", "Vocabulary worksheets", "Words in context, not lists: word families, collocation and working a meaning out from the text around it."],
  ["reading", "Reading worksheets", "An original text with graded comprehension tasks, including the questions examinations actually ask."],
  ["writing", "Writing worksheets", "A model to study, the phrases that carry the text type, and a writing task with a checklist to mark against."]
];
const numberWord = (n) => ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] || String(n);

// ---------------------------------------------------------------- the SEO
// Google shows about 60 characters of a title and about 155 of a
// description, and writes its own when ours do not fit. These two rules are
// worth more than any keyword list, so the generator refuses a page that
// breaks them.
const TITLE_MAX = 60;
const DESC_MIN = 140;
const DESC_MAX = 160;

// Picks the first title that fits, so a page keeps the fullest version of
// its title that Google will actually show.
const fitTitle = (...candidates) => {
  const ok = candidates.find((t) => t && t.length <= TITLE_MAX);
  return ok || candidates[candidates.length - 1];
};
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

// With --audit, every problem is listed at once instead of the run stopping
// at the first one: node tools/esl/gen.js --audit
const AUDIT = process.argv.includes("--audit");
const seoProblems = [];
function checkSeo(page) {
  const t = page.metaTitle || page.title;
  const d = page.description || "";
  const fail = (msg) => { if (AUDIT) seoProblems.push(msg); else throw new Error(msg); };
  if (t.length > TITLE_MAX) fail(`${page.slug}: title is ${t.length} characters, over ${TITLE_MAX}.\n  "${t}"`);
  if (d.length < DESC_MIN || d.length > DESC_MAX) fail(`${page.slug}: description is ${d.length} characters, not ${DESC_MIN}-${DESC_MAX}.\n  "${d}"`);
  return page;
}

// The last line of every page: who wrote it and when it was last checked.
const byline = (what) => ({
  type: "callout", style: "note", title: "About this " + what,
  text: [`Written by RCF English to the [RCF English international standard](${BASE}/our-standards/): levelled by the CEFR, original throughout, and suitable for classrooms in any country. Last reviewed ${REVIEWED}.`]
});

// Checked before anything is written - a page is only built if it has every
// part the standard requires.
function checkLesson(L) {
  const need = ["slug", "topic", "cefr", "learners", "minutes", "skills", "focus", "materials", "prep", "framework", "intro", "aims", "stages", "support", "stretch", "adaptations", "check", "homework"];
  need.forEach((k) => { if (!L[k]) throw new Error(`${L.slug}: lesson is missing "${k}" (STANDARD.md, section 2)`); });
  // A lesson supplies its language analysis either as the fixed set of parts
  // or, where the framework analyses the language under its own headings, as
  // ready-made blocks in the plan's own order.
  if (!L.analysis && !L.analysisBlocks) throw new Error(`${L.slug}: lesson is missing "analysis" (STANDARD.md, section 2)`);
  const minutes = L.stages.reduce((a, s) => a + parseInt(s.time, 10), 0);
  if (minutes !== L.minutes) throw new Error(`${L.slug}: the stages add up to ${minutes} minutes, not ${L.minutes}`);
  L.stages.forEach((s) => { if (!s.aim || !s.pattern) throw new Error(`${L.slug}: stage "${s.name}" needs an aim and an interaction pattern`); });
  // PPP and guided discovery put controlled practice before freer practice.
  // The ESA boomerang and a task cycle deliberately do not: learners attempt
  // the task with the language they have, study what they turned out to need,
  // then try again. A lesson built that way sets freerFirst and names the
  // framework that requires it. See STANDARD.md, section 2.
  if (!L.freerFirst) {
    const firstFree = L.stages.findIndex((s) => s.style === "production");
    const lastControlled = L.stages.map((s) => s.style).lastIndexOf("practice");
    if (firstFree !== -1 && lastControlled > firstFree) throw new Error(`${L.slug}: controlled practice must come before freer practice, unless the lesson sets freerFirst for a framework that inverts them`);
  }
}
function checkWorksheet(W) {
  ["slug", "topic", "cefr", "minutes", "intro", "tasks", "answers", "notes"].forEach((k) => { if (!W[k]) throw new Error(`${W.slug}: worksheet is missing "${k}" (STANDARD.md, section 3)`); });
  if (W.tasks.length < 3 || W.tasks.length > 5) throw new Error(`${W.slug}: a worksheet has three to five tasks`);
}

// Every page links to three to five related pages, which is how a reader
// and a crawler both find the rest of the section. Siblings are chosen by
// what a teacher looking at this page would want next: the same skill
// first, then the same level.
const allSheets = () => [...LESSONS.filter((m) => m.worksheet), ...EXTRA_WORKSHEETS.filter((m) => m.worksheet)].map((m) => m.worksheet);
function siblingSheets(W, n = 2) {
  const others = allSheets().filter((o) => o.slug !== W.slug);
  const score = (o) => ((o.skill || "grammar") === (W.skill || "grammar") ? 2 : 0) + (o.cefr === W.cefr ? 1 : 0);
  return others.sort((a, b) => score(b) - score(a) || a.topic.localeCompare(b.topic)).slice(0, n);
}
function siblingCollections(C, n = 2) {
  const others = COLLECTIONS.map((m) => m.collection).filter((o) => o.slug !== C.slug);
  return others.slice(0, n);
}
function siblingGuides(G, n = 2) {
  return GUIDES.map((m) => m.guide).filter((o) => o.slug !== G.slug).slice(0, n);
}
// The hub for a grammar unit: one topic, A1 to C1.
const unitCrumb = (L) => ({ label: L.unit, url: `${BASE}/lesson-plans/${L.unitSlug}/` });
// The same grammar point at the other levels, which is what a teacher who has
// found one of these plans most often wants next.
function siblingLevels(L, n = 3) {
  return GRAMMAR
    .map((m) => m.lesson)
    .filter((o) => o.unit === L.unit && o.slug !== L.slug)
    .sort((a, b) => a.cefr.localeCompare(b.cefr))
    .slice(0, n);
}

// ------------------------------------------------ cross-links to the section
// A lesson plan is one page of a larger section, so it points at the parts of
// Global English that help with the same lesson: the guide to its own grammar
// point, the guide to planning itself, and the activity collections that suit
// its level and the way its stages are run.
//
// Relevance is read from the plan, not from the topic word: a plan whose
// stages are a mingle gets the speaking collections, a plan with a game gets
// the games. A reader who follows one link that does not help stops following
// links, so four is the ceiling and no link is added just to fill the list.
function crossLinks(L) {
  const cols = COLLECTIONS.map((m) => m.collection);
  const guides = GUIDES.map((m) => m.guide);
  const col = (slug) => cols.find((c) => c.slug === slug);
  const gui = (slug) => guides.find((g) => g.slug === slug);
  const stageText = (L.stages || [])
    .map((s) => `${s.name} ${s.pattern} ${s.aim} ${s.steps.join(" ")}`).join(" ").toLowerCase();
  const beginner = L.cefr === "A1" || L.cefr === "A2";
  const skills = (L.skills || "").toLowerCase();
  const out = [];
  const add = (item, text) => {
    if (item && out.length < 4 && !out.some((o) => o.url.endsWith(`${item.path}/`))) {
      out.push({ title: item.title, url: `${BASE}/${item.path}/`, text: [text] });
    }
  };

  // The guide to this plan's own grammar point, where one exists.
  if (/reported speech/i.test(`${L.unit} ${L.topic}`)) {
    add(gui("how-to-teach-reported-speech"), "The thinking behind this plan: what to teach first, and why backshift is a choice rather than a law.");
  }
  // How the plan is built, for a teacher adapting it or writing their own.
  add(gui("how-to-make-an-esl-lesson-plan"), `How a plan like this is put together, including the ${L.fwShort || L.framework} shape it uses.`);
  // Speaking help, when the lesson leans on talk.
  if (/mingle|role.?play|interview|survey|discussion|debate/.test(stageText)) {
    add(gui("how-to-teach-english-speaking"), "Getting a quiet class talking, and what to do about the pair that finishes early.");
  }
  if (/role.?play|in role|act out/.test(stageText)) {
    add(col("role-plays"), "Fifteen role-plays with cards to cut up, if you want a longer production stage.");
  }
  if (beginner) {
    add(col("speaking-activities-beginners"), "Twenty speaking activities that work with very little language, for the practice stages.");
  } else if (/teenager/i.test(L.learners || "")) {
    add(col("speaking-activities-teenagers"), "Twenty speaking activities that teenagers will actually do.");
  }
  if (/game|team|compete|points|race/.test(stageText)) {
    add(col("classroom-games"), "Eighteen games that each teach something, for the practice stage or the last five minutes.");
  }
  if (!beginner) {
    add(col("conversation-questions"), "Twelve sets of questions by topic, for a freer stage or a lesson that finishes early.");
  }
  if (/listen/.test(skills) || /listen/.test(stageText)) {
    add(col("listening-activities"), "Fifteen listening activities that need no recording and no equipment.");
  }
  return out;
}

// ------------------------------------------------------------ lesson plan
function lessonPage(mod) {
  const L = mod.lesson;
  checkLesson(L);
  const A = L.analysis;
  const title = `${L.topic} ESL Lesson Plan (${L.cefr}, ${L.minutes} Minutes)`;
  return {
    slug: `${BASE}/lesson-plans/${L.slug}`,
    title,
    metaTitle: P(L, "metaTitle", fitTitle(
      `Free ${L.topic} ESL Lesson Plan (${L.cefr}, ${L.minutes} Min)`,
      `${L.topic} ESL Lesson Plan (${L.cefr}, ${L.minutes} Minutes)`,
      `${L.topic} ESL Lesson Plan (${L.cefr})`
    )),
    description: P(L, "description", `Free ${L.minutes}-minute ${L.topic.toLowerCase()} lesson plan for ${L.cefr} ESL classes: aims, language analysis, timed stages, large-class notes and a printable worksheet.`),
    keywords: P(L, "keywords", `${L.topic.toLowerCase()} lesson plan, ${L.topic.toLowerCase()} ESL lesson, ${P(L, "teachPhrase", `teaching the ${L.topic.toLowerCase()}`)}, ${L.cefr} ESL lesson plan, free ESL lesson plans, EFL lesson plan`),
    kicker: `ESL Lesson Plan · CEFR ${L.cefr}`,
    kind: "teacher-resource",
    schema: "LearningResource",
    educationalLevel: `CEFR ${L.cefr}`,
    cefr: L.cefr,
    timeRequired: iso(L.minutes),
    teaches: P(L, "teaches", `The ${L.topic.toLowerCase()} (English grammar)`),
    audienceRole: "teacher",
    resourceType: "Lesson plan",
    tags: [`CEFR ${L.cefr}`, `${L.minutes} minutes`, L.learners, "Grammar", ...(L.unit ? [L.unit] : []), L.topic],
    // A plan that belongs to a grammar unit sits under that unit's hub, so a
    // teacher can walk A1 to C1 on one topic without going back to the top.
    breadcrumbs: L.unit ? [GE, ESL, LP, unitCrumb(L)] : [GE, ESL, LP],
    backTo: L.unit ? unitCrumb(L) : LP,
    hero: { text: L.intro[0] },
    blocks: [
      { type: "prose", heading: "About this lesson", level: "h2", text: L.intro.slice(1) },
      {
        type: "terms", heading: "At a glance", level: "h2",
        items: [
          ["Level", L.cefrNote || `CEFR ${L.cefr}`], ["Learners", L.learners],
          ["Length", `${L.minutes} minutes. ${L.shortRoute || ""}`.trim()], ["Skills", L.skills],
          ["Language focus", L.focus], ["Framework", L.framework],
          ["Materials", L.materials], ["Preparation", L.prep]
        ].map(([term, definition]) => ({ term, definition }))
      },
      // The plan's own document: previewed here, and downloaded as a PDF that
      // prints with the author's formatting or as a Word file to edit. The web
      // version below it is for reading, searching and Google; the document is
      // what most teachers will actually take away, so it sits above the plan
      // rather than at the foot of the page. We link it; we host no copy.
      ...(L.docId && L.driveUrl ? [{
        type: "docPreview", heading: "Download this lesson plan", level: "h2",
        docId: L.docId,
        title: `${L.topic} ESL lesson plan (${L.cefr})`,
        credit: `Google Docs · ${L.minutes} minutes · ${L.framework}`,
        note: "The PDF prints as it stands. The Word file and **Make a copy** are for adapting it: your copy is yours to change, and the original stays as it is."
      }] : []),
      {
        type: "prose", heading: "Aims", level: "h2",
        text: [`**Main aim.** ${L.aims.main}`, ...(L.aims.outcome ? [`**Learning outcome.** ${L.aims.outcome}`] : [])],
        bullets: L.aims.subsidiary.map((s) => `**Subsidiary aim.** ${s}`)
      },
      AD,
      // A lesson built round one text shows it here. A lesson whose texts are
      // its handouts shows them at the end instead.
      ...(L.text ? [{
        type: "callout", style: "tip", title: `The text: "${L.text.title}"`,
        text: [L.text.body, `**Gist question:** ${L.text.gist}`, `**Detail questions:** ${L.text.detail.map((q, i) => `(${i + 1}) ${q}`).join(" ")}`]
      }] : []),
      { type: "prose", heading: "Language analysis", level: "h2", text: ["What to know before the lesson: the meaning, form and pronunciation of the target language, and the problems learners usually have with it."] },
      ...(L.analysisBlocks || [
        { type: "prose", heading: "Meaning", level: "h3", text: A.meaning },
        { type: "table", heading: "Concept-checking questions", level: "h3", columns: ["Ask", "Answer"], rows: A.ccqs },
        { type: "table", heading: "Form", level: "h3", columns: ["Sentence type", "Pattern", "Example"], rows: A.form },
        { type: "prose", heading: "Spelling", level: "h3", text: [A.spelling] },
        { type: "prose", heading: "Pronunciation", level: "h3", bullets: A.pronunciation },
        { type: "table", heading: "Anticipated problems and solutions", level: "h3", columns: ["Problem", "Solution"], rows: A.problems }
      ]),
      {
        type: "plan", level: "h2",
        eyebrow: `CEFR ${L.cefr} · ${L.minutes} minutes · ${L.learners}`,
        heading: `Procedure: ${L.topic}, step by step`,
        stages: L.stages.map((s) => ({
          style: s.style, name: s.name, time: `${s.time} · ${s.pattern}`,
          text: [`**Aim:** ${s.aim}`, ...s.steps]
        })),
        homework: L.homework,
        caption: `${L.framework}. Stage times add up to ${L.minutes} minutes.`
      },
      { type: "terms", heading: "Differentiation", level: "h2", items: [{ term: "Support", definition: L.support }, { term: "Stretch", definition: L.stretch }] },
      { type: "table", heading: "Adapting the lesson", level: "h2", columns: ["For", "What to change"], rows: L.adaptations },
      { type: "prose", heading: "Checking learning", level: "h2", text: [L.check] },
      ...(L.reflection ? [{ type: "prose", heading: "Teacher's reflection", level: "h2", text: [L.reflection] }] : []),
      // The photocopiable pages: reading texts, practice exercises, cards to
      // cut up and the answer key, so the whole lesson prints from one page.
      ...(L.handoutBlocks || []),
      ...(L.handoutBlocks ? [{ type: "print", label: "Print this lesson and its handouts", note: "Prints without the site's menus or advertisements." }] : []),
      // The same buttons again at the foot of the plan, grouped exactly as
      // they are at the top but without a second viewer: one framed preview a
      // page is enough, and the frame is the only heavy part of the block. A
      // teacher who has read the whole plan should not have to scroll back up
      // to take the file away.
      ...(L.docId && L.driveUrl ? [{
        type: "docPreview", heading: "Download this plan", level: "h2", frame: false,
        docId: L.docId,
        title: `${L.topic} ESL lesson plan (${L.cefr})`,
        credit: `Google Docs · ${L.minutes} minutes`,
        note: "The same document as the one at the top of the page."
      }] : []),
      ...(L.worksheetSlug ? [{
        type: "related", heading: "The worksheet for this lesson", level: "h2",
        items: [{ title: `${L.topic} Worksheet (${L.cefr})`, url: `${BASE}/worksheets/${L.worksheetSlug}/`, text: ["Five graded tasks with an answer key and teacher's notes. Printable."] }]
      }] : []),
      // The rest of the section, where it bears on this lesson.
      ...(crossLinks(L).length ? [{
        type: "related", heading: "Elsewhere in Global English", level: "h2",
        intro: ["Pages that help with this lesson in particular, rather than everything we have."],
        items: crossLinks(L)
      }] : []),
      AD,
      byline("lesson plan"),
      { type: "share", heading: "Share this lesson plan", level: "h2", text: `Free ${L.topic.toLowerCase()} ESL lesson plan (${L.cefr}, ${L.minutes} minutes) with a worksheet.`, hashtags: ["ESL", "EFL", "TEFL", "ESLTeachers", "EnglishTeachers"] },
      {
        type: "related", heading: L.unit ? `More ${L.unit.toLowerCase()} plans` : "More", level: "h2",
        items: [
          ...siblingLevels(L).map((o) => ({ title: `${o.topic} (${o.cefr})`, url: `${BASE}/lesson-plans/${o.slug}/`, text: [`${o.fwShort}, ${o.minutes} minutes. The same unit at ${o.cefr}.`] })),
          ...(L.unit ? [{ title: `All ${L.unit.toLowerCase()} plans`, url: unitCrumb(L).url, text: ["Every level on this topic, A1 to C1."] }] : []),
          { title: "All ESL lesson plans", url: LP.url, text: ["Every plan, by level."] },
          { title: "ESL worksheets", url: WS.url, text: ["Printable worksheets with answer keys."] }
        ]
      }
    ]
  };
}

// --------------------------------------------------------------- worksheet
function worksheetPage(mod) {
  const W = mod.worksheet;
  checkWorksheet(W);
  const L = mod.lesson;
  const taskBlocks = W.tasks.map((t) => {
    const [first, ...rest] = t.items;
    const hasExample = /^\*\*0\*\*/.test(first);
    const items = hasExample ? rest : t.items;
    return {
      type: "prose", heading: t.title, level: "h2",
      text: [t.instruction, ...(hasExample ? [`Example: ${first.replace(/^\*\*0\*\*\s*/, "")}`] : [])],
      ...(t.answerLines === false ? { bullets: items } : { numbered: items })
    };
  });
  return {
    slug: `${BASE}/worksheets/${W.slug}`,
    title: `${W.topic} Worksheet (${W.cefr})`,
    metaTitle: P(W, "metaTitle", fitTitle(
      `Free ${titleCase(P(W, "searchTerm", W.topic))} Worksheet (${W.cefr}) with Answers`,
      `Free ${titleCase(P(W, "searchTerm", W.topic))} Worksheet (${W.cefr})`,
      `${titleCase(P(W, "searchTerm", W.topic))} Worksheet (${W.cefr})`
    )),
    description: P(W, "description", `Free printable ${P(W, "searchTerm", W.topic).toLowerCase()} worksheet for ${W.cefr} ESL learners: ${numberWord(W.tasks.length).toLowerCase()} graded tasks, from recognition to free writing, with answers and teacher's notes.`),
    keywords: P(W, "keywords", `${P(W, "searchTerm", W.topic).toLowerCase()} worksheet, ${P(W, "searchTerm", W.topic).toLowerCase()} exercises, ${P(W, "searchTerm", W.topic).toLowerCase()} worksheet with answers, printable ESL worksheet ${W.cefr}, ESL ${W.skill || "grammar"} worksheet`),
    kicker: `ESL Worksheet · CEFR ${W.cefr}`,
    kind: "teacher-resource",
    schema: "LearningResource",
    educationalLevel: `CEFR ${W.cefr}`,
    cefr: W.cefr,
    timeRequired: iso(W.minutes),
    teaches: P(W, "teaches", `The ${W.topic.toLowerCase()} (English ${W.skill || "grammar"})`),
    audienceRole: "teacher",
    resourceType: "Worksheet",
    tags: [`CEFR ${W.cefr}`, `About ${W.minutes} minutes`, "Printable", "Answer key", ...P(W, "tags", [W.topic])],
    breadcrumbs: [GE, ESL, WS],
    backTo: WS,
    hero: { text: W.intro[0] },
    blocks: [
      { type: "prose", heading: "About this worksheet", level: "h2", text: W.intro.slice(1) },
      { type: "print", label: "Print this worksheet", note: "Prints without the site's menus or advertisements." },
      { type: "callout", style: "note", title: `${W.topic} · Level ${W.cefr} · About ${W.minutes} minutes`, text: ["Name: ______________________________    Date: ______________"] },
      ...(W.text ? [{ type: "callout", style: "tip", title: W.text.title, text: Array.isArray(W.text.body) ? W.text.body : [W.text.body] }] : []),
      ...taskBlocks,
      AD,
      { type: "table", heading: "For the teacher: answer key", level: "h2", columns: ["Task", "Answers"], rows: W.answers },
      { type: "prose", heading: "Teacher's notes", level: "h2", bullets: W.notes },
      {
        type: "related", heading: L ? "The lesson plan, and more like this" : "More like this", level: "h2",
        items: [
          ...(L ? [{ title: `${L.topic} ESL Lesson Plan (${L.cefr}, ${L.minutes} Minutes)`, url: `${BASE}/lesson-plans/${SUPERSEDED[L.slug] || L.slug}/`, text: ["The full lesson this worksheet belongs to."] }] : []),
          ...siblingSheets(W).map((o) => ({ title: `${o.topic} Worksheet (${o.cefr})`, url: `${BASE}/worksheets/${o.slug}/`, text: [`${o.tasks.length} tasks with an answer key. ${o.skill ? titleCase(o.skill) : "Grammar"}, ${o.cefr}.`] })),
          { title: "All ESL worksheets", url: WS.url, text: ["Grammar, vocabulary, reading and writing, by CEFR level."] }
        ]
      },
      byline("worksheet"),
      { type: "share", heading: "Share this worksheet", level: "h2", text: `Free printable ${W.topic.toLowerCase()} worksheet (${W.cefr}) with answers.`, hashtags: P(W, "hashtags", ["ESL", "EFL", "ESLWorksheets", "EnglishTeachers"]) }
    ]
  };
}

// ------------------------------------------------------- activity collection
function checkCollection(C) {
  ["slug", "path", "title", "cefr", "intro", "running", "groups", "faq"].forEach((k) => { if (!C[k]) throw new Error(`${C.slug}: collection is missing "${k}" (STANDARD.md, section 3b)`); });
  const acts = C.groups.flatMap((g) => g.activities);
  const claimed = parseInt(C.title, 10);
  // The number in the title is a promise to the reader.
  if (claimed && claimed !== acts.length) throw new Error(`${C.slug}: the title says ${claimed} activities but the page has ${acts.length}`);
  acts.forEach((a) => {
    ["name", "time", "grouping", "prep", "language", "steps", "variation", "bigClass"].forEach((k) => {
      if (!a[k]) throw new Error(`${C.slug}: activity "${a.name || "?"}" is missing "${k}"`);
    });
    if (a.steps.length < 3) throw new Error(`${C.slug}: activity "${a.name}" needs at least three steps`);
  });
  const names = acts.map((a) => a.name.toLowerCase());
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`${C.slug}: "${twice}" appears twice`);
  // And not on another collection either: the same activity under two names,
  // or the same name on two pages, is the near-duplicate content the standard
  // forbids and Google penalises.
  names.forEach((n) => {
    const already = seenActivities.get(n);
    if (already && already !== C.slug) throw new Error(`${C.slug}: "${n}" is already on the ${already} page. Write a different activity or link to that page.`);
    seenActivities.set(n, C.slug);
  });
}
const seenActivities = new Map();

function collectionPage(mod) {
  const C = mod.collection;
  checkCollection(C);
  const acts = C.groups.flatMap((g) => g.activities);
  let n = 0;
  const groupBlocks = C.groups.flatMap((g, gi) => [
    { type: "prose", heading: g.label, level: "h2", text: [g.blurb] },
    ...g.activities.map((a) => ({
      type: "activity", level: "h3", n: String(++n),
      name: a.name, time: a.time, grouping: a.grouping, prep: a.prep,
      language: a.language, steps: a.steps, variation: a.variation, bigClass: a.bigClass
    })),
    ...(gi === 1 ? [AD] : [])
  ]);
  return {
    slug: `${BASE}/${C.path}`,
    title: C.title,
    metaTitle: P(C, "metaTitle", fitTitle(`${C.title} (${C.cefr})`, C.title)),
    description: P(C, "description", `${acts.length} ${P(C, "noun", "speaking activities")} for ${C.cefr} ESL classes: the language each one practises, numbered steps, a variation, and a note for classes of 40 or more.`),
    keywords: P(C, "keywords", "ESL speaking activities, speaking activities for beginners, EFL speaking games, English speaking activities for large classes, A1 A2 speaking practice"),
    kicker: `${P(C, "category", "ESL Speaking Activities")} · CEFR ${C.cefr}`,
    kind: "teacher-resource",
    schema: "LearningResource",
    educationalLevel: `CEFR ${C.cefr}`,
    cefr: C.cefr,
    timeRequired: iso(C.minutes),
    teaches: C.teaches,
    audienceRole: "teacher",
    resourceType: "Activity collection",
    tags: [`CEFR ${C.cefr}`, ...P(C, "tags", ["Speaking", "No materials needed"]), "Large classes", `${acts.length} activities`],
    breadcrumbs: [GE, ESL],
    backTo: ESL,
    hero: { text: C.intro[0] },
    blocks: [
      { type: "prose", heading: "About these activities", level: "h2", text: C.intro.slice(1) },
      { type: "prose", heading: C.running.heading, level: "h2", bullets: C.running.items },
      AD,
      ...groupBlocks,
      ...(C.closing ? [{ type: "prose", heading: "In short", level: "h2", text: C.closing }] : []),
      { type: "accordion", heading: "Questions teachers ask", level: "h2", faq: true, items: C.faq.map(([q, a]) => ({ title: q, text: [a] })) },
      { type: "print", label: "Print these activities", note: "Prints without the site's menus or advertisements." },
      byline("collection"),
      { type: "share", heading: "Share these activities", level: "h2", text: `${C.title}: free, with steps and notes for large classes.`, hashtags: P(C, "hashtags", ["ESL", "EFL", "TEFL", "SpeakingActivities", "EnglishTeachers"]) },
      {
        type: "related", heading: "More for your classroom", level: "h2",
        items: [
          ...siblingCollections(C).map((o) => ({ title: o.title, url: `${BASE}/${o.path}/`, text: [P(o, "cardText", "Steps, variations and notes for large classes.")] })),
          { title: "ESL lesson plans", url: LP.url, text: ["Complete, timed lessons with worksheets."] },
          { title: "ESL worksheets", url: WS.url, text: ["Printable, with answer keys."] }
        ]
      }
    ]
  };
}

// ---------------------------------------------------------- teaching guide
function checkGuide(G) {
  ["slug", "path", "title", "intro", "steps", "mistakes", "faq"].forEach((k) => { if (!G[k]) throw new Error(`${G.slug}: guide is missing "${k}"`); });
  G.steps.forEach((s) => { if (!s.name || !s.body || !s.body.length) throw new Error(`${G.slug}: step "${s.name || "?"}" needs a name and a body`); });
}

function guidePage(mod) {
  const G = mod.guide;
  checkGuide(G);
  return {
    slug: `${BASE}/${G.path}`,
    title: G.title,
    metaTitle: P(G, "metaTitle", fitTitle(`${G.title}: A Practical Guide`, G.title)),
    description: P(G, "description", `${G.intro[0]} A practical guide for English teachers, with the wording to use, the mistakes to avoid and a blank plan to copy.`),
    keywords: G.keywords || "how to make an ESL lesson plan, ESL lesson planning, lesson plan template ESL, how to plan an English lesson, aims for ESL lessons",
    kicker: "ESL Teaching Guide",
    kind: "teacher-resource",
    schema: "LearningResource",
    educationalLevel: G.cefr || "Any level",
    timeRequired: iso(G.minutes || 10),
    teaches: G.teaches,
    audienceRole: "teacher",
    resourceType: "Teaching guide",
    tags: G.tags || ["Lesson planning", "Teacher development", "For any level", "Large classes"],
    breadcrumbs: [GE, ESL],
    backTo: ESL,
    hero: { text: G.intro[0] },
    blocks: [
      { type: "prose", heading: "Why bother", level: "h2", text: G.intro.slice(1) },
      AD,
      ...G.steps.flatMap((s, i) => [
        { type: "prose", heading: `${i + 1}. ${s.name}`, level: "h2", text: s.body },
        ...(s.tip ? [{ type: "callout", style: "tip", title: "In practice", text: [s.tip] }] : [])
      ]),
      {
        type: "table", level: "h2",
        heading: P(G, "blankPlanHeading", "A blank plan to copy"),
        intro: [P(G, "blankPlanIntro", "Everything below fits on one side of paper. A plan you cannot see at a glance is a plan you will not look at while teaching.")].flat(),
        columns: P(G, "blankPlanColumns", ["Part", "What goes in it"]), rows: G.blankPlan
      },
      AD,
      { type: "table", heading: P(G, "mistakesHeading", `${numberWord(G.mistakes.length)} mistakes that weaken a lesson`), level: "h2", columns: ["The mistake", "What it looks like, and the fix"], rows: G.mistakes },
      { type: "accordion", heading: "Questions teachers ask", level: "h2", faq: true, items: G.faq.map(([q, a]) => ({ title: q, text: [a] })) },
      byline("guide"),
      { type: "share", heading: "Share this guide", level: "h2", text: `${G.title}: a practical guide for English teachers.`, hashtags: P(G, "hashtags", ["ESL", "EFL", "TEFL", "LessonPlanning", "EnglishTeachers"]) },
      {
        type: "related", heading: "See it done", level: "h2",
        items: [
          ...(G.related || []).map((r) => ({ title: r.title, url: `${BASE}/${r.path}/`, text: [r.text] })),
          ...siblingGuides(G).map((o) => ({ title: o.title, url: `${BASE}/${o.path}/`, text: [`A practical guide: ${o.teaches.toLowerCase()}.`] })),
          { title: "ESL lesson plans", url: LP.url, text: ["Complete plans built exactly this way, free to take and adapt."] },
          { title: "Our standard", url: BASE + "/our-standards/", text: ["What every plan on this site must contain."] }
        ]
      }
    ]
  };
}

// A single lesson a graded unit has overtaken can be retired here: the plan is
// dropped and its address becomes a redirect, so nothing linking to it breaks.
// Nothing is retired at present. The A1 Present Simple is the one case that
// came up, and the owner chose to keep both pages (5 November 2026): the single
// lesson is reading-led and comes with a printable worksheet, the unit plan is
// theme-led with four handouts and the editable document. They are told apart
// by their titles and descriptions, and KNOWN_PAIRS below lets the duplicate
// check pass them.
const SUPERSEDED = {};

// A plan whose name was tidied after it went live keeps its old address, which
// is the one Google and anyone's bookmarks already hold. Unlike SUPERSEDED the
// plan itself stays: only the address it used to answer on is redirected.
const RENAMED = {
  "gerunds-and-infinitives/a2-verb-ing-or-verb-to-enjoy-finish":
    "gerunds-and-infinitives/a2-verb-ing-or-verb-to",
  "phrasal-verbs/b2-the-meanings-of-particles-up-down-out-off":
    "phrasal-verbs/b2-the-meanings-of-particles"
};

const redirects = Object.entries({ ...SUPERSEDED, ...RENAMED }).map(([from, to]) => ({
  slug: `${BASE}/lesson-plans/${from}`,
  title: "Lesson plan",
  kind: "redirect",
  noindex: true,
  redirectTo: `${BASE}/lesson-plans/${to}/`
}));
const plans = [...LESSONS.filter((m) => m.lesson && !SUPERSEDED[m.lesson.slug]), ...GRAMMAR];

// Two plans on the same grammar point at the same level are usually a
// duplicate, and a batch can introduce one without anybody noticing: the slugs
// differ, so the slug check does not catch it. Fail here rather than publish
// both - unless the pair is listed as deliberate.
const KNOWN_PAIRS = new Set(["present simple @ A1"]);
{
  const seen = new Map();
  for (const m of plans) {
    const L = m.lesson;
    const key = `${L.topic.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} @ ${L.cefr}`;
    if (seen.has(key) && !KNOWN_PAIRS.has(key)) {
      throw new Error(`duplicate plan: "${L.topic}" at ${L.cefr} is both ${seen.get(key)} and ${L.slug}. Retire one through SUPERSEDED, give it its own name in grammar/extras.js, or add it to KNOWN_PAIRS if both are wanted.`);
    }
    seen.set(key, L.slug);
  }
}

// One hub per grammar unit, listing that unit's levels in order. Without it
// the plans would be reachable only from a single page of a hundred cards.
// The single lessons that predate the graded units each belong to one of them,
// so the unit hub lists it after its own five. Mapped explicitly: a topic name
// is not a reliable key, and two of these lessons gave up their old address to
// a hub, so the hub had better lead to them.
const UNIT_SINGLES = {
  // The single Present Simple lesson is kept beside the unit plan on purpose;
  // the hub lists it after the unit's own five.
  "present-tenses": ["present-simple"],
  "past-tenses": ["past-simple"],
  "perfect-tenses": ["present-perfect"],
  "conditionals": ["first-and-second-conditionals"],
  "the-passive": ["passive-voice"],
  "reported-speech": ["reported-speech-statements-and-questions"]
};
const singlesFor = (unitSlug) => (UNIT_SINGLES[unitSlug] || [])
  .map((s) => LESSONS.map((m) => m.lesson).find((l) => l && l.slug === s))
  .filter((l) => l && !SUPERSEDED[l.slug]);

const CEFR_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"];
const units = [];
for (const m of GRAMMAR) {
  let u = units.find((x) => x.unit === m.lesson.unit);
  if (!u) { u = { unit: m.lesson.unit, unitSlug: m.lesson.unitSlug, lessons: [] }; units.push(u); }
  u.lessons.push(m.lesson);
}
units.forEach((u) => u.lessons.sort((a, b) => CEFR_ORDER.indexOf(a.cefr) - CEFR_ORDER.indexOf(b.cefr)));

const unitHubs = units.map((u) => {
  const levels = u.lessons.map((l) => l.cefr);
  const span = levels.length > 1 ? `${levels[0]} to ${levels[levels.length - 1]}` : levels[0];
  // A unit arrives level by level, so it can be published with only one or
  // two of its five plans. The wording has to stay true at that point: "one
  // for each level from A1" and "level by level from A1" are not English.
  const many = levels.length > 1;
  const low = u.unit.toLowerCase();
  return {
    slug: `${BASE}/lesson-plans/${u.unitSlug}`,
    title: `${u.unit} ESL Lesson Plan${many ? "s" : ""}`,
    metaTitle: fitTitle(`Free ${u.unit} ESL Lesson Plan${many ? "s" : ""} (${span})`, `${u.unit} ESL Lesson Plan${many ? "s" : ""}`),
    description: padTo(many
      ? `Free ESL lesson plans on ${low}, one for each level from ${span}.`
      : `A free ${span} ESL lesson plan on ${low}, with everything needed to teach it.`, PLAN_TAILS, 140, 160),
    keywords: `${low} lesson plan, ${low} ESL lesson plans, teaching ${withThe(low)}, CEFR ${span} grammar lesson plans, free ESL grammar lesson plans`,
    kicker: "ESL Lesson Plans",
    kind: "teacher-resource",
    tags: [`CEFR ${span}`, "Grammar", `${u.lessons.length} plan${many ? "s" : ""}`, "With handouts"],
    breadcrumbs: [GE, ESL, LP],
    backTo: LP,
    hero: { text: `${sentenceCase(low)}, ${many ? `taught level by level from ${span}` : `taught at ${span}`}. ${many ? "Each plan is" : "The plan is"} a complete ${u.lessons[0].minutes}-minute lesson with its own handouts and answer key.` },
    blocks: [
      {
        type: "prose", heading: "One topic, every level", level: "h2",
        text: [
          `These plans take ${low} from the first encounter at ${levels[0]} through to ${levels[levels.length - 1]}, where the same forms are used for effect rather than for basic meaning. Each is written on the framework that suits the stage learners are at, so the method changes as the level does.`,
          "Every plan stands on its own: take the one that matches your class and teach it tomorrow. Read down the list to see how the topic develops if you teach the same learners over a year."
        ]
      },
      {
        type: "cards", heading: `${u.unit} plans`, level: "h2", columns: "3",
        // The single lessons that predate the units carry a worksheet, and one
        // of them shares a topic and a level with a unit plan. Say which is
        // which on the card, or the hub shows the same name twice.
        items: [...u.lessons.map((l) => ({ l, single: false })), ...singlesFor(u.unitSlug).map((l) => ({ l, single: true }))].map(({ l, single }) => ({
          title: single ? `${l.topic} with a Worksheet (${l.cefr})` : `${l.topic} (${l.cefr})`,
          url: `${BASE}/lesson-plans/${l.slug}/`,
          more: `${l.minutes} minutes · ${l.fwShort || l.framework}`,
          text: [`${l.focus.charAt(0).toUpperCase() + l.focus.slice(1)}.`]
        }))
      },
      {
        type: "related", heading: "More", level: "h2",
        items: [
          ...units.filter((o) => o.unitSlug !== u.unitSlug).slice(0, 3).map((o) => ({
            title: `${o.unit} lesson plans`, url: `${BASE}/lesson-plans/${o.unitSlug}/`,
            text: [`${o.lessons.length} plans, ${o.lessons[0].cefr} to ${o.lessons[o.lessons.length - 1].cefr}.`]
          })),
          { title: "All ESL lesson plans", url: LP.url, text: ["Every plan, by level."] },
          { title: "ESL worksheets", url: WS.url, text: ["Printable, with answer keys."] }
        ]
      },
      { type: "share", heading: "Share", level: "h2", text: `Free ${low} ESL lesson plans, ${span}, with handouts and answer keys.`, hashtags: ["ESL", "EFL", "TEFL", "EnglishTeachers"] }
    ]
  };
});
const sheets = [...LESSONS.filter((m) => m.worksheet), ...EXTRA_WORKSHEETS.filter((m) => m.worksheet)];

const hub = {
  slug: BASE,
  title: "ESL Teaching Resources",
  metaTitle: "Free ESL Lesson Plans and Worksheets by CEFR Level",
  description: "Free ESL lesson plans and printable worksheets for teachers anywhere: levelled A1 to C2 by the CEFR, with answer keys and notes for large classes.",
  keywords: "free ESL lesson plans, ESL worksheets, EFL teaching resources, English teaching resources, CEFR lesson plans, printable ESL worksheets",
  kicker: "Global English",
  kind: "teacher-resource",
  tags: ["ESL", "EFL", "CEFR A1 to C2", "Lesson plans", "Worksheets"],
  breadcrumbs: [GE],
  backTo: GE,
  hero: { text: "Free lesson plans and worksheets for teachers of English everywhere, levelled by the CEFR and written to one published standard." },
  blocks: [
    {
      type: "prose", heading: "What you will find here", level: "h2",
      text: [
        "Complete lessons you can teach tomorrow: aims, a language analysis, a staged procedure with timings and interaction patterns, and notes for large classes, classes with no photocopier and online lessons. Every lesson has a printable worksheet with an answer key.",
        "Every plan and worksheet is written by RCF English, levelled by the Common European Framework of Reference (CEFR), and checked against [our published standard](" + BASE + "/our-standards/) before it goes up. New material is added in small, finished batches."
      ]
    },
    {
      type: "cards", heading: "Start here", level: "h2", columns: "3",
      items: [
        { title: "ESL lesson plans", url: LP.url, more: `${plans.length} ${plans.length === 1 ? "plan" : "plans"}`, text: ["Complete, timed lessons, by CEFR level."] },
        { title: "ESL worksheets", url: WS.url, more: `${sheets.length} ${sheets.length === 1 ? "worksheet" : "worksheets"}`, text: ["Printable, graded tasks with answer keys."] },
        ...COLLECTIONS.map((m) => ({ title: m.collection.title, url: `${BASE}/${m.collection.path}/`, more: `${m.collection.groups.flatMap((g) => g.activities).length} activities`, text: [P(m.collection, "cardText", "Steps, variations and notes for large classes. No materials needed for most.")] })),
        ...GUIDES.map((m) => ({ title: m.guide.title, url: `${BASE}/${m.guide.path}/`, more: "Guide", text: ["How to do it, step by step, for any class."] })),
        { title: "Our standard", url: BASE + "/our-standards/", more: "Read it", text: ["What every plan and worksheet on this site must have."] }
      ]
    },
    // No advertisement immediately before the share buttons: the two sit
    // close together and a thumb aiming for WhatsApp would land on the ad.
    { type: "share", heading: "Share", level: "h2", text: "Free ESL lesson plans and worksheets, levelled by the CEFR.", hashtags: ["ESL", "EFL", "TEFL", "EnglishTeachers"] }
  ]
};

const planHub = {
  slug: `${BASE}/lesson-plans`,
  title: "Free ESL Lesson Plans",
  metaTitle: "Free ESL Lesson Plans by CEFR Level, with Worksheets",
  description: "Free, complete ESL lesson plans by CEFR level: aims, language analysis, timed stages with interaction patterns, adaptations and a printable worksheet for each.",
  keywords: "free ESL lesson plans, ESL grammar lesson plans, EFL lesson plans, CEFR A2 lesson plans, English lesson plans for teachers",
  kicker: "ESL Teaching Resources",
  kind: "teacher-resource",
  tags: ["ESL lesson plans", "CEFR", "With worksheets"],
  breadcrumbs: [GE, ESL],
  backTo: ESL,
  hero: { text: "Complete lessons, each with aims, a language analysis, a timed procedure and a printable worksheet." },
  blocks: [
    // The grammar units first: a teacher looking for a tense wants the topic,
    // then the level, and each unit card leads to five plans rather than one.
    ...(units.length ? [{
      type: "cards", heading: "Grammar, level by level", level: "h2", columns: "3",
      intro: ["Each unit takes one area of grammar from A1 to C1, with a separate plan at every level and the framework that suits it."],
      items: units.map((u) => ({
        title: `${u.unit} (${u.lessons[0].cefr} to ${u.lessons[u.lessons.length - 1].cefr})`,
        url: `${BASE}/lesson-plans/${u.unitSlug}/`,
        more: `${u.lessons.length} plans`,
        text: [`${u.lessons.map((l) => l.topic).join(", ")}.`]
      }))
    }] : []),
    {
      type: "cards", heading: "Single lessons", level: "h2", columns: "3",
      items: LESSONS.filter((m) => m.lesson && !SUPERSEDED[m.lesson.slug]).map((m) => ({ title: `${m.lesson.topic} (${m.lesson.cefr})`, url: `${BASE}/lesson-plans/${m.lesson.slug}/`, more: `${m.lesson.minutes} minutes`, text: [m.lesson.focus.split(":")[0] + ". " + m.lesson.learners + "."] }))
    }
    // No advertisement here. This is a list of links with barely a hundred
    // words of its own; an advertisement on it would be most of the page.
  ]
};

const sheetHub = {
  slug: `${BASE}/worksheets`,
  title: "Free Printable ESL Worksheets",
  metaTitle: "Free Printable ESL Worksheets with Answer Keys",
  description: "Free printable ESL worksheets by CEFR level and skill: grammar, vocabulary, reading and writing, each with graded tasks, a full answer key and teacher's notes.",
  keywords: "free ESL worksheets, printable ESL worksheets, ESL grammar worksheets with answers, EFL worksheets, CEFR A2 worksheets",
  kicker: "ESL Teaching Resources",
  kind: "teacher-resource",
  tags: ["ESL worksheets", "Printable", "Answer keys"],
  breadcrumbs: [GE, ESL],
  backTo: ESL,
  hero: { text: "Graded, printable worksheets with answer keys and teacher's notes. Each card says whether the worksheet comes with a full lesson plan." },
  blocks: [
    ...SKILLS.flatMap(([skill, label, blurb], i) => {
      const forSkill = sheets.filter((m) => (m.worksheet.skill || "grammar") === skill);
      if (!forSkill.length) return [];
      return [
        {
          type: "cards", heading: label, level: "h2", columns: "3", intro: [blurb],
          items: forSkill.map((m) => ({
            // Inside "Grammar worksheets", a card need not repeat "Grammar:".
            title: `${m.worksheet.topic.replace(new RegExp(`^${skill}: `, "i"), "")} (${m.worksheet.cefr})`,
            url: `${BASE}/worksheets/${m.worksheet.slug}/`,
            more: `About ${m.worksheet.minutes} minutes`,
            text: [`${m.worksheet.tasks.length} tasks, answer key and teacher's notes.${m.lesson ? " With a full lesson plan." : ""}`]
          }))
        },
        // One advertisement, after the first group of cards, and nothing
        // further down: this page is a list of links, not an article, and two
        // advertisements would outweigh what it actually says.
        ...(i === 0 ? [AD] : [])
      ];
    })
  ]
};

const standards = {
  slug: `${BASE}/our-standards`,
  title: "Our Standard for Lesson Plans and Worksheets",
  metaTitle: "Our Standard for ESL Lesson Plans and Worksheets",
  description: "What every ESL lesson plan and worksheet here must have before it is published: CEFR levels, aims as learner outcomes, and answer keys on every sheet.",
  keywords: "ESL lesson plan standard, CEFR lesson plan, what makes a good ESL worksheet, lesson plan components",
  kicker: "ESL Teaching Resources",
  kind: "page",
  breadcrumbs: [GE, ESL],
  backTo: ESL,
  hero: { text: "Every plan and worksheet in this section meets these requirements before it is published. They draw on the CEFR, established lesson-planning practice and published readability guidance." },
  blocks: [
    { type: "prose", heading: "Levels", level: "h2", text: ["Everything is set at a level of the Common European Framework of Reference for Languages (CEFR): A1, A2, B1, B2, C1 or C2. The level is stated on the page, and the language of every instruction is at or below it, because instructions a learner cannot read defeat the worksheet."] },
    { type: "prose", heading: "Every lesson plan has", level: "h2", bullets: [
      "**At a glance:** level, learners, length, skills, language focus, materials and preparation time.",
      "**Aims written as learner outcomes:** what learners will be able to do by the end, not what the teacher will cover.",
      "**A language analysis:** meaning with concept-checking questions, form, pronunciation, and the problems learners usually have, each with a solution.",
      "**A staged procedure:** every stage with an aim, a time and an interaction pattern; controlled practice before freer practice; key instructions and instruction-checking questions written out.",
      "**Support and stretch,** and **adaptations** for a large class, a class with no photocopier, an online class and a different age group.",
      "**A way to check learning,** homework, and a matching worksheet."
    ] },
    { type: "prose", heading: "Every worksheet has", level: "h2", bullets: [
      "Its full content on its own web page, not only a download.",
      "Three to five tasks, graded from recognition to controlled use to freer use, each with a short instruction and an example item.",
      "An answer key and teacher's notes: timing, common mistakes, how to use it and an extension.",
      "A readable layout: a clear sans-serif font, generous line spacing, short lines, left-aligned text, and nothing that depends on colour, so it prints in black and white."
    ] },
    { type: "prose", heading: "Material for every classroom", level: "h2", bullets: [
      "**Original:** written by RCF English. Nothing is copied from a coursebook, another website or a published test.",
      "**International:** names, places and situations from many countries, and ordinary everyday topics that suit a classroom anywhere, avoiding subjects that are sensitive in many countries.",
      "**British spelling,** with American forms noted where learners often meet them."
    ] },
    { type: "prose", heading: "Quality before quantity", level: "h2", text: ["Each page is written for one real teaching purpose and read through in full before it is published. New material goes up in small, finished batches, and each page shows the date it was last reviewed."] },
    { type: "prose", heading: "Free and premium", level: "h2", text: ["Every free lesson and worksheet is complete enough to teach from. Premium packs, when they are available, add convenience - editable files, slides and whole-unit bundles - never the part of a lesson that makes it work."] },
    { type: "prose", heading: "Advertising", level: "h2", text: ["Where advertising appears, it is labelled, it sits only between sections, and it never appears inside a lesson, inside a worksheet or beside a button. It does not print."] },
    {
      type: "related", heading: "See the standard at work", level: "h2",
      items: [
        { title: "ESL lesson plans", url: LP.url, text: ["Complete, timed lessons, every one built to this standard."] },
        { title: "ESL worksheets", url: WS.url, text: ["Printable, with answer keys and teacher's notes."] },
        { title: "ESL teaching resources", url: ESL.url, text: ["The whole section: plans, worksheets, activities and guides."] }
      ]
    }
  ]
};

const pages = [hub, planHub, sheetHub, standards, ...unitHubs, ...plans.map(lessonPage), ...sheets.map(worksheetPage), ...COLLECTIONS.map(collectionPage), ...GUIDES.map(guidePage)].map(checkSeo).concat(redirects);
fs.writeFileSync(path.join(ROOT, "_src/pages/global-english-esl.json"), JSON.stringify({
  _readme: [
    "INTERNATIONAL ESL SECTION",
    "Generated by tools/esl/gen.js from tools/esl/lessons/. Do not edit by hand.",
    "Every page follows tools/esl/STANDARD.md; the generator refuses a lesson",
    "or worksheet that is missing a part the standard requires."
  ],
  pages
}, null, 2) + "\n");

// A card for the section on the Global English hub, once. The cards there
// were headed "The four areas" but already listed five.
const geFile = path.join(ROOT, "_src/pages/global-english.json");
const raw = fs.readFileSync(geFile, "utf8");
const bom = raw.charCodeAt(0) === 0xFEFF ? "﻿" : "";
const ge = JSON.parse(bom ? raw.slice(1) : raw);
const gePage = ge.pages.find((p) => p.slug === "global-english");
// Found by what it contains, not by its heading: the heading is renamed
// below, so matching on it worked once and then never again.
const areas = gePage.blocks.find((b) => b.type === "cards" && (b.items || []).some((c) => /^global-english\/(gcse|igcse)\//.test(String(c.url || ""))));
if (!areas) throw new Error("Global English area cards not found");
areas.heading = "Choose an area";
const card = { title: "ESL Teaching Resources", url: BASE + "/", text: ["Free ESL lesson plans and printable worksheets for teachers of English in any country, levelled by the CEFR."] };
const at = areas.items.findIndex((c) => c.url === card.url);
if (at === -1) areas.items.push(card); else areas.items[at] = card;
fs.writeFileSync(geFile, bom + JSON.stringify(ge, null, 2) + "\n");

console.log(`${pages.length} ESL pages written (${plans.length} lesson plans, ${sheets.length} worksheets, ${COLLECTIONS.length} collections, ${GUIDES.length} guides); Global English card ${at === -1 ? "added" : "updated"}`);
if (seoProblems.length) {
  console.log(`\n${seoProblems.length} SEO problems:\n`);
  seoProblems.forEach((p) => console.log("  " + p));
}
