# Campus Event Check-In (Firebase)

**Live demo:** https://cloud-project-5c03b.web.app

A single-page web app for campus event registration and check-in by organizers.
It uses **Firebase Authentication** (Google sign-in), **Cloud Firestore** for live data and **Firebase Hosting**. All of these work on the free **Spark plan**, so no billing account is needed.

## Features

| Required | How it works |
|---|---|
| **Google Sign-In** | Users must sign in with Google before they see a form, pass or dashboard. |
| **Registration (one time only)** | The form takes Name, Roll Number, Branch and Email (the email is filled in from Google). It is stored at `registrations/{uid}`, so each account can register exactly once. The security rules reject a second attempt. |
| **Digital Event Pass** | Returning users see their pass instead of the form. It shows their details, a QR code and a live status (**Registered** → **Checked In**) that updates the moment an organizer checks them in. |
| **Organizer dashboard** | Only emails listed in the `organizers` collection can see it. It shows live counts (registered, checked in, yet to arrive, attendance %), search by name, roll number or pass ID, and a **Mark Checked In** button. |

Extras:
- **Review step before registering.** Since registration is one-time, students confirm their details first. Fields are validated inline and the roll number is upper-cased as they type.
- **Check-in desk shortcuts.** `/` focuses the search. When exactly one waiting attendee matches, **Enter** checks them in. Each check-in toast has an **Undo** button.
- **Live side panels** for recent check-ins and per-branch attendance, plus a sort control and filter counts.
- **Pass polish.** A live status banner, a celebration when the student is checked in, and a Save / print option.
- **Automatic dark mode**, reduced-motion support, keyboard focus styles and screen-reader announcements.
- **Unique roll numbers.** A `rolls/{ROLL}` index stops two accounts from using the same roll number.
- **Scan pass.** Organizers can scan the QR code on a pass with their phone camera and check the student in.
- **Undo check-in** asks for a second click, so a mis-tap can be reverted.
- **Export CSV** downloads the attendance list.
- **Server-side security.** The rules in `firestore.rules` enforce everything. Students can't check themselves in, read other passes, edit their pass, or make themselves organizers. Organizers can change only the status fields, and `checkedInBy` must be their own email.
- **Responsive.** On phones the table turns into cards.

## Project structure

```
public/
  index.html            UI markup
  style.css             styles
  app.js                app logic (Firebase modular SDK from the official CDN)
  firebase-config.js    ← paste your Firebase config + edit event details here
firestore.rules         security rules (the real access control)
firebase.json           hosting + rules + emulator config
tests/rules.test.mjs    12 security-rule tests (run on the Firestore emulator)
```

## Deploy (about 10 minutes)

1. **Create a project.** Go to <https://console.firebase.google.com> → *Add project*. You can turn Google Analytics off. Stay on the **Spark (free)** plan.
2. **Enable Google sign-in.** Go to *Build → Authentication → Get started → Sign-in method → Google → Enable*, pick a support email, then *Save*.
3. **Create Firestore.** Go to *Build → Firestore Database → Create database*. Pick a location near you (e.g. `asia-south1`) and start in **production mode**. The rules get deployed in step 7.
4. **Register a web app.** Go to *Project settings (⚙) → General → Your apps → Web (`</>`)* and give it any nickname. You don't need to tick Hosting here. Copy the `firebaseConfig` object into **`public/firebase-config.js`**. Edit the `EVENT` block in the same file if you like.
5. **Set your project ID.** Put your project ID in **`.firebaserc`** in place of `YOUR_PROJECT_ID`.
6. **Add organizers.** Go to *Firestore → Start collection*:
   - Collection ID: `organizers`
   - Document ID: the organizer's Google email **in lower case**, e.g. `yourname@gmail.com`
   - Add any field, e.g. `role` (string) = `organizer`
   - Repeat for each organizer.
7. **Deploy:**
   ```bash
   npm install
   npx firebase login
   npm run deploy        # = firebase deploy --only hosting,firestore
   ```
   The CLI prints your live URL: `https://YOUR_PROJECT_ID.web.app`.

`YOUR_PROJECT_ID.web.app` and `.firebaseapp.com` are already authorised domains for Google sign-in. If you use another domain, add it under *Authentication → Settings → Authorized domains*.

## Demo walkthrough for the submission

1. Open the site in a normal window and sign in with a **student** Google account. Register to see the pass with status *Registered*.
2. Reload the page. You get the pass again, not the form, because users can't register twice.
3. Open the site in an incognito window and sign in with an **organizer** account. The dashboard appears with live counts. Search for the student and click **Mark Checked In**.
4. Look at the student window. The pass turns green and shows **Checked In** without a reload.

## Test locally (optional)

You need Java 21+ for the emulators.

```bash
npm install
npm test          # runs the 12 security-rule tests on the Firestore emulator
npm run serve     # Auth + Firestore + Hosting emulators
```
With `npm run serve` running, open `http://localhost:5000/?emulator`. The emulator's Google sign-in lets you create fake accounts. To add an organizer, go to the Emulator UI at `http://localhost:4000` → Firestore and create the `organizers/<email>` document.

## Data model

```
registrations/{uid}  { uid, name, roll, branch, email, status: "registered"|"checked_in",
                       registeredAt, checkedInAt, checkedInBy }
rolls/{ROLL}         { uid }                 # uniqueness index
organizers/{email}   { role: "organizer" }   # managed in the console only
```
