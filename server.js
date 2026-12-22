import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';
const HOST_IDS = new Set((process.env.HOST_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(Boolean));
const ALLOW_DEMO = String(process.env.ALLOW_DEMO || 'true').toLowerCase() !== 'false';
// Mode web autonome (salons de conférence Discord : pas d'Activités possibles).
// Code animateur uniquement via variable d'environnement, jamais dans le dépôt.
const WEB_HOST_CODE = process.env.WEB_HOST_CODE || '';
// Clef API du bot Python Discord (variable d'environnement des deux côtés,
// jamais dans le dépôt). Sans elle, les endpoints /api/bot/* refusent tout.
const BOT_API_KEY = process.env.BOT_API_KEY || '';
const WEB_ROOM_ID = 'web';
const SCORES_FILE = path.join(__dirname, 'data', 'scores.json');

app.use('/api/host/import', express.json({ limit: '2mb' }));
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

// Questions ajoutées le 17 décembre 2026 après le test avec Julie : les 54
// questions d'origine sont le niveau 1 « Facile », celles-ci sont les niveaux
// 2 « Intermédiaire » et 3 « Expert » (3 + 3 par thème).
const EXTRA_QUESTIONS = {
  inflation: [
    { q: 'Le CPI mensuel sort à +0,4 % contre +0,2 % attendu, mais le taux annuel baisse. La lecture la plus juste ?', choices: ['Le rythme mensuel est plus chaud que prévu, l’annuel peut baisser par effet de base', 'L’inflation est forcément en train de disparaître', 'Le chiffre mensuel ne compte jamais', 'La banque centrale va baisser ses taux le jour même'], answer: 0, level: 2, explain: 'Effet de base : le taux annuel compare à un mois d’il y a un an. Un gros mois qui sort de la fenêtre fait baisser l’annuel même si le mois en cours est chaud.' },
    { q: 'Le « breakeven » d’inflation à 10 ans monte de 2,1 % à 2,4 %. Ça signifie que…', choices: ['L’inflation réalisée vaudra exactement 2,4 %', 'Les prix ont augmenté de 2,4 % ce mois-ci', 'La Fed a relevé son objectif à 2,4 %', 'Le marché exige une compensation d’inflation moyenne plus élevée sur 10 ans'], answer: 3, level: 2, explain: 'Le breakeven est l’écart entre le rendement d’une obligation classique et celui d’une obligation indexée sur l’inflation : il reflète l’inflation moyenne anticipée par le marché.' },
    { q: 'Pourquoi l’inflation PCE américaine est-elle souvent un peu plus basse que le CPI ?', choices: ['Parce qu’elle exclut le logement', 'Parce qu’elle est publiée par la Fed', 'Parce que ses pondérations diffèrent, avec moins de poids au logement et des effets de substitution', 'Parce qu’elle ne mesure que les prix de gros'], answer: 2, level: 2, explain: 'Le PCE, l’indice visé par la Fed (cible 2 %), pondère différemment : le logement pèse moins que dans le CPI et la substitution des consommateurs est mieux captée.' },
    { q: 'Taux nominal à 4,5 %, inflation anticipée à 2,5 %. Si l’inflation anticipée tombe à 2 % sans que la banque centrale bouge, le taux réel…', choices: ['Baisse à 1,5 %', 'Reste à 2 %', 'Devient négatif', 'Monte à environ 2,5 % : la politique se durcit toute seule'], answer: 3, level: 3, explain: 'Taux réel ≈ taux nominal − inflation anticipée. Quand l’inflation reflue à taux nominal inchangé, le taux réel grimpe : c’est un durcissement passif, un argument pour baisser les taux.' },
    { q: 'Pourquoi la composante « logement » du CPI réagit-elle avec des mois de retard au marché locatif ?', choices: ['Elle mesure les loyers des baux en cours, renouvelés progressivement, plus un loyer fictif des propriétaires', 'Elle est publiée une fois par an', 'Elle suit le prix des maisons neuves uniquement', 'Elle est fixée par la banque centrale'], answer: 0, level: 3, explain: 'Le « shelter » suit les loyers payés sur les baux existants et le loyer imputé aux propriétaires occupants : les nouveaux baux, plus réactifs, n’y entrent que lentement.' },
    { q: 'À quoi servent la médiane du CPI et le « trimmed mean » publiés par certaines Fed régionales ?', choices: ['À remplacer le CPI officiel', 'À lire la tendance sous-jacente en écartant les variations extrêmes, à la hausse comme à la baisse', 'À mesurer uniquement l’énergie', 'À prévoir le prochain taux directeur'], answer: 1, level: 3, explain: 'Ces mesures retirent ou atténuent les postes qui bougent le plus fort dans les deux sens, pour mieux voir si la pression sur les prix est large ou concentrée.' }
  ],
  emploi: [
    { q: 'Le taux de chômage baisse, mais le taux d’activité baisse aussi et l’emploi est stable. Interprétation la plus prudente ?', choices: ['Le marché du travail est en pleine surchauffe', 'Les salaires vont forcément accélérer', 'Une partie des gens sort de la population active, ce qui embellit le taux de chômage', 'Le NFP sera forcément énorme'], answer: 2, level: 2, explain: 'Le taux de chômage rapporte les chômeurs à la population active. Si des gens arrêtent de chercher, le taux baisse sans création d’emplois : on croise avec le taux d’activité et l’emploi total.' },
    { q: 'Dans le JOLTS, le ratio offres d’emploi / chômeurs passe de 2,0 à 1,1. Ça suggère…', choices: ['Des embauches record garanties', 'Une pénurie de main-d’œuvre qui s’aggrave', 'Un chômage qui va doubler le mois suivant', 'Un marché du travail moins tendu, avec moins de pression pour augmenter les salaires'], answer: 3, level: 2, explain: 'Moins d’offres par chômeur = moins de concurrence entre employeurs pour recruter, donc en général moins de pression salariale. C’est un indicateur de tension, pas de niveau d’emploi.' },
    { q: 'Pourquoi l’enquête ADP et le NFP peuvent-ils raconter des histoires différentes le même mois ?', choices: ['L’ADP mesure le chômage, le NFP les salaires', 'L’ADP vient des paies de ses clients du privé, le NFP d’une enquête statistique plus large incluant le public', 'Le NFP est publié par l’ADP', 'Ils mesurent exactement la même population'], answer: 1, level: 2, explain: 'ADP exploite les données de paie de ses entreprises clientes (privé uniquement) ; le Bureau of Labor Statistics enquête auprès des établissements, public compris. Méthodes et périmètres diffèrent.' },
    { q: 'Le NFP (enquête établissements) est fort, mais l’enquête ménages montre un emploi en baisse. Une explication possible ?', choices: ['Une des deux enquêtes est forcément truquée', 'Le chômage va monter à coup sûr', 'L’enquête ménages ne compte que les fonctionnaires', 'Une personne avec deux emplois compte deux fois côté établissements, une fois côté ménages'], answer: 3, level: 3, explain: 'L’enquête établissements compte des postes, l’enquête ménages compte des personnes. Multi-emploi, travail indépendant et agriculteurs créent des écarts entre les deux lectures.' },
    { q: 'La « règle de Sahm » signale historiquement un début de récession quand…', choices: ['Le NFP passe sous zéro un mois', 'La moyenne sur 3 mois du taux de chômage dépasse de 0,5 point son plus bas des 12 mois précédents', 'Les salaires dépassent 4 %', 'Les inscriptions au chômage dépassent 300 000 une semaine'], answer: 1, level: 3, explain: 'Inventée par Claudia Sahm, cette règle empirique repère le moment où le chômage commence à monter de façon auto-entretenue. C’est un signal historique, pas une certitude.' },
    { q: 'Salaires en hausse de 4 %, productivité en hausse de 1,5 %. Les coûts unitaires du travail augmentent d’environ…', choices: ['5,5 %', '4 %', '2,5 %, ce qui reste proche d’une inflation de 2 % si les marges absorbent le reste', '0 %'], answer: 2, level: 3, explain: 'Coûts unitaires du travail ≈ rémunérations − productivité. Des salaires à 4 % peuvent coexister avec une inflation à 2 % si la productivité suit et/ou les marges se compriment.' }
  ],
  banque: [
    { q: 'Le « dot plot » de la Fed, c’est…', choices: ['La promesse de la Fed sur ses prochains taux', 'Les projections individuelles des membres, conditionnelles à leurs prévisions économiques', 'Le vote officiel du FOMC', 'Le calendrier des prochaines réunions'], answer: 1, level: 2, explain: 'Chaque membre place un point pour le taux qu’il juge approprié fin d’année selon son scénario. La médiane fait les titres, mais ce n’est ni un vote ni un engagement.' },
    { q: 'Quand une banque centrale fait du « quantitative tightening » (QT), elle…', choices: ['Achète massivement des obligations', 'Baisse son taux directeur à zéro', 'Laisse son bilan diminuer, ce qui retire des liquidités et peut peser sur les taux longs', 'Interdit les crédits immobiliers'], answer: 2, level: 2, explain: 'En ne réinvestissant pas ses obligations arrivées à échéance, elle réduit les réserves du système : l’inverse du QE, avec un effet surtout sur la liquidité et les taux longs.' },
    { q: 'Une banque centrale « data dependent » veut dire qu’elle…', choices: ['A déjà décidé de toutes ses prochaines réunions', 'Suit uniquement le marché actions', 'Ne regarde qu’un seul indicateur', 'Décide selon les données qui arrivent, sans trajectoire pré-engagée'], answer: 3, level: 2, explain: 'Pas de pilote automatique : chaque réunion dépend de l’inflation, de l’emploi et de l’activité publiés entre-temps. D’où l’importance de chaque gros chiffre.' },
    { q: 'Si le taux neutre réel (r*) est estimé à 1 % et la cible d’inflation à 2 %, le taux directeur « neutre » nominal serait autour de…', choices: ['1 %', '2 %', '3 %', '5 %'], answer: 2, level: 3, explain: 'Taux neutre nominal ≈ r* + inflation cible. Au-dessus, la politique freine ; en dessous, elle soutient. Le r* n’est pas observable, seulement estimé, et il bouge avec l’économie.' },
    { q: 'Le contrôle de la courbe des taux, pratiqué un temps par la Banque du Japon, consistait à…', choices: ['Plafonner le rendement des obligations à 10 ans en achetant autant de titres que nécessaire', 'Fixer le cours du yen', 'Interdire les obligations d’État', 'Aligner ses taux sur ceux de la Fed'], answer: 0, level: 3, explain: 'La BoJ s’engageait à acheter des JGB 10 ans pour empêcher leur rendement de dépasser un plafond : une façon de piloter les taux longs directement, au prix d’un bilan qui gonfle.' },
    { q: 'Pourquoi les banquiers centraux parlent-ils de « délais longs et variables » ?', choices: ['Parce que leurs réunions sont espacées', 'Parce que l’effet d’un changement de taux sur l’économie réelle met des trimestres à se diffuser, de façon incertaine', 'Parce que les données arrivent en retard', 'Parce que les marchés réagissent lentement'], answer: 1, level: 3, explain: 'Crédit, immobilier, investissement, change : la transmission prend du temps. Serrer trop longtemps en attendant l’effet visible, c’est risquer d’en faire trop.' }
  ],
  pmi: [
    { q: 'Dans un PMI, les nouvelles commandes montent mais les stocks de produits finis montent aussi. Lecture possible ?', choices: ['Le PMI composite vaudra 50', 'C’est un signal de récession certaine', 'Les prix vont forcément baisser', 'La demande future semble soutenue, mais les entreprises ont peut-être trop produit'], answer: 3, level: 2, explain: 'On lit les sous-indices ensemble : commandes = demande à venir, stocks en hausse = production qui n’a pas trouvé preneur ou anticipation. Le ratio commandes/stocks est un classique des analystes.' },
    { q: 'PMI : prix des intrants en forte hausse, emploi en baisse. Le mot qui décrit ce mélange ?', choices: ['Déflation', 'Pression de type stagflationniste : coûts qui montent, activité qui faiblit', 'Surchauffe de la demande', 'Reprise en V'], answer: 1, level: 2, explain: 'Coûts en hausse et embauches en recul compressent les marges : les entreprises paient plus cher sans pouvoir forcément répercuter. C’est le pire mélange pour une banque centrale.' },
    { q: 'Le PMI composite d’un pays développé est en général dominé par…', choices: ['L’agriculture', 'La construction uniquement', 'Les exportations de matières premières', 'Les services, qui pèsent beaucoup plus lourd que l’industrie dans le PIB'], answer: 3, level: 2, explain: 'Le composite pondère manufacturier et services selon leur poids dans l’économie : dans les pays développés, les services dominent largement.' },
    { q: 'Dans l’enquête PMI, 60 % des entreprises disent « en hausse », 30 % « stable », 10 % « en baisse ». L’indice de diffusion vaut…', choices: ['60', '50', '90', '75'], answer: 3, level: 3, explain: 'Indice = % en hausse + la moitié des % stables, soit 60 + 15 = 75. Il mesure l’ampleur du mouvement entre entreprises, pas son intensité en pourcentage de production.' },
    { q: 'Dans l’ISM manufacturier américain, le sous-indice des délais de livraison est « inversé » parce que…', choices: ['Des délais qui s’allongent signalaient historiquement une demande forte qui sature les fournisseurs', 'Les délais sont mesurés en jours ouvrés', 'Il concerne uniquement les importations', 'Il est publié avec un mois de retard'], answer: 0, level: 3, explain: 'En temps normal, des fournisseurs débordés = carnets pleins. Pendant les ruptures d’approvisionnement, le signal s’est brouillé : des délais longs venaient de l’offre, pas de la demande.' },
    { q: 'Un PMI à 55 signifie-t-il que la production augmente de 5 % ?', choices: ['Oui, c’est sa définition', 'Oui, mais seulement pour les services', 'Non : il dit que davantage d’entreprises progressent, sans mesurer de combien', 'Non, il mesure l’inflation à 5 %'], answer: 2, level: 3, explain: 'C’est un indice de diffusion : il compte des directions, pas des magnitudes. Un PMI à 55 avec de petites hausses partout peut coexister avec une croissance modeste.' }
  ],
  chomage: [
    { q: 'Les inscriptions initiales au chômage sont stables, mais les inscriptions continues (continuing claims) montent. Ça suggère plutôt…', choices: ['Des licenciements massifs en cours', 'Des chômeurs qui mettent plus longtemps à retrouver un emploi : les embauches ralentissent', 'Une baisse du taux de chômage assurée', 'Un bug statistique'], answer: 1, level: 2, explain: 'Initiales = entrées au chômage, continues = personnes toujours indemnisées. Si les secondes montent sans les premières, le problème est la sortie : on recrute moins vite.' },
    { q: 'Le taux U-6 américain est plus élevé que le taux de chômage officiel U-3 parce qu’il inclut aussi…', choices: ['Les retraités', 'Les étudiants à temps plein', 'Les personnes découragées et le temps partiel subi', 'Les travailleurs étrangers uniquement'], answer: 2, level: 2, explain: 'U-6 est la mesure large du sous-emploi : chômeurs officiels + personnes marginalement attachées au marché du travail + temps partiel pour raisons économiques.' },
    { q: 'Pourquoi les inscriptions au chômage sont-elles corrigées des variations saisonnières ?', choices: ['Pour lisser les effets prévisibles du calendrier, comme les fêtes ou la météo habituelle', 'Pour cacher les hausses', 'Parce que les États publient à des dates différentes', 'Pour les aligner sur le NFP'], answer: 0, level: 2, explain: 'Emplois saisonniers, jours fériés, rentrée scolaire : ces mouvements reviennent chaque année. La correction aide à voir le signal de fond, mais elle peut créer des surprises autour des fêtes.' },
    { q: 'Sur la courbe de Beveridge, un déplacement vers l’extérieur (plus de chômage à offres égales) évoque…', choices: ['Un marché du travail plus efficace', 'Une baisse des salaires', 'Une hausse de la productivité', 'Un problème d’appariement : compétences ou zones qui ne correspondent plus aux offres'], answer: 3, level: 3, explain: 'La courbe relie offres vacantes et chômage. Quand elle se déplace vers l’extérieur, employeurs et chômeurs se trouvent moins bien : inadéquation de compétences, de secteur ou de géographie.' },
    { q: 'Le taux de chômage peut monter même avec des créations d’emplois positives si…', choices: ['Davantage de personnes entrent ou reviennent dans la population active que d’emplois créés', 'Les salaires baissent', 'Le NFP est révisé', 'Les entreprises embauchent à temps partiel'], answer: 0, level: 3, explain: 'Des gens qui recommencent à chercher un emploi deviennent « chômeurs » au sens statistique avant de trouver. C’est parfois un signe de confiance, pas de dégradation.' },
    { q: 'Pourquoi les jobless claims ne comptent-ils pas tous les chômeurs ?', choices: ['Ils ne concernent que New York', 'Tous les chômeurs ne sont pas éligibles ou ne demandent pas d’allocations', 'Ils excluent les plus de 50 ans', 'Ils sont publiés par les entreprises'], answer: 1, level: 3, explain: 'Droits épuisés, démission, indépendants, jeunes entrants : une partie des sans-emploi ne passe jamais par l’assurance chômage. Les claims mesurent un flux administratif, pas tout le chômage.' }
  ],
  devises: [
    { q: 'Le « carry trade » sur les devises consiste à…', choices: ['Acheter la devise au taux le plus bas', 'Suivre uniquement le dollar', 'Éviter toute exposition au change', 'Emprunter dans une devise à taux faible pour placer dans une devise à taux élevé, en acceptant le risque de change'], answer: 3, level: 2, explain: 'On encaisse l’écart de taux, mais une baisse de la devise d’investissement peut effacer des mois de carry en quelques jours : c’est un pari sur la stabilité du change.' },
    { q: 'Dans l’indice dollar (DXY), la devise qui pèse le plus lourd est…', choices: ['Le yen', 'La livre sterling', 'L’euro, avec plus de la moitié du panier', 'Le dollar canadien'], answer: 2, level: 2, explain: 'L’euro représente environ 58 % du DXY : quand l’euro monte, l’indice dollar baisse mécaniquement, même si le dollar tient face aux autres devises.' },
    { q: 'Le taux de change effectif réel d’une devise tient compte…', choices: ['Uniquement du cours spot', 'Des réserves de la banque centrale', 'Du prix de l’or', 'Des partenaires commerciaux et des écarts d’inflation'], answer: 3, level: 2, explain: 'Il pondère les devises des partenaires et corrige des prix relatifs : il dit si la compétitivité-prix d’un pays s’améliore ou se dégrade, au-delà d’une seule paire.' },
    { q: 'Selon la parité des taux couverte, une devise dont les taux sont plus élevés que ceux du dollar se négocie à terme (forward)…', choices: ['En décote par rapport au spot', 'En prime par rapport au spot', 'Exactement au spot', 'Sans rapport avec les taux'], answer: 0, level: 3, explain: 'Le forward intègre l’écart de taux : la devise à haut rendement vaut moins cher à terme, sinon il existerait un arbitrage sans risque. Le carry n’est donc pas un repas gratuit une fois couvert.' },
    { q: 'Un pays importateur net de pétrole voit le baril flamber durablement. Effet typique sur sa devise, toutes choses égales par ailleurs ?', choices: ['Appréciation, car il exporte plus', 'Pression baissière : sa facture d’importations gonfle, ses termes de l’échange se dégradent', 'Aucun effet possible', 'Elle devient monnaie de réserve'], answer: 1, level: 3, explain: 'Les termes de l’échange comparent prix des exportations et des importations. Un choc pétrolier les dégrade pour un importateur, ce qui pèse souvent sur sa devise.' },
    { q: 'Une intervention de change « stérilisée » par une banque centrale signifie qu’elle…', choices: ['Laisse la masse monétaire changer librement', 'Interdit les transactions en devises', 'Compense l’effet de son intervention sur la liquidité domestique par des opérations inverses', 'Fixe définitivement le taux de change'], answer: 2, level: 3, explain: 'Elle achète ou vend des devises pour influencer le cours, puis neutralise l’impact sur ses taux domestiques via le marché monétaire : signal sans changement de politique monétaire.' }
  ],
  indices: [
    { q: 'Dans un indice pondéré par la capitalisation, si les 5 plus grosses valeurs pèsent 25 % et montent de 4 % pendant que le reste est stable, l’indice monte d’environ…', choices: ['4 %', '1 %', '0,2 %', '20 %'], answer: 1, level: 2, explain: '25 % × 4 % = 1 point d’indice. C’est la concentration : quelques très grosses valeurs peuvent porter ou plomber tout l’indice pendant que la majorité des titres ne bouge pas.' },
    { q: 'Le prix d’un future sur indice diffère légèrement de l’indice au comptant à cause…', choices: ['Des dividendes attendus et du coût de financement jusqu’à l’échéance', 'D’une erreur de cotation', 'Du fuseau horaire', 'Des frais de courtage'], answer: 0, level: 2, explain: 'C’est la « juste valeur » : financer l’achat des actions coûte les taux, mais on touche les dividendes. L’écart se referme à l’échéance.' },
    { q: 'Le VIX mesure…', choices: ['Le sens probable du S&P 500', 'Le niveau de l’indice', 'La volatilité implicite des options sur le S&P 500 à environ 30 jours', 'Le volume d’échanges'], answer: 2, level: 2, explain: 'Il est calculé à partir des prix d’options : il dit combien le marché paie pour se protéger, pas dans quel sens il va aller. Il monte en général quand les actions baissent.' },
    { q: 'Le rendement bénéficiaire (earnings yield) d’un indice à PER 20 est de…', choices: ['20 %', '2 %', '10 %', '5 %'], answer: 3, level: 3, explain: 'Earnings yield = bénéfice / prix = inverse du PER, soit 1/20 = 5 %. On le compare souvent au rendement obligataire pour juger, grossièrement, l’attrait relatif des actions.' },
    { q: 'L’indice fait un nouveau plus haut, mais le nombre de valeurs en hausse (la « breadth ») diminue depuis des semaines. Lecture classique ?', choices: ['La hausse repose sur de moins en moins de valeurs : signal de fragilité à surveiller', 'C’est impossible statistiquement', 'Toutes les valeurs vont monter ensuite', 'La volatilité va forcément chuter'], answer: 0, level: 3, explain: 'La breadth mesure la participation. Un indice porté par quelques poids lourds pendant que le reste décroche est plus vulnérable si ces leaders faiblissent.' },
    { q: 'Le Dow Jones étant pondéré par les prix, une division du nominal (split) d’une de ses valeurs…', choices: ['Fait chuter l’indice mécaniquement', 'Est neutralisée par un ajustement du diviseur de l’indice', 'Double le poids de la valeur', 'N’est pas autorisée'], answer: 1, level: 3, explain: 'Le diviseur est ajusté pour que l’opération technique ne change pas le niveau de l’indice. En revanche, le poids futur de la valeur dans le Dow diminue, puisque son prix unitaire baisse.' }
  ],
  risque: [
    { q: 'Après une baisse de 20 % du capital, quel gain faut-il pour revenir au point de départ ?', choices: ['20 %', '25 %', '16 %', '40 %'], answer: 1, level: 2, explain: 'De 100 à 80, il faut regagner 20 sur une base de 80, soit +25 %. C’est l’asymétrie des pertes : plus le drawdown est profond, plus la remontée exigée est raide.' },
    { q: 'Trois positions différentes mais toutes liées au dollar, dans le même sens. Le risque principal ?', choices: ['Elles se compensent toujours', 'Le spread triple', 'La corrélation : un seul événement dollar peut les faire perdre toutes en même temps', 'Elles ferment à des heures différentes'], answer: 2, level: 2, explain: 'Multiplier les lignes ne diversifie pas si le facteur commun est le même. Le risque total se juge sur l’exposition au facteur, pas sur le nombre de positions.' },
    { q: 'Un stop loss ne garantit pas le prix de sortie exact surtout quand…', choices: ['Le marché est calme', 'Le prix saute par-dessus le stop sur une annonce ou un gap, avec peu de liquidité', 'La position est petite', 'Le stop est loin du prix'], answer: 1, level: 2, explain: 'Un stop devient un ordre au marché quand il est touché : en cas de saut de prix, l’exécution se fait au premier prix disponible, parfois bien au-delà. C’est le slippage.' },
    { q: 'Stratégie : 40 % de trades gagnants, gain moyen 2R, perte moyenne 1R. L’espérance par trade vaut…', choices: ['−0,2R', '0R', '+0,2R', '+0,8R'], answer: 2, level: 3, explain: 'Espérance = 0,4 × 2R − 0,6 × 1R = +0,2R. Un taux de réussite faible peut être rentable si les gains sont nettement plus gros que les pertes.' },
    { q: 'Pourquoi beaucoup de praticiens utilisent-ils une fraction du « Kelly » plutôt que le Kelly complet ?', choices: ['Le Kelly ne marche que sur les actions', 'Le Kelly complet est interdit', 'La fraction augmente l’espérance', 'Le Kelly complet maximise la croissance théorique mais avec des drawdowns très violents et une forte sensibilité aux erreurs d’estimation'], answer: 3, level: 3, explain: 'Kelly suppose des probabilités connues exactement. En pratique on les estime mal : parier une fraction réduit fortement la volatilité du capital pour une perte de croissance modérée.' },
    { q: 'Deux stratégies ont le même rendement annuel, mais l’une avec deux fois plus de volatilité. Son ratio de Sharpe est…', choices: ['Deux fois plus élevé', 'Identique', 'Environ deux fois plus faible', 'Impossible à calculer'], answer: 2, level: 3, explain: 'Sharpe = rendement excédentaire / volatilité. À rendement égal, plus de secousses pour le même résultat = moins bon ratio, et un parcours plus dur à tenir.' }
  ],
  calme: [
    { q: 'Le chevauchement des sessions de Londres et New York, en début d’après-midi heure de Paris, se caractérise souvent par…', choices: ['Les spreads les plus larges de la journée', 'La liquidité la plus élevée et des mouvements plus francs', 'La fermeture des marchés de devises', 'L’absence d’annonces'], answer: 1, level: 2, explain: 'Quand l’Europe et les États-Unis sont ouverts en même temps, les flux sont au maximum : spreads serrés, mais aussi les grosses annonces US à 14h30.' },
    { q: 'Sur un calendrier économique, la colonne « précédent » a été révisée à la baisse le jour d’une publication. Pourquoi le marché y prête-t-il attention ?', choices: ['La révision change le point de départ de la tendance et peut contredire le titre du jour', 'Elle modifie le consensus', 'Elle annule la publication', 'Elle ne concerne que les traders débutants'], answer: 0, level: 2, explain: 'Un chiffre du mois en ligne avec les attentes, mais un mois précédent révisé en forte baisse, raconte une dynamique plus faible que le titre ne le suggère.' },
    { q: 'Le rendement d’une obligation d’État monte de 4,0 % à 4,3 %. Le prix de l’obligation…', choices: ['Monte aussi', 'Reste identique', 'Baisse', 'Devient négatif'], answer: 2, level: 2, explain: 'Prix et rendement varient en sens inverse : les coupons fixes valent moins quand les nouvelles émissions rapportent davantage. C’est la relation de base du marché obligataire.' },
    { q: 'En période de stress aigu, les corrélations entre actifs « diversifiés » ont tendance à…', choices: ['Tomber à zéro', 'Devenir négatives', 'Rester exactement stables', 'Monter : beaucoup d’actifs baissent ensemble quand tout le monde cherche des liquidités'], answer: 3, level: 3, explain: 'La diversification marche le moins bien quand on en a le plus besoin : en crise, les investisseurs vendent ce qu’ils peuvent, pas seulement ce qu’ils veulent.' },
    { q: 'Un ordre au marché de très grande taille sur un carnet peu profond provoque surtout…', choices: ['Un impact de prix : il consomme les niveaux du carnet et dégrade son propre prix moyen d’exécution', 'Un meilleur prix garanti', 'Une baisse du spread', 'Aucun effet'], answer: 0, level: 3, explain: 'La liquidité affichée à chaque prix est limitée. Un gros ordre « mange » plusieurs niveaux : c’est pour ça que l’exécution se découpe ou utilise des ordres limités.' },
    { q: 'Le « quadruple witching » trimestriel aux États-Unis, c’est…', choices: ['Une décision de la Fed', 'L’expiration simultanée de plusieurs types d’options et de futures, avec des volumes et une volatilité souvent élevés', 'La publication du PIB', 'Un jour férié boursier'], answer: 1, level: 3, explain: 'Le troisième vendredi de mars, juin, septembre et décembre, options sur actions et indices et futures expirent ensemble : dénouements et couvertures peuvent amplifier les mouvements, surtout en clôture.' }
  ]
};
for (const [theme, list] of Object.entries(EXTRA_QUESTIONS)) QUESTIONS[theme].push(...list);

const LEVELS = {
  1: { label: 'Facile', points: 100 },
  2: { label: 'Intermédiaire', points: 200 },
  3: { label: 'Expert', points: 300 }
};
const DIFFICULTIES = {
  facile: { label: 'Facile', levels: [1] },
  intermediaire: { label: 'Intermédiaire', levels: [2] },
  expert: { label: 'Expert', levels: [3] },
  mixte: { label: 'Mixte', levels: [1, 2, 3] }
};
function questionLevel(question) { return question.level || 1; }
function filteredQuestions(room) {
  const levels = (DIFFICULTIES[room.difficulty] || DIFFICULTIES.mixte).levels;
  return QUESTIONS[room.theme].filter(q => levels.includes(questionLevel(q)));
}
function currentQuestion(room) {
  const list = filteredQuestions(room);
  return list[Math.min(room.questionIndex, list.length - 1)] || null;
}
function resetQuestion(room) {
  room.questionIndex = 0;
  room.phase = 'idle';
  room.answers.clear();
  room.answerNames?.clear();
  room.deadline = null;
  room.scored = false;
}

// Le dernier choix du sondage s'adapte au mode : « Journée difficile » pour la
// veille, « Semaine difficile » pour le bilan du vendredi.
function pollCategories(mode) {
  return ['Très bonne', 'Positive', 'Neutre / pas de trade', 'Négative', mode === 'week' ? 'Semaine difficile' : 'Journée difficile'];
}
const POLL_CATEGORY_COUNT = 5;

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


let store = { users: {}, polls: {}, daily: {}, monthly: {}, archives: {}, champions: {}, lastResetMonth: null };
try {
  store = { ...store, ...JSON.parse(await fs.readFile(SCORES_FILE, 'utf8')) };
} catch { /* premier lancement */ }

let saveTimer;
// Écriture immédiate à l'arrêt (redémarrage Render) pour ne pas perdre les scores.
function flushStoreSync() {
  try {
    fsSync.mkdirSync(path.dirname(SCORES_FILE), { recursive: true });
    fsSync.writeFileSync(`${SCORES_FILE}.tmp`, JSON.stringify(store, null, 2));
    fsSync.renameSync(`${SCORES_FILE}.tmp`, SCORES_FILE);
  } catch (e) { console.error('Sauvegarde des scores impossible', e.message); }
}
process.on('SIGTERM', () => { flushStoreSync(); process.exit(0); });
process.on('SIGINT', () => { flushStoreSync(); process.exit(0); });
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
      difficulty: 'mixte',
      announcement: '',
      questionIndex: 0,
      phase: 'idle', // idle | question | revealed | poll
      deadline: null,
      answers: new Map(),
      answerNames: new Map(), // userId -> slug du pseudo, anti-doublon web + bot
      scored: false,
      pollMode: new Date().getDay() === 5 ? 'week' : 'yesterday',
      pollOpen: false,
      pollShowResults: false,
      pollVotes: new Map(),
      pollNames: new Map(),
      hostId: null
    });
  }
  return rooms.get(id);
}

function publicUser(user) {
  return { id: user.id, name: user.name, avatar: user.avatar || null };
}

function userKind(id, entry) {
  if (entry?.kind) return entry.kind;
  const s = String(id);
  if (s.startsWith('web:')) return 'web';
  if (s.startsWith('demo:') || entry?.demo) return 'demo';
  return 'discord';
}

function createSession(user, roomId, wantsHost, forceRole = null) {
  const room = getRoom(roomId);
  let role = 'student';
  const isDemo = String(user.id).startsWith('demo:');
  if (HOST_IDS.size) role = HOST_IDS.has(String(user.id)) ? 'host' : 'student';
  else if (isDemo && (wantsHost || !room.hostId)) role = 'host';
  // Louis est le seul animateur côté Discord : les élèves ne voient aucun bouton de gestion.
  if (/^louis\b/i.test(user.name || '')) role = 'host';
  else if (!isDemo) role = 'student';
  // Mode web : le rôle est décidé uniquement par le code animateur, jamais par le pseudo.
  if (forceRole) role = forceRole;
  if (role === 'host') room.hostId = user.id;

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { user, roomId: room.id, role, mode: room.id === WEB_ROOM_ID ? 'web' : 'discord', lastSeen: Date.now() });
  if (!store.users[user.id]) store.users[user.id] = { name: user.name, points: 0, answered: 0, correct: 0, demo: String(user.id).startsWith('demo:'), kind: userKind(user.id), lastSeen: new Date().toISOString() };
  store.users[user.id].kind = userKind(user.id, store.users[user.id]);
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

function leaderboard(kind) {
  return Object.entries(store.users)
    .filter(([id, u]) => userKind(id, u) === kind)
    .map(([id, u]) => ({ id, name: u.name, avatar: u.avatar || null, points: u.points || 0, answered: u.answered || 0, correct: u.correct || 0 }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name))
    .slice(0, 20);
}

// Slug de pseudo : sert d'identité de rapprochement entre le web (pseudo tapé)
// et le bot Discord (pseudo du compte). Première réponse compte, web ou bot.
function slugify(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Reset mensuel des scores (demande du modo) : on archive le classement du
// mois écoulé et ses champions, puis on remet le tableau web/bot à zéro.
// L'historique des champions n'est jamais effacé.
function archiveAndResetMonth(monthKey) {
  const bucket = store.monthly?.[monthKey] || {};
  const rows = Object.entries(bucket)
    .filter(([id, u]) => userKind(id, u) === 'web')
    .map(([id, u]) => ({ id, name: u.name, points: u.points || 0, correct: u.correct || 0, answered: u.answered || 0 }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct);
  store.archives = store.archives || {};
  store.champions = store.champions || {};
  if (rows.length && !store.archives[monthKey]) {
    store.archives[monthKey] = { archivedAt: new Date().toISOString(), rows };
    store.champions[monthKey] = rows.slice(0, 3);
  }
  if (store.monthly) delete store.monthly[monthKey];
  for (const [id, u] of Object.entries(store.users)) {
    if (userKind(id, u) === 'web') { u.points = 0; u.answered = 0; u.correct = 0; }
  }
  store.lastResetMonth = parisDay(new Date()).slice(0, 7);
  saveStore();
  return { month: monthKey, champions: store.champions[monthKey] || [] };
}
function ensureMonthlyReset() {
  const current = parisDay(new Date()).slice(0, 7);
  if (!store.lastResetMonth) { store.lastResetMonth = current; saveStore(); return; }
  if (store.lastResetMonth < current) {
    // Mois écoulé(s) : archive puis reset, même si le serveur dormait le 1er.
    const stale = Object.keys(store.monthly || {}).filter(k => k < current).sort();
    if (stale.length) stale.forEach(k => archiveAndResetMonth(k));
    else archiveAndResetMonth(store.lastResetMonth);
    store.lastResetMonth = current;
    saveStore();
  }
}

function scoreRoom(room) {
  if (room.phase === 'question' && !room.scored) {
    const question = currentQuestion(room);
    const points = LEVELS[questionLevel(question)].points;
    for (const [userId, choice] of room.answers.entries()) {
      const known = [...sessions.values()].find(s2 => s2.user.id === userId);
      const entry = store.users[userId] || { name: known?.user.name || userId, points: 0, answered: 0, correct: 0, demo: String(userId).startsWith('demo:'), kind: userKind(userId) };
      entry.answered = (entry.answered || 0) + 1;
      if (choice === question.answer) {
        entry.correct = (entry.correct || 0) + 1;
        entry.points = (entry.points || 0) + points;
      }
      entry.lastSeen = new Date().toISOString();
      store.users[userId] = entry;
      const dayKey = parisDay(new Date());
      const monthKey = dayKey.slice(0, 7);
      for (const [bucket, key] of [[store.daily, dayKey], [store.monthly, monthKey]]) {
        bucket[key] = bucket[key] || {};
        const rec = bucket[key][userId] || { name: entry.name, points: 0, correct: 0, answered: 0, demo: entry.demo, kind: userKind(userId, entry) };
        rec.name = entry.name;
        if (entry.avatar) rec.avatar = entry.avatar;
        rec.answered += 1;
        if (choice === question.answer) { rec.correct += 1; rec.points += points; }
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
  ensureMonthlyReset();
  const room = req.room;
  if (room.phase === 'question' && room.deadline && Date.now() > room.deadline + 3000) scoreRoom(room);
  const questionList = filteredQuestions(room);
  const question = currentQuestion(room);
  const answerCounts = [0, 0, 0, 0];
  for (const choice of room.answers.values()) answerCounts[choice]++;
  const votes = [...room.pollVotes.entries()].map(([userId, v]) => {
    const vote = typeof v === 'number' ? { choice: v, amount: null } : v;
    const known = [...sessions.values()].find(s2 => s2.user.id === userId);
    // Tops du sondage : jamais de photo, par discrétion (règle de Louis).
    return { name: store.users[userId]?.name || known?.user.name || 'Élève', choice: vote.choice, amount: vote.amount };
  });
  const pollCounts = pollCategories(room.pollMode).map((label, i) => ({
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
    difficulties: Object.fromEntries(Object.entries(DIFFICULTIES).map(([key, d]) => [key, { label: d.label }])),
    difficulty: room.difficulty,
    announcement: room.announcement,
    phase: room.phase,
    questionIndex: Math.min(room.questionIndex, Math.max(questionList.length - 1, 0)),
    questionTotal: questionList.length,
    question: question ? {
      text: question.q,
      choices: question.choices,
      level: questionLevel(question),
      levelLabel: LEVELS[questionLevel(question)].label,
      points: LEVELS[questionLevel(question)].points,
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
      showResults: !!room.pollShowResults,
      categories: pollCounts,
      total: room.pollVotes.size,
      myVote: room.pollVotes.has(req.session.user.id) ? (typeof room.pollVotes.get(req.session.user.id) === 'number' ? { choice: room.pollVotes.get(req.session.user.id), amount: null } : room.pollVotes.get(req.session.user.id)) : null,
      topGains,
      topLosses
    },
    participantCount: uniqueParticipants.length,
    // Mode web : l'animateur voit la liste des pseudos présents, les élèves seulement le nombre.
    participants: (req.session.mode === 'web' && req.session.role !== 'host') ? [] : uniqueParticipants,
    podium: (() => {
      const kind = userKind(req.session.user.id);
      const top = bucket => Object.entries(bucket || {})
        .filter(([id, u]) => userKind(id, u) === kind)
        .map(([id, u]) => ({ id, name: u.name, avatar: u.avatar || store.users[id]?.avatar || null, points: u.points || 0, correct: u.correct || 0, answered: u.answered || 0 }))
        .sort((a, b) => b.points - a.points || b.correct - a.correct)
        .slice(0, 3);
      return { today: top(store.daily?.[parisDay(new Date())]), month: top(store.monthly?.[parisDay(new Date()).slice(0, 7)]) };
    })(),
    champions: store.champions || {},
    leaderboard: leaderboard(userKind(req.session.user.id)), calendar: { events: calendarCache.events, error: calendarCache.error, updatedAt: calendarCache.fetchedAt || null }
  };
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'good-morning-xeilos-discord-activity' }));
app.get('/api/config', (_req, res) => res.json({ clientId: CLIENT_ID, demoAllowed: ALLOW_DEMO, webEnabled: true, webHostConfigured: Boolean(WEB_HOST_CODE) }));

app.post('/api/auth/demo', (req, res) => {
  if (!ALLOW_DEMO) return res.status(403).json({ error: 'Mode démo désactivé.' });
  const name = String(req.body?.name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Choisis un pseudo de démo.' });
  const id = `demo:${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}`;
  res.json(createSession({ id, name }, req.body?.roomId || 'demo', Boolean(req.body?.host)));
});

// --- Mode web autonome -------------------------------------------------
// Élève : pseudo Discord tapé une fois, aucun compte. Animateur : même pseudo
// + code animateur (variable d'environnement WEB_HOST_CODE sur Render).
const webHostAttempts = new Map(); // ip -> { count, until }
function hostCodeOk(code) {
  if (!WEB_HOST_CODE || !code) return false;
  const a = crypto.createHash('sha256').update(String(code)).digest();
  const b = crypto.createHash('sha256').update(WEB_HOST_CODE).digest();
  return crypto.timingSafeEqual(a, b);
}
app.post('/api/auth/web', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Tape ton pseudo Discord pour entrer.' });
  const slug = slugify(name);
  if (!slug) return res.status(400).json({ error: 'Pseudo illisible, réessaie avec des lettres ou des chiffres.' });
  const wantsHost = Boolean(req.body?.host);
  let role = 'student';
  if (wantsHost) {
    if (!WEB_HOST_CODE) return res.status(503).json({ error: 'Code animateur non configuré côté serveur (variable WEB_HOST_CODE sur Render).' });
    const ip = req.ip || 'unknown';
    const att = webHostAttempts.get(ip);
    if (att && att.until > Date.now() && att.count >= 10) return res.status(429).json({ error: 'Trop d’essais de code animateur, réessaie dans quelques minutes.' });
    if (!hostCodeOk(req.body?.hostCode)) {
      webHostAttempts.set(ip, { count: (att && att.until > Date.now() ? att.count : 0) + 1, until: Date.now() + 10 * 60 * 1000 });
      return res.status(403).json({ error: 'Code animateur incorrect.' });
    }
    webHostAttempts.delete(ip);
    role = 'host';
  }
  res.json(createSession({ id: `web:${slug}`, name }, WEB_ROOM_ID, wantsHost, role));
});

// Sauvegarde des scores (disque Render gratuit éphémère) : l'animateur peut
// télécharger un export JSON de son mode et le réimporter après un redéploiement.
app.get('/api/host/backup', auth, hostOnly, (req, res) => {
  const kind = userKind(req.session.user.id);
  const pick = obj => Object.fromEntries(Object.entries(obj || {}).map(([k, bucket]) => [k, Object.fromEntries(Object.entries(bucket || {}).filter(([id, u]) => userKind(id, u) === kind))]).filter(([, b]) => Object.keys(b).length));
  res.json({
    exportedAt: new Date().toISOString(), kind,
    users: Object.fromEntries(Object.entries(store.users).filter(([id, u]) => userKind(id, u) === kind)),
    daily: pick(store.daily), monthly: pick(store.monthly)
  });
});
app.post('/api/host/import', auth, hostOnly, (req, res) => {
  const kind = userKind(req.session.user.id);
  const data = req.body || {};
  if (data.kind !== kind) return res.status(400).json({ error: 'Cette sauvegarde ne correspond pas à ce mode.' });
  let count = 0;
  for (const [id, u] of Object.entries(data.users || {})) {
    if (userKind(id, u) !== kind) continue;
    const cur = store.users[id];
    if (!cur || (u.points || 0) > (cur.points || 0)) { store.users[id] = { ...u, kind }; count++; }
  }
  for (const name of ['daily', 'monthly']) {
    for (const [key, bucket] of Object.entries(data[name] || {})) {
      store[name][key] = store[name][key] || {};
      for (const [id, u] of Object.entries(bucket || {})) {
        if (userKind(id, u) !== kind) continue;
        const cur = store[name][key][id];
        if (!cur || (u.points || 0) > (cur.points || 0)) store[name][key][id] = { ...u, kind };
      }
    }
  }
  saveStore();
  res.json({ ok: true, imported: count });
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
  // Anti-doublon web + bot : même pseudo déjà répondu via Discord, première réponse compte.
  if ([...room.answerNames.values()].includes(slugify(req.session.user.name))) return res.status(409).json({ error: 'Réponse déjà enregistrée (web ou Discord).' });
  room.answers.set(req.session.user.id, choice);
  room.answerNames.set(req.session.user.id, slugify(req.session.user.name));
  res.json(stateFor(req));
});

app.post('/api/poll/vote', auth, (req, res) => {
  const room = req.room;
  const choice = Number(req.body?.choice);
  if (!room.pollOpen) return res.status(409).json({ error: 'Le sondage n’est pas ouvert.' });
  if (!Number.isInteger(choice) || choice < 0 || choice >= POLL_CATEGORY_COUNT) return res.status(400).json({ error: 'Choix invalide.' });
  let amount = req.body?.amount === null || req.body?.amount === undefined || req.body?.amount === '' ? null : Number(req.body.amount);
  if (amount !== null && (!Number.isFinite(amount) || Math.abs(amount) > 1000000)) return res.status(400).json({ error: 'Montant invalide.' });
  if (amount !== null) amount = Math.round(amount * 100) / 100;
  room.pollVotes.set(req.session.user.id, { choice, amount });
  room.pollNames.set(req.session.user.id, slugify(req.session.user.name));
  const key = `${new Date().toISOString().slice(0, 10)}:${room.pollMode}`;
  store.polls[key] = pollCategories(room.pollMode).map((label, i) => ({ label, count: [...room.pollVotes.values()].filter(v => (typeof v === 'number' ? v : v.choice) === i).length }));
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
    resetQuestion(room);
  } else if (action === 'setDifficulty') {
    const difficulty = String(req.body?.difficulty || '');
    if (!DIFFICULTIES[difficulty]) return res.status(400).json({ error: 'Difficulté inconnue.' });
    room.difficulty = difficulty;
    resetQuestion(room);
  } else if (action === 'setAnnouncement') {
    room.announcement = String(req.body?.announcement || '').trim().slice(0, 140);
  } else if (action === 'startQuestion') {
    room.phase = 'question';
    room.answers.clear();
    room.answerNames.clear();
    room.scored = false;
    room.deadline = Date.now() + 20000;
  } else if (action === 'reveal') {
    scoreRoom(room);
  } else if (action === 'nextQuestion') {
    if (room.questionIndex < filteredQuestions(room).length - 1) room.questionIndex++;
    else room.questionIndex = 0;
    room.phase = 'idle';
    room.answers.clear();
    room.answerNames.clear();
    room.deadline = null;
    room.scored = false;
  } else if (action === 'openPoll') {
    room.pollMode = req.body?.mode === 'week' ? 'week' : 'yesterday';
    room.pollOpen = true;
    room.pollShowResults = false;
    room.phase = 'poll';
  } else if (action === 'showPollResults') {
    room.pollShowResults = true;
    room.phase = 'poll';
  } else if (action === 'closePoll') {
    room.pollOpen = false;
    room.pollShowResults = true;
  } else if (action === 'resetPoll') {
    room.pollVotes.clear();
    room.pollNames.clear();
  } else if (action === 'resetMonth') {
    // Reset manuel de secours : archive le mois en cours puis tableau à zéro.
    archiveAndResetMonth(parisDay(new Date()).slice(0, 7));
  } else if (action === 'resetScores') {
    const kind = userKind(req.session.user.id);
    for (const [id, u] of Object.entries(store.users)) {
      if (userKind(id, u) === kind) delete store.users[id];
    }
    for (const bucket of [store.daily, store.monthly]) {
      for (const key of Object.keys(bucket || {})) {
        for (const [id, u] of Object.entries(bucket[key])) {
          if (userKind(id, u) === kind) delete bucket[key][id];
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
      if (QUESTIONS[ev.theme]) { room.theme = ev.theme; resetQuestion(room); }
    }
  } else {
    return res.status(400).json({ error: 'Action inconnue.' });
  }
  res.json(stateFor(req));
});

// --- Bot Python Discord --------------------------------------------------
// Le bot ne sert qu'à récupérer les réponses dans Discord (boutons dans un
// salon texte, confirmation éphémère). Même salle, même classement que le web.
// Authentification : en-tête x-bot-key = variable BOT_API_KEY (Render des deux
// côtés, jamais dans le dépôt). Sans clef configurée, tout est refusé.
function botAuth(req, res, next) {
  if (!BOT_API_KEY) return res.status(503).json({ error: 'BOT_API_KEY non configurée côté serveur.' });
  const given = crypto.createHash('sha256').update(String(req.headers['x-bot-key'] || '')).digest();
  const expected = crypto.createHash('sha256').update(BOT_API_KEY).digest();
  if (!crypto.timingSafeEqual(given, expected)) return res.status(403).json({ error: 'Clef bot incorrecte.' });
  next();
}
function botState() {
  ensureMonthlyReset();
  const room = getRoom(WEB_ROOM_ID);
  if (room.phase === 'question' && room.deadline && Date.now() > room.deadline + 3000) scoreRoom(room);
  const question = currentQuestion(room);
  const answerCounts = [0, 0, 0, 0];
  for (const choice of room.answers.values()) answerCounts[choice]++;
  const votes = [...room.pollVotes.entries()].map(([userId, v]) => {
    const vote = typeof v === 'number' ? { choice: v, amount: null } : v;
    return { name: store.users[userId]?.name || 'Élève', choice: vote.choice, amount: vote.amount };
  });
  const withAmount = votes.filter(v => typeof v.amount === 'number' && v.amount !== 0);
  const top = bucket => Object.entries(bucket || {})
    .filter(([id, u]) => userKind(id, u) === 'web')
    .map(([id, u]) => ({ id, name: u.name, points: u.points || 0, correct: u.correct || 0, answered: u.answered || 0 }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct)
    .slice(0, 3);
  return {
    phase: room.phase,
    theme: room.theme,
    themeLabel: THEMES[room.theme]?.label || room.theme,
    questionIndex: room.questionIndex,
    questionTotal: filteredQuestions(room).length,
    question: question ? {
      text: question.q,
      choices: question.choices,
      levelLabel: LEVELS[questionLevel(question)].label,
      points: LEVELS[questionLevel(question)].points,
      ...(room.phase === 'revealed' ? { answer: question.answer, explain: question.explain } : {})
    } : null,
    deadline: room.deadline,
    serverNow: Date.now(),
    answeredCount: room.answers.size,
    answerCounts: room.phase === 'revealed' ? answerCounts : null,
    poll: {
      mode: room.pollMode,
      open: room.pollOpen,
      showResults: !!room.pollShowResults,
      categories: pollCategories(room.pollMode).map((label, i) => ({ label, count: votes.filter(v => v.choice === i).length })),
      total: room.pollVotes.size,
      // Tops du sondage : jamais de photo, par discrétion (règle de Louis).
      topGains: withAmount.filter(v => v.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5),
      topLosses: withAmount.filter(v => v.amount < 0).sort((a, b) => b.amount - a.amount).slice(0, 5)
    },
    podium: { today: top(store.daily?.[parisDay(new Date())]), month: top(store.monthly?.[parisDay(new Date()).slice(0, 7)]) },
    leaderboard: leaderboard('web'),
    champions: store.champions || {}
  };
}
app.get('/api/bot/state', botAuth, (_req, res) => res.json(botState()));
app.post('/api/bot/answer', botAuth, (req, res) => {
  const room = getRoom(WEB_ROOM_ID);
  const discordId = String(req.body?.discordId || '').trim();
  const name = String(req.body?.name || '').trim().slice(0, 40) || 'Élève';
  const choice = Number(req.body?.choice);
  if (!/^\d{5,25}$/.test(discordId)) return res.status(400).json({ error: 'Identifiant Discord invalide.' });
  if (room.phase !== 'question') return res.status(409).json({ error: 'La question n’est pas ouverte.' });
  if (room.deadline && Date.now() > room.deadline + 500) return res.status(409).json({ error: 'Temps écoulé.' });
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) return res.status(400).json({ error: 'Réponse invalide.' });
  const userId = `bot:${discordId}`;
  // Première réponse compte : même compte, ou même pseudo déjà répondu sur le web.
  if (room.answers.has(userId) || [...room.answerNames.values()].includes(slugify(name))) {
    return res.status(409).json({ error: 'Réponse déjà enregistrée (web ou Discord).' });
  }
  if (!store.users[userId]) store.users[userId] = { name, points: 0, answered: 0, correct: 0, demo: false, kind: 'web', lastSeen: new Date().toISOString() };
  store.users[userId].name = name;
  store.users[userId].kind = 'web';
  room.answers.set(userId, choice);
  room.answerNames.set(userId, slugify(name));
  saveStore();
  res.json({ ok: true, answeredCount: room.answers.size });
});
app.post('/api/bot/poll/vote', botAuth, (req, res) => {
  const room = getRoom(WEB_ROOM_ID);
  const discordId = String(req.body?.discordId || '').trim();
  const name = String(req.body?.name || '').trim().slice(0, 40) || 'Élève';
  const choice = Number(req.body?.choice);
  if (!/^\d{5,25}$/.test(discordId)) return res.status(400).json({ error: 'Identifiant Discord invalide.' });
  if (!room.pollOpen) return res.status(409).json({ error: 'Le sondage n’est pas ouvert.' });
  if (!Number.isInteger(choice) || choice < 0 || choice >= POLL_CATEGORY_COUNT) return res.status(400).json({ error: 'Choix invalide.' });
  let amount = req.body?.amount === null || req.body?.amount === undefined || req.body?.amount === '' ? null : Number(req.body.amount);
  if (amount !== null && (!Number.isFinite(amount) || Math.abs(amount) > 1000000)) return res.status(400).json({ error: 'Montant invalide.' });
  if (amount !== null) amount = Math.round(amount * 100) / 100;
  const userId = `bot:${discordId}`;
  // Un vote par élève : un vote bot remplace un vote web du même pseudo, et inversement le dernier compte.
  for (const [uid, slug] of room.pollNames.entries()) {
    if (slug === slugify(name) && uid !== userId) { room.pollVotes.delete(uid); room.pollNames.delete(uid); }
  }
  if (!store.users[userId]) store.users[userId] = { name, points: 0, answered: 0, correct: 0, demo: false, kind: 'web', lastSeen: new Date().toISOString() };
  store.users[userId].name = name;
  store.users[userId].kind = 'web';
  room.pollVotes.set(userId, { choice, amount });
  room.pollNames.set(userId, slugify(name));
  saveStore();
  res.json({ ok: true, total: room.pollVotes.size });
});
app.post('/api/bot/reset-month', botAuth, (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.body?.month || '')) ? String(req.body.month) : parisDay(new Date()).slice(0, 7);
  res.json({ ok: true, ...archiveAndResetMonth(month) });
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`Good Morning Xeilos Activity: http://localhost:${PORT}`);
  console.log(`Mode démo: ${ALLOW_DEMO ? 'activé' : 'désactivé'} | Discord configuré: ${Boolean(CLIENT_ID && CLIENT_SECRET)}`);
});
