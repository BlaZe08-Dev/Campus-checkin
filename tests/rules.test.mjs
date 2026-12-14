// Run with:  npm test   (starts the Firestore emulator and runs this file)
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, collection, writeBatch, updateDoc, setDoc, deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';

let env;
const ORG = 'organizer@college.edu';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-campus-checkin',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizers', ORG), { role: 'organizer' });
  });
});

const student = (uid, email) =>
  env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const organizer = () =>
  env.authenticatedContext('org1', { email: ORG, email_verified: true }).firestore();

function regData(uid, email, roll = 'CSE21-001', extra = {}) {
  return {
    uid, name: 'Asha Roy', roll, branch: 'Computer Science', email,
    status: 'registered', registeredAt: serverTimestamp(),
    checkedInAt: null, checkedInBy: null, ...extra,
  };
}
function register(db, uid, email, roll = 'CSE21-001', extra = {}) {
  const b = writeBatch(db);
  b.set(doc(db, 'registrations', uid), regData(uid, email, roll, extra));
  b.set(doc(db, 'rolls', roll), { uid });
  return b.commit();
}

test('student can register once with valid data', async () => {
  const db = student('s1', 's1@college.edu');
  await assertSucceeds(register(db, 's1', 's1@college.edu'));
  await assertSucceeds(getDoc(doc(db, 'registrations', 's1')));
});

test('student cannot register twice', async () => {
  const db = student('s1', 's1@college.edu');
  await register(db, 's1', 's1@college.edu');
  await assertFails(register(db, 's1', 's1@college.edu', 'CSE21-999'));
});

test('roll number cannot be reused by another student', async () => {
  await register(student('s1', 's1@college.edu'), 's1', 's1@college.edu');
  await assertFails(register(student('s2', 's2@college.edu'), 's2', 's2@college.edu'));
});

test('cannot register as someone else / with someone else\'s email', async () => {
  const db = student('s1', 's1@college.edu');
  await assertFails(register(db, 's2', 's1@college.edu'));
  await assertFails(register(db, 's1', 'fake@college.edu'));
});

test('cannot self check-in or inject extra fields', async () => {
  const db = student('s1', 's1@college.edu');
  await assertFails(register(db, 's1', 's1@college.edu', 'CSE21-001', { status: 'checked_in' }));
  await assertFails(register(db, 's1', 's1@college.edu', 'CSE21-001', { isAdmin: true }));
  await assertFails(register(db, 's1', 's1@college.edu', 'bad roll!'));
  await register(db, 's1', 's1@college.edu');
  await assertFails(updateDoc(doc(db, 'registrations', 's1'), {
    status: 'checked_in', checkedInAt: serverTimestamp(), checkedInBy: 's1@college.edu',
  }));
  await assertFails(deleteDoc(doc(db, 'registrations', 's1')));
});

test('registration without the roll index in the same batch is rejected', async () => {
  const db = student('s1', 's1@college.edu');
  await assertFails(setDoc(doc(db, 'registrations', 's1'), regData('s1', 's1@college.edu')));
});

test('students cannot read other passes or list all registrations', async () => {
  await register(student('s1', 's1@college.edu'), 's1', 's1@college.edu');
  const db2 = student('s2', 's2@college.edu');
  await assertFails(getDoc(doc(db2, 'registrations', 's1')));
  await assertFails(getDocs(collection(db2, 'registrations')));
});

test('signed-out users can read nothing', async () => {
  await register(student('s1', 's1@college.edu'), 's1', 's1@college.edu');
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'registrations', 's1')));
  await assertFails(getDoc(doc(anon, 'organizers', ORG)));
});

test('organizer allow-list: only your own entry is readable, never writable', async () => {
  await assertSucceeds(getDoc(doc(organizer(), 'organizers', ORG)));
  const s = student('s1', 's1@college.edu');
  await assertSucceeds(getDoc(doc(s, 'organizers', 's1@college.edu'))); // returns "not exists"
  await assertFails(getDoc(doc(s, 'organizers', ORG)));
  await assertFails(setDoc(doc(s, 'organizers', 's1@college.edu'), { role: 'organizer' }));
});

test('organizer can list registrations and check a student in', async () => {
  await register(student('s1', 's1@college.edu'), 's1', 's1@college.edu');
  const db = organizer();
  await assertSucceeds(getDocs(collection(db, 'registrations')));
  await assertSucceeds(updateDoc(doc(db, 'registrations', 's1'), {
    status: 'checked_in', checkedInAt: serverTimestamp(), checkedInBy: ORG,
  }));
  // already checked in → second check-in rejected
  await assertFails(updateDoc(doc(db, 'registrations', 's1'), {
    status: 'checked_in', checkedInAt: serverTimestamp(), checkedInBy: ORG,
  }));
  // undo is allowed
  await assertSucceeds(updateDoc(doc(db, 'registrations', 's1'), {
    status: 'registered', checkedInAt: null, checkedInBy: null,
  }));
});

test('organizer cannot edit student details or forge checkedInBy', async () => {
  await register(student('s1', 's1@college.edu'), 's1', 's1@college.edu');
  const db = organizer();
  await assertFails(updateDoc(doc(db, 'registrations', 's1'), { name: 'Changed' }));
  await assertFails(updateDoc(doc(db, 'registrations', 's1'), {
    status: 'checked_in', checkedInAt: serverTimestamp(), checkedInBy: 'someone@else.edu',
  }));
});

test('unverified email does not get organizer powers', async () => {
  const db = env.authenticatedContext('x', { email: ORG, email_verified: false }).firestore();
  await assertFails(getDocs(collection(db, 'registrations')));
});
