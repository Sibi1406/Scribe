// Which words usually follow each other when people sign. It works like autocorrect: "college" (30%) or "nice" (3%)
// before "meet you" is almost surely "nice". Every sign Scribe knows can still win when the hands show it clearly.
//
// Scores come from the example phrases below (signs in ASL order). A name in {braces} stands for a whole group.
// Nothing here is learned from users and nothing leaves the laptop.

const GROUPS = {
  family: "mom dad brother grandma grandpa uncle aunt",
  person: "mom dad brother grandma grandpa uncle aunt friend teacher student boy girl man child person police fireman team",
  who: "me you hesheit weus",
  food: "food apple cereal carrot chocolate frenchfries icecream pizza snack nuts gum",
  drink: "water milk drink",
  animal: "animal cat dog bird cow horse pig duck fish lion tiger wolf zebra elephant giraffe frog mouse goose hen puppy kitty owl alligator bee bug donkey",
  place: "home store school college outside bedroom room farm there backyard pool",
  time: "today tomorrow yesterday now later morning night",
  feeling: "happy sad mad sick hungry thirsty sleepy fine busy ready hot good bad",
  thing: "book pen pencil computer radio lamp toy doll shirt shoe hat jacket jeans car boat bed table chair door",
  color: "red blue green yellow black white brown orange",
};

const PHRASES = `
hello | hello nice meet you | nice meet you | nice meet you again | hello minemy name | minemy name | your name what | what your name | hello how you | how you | me fine thankyou
hello team | hello friend | hello teacher | good morning | good morning team | good night | hello welcome | welcome | welcome team | welcome minemy home | bye thankyou | bye | bye friend | see you later | see you tomorrow | see you again
thankyou | thankyou you | thankyou help me | thankyou your help | please | please help | please help me | please wait | please listen | please look | please stop | please start | please again | again please | please sign again | please open | please close
me need help | you need help | help me please | can you help me | can help | me help you | weus help you | help please | need help | who help me | {person} help me | me need {thing} | me need {drink} | you need {drink}
sorry | sorry me late | me sorry | sorry me understand not | sorry me busy | sorry not | sorry again | me late | you late | late again
yes | no | yes please | no thankyou | yes me understand | me understand | me understand not | you understand | you understand me | understand yes | weus understand | me not understand | not understand | me know | me know not | you know | you know sign | who know
me agree | me agree you | me disagree | you agree | weus agree | you agree not | agree yes | me agree your idea | me disagree your idea | {who} agree | {who} disagree
good idea | nice idea | minemy idea | your idea good | me have idea | new idea | good idea thankyou | me like your idea | your idea | what your idea | share your idea | me share idea | bad idea
good work | your work good | nice work team | good work team | me work | me work today | weus work | weus work team | me finish work | work finish | finish work now | start work | me go work | work late | me busy work | work today | work tomorrow | work home | me work computer
meeting today | today meeting | meeting tomorrow | tomorrow meeting | meeting now | meeting start | start meeting | meeting finish | meeting late | weus have meeting | weus meeting today | meeting when | when meeting | next meeting | next meeting when | meeting again next week | good meeting | meeting change time | meeting time | important meeting | team meeting
new project | our project | project finish | weus start project | start new project | project start next week | project problem | discuss project | weus discuss project | today weus discuss project | today weus discuss new project | project plan | plan project | project good | project ready | minemy project | show your project | important project | team project
have problem | me have problem | problem what | what problem | no problem | computer problem | internet problem | internet bad | minemy internet bad | minemy computer problem | weus have problem | understand problem
me plan | our plan | new plan | change plan | plan change | what plan | plan good | next plan | weus need plan | me agree plan
me want | me want {food} | me want {drink} | me want learn | me want learn sign | me want learn sign language | you want | you want {food} | you want {drink} | you want what | what you want | me want go home | me want go {place} | me want sleep | me want talk | me want see you | me want ask | me want know
me like | me like {food} | me like you | me like {animal} | me like {color} | you like {food} | you like | {family} like {food} | me like sign | me like learn | me like not
what | what time | what time now | when | when you ready | when start | when finish | where | where you | where {thing} | where {person} | where {animal} | where {place} | who | who hesheit | who that | why | why late | why sad | why not | why you {feeling} | how | how many | how work | which | which {thing}
me ready | you ready | weus ready | ready yes | ready start | ready now | me not ready | me finish | you finish | finish now | me finish now | weus finish | not finish | finish
me {feeling} | you {feeling} | {person} {feeling} | hesheit {feeling} | me {feeling} now | me {feeling} today | you {feeling} yes | me not {feeling}
me go {place} | {person} go {place} | go {place} | go home now | weus go {place} | go there | weus go now | go store now | {family} go store | me go home | go outside | go bed | go sleep | go college
me student | you student | me teacher | hesheit teacher | hesheit student | me college student | me student college | minemy college | your college | minemy teacher | our teacher | {who} deaf | me deaf | you deaf | deaf person | deaf friend
sign language | learn sign language | me learn sign | me learn sign language | you sign | you know sign language | me sign | you sign good | sign again please | sign language important | me teacher sign language
minemy {family} | your {family} | minemy friend | your friend | our friend | minemy {thing} | your {thing} | our team | minemy team | your team | hesheit minemy friend | hesheit minemy {family} | minemy {animal} | your {animal}
{person} drink {drink} | {person} sleep | {person} sleep now | {person} read book | {person} cry | {person} smile | {person} talk | {person} wait | {person} hungry | {person} home | {person} work | {person} sick | {person} happy
drink {drink} | please drink {drink} | give me {drink} | give me {food} | give me please | please give me {drink} | give {person} {thing} | me drink {drink} | me have {food} | me have {animal} | {animal} hungry | {animal} sleep | {animal} drink water
{time} me work | {time} me go {place} | {time} weus meeting | {time} {person} go {place} | {time} me busy | {time} me see you | yesterday me sick | yesterday me go {place} | tomorrow me go {place} | tomorrow weus start | today me busy | today me happy | today good
next week | next year | next week meeting | next week weus start | next week test | me go next week | next year me finish college | week busy
send email | please send email | me send email | send me email | email me | you send email | email tomorrow | me send you | send now | send project | email important | me email you
share computer | please share | share please | me share | show me | please show me | me show you | show team | show project | weus share | share project | share email
ask | me ask you | ask teacher | please ask | ask me | answer | answer please | me answer | please answer | your answer | good answer | answer email
discuss | weus discuss | weus discuss again | discuss tomorrow | need discuss | weus need discuss | discuss problem | discuss plan | discuss idea
your opinion | your opinion what | what your opinion | minemy opinion | opinion | need your opinion | me want your opinion
important | important test | test tomorrow | test today | me have test | new test | test finish | test good
new computer | new technology | technology change | technology important | research | me research | our research | research project | me research sign language | research technology | new research | research finish | internet work not | computer work not
change | change time | please change | need change | me change | no change | change again | weus change plan
maybe | maybe tomorrow | maybe later | maybe yes | maybe no | maybe next week | not now | now | later | wait | wait please | wait me | stop | stop now | stop please | start now | start | start again | weus start | weus start now | please start meeting
congratulations | congratulations team | congratulations you | congratulations friend | more | more please | need more time | more time | me want more | more {food} | more {drink} | again
introduce | me introduce | me introduce minemy friend | please introduce | introduce team | me introduce minemy team | introduce yourself | please introduce yourself | introduce new student
me think | me think yes | me think good | me think not | think again | me think weus need change | you think what | what you think
listen | listen please | listen me | me hear not | me hear you | hear me | you hear me | can you hear me | me can not hear you | me can see you | can you see me | look | look there | look me | me see | me see you | see {animal} | talk | talk later | weus talk | weus talk later | weus talk tomorrow | me talk you | callonphone | callonphone me | me callonphone you | please callonphone {person} | callonphone tomorrow
me happy | me happy meet you | happy see you | happy you | me happy now | me sad | me sick | me sick today | me haveto go | haveto go now | me haveto go home | haveto work | haveto wait | me haveto finish | me have not
{thing} {color} | {animal} {color} | car {color} | open book | read book | me read | me read book | sun hot | hot outside | rain outside | rain today | snow outside | cloud | sun | moon night
morning | night | time | time now | time finish | all finish | all ready | all good | all understand | all happy | every morning | every week | every night | first | first time | before | after | after work | after meeting | before meeting
clean room | clean table | clean home | go potty | potty | nap now | child nap | wake up | wake now | {person} wake up | toothbrush tooth | tooth clean | hair wet | kiss {family} | hate | hate rain | cute {animal} | cute | pretty | pretty flower | flower pretty | tree green | airplane | ride horse | ride car | gift you | gift {family} | give gift | story | read story | good story | fall down | cut | find {thing} | me find {thing} | me find not | where minemy {thing} | dance | dance happy | jump | hide | noisy | quiet please | please quiet | loud | dry | dirty | shirt dirty | clean shirt | up | down | on | that | that good | same | me same | another | any | better | me better | me better now | can | me can | me can not | can not | will | me will go | me will help | if | because | because me sick | because rain | because busy | for you | for me | not | not good | not now | stay | stay home | please stay | make | make food | make plan | say | say again | please say again | say hello | say yes
`;

const START = "<s>", END = "</s>";

/** Scores "how likely is this word after that word" for the signs a model knows. */
export class Language {
  /** names = the signs of the model */
  constructor(names) {
    this.known = new Set(names); this.words = names.length;
    this.pair = new Map(); this.after = new Map(); this.single = new Map(); this.total = 0;
    const groups = Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [`{${k}}`, v.split(" ").filter((w) => this.known.has(w))]));
    for (const phrase of PHRASES.split(/[|\n]/).map((s) => s.trim()).filter(Boolean)) {
      const slots = phrase.split(/\s+/).map((w) => groups[w] ?? (this.known.has(w) ? [w] : null));
      if (slots.some((s) => !s?.length)) continue; // has a word this model doesn't know
      slots.unshift([START]); slots.push([END]);
      for (let i = 1; i < slots.length; i++) {
        const many = slots[i - 1].length * slots[i].length;
        for (const a of slots[i - 1]) for (const b of slots[i]) this._add(a, b, 1 / many ** 0.5); // a group counts a little more than one word
      }
    }
  }
  _add(a, b, n) {
    const k = a + " " + b;
    this.pair.set(k, (this.pair.get(k) ?? 0) + n); this.after.set(a, (this.after.get(a) ?? 0) + n);
    if (b !== END) { this.single.set(b, (this.single.get(b) ?? 0) + n); this.total += n; }
  }
  /** 0..1: how common the word is */
  common(w) { return ((this.single.get(w) ?? 0) + 0.5) / (this.total + 0.5 * this.words); }
  /** log of: how likely w comes after prev (prev = null at the start of a sentence, w = null for the end) */
  follow(prev, w) {
    const a = prev ?? START, b = w ?? END, n = this.after.get(a) ?? 0, seen = this.pair.get(a + " " + b) ?? 0;
    const alone = w === null ? 0.25 : this.common(w), trust = n / (n + 5); // little known about prev: use how common w is
    return Math.log(0.75 * trust * (seen / (n || 1)) + (1 - 0.75 * trust) * alone);
  }
}

/** The most likely row of words. signs = [{options: [[word, model score 0..1], ...]}, ...] in the order they were signed.
 *  weight = how much the neighbours count, against what the hands show; doubt = below about this score a sign is left out.
 *  lone = a word without neighbours needs at least this score: nothing else speaks for it.
 *  ended = the sentence is complete, so its last word must also fit at the end ("help me", not "help my").
 *  Returns one word or null (left out) per sign. */
export function bestRow(language, signs, { weight = 0.5, doubt = 0.2, lone = 0.4, ended = false } = {}) {
  const usual = -Math.log(language.words); // a word that is neither likely nor unlikely here
  let paths = [{ prev: null, score: 0, row: [] }];
  for (const { options } of signs) {
    const next = new Map();
    const keep = (p) => { const old = next.get(p.prev); if (!old || p.score > old.score) next.set(p.prev, p); };
    for (const p of paths) {
      keep({ ...p, score: p.score + Math.log(doubt), row: [...p.row, null] });
      for (const [w, s] of options) {
        if (w === p.prev) { keep({ ...p, score: p.score + Math.log(Math.max(s, doubt)), row: [...p.row, null] }); continue; } // the same sign again
        let near = language.follow(p.prev, w) - usual;
        if (p.prev === null) near = Math.min(0, near); // the start of a sentence can speak against a word, but not for it
        keep({ prev: w, score: p.score + Math.log(s + 1e-6) + weight * near, row: [...p.row, w] });
      }
    }
    paths = [...next.values()].sort((a, b) => b.score - a.score).slice(0, 60);
  }
  if (ended) for (const p of paths) p.score += weight * (language.follow(p.prev, null) - Math.log(0.25));
  const { row } = paths.reduce((a, b) => (b.score > a.score ? b : a));
  if (row.filter(Boolean).length > 1) { // an unsure sign that only repeats a word of this sentence adds nothing ("please help please")
    const score = (i) => signs[i].options.find(([w]) => w === row[i])[1];
    const repeats = (w, i) => row.some((v, k) => v === w && k !== i && (score(k) > score(i) || (score(k) === score(i) && k < i)));
    // PLEASE and SORRY use a hand on the chest too: an unsure MY right before or after them is a part of them
    const beside = (i) => [row.slice(0, i).filter(Boolean).at(-1), row.slice(i + 1).find(Boolean)];
    const partOf = (w, i) => w === "minemy" && beside(i).some((v) => v === "please" || v === "sorry");
    return row.map((w, i) => (w && score(i) < lone && (repeats(w, i) || partOf(w, i)) ? null : w));
  }
  // no neighbours: only what the hands show counts, so rare signs have the same chance as common ones
  // the same sign tried again and again counts together: 3 tries of 20% are better than one
  const tries = new Map();
  for (const { options: [first] } of signs) if (first) tries.set(first[0], 1 - (1 - (tries.get(first[0]) ?? 0)) * (1 - first[1]));
  const [word, sure] = [...tries].sort((a, b) => b[1] - a[1])[0] ?? [null, 0], at = signs.findIndex(({ options }) => options[0]?.[0] === word);
  return signs.map((_, i) => (i === at && sure >= lone ? word : null));
}

// MY (flat hand on the chest) and ME (a finger pointing at the chest) are easy to mix up, for people and for the model.
const DOING = new Set("understand know need want like agree disagree think can learn go see hear listen ask have haveto ready busy happy sad sick hungry thirsty".split(" "));
const TO_SOMEONE = new Set("help show ask answer listen hear see give email callonphone meet wait like".split(" "));
/** "my understand" -> "me understand", "help my" (at the end) -> "help me". ended = the sentence is complete. */
export function meOrMy(words, ended = false) {
  return words.map((w, i) => w === "minemy" && (DOING.has(words[i + 1]) || (ended && i > 0 && i === words.length - 1 && TO_SOMEONE.has(words[i - 1]))) ? "me" : w);
}
