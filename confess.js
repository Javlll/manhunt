// Confession Cam questions. Rule (Javi, Dec 21): the question has to be clear right away, so nobody wonders what it's asking.
// Either name a friend or tell on yourself. No acting, no "describe", no "pretend". * = from Javi's friend.
export const Q = {
  hider: [
    'Rate your hiding spot 1 out of 10', // *
    'Which seeker are you most scared of?',
    'Who\'s getting caught next?',
    'What\'s the creepiest thing you\'ve heard out here?',
    'Who would you snitch on to stay free?',
  ],
  seeker: [
    'Who are you hunting first?', // *
    'Who\'s the easiest person to catch?',
    'Who do you want to catch the most?',
    'Who talks the most trash?',
    'Which seeker is the laziest?',
  ],
  anyone: [
    'Who\'s the worst hider?', // *
    'Who here is the worst driver?',
    'Who here dies first in a zombie movie?',
    'Who here can\'t keep a secret?',
    'Who here is always late?',
    'Who here takes forever to text back?',
    'Who here would you never let cook for you?',
    'Who here would you call if you got arrested?',
    'What\'s the last lie you told?',
    'What\'s the most embarrassing thing you did this year?',
    'What\'s the worst haircut you ever had?',
    'What\'s the worst gift you ever got?',
    'What\'s the dumbest thing you ever bought?',
    'What\'s the grossest thing you ever ate?',
    'What\'s the pettiest thing you ever did?',
    'What\'s the dumbest thing you did for a crush?',
    'What\'s your weirdest habit?',
    'What\'s your dumbest fear?',
    'What song do you secretly love?',
    'What did you get away with as a kid?',
  ],
  jail: [
    'Who do you blame for this?', // *
    'Why should we let you out?', // * (was "Plead your case")
    'How did you get caught?',
    'Which teammate won\'t come save you?',
    'Who should be in jail instead of you?',
    'Talk trash to the person who caught you',
    'Who would you snitch on to get out?',
    'Who\'s getting caught next?',
    'What did you always get in trouble for as a kid?',
    'What are you doing first when you get out?',
  ],
};
// hiders never get a loud one
export const DARES = {
  hider: ['Whisper Jingle Bells', 'Make your ugliest face for 10 seconds', 'Fake cry with no sound', 'Copy someone here with no talking. We\'ll guess who', 'Do an evil laugh with no sound'],
  seeker: ['Sing Jingle Bells', 'Do your best evil laugh', 'Show us your best dance move', 'Do an impression of someone here. We\'ll guess who', 'Talk like Santa for 10 seconds'],
  jail: ['Sing Jingle Bells REALLY loud', 'Fake cry for 10 seconds', 'Do 10 push-ups', 'Beg to get out', 'Do an impression of the person who caught you'],
};
export const QCOUNT = Object.values(Q).reduce((a, l) => a + l.length, 0);

// no repeats per phone until a list runs out
const mem = {};
function draw(list, key) {
  let left = mem[key];
  try { left = JSON.parse(localStorage.getItem('mh-cq-' + key) || 'null') || left; } catch (e) {}
  left = (left || []).filter((t) => list.includes(t));
  if (!left.length) left = [...list];
  const t = left.splice(Math.floor(Math.random() * left.length), 1)[0];
  mem[key] = left;
  try { localStorage.setItem('mh-cq-' + key, JSON.stringify(left)); } catch (e) {}
  return t;
}
// role: 'hider' | 'seeker' (re-rolls) | 'jail'. Those are the only two times there's a video.
export function question(role) {
  if (role === 'jail') return draw(Q.jail, 'jail');
  return Math.random() < 0.3 ? draw(Q[role], role) : draw(Q.anyone, 'anyone');
}
export const dare = (role) => draw(DARES[role] || DARES.seeker, 'd-' + role);
