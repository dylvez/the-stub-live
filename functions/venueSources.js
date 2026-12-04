// The venues whose own websites the reader visits, and how. Adding a room is an entry here.
//
// kind:
//   "jsonld-pages"  a listing page links to one page per show; each show page carries
//                   schema.org Event data (the Etix / Rockhouse Partners WordPress plugin)
//   "jsonld-list"   one page carries Event data for every show (Tixr's widget)
//   "squarespace"   a Squarespace calendar, read as its JSON (?format=json)
//   "reveler"       Reveler's Webflow show pages, read by their labelled elements; it publishes no
//                   Event data, so this reader breaks if they redesign, and says so in the logs
//
// rooms: the venues a source lists, keyed by the name its Event data uses for the location.
// Coordinates come from OpenStreetMap (2026-12-04); Ticketmaster ids let these shows sit on
// the app's existing venue pages and be matched against Ticketmaster's own listings.

const ROOMS = {
  broadberry: {
    key: "broadberry", name: "The Broadberry", address: "2729 W Broad St", city: "Richmond", state: "VA",
    lat: 37.56174, lng: -77.4693, tmVenueId: "tm-Z7r9jZaeES",
  },
  richmondmusichall: {
    key: "richmondmusichall", name: "Richmond Music Hall", address: "619 E Main St", city: "Richmond", state: "VA",
    lat: 37.53922, lng: -77.43866, tmVenueId: "tm-KovZpZA6eFIA",
  },
  camel: {
    key: "camel", name: "The Camel", address: "1621 W Broad St", city: "Richmond", state: "VA",
    lat: 37.55453, lng: -77.45716, tmVenueId: "tm-Z7r9jZaetE",
  },
  ember: {
    key: "ember", name: "Ember Music Hall", address: "309 E Broad St", city: "Richmond", state: "VA",
    lat: 37.54364, lng: -77.43902, tmVenueId: "tm-Z7r9jZaAqh",
  },
  canalclub: {
    key: "canalclub", name: "The Canal Club", address: "1545 E Cary St", city: "Richmond", state: "VA",
    lat: 37.53256, lng: -77.42964, tmVenueId: "tm-KovZpZAFkleA",
  },
  gallery5: {
    key: "gallery5", name: "Gallery5", address: "200 W Marshall St", city: "Richmond", state: "VA",
    lat: 37.5477, lng: -77.44286, tmVenueId: null,
  },
  reveler: {
    key: "reveler", name: "Reveler", address: "3108 W Cary St", city: "Richmond", state: "VA",
    lat: 37.55322, lng: -77.48052, tmVenueId: null,
  },
};

const SOURCES = [
  {
    id: "broadberry",
    label: "thebroadberry.com",
    kind: "jsonld-pages",
    listUrls: ["https://thebroadberry.com/", "https://thebroadberry.com/richmond-music-hall/"],
    linkPattern: "^https://thebroadberry\\.com/event/",
    rooms: { "the broadberry": "broadberry", "richmond music hall": "richmondmusichall", "the camel": "camel" },
  },
  {
    id: "ember",
    label: "embermusichall.com",
    kind: "jsonld-pages",
    listUrls: ["https://embermusichall.com/"],
    linkPattern: "^https://(www\\.)?embermusichall\\.com/event/",
    rooms: { "ember music hall": "ember" },
    defaultRoom: "ember",
  },
  {
    id: "canalclub",
    label: "thecanalclub.com",
    kind: "jsonld-list",
    listUrls: ["https://thecanalclub.com/"],
    rooms: { "the canal club": "canalclub", "canal club": "canalclub" },
    defaultRoom: "canalclub",
  },
  {
    // Squarespace, but its robots.txt forbids the ?format=json and ?format=ical forms, so the
    // reader takes the calendar page's links to each event page, which carry Event data.
    id: "gallery5",
    label: "gallery5arts.org",
    kind: "jsonld-pages",
    listUrls: ["https://gallery5arts.org/calendar"],
    linkPattern: "^https://gallery5arts\\.org/calendar/[^?#]+$",
    defaultRoom: "gallery5",
  },
  {
    id: "reveler",
    label: "revelerexperiences.com",
    kind: "reveler",
    listUrls: ["https://revelerexperiences.com/calendar"],
    linkPattern: "^/event/",
    defaultRoom: "reveler",
  },
];

module.exports = { ROOMS, SOURCES };
