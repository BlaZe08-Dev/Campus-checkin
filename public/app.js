import { firebaseConfig, EVENT } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut,
  GoogleAuthProvider, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, onSnapshot, collection,
  query, orderBy, writeBatch, updateDoc, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';

// ---------- Firebase ----------
// Local testing: run `npm run serve`, then open http://localhost:5000/?emulator
const useEmulator = ['localhost', '127.0.0.1'].includes(location.hostname)
  && new URLSearchParams(location.search).has('emulator');
const app = initializeApp(useEmulator
  ? { ...firebaseConfig, apiKey: 'demo-key', projectId: 'demo-campus-checkin', authDomain: 'localhost' }
  : firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
if (useEmulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { (typeof el === 'string' ? $(el) : el).hidden = !on; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLL_RE = /^[A-Z0-9-]{3,20}$/;
const normRoll = (r) => r.trim().toUpperCase().replace(/\s+/g, '');
const normName = (n) => n.trim().replace(/\s+/g, ' ');
const passId = (uid) => uid.slice(0, 8).toUpperCase();
const ms = (ts) => (ts?.toMillis ? ts.toMillis() : 0);
const fmtTime = (ts) => (ts?.toDate
  ? ts.toDate().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '');
function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ms(ts)) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtTime(ts);
}
const initials = (name) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function toast(msg, kind = '', action = null) {
  const t = $('toast');
  $('toastMsg').textContent = msg;
  t.className = `toast ${kind}`;
  const act = $('toastAct');
  show(act, !!action);
  if (action) {
    act.textContent = action.label;
    act.onclick = () => { show(t, false); action.fn(); };
  }
  show(t);
  clearTimeout(toast._t);
  toast._t = setTimeout(() => show(t, false), action ? 6000 : 3200);
}

function celebrate() {
  const c = $('celebrate');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#3b2fd9', '#ff6b3d', '#138a52', '#ffc53d', '#6d4dff'];
  c.innerHTML = Array.from({ length: 36 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${colors[i % 5]};animation-delay:${Math.random() * 0.4}s;transform:rotate(${Math.random() * 360}deg)"></i>`).join('');
  show(c);
  setTimeout(() => show(c, false), 2600);
}

function view(name) {
  for (const v of ['viewLoading', 'viewLogin', 'viewMain']) show(v, v === name);
}

// ---------- static event info ----------
document.title = `${EVENT.name} · Check-In`;
$('eventName').textContent = EVENT.name;
$('eventTagline').textContent = EVENT.tagline;
$('heroTitle').textContent = EVENT.name;
$('heroDate').textContent = EVENT.date;
$('heroVenue').textContent = EVENT.venue;
$('fBranch').insertAdjacentHTML('beforeend',
  EVENT.branches.map((b) => `<option>${esc(b)}</option>`).join(''));

// ---------- state ----------
const state = {
  user: null, isOrganizer: false, myReg: null, lastStatus: null, loaded: false,
  attendees: [], filter: 'all', search: '', sort: 'new',
  unsubs: [],
};
function cleanup() {
  state.unsubs.forEach((u) => u());
  state.unsubs = [];
  state.myReg = null; state.lastStatus = null; state.attendees = []; state.loaded = false;
  state.isOrganizer = false;
}

// ---------- auth ----------
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

$('signInBtn').addEventListener('click', async () => {
  show('loginError', false);
  const btn = $('signInBtn');
  btn.disabled = true; $('signInLabel').textContent = 'Opening Google…';
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) {
      signInWithRedirect(auth, provider);
      return;
    }
    if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) {
      $('loginError').textContent = e.code === 'auth/unauthorized-domain'
        ? 'This website address is not authorised for sign-in yet (Firebase → Authentication → Settings → Authorized domains).'
        : `Sign-in failed: ${e.message}`;
      show('loginError');
    }
  } finally {
    btn.disabled = false; $('signInLabel').textContent = 'Continue with Google';
  }
});
$('signOutBtn').addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  cleanup();
  state.user = user;
  // never carry one person's form input / pass QR over to the next account on this device
  $('regForm').reset();
  showStep('form');
  clearFieldMsgs();
  $('pQr').innerHTML = ''; delete $('pQr').dataset.uid;
  $('search').value = ''; state.search = '';
  if (!user) {
    show('userBox', false);
    view('viewLogin');
    return;
  }
  $('fName').value = user.displayName || '';
  view('viewLoading');
  $('userName').textContent = user.displayName || 'Signed in';
  $('userEmail').textContent = user.email;
  if (user.photoURL) $('userPhoto').src = user.photoURL;
  show('userPhoto', !!user.photoURL);
  show('userBox');

  // Organizer? (allow-list in Firestore, enforced by security rules)
  try {
    const snap = await getDoc(doc(db, 'organizers', user.email.toLowerCase()));
    state.isOrganizer = snap.exists();
  } catch { state.isOrganizer = false; }

  // Live subscription to my own registration / pass
  state.unsubs.push(onSnapshot(doc(db, 'registrations', user.uid), (snap) => {
    state.myReg = snap.exists() ? snap.data({ serverTimestamps: 'estimate' }) : null;
    renderMe();
    view('viewMain');
  }, (err) => {
    console.error(err);
    toast('Could not load your registration. Check your connection.', 'bad');
    view('viewMain');
  }));

  show('orgTabs', state.isOrganizer);
  if (state.isOrganizer) {
    selectTab('dashboard');
    renderDashboard();
    const q = query(collection(db, 'registrations'), orderBy('registeredAt', 'desc'));
    state.unsubs.push(onSnapshot(q, (snap) => {
      state.attendees = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      state.loaded = true;
      renderDashboard();
    }, (err) => {
      console.error(err);
      toast('Organizer data could not be loaded (permission denied?).', 'bad');
    }));
  } else {
    selectTab('me');
  }
});

// ---------- tabs ----------
function selectTab(tab) {
  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.tab === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on);
  });
  show('panelDashboard', tab === 'dashboard' && state.isOrganizer);
  show('panelMe', tab === 'me' || !state.isOrganizer);
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => selectTab(t.dataset.tab)));

// ---------- student: registration (form → review → confirm) ----------
function showStep(step) {
  show('stepForm', step === 'form');
  show('stepReview', step === 'review');
  $('prog2').classList.toggle('on', step === 'review');
  show('regError', false);
}

function clearFieldMsgs() {
  for (const [id, m] of [['fName', 'mName'], ['fRoll', 'mRoll'], ['fBranch', 'mBranch']]) {
    $(id).classList.remove('invalid', 'valid');
    $(id).removeAttribute('aria-invalid');
    $(m).textContent = m === 'mRoll' ? 'Letters, numbers and hyphens (3–20 characters).' : '';
    $(m).className = `field-msg${m === 'mRoll' ? ' hint' : ''}`;
  }
}

function validate(field, showErrors = true) {
  const checks = {
    fName: () => (normName($('fName').value).length >= 2 ? '' : 'Please enter your full name.'),
    fRoll: () => (ROLL_RE.test(normRoll($('fRoll').value)) ? '' : 'Use 3–20 letters, numbers or hyphens.'),
    fBranch: () => ($('fBranch').value ? '' : 'Please select your branch.'),
  };
  const msgs = { fName: 'mName', fRoll: 'mRoll', fBranch: 'mBranch' };
  const err = checks[field]();
  const input = $(field);
  const msg = $(msgs[field]);
  if (err && showErrors) {
    input.classList.add('invalid'); input.classList.remove('valid');
    input.setAttribute('aria-invalid', 'true');
    msg.textContent = err; msg.className = 'field-msg err';
  } else if (!err) {
    input.classList.remove('invalid'); input.classList.add('valid');
    input.removeAttribute('aria-invalid');
    msg.textContent = field === 'fRoll' ? `Will be saved as ${normRoll(input.value)}` : '';
    msg.className = `field-msg${field === 'fRoll' ? ' hint' : ''}`;
  }
  return !err;
}

// live feedback: roll number shown upper-case as you type; errors appear once you leave a field
$('fRoll').addEventListener('input', (e) => {
  const pos = e.target.selectionStart;
  e.target.value = e.target.value.toUpperCase();
  e.target.setSelectionRange(pos, pos);
  if (e.target.classList.contains('invalid') || ROLL_RE.test(normRoll(e.target.value))) validate('fRoll');
});
for (const f of ['fName', 'fRoll', 'fBranch']) {
  $(f).addEventListener('blur', () => { if ($(f).value) validate(f); });
  $(f).addEventListener('change', () => validate(f));
}

$('regForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const ok = ['fName', 'fRoll', 'fBranch'].map((f) => validate(f)).every(Boolean);
  if (!ok) { document.querySelector('.invalid')?.focus(); return; }
  const rows = [
    ['Name', normName($('fName').value)],
    ['Roll number', normRoll($('fRoll').value)],
    ['Branch', $('fBranch').value],
    ['Email', state.user.email],
  ];
  $('reviewList').innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  showStep('review');
  $('regSubmit').focus();
});
$('backBtn').addEventListener('click', () => { showStep('form'); $('fName').focus(); });

$('regSubmit').addEventListener('click', async () => {
  const name = normName($('fName').value);
  const roll = normRoll($('fRoll').value);
  const branch = $('fBranch').value;
  const btn = $('regSubmit');
  btn.disabled = true; btn.textContent = 'Creating your pass…';
  const u = state.user;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'registrations', u.uid), {
      uid: u.uid, name, roll, branch, email: u.email,
      status: 'registered', registeredAt: serverTimestamp(),
      checkedInAt: null, checkedInBy: null,
    });
    batch.set(doc(db, 'rolls', roll), { uid: u.uid });
    await batch.commit();
    toast('You are registered. Here is your pass!', 'ok');
  } catch (ex) {
    console.error(ex);
    const err = $('regError');
    err.textContent = ex.code === 'permission-denied'
      ? `Roll number ${roll} is already registered. Check it, or contact an organizer if this is a mistake.`
      : `Could not submit: ${ex.message}`;
    show(err);
  } finally {
    btn.disabled = false; btn.textContent = 'Confirm & get my pass';
  }
});

// ---------- student: pass ----------
function renderMe() {
  const r = state.myReg;
  show('registerCard', !r);
  show('passWrap', !!r);
  if (!r) {
    $('fEmail').value = state.user.email;
    return;
  }
  $('pEvent').textContent = EVENT.name;
  $('pMeta').textContent = `${EVENT.date} · ${EVENT.venue}`;
  $('pName').textContent = r.name;
  $('pRoll').textContent = r.roll;
  $('pBranch').textContent = r.branch;
  $('pEmail').textContent = r.email;
  $('pId').textContent = `PASS ${passId(state.user.uid)}`;

  const inside = r.status === 'checked_in';
  $('pass').classList.toggle('used', inside);
  $('pStatusBand').className = `status-band ${inside ? 'ok' : 'warn'}`;
  $('pStatusIco').textContent = inside ? '✓' : '●';
  $('pStatus').textContent = inside ? 'Checked in' : 'Registered: not checked in yet';
  $('pStatusSub').textContent = inside
    ? `Entry recorded ${fmtTime(r.checkedInAt)}. Enjoy the event!`
    : 'Show this QR code at the entrance.';
  $('pFoot').textContent = `Registered ${fmtTime(r.registeredAt)} · Pass ID ${passId(state.user.uid)}`;

  const qr = $('pQr');
  if (qr.dataset.uid !== state.user.uid && window.QRCode) {
    qr.innerHTML = '';
    // eslint-disable-next-line no-new
    new window.QRCode(qr, { text: `CAMPUSPASS:${state.user.uid}`, width: 148, height: 148, correctLevel: window.QRCode.CorrectLevel.M });
    qr.dataset.uid = state.user.uid;
  }

  if (state.lastStatus && state.lastStatus !== r.status && inside) {
    toast('You are checked in. Welcome! 🎉', 'ok');
    celebrate();
    navigator.vibrate?.(120);
  }
  state.lastStatus = r.status;
}
$('printBtn').addEventListener('click', () => window.print());

// ---------- organizer: dashboard ----------
function matches(a, q) {
  return a.name.toLowerCase().includes(q)
    || a.roll.toLowerCase().includes(q)
    || passId(a.id).toLowerCase().includes(q)
    || (a.email || '').toLowerCase().includes(q);
}
function visible() {
  const q = state.search.trim().toLowerCase();
  const list = state.attendees.filter((a) => (state.filter === 'all' || a.status === state.filter) && (!q || matches(a, q)));
  const sorters = {
    new: (x, y) => ms(y.registeredAt) - ms(x.registeredAt),
    name: (x, y) => x.name.localeCompare(y.name),
    roll: (x, y) => x.roll.localeCompare(y.roll, undefined, { numeric: true }),
    recent: (x, y) => ms(y.checkedInAt) - ms(x.checkedInAt),
  };
  return list.sort(sorters[state.sort]);
}

function highlight(text, q) {
  const s = String(text);
  if (!q) return esc(s);
  const i = s.toLowerCase().indexOf(q);
  if (i < 0) return esc(s);
  return `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + q.length))}</mark>${esc(s.slice(i + q.length))}`;
}

function renderDashboard() {
  if (!state.loaded) return; // skeleton rows stay until first snapshot
  const all = state.attendees;
  const total = all.length;
  const inList = all.filter((a) => a.status === 'checked_in');
  const pct = total ? Math.round((inList.length / total) * 100) : 0;
  $('sTotal').textContent = total;
  $('sIn').textContent = inList.length;
  $('sPending').textContent = total - inList.length;
  $('sPct').textContent = `${pct}%`;
  $('sBar').style.width = `${pct}%`;
  $('cAll').textContent = total;
  $('cWait').textContent = total - inList.length;
  $('cIn').textContent = inList.length;

  // recent feed
  const recent = [...inList].sort((x, y) => ms(y.checkedInAt) - ms(x.checkedInAt)).slice(0, 6);
  $('feed').innerHTML = recent.length
    ? recent.map((a) => `<li><span class="avatar">${esc(initials(a.name))}</span><div><b>${esc(a.name)}</b><div class="small muted">${esc(a.roll)} · ${esc(ago(a.checkedInAt))}</div></div></li>`).join('')
    : '<li class="muted small">No one checked in yet.</li>';

  // by branch
  const by = new Map();
  for (const a of all) {
    const e = by.get(a.branch) || { t: 0, i: 0 };
    e.t += 1; if (a.status === 'checked_in') e.i += 1;
    by.set(a.branch, e);
  }
  $('branches').innerHTML = [...by.entries()].sort((x, y) => y[1].t - x[1].t).map(([b, e]) => `
    <li><div class="br-top"><span>${esc(b)}</span><span class="mono small">${e.i}/${e.t}</span></div>
    <div class="bar thin"><div style="width:${Math.round((e.i / e.t) * 100)}%"></div></div></li>`).join('')
    || '<li class="muted small">No registrations yet.</li>';

  // table
  const q = state.search.trim().toLowerCase();
  const list = visible();
  $('rows').innerHTML = list.map((a) => {
    const inside = a.status === 'checked_in';
    return `<tr data-id="${esc(a.id)}" class="${inside ? 'is-in' : ''}">
      <td data-label="Name"><div class="who"><span class="avatar ${inside ? 'ok' : ''}">${esc(initials(a.name))}</span><div><b>${highlight(a.name, q)}</b><div class="muted small">${highlight(a.email, q)} · <span class="mono">${highlight(passId(a.id), q)}</span></div></div></div></td>
      <td data-label="Roll no." class="mono">${highlight(a.roll, q)}</td>
      <td data-label="Branch" class="small">${esc(a.branch)}</td>
      <td data-label="Status">${inside
        ? `<span class="status ok sm">✓ Checked in</span><div class="muted small">${esc(ago(a.checkedInAt))}</div>`
        : '<span class="status warn sm">Waiting</span>'}</td>
      <td class="actions">${inside
        ? `<button class="btn ghost sm" data-act="undo" data-id="${esc(a.id)}">Undo</button>`
        : `<button class="btn primary sm" data-act="checkin" data-id="${esc(a.id)}">Mark Checked In</button>`}</td>
    </tr>`;
  }).join('');

  const empty = $('emptyMsg');
  if (list.length) show(empty, false);
  else {
    empty.innerHTML = total === 0
      ? '<b>No registrations yet</b><p class="muted">Share the website link with students. Registrations will appear here live.</p>'
      : `<b>No attendees match</b><p class="muted">${q ? `Nothing for “${esc(state.search)}”. ` : ''}Try another search or filter.</p>`;
    show(empty);
  }
}
// keep "x min ago" labels fresh
setInterval(() => { if (state.isOrganizer && !$('panelDashboard').hidden) renderDashboard(); }, 30000);

async function checkIn(id) {
  const a = state.attendees.find((x) => x.id === id);
  if (!a || a.status === 'checked_in') return false;
  try {
    await updateDoc(doc(db, 'registrations', id), {
      status: 'checked_in', checkedInAt: serverTimestamp(), checkedInBy: state.user.email.toLowerCase(),
    });
    toast(`${a.name} checked in ✓`, 'ok', { label: 'Undo', fn: () => undoCheckIn(id) });
    return true;
  } catch (ex) {
    console.error(ex);
    toast(`Check-in failed: ${ex.code || ex.message}`, 'bad');
    renderDashboard();
    return false;
  }
}

async function undoCheckIn(id) {
  const a = state.attendees.find((x) => x.id === id);
  try {
    await updateDoc(doc(db, 'registrations', id), { status: 'registered', checkedInAt: null, checkedInBy: null });
    toast(`Check-in undone for ${a?.name ?? 'attendee'}`);
  } catch (ex) {
    console.error(ex);
    toast(`Undo failed: ${ex.code || ex.message}`, 'bad');
  }
}

$('rows').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const { act, id } = btn.dataset;
  if (act === 'checkin') { btn.disabled = true; btn.textContent = 'Checking in…'; checkIn(id); }
  if (act === 'undo') {
    // two-step confirm without a blocking dialog
    if (btn.dataset.armed) { btn.disabled = true; undoCheckIn(id); return; }
    btn.dataset.armed = '1'; btn.textContent = 'Confirm undo?'; btn.classList.add('danger');
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Undo'; btn.classList.remove('danger'); } }, 3000);
  }
});

$('search').addEventListener('input', (e) => { state.search = e.target.value; renderDashboard(); });
$('search').addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { e.target.value = ''; state.search = ''; renderDashboard(); return; }
  if (e.key !== 'Enter') return;
  const waiting = visible().filter((a) => a.status === 'registered');
  if (waiting.length === 1) {
    e.preventDefault();
    if (await checkIn(waiting[0].id)) { e.target.value = ''; state.search = ''; renderDashboard(); }
  } else if (state.search) {
    toast(waiting.length ? `${waiting.length} waiting attendees match, so narrow the search.` : 'No waiting attendee matches.');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && state.isOrganizer && !$('panelDashboard').hidden
      && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault(); $('search').focus();
  }
});
$('filters').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  state.filter = chip.dataset.filter;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderDashboard();
});
$('sortSel').addEventListener('change', (e) => { state.sort = e.target.value; renderDashboard(); });

$('csvBtn').addEventListener('click', () => {
  const cols = ['Pass ID', 'Name', 'Roll', 'Branch', 'Email', 'Status', 'Registered at', 'Checked in at', 'Checked in by'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.map(cell).join(',')].concat(state.attendees.map((a) => [
    passId(a.id), a.name, a.roll, a.branch, a.email,
    a.status === 'checked_in' ? 'Checked In' : 'Registered',
    a.registeredAt?.toDate?.().toISOString() ?? '', a.checkedInAt?.toDate?.().toISOString() ?? '', a.checkedInBy ?? '',
  ].map(cell).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const link = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob), download: `attendees-${new Date().toISOString().slice(0, 10)}.csv`,
  });
  link.click();
  URL.revokeObjectURL(link.href);
});

// ---------- organizer: QR scanner ----------
let scanner = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src, onload: res, onerror: rej });
    document.head.appendChild(s);
  });
}
async function stopScanner() {
  if (scanner) { try { await scanner.stop(); } catch { /* already stopped */ } scanner = null; }
}
function showScanResult(uid) {
  const a = state.attendees.find((x) => x.id === uid);
  const box = $('scanResult');
  if (!a) { box.innerHTML = '<p class="error">No registration found for this pass.</p><button class="btn" id="scanAgain">Scan another</button>'; }
  else {
    const inside = a.status === 'checked_in';
    box.innerHTML = `<div class="scan-card ${inside ? 'is-in' : ''}">
      <b>${esc(a.name)}</b><div class="mono">${esc(a.roll)} · ${esc(a.branch)}</div>
      ${inside ? `<p class="status ok sm">Already checked in · ${esc(fmtTime(a.checkedInAt))}</p>`
        : '<button class="btn primary block" id="scanCheckin">Mark Checked In</button>'}
    </div><button class="btn ghost" id="scanAgain">Scan another</button>`;
    $('scanCheckin')?.addEventListener('click', async (e) => {
      e.target.disabled = true; await checkIn(uid); showScanResult(uid);
    });
  }
  $('scanAgain').addEventListener('click', startScanner);
}
async function startScanner() {
  $('scanResult').innerHTML = '';
  show('scanner');
  try {
    if (!window.Html5Qrcode) await loadScript('https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js');
    await stopScanner();
    scanner = new window.Html5Qrcode('scanner');
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, async (text) => {
      if (!text.startsWith('CAMPUSPASS:')) return;
      await stopScanner();
      show('scanner', false);
      navigator.vibrate?.(60);
      showScanResult(text.slice('CAMPUSPASS:'.length));
    });
  } catch (ex) {
    console.error(ex);
    show('scanner', false);
    $('scanResult').innerHTML = '<p class="error">Camera unavailable. Allow camera access, or search by name / roll number / pass ID instead.</p>';
  }
}
async function closeScanner() { await stopScanner(); show('scanModal', false); $('scanBtn').focus(); }
$('scanBtn').addEventListener('click', () => { show('scanModal'); startScanner(); });
$('scanClose').addEventListener('click', closeScanner);
$('scanModal').addEventListener('click', (e) => { if (e.target.id === 'scanModal') closeScanner(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('scanModal').hidden) closeScanner(); });
