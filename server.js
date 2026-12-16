import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';
const HOST_IDS = new Set((process.env.HOST_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(Boolean));
const ALLOW_DEMO = String(process.env.ALLOW_DEMO || 'true').toLowerCase() !== 'false';
const SCORES_FILE = path.join(__dirname, 'data', 'scores.json');

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const THEMES = {
  inflation: { label: 'Inflation', icon: '🌡️' },
  emploi: { label: 'Emploi US', icon: '💼' },
  banque: { label: 'Banque centrale', icon: '🏛️' },
  pmi: { label: 'PMI', icon: '🏭' },
  chomage: { label: 'Chômage', icon: '📋' },
  calme: { label: 'Journée calme', icon: '☕' }
};

const QUESTIONS = {
  inflation: [
    { q: 'Une inflation plus forte que prévu peut pousser une banque centrale à…', choices: ['Rester prudente sur les baisses de taux', 'Baisser ses taux immédiatement', 'Arrêter de publier ses décisions', 'Fixer le prix des actions'], answer: 0, explain: 'Une inflation élevée rend généralement les baisses de taux plus délicates. Le marché regarde ensuite les prochaines données et le discours officiel.' },
    { q: 'Que signifie « inflation core » ?', choices: ['Inflation hors alimentation et énergie', 'Inflation uniquement alimentaire', 'Inflation du mois précédent', 'Inflation des salaires uniquement'], answer: 0, explain: 'Le core retire souvent alimentation et énergie, plus volatiles, pour mieux lire la tendance de fond.' },
    { q: 'Avant une annonce d’inflation, le réflexe le plus sain est de…', choices: ['Vérifier son plan et son risque', 'Augmenter la taille au hasard', 'Ignorer l’horaire', 'Suivre le premier avis du chat'], answer: 0, explain: 'On prépare l’horaire, les scénarios et le risque avant la publication. Aucune direction n’est garantie.' }
  ],
  emploi: [
    { q: 'Le rapport emploi US le plus suivi s’appelle souvent…', choices: ['NFP', 'PMI', 'CPI', 'PIB'], answer: 0, explain: 'NFP signifie Non-Farm Payrolls : créations d’emplois hors agriculture.' },
    { q: 'Un NFP très supérieur aux attentes peut d’abord faire réagir…', choices: ['Le dollar et les taux', 'Uniquement la météo', 'Les horaires de Bourse', 'Le prix du café'], answer: 0, explain: 'Emploi, salaires et chômage peuvent modifier les anticipations de taux, donc le dollar et les indices.' },
    { q: 'Pourquoi le taux de chômage compte-t-il autant que les créations d’emplois ?', choices: ['Il donne une autre lecture du marché du travail', 'Il remplace toutes les autres données', 'Il indique le sens garanti du marché', 'Il ne concerne que les entreprises cotées'], answer: 0, explain: 'Les composantes peuvent raconter des histoires différentes : il faut lire l’ensemble, pas un seul chiffre.' }
  ],
  banque: [
    { q: 'Lors d’une décision de banque centrale, le marché écoute surtout…', choices: ['Le taux et le ton du discours', 'La couleur du pupitre', 'Le nombre de journalistes', 'Uniquement le titre de l’article'], answer: 0, explain: 'La décision compte, mais les indications sur la suite comptent souvent autant.' },
    { q: 'Un ton « hawkish » signifie plutôt…', choices: ['Priorité à la lutte contre l’inflation', 'Envie de baisser vite les taux', 'Aucun avis sur l’économie', 'Fermeture des marchés'], answer: 0, explain: 'Hawkish = plutôt restrictif. Dovish = plutôt accommodant.' },
    { q: 'Si la décision est exactement celle attendue, le marché peut quand même bouger à cause…', choices: ['Des prévisions et de la conférence', 'Du calendrier des vacances', 'Du nom de la salle', 'De rien, jamais'], answer: 0, explain: 'Les prévisions, le vote et les réponses aux questions peuvent changer les anticipations.' }
  ],
  pmi: [
    { q: 'Un PMI au-dessus de 50 indique généralement…', choices: ['Une expansion de l’activité', 'Une contraction certaine', 'Une inflation à zéro', 'Une hausse garantie des indices'], answer: 0, explain: 'Au-dessus de 50 : expansion dans l’enquête. En dessous : contraction. Ce n’est pas une garantie de direction.' },
    { q: 'PMI manufacturier et PMI des services mesurent…', choices: ['Deux secteurs différents', 'La même chose deux fois', 'Uniquement les exportations', 'Les taux d’intérêt'], answer: 0, explain: 'Usines d’un côté, services de l’autre : les deux lectures peuvent diverger.' },
    { q: 'Un PMI « flash » est…', choices: ['Une estimation préliminaire', 'Le chiffre définitif', 'Un sondage du chat', 'Une décision de taux'], answer: 0, explain: 'Le flash arrive plus tôt, puis il peut être révisé lors de la publication finale.' }
  ],
  chomage: [
    { q: 'Les inscriptions hebdomadaires au chômage aux États-Unis donnent une idée…', choices: ['Des nouvelles demandes d’allocations', 'Du PIB annuel', 'Des stocks de pétrole', 'Des ventes au détail'], answer: 0, explain: 'C’est un indicateur hebdomadaire du marché du travail, parfois volatil d’une semaine à l’autre.' },
    { q: 'Une moyenne sur quatre semaines sert surtout à…', choices: ['Lisser les variations hebdomadaires', 'Cacher les mauvais chiffres', 'Prédire le prochain taux', 'Remplacer le NFP'], answer: 0, explain: 'La moyenne mobile aide à distinguer une tendance d’un bruit ponctuel.' },
    { q: 'Face à un chiffre de chômage surprenant, il vaut mieux…', choices: ['Le croiser avec les autres données emploi', 'Conclure en une seconde', 'Oublier son plan', 'Changer de style immédiatement'], answer: 0, explain: 'Un seul indicateur ne suffit pas : contexte, révisions et autres données comptent.' }
  ],
  calme: [
    { q: 'Un jour sans grosse annonce, le premier travail du matin est de…', choices: ['Relire son plan et ses niveaux', 'Forcer un trade pour s’occuper', 'Ignorer le calendrier', 'Copier le voisin'], answer: 0, explain: 'Journée calme ne veut pas dire journée sans préparation.' },
    { q: 'Le journal de trading sert notamment à…', choices: ['Repérer ses habitudes et ses erreurs récurrentes', 'Garantir le prochain gain', 'Remplacer la gestion du risque', 'Éviter toute relecture'], answer: 0, explain: 'Noter contexte, exécution et état d’esprit aide à progresser avec des faits.' },
    { q: 'La phrase la plus juste avant l’ouverture ?', choices: ['Je sais ce que je cherche, sinon j’attends', 'Je dois trader coûte que coûte', 'Le marché me doit un mouvement', 'Plus c’est gros, mieux c’est'], answer: 0, explain: 'Attendre une configuration claire fait partie du travail, quel que soit le style.' }
  ]
};

const POLL_CATEGORIES = ['Très bonne', 'Positive', 'Neutre / pas de trade', 'Négative', 'Journée difficile'];

// Annonces économiques du jour (Forex Factory, flux hebdomadaire public).
// On ne garde que l'orange (Medium) et le rouge (High), heures de Paris.
const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const CALENDAR_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'CHF']);
let calendarCache = { fetchedAt: 0, events: [], error: null };

function parisDay(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function parisTime(date) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(date).replace(':', 'h');
}
function themeForEvent(title) {
  const t = title.toLowerCase();
  if (/(cpi|inflation|ppi|pce)/.test(t)) return 'inflation';
  if (/(non-farm|payroll|employment|earnings|adp|jolts)/.test(t)) return 'emploi';
  if (/(pmi|manufacturing index|services index)/.test(t)) return 'pmi';
  if (/(rate|fomc|ecb|boe|boj|federal funds|lagarde|powell|monetary|press conference)/.test(t)) return 'banque';
  if (/unemployment|jobless|claimant/.test(t)) return 'chomage';
  return 'calme';
}
async function refreshCalendar(force = false) {
  if (!force && Date.now() - calendarCache.fetchedAt < 6 * 3600 * 1000) return calendarCache;
  try {
    const res = await fetch(CALENDAR_URL, { headers: { 'User-Agent': 'GoodMorningXeilos/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    const today = parisDay(new Date());
    const events = raw
      .filter(e => ['High', 'Medium'].includes(e.impact) && CALENDAR_CURRENCIES.has(e.country))
      .map(e => ({ ...e, when: new Date(e.date) }))
      .filter(e => !Number.isNaN(e.when) && parisDay(e.when) === today)
      .sort((a, b) => a.when - b.when)
      .map(e => ({
        time: parisTime(e.when),
        currency: e.country,
        title: e.title,
        impact: e.impact === 'High' ? 'rouge' : 'orange',
        forecast: e.forecast || '',
        previous: e.previous || '',
        theme: themeForEvent(e.title)
      }));
    calendarCache = { fetchedAt: Date.now(), events, error: null };
  } catch (error) {
    console.error('Calendrier économique indisponible', error.message);
    calendarCache = { ...calendarCache, fetchedAt: Date.now(), error: 'Calendrier indisponible pour le moment.' };
  }
  return calendarCache;
}
refreshCalendar();
setInterval(() => refreshCalendar(), 6 * 3600 * 1000).unref?.();


let store = { users: {}, polls: {} };
try {
  store = { ...store, ...JSON.parse(await fs.readFile(SCORES_FILE, 'utf8')) };
} catch { /* premier lancement */ }

let saveTimer;
function saveStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await fs.mkdir(path.dirname(SCORES_FILE), { recursive: true });
    const tmp = `${SCORES_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(store, null, 2));
    await fs.rename(tmp, SCORES_FILE);
  }, 150);
}

const sessions = new Map(); // token -> { user, roomId, role, lastSeen }
const rooms = new Map();

function getRoom(roomId) {
  const id = String(roomId || 'demo').slice(0, 120);
  if (!rooms.has(id)) {
    rooms.set(id, {
      id,
      theme: 'inflation',
      announcement: '',
      questionIndex: 0,
      phase: 'idle', // idle | question | revealed | poll
      deadline: null,
      answers: new Map(),
      scored: false,
      pollMode: new Date().getDay() === 5 ? 'week' : 'yesterday',
      pollOpen: false,
      pollVotes: new Map(),
      hostId: null
    });
  }
  return rooms.get(id);
}

function publicUser(user) {
  return { id: user.id, name: user.name, avatar: user.avatar || null };
}

function createSession(user, roomId, wantsHost) {
  const room = getRoom(roomId);
  let role = 'student';
  if (HOST_IDS.size) role = HOST_IDS.has(String(user.id)) ? 'host' : 'student';
  else if (wantsHost || !room.hostId) role = 'host';
  if (role === 'host') room.hostId = user.id;

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { user, roomId: room.id, role, lastSeen: Date.now() });
  if (!store.users[user.id]) store.users[user.id] = { name: user.name, points: 0, answered: 0, correct: 0, demo: String(user.id).startsWith('demo:'), lastSeen: new Date().toISOString() };
  store.users[user.id].name = user.name;
  store.users[user.id].lastSeen = new Date().toISOString();
  saveStore();
  return { token, role, roomId: room.id, user: publicUser(user) };
}

function auth(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const session = sessions.get(token);
  if (!session) return res.status(401).json({ error: 'Session expirée, relance l’activité.' });
  session.lastSeen = Date.now();
  req.session = session;
  req.room = getRoom(session.roomId);
  next();
}
function hostOnly(req, res, next) {
  if (req.session.role !== 'host') return res.status(403).json({ error: 'Réservé à l’animateur.' });
  next();
}

function leaderboard(demo) {
  return Object.entries(store.users)
    .filter(([id, u]) => Boolean(u.demo ?? String(id).startsWith('demo:')) === Boolean(demo))
    .map(([id, u]) => ({ id, name: u.name, points: u.points || 0, answered: u.answered || 0, correct: u.correct || 0 }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name))
    .slice(0, 20);
}

function scoreRoom(room) {
  if (room.phase === 'question' && !room.scored) {
    const question = QUESTIONS[room.theme][room.questionIndex];
    for (const [userId, choice] of room.answers.entries()) {
      const known = [...sessions.values()].find(s2 => s2.user.id === userId);
      const entry = store.users[userId] || { name: known?.user.name || userId, points: 0, answered: 0, correct: 0, demo: String(userId).startsWith('demo:') };
      entry.answered = (entry.answered || 0) + 1;
      if (choice === question.answer) {
        entry.correct = (entry.correct || 0) + 1;
        entry.points = (entry.points || 0) + 100;
      }
      entry.lastSeen = new Date().toISOString();
      store.users[userId] = entry;
    }
    room.scored = true;
    saveStore();
  }
  room.phase = 'revealed';
  room.deadline = null;
}

function stateFor(req) {
  const room = req.room;
  if (room.phase === 'question' && room.deadline && Date.now() > room.deadline + 3000) scoreRoom(room);
  const question = QUESTIONS[room.theme][room.questionIndex] || null;
  const answerCounts = [0, 0, 0, 0];
  for (const choice of room.answers.values()) answerCounts[choice]++;
  const pollCounts = POLL_CATEGORIES.map((label, i) => ({
    label,
    count: [...room.pollVotes.values()].filter(v => v === i).length
  }));
  const participants = [...sessions.values()]
    .filter(s => s.roomId === room.id && Date.now() - s.lastSeen < 30000)
    .map(s => ({ ...publicUser(s.user), role: s.role }));
  const uniqueParticipants = [...new Map(participants.map(p => [p.id, p])).values()];

  return {
    me: { ...publicUser(req.session.user), role: req.session.role },
    themes: THEMES,
    theme: room.theme,
    announcement: room.announcement,
    phase: room.phase,
    questionIndex: room.questionIndex,
    questionTotal: QUESTIONS[room.theme].length,
    question: question ? {
      text: question.q,
      choices: question.choices,
      ...(room.phase === 'revealed' ? { answer: question.answer, explain: question.explain } : {})
    } : null,
    deadline: room.deadline,
    serverNow: Date.now(),
    answeredCount: room.answers.size,
    answerCounts: (room.phase === 'revealed' || req.session.role === 'host') ? answerCounts : null,
    myAnswer: room.answers.has(req.session.user.id) ? room.answers.get(req.session.user.id) : null,
    poll: {
      mode: room.pollMode,
      open: room.pollOpen,
      categories: pollCounts,
      total: room.pollVotes.size,
      myVote: room.pollVotes.has(req.session.user.id) ? room.pollVotes.get(req.session.user.id) : null
    },
    participants: uniqueParticipants,
    leaderboard: leaderboard(String(req.session.user.id).startsWith('demo:')), calendar: { events: calendarCache.events, error: calendarCache.error, updatedAt: calendarCache.fetchedAt || null }
  };
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'good-morning-xeilos-discord-activity' }));
app.get('/api/config', (_req, res) => res.json({ clientId: CLIENT_ID, demoAllowed: ALLOW_DEMO }));

app.post('/api/auth/demo', (req, res) => {
  if (!ALLOW_DEMO) return res.status(403).json({ error: 'Mode démo désactivé.' });
  const name = String(req.body?.name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Choisis un pseudo de démo.' });
  const id = `demo:${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}`;
  res.json(createSession({ id, name }, req.body?.roomId || 'demo', Boolean(req.body?.host)));
});

app.post('/api/auth/discord', async (req, res) => {
  try {
    if (!CLIENT_ID || !CLIENT_SECRET) return res.status(500).json({ error: 'DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET manquants côté serveur.' });
    const code = String(req.body?.code || '');
    if (!code) return res.status(400).json({ error: 'Code OAuth manquant.' });

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://127.0.0.1'
      })
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error('Discord token exchange failed', tokenRes.status, tokenData);
      return res.status(401).json({ error: 'Échange du code Discord refusé.' });
    }
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const discordUser = await userRes.json();
    if (!userRes.ok || !discordUser.id) return res.status(401).json({ error: 'Profil Discord illisible.' });

    const user = {
      id: String(discordUser.id),
      name: discordUser.global_name || discordUser.username || 'Élève',
      avatar: discordUser.avatar ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=64` : null
    };
    const session = createSession(user, req.body?.roomId || 'discord', Boolean(req.body?.host));
    // access_token renvoyé uniquement pour sdk.commands.authenticate(), jamais stocké.
    res.json({ ...session, access_token: tokenData.access_token });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Erreur serveur pendant la connexion Discord.' });
  }
});

app.get('/api/state', auth, (req, res) => res.json(stateFor(req)));

app.post('/api/answer', auth, (req, res) => {
  const room = req.room;
  const choice = Number(req.body?.choice);
  if (room.phase !== 'question') return res.status(409).json({ error: 'La question n’est pas ouverte.' });
  if (room.deadline && Date.now() > room.deadline + 500) return res.status(409).json({ error: 'Temps écoulé.' });
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) return res.status(400).json({ error: 'Réponse invalide.' });
  if (room.answers.has(req.session.user.id)) return res.status(409).json({ error: 'Réponse déjà enregistrée.' });
  room.answers.set(req.session.user.id, choice);
  res.json(stateFor(req));
});

app.post('/api/poll/vote', auth, (req, res) => {
  const room = req.room;
  const choice = Number(req.body?.choice);
  if (!room.pollOpen) return res.status(409).json({ error: 'Le sondage n’est pas ouvert.' });
  if (!Number.isInteger(choice) || choice < 0 || choice >= POLL_CATEGORIES.length) return res.status(400).json({ error: 'Choix invalide.' });
  room.pollVotes.set(req.session.user.id, choice);
  const key = `${new Date().toISOString().slice(0, 10)}:${room.pollMode}`;
  store.polls[key] = POLL_CATEGORIES.map((label, i) => ({ label, count: [...room.pollVotes.values()].filter(v => v === i).length }));
  saveStore();
  res.json(stateFor(req));
});

app.post('/api/host/action', auth, hostOnly, (req, res) => {
  const room = req.room;
  const action = String(req.body?.action || '');

  if (action === 'setTheme') {
    const theme = String(req.body?.theme || '');
    if (!QUESTIONS[theme]) return res.status(400).json({ error: 'Thème inconnu.' });
    room.theme = theme;
    room.questionIndex = 0;
    room.phase = 'idle';
    room.answers.clear();
    room.deadline = null;
    room.scored = false;
  } else if (action === 'setAnnouncement') {
    room.announcement = String(req.body?.announcement || '').trim().slice(0, 140);
  } else if (action === 'startQuestion') {
    room.phase = 'question';
    room.answers.clear();
    room.scored = false;
    room.deadline = Date.now() + 20000;
  } else if (action === 'reveal') {
    scoreRoom(room);
  } else if (action === 'nextQuestion') {
    if (room.questionIndex < QUESTIONS[room.theme].length - 1) room.questionIndex++;
    else room.questionIndex = 0;
    room.phase = 'idle';
    room.answers.clear();
    room.deadline = null;
    room.scored = false;
  } else if (action === 'openPoll') {
    room.pollMode = req.body?.mode === 'week' ? 'week' : 'yesterday';
    room.pollOpen = true;
    room.phase = 'poll';
  } else if (action === 'closePoll') {
    room.pollOpen = false;
  } else if (action === 'resetPoll') {
    room.pollVotes.clear();
  } else if (action === 'resetScores') {
    const demo = String(req.session.user.id).startsWith('demo:');
    for (const [id, u] of Object.entries(store.users)) {
      if (Boolean(u.demo ?? String(id).startsWith('demo:')) === demo) delete store.users[id];
    }
    saveStore();
  } else if (action === 'deleteUser') {
    delete store.users[String(req.body?.userId || '')];
    saveStore();
  } else if (action === 'refreshCalendar') {
    refreshCalendar(true);
  } else if (action === 'pickEvent') {
    const ev = calendarCache.events[Number(req.body?.index)];
    if (ev) {
      room.announcement = `${ev.title} (${ev.currency}) à ${ev.time}${ev.forecast ? ` · attendu ${ev.forecast}` : ''}${ev.previous ? ` · précédent ${ev.previous}` : ''}`.slice(0, 140);
      if (QUESTIONS[ev.theme]) { room.theme = ev.theme; room.questionIndex = 0; room.phase = 'idle'; room.answers.clear(); room.deadline = null; room.scored = false; }
    }
  } else {
    return res.status(400).json({ error: 'Action inconnue.' });
  }
  res.json(stateFor(req));
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`Good Morning Xeilos Activity: http://localhost:${PORT}`);
  console.log(`Mode démo: ${ALLOW_DEMO ? 'activé' : 'désactivé'} | Discord configuré: ${Boolean(CLIENT_ID && CLIENT_SECRET)}`);
});
