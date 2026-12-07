// Moving Richmond's venue sites from the list in code (venueSources.js) to the database, so
// they can be changed in the admin (docs/superpowers/specs/2026-12-06-region-admin-design.md,
// decision A10). Pure: this only says what the records should be. The script that writes them
// is scripts/move-richmond-sources.cjs, run once, on the owner's say.
//
// The code picks out show pages with patterns. The database never holds a pattern (A4), so
// each is restated here as the start of an address. tests/unit/region-config.test.ts checks
// that both ways pick the same pages.

const { ROOMS, SOURCES } = require("./venueSources");
const { RICHMOND } = require("./regionRunsLogic");

/** Where each moved site's show pages are, in place of its pattern. */
const LINK_PREFIX = {
  broadberry: "https://thebroadberry.com/event/",
  ember: "https://embermusichall.com/event/",
  gallery5: "https://gallery5arts.org/calendar/",
};

/** The records Richmond needs in the database: { region, rooms: {key: fields}, sources: {id: fields} }. */
function richmondMove() {
  const { id, ...region } = RICHMOND;
  const rooms = Object.fromEntries(Object.values(ROOMS).map(({ key, ...fields }) => [key, fields]));
  const sources = Object.fromEntries(SOURCES.map((source) => {
    const fields = {
      label: source.label,
      kind: source.kind,
      listUrls: source.listUrls,
      linkPrefix: LINK_PREFIX[source.id] || null,
      roomMap: source.rooms || {},
      defaultRoom: source.defaultRoom || null,
      status: "live",
      managedIn: "database",
    };
    if (source.kind === "jsonld-pages" && !fields.linkPrefix) throw new Error(`${source.id} has a pattern and no address prefix to replace it`);
    return [source.id, fields];
  }));
  return { regionId: id, region: { ...region, sourcesFrom: "database" }, rooms, sources };
}

module.exports = { richmondMove, LINK_PREFIX };
