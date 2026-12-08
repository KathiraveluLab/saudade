// Rule-file guardrail. "gray" terms flag a place for the moderator and
// change nothing; "banned" terms stop export. Rules depend on the world's
// region, because the same place can be fine in one culture and illegal
// in another.

export function rulesFor(rules, region) {
  const local = rules.regions?.[region] || {};
  const banned = [...new Set([...(rules.default.banned || []), ...(local.banned || [])])];
  const gray = [...new Set([...(rules.default.gray || []), ...(local.gray || [])])].filter((t) => !banned.includes(t));
  return { gray, banned };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matches = (text, term) => new RegExp(`\\b${escape(term)}s?\\b`, 'i').test(text);

// One finding per place: the first banned term, else the first gray term.
export function checkPlaces(world, rules) {
  const { gray, banned } = rulesFor(rules, world.region);
  const found = [];
  for (const p of world.places) {
    const b = banned.find((t) => matches(p.name, t));
    const g = !b && gray.find((t) => matches(p.name, t));
    if (b || g) found.push({ id: p.id, name: p.name, term: b || g, level: b ? 'banned' : 'gray' });
  }
  return found;
}
