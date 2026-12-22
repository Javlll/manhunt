// The face you have to make for every selfie. Shown before the camera, above the camera, and under the photo in the album.
// Rule: you should get it in one second. A face, an animal, or something everybody has felt. All silent, so nobody gives away a spot.
export const FACES = [
  ['🤳🥞', 'Give us your biggest double chin'],
  ['🌮😍', 'The way you look at tacos'],
  ['🐟💋', 'Fish lips'],
  ['👀👃', 'Cross your eyes'],
  ['👅👃', 'Try to lick your own nose'],
  ['🦆💅', 'Duck face'],
  ['🍋😖', 'You just bit a lemon'],
  ['🌶️🥵', 'You just ate the hottest wing ever'],
  ['😴🤤', 'Fast asleep with your mouth wide open'],
  ['👻😱', 'You just saw a ghost'],
  ['👶😭', 'Crying baby'],
  ['🐂😤', 'Angry bull'],
  ['🤧💥', 'Right before a huge sneeze'],
  ['🥶🧊', 'You are freezing cold'],
  ['🧦🤢', 'You just smelled a stinky sock'],
  ['😏🔥', 'Your best flirty face'],
  ['🤪🏆', 'The ugliest face you can make'],
  ['😁🦷', 'Show us every single tooth'],
  ['🐡😮', 'Puff your cheeks out as big as you can'],
  ['🤨🕵️', 'Raise one eyebrow'],
  ['🧟🌙', 'Zombie'],
  ['🧛🦇', 'Vampire'],
  ['🐶🥺', 'Puppy eyes'],
  ['😾🐈', 'Grumpy cat'],
  ['🐵🍌', 'Monkey face'],
  ['🐿️🥜', 'Squirrel with full cheeks'],
  ['🦁😮', 'Lion roaring, but on mute'],
  ['🎅😂', 'Santa laughing'],
  ['🧝😲', 'Way too excited elf'],
  ['🪪😐', 'Your driver\'s license photo'],
  ['📸😌', 'You blinked in the photo'],
  ['🏋️😣', 'Lifting something way too heavy'],
  ['🎢😱', 'First drop on a roller coaster'],
  ['🤑💰', 'You just won the lottery'],
  ['💸😩', 'You just lost your wallet'],
  ['🪫😳', 'Your phone just hit 1%'],
  ['😎❄️', 'Too cool for this game'],
  ['🌀🥴', 'You just spun around 20 times'],
  ['😈🦹', 'Evil villain'],
  ['🤡🎈', 'Creepy clown smile'],
  ['👴📱', 'Grandpa trying to read a text'],
  ['🍕🤤', 'Somebody just walked in with pizza'],
  ['🥱🛏️', 'The biggest yawn ever'],
  ['🤭🤐', 'Trying so hard not to laugh'],
  ['😇👼', 'Perfect little angel'],
  ['🙄💅', 'The biggest eye roll of your life'],
  ['🤓📚', 'Biggest nerd in the school'],
  ['🏆😭', 'Ugly crying because you won'],
  ['🦖🦴', 'Dinosaur'],
  ['🗿😶', 'Statue. No feelings at all'],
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
