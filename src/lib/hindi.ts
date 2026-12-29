// Hindi typed in English letters, mixed with English: "kal raat 2 roti khayi" becomes
// "had last night 2 roti", which the rest of Coach reads like anything else.

const ATE = '(?:khay[aie]+n?|khaa?i|kha ?(?:li|liya|liye|lia|chuka|chuki)|piy[ae]|pi ?(?:li|liya|liye|lia)|pee ?(?:li|liya)|peeya|pi(?=[.!\\s]*$))';
const REMOVE = '(?:hata|hatao|hata ?do|hata ?dena|hatado|nikal ?do|nikaal ?do|(?:delete|remove|cancel) ?kar(?: ?(?:do|o|na|dena))?)';
const FOODS = '(?:rotis?|roti|chapatis?|phulkas?|ande|anda|andey|parath[ae]s?|idlis?|dosas?|samos[ae]s?|katoris?|plates?|glass|cups?|pur[iy]s?|kele|kela|biscuits?|ladd?oos?|bowls?|slices?|vadas?|momos?|scoops?|eggs?)';

/** A Hindi word that isn't also an English one, so plain English is never touched. */
const HINDI = new RegExp(`\\b(?:${ATE}|${REMOVE}|aur|ek|teen|chaar|paanch|kal|aaj|subah|dopahar|dupahar|shaam|raat|kitn[aie]|paani|pani(?! puri)|maine|mera|meri|nahi+n?|nai|kar ?(?:do|diya|di|dena)|ke saath|thoda|bhi|hu[aie]|bach[aie]|karo|vajan|wajan|shubh|galti|chini|cheeni|kya|theek|thik|ghant[ae]|aadha|khela|kheli)\\b`, 'i');

const WORDS: [RegExp, string][] = [
  [new RegExp(`\\b(?:nahi+n?|nai)\\s+${ATE}\\b`, 'g'), "didn't eat"],
  [/\b(?:save|log|add|likh)\s*kar(?:\s*(?:do|o|na|dena|lo))?\b/g, 'save'],
  [/\bkal\s+raat(?:\s+(?:ko|me|mein))?\b/g, 'last night'],
  [/\bkal\b/g, 'yesterday'],
  [/\baaj\b/g, 'today'],
  [/\bsubah(?:\s+(?:ko|me|mein))?\b/g, 'breakfast'],
  [/\b(?:dopahar|dupahar)(?:\s+(?:ko|me|mein))?\b/g, 'lunch'],
  [/\b(?:shaam|sham)(?:\s+(?:ko|me|mein))?\b/g, 'snack'],
  [/\braat(?:\s+(?:ko|me|mein))?\b/g, 'dinner'],
  [/\b(?:paani|pani)(?! puri)\b/g, 'water'],
  [/\baur\b/g, 'and'],
  [/\bke\s+saath\b/g, 'with'],
  [/\bthoda(?:\s+sa)?\b/g, 'some'],
  [/\bek\b/g, '1'],
  [/\bteen\b/g, '3'],
  [/\bcha+r\b/g, '4'],
  [/\bpaa?nch\b/g, '5'],
  [/\b(?:maine|mene|mera|meri|mere|bhi|hu[aie]|hai|hain|tha|thi|the(?=$)|ko|yaar|bhai|abhi)\b/g, ' '],
];

export function fromHindi(text: string): string {
  // "do" is two in "do roti", even with no other Hindi.
  let t = /^\s*do\b.*\b(?:have|contain|count|need|make|help|cause)\b/i.test(text) ? text : text.replace(new RegExp(`\\bdo\\s+(?=${FOODS}\\b)`, 'gi'), '2 ');
  if (!HINDI.test(t)) return t;
  t = t.toLowerCase();
  if (/\bshubh\s+ratri/.test(t)) return 'good night';
  if (/\bsakt[aei]\b/.test(t)) return `can i have ${t.replace(/\b(?:kya|main|mai|me|kha|khaa|pi|pee|sakt[aei]|hu|hun|hoon)\b/g, ' ').replace(/\bek\b/, '1').replace(/\s+/g, ' ').trim()}`;
  t = t.replace(/,?\s*(?:chini|cheeni)\s+(?:wali|wala)\b/g, '');
  // "Galti se save ho gaya" takes the entry back; "galti se 3 likha, 2 roti thi" corrects it.
  if (/\bgalti\b/.test(t)) {
    const fixed = t.split(/[,.;]|\blikha\b|\blikh diya\b/).map((x) => x.trim()).filter((x) => x && !/\bgalti\b/.test(x)).at(-1);
    if (fixed && /\d|\b(?:ek|do|teen)\b/.test(fixed)) return `actually ${fromHindi(fixed).replace(/\s+(?:thi|tha|the|hai)$/, '').trim()}`;
    return new RegExp(`\\b${REMOVE}\\b|\\bsave\\b|\\bho gaya\\b`).test(t) && !/\d/.test(t) ? 'remove that' : t;
  }
  // "Samosa nahi kachori thi"
  const swap = t.match(/^([a-z ]+?)\s+(?:nahi+n?|nai)\s*,?\s+([a-z ]+?)\s+(?:thi|tha|the)$/);
  if (swap && !new RegExp(`\\b${ATE}\\b|chini|cheeni`).test(t)) return `replace ${swap[1]} with ${swap[2]}`;
  t = t.replace(/\baadha\s+ghanta\b/g, '30 min').replace(/\bghant[ae]\b/g, 'hour').replace(/\baadh[aei]\b/g, 'half').replace(/\bkhel[ai]\b/g, 'played');
  t = t.replace(/\b(?:vajan|wajan)\b/g, 'weight');
  // "Roti 3 nahi 2 thi"
  const not = t.match(/^(.+?)\s+(\d+|ek|do|teen)\s+(?:nahi+n?|nai)\s*,?\s*(\d+|ek|do|teen)\b/);
  if (not) return `actually ${{ ek: '1', do: '2', teen: '3' }[not[3]] ?? not[3]} ${not[1]}`;
  t = t.replace(/\b(?:me\s+|mein\s+)?(?:chini|cheeni)\s+(?:nahi+n?|nai)(?:\s+(?:thi|tha|hai))?\b/g, 'was without sugar').replace(/\b(?:bina|without)\s+(?:chini|cheeni)\b/g, 'without sugar');
  if (/\bkya\b/.test(t) && new RegExp(`\\b${ATE}\\b`).test(t)) return `what did i eat ${/\bkal\b/.test(t) ? 'yesterday' : 'today'}`;
  if (/\bkitn[aie]\b/.test(t)) {
    const what = /protein/.test(t) ? 'protein' : /(?:paani|pani|water)/.test(t) ? 'water' : 'calories';
    const day = /\bkal\b/.test(t) ? 'yesterday' : 'today';
    return /\bba(?:c?ch|ki)|\bleft\b/.test(t) ? `how much ${what} do I have left today` : what === 'water' ? `how much water did I drink ${day}` : `how much ${what} did I eat ${day}`;
  }
  if (/^(?:ek|1)\s+aur$/.test(t.trim())) return 'one more';
  // "Roti nahi khayi"
  const none = t.match(new RegExp(`^(.+?)\\s+(?:nahi+n?|nai)\\s+${ATE}(?:\\s+(?:thi|tha|hai))?$`));
  if (none) t = `didn't eat ${none[1]}`;
  const removing = new RegExp(`\\b${REMOVE}\\b`).test(t);
  t = t.replace(new RegExp(`\\b${REMOVE}\\b`, 'g'), ' ');
  for (const [word, english] of WORDS) t = t.replace(word, english);
  const eaten = new RegExp(`\\b${ATE}\\b`).test(t);
  t = t.replace(new RegExp(`\\b${ATE}\\b`, 'g'), ' ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
  if (removing) return `remove ${t || 'that'}`;
  return eaten && !/\b(?:had|didn't)\b/.test(t) ? `had ${t}` : t;
}
