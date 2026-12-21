// Confession Cam prompts, in the style of the ones Javi's friend wrote (hers are marked with *).
// 50 questions + dares. Short, about the game, and mostly about roasting your friends.
export const Q = {
  hider: [
    'Rate your hiding spot 1 out of 10 and defend it', // *
    'Who\'s getting caught before you?',
    'Who would you sell out to stay free?',
    'What\'s your escape plan if a seeker shows up right now?',
    'How scared are you right now, 1 out of 10? Be honest',
    'Sell us your hiding spot like a real estate agent',
    'What\'s the dumbest thing you\'ve heard while hiding?',
    'Which seeker are you most scared of?',
    'Where would you hide if you had zero shame?',
    'Whisper your last words, just in case',
  ],
  seeker: [
    'Who are you hunting first?', // *
    'Who\'s the easiest person to catch tonight?',
    'Describe your hunting style in 3 words',
    'Which hider talks the most trash? Answer them right now',
    'Who\'s out here secretly scared of the dark?',
    'Give the hiders your best villain speech',
    'Which seeker is carrying the team, and who\'s just going for a walk?',
    'Where\'s the first place you\'d check for your best friend?',
    'If you catch nobody this round, what\'s your excuse?',
    'Rate the other seekers 1 out of 10',
  ],
  anyone: [
    'Who\'s the worst hider?', // *
    'Who\'s most likely to trip over nothing tonight?',
    'Who\'s the loudest person in this park?',
    'If this was a horror movie, who goes first?',
    'Who would fake an injury to win this?',
    'Who\'s taking this game way too seriously?',
    'Who\'s cheating? Show us your evidence',
    'Who\'s most likely to get lost walking back to the play structure?',
    'Give your last perk a one-star review',
    'Who\'s the MVP tonight, and why is it you?',
    'Which two people here would be the worst team?',
    'Who should be in charge of absolutely nothing tonight?',
  ],
  rescued: [
    'Give a thank you speech', // *
    'Rate your rescue 1 out of 10',
    'What do you owe the person who saved you?',
    'What was jail like? Tell the children',
    'Would you have gone back for them? Be honest',
    'Give your rescuer a superhero name',
  ],
  jail: [
    'Who do you blame for this?', // *
    'Plead your case', // *
    'Tell us exactly how you got caught',
    'Give this jail a Yelp review',
    'Which teammate is NOT coming to save you?',
    'Beg for your freedom. Make it dramatic',
    'Who should be in here instead of you?',
    'Make your one phone call',
    'Talk trash to the seeker who caught you',
    'Apologize to your team',
    'What are you doing first when you get out?',
    'What did you do to deserve this?',
  ],
};
// `loud` dares never go to someone who's hiding
export const DARES = {
  hider: ['Do a slow motion evil laugh, on mute', 'Whisper a Christmas song for 20 seconds', 'Act out getting caught, in slow motion', 'Give a weather report, but whisper it', 'Do your best impression of a tree'],
  seeker: ['Do a slow motion evil laugh', 'Sing a Christmas song for 20 seconds', 'Do an impression of someone here. Don\'t say who', 'Give yourself a movie trailer voice-over', 'Do your best action movie walk'],
  jail: ['Sing Jingle Bells REALLY loud', 'Sing a Christmas song for 20 seconds', 'Do a slow motion evil laugh', 'Cry for the judge like you\'re winning an Oscar', 'Do a prison workout'],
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
// role: 'hider' | 'seeker' | 'jail'. Just got rescued this round? You get a rescue question first.
export function question(role, rescued) {
  if (role === 'jail') return draw(Q.jail, 'jail');
  if (rescued) return draw(Q.rescued, 'rescued');
  return Math.random() < 0.6 ? draw(Q[role], role) : draw(Q.anyone, 'anyone');
}
export const dare = (role) => draw(DARES[role] || DARES.seeker, 'd-' + role);
