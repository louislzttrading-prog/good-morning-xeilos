const params = new URLSearchParams(location.search);
const inDiscord = params.has('frame_id') || location.hostname.endsWith('.discordsays.com');
// Mode web autonome : /web (lien partagé aux élèves, salon de conférence Discord)
const webMode = !inDiscord && (location.pathname.startsWith('/web') || params.get('web') === '1');
if (webMode) document.body.classList.add('web-mode');
const API_BASE = location.hostname.endsWith('.discordsays.com') ? '/.proxy' : '';
const $ = selector => document.querySelector(selector);

const TOKEN_KEY = webMode ? 'gmx-web-token' : 'gmx-token';
let token = sessionStorage.getItem(TOKEN_KEY) || '';
let state = null;
let pollTimer = null;
let clockOffset = 0;

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Erreur ${response.status}`);
  return data;
}

function avatarHtml(user, size = 40) {
  if (user?.avatar) return `<img class="avatar" src="${escapeHtml(user.avatar)}" alt="" width="${size}" height="${size}">`;
  const initial = escapeHtml((user?.name || '?').trim().charAt(0).toUpperCase() || '?');
  return `<span class="avatar avatar-fallback" style="width:${size}px;height:${size}px">${initial}</span>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

async function connectDiscord() {
  $('#loginText').textContent = 'Connexion Discord en cours…';
  const config = await api('/api/config');
  if (!config.clientId) throw new Error('DISCORD_CLIENT_ID manquant côté serveur.');

  const { DiscordSDK } = await import('./vendor/discord-sdk.mjs');
  const sdk = new DiscordSDK(config.clientId);
  await sdk.ready();

  const { code } = await sdk.commands.authorize({
    client_id: config.clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify']
  });

  const session = await api('/api/auth/discord', {
    method: 'POST',
    body: JSON.stringify({ code, roomId: sdk.instanceId, host: params.get('host') === '1' })
  });
  token = session.token;
  sessionStorage.setItem(TOKEN_KEY, token);
  await sdk.commands.authenticate({ access_token: session.access_token });
}

async function connectWeb(name, host, hostCode) {
  localStorage.setItem('gmx-web-name', name);
  if (host) sessionStorage.setItem('gmx-web-host-code', hostCode || '');
  else sessionStorage.removeItem('gmx-web-host-code');
  const session = await api('/api/auth/web', {
    method: 'POST',
    body: JSON.stringify({ name, host, hostCode: host ? hostCode : undefined })
  });
  token = session.token;
  sessionStorage.setItem(TOKEN_KEY, token);
  return session;
}

async function connectDemo(name, host) {
  sessionStorage.setItem('gmx-demo-name', name);
  sessionStorage.setItem('gmx-demo-host', host ? '1' : '0');
  const roomId = params.get('room') || 'demo';
  const session = await api('/api/auth/demo', {
    method: 'POST',
    body: JSON.stringify({ name, host, roomId })
  });
  token = session.token;
  sessionStorage.setItem(TOKEN_KEY, token);
}

const DIFFICULTY_BUTTONS = [
  ['facile', '🟢 Facile · 100 pts'],
  ['intermediaire', '🟠 Intermédiaire · 200 pts'],
  ['expert', '🔴 Expert · 300 pts'],
  ['mixte', '🎲 Mixte · tous niveaux']
];

function renderThemes() {
  const grid = $('#themeGrid');
  grid.innerHTML = '';
  for (const [key, theme] of Object.entries(state.themes)) {
    const button = document.createElement('button');
    button.textContent = `${theme.icon} ${theme.label}`;
    button.className = key === state.theme ? 'active' : '';
    button.onclick = () => hostAction('setTheme', { theme: key });
    grid.append(button);
  }
  const difficultyGrid = $('#difficultyGrid');
  difficultyGrid.innerHTML = '';
  for (const [key, label] of DIFFICULTY_BUTTONS) {
    const button = document.createElement('button');
    button.textContent = label;
    button.className = key === state.difficulty ? 'active' : '';
    button.onclick = () => hostAction('setDifficulty', { difficulty: key });
    difficultyGrid.append(button);
  }
}

function render() {
  if (!state) return;
  clockOffset = state.serverNow - Date.now();
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#meBadge').textContent = `${state.me.name} · ${state.me.role === 'host' ? 'Animateur' : 'Élève'}`;
  $('#hostPanel').hidden = state.me.role !== 'host';
  $('#announcement').textContent = state.announcement ? `📌 ${state.announcement}` : '';
  if (document.activeElement !== $('#announcementInput')) $('#announcementInput').value = state.announcement || '';

  $('#participantCount').textContent = `(${state.participantCount ?? state.participants.length})`;
  $('#participants').innerHTML = (webMode && state.me.role !== 'host')
    ? `<li>${state.participantCount ?? 0} participant(s) connecté(s) dans la salle ☕</li>`
    : state.participants.length
    ? state.participants.map(p => `<li class="with-avatar">${avatarHtml(p, 28)} ${escapeHtml(p.name)} <span class="role">${p.role === 'host' ? '· animateur' : ''}</span></li>`).join('')
    : '<li>Personne pour le moment</li>';

  $('#leaderboard').innerHTML = state.leaderboard.length
    ? state.leaderboard.map(u => `<li class="with-avatar">${avatarHtml(u, 32)} ${escapeHtml(u.name)} <span class="points">${u.points} pts</span>${state.me.role === 'host' ? ` <button class="delete-user" data-user="${escapeHtml(u.id)}" title="Retirer du tableau">✕</button>` : ''}<br><small>${u.correct}/${u.answered} bonnes réponses</small></li>`).join('')
    : '<li>Aucun score pour le moment</li>';
  document.querySelectorAll('.delete-user').forEach(btn => {
    btn.onclick = () => hostAction('deleteUser', { userId: btn.dataset.user });
  });

  const events = state.calendar?.events || [];
  $('#calendarEvents').innerHTML = events.length
    ? events.map((ev, i) => `<li><button class="event ${ev.impact}" data-index="${i}" ${state.me.role !== 'host' ? 'disabled' : ''} title="${state.me.role === 'host' ? 'Cliquer pour en faire le thème du quiz' : ''}"><span class="dot"></span><strong>${escapeHtml(ev.time)}</strong> ${escapeHtml(ev.currency)} · ${escapeHtml(ev.title)}${ev.forecast ? `<br><small>Attendu ${escapeHtml(ev.forecast)}${ev.previous ? ` · précédent ${escapeHtml(ev.previous)}` : ''}</small>` : ''}</button></li>`).join('')
    : `<li class="calendar-empty">${escapeHtml(state.calendar?.error || 'Aucune annonce orange ou rouge aujourd’hui : journée calme ☕')}</li>`;
  document.querySelectorAll('.event').forEach(btn => {
    btn.onclick = () => hostAction('pickEvent', { index: Number(btn.dataset.index) });
  });

  const pollMode = state.phase === 'poll';
  const podiumMode = state.phase === 'podium';
  $('#quizPanel').hidden = pollMode || podiumMode;
  $('#pollPanel').hidden = !pollMode;
  $('#podiumPanel').hidden = !podiumMode;
  if (podiumMode) {
    $('#modeLabel').textContent = 'QUIZ DU MATIN · PODIUM';
    $('#stageTitle').textContent = '🏆 Les champions du jour';
    const medals = ['🥇', '🥈', '🥉'];
    const rows = arr => arr.length
      ? arr.map((u, i) => `<div class="podium-row rank-${i + 1}"><span class="medal">${medals[i]}</span>${avatarHtml(u, i === 0 ? 96 : 72)}<strong>${escapeHtml(u.name)}</strong><span>${u.correct}/${u.answered} bonnes réponses</span><strong class="points">${u.points} pts</strong></div>`).join('')
      : '<p class="calendar-note">Aucun score aujourd’hui pour le moment.</p>';
    $('#podiumContent').innerHTML = `
      <div class="podium">${rows(state.podium?.today || [])}</div>
      <h3 class="podium-month-title">👑 Champions du mois en cours</h3>
      <div class="podium">${rows(state.podium?.month || [])}</div>
      <p class="calendar-note">Les scores s’additionnent chaque matinée : à la fin du mois, on élit le ou les grands champions. Bravo à toutes et à tous, on se retrouve demain café à la main ☕</p>`;
    $('#timer').hidden = true;
    renderThemes();
    return;
  }
  renderThemes();

  if (pollMode) {
    $('#modeLabel').textContent = state.poll.mode === 'week' ? 'BILAN DU VENDREDI' : 'SONDAGE CAFÉ';
    $('#stageTitle').textContent = state.poll.mode === 'week' ? 'Votre semaine, c’était comment ?' : 'Votre journée d’hier, c’était comment ?';
    $('#pollQuestion').textContent = 'Un vote par personne. Le montant est optionnel : partage-le seulement si tu veux.';
    $('#pollChoiceTitle').textContent = state.poll.mode === 'week' ? 'Ta semaine, c’était comment ?' : 'Ta journée, c’était comment ?';
    $('#pollNote').textContent = state.poll.mode === 'week'
      ? 'On est ensemble, dans le gain comme dans la perte. Ce bilan n’a rien d’officiel : c’est juste pour comparer nos semaines, voir si on est beaucoup à avoir gagné ou perdu, et se rassurer tous ensemble avant de démarrer une nouvelle semaine. Le montant est optionnel : partage-le seulement si tu veux.'
      : 'On est ensemble, dans le gain comme dans la perte. Ce sondage n’a rien d’officiel : c’est juste pour comparer nos journées, voir si on est beaucoup à avoir gagné ou perdu, et se rassurer tous ensemble avant de démarrer une nouvelle journée, en fonction de nos résultats de la veille. Le montant est optionnel : partage-le seulement si tu veux.';
    const total = Math.max(state.poll.total, 1);
    const validated = (state.poll.myVote !== null || state.poll.showResults) && !window.__pollEditing;
    $('#pollForm').hidden = validated;
    $('#pollResults').hidden = !validated;
    if (!validated) {
      if (window.__pollChoice === undefined && state.poll.myVote) window.__pollChoice = state.poll.myVote.choice;
      $('#pollChoices').innerHTML = '';
      state.poll.categories.forEach((category, index) => {
        const button = document.createElement('button');
        button.className = `poll-choice${window.__pollChoice === index ? ' selected' : ''}`;
        button.disabled = !state.poll.open;
        button.innerHTML = `<span><strong>${escapeHtml(category.label)}</strong></span>`;
        button.onclick = () => { window.__pollChoice = index; render(); };
        $('#pollChoices').append(button);
      });
      $('#pollValidate').disabled = !state.poll.open || window.__pollChoice === undefined;
      $('#pollValidate').onclick = async () => {
        const raw = $('#pollAmount').value.trim();
        try {
          state = await api('/api/poll/vote', { method: 'POST', body: JSON.stringify({ choice: window.__pollChoice, amount: raw === '' ? null : Number(raw) }) });
          window.__pollEditing = false;
          render();
        } catch (error) { $('#pollStatus').textContent = error.message; }
      };
    } else {
      const fmt = n => `${n > 0 ? '+' : ''}${n.toLocaleString('fr-FR')} $`;
      const list = arr => arr.length ? `<ol>${arr.map(v => `<li>${escapeHtml(v.name)} <strong>${fmt(v.amount)}</strong></li>`).join('')}</ol>` : '<p class="calendar-note">Personne n’a partagé de montant pour le moment.</p>';
      $('#pollResults').innerHTML = `
        <div class="poll-bars">
          ${state.poll.categories.map(c => { const pct = state.poll.total ? Math.round((c.count / total) * 100) : 0; return `<div class="poll-bar"><span>${escapeHtml(c.label)}</span><div class="bar"><i style="width:${pct}%"></i></div><strong>${pct} %</strong><small>${c.count} personne(s)</small></div>`; }).join('')}
        </div>
        <div class="poll-columns">
          <div><h3>🏆 Les 5 plus gros gains</h3>${list(state.poll.topGains || [])}</div>
          <div><h3>💪 Les 5 plus grosses pertes</h3>${list(state.poll.topLosses || [])}<p class="calendar-note">De la plus petite à la plus grosse : si ta ${state.poll.mode === 'week' ? 'semaine' : 'journée'} a piqué, regarde, tu n’es pas seul.</p></div>
        </div>
        ${state.poll.myVote ? '<button id="pollEdit" class="ghost">Modifier mon vote</button>' : ''}`;
      const pollEditBtn = $('#pollEdit'); if (pollEditBtn) pollEditBtn.onclick = () => { window.__pollEditing = true; window.__pollChoice = state.poll.myVote.choice; render(); if (state.poll.myVote.amount !== null) $('#pollAmount').value = state.poll.myVote.amount; };
    }
    $('#pollStatus').textContent = state.poll.open
      ? `${state.poll.total} vote(s) reçu(s).`
      : `Sondage fermé · ${state.poll.total} vote(s).`;
    $('#timer').hidden = true;
    return;
  }

  const theme = state.themes[state.theme];
  $('#modeLabel').textContent = state.question
    ? `QUIZ DU MATIN · ${theme.label.toUpperCase()} · NIVEAU ${state.question.level} ${state.question.levelLabel.toUpperCase()} · ${state.question.points} PTS`
    : `QUIZ DU MATIN · ${theme.label.toUpperCase()}`;
  $('#stageTitle').textContent = `Question ${state.questionIndex + 1} / ${state.questionTotal}`;
  $('#questionText').textContent = state.question?.text || 'Question terminée.';
  $('#choices').innerHTML = '';
  (state.question?.choices || []).forEach((choice, index) => {
    const button = document.createElement('button');
    const revealed = state.phase === 'revealed';
    button.className = [
      'choice',
      state.myAnswer === index ? 'selected' : '',
      revealed && state.question.answer === index ? 'correct' : '',
      revealed && state.myAnswer === index && state.question.answer !== index ? 'wrong' : ''
    ].join(' ');
    button.disabled = state.phase !== 'question' || state.myAnswer !== null;
    const count = state.answerCounts ? `<span class="count">${state.answerCounts[index]} réponse(s)</span>` : '';
    button.innerHTML = `<span class="letter">${'ABCD'[index]}</span><span>${escapeHtml(choice)}</span>${count}`;
    button.onclick = async () => {
      try {
        state = await api('/api/answer', { method: 'POST', body: JSON.stringify({ choice: index }) });
        render();
      } catch (error) {
        if (/Session expirée|401/.test(error.message)) reconnect();
        else $('#quizStatus').textContent = error.message;
      }
    };
    $('#choices').append(button);
  });

  $('#explain').hidden = state.phase !== 'revealed';
  $('#explain').textContent = state.phase === 'revealed' ? `💡 ${state.question.explain}` : '';
  $('#quizStatus').textContent = {
    idle: state.me.role === 'host' ? 'Choisis le thème, puis lance le chrono quand tout le monde est prêt.' : 'Louis va lancer la question dans un instant.',
    question: state.myAnswer === null ? `${state.answeredCount} réponse(s) reçue(s). À toi de cliquer !` : `Réponse enregistrée. ${state.answeredCount} réponse(s) reçue(s).`,
    revealed: state.myAnswer === null ? 'Temps écoulé ou révélation par Louis.' : (state.myAnswer === state.question.answer ? `Bonne réponse : +${state.question.points} points 🎉` : 'Pas cette fois, on apprend et on continue ☕')
  }[state.phase] || '';
  updateTimer();
}

function updateTimer() {
  const timer = $('#timer');
  if (!state || state.phase !== 'question' || !state.deadline) {
    timer.hidden = true;
    return;
  }
  const remaining = Math.max(0, Math.ceil((state.deadline - (Date.now() + clockOffset)) / 1000));
  timer.hidden = false;
  timer.textContent = remaining;
}

let reconnecting = false;
async function reconnect() {
  if (reconnecting) return;
  reconnecting = true;
  try {
    token = '';
    sessionStorage.removeItem(TOKEN_KEY);
    if (inDiscord) {
      await connectDiscord();
    } else if (webMode) {
      const name = localStorage.getItem('gmx-web-name');
      if (!name) return;
      const code = sessionStorage.getItem('gmx-web-host-code');
      await connectWeb(name, Boolean(code), code || '');
    } else {
      const name = sessionStorage.getItem('gmx-demo-name');
      if (!name) return;
      await connectDemo(name, sessionStorage.getItem('gmx-demo-host') === '1');
    }
    state = await api('/api/state');
    render();
  } catch (error) {
    $('#quizStatus').textContent = webMode ? 'Reconnexion en cours… ton pseudo et ton score sont conservés.' : 'Reconnexion en cours… si ça dure, ferme puis relance l’activité.';
  } finally {
    reconnecting = false;
  }
}

async function refresh() {
  if (!token) return;
  try {
    state = await api('/api/state');
    render();
  } catch (error) {
    if (/Session expirée|401/.test(error.message)) { reconnect(); return; }
    $('#quizStatus').textContent = error.message;
  }
}

async function hostAction(action, extra = {}) {
  try {
    state = await api('/api/host/action', { method: 'POST', body: JSON.stringify({ action, ...extra }) });
    render();
  } catch (error) {
    if (/Session expirée|401/.test(error.message)) { reconnect(); return; }
    $('#quizStatus').textContent = error.message;
  }
}

function bindHostControls() {
  $('#saveAnnouncement').onclick = () => hostAction('setAnnouncement', { announcement: $('#announcementInput').value });
  $('#startQuestion').onclick = () => hostAction('startQuestion');
  $('#reveal').onclick = () => hostAction('reveal');
  $('#nextQuestion').onclick = () => hostAction('nextQuestion');
  $('#endQuiz').onclick = () => hostAction('endQuiz');
  $('#openYesterday').onclick = () => hostAction('openPoll', { mode: 'yesterday' });
  $('#openWeek').onclick = () => hostAction('openPoll', { mode: 'week' });
  $('#showPollResults').onclick = () => hostAction('showPollResults');
  $('#closePoll').onclick = () => hostAction('closePoll');
  $('#resetPoll').onclick = () => hostAction('resetPoll');
  let resetArmed = false;
  $('#resetScores').onclick = event => {
    if (!resetArmed) {
      resetArmed = true;
      event.target.textContent = '⚠️ Cliquer encore pour confirmer la remise à zéro';
      setTimeout(() => { resetArmed = false; event.target.textContent = 'Remettre les scores à zéro'; }, 5000);
      return;
    }
    resetArmed = false;
    event.target.textContent = 'Remettre les scores à zéro';
    hostAction('resetScores');
  };
  $('#refreshCalendar').onclick = () => hostAction('refreshCalendar');
  if (webMode) {
    $('#backupScores').hidden = false;
    $('#importLabel').hidden = false;
    $('#changePseudo').hidden = false;
    $('#changePseudo').onclick = () => {
      localStorage.removeItem('gmx-web-name');
      sessionStorage.removeItem('gmx-web-host-code');
      sessionStorage.removeItem(TOKEN_KEY);
      location.reload();
    };
    $('#backupScores').onclick = async () => {
      try {
        const data = await api('/api/host/backup');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `good-morning-xeilos-scores-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (error) { $('#quizStatus').textContent = error.message; }
    };
    $('#importScores').onchange = async event => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const result = await api('/api/host/import', { method: 'POST', body: JSON.stringify(data) });
        $('#quizStatus').textContent = `Sauvegarde réimportée (${result.imported} élève(s) restauré(s)).`;
        await refresh();
      } catch (error) { $('#quizStatus').textContent = error.message; }
      event.target.value = '';
    };
  }
}

async function boot() {
  bindHostControls();
  setInterval(() => {
    $('#clock').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    updateTimer();
  }, 250);

  try {
    if (inDiscord) {
      await connectDiscord();
    } else if (token) {
      try { await refresh(); } catch { token = ''; sessionStorage.removeItem(TOKEN_KEY); }
    }
    if (webMode && !token) {
      // Pseudo déjà mémorisé sur ce téléphone : on entre directement.
      const savedName = localStorage.getItem('gmx-web-name');
      const savedCode = sessionStorage.getItem('gmx-web-host-code');
      if (savedName) {
        try { await connectWeb(savedName, Boolean(savedCode), savedCode || ''); }
        catch { sessionStorage.removeItem('gmx-web-host-code'); await connectWeb(savedName, false, ''); }
      }
    }
    if (!inDiscord && !token) {
      const config = await api('/api/config');
      if (webMode) {
        $('#loginText').textContent = 'Bienvenue dans la matinale ! Tape ton pseudo Discord, exactement comme sur le serveur, pour apparaître au classement.';
        document.querySelector('label[for="demoName"]').textContent = 'Ton pseudo Discord';
        $('#demoName').placeholder = 'Ex. karim_trading';
        $('#demoName').value = localStorage.getItem('gmx-web-name') || '';
        $('#loginSubmit').textContent = 'Entrer dans la salle ☕';
        $('#demoForm small').textContent = 'Aucun compte, aucun mot de passe : ton pseudo est mémorisé sur ton téléphone pour les prochaines matinées.';
        $('#demoForm').hidden = false;
        return;
      }
      $('#loginText').textContent = config.demoAllowed
        ? 'Tu es hors Discord : mode démo pour tester l’animateur et les élèves dans plusieurs onglets.'
        : 'Ouvre cette application depuis Discord.';
      $('#demoForm').hidden = !config.demoAllowed;
      $('#demoName').value = params.get('name') || '';
      $('#demoHost').checked = params.get('host') === '1';
      return;
    }
    await refresh();
    clearInterval(pollTimer);
    pollTimer = setInterval(refresh, 1000);
  } catch (error) {
    $('#loginError').textContent = error.message;
    $('#loginText').textContent = 'La connexion a échoué. Vérifie la configuration Discord dans le README.';
  }
}

$('#demoHost').addEventListener('change', event => {
  $('#hostCodeLabel').hidden = !(webMode && event.target.checked);
});
$('#demoForm').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    if (webMode) await connectWeb($('#demoName').value, $('#demoHost').checked, $('#hostCode').value);
    else await connectDemo($('#demoName').value, $('#demoHost').checked);
    await refresh();
    clearInterval(pollTimer);
    pollTimer = setInterval(refresh, 1000);
  } catch (error) {
    $('#loginError').textContent = error.message;
  }
});

boot();
