// Synthetic transport fixture only. Never imported into the application.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
let available = true;
const sessions = new Map();
const organizations = new Map();
const profiles = new Map();
// mediaId -> { organizationId, purpose, bytes, contentType, attached }
const media = new Map();
// A 1x1 transparent PNG.
const syntheticPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Content is detected from the bytes, as in the API; a missing end marker stands in for a corrupt image.
function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(pngSignature)) return bytes.includes(Buffer.from("IEND")) ? "image/png" : "corrupt";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9 ? "image/jpeg" : "corrupt";
  return null;
}
function readBody(req, done) {
  const chunks = [];
  req.on("data", chunk => chunks.push(chunk));
  req.on("end", () => done(Buffer.concat(chunks)));
}
function readJson(req, res, fail, done) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") { fail(415); return; }
  readBody(req, body => {
    let input;
    try { input = JSON.parse(body.toString()); } catch { fail(400); return; }
    if (!input || typeof input !== "object") { fail(400); return; }
    done(input);
  });
}
// The bytes of the multipart part named "file".
function filePart(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(contentType ?? "");
  if (!boundary) return null;
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  let start = body.indexOf(marker);
  while (start !== -1) {
    const headerEnd = body.indexOf("\r\n\r\n", start);
    const next = headerEnd === -1 ? -1 : body.indexOf(marker, headerEnd);
    if (next === -1) return null;
    if (/name="file"/.test(body.subarray(start, headerEnd).toString())) return body.subarray(headerEnd + 4, next - 2);
    start = next;
  }
  return null;
}
const services = new Map();
const locations = new Map();
const medical = new Map();
const catalogPaths = /^\/api\/v1\/(?:services|locations)(?:\/[^/]+)?$|^\/api\/v1\/medical$|^\/api\/v1\/reference\/(?:specialties|countries|cities)$/;
// Small synthetic reference dataset with stable IDs; Albanian labels are absent, as in the 0.3.0 contract.
const cityIds = { skopje: "0a6b1c2d-0000-4000-8000-000000000001", bitola: "0a6b1c2d-0000-4000-8000-000000000002", sofia: "0a6b1c2d-0000-4000-8000-000000000003" };
const reference = {
  specialties: [
    { id: "5b0c1d2e-0000-4000-8000-000000000001", code: "cardiology", labels: { mk: "Кардиологија", en: "Cardiology", bg: "Кардиология" } },
    { id: "5b0c1d2e-0000-4000-8000-000000000002", code: "dermatology", labels: { mk: "Дерматологија", en: "Dermatology", bg: "Дерматология" } },
  ],
  countries: [{ code: "MK", labels: { mk: "Северна Македонија", en: "North Macedonia", bg: "Северна Македония" } },
    { code: "BG", labels: { mk: "Бугарија", en: "Bulgaria", bg: "България" } }],
  cities: [
    { id: cityIds.skopje, code: "skopje", countryCode: "MK", labels: { mk: "Скопје", en: "Skopje", bg: "Скопие" } },
    { id: cityIds.bitola, code: "bitola", countryCode: "MK", labels: { mk: "Битола", en: "Bitola", bg: "Битоля" } },
    { id: cityIds.sofia, code: "sofia", countryCode: "BG", labels: { mk: "Софија", en: "Sofia", bg: "София" } },
  ],
};
const amountPattern = /^(0|[1-9][0-9]{0,6})(\.[0-9]{1,2})?$/;
const text = (value, max, required = false) => value === undefined || value === null
  ? !required : typeof value === "string" && value.length <= max && (!required || value.trim().length > 0);
const withoutOrganization = record => { const copy = { ...record }; delete copy.organizationId; return copy; };
// Suspension is stored by administrator decisions; the "suspended" mode forces it for owner-only checks.
const suspended = organization => identityMode === "suspended" || !!organization?.suspended;
// Accounts holding the stored administrator grant. Google sign-in alone never grants it.
const administrators = new Set();
let lastAccount;
// Required parts for publication, in the contract's order and names.
function missingParts(organizationId) {
  const profile = profiles.get(organizationId);
  const owns = store => [...store.values()].some(record => record.organizationId === organizationId);
  return [[!profile?.displayName, "DISPLAY_NAME"], [!profile?.biography, "BIOGRAPHY"], [!medical.get(organizationId)?.specialtyId, "SPECIALTY"],
    [!profile?.education, "EDUCATION"], [!profile?.specialties, "SPECIALTIES"], [!owns(services), "SERVICE"],
    [!owns(locations), "PRACTICE_LOCATION"]]
    .filter(([missing]) => missing).map(([, part]) => part);
}
// An edit that removes a required part unpublishes the profile, as in the API; it must be published again explicitly.
function enforceCompleteness(organizationId) {
  const profile = profiles.get(organizationId);
  if (profile?.publicationState === "PUBLISHED" && missingParts(organizationId).length) profile.publicationState = "UNPUBLISHED";
}
const organizationById = id => [...organizations.values()].find(organization => organization.organizationId === id);

// Owner CRUD for services, practice locations and the medical extension, scoped to the session's organization.
function catalog(req, res, url, organization, fail, json) {
  if (identityMode === "catalog-down") { fail(503); return; }
  // Like the other owner endpoints, access without a workspace is a server error.
  if (!organization) { fail(500); return; }
  const owner = organization.organizationId;
  const [, , , kind, id] = url.pathname.split("/");
  const owned = store => [...store.values()].filter(record => record.organizationId === owner);
  const profile = profiles.get(owner);
  const body = handler => {
    if (suspended(organization)) { fail(403); return; }
    if (identityMode === "catalog-reject") { fail(400); return; }
    if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") { fail(415); return; }
    let raw = "";
    req.on("data", chunk => { raw += chunk; });
    req.on("end", () => {
      let input;
      try { input = JSON.parse(raw); } catch { fail(400); return; }
      handler(input);
    });
  };
  if (kind === "medical") {
    if (req.method === "GET") { if (medical.has(owner)) json(withoutOrganization(medical.get(owner))); else fail(404); return; }
    if (req.method === "POST") {
      if (!medical.has(owner)) medical.set(owner, { medicalProfileId: randomUUID(), organizationId: owner, version: 0 });
      json(withoutOrganization(medical.get(owner))); return;
    }
    if (req.method === "PATCH") {
      body(input => {
        const current = medical.get(owner);
        if (!current) { fail(404); return; }
        if (!Number.isInteger(input.version) || (input.specialtyId != null && !reference.specialties.some(s => s.id === input.specialtyId))) { fail(400); return; }
        if (input.version !== current.version) { fail(409); return; }
        // All three fields are replaced, as in the API.
        Object.assign(current, { licenseNumber: input.licenseNumber ?? null, registrationBody: input.registrationBody ?? null,
          specialtyId: input.specialtyId ?? null, version: current.version + 1 });
        enforceCompleteness(owner);
        json(withoutOrganization(current));
      });
      return;
    }
    fail(405); return;
  }
  const store = kind === "services" ? services : locations;
  const key = kind === "services" ? "serviceId" : "locationId";
  const record = id && store.get(id)?.organizationId === owner ? store.get(id) : undefined;
  const validService = input => text(input.name, 120, true) && text(input.description, 1000) &&
    (input.price == null || (amountPattern.test(input.price.amount) && ["EUR", "MKD"].includes(input.price.currency))) &&
    (input.locationIds == null || (Array.isArray(input.locationIds) && input.locationIds.length <= 10 &&
      input.locationIds.every(locationId => locations.get(locationId)?.organizationId === owner)));
  const validLocation = input => text(input.label, 120) && text(input.displayAddress, 255, true) &&
    reference.cities.some(city => city.id === input.cityId && city.countryCode === input.countryCode);
  const valid = kind === "services" ? validService : validLocation;
  const fields = input => kind === "services"
    ? { name: input.name, description: input.description ?? null, locationIds: input.locationIds ?? [],
      // Responses always use two fraction digits.
      price: input.price ? { amount: Number(input.price.amount).toFixed(2), currency: input.price.currency } : null }
    : { label: input.label ?? null, displayAddress: input.displayAddress, countryCode: input.countryCode, cityId: input.cityId };
  if (!id && req.method === "GET") { json(owned(store).map(withoutOrganization)); return; }
  if (!id && req.method === "POST") {
    body(input => {
      if (!valid(input) || owned(store).length >= (kind === "services" ? 50 : 10)) { fail(400); return; }
      const created = { [key]: randomUUID(), organizationId: owner, ...fields(input), version: 0 };
      store.set(created[key], created);
      json(withoutOrganization(created));
    });
    return;
  }
  if (!record) { fail(404); return; }
  if (req.method === "GET") { json(withoutOrganization(record)); return; }
  if (req.method === "PUT") {
    body(input => {
      if (!valid(input) || !Number.isInteger(input.version)) { fail(400); return; }
      if (input.version !== record.version) { fail(409); return; }
      Object.assign(record, fields(input), { version: record.version + 1 });
      json(withoutOrganization(record));
    });
    return;
  }
  if (req.method === "DELETE") {
    if (suspended(organization)) { fail(403); return; }
    if (identityMode === "delete-fail") { fail(500); return; }
    store.delete(id);
    // Deleting a location unlinks it from services in the same step.
    if (kind === "locations") for (const service of owned(services)) service.locationIds = service.locationIds.filter(locationId => locationId !== id);
    // Removing the last service or location makes a published profile incomplete; the API unpublishes it.
    if (profile?.publicationState === "PUBLISHED" && owned(store).length === 0) profile.publicationState = "UNPUBLISHED";
    res.writeHead(204).end(); return;
  }
  fail(405);
}
let sequence = 0;
let identityMode = "up";
let reuseAccount = false;
// Anonymous appointment requests, by idempotency key: { slug, body, visitorAddress }.
const requests = new Map();
let requestMode = "up";
// One emailed confirmation link, usable once, and every call made with any link.
const verifyToken = "synthetic-verify-token_0123456789-ABCDEFGHI";
let emailConfirmed = false;
let linkCalls = [];
// The request behind the one manage link. Controls merge changes into it, like a doctor's decision.
const manageToken = "synthetic-manage-token_0123456789-ABCDEFGHI";
const managedRequest = () => ({ state: "PENDING", version: 1, allowedActions: ["CANCEL"], appointmentTime: null, proposedTime: null,
  doctorName: "Dr. Synthetic", doctorSlug: "dr-0000link", serviceName: "Synthetic consultation", locationAddress: "Synthetic street 1",
  timeZone: "Europe/Skopje", preferences: [{ date: "2027-01-04", period: "MORNING" }, { date: "2027-01-05", period: "EVENING" }] });
let managed = managedRequest();
// Once linked, the manage link shows one request of the doctors' inbox, so a doctor's proposal reaches the visitor.
let linkedKey = null;
const visitorActions = { PENDING: ["CANCEL"], PROPOSED: ["CANCEL", "ACCEPT_PROPOSAL", "DECLINE_PROPOSAL"], CONFIRMED: ["CANCEL"] };
function visitorView() {
  const record = linkedKey && inbox.get(linkedKey);
  if (!record) return managed;
  return { ...managedRequest(), state: record.state, version: record.version, allowedActions: visitorActions[record.state] ?? [],
    appointmentTime: record.appointmentTime, proposedTime: record.proposedTime, serviceName: record.serviceName,
    locationAddress: record.locationAddress, timeZone: record.timeZone, preferences: record.preferences };
}
function changeVisitor(changes) {
  const record = linkedKey && inbox.get(linkedKey);
  // An inbox record derives the visitor's actions from its state.
  if (record) { const rest = { ...changes }; delete rest.allowedActions; Object.assign(record, rest, { version: record.version + 1 }); }
  else managed = { ...managed, ...changes, version: managed.version + 1 };
}
// The doctors' inbox: verified requests by idempotency key, each owned by one organization.
const inbox = new Map();
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://fixture.test");
  if (req.method === "POST" && url.pathname.startsWith("/control/identity/")) {
    identityMode = url.pathname.split("/").at(-1);
    if (identityMode === "reset") {
      sessions.clear(); organizations.clear(); profiles.clear(); services.clear(); locations.clear(); medical.clear();
      media.clear(); administrators.clear(); requests.clear(); inbox.clear(); requestMode = "up"; emailConfirmed = false; linkCalls = []; managed = managedRequest(); linkedKey = null; reuseAccount = false; identityMode = "up";
    }
    if (identityMode === "same-account") { reuseAccount = true; identityMode = "up"; }
    res.writeHead(204).end(); return;
  }
  if (url.pathname === "/control/requests" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify([...requests.values()])); return;
  }
  if (url.pathname === "/control/links" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ emailConfirmed, state: visitorView().state, calls: linkCalls })); return;
  }
  if (url.pathname === "/control/links" && req.method === "POST") {
    readJson(req, res, status => res.writeHead(status).end(), body => {
      managed = { ...managed, ...body, version: managed.version + 1 };
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === "POST" && url.pathname === "/control/inbox/verify") {
    // The visitor confirms the email address of every submitted request; each reaches its doctor's inbox.
    for (const [key, { slug, body }] of requests) {
      if (inbox.has(key)) continue;
      const profile = [...profiles.values()].find(item => item.slug === slug);
      inbox.set(key, { requestId: randomUUID(), organizationId: profile.organizationId, state: "PENDING", version: 0,
        visitorName: body.name, visitorEmail: body.email, visitorPhone: body.phone ?? null, locale: body.locale,
        serviceName: services.get(body.serviceId).name, locationAddress: locations.get(body.locationId).displayAddress,
        timeZone: "Europe/Skopje", preferences: body.preferences, appointmentTime: null, proposedTime: null,
        remainingProposals: 2, declineCode: null, createdAt: new Date().toISOString() });
    }
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/inbox/assign") {
    // Hands the seeded public doctor to the account that signed in last, so that account receives its requests.
    const key = [...organizations.keys()].find(item => item.startsWith("synthetic-account-public-"));
    if (key && lastAccount) { organizations.set(lastAccount, organizations.get(key)); organizations.delete(key); }
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/inbox/link") {
    linkedKey = [...inbox.keys()][0] ?? null;
    res.writeHead(linkedKey ? 204 : 409).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/inbox/bump") {
    // Simulates a change from another tab or the visitor after the page was loaded.
    for (const record of inbox.values()) record.version += 1;
    res.writeHead(204).end(); return;
  }
  if (req.method === "GET" && url.pathname === "/control/inbox") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify([...inbox.values()])); return;
  }
  if (req.method === "POST" && url.pathname.startsWith("/control/requests/")) {
    requestMode = url.pathname.split("/").at(-1);
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/admin/grant") {
    // The operator-controlled bootstrap, applied to the account that signed in last.
    if (lastAccount) administrators.add(lastAccount);
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/review/bump") {
    // Simulates another administrator's decision or an owner change after the review page was loaded.
    for (const organization of organizations.values()) organization.approvalRevision += 1;
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/profile/complete") {
    // Fills every owner-provided part except the qualification texts, for publication checks.
    for (const { organizationId } of organizations.values()) {
      const profile = profiles.get(organizationId);
      if (profile) Object.assign(profile, { displayName: "Dr. Synthetic", biography: "Synthetic biography" });
      medical.set(organizationId, { medicalProfileId: randomUUID(), organizationId, licenseNumber: null, registrationBody: null,
        specialtyId: reference.specialties[0].id, version: 1 });
      const service = { serviceId: randomUUID(), organizationId, name: "Synthetic consultation", description: null,
        locationIds: [], price: null, version: 0 };
      services.set(service.serviceId, service);
      const location = { locationId: randomUUID(), organizationId, label: "Synthetic clinic", displayAddress: "Synthetic street 1",
        countryCode: "MK", cityId: cityIds.skopje, version: 0 };
      locations.set(location.locationId, location);
    }
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/profile/bump") {
    // Simulates a save from another tab or device.
    for (const profile of profiles.values()) Object.assign(profile, { displayName: "Edited elsewhere", version: profile.version + 1 });
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/qualifications/seed") {
    // Fills the required qualification texts directly, for checks that do not go through the editor.
    for (const profile of profiles.values()) {
      Object.assign(profile, { education: "Synthetic University\nMedicine", specialties: "Synthetic cardiology", version: profile.version + 1 });
    }
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/media/foreign") {
    // A proof image owned by another organization, for cross-tenant denial checks.
    const mediaId = randomUUID();
    media.set(mediaId, { organizationId: "synthetic-private-org-foreign", purpose: "CREDENTIAL_EVIDENCE", bytes: syntheticPng,
      contentType: "image/png", attached: true });
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ mediaId })); return;
  }
  if (req.method === "POST" && url.pathname === "/control/media/cleanup") {
    // The API's cleanup of released and unreferenced images, run on demand.
    for (const [id, item] of media) if (!item.attached) media.delete(id);
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/catalog/bump") {
    // Simulates service and location saves from another tab or device.
    for (const record of [...services.values(), ...locations.values()]) Object.assign(record, record.serviceId
      ? { name: "Edited elsewhere", version: record.version + 1 } : { label: "Edited elsewhere", version: record.version + 1 });
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/catalog/foreign") {
    // A valid location identifier owned by another organization.
    const location = { locationId: randomUUID(), organizationId: "synthetic-private-org-foreign", label: "Foreign clinic",
      displayAddress: "Foreign street", countryCode: "MK", cityId: cityIds.skopje, version: 0 };
    locations.set(location.locationId, location);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ locationId: location.locationId })); return;
  }
  if (req.method === "POST" && url.pathname === "/control/profile/publish") {
    for (const profile of profiles.values()) profile.publicationState = "PUBLISHED";
    res.writeHead(204).end(); return;
  }
  if (req.method === "POST" && url.pathname === "/control/public/seed") {
    // A complete, approved and published doctor with a photo, created without a session. Supplied text includes
    // markup that must stay inert; private values exist only to prove they are never projected. Optional name,
    // specialty and city codes vary the directory entries.
    const organizationId = randomUUID();
    const specialty = reference.specialties.find(item => item.code === (url.searchParams.get("specialty") ?? "cardiology"));
    const seededCity = reference.cities.find(item => item.code === (url.searchParams.get("city") ?? "skopje"));
    organizations.set(`synthetic-account-public-${++sequence}`, { organizationId, approvalState: "APPROVED", approvalRevision: 1,
      suspended: false, registeredAt: new Date().toISOString() });
    const photoMediaId = randomUUID();
    media.set(photoMediaId, { organizationId, purpose: "PROFILE_PHOTO", bytes: syntheticPng, contentType: "image/png", attached: true });
    // A private proof that must never be projected.
    const proofMediaId = randomUUID();
    media.set(proofMediaId, { organizationId, purpose: "CREDENTIAL_EVIDENCE", bytes: syntheticPng, contentType: "image/png", attached: true });
    const slug = `dr-public-${sequence.toString(16).padStart(6, "0")}`;
    profiles.set(organizationId, { profileId: `synthetic-private-profile-${organizationId}`, organizationId, slug,
      displayName: url.searchParams.get("name") ?? "Dr. Synthetic Public", biography: 'Synthetic public biography <script>alert("x")</script>',
      publicationState: "PUBLISHED", acceptingRequests: url.searchParams.has("accepting"), photoMediaId, version: 3, education: "Synthetic University\nMedicine <b>degree</b>",
      specialties: "Synthetic interventional cardiology", certificates: "Synthetic course", evidenceMediaIds: [proofMediaId] });
    medical.set(organizationId, { medicalProfileId: randomUUID(), organizationId, licenseNumber: "synthetic-private-licence",
      registrationBody: "synthetic-private-registration", specialtyId: specialty.id, version: 1 });
    const location = { locationId: randomUUID(), organizationId, label: "Synthetic clinic", displayAddress: "Synthetic street 1",
      countryCode: seededCity.countryCode, cityId: seededCity.id, version: 0 };
    locations.set(location.locationId, location);
    const service = { serviceId: randomUUID(), organizationId, name: "Synthetic consultation", description: "Synthetic description",
      locationIds: [location.locationId], price: { amount: "25.00", currency: "EUR" }, version: 0 };
    services.set(service.serviceId, service);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ slug, photoMediaId, proofMediaId })); return;
  }
  if (req.method === "POST" && ["/control/public/unpublish", "/control/public/suspend"].includes(url.pathname)) {
    // Stands in for the owner's unpublish and the administrator's suspension of every published doctor.
    for (const profile of profiles.values()) {
      if (url.pathname.endsWith("suspend")) organizationById(profile.organizationId).suspended = true;
      if (profile.publicationState === "PUBLISHED") profile.publicationState = "UNPUBLISHED";
    }
    res.writeHead(204).end(); return;
  }
  const submission = /^\/api\/v1\/public\/profiles\/([^/]+)\/appointment-requests$/.exec(url.pathname);
  if (submission && req.method === "POST") {
    // Anonymous like the API: a cookie, CSRF token or unknown body field is a web defect.
    res.setHeader("Cache-Control", "no-store");
    const fail = (status, extra = {}) => { res.writeHead(status, { "Content-Type": "application/problem+json" })
      .end(JSON.stringify({ detail: "synthetic-private-error", ...extra })); };
    if (identityMode === "down" || requestMode === "down") { fail(503); return; }
    if (requestMode === "limited") { res.setHeader("Retry-After", "60"); fail(429); return; }
    const key = req.headers["idempotency-key"];
    if (req.headers.cookie || req.headers["x-csrf-token"] || !/^[A-Za-z0-9_-]{16,128}$/.test(key ?? "")) { fail(400); return; }
    readJson(req, res, fail, body => {
      const slug = decodeURIComponent(submission[1]);
      const known = requests.get(key);
      if (known) { if (JSON.stringify(known.body) === JSON.stringify(body)) res.writeHead(202).end(); else fail(422); return; }
      const profile = [...profiles.values()].find(item => item.slug === slug && item.publicationState === "PUBLISHED" && item.acceptingRequests &&
        !suspended(organizationById(item.organizationId)));
      if (!profile) { fail(404); return; }
      const allowed = ["name", "email", "phone", "locale", "serviceId", "locationId", "preferences", "consentNoticeVersion"];
      const owned = (store, id) => store.get(id)?.organizationId === profile.organizationId;
      if (Object.keys(body).some(name => !allowed.includes(name)) || !["en", "bg", "mk"].includes(body.locale) || !body.consentNoticeVersion) { fail(400); return; }
      const errors = [];
      if (!owned(services, body.serviceId)) errors.push({ field: "serviceId", code: "NOT_OFFERED" });
      if (!owned(locations, body.locationId)) errors.push({ field: "locationId", code: "NOT_OFFERED" });
      const today = new Date().toISOString().slice(0, 10);
      body.preferences.forEach(({ date }, index) => { if (date <= today) errors.push({ field: `preferences[${index}].date`, code: "NOT_IN_FUTURE" }); });
      if (errors.length) { fail(400, { errors }); return; }
      requests.set(key, { slug, body, visitorAddress: req.headers["x-visitor-ip"] ?? null });
      res.writeHead(202).end();
    });
    return;
  }
  const link = /^\/api\/v1\/public\/appointment-requests\/(verification|view|cancellation|proposal-acceptance|proposal-decline)$/.exec(url.pathname);
  if (link && req.method === "POST") {
    res.setHeader("Cache-Control", "no-store");
    const fail = (status, extra = {}) => { res.writeHead(status, { "Content-Type": "application/problem+json" })
      .end(JSON.stringify({ detail: "synthetic-private-error", ...extra })); };
    if (identityMode === "down" || requestMode === "down") { fail(503); return; }
    if (requestMode === "limited") { res.setHeader("Retry-After", "60"); fail(429); return; }
    if (req.headers.cookie || req.headers["x-csrf-token"]) { fail(400); return; }
    readJson(req, res, fail, body => {
      linkCalls.push(link[1]);
      if (link[1] === "verification") {
        if (body.token !== verifyToken || emailConfirmed) { fail(404); return; }
        emailConfirmed = true;
        res.writeHead(204).end();
        return;
      }
      if (body.token !== manageToken) { fail(404); return; }
      // As in the API: repeating a completed action returns the current state, whatever the version.
      const current = visitorView();
      const action = { cancellation: ["CANCEL", "CANCELLED"], "proposal-acceptance": ["ACCEPT_PROPOSAL", "CONFIRMED"],
        "proposal-decline": ["DECLINE_PROPOSAL", "DECLINED_BY_VISITOR"] }[link[1]];
      if (action && current.state !== action[1]) {
        if (body.version !== current.version) { fail(409, { code: "STALE_VERSION" }); return; }
        if (!current.allowedActions.includes(action[0])) { fail(409, { code: "INVALID_STATE" }); return; }
        changeVisitor(link[1] === "proposal-acceptance" ? { state: "CONFIRMED", appointmentTime: current.proposedTime, proposedTime: null, allowedActions: ["CANCEL"] }
          : { state: action[1], proposedTime: null, allowedActions: [] });
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(visitorView()));
    });
    return;
  }
  const publicProfile = /^\/api\/v1\/public\/profiles\/([^/]+)$/.exec(url.pathname);
  const publicPhoto = /^\/api\/v1\/public\/media\/([^/]+)\/content$/.exec(url.pathname);
  const publicDirectory = url.pathname === "/api/v1/public/doctors";
  if ((publicProfile || publicPhoto || publicDirectory) && req.method === "GET") {
    // Anonymous published-data projection, like the API: rechecked on every request and never cacheable.
    // Unknown, unpublished and suspended doctors share one 404; a forwarded cookie is a web defect.
    res.setHeader("Cache-Control", "no-store");
    const fail = status => { res.writeHead(status, { "Content-Type": "application/problem+json" }).end(JSON.stringify({ detail: "synthetic-private-error" })); };
    if (identityMode === "down") { fail(503); return; }
    if (req.headers.cookie) { fail(400); return; }
    const eligible = [...profiles.values()].filter(profile => profile.publicationState === "PUBLISHED" &&
      !suspended(organizationById(profile.organizationId)));
    const city = id => { const found = reference.cities.find(item => item.id === id); return found && { id: found.id, code: found.code, labels: found.labels }; };
    const cityIdsOf = key => [...locations.values()].filter(record => record.organizationId === key).map(record => record.cityId);
    if (publicDirectory) {
      // Published-only, AND-combined filters, ordered by display name; unknown well-formed IDs give an empty page.
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
      const query = name => url.searchParams.get(name);
      const page = Number(query("page") ?? 0), size = Number(query("size") ?? 20);
      if ((query("specialtyId") !== null && !uuid.test(query("specialtyId"))) || (query("cityId") !== null && !uuid.test(query("cityId"))) ||
        !Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 100) { fail(400); return; }
      const matches = eligible.filter(profile => (query("specialtyId") === null || medical.get(profile.organizationId)?.specialtyId === query("specialtyId")) &&
        (query("cityId") === null || cityIdsOf(profile.organizationId).includes(query("cityId"))))
        .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.slug.localeCompare(b.slug));
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
        content: matches.slice(page * size, page * size + size).map(profile => ({ slug: profile.slug, displayName: profile.displayName,
          photoMediaId: profile.photoMediaId, specialty: reference.specialties.find(item => item.id === medical.get(profile.organizationId)?.specialtyId),
          cities: [...new Set(cityIdsOf(profile.organizationId))].map(city) })),
        page, size, totalElements: matches.length, totalPages: Math.ceil(matches.length / size),
      }));
      return;
    }
    if (publicPhoto) {
      const profile = eligible.find(item => item.photoMediaId === publicPhoto[1]);
      const item = profile && media.get(profile.photoMediaId);
      if (!item || item.purpose !== "PROFILE_PHOTO") { fail(404); return; }
      res.writeHead(200, { "Content-Type": item.contentType, "X-Content-Type-Options": "nosniff" }).end(item.bytes); return;
    }
    const profile = eligible.find(item => item.slug === decodeURIComponent(publicProfile[1]));
    if (!profile) { fail(404); return; }
    const key = profile.organizationId;
    const owned = store => [...store.values()].filter(record => record.organizationId === key);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
      slug: profile.slug, displayName: profile.displayName, biography: profile.biography, photoMediaId: profile.photoMediaId,
      acceptsAppointmentRequests: !!profile.acceptingRequests,
      specialty: reference.specialties.find(item => item.id === medical.get(key)?.specialtyId),
      education: profile.education ?? null, specialties: profile.specialties ?? null, certificates: profile.certificates ?? null,
      // Deprecated and always empty from client 0.8.0 on.
      credentials: [],
      services: owned(services).map(({ serviceId, name, description, price }) => ({ id: serviceId, name, description, price })),
      locations: owned(locations).map(({ locationId, label, displayAddress, countryCode, cityId }) => ({ id: locationId, timeZone: "Europe/Skopje", label, displayAddress, countryCode, city: city(cityId) })),
    }));
    return;
  }
  if (url.pathname.startsWith("/api/auth/") || ["/api/v1/account", "/api/v1/me", "/api/v1/onboarding", "/api/v1/profile",
    "/api/v1/profile/photo", "/api/v1/profile/publication", "/api/v1/profile/request-intake", "/api/v1/profile/qualifications", "/api/v1/profile/evidence",
    "/api/v1/approval/resubmission"].includes(url.pathname) || catalogPaths.test(url.pathname) ||
    /^\/api\/v1\/(media|admin|appointment-requests)(\/|$)/.test(url.pathname)) {
    res.setHeader("Cache-Control", "no-store");
    const session = /(?:^|; )platform-session-local=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
    const state = sessions.get(session);
    const setCookie = value => res.setHeader("Set-Cookie", `platform-session-local=${value}; Path=/; HttpOnly; SameSite=Lax${value ? "" : "; Max-Age=0"}`);
    const fail = status => { res.writeHead(status, { "Content-Type": "application/problem+json" }).end(JSON.stringify({ detail: "synthetic-private-error" })); };
    const json = body => { res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body)); };
    if (identityMode === "down") { fail(503); return; }
    if (url.pathname.startsWith("/api/v1/reference/")) {
      // Anonymous reference data, like the API; sessions and CSRF are never required.
      if (identityMode === "catalog-down" || req.headers.cookie) { fail(identityMode === "catalog-down" ? 503 : 400); return; }
      json(reference[url.pathname.split("/").at(-1)]); return;
    }
    if (url.pathname === "/api/auth/login") {
      const destination = url.searchParams.get("returnTo");
      if (!["/mk/provider", "/en/provider", "/bg/provider", "/sq/provider"].includes(destination)) { fail(400); return; }
      // Synthetic navigation only: no Google/OIDC implementation or credentials.
      const id = `synthetic-session-${++sequence}`;
      lastAccount = reuseAccount ? "synthetic-account-reused" : `synthetic-account-${sequence}`;
      sessions.set(id, { csrf: `synthetic-csrf-${sequence}`, account: lastAccount });
      setCookie(id); res.writeHead(302, { Location: destination }).end(); return;
    }
    if (!state || identityMode === "expired") { fail(401); return; }
    if (identityMode === "forbidden") { fail(403); return; }
    if (url.pathname === "/api/v1/account") {
      json({ accountId: "synthetic-private-account", emailVerified: identityMode !== "unverified", sessionExpiresAt: "2099-01-01T00:00:00Z" }); return;
    }
    if (url.pathname === "/api/auth/csrf") {
      json({ token: identityMode === "bad-csrf" ? "wrong-token" : state.csrf, headerName: "X-CSRF-TOKEN" }); return;
    }
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method) && req.headers["x-csrf-token"] !== state.csrf) { fail(403); return; }
    if (url.pathname === "/api/auth/logout" && req.method === "POST") {
      sessions.delete(session); setCookie(""); res.writeHead(204).end(); return;
    }
    if (url.pathname.startsWith("/api/v1/admin/")) {
      // The stored grant decides; an administrator needs no doctor workspace. Every denial looks the same.
      if (!administrators.has(state.account)) { fail(403); return; }
      const review = organization => ({ organizationId: organization.organizationId, approvalState: organization.approvalState,
        registeredAt: organization.registeredAt, revision: organization.approvalRevision, suspended: !!organization.suspended });
      if (url.pathname === "/api/v1/admin/doctors" && req.method === "GET") {
        const approvalState = url.searchParams.get("approvalState") ?? "PENDING";
        if (!["PENDING", "APPROVED", "REJECTED"].includes(approvalState)) { fail(400); return; }
        json([...organizations.values()].filter(item => item.approvalState === approvalState).map(review)); return;
      }
      const doctorMatch = /^\/api\/v1\/admin\/doctors\/([^/]+)\/(profile|approve|reject|suspend|reinstate)$/.exec(url.pathname);
      if (doctorMatch) {
        const organization = organizationById(doctorMatch[1]);
        if (!organization) { fail(404); return; }
        const [, , action] = doctorMatch;
        if (action === "profile") {
          if (req.method !== "GET") { fail(405); return; }
          if (profiles.has(organization.organizationId)) json(withoutOrganization(profiles.get(organization.organizationId))); else fail(404);
          return;
        }
        if (req.method !== "POST") { fail(405); return; }
        readJson(req, res, fail, input => {
          if (!Number.isInteger(input.revision) || (action === "reject" && !text(input.reason, 1000, true))) { fail(400); return; }
          const allowed = { approve: organization.approvalState === "PENDING", reject: organization.approvalState === "PENDING",
            suspend: !organization.suspended, reinstate: !!organization.suspended }[action];
          if (input.revision !== organization.approvalRevision || !allowed) { fail(409); return; }
          if (action === "approve") Object.assign(organization, { approvalState: "APPROVED", rejectionReason: undefined });
          if (action === "reject") Object.assign(organization, { approvalState: "REJECTED", rejectionReason: input.reason.trim() });
          if (action === "suspend") {
            organization.suspended = true;
            const profile = profiles.get(organization.organizationId);
            if (profile?.publicationState === "PUBLISHED") profile.publicationState = "UNPUBLISHED";
          }
          // Reinstatement keeps the approval state and never republishes.
          if (action === "reinstate") organization.suspended = false;
          organization.approvalRevision += 1;
          json(review(organization));
        });
        return;
      }
      const evidenceMatch = /^\/api\/v1\/admin\/media\/([^/]+)\/content$/.exec(url.pathname);
      if (evidenceMatch && req.method === "GET") {
        const item = media.get(evidenceMatch[1]);
        if (!item) { fail(404); return; }
        res.writeHead(200, { "Content-Type": item.contentType, "X-Content-Type-Options": "nosniff" }).end(item.bytes); return;
      }
      fail(404); return;
    }
    if (url.pathname.startsWith("/api/v1/appointment-requests")) {
      // The organization comes from the session, so another doctor's request looks like an unknown one.
      if (identityMode === "inbox-down") { fail(503); return; }
      const organization = organizations.get(state.account);
      const problem = (status, extra) => { res.writeHead(status, { "Content-Type": "application/problem+json" })
        .end(JSON.stringify({ detail: "synthetic-private-error", ...extra })); };
      // Like the API, a session without a workspace gets a conflict without a code.
      if (!organization) { problem(409, {}); return; }
      const owned = [...inbox.values()].filter(record => record.organizationId === organization.organizationId);
      const omit = (record, names) => Object.fromEntries(Object.entries(record).filter(([name]) => !names.includes(name)));
      const view = record => omit(record, ["organizationId"]);
      const summary = record => omit(record, ["organizationId", "visitorEmail", "visitorPhone", "locale", "remainingProposals", "declineCode"]);
      if (url.pathname === "/api/v1/appointment-requests" && req.method === "GET") {
        const filter = url.searchParams.get("state");
        const page = Number(url.searchParams.get("page") ?? 0), size = Number(url.searchParams.get("size") ?? 20);
        const states = ["PENDING", "PROPOSED", "CONFIRMED", "DECLINED", "DECLINED_BY_VISITOR", "CANCELLED", "EXPIRED"];
        if ((filter !== null && !states.includes(filter)) || !Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 100) { fail(400); return; }
        const matches = owned.filter(record => filter === null || record.state === filter).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        json({ content: matches.slice(page * size, page * size + size).map(summary), page, size,
          totalElements: matches.length, totalPages: Math.ceil(matches.length / size) });
        return;
      }
      const match = /^\/api\/v1\/appointment-requests\/([^/]+)(?:\/(confirmation|decline|proposal|cancellation))?$/.exec(url.pathname);
      const record = match && owned.find(item => item.requestId === match[1]);
      if (!record) { fail(404); return; }
      if (!match[2]) { if (req.method === "GET") json(view(record)); else fail(405); return; }
      if (req.method !== "POST") { fail(405); return; }
      // A suspended doctor can read but not decide.
      if (suspended(organization)) { fail(403); return; }
      readJson(req, res, fail, input => {
        if (!Number.isInteger(input.version)) { fail(400); return; }
        if (input.version !== record.version) { problem(409, { code: "STALE_VERSION" }); return; }
        const action = match[2];
        const allowed = { confirmation: ["PENDING"], decline: ["PENDING"], proposal: ["PENDING", "PROPOSED"], cancellation: ["PROPOSED", "CONFIRMED"] }[action];
        if (!allowed.includes(record.state)) { problem(409, { code: "INVALID_STATE" }); return; }
        const time = action === "confirmation" ? input.appointmentTime : action === "proposal" ? input.proposedTime : undefined;
        if (action === "confirmation" || action === "proposal") {
          if (typeof time !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:00)?$/.test(time)) { fail(400); return; }
          const field = action === "confirmation" ? "appointmentTime" : "proposedTime";
          const invalid = code => problem(422, { errors: [{ field, code }] });
          if (time.slice(0, 16) <= new Date().toISOString().slice(0, 16)) { invalid("NOT_IN_FUTURE"); return; }
          if (time.slice(0, 10) > new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10)) { invalid("TOO_FAR_AHEAD"); return; }
          if (action === "confirmation" && input.outsidePreferences !== true && !record.preferences.some(item => item.date === time.slice(0, 10))) {
            invalid("OUTSIDE_PREFERENCES"); return;
          }
        }
        if (action === "proposal" && record.remainingProposals < 1) { problem(409, { code: "PROPOSAL_LIMIT_REACHED" }); return; }
        if (action === "decline" && !["NO_AVAILABILITY", "SERVICE_NOT_AVAILABLE", "NOT_ACCEPTING_NEW_PATIENTS", "OTHER"].includes(input.code)) { fail(400); return; }
        if (action === "confirmation") Object.assign(record, { state: "CONFIRMED", appointmentTime: time.slice(0, 16), proposedTime: null });
        if (action === "proposal") Object.assign(record, { state: "PROPOSED", proposedTime: time.slice(0, 16), remainingProposals: record.remainingProposals - 1 });
        if (action === "decline") Object.assign(record, { state: "DECLINED", declineCode: input.code });
        if (action === "cancellation") record.state = "CANCELLED";
        record.version += 1;
        json(view(record));
      });
      return;
    }
    if (url.pathname === "/api/v1/me" && req.method === "GET") {
      if (identityMode === "context-down") { fail(503); return; }
      const organization = organizations.get(state.account);
      if (!organization) { fail(404); return; }
      json({ ...organization, suspended: suspended(organization) }); return;
    }
    if (url.pathname === "/api/v1/onboarding" && req.method === "POST") {
      if (identityMode === "onboard-down") { fail(503); return; }
      // Idempotent per account, like the API: repeated calls return the same organization.
      if (!organizations.has(state.account)) {
        organizations.set(state.account, { organizationId: randomUUID(), approvalState: "PENDING", approvalRevision: 1, suspended: false,
          registeredAt: new Date().toISOString() });
      }
      // Simulates a committed request whose response is lost in transit.
      if (identityMode === "onboard-lost") { fail(504); return; }
      json(organizations.get(state.account)); return;
    }
    if (url.pathname === "/api/v1/profile") {
      if (identityMode === "profile-down") { fail(503); return; }
      // Like the API, profile access without a workspace is a server error.
      const organization = organizations.get(state.account);
      if (!organization) { fail(500); return; }
      const key = organization.organizationId;
      if (req.method === "GET") { if (profiles.has(key)) json(profiles.get(key)); else fail(404); return; }
      if (req.method === "POST") {
        if (!profiles.has(key)) profiles.set(key, { profileId: `synthetic-private-profile-${key}`, organizationId: key,
          slug: `dr-${(++sequence).toString(16).padStart(8, "0")}`, displayName: null, biography: null, publicationState: "DRAFT", acceptingRequests: false, photoMediaId: null,
          education: null, specialties: null, certificates: null, evidenceMediaIds: [], version: 0 });
        json(profiles.get(key)); return;
      }
      if (req.method === "PATCH") {
        if (suspended(organization)) { fail(403); return; }
        // Like the API's @RequestBody handling, only JSON bodies are accepted.
        if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") { fail(415); return; }
        let body = "";
        req.on("data", chunk => { body += chunk; });
        req.on("end", () => {
          let input;
          try { input = JSON.parse(body); } catch { fail(400); return; }
          const text = (value, max) => value === undefined || value === null || (typeof value === "string" && value.length <= max);
          if (identityMode === "profile-reject" || !Number.isInteger(input.version) || !text(input.displayName, 255) || !text(input.biography, 2000)) { fail(400); return; }
          const profile = profiles.get(key);
          if (!profile) { fail(404); return; }
          if (input.version !== profile.version) { fail(409); return; }
          // Both fields are replaced, as in the API.
          Object.assign(profile, { displayName: input.displayName ?? null, biography: input.biography ?? null, version: profile.version + 1 });
          enforceCompleteness(key);
          json(profile);
        });
        return;
      }
    }
    if (catalogPaths.test(url.pathname)) { catalog(req, res, url, organizations.get(state.account), fail, json); return; }
    const organization = organizations.get(state.account);
    if (!organization) { fail(500); return; }
    const key = organization.organizationId;
    const mutating = req.method !== "GET";
    if (mutating && suspended(organization)) { fail(403); return; }
    if (url.pathname === "/api/v1/approval/resubmission") {
      if (req.method !== "POST") { fail(405); return; }
      readJson(req, res, fail, input => {
        if (!Number.isInteger(input.revision)) { fail(400); return; }
        if (organization.approvalState !== "REJECTED" || input.revision !== organization.approvalRevision) { fail(409); return; }
        Object.assign(organization, { approvalState: "PENDING", rejectionReason: undefined, approvalRevision: organization.approvalRevision + 1 });
        json({ ...organization, suspended: suspended(organization) });
      });
      return;
    }
    if (url.pathname === "/api/v1/profile/publication") {
      const profile = profiles.get(key);
      if (!profile) { fail(404); return; }
      const status = () => ({ approved: organization.approvalState === "APPROVED", suspended: suspended(organization),
        missing: missingParts(key), publicationState: profile.publicationState, version: profile.version });
      if (req.method === "GET") { json(status()); return; }
      if (req.method === "DELETE") {
        if (!/^\d+$/.test(url.searchParams.get("version") ?? "")) { fail(400); return; }
        if (Number(url.searchParams.get("version")) !== profile.version) { fail(409); return; }
        if (profile.publicationState === "PUBLISHED") profile.publicationState = "UNPUBLISHED";
        json(profile); return;
      }
      if (req.method === "POST") {
        readJson(req, res, fail, input => {
          if (!Number.isInteger(input.version)) { fail(400); return; }
          if (input.version !== profile.version) { fail(409); return; }
          if (!status().approved || missingParts(key).length) { fail(422); return; }
          profile.publicationState = "PUBLISHED";
          json(profile);
        });
        return;
      }
      fail(405); return;
    }
    if (url.pathname === "/api/v1/profile/request-intake") {
      const profile = profiles.get(key);
      if (!profile) { fail(404); return; }
      if (req.method !== "PUT") { fail(405); return; }
      if (suspended(organization)) { fail(403); return; }
      readJson(req, res, fail, input => {
        if (typeof input.acceptingRequests !== "boolean" || !Number.isInteger(input.version)) { fail(400); return; }
        if (input.version !== profile.version) { fail(409); return; }
        if (input.acceptingRequests !== profile.acceptingRequests) {
          Object.assign(profile, { acceptingRequests: input.acceptingRequests, version: profile.version + 1 });
        }
        json(profile);
      });
      return;
    }
    const mediaMatch = /^\/api\/v1\/media\/([^/]+)(\/content)?$/.exec(url.pathname);
    if (url.pathname === "/api/v1/media" && req.method === "POST") {
      if (identityMode === "upload-reset") { req.socket.destroy(); return; }
      const purpose = url.searchParams.get("purpose");
      if (!["PROFILE_PHOTO", "CREDENTIAL_EVIDENCE"].includes(purpose)) { fail(400); return; }
      readBody(req, body => {
        if (body.length > 11 * 1024 * 1024) { fail(413); return; }
        const bytes = filePart(body, req.headers["content-type"]);
        if (!bytes) { fail(400); return; }
        if (bytes.length > 10 * 1024 * 1024) { fail(413); return; }
        const contentType = imageType(bytes);
        if (!contentType) { fail(415); return; }
        if (contentType === "corrupt") { fail(422); return; }
        if (identityMode === "media-busy") { fail(429); return; }
        const mediaId = randomUUID();
        media.set(mediaId, { organizationId: key, purpose, bytes, contentType, attached: false });
        res.writeHead(201, { "Content-Type": "application/json" }).end(JSON.stringify({ mediaId, purpose, state: "READY",
          contentType, byteSize: bytes.length, width: 1, height: 1, attached: false, createdAt: new Date().toISOString() }));
      });
      return;
    }
    if (mediaMatch) {
      // Other organizations' images are indistinguishable from missing ones.
      const item = media.get(mediaMatch[1]);
      if (!item || item.organizationId !== key) { fail(404); return; }
      if (mediaMatch[2] && req.method === "GET") {
        res.writeHead(200, { "Content-Type": item.contentType, "X-Content-Type-Options": "nosniff" }).end(item.bytes); return;
      }
      if (!mediaMatch[2] && req.method === "DELETE") {
        if (item.attached) { fail(409); return; }
        media.delete(mediaMatch[1]); res.writeHead(204).end(); return;
      }
      fail(405); return;
    }
    // Attaching takes an unattached, ready image of the given purpose from the caller's organization.
    const usable = (mediaId, purpose) => {
      const item = media.get(mediaId);
      return item && item.organizationId === key && item.purpose === purpose && !item.attached && identityMode !== "media-reject";
    };
    const release = mediaId => { const item = media.get(mediaId); if (item) item.attached = false; };
    if (url.pathname === "/api/v1/profile/photo") {
      const profile = profiles.get(key);
      if (!profile) { fail(404); return; }
      if (req.method === "DELETE") {
        const version = Number(url.searchParams.get("version"));
        if (!/^\d+$/.test(url.searchParams.get("version") ?? "")) { fail(400); return; }
        if (version !== profile.version) { fail(409); return; }
        if (profile.photoMediaId) { release(profile.photoMediaId); Object.assign(profile, { photoMediaId: null, version: profile.version + 1 }); }
        json(profile); return;
      }
      if (req.method === "PUT") {
        readJson(req, res, fail, input => {
          if (typeof input.mediaId !== "string" || !Number.isInteger(input.version)) { fail(400); return; }
          if (input.version !== profile.version) { fail(409); return; }
          if (input.mediaId === profile.photoMediaId) { json(profile); return; }
          if (!usable(input.mediaId, "PROFILE_PHOTO")) { fail(422); return; }
          if (profile.photoMediaId) release(profile.photoMediaId);
          media.get(input.mediaId).attached = true;
          Object.assign(profile, { photoMediaId: input.mediaId, version: profile.version + 1 });
          json(profile);
        });
        return;
      }
    }
    if (url.pathname === "/api/v1/profile/qualifications" && req.method === "PUT") {
      const profile = profiles.get(key);
      if (!profile) { fail(404); return; }
      readJson(req, res, fail, input => {
        // Line endings are normalized, surrounding whitespace removed and blank text stored as null, as in the API.
        const normalize = value => typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() || null : value ?? null;
        const fields = { education: normalize(input.education), specialties: normalize(input.specialties), certificates: normalize(input.certificates) };
        if (!Number.isInteger(input.version)) { fail(400); return; }
        if (Object.values(fields).some(value => value !== null && (typeof value !== "string" || value.length > 4000))) { fail(422); return; }
        if (input.version !== profile.version) { fail(409); return; }
        // Re-sending the current values returns the profile unchanged.
        if (Object.entries(fields).every(([field, value]) => (profile[field] ?? null) === value)) { json(profile); return; }
        Object.assign(profile, fields, { version: profile.version + 1 });
        // An approved doctor's change returns the doctor to review and unpublishes the profile in the same request.
        if (organization.approvalState === "APPROVED") {
          Object.assign(organization, { approvalState: "PENDING", approvalRevision: organization.approvalRevision + 1 });
          if (profile.publicationState === "PUBLISHED") profile.publicationState = "UNPUBLISHED";
        }
        enforceCompleteness(key);
        json(profile);
      });
      return;
    }
    if (url.pathname === "/api/v1/profile/evidence" && req.method === "PUT") {
      const profile = profiles.get(key);
      if (!profile) { fail(404); return; }
      readJson(req, res, fail, input => {
        const ids = input.mediaIds;
        if (!Number.isInteger(input.version) || !Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length) { fail(400); return; }
        if (input.version !== profile.version) { fail(409); return; }
        const current = profile.evidenceMediaIds ?? [];
        if (JSON.stringify(ids) === JSON.stringify(current)) { json(profile); return; }
        // Unusable images all get one identical 422; proofs never affect approval or publication.
        if (!ids.filter(id => !current.includes(id)).every(id => usable(id, "CREDENTIAL_EVIDENCE"))) { fail(422); return; }
        for (const id of current) if (!ids.includes(id)) media.delete(id);
        for (const id of ids) media.get(id).attached = true;
        Object.assign(profile, { evidenceMediaIds: ids, version: profile.version + 1 });
        json(profile);
      });
      return;
    }
    fail(404); return;
  }
  if (req.method === "POST" && ["/control/up", "/control/down"].includes(req.url)) {
    available = req.url === "/control/up";
    res.writeHead(204).end();
    return;
  }
  if (req.url === "/healthz") { res.writeHead(200).end("ok"); return; }
  if (req.url !== "/api/v1/system/status") { res.writeHead(404).end(); return; }
  res.setHeader("Content-Type", "application/json");
  if (req.headers.authorization || req.headers.cookie) { res.writeHead(400).end(); return; }
  res.writeHead(available ? 200 : 503).end(JSON.stringify(available
    ? { service: "synthetic-api", version: "0.2.0", status: "UP" }
    : { detail: "synthetic-private-error" }));
});
server.listen(Number(process.env.FIXTURE_PORT ?? 4311), process.env.FIXTURE_HOST ?? "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close(() => process.exit(0)));
