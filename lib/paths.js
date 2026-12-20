// Where saved data lives. On Vercel only /tmp is writable; lib/persist.js
// copies it to and from the cloud database around each request.
// One hub can hold several teams (the owner's own team, and Dibya's). Each request runs "in" one team, and that
// team's files live in its own folder: the owner's team in DATA itself, any other in DATA/teams/<id>.
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');

const CLOUD = Boolean(process.env.VERCEL);
const DATA = CLOUD ? '/tmp/tm-hub-data' : path.join(__dirname, '..', 'data');
const MAIN = 'main';

const store = new AsyncLocalStorage();
const safeId = (id) => (/^[a-z0-9-]{1,24}$/.test(String(id || '')) ? String(id) : MAIN);
// the team the current request (or timer run) belongs to
const teamId = () => safeId(store.getStore());
// that team's data folder
const dataDir = (id = teamId()) => (safeId(id) === MAIN ? DATA : path.join(DATA, 'teams', safeId(id)));
// run fn as the given team; everything it awaits stays in that team
const inTeam = (id, fn) => store.run(safeId(id), fn);

// true when the current team is switched off in teams.json ("paused": true): it sends no mail of any kind
const teamPaused = (id = teamId()) => {
  try {
    const list = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', 'teams.json'), 'utf8'));
    return Array.isArray(list) && list.some((t) => t && t.id === safeId(id) && t.paused === true);
  } catch {
    return false;
  }
};

module.exports = { DATA, CLOUD, MAIN, teamId, dataDir, inTeam, teamPaused };
