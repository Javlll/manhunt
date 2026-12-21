// The funny face you have to make for every selfie. Shown before the camera, above the camera,
// and under the photo in the album. All silent on purpose, so nobody gives away a hiding spot.
export const FACES = [
  ['😳🚪', 'Your mom just walked in. Act sober'],
  ['📱💀', 'You texted your ex. It says Read'],
  ['🤢🥃', 'You just smelled last weekend\'s tequila'],
  ['🦌🔦', 'Deer in headlights, but it\'s Santa\'s sleigh'],
  ['🍗😭', 'You want Chick-fil-A. It\'s Sunday'],
  ['😏🤧', 'Your sexiest face, but you have to sneeze'],
  ['🐟💋', 'Fish lips. Fully committed'],
  ['💸😱', 'You just checked your bank account'],
  ['🪪🥴', 'Your driver\'s license photo'],
  ['🎁🧦', 'Grandma got you socks. Act like you love them'],
  ['😈🎄', 'Villain who just stole Christmas'],
  ['🌶️🔥', 'You said you could handle spicy. You can\'t'],
  ['😴🤤', 'Asleep in class with your mouth open'],
  ['🍋😖', 'You just bit a whole lemon'],
  ['🫣🛏️', 'You walked in on something you can\'t unsee'],
  ['🐶🍕', 'Puppy begging for the last slice of pizza'],
  ['👶😡', 'Baby who just got told no'],
  ['🦖👃', 'T. rex who can\'t reach his itchy nose'],
  ['🤥🍪', 'Somebody ate the last cookie. It was you'],
  ['🎤💔', 'The saddest part of a breakup song'],
  ['👀👃', 'Cross your eyes and flare your nose'],
  ['🧊🥶', 'Someone just put ice down your back'],
  ['👋😬', 'You waved back. They weren\'t waving at you'],
  ['🤡🦗', 'You laughed at your own joke. Nobody else did'],
  ['🐐😱', 'Screaming goat, but on mute'],
  ['🤓☝️', 'Um, actually...'],
  ['💅🙄', 'You\'re too good for this party'],
  ['👻😨', 'A ghost just said your full name'],
  ['🦆🤳', 'Duck face, straight out of 2012'],
  ['🏆😭', 'You won an Oscar and you\'re ugly crying'],
  ['🏋️😤', 'Gym bro lifting way too much'],
  ['📸😑', 'School picture day and you blinked'],
  ['🧟💤', 'Zombie who just woke up from a nap'],
  ['🚽😮‍💨', 'You finally found a bathroom'],
  ['🦝🗑️', 'Raccoon caught in the trash'],
  ['👴📱', 'Grandpa taking his very first selfie'],
  ['🌮😍', 'The way you look at tacos'],
  ['🕵️🥸', 'You\'re undercover. Nobody can know'],
  ['🐸☕', 'You know the tea and you\'re dying to tell'],
  ['🎢😵', 'Top of the roller coaster, right before the drop'],
  ['👨‍🍳🌯', 'Fancy chef tasting a gas station burrito'],
  ['🧘🔥', 'Totally calm. Everything is on fire'],
  ['🐱🛁', 'Cat that just got a bath'],
  ['🤳🥞', 'Give yourself as many chins as you can'],
  ['👅👃', 'Try to lick your own nose'],
  ['🎂😐', 'Everybody\'s singing you happy birthday'],
  ['🤨🛒', 'Mom at the store: "Wait till we get home"'],
  ['🎅🥛', 'Santa after 400 million cookies'],
  ['🧝📦', 'Elf who just got fired'],
  ['🐿️🥜', 'Squirrel with way too many nuts in its cheeks'],
];
// every phone goes through its own shuffled deck, so nobody gets the same face twice until all 50 are used
let mem = null;
export function nextFace(code) {
  let d = mem;
  try { d = JSON.parse(localStorage.getItem('mh-faces') || 'null') || d; } catch (e) {}
  if (!d || d.code !== code || !d.left?.length) {
    const left = FACES.map((_, i) => i);
    for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
    d = { code, left };
  }
  const i = d.left.pop();
  mem = d;
  try { localStorage.setItem('mh-faces', JSON.stringify(d)); } catch (e) {}
  const [e, t] = FACES[i] || FACES[0];
  return { e, t };
}
