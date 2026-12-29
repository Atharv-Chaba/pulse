// Things people say that aren't something to log or change: remarks, plans, other people's
// food, how they feel, thanks. Each gets a short, true answer and leaves the log alone.
import { dayKey, fmtNum } from './dates';
import { matchExercise } from './exercises';
import { totals } from './foods';
import { dateIn, foodsIn } from './parse';
import { ask, foodLine, list, NUM, SLOT_WORD, slotsIn, when } from './say';
import { dayTotals } from '@/store';
import type { State } from '@/store/types';

export type Reply = {
  reply: string;
  /** Offer the question to the person's own Claude. */
  claude?: boolean;
};

export const HELP = `Tell me things the way you’d text a friend. For example:

Log: “2 rotis, dal and curd for lunch”, “bench 4x8 at 70 then 20 min walk”, “2 glasses of water”, “I weigh 74.5 kg”
Save: “yes”, or tap Save on the card
Change: “make it 3”, “replace rice with quinoa”, “move lunch to dinner”, “add a banana to breakfast”, “last set was 6 reps”
Delete: “delete lunch”, “delete everything except breakfast”, “undo”
Repeat: “my usual breakfast”, “same for dinner”, “repeat my last workout”
Ask: “what did I eat today?”, “can I have 2 samosas?”, “how was my week?”, “what’s my best squat?”
Targets: “set my protein goal to 150”

I’ll pass anything else to your own Claude.`;

export const PERSON = '(?:wife|husband|son|daughter|kids?|child|children|friends?|mom|mum|mother|dad|father|parents|brother|sister|boss|dog|cat|roommate|flatmate|partner|girlfriend|boyfriend|gf|bf|family|baby|guests?|colleagues?|trainer)';
const ATE = '(?:had|ate|eats?|drank|drinks?|is|was|are|were|likes?|made|ordered|did|does|ran|runs|lifts?|wants?)';
const OTHERS = new RegExp(`^(?:(?:(?:my|the|our)\\s+)?${PERSON}|he|she|they|we all|everyone)\\s+${ATE}\\b|^i\\s+(?:cooked|made|bought|packed|ordered|prepared|got|fed)\\b.*\\bfor\\s+(?:my\\s+|the\\s+)?(?:${PERSON}|them|him|her|everyone)\\b`);
const PLAN = /^(?:i(?:'m| am|'ll| will)?\s+)?(?:want(?:ed)? to (?:have|eat|drink|try|run|train|go|do)|wanna|(?:was |were )?(?:going|about) to|gonna|will\b|plan(?:ning|s)?\b|might|may\b|thinking (?:of|about)|(?:would|'d) (?:like|love)|feel like|craving|wish\b|need to (?:have|eat|drink|run|train|go)|should\b|have to (?:eat|drink|run|train|go)|hope to|almost|nearly|want \d|want (?:an?|some|to have|to eat|to drink)\b|could (?:eat|have|go for))/;
const FUTURE = /\b(?:tomorrow|next week|later (?:today|tonight)|tonight i(?:'ll| will))\b/;
const TASTE = '(?:good|great|nice|ok|okay|fine|heavy|light|yummy|tasty|delicious|amazing|awesome|perfect|bad|awful|terrible|cold|hot|salty|too \\w+|so \\w+|very \\w+|really \\w+|spicy|sweet|bland|hard|tough|easy|brutal|killer|fun|late|early|filling|small|big|expensive|healthy|unhealthy|fresh|stale|undercooked|overcooked|\\d+ days old|not (?:good|great|nice|bad|tasty))';
const REMARK = new RegExp(`^(?:the |my |that |this |it |today's )*(?:[a-z' ]{0,30}\\s)?(?:was|were|is|are|tastes?|tasted|felt|looked)\\s+(?:just |a bit |pretty |quite |kinda )*${TASTE}$`);
const LIKES = /^(?:i\s+)?(?:really\s+|absolutely\s+|don't\s+|dont\s+|didn't\s+|didnt\s+|do not\s+|did not\s+|also\s+)*(?:love|loved|hate|hated|like|liked|enjoy|enjoyed|prefer|miss|can't stand|am allergic to|'m allergic to)\b/;
const NO_CHANGE = 'I haven’t changed anything.';

/** What food being considered would mean today: "2 samosas are about 520 kcal; you have 900 left." */
export function fits(q: string, s: State): string | null {
  // The "can" in "can I have a banana" isn't a tin of banana.
  const foods = foodsIn(q.replace(/\b(?:can|could|should|may|would|will|shall|might)\b/g, ' '));
  if (!foods.length) return null;
  const t = totals(foods);
  const eaten = dayTotals(s, dayKey());
  const left = s.goals.kcal - eaten.kcal;
  const after = left - t.kcal;
  const protein = s.goals.protein - eaten.protein - t.protein;
  const what = foods.length === 1 && !/s$/.test(foods[0].name) ? 'is' : 'are';
  return `${foodLine(foods).replace(/^./, (c) => c.toUpperCase())} ${what} about ${fmtNum(t.kcal)} kcal and ${t.protein} g protein. ${
    left <= 0
      ? `You’re already at today’s target, so it would put you ${fmtNum(-after)} kcal over.`
      : after >= 0
        ? `That fits: you’d have ${fmtNum(after)} kcal left${protein > 0 ? ` and ${protein} g protein to go` : ' and your protein covered'}.`
        : `You have ${fmtNum(left)} kcal left, so it would take you ${fmtNum(-after)} over. A smaller portion would fit.`
  }`;
}

/** Said, not asked for: the answer, or null when the message is a request or something to log. */
export function remark(text: string, s: State): Reply | null {
  const raw = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/[\s.!]+$/, '');
  const t = raw.replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:ok |okay )?(?:thanks|thank you|thx)(?: coach| so much)? (?=good ?night|gn|bye|see you)/, '');
  const q = ask(text);
  const named0 = foodsIn(q).length > 0;
  /** Without "actually," or "oh", which open remarks as well as corrections. */
  const plain = q.replace(/^(?:(?:actually|oh|no|wait|honestly|well)[\s,]+)+/, '');
  if (/\b(?:left|forgot)\b.*\b(?:at|in|on)\s+(?:the |my )?(?:home|fridge|office|car|table|counter|house|kitchen|gym|bag)\b/.test(q)) return { reply: `Noted. ${NO_CHANGE}` };
  if (/^if\b/.test(q)) return { reply: `${fits(q.replace(/^if (?:i )?(?:have|had|eat|ate|drink|drank)?/, ''), s) ?? 'That’s a “what if”, so I haven’t logged or changed anything.'}`.trim(), claude: true };
  if (/\b(?:stopped|quit|given up|gave up|avoid(?:ing)?)\b.*\b(?:eating|drinking|having)?\b/.test(q) && !/\d/.test(q) || /^(?:i )?(?:won't|will not|never|don't|do not) (?:eat|drink|have)\b/.test(plain)) return { reply: `Noted. ${NO_CHANGE}` };

  // Hello, thanks, help.
  if (/^(?:help|menu|commands|options|examples|what can (?:you|i) (?:do|say|ask)(?: (?:here|to you|you|with this))?|how (?:do|does) (?:this|it|you) work.*|how to use.*|what do you do)$/.test(t)) return { reply: HELP };
  if (/^(?:who|what) are you$|^are you (?:an? )?(?:ai|bot|human|real|person)$/.test(t)) return { reply: 'I’m Coach, the part of Pulse that keeps your log. I run on your phone and follow rules rather than AI. For advice, your own Claude can read your Pulse data.' };
  if (/^(?:hi+|hey+|hello|hiya|yo|namaste|good (?:morning|afternoon|evening)|gm|morning)(?: coach| there| pulse| mate| bro| dear| again)?$/.test(t)) {
    const eaten = dayTotals(s, dayKey());
    return { reply: eaten.kcal ? `Hi! You’re at ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal and ${eaten.protein} of ${s.goals.protein} g protein today. What’s next?` : 'Hi! Nothing’s logged yet today. What did you have, or what did you train?' };
  }
  if (/^(?:good ?night|gn|bye|see you|see ya|that's all|thats all|that's it|thats it)(?: coach| dear| mate| god bless| all)*$/.test(t)) {
    const eaten = dayTotals(s, dayKey());
    return { reply: eaten.kcal ? `Good night. Today: ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal, ${eaten.protein} of ${s.goals.protein} g protein.` : 'Good night. Nothing was logged today; you can still tell me tomorrow with “yesterday I had…”.' };
  }
  if (/^(?:thanks|thank you|thank u|thx|ty|cheers|ta|shukriya|dhanyavaad|ok|okay|alright|cool|great|nice|perfect|awesome|got it|good|wow|lol|haha|k|kk)(?: so much| a lot| coach| bro| man)?$/.test(t)) return { reply: 'Anytime.' };

  // "Don't delete lunch", "I don't want to remove anything".
  if (/^(?:no |please )*(?:i )?(?:don't|dont|do not|never|i don't want (?:to|you to)|i didn't (?:ask|want) (?:you )?to|stop)\s+(?:you\s+)?(?:delete|remove|clear|change|move|edit|touch|log|save|add|replace|undo|reset)\b/.test(q)) return { reply: `OK. ${NO_CHANGE}` };

  // Skipped meals and rest days: worth saying, nothing to store.
  const skipped = q.match(new RegExp(`^(?:i\\s+|i've\\s+)?(?:have\\s+|had\\s+)?(?:skipped|skipping|skip|missed|didn't (?:have|eat|get)|did not (?:have|eat)|haven't (?:had|eaten)|have not (?:had|eaten)|never (?:had|ate|eat|have)|not having|forgot(?: to (?:have|eat))?|no)\\s+(?:my |any |a )?(${SLOT_WORD})(?:\\s+(?:today|yet|yesterday|tonight|this morning))*$`));
  if (skipped) {
    const [slot] = slotsIn(skipped[1]);
    const date = dateIn(q) ?? dayKey();
    const there = s.meals.filter((m) => m.date === date && m.slot === slot);
    const name = slot.toLowerCase();
    if (there.length) return { reply: `Your ${name} for ${when(date)} has ${list(there.map((m) => foodLine(m.items)))}. Say “delete ${name}” if that’s wrong.` };
    const left = s.goals.kcal - dayTotals(s, dayKey()).kcal;
    return { reply: `OK, no ${name} ${when(date)}. ${left > 0 ? `You have ${fmtNum(left)} kcal and ${Math.max(0, s.goals.protein - dayTotals(s, dayKey()).protein)} g protein left for the rest of today.` : ''}`.trim() };
  }
  if (new RegExp(`^(?:i\\s+)?(?:didn't|couldn't|did not|could not)\\s+(?:finish|have all|eat all)\\b`).test(q)) return { reply: 'How much did you leave? For example “only half the rice” or “1 roti less”, and I’ll change it.' };
  const unlogged = /\bforgot to (?:log|add|enter|tell you|mention)\b/.test(q) && !foodsIn(q).length && !matchExercise(q);
  if (unlogged) return { reply: `No problem. What was it? For example “${dateIn(q) && dateIn(q) !== dayKey() ? 'yesterday I had ' : ''}2 rotis and dal${slotsIn(q)[0] ? ` for ${slotsIn(q)[0].toLowerCase()}` : ''}”.` };
  if (/^\d+(?:\.\d+)?$/.test(q)) return { reply: `${q} what? For example “${q} eggs” or “bench ${q} kg for 8”.` };
  if (/\b(?:tired|exhausted|sleepy|drained|no energy|sore|low energy)\b/.test(q) && !/\?$/.test(raw)) {
    const slept = s.health[dayKey()]?.sleepMin;
    return { reply: `${slept ? `You slept ${Math.floor(slept / 60)}h ${slept % 60}m last night. ` : ''}Keep today light: an easy walk, or your planned session with about a third fewer sets. If it lasts more than a week or two, it’s worth seeing a doctor.` };
  }
  if (/\b(?:hit|reached|met|missed|crossed|beat)\b.*\b(?:goal|target)s?\b/.test(q) && !/^(?:did|have|has|when|how)\b/.test(q)) {
    const eaten = dayTotals(s, dayKey());
    return { reply: `Today you’re at ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal and ${eaten.protein} of ${s.goals.protein} g protein. ${NO_CHANGE}` };
  }
  const ate = q.match(new RegExp(`^(?:i\\s+)?(?:just\\s+)?(?:had|ate|finished|having)\\s+(?:my |some )?(${SLOT_WORD})(?: today| now| already)*$`));
  if (ate) return { reply: `What did you have for ${slotsIn(ate[1])[0].toLowerCase()}? Just list it, such as “2 rotis, dal and curd”.` };
  if (/^(?:this|that|it|that's|it's|thats)(?: is| was| isn't| wasn't)?\s*(?:all )?(?:wrong|incorrect|not right|not correct|right not|a mistake)$|^(?:wrong|incorrect|wrong (?:meal|food|one|entry)|not right|mistake)$/.test(q)) return { reply: 'What should it be? For example “it was 2 eggs”, “that was breakfast” or “actually 60 kg”. “Undo” takes back the last change.' };
  if (/^(?:it's |its |today is |having |taking )?(?:a |my )?rest day\b|^(?:i )?(?:skipped|skipping|missed|missing|didn't go to|did not go to|no) (?:the |my )?(?:gym|workout|training|session)\b|^(?:i )?(?:didn't|did not|didnt) (?:work ?out|train|exercise|lift)\b/.test(q)) return { reply: 'Rest counts too. Your next planned session will be waiting in Train.' };
  if (/^(?:i )?(?:didn't|did not|didnt|haven't) (?:drink|drunk|have|had) (?:any |much |enough )?water\b|^no water\b|^(?:i )?forgot to drink/.test(q)) return { reply: 'Nothing added. When you have some, say “a glass of water”.' };
  if (/^(?:remind|notify|alert|ping|wake) me\b|\bset (?:a |an )?(?:reminder|alarm)\b/.test(q)) return { reply: 'I can’t send reminders. Your phone’s reminder app can, and I’ll be here when you want to log it.' };

  if (/^(?:i(?:'ve| have)? (?:got )?)?no (?:time|energy|mood|motivation)\b|^(?:too|so|super|very) (?:busy|lazy)\b|^(?:busy|hectic|long|tough|crazy|early) (?:day|flight|morning|shift)\b/.test(q) && !named0) return { reply: `Fair enough. A 10-minute walk still counts, and tomorrow is a new day. ${NO_CHANGE}` };
  if (/\b(?:serves|makes|feeds) \d+\b|\brecipe\b/.test(q) && !/\b(?:i|we) (?:had|ate)\b/.test(q)) return { reply: `That reads like a recipe, so I haven’t logged it. Tell me what you ate, such as “1 bowl${named0 ? ` of ${foodsIn(q)[0].name.toLowerCase()}` : ' of dal'}”.` };
  if (OTHERS.test(q)) return { reply: `I only keep your own log, so I left that out. If you had some too, say “I had…”. ${NO_CHANGE}` };

  // How they feel. Short, careful, and never a diagnosis.
  if (/\b(?:hurts?|hurting|pain|painful|injured|injury|pulled (?:a|my)|sprain(?:ed)?|dizzy|faint(?:ed)?|chest tightness)\b/.test(q)) return { reply: 'Stop anything that makes it hurt, and train around it only if that’s pain-free. If it’s sharp, getting worse or lasts more than a few days, see a doctor or physio. For chest pain, fainting or trouble breathing, get medical help now.', claude: true };
  if (/^(?:i(?:'m| am| feel| have|'ve got)?\s+)?(?:fe(?:el(?:ing)?|lt)\s+)?(?:a bit |so |very |really )*(?:sick|ill|unwell|fever|feverish|a cold|the flu|nauseous)\b(?!.*\b(?:g|kg|kcal)\b)/.test(q)) return { reply: 'Rest, drink plenty and eat what you can. Skip training until you feel normal for a day or two; a few days off costs you nothing. If it’s bad or not improving, see a doctor.' };
  if (/\bi(?:'ve| have)? (?:ate|eaten|had) (?:way |far |so )?too (?:much|many)\b|\boverate\b|\bbinged?\b/.test(` ${q}`) || /^(?:ate|had) (?:way )?too much\b/.test(q)) {
    const eaten = dayTotals(s, dayKey());
    return { reply: `It happens, and one day rarely matters. You’ve logged ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal today. No need to make up for it tomorrow; just carry on as planned.` };
  }

  const named = foodsIn(q);
  const training = !!matchExercise(q) || /\b(?:run|gym|train|workout|swim|walk|cycle)\b/.test(q);

  // Plans and wishes. Food in them gets its numbers, so the person can decide.
  if (!/^(?:should|will|would|could|can|may|might)\s+i\b|\?\s*$/.test(raw) && (PLAN.test(q) || (/^(?:i\s+)?/.test(q) && PLAN.test(raw))) && (named.length || training || /\b(?:eat|drink|have|water|food)\b/.test(q)) && !/\b(?:delete|remove|change|move|log|undo|weigh|goal|target|calories a day|weight)\b/.test(q)) {
    return { reply: `${fits(q, s) ?? ''} I only log what’s already happened, so tell me once ${named.length ? 'you’ve had it' : 'it’s done'}.`.trim() };
  }
  if (FUTURE.test(q) && !/\b(?:move|change|delete|remove)\b/.test(q) && !/^(?:what|how|which|can|should)/.test(q)) return { reply: `${fits(q, s) ?? ''} I log what’s already happened, not plans. Tell me once it’s done.`.trim() };

  // Opinions.
  if (LIKES.test(plain) && !new RegExp(NUM).test(q)) return { reply: `Good to know. ${NO_CHANGE}` };
  if (REMARK.test(plain) && !new RegExp(`\\b${NUM}\\s*(?:g|kg|kcal|ml|sets?|reps?)\\b`).test(q)) return { reply: /\b(?:bad|awful|terrible|hard|tough|brutal|cold|salty|stale|old|late|not)\b/.test(q) ? `Noted. ${NO_CHANGE}` : `Glad to hear it. ${NO_CHANGE}` };
  if (/^no (?:more )?[a-z ]+ (?:at home|left|in the (?:house|fridge)|for me|for now)$|^no more [a-z ]+$/.test(q)) return { reply: `OK. ${NO_CHANGE}` };
  if (named.length && !new RegExp(NUM).test(q) && /\b(?:is|are) (?:good|bad|healthy|unhealthy|high|low|rich|full)\b/.test(q)) return { reply: `I haven’t logged anything. Your own Claude can go into ${named[0].name.toLowerCase()} in more depth.`, claude: true };
  if (/^(?:not|i'm not|im not|i am not) (?:hungry|feeling it)$/.test(q)) return { reply: `Fair enough. ${NO_CHANGE}` };
  if (/^(?:i(?:'m| am)?\s+)?(?:at|in|going to|heading to|off to|reached|just reached) (?:the )?gym$/.test(q)) return { reply: 'Say “start my workout” and I’ll open today’s session, or just tell me your sets as you go.' };

  // Read from a watch or phone, not typed in.
  const steps = q.match(/\b(\d{3,6}) steps\b/);
  if (steps && !/\b(?:goal|target)\b/.test(q)) {
    const known = s.health[dateIn(q) ?? dayKey()]?.steps;
    return { reply: `Steps come from your connected health app, so I can’t add them here.${known ? ` It shows ${fmtNum(known)} for ${when(dateIn(q) ?? dayKey())}.` : ' You can connect one in Profile.'}` };
  }
  if (/^(?:i\s+)?(?:slept|sleep)\b(?!.*\?)/.test(q) && !/^sleep\??$/.test(q)) {
    const known = s.health[dayKey()]?.sleepMin;
    return { reply: `Sleep comes from your connected health app, so I can’t add it here.${known ? ' Ask “how did I sleep?” to see it.' : ' You can connect one in Profile.'}` };
  }
  if (/^(?:i(?:'ve| have)?\s+)?(?:lost|gained|dropped|put on)\s+\d+(?:\.\d+)?\s*(?:kgs?|kilos?|lbs?|pounds?)\b/.test(q)) {
    const last = s.weights.at(-1);
    return { reply: `${/gained|put on/.test(q) ? 'Noted' : 'Nice work'}. ${last ? `Your last weigh-in here was ${last.kg} kg, ${when(last.date)}. ` : ''}To log a new one, say “I weigh 74 kg”.` };
  }
  return null;
}
