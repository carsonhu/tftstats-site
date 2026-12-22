// tftStats site: a static page over data/*.json written by site_export.py.
"use strict";

const state = { meta: null, filters: { patch: null, rank: "master", region: "all" }, cache: new Map(), sort: {} };
const RANK_LABELS = { master: "Master+", gm: "GM+", chal: "Challenger" };
const REGION_LABELS = { all: "All regions", na1: "NA", euw1: "EUW", kr: "KR" };
const LOW_N = 50;        // rows with fewer games are dimmed
const MIN_DEFAULT_PATCH_BOARDS = 3000;  // the newest patch is the default once it has this many boards

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = x => x == null ? "–" : (100 * x).toFixed(1) + "%";
const place = x => x == null ? "–" : x.toFixed(2);
const int = x => x == null ? "–" : x.toLocaleString("en-US");

async function getJSON(path) {
  if (state.cache.has(path)) return state.cache.get(path);
  // meta.json is revalidated every load; the other files carry its publish time, so a new publish is never mixed
  // with files the browser cached from the previous one
  const url = path === "data/meta.json" ? path : `${path}?v=${encodeURIComponent(state.meta.updated)}`;
  const p = fetch(url, path === "data/meta.json" ? { cache: "no-cache" } : {})
    .then(r => { if (!r.ok) throw new Error(path + ": " + r.status); return r.json(); });
  state.cache.set(path, p);
  return p;
}

// ---------------------------------------------------------------- names, icons, tooltips
const champ = k => state.meta.champions[k] || { name: k, cost: null, traits: [] };
const item = k => state.meta.items[k] || { name: k, kind: null };
const trait = k => state.meta.traits[k] || { name: k, tiers: [] };
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function champKeyBySlug(s) {
  return Object.keys(state.meta.champions).find(k => slug(champ(k).name) === s);
}

function placeColor(x) {
  if (x == null) return "";
  const t = Math.max(-1, Math.min(1, (4.5 - x) / 1.0));   // 3.5 -> green, 5.5 -> red
  const [g, b] = [[76, 195, 138], [229, 103, 92]];
  const mid = [228, 231, 236];
  const to = t >= 0 ? g : b, a = Math.abs(t);
  return `rgb(${mid.map((m, i) => Math.round(m + (to[i] - m) * a)).join(",")})`;
}
const placeCell = x => `<span class="p" style="color:${placeColor(x)}">${place(x)}</span>`;

function unitIcon(key, { size = "", stars = 0, link = true, note = "" } = {}) {
  const c = champ(key);
  const st = stars ? `<span class="stars ${stars >= 3 ? "s3" : ""}">${"★".repeat(stars)}</span>` : "";
  const img = `<span class="icon unit c${c.cost || 1} ${size}" data-tip="u:${esc(key)}"${note ? ` data-note="${esc(note)}"` : ""} style="background-image:url('icons/champions/${encodeURIComponent(key)}.png')">${st}</span>`;
  return link ? `<a href="#/champions/${slug(c.name)}${filterQuery()}">${img}</a>` : img;
}
function itemIcon(key, size = "sm") {
  const it = item(key);
  const framed = it.kind === "Artifact" || it.kind === "Radiant";
  const frame = framed ? ` framed" style="--frame:url('icons/frames/${it.kind}.png');background-image:url('icons/items/${encodeURIComponent(key)}.png')`
    : `" style="background-image:url('icons/items/${encodeURIComponent(key)}.png')`;
  return `<span class="icon item ${size}${frame}" data-tip="i:${esc(key)}"></span>`;
}
function traitHex(key, style) {
  return `<span class="hex ${esc(style || "")}" data-tip="t:${esc(key)}"><img src="icons/traits/${encodeURIComponent(key)}.png" alt=""></span>`;
}
function traitTierUnits(key, tier) {
  const t = trait(key).tiers[tier - 1];
  return t && t.units != null ? t.units : tier;
}

const tipEl = () => $("#tip");
function tipHTML(code) {
  const [kind, key] = [code.slice(0, 1), code.slice(2)];
  if (kind === "u") {
    const c = champ(key);
    return `<b>${esc(c.name)}</b><span class="k">${c.cost ? c.cost + "-cost" : ""}${c.traits.length ? " · " + c.traits.map(esc).join(", ") : ""}</span>`;
  }
  if (kind === "i") {
    const it = item(key);
    return `<b>${esc(it.name)}</b>${it.kind ? `<span class="k">${esc(it.kind)}</span>\n` : ""}${esc(it.text || "")}`;
  }
  const t = trait(key);
  return `<b>${esc(t.name)}</b>${esc(t.text || "")}${t.tiers.length ? "\n\n" + t.tiers.map(x => esc(x.text || `(${x.units})`)).join("\n") : ""}`;
}
document.addEventListener("mouseover", e => {
  const el = e.target.closest("[data-tip]");
  const tip = tipEl();
  if (!el || !state.meta) { tip.hidden = true; return; }
  tip.innerHTML = tipHTML(el.dataset.tip) + (el.dataset.note ? `<div class="tipnote">${esc(el.dataset.note)}</div>` : "");
  tip.hidden = false;
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = r.left + r.width / 2 - w / 2, y = r.top - h - 8;
  if (y < 8) y = r.bottom + 8;
  tip.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  tip.style.top = y + "px";
});
document.addEventListener("scroll", () => { tipEl().hidden = true; }, true);

// ---------------------------------------------------------------- tables
// cols: [{key, label, fmt(row) -> html, sort(row) -> value, left, nosort}]
function table(id, cols, rows, defaultSort, defaultDir = 1) {
  const s = state.sort[id] || (state.sort[id] = { key: defaultSort, dir: defaultDir });
  const col = cols.find(c => c.key === s.key) || cols[0];
  const val = col.sort || (r => r[col.key]);
  const sorted = [...rows].sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    return (va < vb ? -1 : va > vb ? 1 : 0) * s.dir;
  });
  const head = cols.map(c => `<th data-table="${id}" data-key="${c.key}" class="${c.left ? "left" : ""} ${c.nosort ? "nosort" : ""} ${c.key === s.key ? "sorted" + (s.dir === 1 ? " asc" : "") : ""}">${c.label}</th>`).join("");
  const body = sorted.map(r => `<tr class="${r.n != null && r.n < LOW_N ? "low" : ""}">${cols.map(c => `<td class="${c.left ? "left" : ""}">${c.fmt ? c.fmt(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("");
  return `<div class="tablewrap"><table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}" class="empty">No games for these filters yet.</td></tr>`}</tbody></table></div>`;
}
document.addEventListener("click", e => {
  const th = e.target.closest("th[data-table]");
  if (!th || th.classList.contains("nosort")) return;
  const s = state.sort[th.dataset.table];
  if (s.key === th.dataset.key) s.dir = -s.dir;
  else { s.key = th.dataset.key; s.dir = ["avg", "name", "cost"].includes(th.dataset.key) ? 1 : -1; }
  route();
});

const STAT_COLS = [
  { key: "avg", label: "Avg place", fmt: r => placeCell(r.avg) },
  { key: "top4", label: "Top 4", fmt: r => pct(r.top4) },
  { key: "win", label: "Win", fmt: r => pct(r.win) },
];

// ---------------------------------------------------------------- filters
function comboId() {
  const f = state.filters;
  return `${f.patch}_${f.rank}_${f.region}`;
}
function readFilters(q) {
  const f = state.filters;
  const patches = ["all", ...state.meta.patches];
  if (q.get("patch") && patches.includes(q.get("patch"))) f.patch = q.get("patch");
  if (q.get("rank") && RANK_LABELS[q.get("rank")]) f.rank = q.get("rank");
  if (q.get("region") && REGION_LABELS[q.get("region")]) f.region = q.get("region");
}
function filterQuery() {
  const f = state.filters;
  return `?patch=${encodeURIComponent(f.patch)}&rank=${f.rank}&region=${f.region}`;
}
function setFilter(k, v) {
  state.filters[k] = v;
  const [path] = location.hash.slice(1).split("?");
  location.hash = (path || "/comps") + filterQuery();
}
function renderFilters(page) {
  const f = state.filters;
  const sel = $("#f-patch");
  sel.innerHTML = ["all", ...state.meta.patches].map(p => `<option value="${esc(p)}" ${p === f.patch ? "selected" : ""}>${p === "all" ? "All patches" : esc(p)}</option>`).join("");
  sel.onchange = () => setFilter("patch", sel.value);
  for (const [id, labels, key] of [["#f-rank", RANK_LABELS, "rank"], ["#f-region", REGION_LABELS, "region"]]) {
    const el = $(id);
    el.innerHTML = Object.entries(labels).map(([v, l]) => `<button data-v="${v}" class="${f[key] === v ? "on" : ""}">${l}</button>`).join("");
    el.onclick = e => { const b = e.target.closest("button"); if (b) setFilter(key, b.dataset.v); };
  }
  $("#filters").style.display = ["about", "leaderboard"].includes(page) ? "none" : "";
  const c = state.meta.combos.find(x => x.id === comboId());
  $("#sample").textContent = c ? `${int(c.games)} games · ${int(c.boards)} boards` : "";
  for (const a of document.querySelectorAll("#nav a")) {
    a.classList.toggle("on", a.dataset.page === page);
    a.href = `#/${a.dataset.page}` + (["about", "leaderboard"].includes(a.dataset.page) ? "" : filterQuery());
  }
}

// ---------------------------------------------------------------- pages
async function pageComps(main) {
  const s = await getJSON(`data/stats_${comboId()}.json`);
  const comps = s.comps || [];
  if (!comps.length) { main.innerHTML = `<h1>Comps</h1><p class="empty">Not enough games for these filters yet.</p>`; return; }
  const sortedAvg = comps.map(c => c.avg).sort((a, b) => a - b);
  const q = p => sortedAvg[Math.min(sortedAvg.length - 1, Math.floor(p * sortedAvg.length))];
  const cuts = [q(0.12), q(0.35), q(0.65), q(0.88)];
  const tierOf = a => a <= cuts[0] ? "S" : a <= cuts[1] ? "A" : a <= cuts[2] ? "B" : a <= cuts[3] ? "C" : "D";
  const sortKey = state.sort.comps?.key || "avg";
  const rows = [...comps].sort((a, b) => sortKey === "rate" ? b.rate - a.rate : a.avg - b.avg);
  const byCost = list => [...list].sort((a, b) => (champ(a[0]).cost || 9) - (champ(b[0]).cost || 9) || champ(a[0]).name.localeCompare(champ(b[0]).name));
  for (const c of rows) { c.core = byCost(c.core); c.flex = byCost(c.flex); }
  main.innerHTML = `
    <h1>Comps</h1>
    <p class="lede">Boards grouped by the units on them and who holds the damage items. Star levels, player level and late 5-costs don't split a comp, so its numbers include the games where it never came together. Core units are on at least half of a comp's boards; faded ones on a fifth or more. Tiers rank comps by average placement within these filters.</p>
    <div class="tools"><div class="chips" id="comp-sort">
      <button class="chip ${sortKey !== "rate" ? "on" : ""}" data-s="avg">Best placement</button>
      <button class="chip ${sortKey === "rate" ? "on" : ""}" data-s="rate">Most played</button></div></div>
    ${rows.map(c => {
      const box = ([k, share, st, avg], cls) => `<div class="unitbox ${cls}">${unitIcon(k, { stars: Math.round(st), note: `On ${pct(share)} of boards, which average ${place(avg)}` })}<span class="uname">${esc(champ(k).name)}</span></div>`;
      return `<div class="comp">
        <div class="tierbadge tier-${tierOf(c.avg)}">${tierOf(c.avg)}</div>
        <div>
          <div class="title">${c.trait ? traitHex(c.trait, "") : ""} ${esc(c.name)}
            ${c.reroll ? `<span class="tag">Reroll</span>` : ""}
            ${c.carries.map(k => `<span class="items-row">${unitIcon(k, {})}${(c.items[k] || []).map(i => itemIcon(i)).join("")}</span>`).join("")}
            <span class="sub">avg level ${c.level.toFixed(1)}</span></div>
          <div class="units">${c.core.map(u => box(u, "")).join("")}
            ${c.flex.map(u => box(u, "flex")).join("")}</div>
        </div>
        <div class="nums">
          <div><b style="color:${placeColor(c.avg)}">${place(c.avg)}</b><span>Avg</span></div>
          <div><b>${pct(c.top4)}</b><span>Top 4</span></div>
          <div><b>${pct(c.win)}</b><span>Win</span></div>
          <div><b>${int(c.n)}</b><span>Games</span></div>
        </div></div>`;
    }).join("")}`;
  $("#comp-sort").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    state.sort.comps = { key: b.dataset.s }; route();
  };
}

async function pageChampions(main) {
  const [s, det] = await Promise.all([getJSON(`data/stats_${comboId()}.json`), getJSON(`data/units_${comboId()}.json`)]);
  const costs = state.costFilter || new Set();
  const qtext = (state.champSearch || "").toLowerCase();
  const rows = (s.units || []).filter(u => champ(u.key).cost)   // summons and non-shop units have no cost
    .map(u => ({ ...u, name: champ(u.key).name, cost: champ(u.key).cost }))
    .filter(u => (!costs.size || costs.has(u.cost)) && (!qtext || u.name.toLowerCase().includes(qtext)));
  const topItems = k => ((det[k] || {}).items || []).filter(i => i.n >= 10).slice(0, 3);
  main.innerHTML = `
    <h1>Champions</h1>
    <p class="lede">Every unit fielded on a board, counted once per board. Play rate is the share of boards with the unit.</p>
    <div class="tools"><input type="search" id="csearch" placeholder="Search" value="${esc(state.champSearch || "")}">
      <div class="chips" id="costs">${[1, 2, 3, 4, 5].map(c => `<button class="chip ${costs.has(c) ? "on" : ""}" data-c="${c}">${c}-cost</button>`).join("")}</div></div>
    ${table("champions", [
      { key: "name", label: "Champion", left: true, fmt: r => `<span class="namecell">${unitIcon(r.key)}<a href="#/champions/${slug(r.name)}${filterQuery()}">${esc(r.name)}</a></span>` },
      { key: "cost", label: "Cost" },
      ...STAT_COLS,
      { key: "rate", label: "Play rate", fmt: r => pct(r.rate) },
      { key: "n", label: "Games", fmt: r => int(r.n) },
      { key: "three", label: "3★ rate", fmt: r => pct(r.stars[2]), sort: r => r.stars[2] },
      { key: "items", label: "Most built", nosort: true, left: true, fmt: r => `<span class="items-row">${topItems(r.key).map(i => itemIcon(i.key)).join("")}</span>` },
    ], rows, "avg")}`;
  const search = $("#csearch");
  search.oninput = () => { state.champSearch = search.value; route().then(() => { const el = $("#csearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }); };
  $("#costs").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const c = +b.dataset.c, set = new Set(costs);
    set.has(c) ? set.delete(c) : set.add(c);
    state.costFilter = set; route();
  };
}

async function pageChampion(main, champSlug) {
  const key = champKeyBySlug(champSlug);
  if (!key) { main.innerHTML = `<p class="empty">No champion called “${esc(champSlug)}”.</p>`; return; }
  const [s, det] = await Promise.all([getJSON(`data/stats_${comboId()}.json`), getJSON(`data/units_${comboId()}.json`)]);
  const c = champ(key), u = (s.units || []).find(x => x.key === key), d = det[key] || { items: [], builds: [], stars: [], traits: [], comps: [] };
  const comps = (s.comps || []).filter(x => d.comps.includes(x.id));
  main.innerHTML = `
    <a class="back" href="#/champions${filterQuery()}">← All champions</a>
    <div class="hero">${unitIcon(key, { size: "lg", link: false })}<div><h1>${esc(c.name)}</h1>
      <div class="meta">${c.cost ? `<span>${c.cost}-cost</span>` : ""}${c.traits.map(t => `<span>${esc(t)}</span>`).join("<span>·</span>")}</div></div></div>
    ${u ? `<div class="tiles">
      <div class="tile"><b style="color:${placeColor(u.avg)}">${place(u.avg)}</b><span>Avg place</span></div>
      <div class="tile"><b>${pct(u.top4)}</b><span>Top 4</span></div>
      <div class="tile"><b>${pct(u.win)}</b><span>Win</span></div>
      <div class="tile"><b>${pct(u.rate)}</b><span>Play rate</span></div>
      <div class="tile"><b>${int(u.n)}</b><span>Games</span></div></div>` : `<p class="empty">Not played with these filters.</p>`}
    <h2>Star level</h2>
    ${table("c-stars", [
      { key: "star", label: "Stars", fmt: r => "★".repeat(r.star) },
      { key: "rate", label: "Share", fmt: r => pct(r.rate) }, ...STAT_COLS, { key: "n", label: "Games", fmt: r => int(r.n) },
    ], d.stars, "star", 1)}
    <h2>Items</h2>
    ${table("c-items", [
      { key: "name", label: "Item", left: true, sort: r => item(r.key).name, fmt: r => `<span class="namecell">${itemIcon(r.key, "")}${esc(item(r.key).name)}</span>` },
      { key: "rate", label: "Frequency", fmt: r => pct(r.rate) }, ...STAT_COLS, { key: "n", label: "Games", fmt: r => int(r.n) },
    ], d.items, "n", -1)}
    <h2>Builds (3 items)</h2>
    ${table("c-builds", [
      { key: "items", label: "Build", left: true, nosort: true, fmt: r => `<span class="items-row">${r.items.map(k => itemIcon(k, "")).join("")}</span>` },
      { key: "rate", label: "Frequency", fmt: r => pct(r.rate) }, ...STAT_COLS, { key: "n", label: "Games", fmt: r => int(r.n) },
    ], d.builds, "n", -1)}
    <div class="grid2"><div>
      <h2>Played with traits</h2>
      ${table("c-traits", [
        { key: "name", label: "Trait", left: true, sort: r => trait(r.key).name, fmt: r => `<span class="namecell">${traitHex(r.key, r.style)}${esc(trait(r.key).name)} <span class="tiernum">${traitTierUnits(r.key, r.tier)}</span></span>` },
        { key: "rate", label: "Share", fmt: r => pct(r.rate) }, { key: "avg", label: "Avg place", fmt: r => placeCell(r.avg) },
      ], d.traits, "rate", -1)}</div><div>
      <h2>Comps it carries</h2>
      ${comps.length ? table("c-comps", [
        { key: "name", label: "Comp", left: true, nosort: true, fmt: r => `<span class="namecell">${r.trait ? traitHex(r.trait, "") : ""}${esc(r.name)}</span>` },
        { key: "avg", label: "Avg place", fmt: r => placeCell(r.avg) }, { key: "n", label: "Games", fmt: r => int(r.n) },
      ], comps, "avg", 1) : `<p class="empty">No comp with this carry has enough games.</p>`}</div></div>`;
}

async function pageItems(main) {
  const s = await getJSON(`data/stats_${comboId()}.json`);
  const kinds = ["Craftable", "Radiant", "Artifact", "Emblem", "Support", "Other"];
  const kindOf = r => kinds.includes(item(r.key).kind) ? item(r.key).kind : "Other";
  const kind = state.itemKind || "Craftable";
  const rows = (s.items || []).filter(r => kindOf(r) === kind).map(r => ({ ...r, name: item(r.key).name }));
  main.innerHTML = `
    <h1>Items</h1>
    <p class="lede">Every completed item held at the end of a game, counted per unit holding it. Thief's Gloves' two random items are left out. Frequency is items per board.</p>
    <div class="tools"><div class="chips" id="kinds">${kinds.map(k => `<button class="chip ${k === kind ? "on" : ""}" data-k="${k}">${k}</button>`).join("")}</div></div>
    ${table("items", [
      { key: "name", label: "Item", left: true, fmt: r => `<span class="namecell">${itemIcon(r.key, "")}${esc(r.name)}</span>` },
      ...STAT_COLS,
      { key: "rate", label: "Frequency", fmt: r => (r.rate ?? 0).toFixed(3) },
      { key: "n", label: "Games", fmt: r => int(r.n) },
      { key: "holders", label: "Most often on", nosort: true, left: true, fmt: r => `<span class="items-row">${r.holders.map(([k]) => unitIcon(k, { size: "sm" })).join("")}</span>` },
    ], rows, "avg")}`;
  $("#kinds").onclick = e => { const b = e.target.closest("button"); if (b) { state.itemKind = b.dataset.k; route(); } };
}

async function pageTraits(main) {
  const s = await getJSON(`data/stats_${comboId()}.json`);
  const rows = (s.traits || []).filter(r => (trait(r.key).tiers || []).length > 1 || r.style !== "unique")
    .map(r => ({ ...r, name: trait(r.key).name, units: traitTierUnits(r.key, r.tier) }));
  main.innerHTML = `
    <h1>Traits</h1>
    <p class="lede">Each active breakpoint at the end of a game. Play rate is the share of boards with that breakpoint active.</p>
    ${table("traits", [
      { key: "name", label: "Trait", left: true, sort: r => r.name + String(r.units).padStart(2, "0"), fmt: r => `<span class="namecell">${traitHex(r.key, r.style)}${esc(r.name)} <span class="tiernum">${r.units}</span></span>` },
      ...STAT_COLS,
      { key: "rate", label: "Play rate", fmt: r => pct(r.rate) },
      { key: "n", label: "Games", fmt: r => int(r.n) },
    ], rows, "avg")}`;
}

async function pageLeaderboard(main) {
  const ladder = await getJSON("data/ladder.json");
  const region = state.ladderRegion || "na1";
  const rows = (ladder[region] || []).map((r, i) => ({ ...r, rank: i + 1, games: (r.wins || 0) + (r.losses || 0) }));
  main.innerHTML = `
    <h1>Leaderboard</h1>
    <p class="lede">The ranked ladder as of our latest read, Master and above.</p>
    <div class="tools"><div class="chips" id="lregion">${["na1", "euw1", "kr"].map(r => `<button class="chip ${r === region ? "on" : ""}" data-r="${r}">${REGION_LABELS[r]}</button>`).join("")}</div></div>
    ${table("ladder", [
      { key: "rank", label: "#" },
      { key: "name", label: "Player", left: true, fmt: r => esc(r.name) },
      { key: "tier", label: "Tier", left: true, fmt: r => esc(r.tier[0] + r.tier.slice(1).toLowerCase()) },
      { key: "lp", label: "LP", fmt: r => int(r.lp) },
      { key: "games", label: "Games", fmt: r => int(r.games) },
    ], rows, "rank", 1)}`;
  $("#lregion").onclick = e => { const b = e.target.closest("button"); if (b) { state.ladderRegion = b.dataset.r; route(); } };
}

function pageAbout(main) {
  const m = state.meta;
  main.innerHTML = `<div class="about">
    <h1>About</h1>
    <p>tftStats collects ranked Teamfight Tactics games from Riot's official API and reports how champions, items, traits and comps place. Every number is an aggregate over many boards.</p>
    <h2>What's counted</h2>
    <ul>
      <li>Ranked games (Set 19) from the lobbies of Master, Grandmaster and Challenger players in NA, EUW and KR, collected since ${esc(m.from)}.</li>
      <li>Each player's final board: units, star levels, items and traits when they were eliminated (or won).</li>
      <li>The GM+ and Challenger filters keep boards of players on those ladders at our latest read; other lobby members count under Master+.</li>
      <li>Riot's match data doesn't say which patch a game was on, so we assign it from the game's date. Games from the hours when a patch was rolling out carry no patch, and appear only under "All patches".</li>
      <li>Augments aren't in Riot's match data, so there are no augment stats.</li>
    </ul>
    <h2>How comps are found</h2>
    <p>Boards are clustered by which champions are on them and which ones hold two or more damage items; units that show up everywhere count less. Star levels, player level and placement are left out and 5-costs count little: "the comp, but it hit" is not a separate comp, because its average would only look good in hindsight. Boards that resemble no comp are left out. The grouping is refreshed as new games and patches come in.</p>
    <h2>Reading the numbers</h2>
    <ul>
      <li><b>Avg place</b>: average final placement, 1 to 8 (lower is better). <b>Top 4</b> and <b>Win</b>: share of boards finishing top 4 or first.</li>
      <li>Rows with fewer than ${LOW_N} games are faded: their numbers move a lot from game to game.</li>
      <li>Final boards favour what's strong late: a unit that only appears at level 9 places well partly because its owner reached level 9.</li>
    </ul>
    <p class="num-dim">Data updated ${esc(m.updated)}.</p></div>`;
}

// ---------------------------------------------------------------- router
async function route() {
  const main = $("#main");
  const [path, qs] = location.hash.slice(1).split("?");
  readFilters(new URLSearchParams(qs || ""));
  const parts = (path || "/comps").split("/").filter(Boolean);
  const page = parts[0] || "comps";
  renderFilters(page);
  try {
    if (page === "champions" && parts[1]) await pageChampion(main, parts[1]);
    else if (page === "champions") await pageChampions(main);
    else if (page === "items") await pageItems(main);
    else if (page === "traits") await pageTraits(main);
    else if (page === "leaderboard") await pageLeaderboard(main);
    else if (page === "about") pageAbout(main);
    else await pageComps(main);
  } catch (err) {
    main.innerHTML = `<p class="empty">Couldn't load this page (${esc(err.message)}).</p>`;
  }
  tipEl().hidden = true;
}

async function boot() {
  state.meta = await getJSON("data/meta.json");
  const newest = state.meta.patches[0];
  const c = state.meta.combos.find(x => x.id === `${newest}_master_all`);
  state.filters.patch = c && c.boards >= MIN_DEFAULT_PATCH_BOARDS ? newest : "all";
  $("#updated").textContent = `Data from ${state.meta.from} to ${state.meta.to} · updated ${state.meta.updated}`;
  window.addEventListener("hashchange", route);
  route();
}
boot().catch(err => { $("#main").innerHTML = `<p class="empty">Couldn't load the data (${esc(err.message)}).</p>`; });
