const { onRequest } = require("firebase-functions/v2/https");
const { generateArtistBriefing } = require("./generateBriefing");
const { generateEventBriefing } = require("./generateEventBriefing");
const { generateVenueBriefing } = require("./generateVenueBriefing");
const { searchArtistImage } = require("./searchArtistImage");
const { askStub } = require("./askStub");
const { findTicketUrl } = require("./findTicketUrl");
const { deleteMyAccount } = require("./deleteAccount");
const { refreshVenueEvents } = require("./venueEvents");
const regionAdmin = require("./regionAdmin");
const { createInvitation, cancelInvitation, acceptInvitation } = require("./invitations");
const { mirrorSharedPage, leaveGroup, removeFromGroup } = require("./sharing");
const { setlistfmKey, base, secretValue } = require("./services");
const { planSetlistfm, stripPrefix, rateLimiter } = require("./proxyLogic");
exports.generateArtistBriefing = generateArtistBriefing;
exports.generateEventBriefing = generateEventBriefing;
exports.generateVenueBriefing = generateVenueBriefing;
exports.searchArtistImage = searchArtistImage;
exports.askStub = askStub;
exports.findTicketUrl = findTicketUrl;
exports.deleteMyAccount = deleteMyAccount;
exports.refreshVenueEvents = refreshVenueEvents;
// The admin's actions (regionAdmin.js). Each checks that the caller is an admin of the region.
exports.previewSource = regionAdmin.previewSource;
exports.saveRegion = regionAdmin.saveRegion;
exports.saveRoom = regionAdmin.saveRoom;
exports.saveSource = regionAdmin.saveSource;
exports.setSourceStatus = regionAdmin.setSourceStatus;
exports.removeSource = regionAdmin.removeSource;
exports.setRoomPicture = regionAdmin.setRoomPicture;
exports.removeRoomPicture = regionAdmin.removeRoomPicture;
exports.setListingFix = regionAdmin.setListingFix;
exports.removeListingFix = regionAdmin.removeListingFix;
exports.createInvitation = createInvitation;
exports.cancelInvitation = cancelInvitation;
exports.acceptInvitation = acceptInvitation;
exports.mirrorSharedPage = mirrorSharedPage;
exports.leaveGroup = leaveGroup;
exports.removeFromGroup = removeFromGroup;
// Apple Music (Playlists) is switched on per project, once its key is set up: see the top of
// appleMusic.js. Until then these two functions are not part of a deploy, because the deploy
// tool refuses to go ahead while any function in the code lacks its secret.
if (process.env.APPLE_TEAM_ID) {
  const { appleDeveloperToken, appleMatch } = require("./appleMusic");
  exports.appleDeveloperToken = appleDeveloperToken;
  exports.appleMatch = appleMatch;
}

/** Pages that may call the pass-through function from a browser: the site and local development. */
const SITE_ORIGINS = [
  "https://the-stub-live.web.app",
  "https://the-stub-live.firebaseapp.com",
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

/** Requests one visitor may pass through in a minute, per function instance. */
const perVisitor = rateLimiter(120, 60 * 1000);

/**
 * Forward a request the app makes to a music data service, adding this app's own key there.
 * The browser never holds the key. Guests use these too (artist pages, the home feed), so they
 * do not require sign-in; instead only the app's own requests pass, from the app's own pages,
 * at a capped rate.
 */
function passThrough({ name, prefix, plan, target, headers }) {
  return async (req, res) => {
    if (req.method !== "GET") {
      res.status(405).json({ error: "Only GET is allowed." });
      return;
    }
    if (!perVisitor(`${name}|${req.ip}`)) {
      res.status(429).json({ error: "Too many requests. Try again in a minute." });
      return;
    }
    const request = plan(stripPrefix(req.path, prefix), req.query || {});
    if (!request) {
      res.status(404).json({ error: "Not a request this app makes." });
      return;
    }
    const url = target(request);
    try {
      const response = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15000) });
      const body = await response.text();
      res.status(response.status).set("Content-Type", "application/json");
      // Public music data: the site's CDN may keep a copy, which spares the service's rate limit.
      if (response.ok) res.set("Cache-Control", "public, max-age=300, s-maxage=3600");
      res.send(body);
    } catch (err) {
      console.error(`${name}: could not reach the service`, err.message);
      res.status(502).json({ error: "The service did not answer." });
    }
  };
}

/** setlist.fm, at /api/setlistfm/** on the site. */
exports.setlistfmProxy = onRequest(
  { cors: SITE_ORIGINS, region: "us-east1", invoker: "public", secrets: [setlistfmKey], maxInstances: 10 },
  passThrough({
    name: "setlistfmProxy",
    prefix: "/api/setlistfm",
    plan: planSetlistfm,
    target: (r) => `${base("SETLISTFM_API_BASE")}${r.path}?${r.params.toString()}`,
    headers: () => ({ Accept: "application/json", "x-api-key": secretValue(setlistfmKey) }),
  })
);
