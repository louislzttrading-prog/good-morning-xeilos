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
  devises: { label: 'Devises', icon: '💱' },
  indices: { label: 'Indices', icon: '📊' },
  risque: { label: 'Gestion du risque', icon: '🛡️' },
  calme: { label: 'Journée calme', icon: '☕' }
};


const QUESTIONS = {
  inflation: [
    { q: 'Une inflation plus forte que prévu peut pousser une banque centrale à…', choices: ['Rester prudente sur les baisses de taux', 'Baisser ses taux immédiatement', 'Arrêter de publier ses décisions', 'Fixer le prix des actions'], answer: 0, explain: 'Une inflation élevée rend les baisses de taux plus délicates. Le marché regarde ensuite les prochaines données et le discours officiel.' },
    { q: 'Que signifie « inflation core » (sous-jacente) ?', choices: ['Inflation uniquement alimentaire', 'Inflation hors alimentation et énergie', 'Inflation du mois précédent', 'Inflation des salaires uniquement'], answer: 1, explain: 'Le core retire alimentation et énergie, plus volatiles, pour mieux lire la tendance de fond.' },
    { q: 'Avant une annonce d’inflation, le réflexe le plus sain est de…', choices: ['Augmenter la taille au hasard', 'Ignorer l’horaire', 'Vérifier son plan et son risque', 'Suivre le premier avis du chat'], answer: 2, explain: 'On prépare l’horaire, les scénarios et le risque avant la publication. Aucune direction n’est garantie.' },
    { q: 'CPI, en français, c’est…', choices: ['Le produit intérieur brut', 'Les ventes au détail', 'Le chômage', 'L’indice des prix à la consommation'], answer: 3, explain: 'CPI = Consumer Price Index : l’évolution des prix payés par les consommateurs.' },
    { q: 'Une inflation qui ralentit plusieurs mois de suite peut ouvrir la porte à…', choices: ['Des baisses de taux', 'Des hausses de taux automatiques', 'La fermeture des marchés', 'Un euro fixe'], answer: 0, explain: 'Si l’inflation reflue durablement, la banque centrale a plus de marge pour assouplir sa politique.' },
    { q: 'Le chiffre qui fait bouger le marché, c’est surtout…', choices: ['Le chiffre du mois dernier', 'L’écart entre le réel et l’attendu', 'La couleur du graphique', 'Le jour de la semaine'], answer: 1, explain: 'Le marché a déjà intégré l’attendu : c’est la surprise, en plus ou en moins, qui provoque la réaction.' }
  ],
  emploi: [
    { q: 'Le rapport emploi US le plus suivi s’appelle souvent…', choices: ['PMI', 'CPI', 'NFP', 'PIB'], answer: 2, explain: 'NFP = Non-Farm Payrolls : les créations d’emplois hors agriculture aux États-Unis.' },
    { q: 'Un NFP très supérieur aux attentes peut d’abord faire réagir…', choices: ['Uniquement la météo', 'Les horaires de Bourse', 'Le prix du café', 'Le dollar et les taux'], answer: 3, explain: 'Emploi, salaires et chômage modifient les anticipations de taux, donc le dollar et les indices.' },
    { q: 'Pourquoi le taux de chômage compte-t-il autant que les créations d’emplois ?', choices: ['Il donne une autre lecture du marché du travail', 'Il remplace toutes les autres données', 'Il indique le sens garanti du marché', 'Il ne concerne que les entreprises cotées'], answer: 0, explain: 'Les composantes peuvent raconter des histoires différentes : on lit l’ensemble, pas un seul chiffre.' },
    { q: 'Le NFP est publié en général…', choices: ['Tous les lundis', 'Le premier vendredi du mois', 'Une fois par an', 'Le dimanche soir'], answer: 1, explain: 'En général le premier vendredi du mois, à 14h30 heure de Paris.' },
    { q: 'Des salaires qui augmentent plus vite que prévu peuvent inquiéter car…', choices: ['Ils font baisser les prix', 'Ils n’ont aucun lien avec l’inflation', 'Ils peuvent nourrir l’inflation', 'Ils ferment les banques'], answer: 2, explain: 'Des salaires en forte hausse peuvent entretenir la pression sur les prix.' },
    { q: 'Les révisions des mois précédents dans le rapport emploi servent à…', choices: ['Décorer le rapport', 'Prédire le prochain NFP', 'Choisir la taille de position', 'Corriger l’image des mois passés'], answer: 3, explain: 'Le marché lit aussi les révisions : un bon chiffre avec de grosses révisions à la baisse raconte une autre histoire.' }
  ],
  banque: [
    { q: 'Lors d’une décision de banque centrale, le marché écoute surtout…', choices: ['Le taux et le ton du discours', 'La couleur du pupitre', 'Le nombre de journalistes', 'Uniquement le titre de l’article'], answer: 0, explain: 'La décision compte, mais les indications sur la suite comptent souvent autant.' },
    { q: 'Un ton « hawkish » signifie plutôt…', choices: ['Envie de baisser vite les taux', 'Priorité à la lutte contre l’inflation', 'Aucun avis sur l’économie', 'Fermeture des marchés'], answer: 1, explain: 'Hawkish = plutôt restrictif. Dovish = plutôt accommodant.' },
    { q: 'Si la décision est exactement celle attendue, le marché peut quand même bouger à cause…', choices: ['Du calendrier des vacances', 'Du nom de la salle', 'Des prévisions et de la conférence', 'De rien, jamais'], answer: 2, explain: 'Les prévisions, le vote et les réponses aux questions peuvent changer les anticipations.' },
    { q: 'La BCE décide des taux pour…', choices: ['Les États-Unis', 'Le Royaume-Uni', 'Le Japon', 'La zone euro'], answer: 3, explain: 'BCE = Banque centrale européenne, pour les pays de la zone euro. Sa présidente tient une conférence après la décision.' },
    { q: 'La Fed, c’est la banque centrale…', choices: ['Des États-Unis', 'De la France', 'Du Canada', 'De la Suisse'], answer: 0, explain: 'La Réserve fédérale américaine, présidée par Jerome Powell. Ses décisions sont le FOMC.' },
    { q: 'Baisser les taux directeurs, en général, ça vise à…', choices: ['Freiner l’économie', 'Soutenir l’activité et le crédit', 'Faire monter l’inflation exprès', 'Fermer les banques le vendredi'], answer: 1, explain: 'Des taux plus bas rendent le crédit moins cher et soutiennent l’activité.' }
  ],
  pmi: [
    { q: 'Un PMI au-dessus de 50 indique généralement…', choices: ['Une contraction certaine', 'Une inflation à zéro', 'Une expansion de l’activité', 'Une hausse garantie des indices'], answer: 2, explain: 'Au-dessus de 50, plus d’entreprises disent que l’activité progresse. C’est un sondage, pas une mesure comptable.' },
    { q: 'PMI manufacturier et PMI des services mesurent…', choices: ['La même chose deux fois', 'Uniquement les exportations', 'Les taux d’intérêt', 'Deux secteurs différents'], answer: 3, explain: 'Usines d’un côté, services de l’autre : les deux lectures peuvent diverger.' },
    { q: 'Un PMI « flash » est…', choices: ['Une estimation préliminaire', 'Le chiffre définitif', 'Un sondage du chat', 'Une décision de taux'], answer: 0, explain: 'Le flash arrive plus tôt, puis il peut être révisé lors de la publication finale.' },
    { q: 'Le PMI est construit à partir…', choices: ['Des relevés bancaires', 'D’un sondage auprès des entreprises', 'Du prix de l’or', 'Des votes des traders'], answer: 1, explain: 'On demande aux directeurs d’achat si commandes, production et embauches montent, stagnent ou baissent.' },
    { q: 'Un PMI à 48, ça veut dire…', choices: ['Expansion forte', 'Stagnation parfaite', 'Contraction de l’activité', 'Inflation à 48 %'], answer: 2, explain: 'En dessous de 50, plus d’entreprises déclarent un recul : l’activité se contracte dans l’enquête.' },
    { q: 'Pourquoi le PMI intéresse-t-il le marché ?', choices: ['Il donne le sens garanti', 'Il remplace le PIB', 'Il fixe les taux', 'Il donne le pouls de l’économie en avance'], answer: 3, explain: 'C’est un indicateur avancé : il arrive avant les chiffres officiels d’activité.' }
  ],
  chomage: [
    { q: 'Les inscriptions hebdomadaires au chômage aux États-Unis donnent une idée…', choices: ['Des nouvelles demandes d’allocations', 'Du PIB annuel', 'Des stocks de pétrole', 'Des ventes au détail'], answer: 0, explain: 'Un indicateur hebdomadaire du marché du travail, parfois volatil d’une semaine à l’autre.' },
    { q: 'Une moyenne sur quatre semaines sert surtout à…', choices: ['Cacher les mauvais chiffres', 'Lisser les variations hebdomadaires', 'Prédire le prochain taux', 'Remplacer le NFP'], answer: 1, explain: 'La moyenne mobile aide à distinguer une tendance d’un bruit ponctuel.' },
    { q: 'Face à un chiffre de chômage surprenant, il vaut mieux…', choices: ['Conclure en une seconde', 'Oublier son plan', 'Le croiser avec les autres données emploi', 'Changer de style immédiatement'], answer: 2, explain: 'Un seul indicateur ne suffit pas : contexte, révisions et autres données comptent.' },
    { q: 'Les « jobless claims » US sortent en général…', choices: ['Le lundi à 8h', 'Le vendredi à 14h30', 'Une fois par mois', 'Le jeudi à 14h30, heure de Paris'], answer: 3, explain: 'Chaque jeudi à 14h30 heure de Paris, en même temps que d’autres chiffres US.' },
    { q: 'Des inscriptions au chômage en forte hausse peuvent signaler…', choices: ['Un marché du travail qui se dégrade', 'Une économie en surchauffe', 'Une baisse des prix garantie', 'Rien du tout'], answer: 0, explain: 'Plus de nouvelles demandes d’allocations, c’est souvent un signe de ralentissement de l’emploi.' },
    { q: 'Le taux de chômage se calcule par rapport à…', choices: ['La population totale', 'La population active', 'Les entreprises cotées', 'Les retraités'], answer: 1, explain: 'Chômeurs rapportés à la population active : ceux qui travaillent ou cherchent un emploi.' }
  ],
  devises: [
    { q: 'EUR/USD qui monte, ça veut dire…', choices: ['Le dollar se renforce face à l’euro', 'L’euro et le dollar valent pareil', 'L’euro se renforce face au dollar', 'Les taux baissent'], answer: 2, explain: 'La première devise de la paire est celle qu’on « achète » : EUR/USD monte, l’euro gagne du terrain.' },
    { q: 'GBP/USD, on l’appelle aussi…', choices: ['Le loonie', 'Le kiwi', 'Le yen', 'Le cable'], answer: 3, explain: '« Cable » est le surnom historique de la livre sterling face au dollar.' },
    { q: 'USD/JPY qui monte signifie…', choices: ['Le dollar se renforce face au yen', 'Le yen se renforce', 'Le Japon exporte moins', 'Les taux japonais montent'], answer: 0, explain: 'Ici le dollar est la première devise : la paire monte, le dollar gagne face au yen.' },
    { q: 'Le dollar canadien est souvent sensible…', choices: ['À la météo en Europe', 'Au prix du pétrole', 'Au prix du blé uniquement', 'Aux vacances scolaires'], answer: 1, explain: 'Le Canada exporte beaucoup d’énergie : le pétrole influence souvent le dollar canadien.' },
    { q: 'Un « pip » sur EUR/USD, c’est en général…', choices: ['1 % du prix', 'Un point d’indice', '0,0001 de variation', 'Le spread'], answer: 2, explain: 'La quatrième décimale : de 1,0850 à 1,0851, c’est un pip.' },
    { q: 'Le spread, c’est…', choices: ['Le bénéfice garanti', 'La marge du courtier en pourcentage', 'Le taux directeur', 'L’écart entre prix d’achat et prix de vente'], answer: 3, explain: 'C’est le coût d’entrée immédiat : il s’élargit souvent autour des grosses annonces.' }
  ],
  indices: [
    { q: 'Le Nasdaq 100 regroupe surtout…', choices: ['Des valeurs technologiques américaines', 'Des banques européennes', 'Des matières premières', 'Des devises asiatiques'], answer: 0, explain: 'Les 100 plus grandes valeurs non financières du Nasdaq, très tech.' },
    { q: 'Le Dow Jones compte…', choices: ['500 entreprises', '30 grandes entreprises américaines', '100 entreprises tech', 'Toutes les entreprises US'], answer: 1, explain: '30 valeurs emblématiques, pondérées par le prix de l’action.' },
    { q: 'Le S&P 500 suit…', choices: ['Les 500 plus petites entreprises', 'Uniquement la tech', '500 grandes entreprises américaines', 'Les taux obligataires'], answer: 2, explain: 'Le baromètre le plus large du marché actions américain.' },
    { q: 'Le DAX, c’est l’indice de…', choices: ['La France', 'L’Espagne', 'L’Italie', 'L’Allemagne'], answer: 3, explain: 'Les grandes valeurs de la Bourse de Francfort.' },
    { q: 'Quand les taux montent fort, les indices tech ont souvent tendance à…', choices: ['Souffrir, car leurs profits futurs valent moins aujourd’hui', 'Monter automatiquement', 'Ne pas bouger', 'Fermer plus tôt'], answer: 0, explain: 'Des taux élevés pèsent sur la valorisation des entreprises de croissance.' },
    { q: 'La séance US ouvre, heure de Paris, en général à…', choices: ['8h00', '15h30', '9h00', '22h00'], answer: 1, explain: '15h30 heure de Paris la plupart de l’année, avec des décalages lors des changements d’heure.' }
  ],
  risque: [
    { q: 'Le stop loss sert d’abord à…', choices: ['Garantir un gain', 'Faire plaisir au courtier', 'Limiter la perte si le scénario est invalidé', 'Éviter de regarder le graphique'], answer: 2, explain: 'On définit à l’avance la perte maximale acceptée sur l’idée.' },
    { q: 'Risquer 1 % du capital par trade, sur 10 000 €, ça fait…', choices: ['1 000 €', '10 €', '500 €', '100 €'], answer: 3, explain: '1 % de 10 000, c’est 100. La taille de position découle de cette perte acceptée et de la distance du stop.' },
    { q: 'Le ratio risque/rendement 1:2 signifie…', choices: ['Viser 2 pour 1 risqué', 'Risquer 2 pour viser 1', 'Deux trades par jour', 'Un levier de 2'], answer: 0, explain: 'On risque une unité pour en viser deux : même avec moins d’un trade gagnant sur deux, on peut rester positif.' },
    { q: 'Après trois pertes de suite, le réflexe le plus sain est souvent…', choices: ['Doubler la taille pour se refaire', 'Faire une pause et relire son plan', 'Changer de stratégie sur-le-champ', 'Trader plus vite'], answer: 1, explain: 'La revanche est l’ennemie du capital : pause, journal, puis on repart propre.' },
    { q: 'Le levier, ça change quoi ?', choices: ['Le sens du marché', 'Le spread', 'La taille d’exposition, donc gains et pertes potentiels', 'L’horaire des annonces'], answer: 2, explain: 'Le levier amplifie l’exposition : il se pilote avec la taille de position et le stop.' },
    { q: 'Un journal de trading bien tenu permet surtout de…', choices: ['Prédire demain', 'Copier les autres', 'Éviter les pertes', 'Voir ses erreurs récurrentes avec des faits'], answer: 3, explain: 'Contexte, exécution, état d’esprit : on progresse sur ce qu’on mesure.' }
  ],
  calme: [
    { q: 'Un jour sans grosse annonce, le premier travail du matin est de…', choices: ['Relire son plan et ses niveaux', 'Forcer un trade pour s’occuper', 'Ignorer le calendrier', 'Copier le voisin'], answer: 0, explain: 'Journée calme ne veut pas dire journée sans préparation.' },
    { q: 'Le journal de trading sert notamment à…', choices: ['Garantir le prochain gain', 'Repérer ses habitudes et ses erreurs récurrentes', 'Remplacer la gestion du risque', 'Éviter toute relecture'], answer: 1, explain: 'Noter contexte, exécution et état d’esprit aide à progresser avec des faits.' },
    { q: 'La phrase la plus juste avant l’ouverture ?', choices: ['Je dois trader coûte que coûte', 'Le marché me doit un mouvement', 'Je sais ce que je cherche, sinon j’attends', 'Plus c’est gros, mieux c’est'], answer: 2, explain: 'Attendre une configuration claire fait partie du travail, quel que soit le style.' },
    { q: 'Un marché en « range », c’est…', choices: ['Une tendance forte', 'Un marché fermé', 'Un krach', 'Un prix qui oscille entre un haut et un bas'], answer: 3, explain: 'Le prix rebondit entre support et résistance sans direction claire.' },
    { q: 'La session de Londres ouvre, heure de Paris, vers…', choices: ['9h00', '15h30', '2h00', '18h00'], answer: 0, explain: 'La liquidité européenne arrive vers 9h, après l’ouverture des Bourses.' },
    { q: 'Le week-end, le marché des devises est…', choices: ['Ouvert comme en semaine', 'Fermé, il rouvre le dimanche soir', 'Réservé aux banques', 'En pause de 12h à 14h'], answer: 1, explain: 'Le forex ferme le vendredi soir et rouvre le dimanche soir, heure de Paris.' }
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
const EVENT_FR = [
  [/mpc official bank rate votes/i, 'Vote des membres BoE'],
  [/official bank rate/i, 'Taux directeur BoE'],
  [/monetary policy summary/i, 'Résumé de politique monétaire BoE'],
  [/main refinancing rate/i, 'Taux directeur BCE'],
  [/monetary policy statement/i, 'Déclaration de politique monétaire'],
  [/ecb press conference/i, 'Conférence de presse BCE'],
  [/federal funds rate/i, 'Taux directeur Fed'],
  [/fomc statement/i, 'Déclaration du FOMC'],
  [/fomc press conference/i, 'Conférence de presse Fed'],
  [/non-farm employment change/i, 'Créations d’emplois US (NFP)'],
  [/unemployment rate/i, 'Taux de chômage'],
  [/average hourly earnings/i, 'Salaires horaires moyens'],
  [/unemployment claims/i, 'Inscriptions au chômage US'],
  [/core cpi/i, 'Inflation sous-jacente (core CPI)'],
  [/\bcpi\b/i, 'Inflation (CPI)'],
  [/core ppi/i, 'Prix à la production sous-jacents'],
  [/\bppi\b/i, 'Prix à la production (PPI)'],
  [/retail sales/i, 'Ventes au détail'],
  [/flash manufacturing pmi/i, 'PMI manufacturier flash'],
  [/flash services pmi/i, 'PMI des services flash'],
  [/manufacturing pmi/i, 'PMI manufacturier'],
  [/services pmi/i, 'PMI des services'],
  [/philly fed manufacturing index/i, 'Indice manufacturier de Philadelphie'],
  [/ism manufacturing/i, 'ISM manufacturier'],
  [/ism services/i, 'ISM des services'],
  [/\bgdp\b/i, 'PIB'],
  [/trade balance/i, 'Balance commerciale'],
  [/consumer confidence/i, 'Confiance des consommateurs'],
  [/consumer sentiment/i, 'Sentiment des consommateurs'],
  [/building permits/i, 'Permis de construire'],
  [/housing starts/i, 'Mises en chantier'],
  [/existing home sales/i, 'Ventes de logements anciens'],
  [/new home sales/i, 'Ventes de logements neufs'],
  [/durable goods/i, 'Commandes de biens durables'],
  [/factory orders/i, 'Commandes à l’industrie'],
  [/industrial production/i, 'Production industrielle'],
  [/crude oil inventories/i, 'Stocks de pétrole brut'],
  [/natural gas storage/i, 'Stocks de gaz naturel'],
  [/adp non-farm/i, 'Emploi privé ADP'],
  [/jolts job openings/i, 'Offres d’emploi JOLTS'],
  [/average earnings index/i, 'Salaires moyens'],
  [/claimant count change/i, 'Demandeurs d’emploi'],
  [/employment change/i, 'Variation de l’emploi'],
  [/eu economic summit/i, 'Sommet économique européen'],
  [/german ifo business climate/i, 'Climat des affaires Ifo (Allemagne)'],
  [/french flash services pmi/i, 'PMI des services flash (France)'],
  [/german flash manufacturing pmi/i, 'PMI manufacturier flash (Allemagne)'],
  [/speaks/i, 'Discours'],
  [/press conference/i, 'Conférence de presse'],
  [/bank holiday/i, 'Jour férié bancaire']
];
function eventTitleFr(title) {
  for (const [re, fr] of EVENT_FR) if (re.test(title)) return fr;
  return title;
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
    const res = await fetch(CALENDAR_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GoodMorningXeilos/1.0)', Accept: 'application/json' } });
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
        title: eventTitleFr(e.title),
        impact: e.impact === 'High' ? 'rouge' : 'orange',
        forecast: e.forecast || '',
        previous: e.previous || '',
        theme: themeForEvent(e.title)
      }));
    calendarCache = { fetchedAt: Date.now(), events, error: null };
  } catch (error) {
    console.error('Calendrier économique indisponible', error.message);
    // Secours : instantané du calendrier déposé dans le dépôt (mis à jour par Niro),
    // pour que les annonces s'affichent même si le flux bloque l'hébergeur.
    if (!calendarCache.events.length) {
      try {
        const raw = JSON.parse(await fs.readFile(path.join(__dirname, 'data', 'calendar-snapshot.json'), 'utf8'));
        const today = parisDay(new Date());
        const events = raw
          .filter(e => ['High', 'Medium'].includes(e.impact) && CALENDAR_CURRENCIES.has(e.country))
          .map(e => ({ ...e, when: new Date(e.date) }))
          .filter(e => !Number.isNaN(e.when) && parisDay(e.when) === today)
          .sort((a, b) => a.when - b.when)
          .map(e => ({ time: parisTime(e.when), currency: e.country, title: eventTitleFr(e.title), impact: e.impact === 'High' ? 'rouge' : 'orange', forecast: e.forecast || '', previous: e.previous || '', theme: themeForEvent(e.title) }));
        if (events.length) calendarCache = { fetchedAt: Date.now() - 6 * 3600 * 1000 + 30 * 60 * 1000, events, error: null };
      } catch { /* pas d'instantané utilisable */ }
    }
    // En cas d'échec (limite de requêtes du flux), on réessaie dans 2 minutes
    // au lieu d'attendre 6 heures, et on garde les anciennes annonces si on en a.
    calendarCache = { ...calendarCache, fetchedAt: Date.now() - 6 * 3600 * 1000 + 2 * 60 * 1000, error: calendarCache.events.length ? null : 'Calendrier en cours de chargement, réessaie dans une minute.' };
  }
  return calendarCache;
}
refreshCalendar();
setInterval(() => refreshCalendar(), 60 * 1000).unref?.();


let store = { users: {}, polls: {}, daily: {}, monthly: {} };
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
  const isDemo = String(user.id).startsWith('demo:');
  if (HOST_IDS.size) role = HOST_IDS.has(String(user.id)) ? 'host' : 'student';
  else if (isDemo && (wantsHost || !room.hostId)) role = 'host';
  // Louis est le seul animateur côté Discord : les élèves ne voient aucun bouton de gestion.
  if (/^louis\b/i.test(user.name || '')) role = 'host';
  else if (!isDemo) role = 'student';
  if (role === 'host') room.hostId = user.id;

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { user, roomId: room.id, role, lastSeen: Date.now() });
  if (!store.users[user.id]) store.users[user.id] = { name: user.name, points: 0, answered: 0, correct: 0, demo: String(user.id).startsWith('demo:'), lastSeen: new Date().toISOString() };
  store.users[user.id].name = user.name;
  if (user.avatar) store.users[user.id].avatar = user.avatar;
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
    .map(([id, u]) => ({ id, name: u.name, avatar: u.avatar || null, points: u.points || 0, answered: u.answered || 0, correct: u.correct || 0 }))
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
      const dayKey = parisDay(new Date());
      const monthKey = dayKey.slice(0, 7);
      for (const [bucket, key] of [[store.daily, dayKey], [store.monthly, monthKey]]) {
        bucket[key] = bucket[key] || {};
        const rec = bucket[key][userId] || { name: entry.name, points: 0, correct: 0, answered: 0, demo: entry.demo };
        rec.name = entry.name;
        if (entry.avatar) rec.avatar = entry.avatar;
        rec.answered += 1;
        if (choice === question.answer) { rec.correct += 1; rec.points += 100; }
        bucket[key][userId] = rec;
      }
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
  const votes = [...room.pollVotes.entries()].map(([userId, v]) => {
    const vote = typeof v === 'number' ? { choice: v, amount: null } : v;
    const known = [...sessions.values()].find(s2 => s2.user.id === userId);
    return { name: store.users[userId]?.name || known?.user.name || 'Élève', avatar: store.users[userId]?.avatar || known?.user.avatar || null, choice: vote.choice, amount: vote.amount };
  });
  const pollCounts = POLL_CATEGORIES.map((label, i) => ({
    label,
    count: votes.filter(v => v.choice === i).length
  }));
  const withAmount = votes.filter(v => typeof v.amount === 'number' && v.amount !== 0);
  const topGains = withAmount.filter(v => v.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5);
  const topLosses = withAmount.filter(v => v.amount < 0).sort((a, b) => b.amount - a.amount).slice(0, 5);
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
      myVote: room.pollVotes.has(req.session.user.id) ? (typeof room.pollVotes.get(req.session.user.id) === 'number' ? { choice: room.pollVotes.get(req.session.user.id), amount: null } : room.pollVotes.get(req.session.user.id)) : null,
      topGains,
      topLosses
    },
    participants: uniqueParticipants,
    podium: (() => {
      const demo = String(req.session.user.id).startsWith('demo:');
      const top = bucket => Object.entries(bucket || {})
        .filter(([id, u]) => Boolean(u.demo ?? String(id).startsWith('demo:')) === demo)
        .map(([id, u]) => ({ id, name: u.name, avatar: u.avatar || store.users[id]?.avatar || null, points: u.points || 0, correct: u.correct || 0, answered: u.answered || 0 }))
        .sort((a, b) => b.points - a.points || b.correct - a.correct)
        .slice(0, 3);
      return { today: top(store.daily?.[parisDay(new Date())]), month: top(store.monthly?.[parisDay(new Date()).slice(0, 7)]) };
    })(),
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
      avatar: discordUser.avatar ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=256` : null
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
  let amount = req.body?.amount === null || req.body?.amount === undefined || req.body?.amount === '' ? null : Number(req.body.amount);
  if (amount !== null && (!Number.isFinite(amount) || Math.abs(amount) > 1000000)) return res.status(400).json({ error: 'Montant invalide.' });
  if (amount !== null) amount = Math.round(amount * 100) / 100;
  room.pollVotes.set(req.session.user.id, { choice, amount });
  const key = `${new Date().toISOString().slice(0, 10)}:${room.pollMode}`;
  store.polls[key] = POLL_CATEGORIES.map((label, i) => ({ label, count: [...room.pollVotes.values()].filter(v => (typeof v === 'number' ? v : v.choice) === i).length }));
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
    room.deadline = Date.now() + 10000;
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
    for (const bucket of [store.daily, store.monthly]) {
      for (const key of Object.keys(bucket || {})) {
        for (const [id, u] of Object.entries(bucket[key])) {
          if (Boolean(u.demo ?? String(id).startsWith('demo:')) === demo) delete bucket[key][id];
        }
      }
    }
    saveStore();
  } else if (action === 'endQuiz') {
    if (room.phase === 'question') scoreRoom(room);
    room.phase = 'podium';
    room.deadline = null;
  } else if (action === 'deleteUser') {
    const uid = String(req.body?.userId || '');
    delete store.users[uid];
    for (const bucket of [store.daily, store.monthly]) {
      for (const key of Object.keys(bucket || {})) delete bucket[key][uid];
    }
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
