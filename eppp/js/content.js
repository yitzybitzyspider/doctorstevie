// Loads the content bank (data/*.json) and builds lookup tables.
// The content format is documented in eppp/README.md.

export const FREE_TYPES = ['own_words', 'explain', 'compare', 'connect'];

export const TYPE_LABEL = {
  flashcard: 'Recall',
  cloze: 'Fill in the blank',
  match: 'Match',
  order: 'Put in order',
  mcq: 'Multiple choice',
  own_words: 'In your own words',
  explain: 'Explain it differently',
  compare: 'Compare',
  connect: 'Connect the ideas',
};

// Order in which item types are introduced for a concept: recognition first, synthesis last.
export const TYPE_RANK = { flashcard: 0, cloze: 1, match: 1, order: 1, mcq: 2, own_words: 3, explain: 4, compare: 4, connect: 5 };

export async function loadContent() {
  const base = new URL('../data/', import.meta.url);
  const get = async (file) => {
    const res = await fetch(new URL(file, base), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Could not load ${file}`);
    return res.json();
  };
  const [manifest, domainDoc] = await Promise.all([get('manifest.json'), get('domains.json')]);
  const docs = await Promise.all(manifest.chapters.map(get));

  const content = {
    domains: domainDoc.domains,
    chapters: [],
    sections: new Map(),
    concepts: new Map(),
    items: new Map(),
    itemsByConcept: new Map(),
    conceptOrder: [],
  };

  for (const doc of docs) {
    const chapter = { id: doc.id, title: doc.title, number: doc.number, domain: doc.domain, sections: [] };
    content.chapters.push(chapter);
    for (const s of doc.sections || []) {
      const section = { id: s.id, title: s.title, chapter: chapter.id, concepts: [] };
      chapter.sections.push(section);
      content.sections.set(section.id, section);
    }
    for (const c of doc.concepts || []) {
      const section = content.sections.get(c.section);
      if (!section) { console.warn(`Concept ${c.id} has unknown section ${c.section}`); continue; }
      const concept = { explainAlt: [], confusions: [], related: [], ...c, chapter: chapter.id };
      section.concepts.push(concept);
      content.concepts.set(concept.id, concept);
      content.itemsByConcept.set(concept.id, []);
      content.conceptOrder.push(concept.id);
    }
    for (const raw of doc.items || []) {
      const concepts = (Array.isArray(raw.concepts) ? raw.concepts : [raw.concept]).filter((id) => content.concepts.has(id));
      if (!concepts.length) { console.warn(`Item ${raw.id} has no known concept`); continue; }
      if (!(raw.type in TYPE_RANK)) { console.warn(`Item ${raw.id} has unknown type ${raw.type}`); continue; }
      const item = { ...raw, concepts, chapter: chapter.id, section: content.concepts.get(concepts[0]).section };
      content.items.set(item.id, item);
      for (const cid of concepts) content.itemsByConcept.get(cid).push(item);
    }
  }
  return content;
}

/** True if the item falls inside { chapter?, section?, concept? }. */
export function inScope(item, scope) {
  if (!scope) return true;
  if (scope.concept && !item.concepts.includes(scope.concept)) return false;
  if (scope.section && item.section !== scope.section) return false;
  if (scope.chapter && item.chapter !== scope.chapter) return false;
  return true;
}
