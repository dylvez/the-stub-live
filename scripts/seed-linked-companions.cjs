// Fills the LOCAL EMULATORS with two made-up people and one show, to try inviting, accepting
// and sharing by hand:
//
//   npm run emulators            (in one terminal; it also runs the functions)
//   node scripts/seed-linked-companions.cjs
//   npm run dev:emu              then sign in as ann@example.test and open her show
//
// Ann is the record-keeper: her show has a rating, a write-up, private notes, a link, three
// typed names and two photos, one of them without a description. Ben has nothing yet.
// It only ever talks to the emulators: the hosts are set here, and "demo-" projects cannot
// reach real Firebase services. The accounts exist only in the Auth emulator.

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8686";
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";

const { initializeApp } = require("../functions/node_modules/firebase-admin/lib/app/index.js");
const { getFirestore, Timestamp } = require("../functions/node_modules/firebase-admin/lib/firestore/index.js");
const { getAuth } = require("../functions/node_modules/firebase-admin/lib/auth/index.js");

const ACCOUNTS = [
  { uid: "seed-ann", email: "ann@example.test", displayName: "Ann Example" },
  { uid: "seed-ben", email: "ben@example.test", displayName: "Ben Example" },
  { uid: "seed-cat", email: "cat@example.test", displayName: "Cat Example" },
];
// Emulator-only. Not a real password for anything.
const PASSWORD = "emulator-only-123";
// A picture the local build already serves, standing in for a concert photo.
const PICTURE = "http://localhost:5199/images/logo-stub-v4.jpg";

async function main() {
  const app = initializeApp({ projectId: "demo-stub-live" });
  const db = getFirestore(app);
  const auth = getAuth(app);
  const now = Timestamp.now();

  for (const account of ACCOUNTS) {
    await auth.deleteUser(account.uid).catch(() => undefined);
    await auth.createUser({ uid: account.uid, email: account.email, password: PASSWORD, displayName: account.displayName, emailVerified: true });
    await db.doc(`profiles/${account.uid}`).set({ displayName: account.displayName, handle: account.displayName.toLowerCase().replace(/\s+/g, ""), avatar: "", bio: "", followers: [], following: [], updatedAt: now });
    await db.doc(`users/${account.uid}`).set({ displayName: account.displayName }, { merge: true });
  }

  await db.doc("stubs/seed-anns-show").set({
    id: "seed-anns-show",
    userId: "seed-ann",
    artistName: "The Made-Up Band",
    venueName: "The Stand-In Hall",
    showDate: "2026-10-17",
    date: Timestamp.fromDate(new Date("2026-10-17T16:00:00Z")),
    city: "Richmond",
    state: "VA",
    genre: "Rock",
    status: "attended",
    visibility: "private",
    rating: 5,
    vibeRating: { energy: 5, crowd: 4, sound: 4, intimacy: 3 },
    highlights: ["The encore", "A guest came out"],
    standoutSong: "The Long One",
    narrative: { body: "They opened with the slow one, which nobody expected.\n\nBy the encore the whole room was singing." },
    privateNotes: "PRIVATE NOTE: parked on the street behind the hall.",
    links: [{ label: "PRIVATE LINK: a review", url: "https://example.test/review" }],
    companions: ["Benny", "Cat", "A typed name nobody should see"],
    photos: [
      { url: PICTURE, alt: "The band under red lights, seen from the balcony", caption: "Second song" },
      { url: `${PICTURE}?undescribed`, caption: "No description yet" },
    ],
    photoCount: 2,
    setlist: { source: "user", sets: [{ songs: [{ title: "The Slow One", encore: false, isCover: false }, { title: "The Long One", encore: true, isCover: false }] }] },
    reactions: [],
    comments: [],
    shares: 0,
    createdAt: now,
    updatedAt: now,
  });

  // Three more of Ann's shows, for the People page: "Benny" and "Ben" as two spellings of one
  // person, and "Cat" on several shows, to merge and to invite to all at once.
  const more = [
    ["seed-anns-show-2", "Placeholder Parade", "2026-08-02", ["Benny"]],
    ["seed-anns-show-3", "Sample Rate", "2026-05-15", ["Ben", "Cat"]],
    ["seed-anns-show-4", "The Test Tones", "2025-11-01", ["Benny", "Cat"]],
  ];
  for (const [id, artistName, showDate, companions] of more) {
    await db.doc(`stubs/${id}`).set({
      id, userId: "seed-ann", artistName, venueName: "The Stand-In Hall", showDate,
      date: Timestamp.fromDate(new Date(`${showDate}T16:00:00Z`)), city: "Richmond", state: "VA",
      status: "attended", visibility: "private", companions, photos: [], photoCount: 0,
      reactions: [], comments: [], shares: 0, createdAt: now, updatedAt: now,
    });
  }

  console.log("Seeded the emulators. Sign in on the emulator build with one of:");
  for (const account of ACCOUNTS) console.log(`  ${account.email}`);
  console.log("The password is in this script. Ann's show is at /stub/seed-anns-show");
  await app.delete();
}

main().catch((err) => { console.error(err); process.exit(1); });
