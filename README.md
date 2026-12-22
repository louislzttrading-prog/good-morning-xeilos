# Good Morning Xeilos — Activité Discord Quiz & café

Prototype testable d’une vraie Activité Discord pour la matinale de Louis.

## Ce que fait le prototype

- **Louis animateur** : choix du thème éco (inflation, emploi US, banque centrale, PMI, chômage, journée calme), annonce du jour affichée, lancement du chrono de 20 secondes, révélation, question suivante.
- **Élèves** : ils cliquent une des 4 réponses directement dans l’Activité Discord. Leur nom Discord est récupéré via OAuth et leurs points sont conservés dans `data/scores.json` d’une matinée à l’autre.
- **Sondage café** : résultat de la veille en 5 catégories, sans montant demandé.
- **Vendredi** : bilan de la semaine avec les mêmes 5 catégories.
- **Mise en scène sobre** : couleurs Xeilos bleu nuit / bleu électrique / rouge vif, cadre caméra réservé à Louis, contenu à côté, pas d’effet « show » qui écrase l’animateur.
- **Mode démo hors Discord** : faux pseudos dans un navigateur classique pour tester animateur + élèves dans plusieurs onglets.

Le vocabulaire reste commun à tous les styles de trading, les explications sont neutres, sans méthode Xeilos et sans conseil financier.

---

## 1. Tester tout de suite en mode démo, sans Discord

Prérequis : Node.js 20 ou plus récent.

```bash
cd discord-activity-quiz-cafe
npm install
npm run build:sdk
npm start
```

Ouvre ensuite :

- Animateur : <http://localhost:3000/?host=1&name=Louis>
- Élève 1, dans un autre onglet ou une fenêtre privée : <http://localhost:3000/?name=Camille>
- Élève 2 : <http://localhost:3000/?name=Karim>

Clique « Entrer en mode démo » dans chaque onglet. Louis choisit un thème, lance le chrono, les élèves cliquent, Louis révèle : les bonnes réponses valent 100 points et le tableau des scores se met à jour.

Astuce : pour simuler une autre salle, ajoute `&room=test2` à toutes les adresses.

---

## 2. Créer l’application Discord avec le compte de Louis

Cette étape se fait par Louis lui-même, avec son compte Discord. Aucun mot de passe ne doit être donné à qui que ce soit.

1. Dans Discord, active le **mode développeur** : Paramètres utilisateur → Avancés → Mode développeur. Il sert à lancer une Activité encore en développement et à copier les identifiants.
2. Va sur le portail développeur : <https://discord.com/developers/applications>
3. Clique **New Application**, nomme-la par exemple `Good Morning Xeilos Quiz`, accepte les conditions, puis **Create**.
4. Dans **Installation**, active **User Install** et **Guild Install**.
   - *User Install* : l’application peut être installée sur le compte de Louis, pratique pour tester sur son serveur perso.
   - *Guild Install* : un administrateur peut l’installer sur un serveur, ce qu’il faudra pour Xeilos.
5. Dans **OAuth2** :
   - Copie le **Client ID**.
   - Clique **Reset Secret** pour obtenir le **Client Secret** et garde-le pour le fichier `.env` du serveur. Ne le colle jamais dans le code, un message Discord ou une capture.
   - Dans **Redirects**, ajoute exactement : `https://127.0.0.1`
   - Enregistre.
6. Dans **Activities → Settings**, active **Enable Activities**.
7. Laisse l’onglet **Activities → URL Mappings** ouvert : on y reviendra après le tunnel HTTPS.

> Pendant le développement, seuls le propriétaire de l’application et les membres de son équipe peuvent la lancer. Pour faire tester un ami sur ton serveur perso, il faudra soit l’ajouter à une équipe développeur propriétaire de l’application, soit attendre une installation classique. Le mode démo ci-dessus permet déjà de tester à plusieurs onglets sans cette contrainte.

---

## 3. Configurer le serveur

```bash
cp .env.example .env
```

Remplis `.env` :

```dotenv
PORT=3000
DISCORD_CLIENT_ID=ton_client_id
DISCORD_CLIENT_SECRET=ton_client_secret
HOST_DISCORD_IDS=ton_identifiant_discord_numerique
ALLOW_DEMO=true
```

Pour trouver ton identifiant Discord numérique : mode développeur activé, puis clic droit sur ton pseudo → **Copier l’identifiant**. C’est cet identifiant qui te donne le rôle animateur à coup sûr dans Discord. Plusieurs animateurs possibles, séparés par des virgules.

Sans `HOST_DISCORD_IDS`, le premier connecté à l’Activité devient animateur : pratique pour un test, risqué en vrai si un élève lance l’activité avant toi. Renseigne donc ton identifiant avant le serveur Xeilos.

Lance le serveur en chargeant le fichier `.env` :

```bash
node --env-file=.env server.js
```

Vérifie qu’il répond : <http://localhost:3000/api/health> doit afficher `{"ok":true,...}`.

---

## 4. Exposer le serveur en HTTPS avec un tunnel cloudflared

Discord charge l’Activité depuis une adresse HTTPS publique, via son proxy. Pour tester depuis ton ordinateur, un tunnel temporaire suffit.

1. Installe `cloudflared` depuis le site officiel de Cloudflare, si ce n’est pas déjà fait.
2. Serveur local lancé sur le port 3000, ouvre un second terminal :

```bash
cloudflared tunnel --url http://localhost:3000
```

3. Cloudflared affiche une adresse du type `https://quelque-chose.trycloudflare.com`. Garde ce terminal ouvert pendant tout le test.
4. Dans le portail développeur, **Activities → URL Mappings** :
   - Préfixe : `/`
   - Cible : l’hôte du tunnel **sans** `https://`, par exemple `quelque-chose.trycloudflare.com`
   - Enregistre.
5. À chaque redémarrage du tunnel, l’adresse change : il faudra mettre à jour le mapping. C’est normal en test, l’hébergement définitif aura une adresse stable.

Le client appelle automatiquement l’API via `/.proxy/api/...` quand il tourne dans Discord, et via `/api/...` en local : rien à changer dans le code entre test et production.

---

## 5. Lancer l’Activité dans ton serveur perso

1. Installe l’application sur ton compte ou ton serveur de test depuis la page **Installation** du portail développeur, en suivant le lien d’installation proposé.
2. Rejoins un salon vocal de ton serveur perso.
3. Clique l’icône du **Lanceur d’applications** dans les contrôles de l’appel vocal, cherche `Good Morning Xeilos Quiz`, lance-la.
4. Discord demande l’autorisation de partager ton identité : accepte. L’application ne demande que le scope `identify` : identifiant, nom affiché et avatar.
5. Tu dois voir l’écran avec le panneau **Animateur**. Les autres personnes du salon vocal cliquent **Rejoindre l’activité** sur la tuile affichée.
6. Teste un cycle complet : thème → annonce du jour → chrono → réponses des élèves → révélation → scores. Puis sondage café et bilan du vendredi.

Si l’écran reste blanc : vérifie que le serveur local tourne, que le tunnel est toujours ouvert, que le mapping `/` pointe sur le bon hôte, puis relance l’activité. Si le panneau animateur n’apparaît pas, vérifie `HOST_DISCORD_IDS`.

---

## 6. Ce qu’il faudra pour le serveur Xeilos

C’est là qu’intervient « l’accord de l’école », et c’est simple :

- **Un administrateur du serveur Xeilos** doit installer l’application sur le serveur (Guild Install), ou autoriser son utilisation dans le salon de la matinale.
- Le salon vocal de la matinale doit accorder la permission **Utiliser les Activités** aux élèves, sinon ils ne pourront pas rejoindre le quiz.
- L’école n’a rien à coder ni à héberger : elle autorise, Louis anime.

Avant ce jour-là, il faudra aussi :

1. **Un hébergement HTTPS stable** pour ce serveur Node : un petit hébergeur Node suffit. Le tunnel cloudflared ne sert qu’aux tests, son adresse change à chaque lancement et ton ordinateur doit rester allumé.
2. Mettre à jour le mapping `/` vers l’hôte définitif.
3. Passer `ALLOW_DEMO=false` dans le `.env` de production, pour que seuls les comptes Discord connectés participent.
4. Renseigner `HOST_DISCORD_IDS` avec l’identifiant de Louis.
5. Sauvegarder `data/scores.json`, ou passer à une vraie base de données si le classement devient un rendez-vous officiel. Le fichier JSON suffit pour un prototype et une première saison, mais il vit sur le serveur : si l’hébergeur réinitialise le disque, les scores repartent de zéro.

---

## 7. Structure du projet

```text
discord-activity-quiz-cafe/
├── server.js              # Express : OAuth Discord, salles, quiz, sondage, scores
├── package.json
├── .env.example           # modèle de configuration, aucun vrai secret
├── data/
│   └── scores.json        # scores persistants + résultats des sondages par date
└── public/
    ├── index.html
    ├── styles.css         # couleurs Xeilos, cadre caméra, mise en scène sobre
    ├── app.js             # client : SDK Discord ou mode démo, polling 1 s
    └── vendor/
        └── discord-sdk.mjs  # @discord/embedded-app-sdk bundlé pour le navigateur
```

Après une mise à jour du SDK, régénère le fichier bundlé avec `npm run build:sdk`.

## 8. Limites connues du prototype

- Synchronisation par polling chaque seconde : largement suffisant pour un quiz, pas de WebSocket à maintenir.
- Une salle = une instance d’activité Discord. Deux salons vocaux différents ont deux quiz indépendants, mais le classement est commun.
- Les réponses sont verrouillées dès le clic, le chrono est contrôlé côté serveur.
- Les scores démo et Discord cohabitent dans le même fichier : pense à remettre les scores à zéro depuis le panneau animateur avant le premier vrai lancement.
- Aucune donnée personnelle n’est demandée aux élèves : nom Discord, avatar, réponses au quiz et vote du sondage, rien d’autre.


---

## Mode web autonome `/web` (salons de conférence Discord)

Les Activités Discord ne fonctionnent pas dans les salons de conférence.
Le mode web garde le même visuel et les mêmes fonctions, sans Discord :

- Élèves : ouvrir `https://good-morning-xeilos.onrender.com/web`, taper leur
  pseudo Discord une fois (mémorisé sur le téléphone), aucun compte.
- Animateur : même page, cocher « Je suis l'animateur » et saisir le code
  animateur. Le code vit uniquement dans la variable d'environnement
  `WEB_HOST_CODE` sur Render, jamais dans le dépôt.
- Salle et scores web séparés de ceux de l'Activité Discord.
- Présence : l'animateur voit la liste des pseudos connectés, les élèves le nombre.
- Sauvegarde des scores : boutons animateur « Télécharger la sauvegarde » /
  « Réimporter » (le disque Render gratuit est éphémère : exporter après
  chaque matinale, réimporter après un redéploiement si besoin).

Test local : `WEB_HOST_CODE=code-de-test npm start`, puis
<http://localhost:3000/web> dans deux onglets (animateur + élève).
