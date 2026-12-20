/* Editorial match-day brief. All statements are derived from the official calendar snapshot. */
const ZONE = 'Europe/Moscow';
const CLUB = 'https://www.ak-bars.ru';
const OFFICIAL_CALENDAR = CLUB + '/calendar';
const HOME_TICKETS = CLUB + '/tickets';
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const timeWithZone = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const format = (options) => new Intl.DateTimeFormat('ru-RU', {timeZone: ZONE, ...options});
const dayFmt = format({day: 'numeric', month: 'long'});
const timeFmt = format({hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const dayParts = new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'});
const rendered = new WeakMap();

function dayKey(date) {
  const values = Object.fromEntries(dayParts.formatToParts(date).map(({type, value}) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function rowOf(game) {
  if (!game || typeof game.opponent !== 'string' || !game.opponent.trim() ||
      typeof game.home !== 'boolean' || !['scheduled', 'final', 'postponed'].includes(game.status) ||
      typeof game.start !== 'string' || !(dateOnly.test(game.start) || timeWithZone.test(game.start))) return null;
  const untimed = dateOnly.test(game.start);
  const localDay = game.start.slice(0, 10);
  const checkDate = new Date(localDay + 'T12:00:00+03:00');
  if (!Number.isFinite(+checkDate) || dayKey(checkDate) !== localDay) return null;
  const when = untimed ? checkDate : new Date(game.start);
  if (!Number.isFinite(+when)) return null;
  const opponent = game.opponent.trim();
  return {...game, opponent, when, day: dayKey(when), untimed};
}

const noun = (n, variants) => variants[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2];
const hasScore = g => Number.isInteger(g.scoreFor) && Number.isInteger(g.scoreAgainst) && g.scoreFor >= 0 && g.scoreAgainst >= 0;
const finish = g => ({OT:' в овертайме', SO:' по буллитам'})[g.finishType] || '';
const titleOf = g => g.home ? `«Ак Барс» — «${g.opponent}»` : `«${g.opponent}» — «Ак Барс»`;
const calendarMoment = (g, showDate = true) => (showDate ? dayFmt.format(g.when) + ', ' : '') +
  (g.untimed ? 'время уточняется' : timeFmt.format(g.when) + ' МСК');
const sameOpponent = (a, b) => a.localeCompare(b, 'ru', {sensitivity: 'base'}) === 0;
const recap = g => `«Ак Барс» ${g.scoreFor > g.scoreAgainst ? 'выиграл' : g.scoreFor < g.scoreAgainst ? 'уступил' : 'сыграл вничью'} ${g.scoreFor}:${g.scoreAgainst}${finish(g)}`;
const hasFutureTime = (g, now, today) => g.status === 'scheduled' && (g.untimed ? g.day >= today : g.when > now);
const byChronology = (a, b) => a.day.localeCompare(b.day) || Number(a.untimed) - Number(b.untimed) || a.when - b.when;
const location = g => [g.venue, g.city].find(v => typeof v === 'string' && v.trim())?.trim() || '';

function exactClubPage(game) {
  if (!game || !/^\d+$/.test(String(game.id)) || typeof game.url !== 'string') return null;
  try {
    const url = new URL(game.url);
    return url.origin === CLUB && url.pathname === '/results/' + game.id &&
      !url.username && !url.password ? url.origin + url.pathname : null;
  } catch {
    return null;
  }
}

export function matchdayStory(data, now = new Date()) {
  const today = dayKey(now);
  const games = (Array.isArray(data?.games) ? data.games : []).map(rowOf).filter(Boolean).sort(byChronology);
  const finished = games.filter(g => g.status === 'final' && hasScore(g) &&
    (g.untimed ? g.day <= today : g.when <= now)).reverse();
  const nextGames = games.filter(g => hasFutureTime(g, now, today));
  // Do not skip to the next fixture as soon as the scheduled puck drop passes.
  const dayGame = nextGames.find(g => g.day === today) ||
    games.find(g => g.day === today && g.status === 'scheduled') ||
    finished.find(g => g.day === today) ||
    games.find(g => g.day === today && g.status === 'postponed');
  const current = dayGame || nextGames[0] || null;
  let lead = 'В календаре клуба пока нет новых подтверждённых дат.';
  const notes = [];

  if (current) {
    const prefix = current.day === today ? 'Сегодня' : 'Ближайшая игра';
    const title = titleOf(current);
    const venue = location(current);
    if (current.status === 'postponed') {
      lead = `${title}. Матч перенесён, новое время пока не подтверждено.`;
    } else if (current.status === 'final') {
      lead = `${prefix}: ${title}. ${recap(current)}.`;
    } else if (!current.untimed && current.when <= now) {
      lead = `${title}. По расписанию старт в ${calendarMoment(current, false)}${venue ? ` · ${venue}` : ''}. Подтверждённого счёта пока нет.`;
    } else {
      lead = `${prefix}: ${title} · ${calendarMoment(current, current.day !== today)}${venue ? ` · ${venue}` : ''}.`;
    }

    const previous = finished.find(g => sameOpponent(g.opponent, current.opponent) && g.when < current.when && g.id !== current.id);
    if (previous) {
      const wasHome = previous.home ? 'в Казани' : 'на выезде';
      const contrast = current.status === 'scheduled' && previous.home !== current.home
        ? (current.home ? 'Теперь играют дома.' : 'Теперь встреча на льду соперника.')
        : '';
      notes.push({
        title: 'Как сыграли в прошлый раз',
        text: `${dayFmt.format(previous.when)}, ${wasHome}: ${recap(previous)}.${contrast ? ' ' + contrast : ''}`
      });
    }
  }

  const nextHome = nextGames.find(g => g.home && g.id !== current?.id);
  if (nextHome && (!current?.home || current.status === 'final')) {
    notes.push({
      title: 'Следующая домашняя игра',
      gameId: String(nextHome.id),
      action: 'Открыть домашний матч',
      text: `${titleOf(nextHome)} · ${calendarMoment(nextHome)}${location(nextHome) ? ` · ${location(nextHome)}` : ''}.`
    });
  }

  if (current?.status === 'scheduled' && !current.home && nextHome) {
    const continuation = nextGames.filter(g => !g.home && byChronology(g, current) > 0 && byChronology(g, nextHome) < 0);
    if (continuation.length) {
      const n = continuation.length + 1;
      const stops = continuation.slice(0, 2).map(g =>
        typeof g.city === 'string' && g.city.trim() ? g.city.trim() : `«${g.opponent}»`);
      notes.push({
        title: 'Выездная серия',
        text: `До возвращения домой по расписанию: ${n} ${noun(n, ['выезд', 'выезда', 'выездов'])}. Дальше: ${stops.join(' и ')}.`
      });
    }
  }

  const exact = exactClubPage(current);
  return {
    lead,
    notes,
    links: [
      exact ? {label: current.status === 'final' ? 'Итог на сайте клуба' : 'Матч-центр клуба', href: exact}
            : {label: 'Календарь клуба', href: OFFICIAL_CALENDAR},
      {label: 'Билеты на домашние игры', href: HOME_TICKETS}
    ]
  };
}

export function renderMatchday(data, {now = new Date(), root = document} = {}) {
  const lead = root.getElementById('matchday-lead');
  const notes = root.getElementById('matchday-notes');
  const links = root.getElementById('matchday-links');
  if (!lead || !notes || !links) return;
  const {createElement: create} = root;
  const element = (tag, cls, text) => {
    const node = create.call(root, tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const brief = matchdayStory(data, now);
  const signature = JSON.stringify(brief);
  if (rendered.get(lead) === signature) return;
  if (lead.textContent !== brief.lead) lead.textContent = brief.lead;
  notes.replaceChildren(...brief.notes.map(({title, text, action, gameId}) => {
    const card = element('article', 'matchday-note');
    card.append(element('h3', '', title), element('p', '', text));
    if (action && gameId && root.defaultView?.AkBarsApp?.openMatch) {
      const button = element('button', 'matchday-action', action);
      button.type = 'button';
      button.setAttribute('aria-haspopup', 'dialog');
      button.addEventListener('click', () => root.defaultView.AkBarsApp.openMatch(gameId, button));
      card.append(button);
    }
    return card;
  }));
  links.replaceChildren(...brief.links.map(({label, href}) => {
    const link = element('a', 'matchday-link', label);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }));
  rendered.set(lead, signature);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  let snapshot = window.AkBarsApp?.getData?.();
  const repaint = ({detail: now} = {}) => { if (snapshot) renderMatchday(snapshot, now instanceof Date ? {now} : {}); };
  window.addEventListener('akbars:games', ({detail}) => { snapshot = detail; repaint(); });
  window.addEventListener('akbars:clock', repaint);
  repaint();
}
