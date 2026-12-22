// The AI picker: Google's Gemini watches each video, writes down what was said, and scores how funny it is.
// Runs on the phone that's hosting (or playing the reel), between rounds. Never during one.
// Uses its own copy of Firebase (newer version than the game), so nothing here can break the game.
import { firebaseConfig } from './firebase-config.js?v=57';

const V = '13.5.1', MODELS = ['gemini-3.8-flash', 'gemini-4-hydrogen'];
const lib = (n) => import(`https://www.gstatic.com/firebasejs/${V}/firebase-${n}.js`);

let ready = null;
// key = reCAPTCHA Enterprise key for javlll.github.io (public, like the config). It lives in rooms/SETTINGS/ai, which is also the on/off switch
async function setup(key) {
  const [appM, authM, chkM, aiM] = await Promise.all([lib('app'), lib('auth'), lib('app-check'), lib('ai')]);
  const app = appM.initializeApp(firebaseConfig, 'judge');
  chkM.initializeAppCheck(app, { provider: new chkM.ReCaptchaEnterpriseProvider(key), isTokenAutoRefreshEnabled: true });
  await authM.signInAnonymously(authM.getAuth(app));
  const ai = aiM.getAI(app, { backend: new aiM.AgentPlatformBackend('global') });
  const S = aiM.Schema, schema = S.object({ properties: { said: S.string(), why: S.string(), funny: S.number(), serious: S.boolean() } });
  return MODELS.map((model) => aiM.getGenerativeModel(ai, { model, generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.4 } }));
}

const PROMPT = (c) => `You are picking clips for a highlight reel. A group of close adult friends is playing manhunt at night in a park, and they will all watch the reel together right after. You want the clips that make the whole room laugh.
In this clip ${c.name || 'a player'} is ${c.kind === 'jail' ? 'stuck in jail, trying to get out' : c.role === 'seeker' ? 'a seeker' : 'hiding, so they may be whispering'}. The ${c.type === 'dare' ? 'dare' : 'question'} was: "${c.q || ''}"
Watch and listen to all of it. The picture will often be dark. That is normal, do not take points off for it.
said: exactly what they say, up to 60 words. Empty if you can't hear any words.
funny: 0 to 10. 9-10 = everyone screams laughing: a wild story, a savage roast of a friend, a perfect punchline, total chaos. 6-8 = really funny: a good confession, a great face, cracking up. 3-5 = okay, a normal answer. 0-2 = nothing happens, can't hear anything, one boring word, or recorded by accident.
why: under 10 words, what makes it funny or not.
serious: true only if they seem truly hurt or upset, or share something private and painful that is not a joke.`;

// one video -> { funny, said, why, serious }
export async function judge(clip, key) {
  const models = await (ready = ready || setup(key).catch((e) => { ready = null; throw e; }));
  const part = { type: 'fileData', fileData: { mimeType: (clip.mime || 'video/mp4').split(';')[0], fileUri: `gs://${firebaseConfig.storageBucket}/${clip.path}` } };
  let err;
  for (const m of models) {
    try {
      const r = await m.generateContent([part, { type: 'text', text: PROMPT(clip) }]), x = JSON.parse(r.response.text());
      return { funny: Math.max(0, Math.min(10, Math.round((+x.funny || 0) * 10) / 10)), said: String(x.said || '').slice(0, 500), why: String(x.why || '').slice(0, 90), serious: x.serious === true };
    } catch (e) { err = e; if (!/404|not.?found|429|quota|503|overloaded|unavailable/i.test(`${e?.message} ${e?.customErrorData?.status}`)) break; }
  }
  throw err;
}
