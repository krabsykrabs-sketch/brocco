/**
 * The coaching notes that bear on food, for the kitchen chat. Pure; covered
 * by scripts/dev-check-llm-layer.ts.
 *
 * Going by the key alone lost allergies: the coach files them wherever it
 * likes ("preferences", "health"), so the text is searched too — and then
 * only the sentences that matched are passed on.
 */

const FOOD_KEY = /nutri|food|diet|allerg|intoler|(^|_)eat|meal|cook|kitchen|fuel|ern[aä]e?hr|essen|comida|aliment/i;

/** Word starts in the app's three languages. Whole-word care for the short ones: "eat" also sits in "repeat". */
const FOOD_TEXT =
  /(?<!\p{L})(allerg|alerg|anaphyla|anafila|intoler|unverträglich|vertr[aä]gt? kein|celiac|coeliac|celíac|celiac|zöliakie|gluten|lactose|laktose|lactosa|vegan|vegetar|pescetar|pescatar|halal|kosher|koscher|diabet|nutrition|ernähr|alimentaci|food|foods|diet|diets|dietary|diät|dieta|eats?\b|eating|isst\b|essen\b|come\b|comer\b|meals?\b|breakfast|frühstück|desayun|dinner|lunch|abendessen|mittagessen|cena\b|peanut|erdn[uü]ss|cacahuete|nuts?\b|nüsse|nuss\b|shellfish|dairy|milch|leche\b|meat\b|fleisch|carne\b|fish\b|fisch\b|pescado)/iu;

const MAX_PER_NOTE = 1500;

function sentences(value: unknown): string[] {
  if (typeof value === "string") return value.split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap(sentences);
  if (value && typeof value === "object") {
    // Keep the inner key with its text: { allergies: "peanuts" }.
    return Object.entries(value).flatMap(([k, v]) => sentences(v).map((s) => `${k}: ${s}`));
  }
  return value == null ? [] : [String(value)];
}

export function foodNotes(notes: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(notes)) {
    if (key.startsWith("_") || value == null) continue;
    const all = sentences(value);
    const relevant = FOOD_KEY.test(key) ? all : all.filter((s) => FOOD_TEXT.test(s));
    if (relevant.length > 0) lines.push(`- ${key}: ${relevant.join(" ").slice(0, MAX_PER_NOTE)}`);
  }
  return lines;
}
