// 1) Firebase console → Project settings → General → "Your apps" → Web app → SDK setup and configuration → Config
//    Paste your values below (these are safe to ship in client code; security comes from firestore.rules).
export const firebaseConfig = {
  apiKey: "AIzaSyDP4bC4OLxf8RCkLhz5ZP8aKNKRP1Tf8rU",
  authDomain: "cloud-project-5c03b.firebaseapp.com",
  projectId: "cloud-project-5c03b",
  storageBucket: "cloud-project-5c03b.firebasestorage.app",
  messagingSenderId: "37056095028",
  appId: "1:37056095028:web:327b0ba54ebcf2681afb61",
};

// 2) Event details shown on the pass and header — edit freely.
export const EVENT = {
  name: "TechFest 2026",
  tagline: "Annual Inter-College Tech Symposium",
  date: "20 December 2026 · 10:00 AM",
  venue: "Main Auditorium",
  branches: [
    "Computer Science & Engineering",
    "Information Technology",
    "Electronics & Communication",
    "Electrical Engineering",
    "Mechanical Engineering",
    "Civil Engineering",
    "Other",
  ],
};
