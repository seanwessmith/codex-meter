"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const clock = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const stamp = (t) =>
  new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }) +
  " " +
  clock(t);
const model = (s) =>
  esc(
    (s || "Unknown").replace(
      /^gpt-(\d[.\d]*)-(astra|luna|sol|terra)$/i,
      (_, v, m) => m[0].toUpperCase() + m.slice(1) + " " + v,
    ),
  );
const zero = () => ({ Input: 0, Cached: 0, Output: 0 });
function add(a, b) {
  for (const k of ["Input", "Cached", "Output"]) a[k] += b[k];
  return a;
}
const total = (a) => a.Input + a.Output;
// Short-context rates per million tokens: uncached input, cached input, output.
const rates = new Map([
  ["gpt-6.3-astra", [8, 0.4, 40]],
  ["gpt-6.2-sol", [2, 0.1, 10]],
  ["gpt-6.1-terra", [1, 0.05, 5]],
  ["gpt-6-luna", [0.1, 0.01, 0.5]],
]);
function weight(models) {
  let cost = 0, missing = false;
  for (const [name, v] of Object.entries(models || {})) {
    const rate = rates.get(name);
    if (!rate) {
      missing = true;
      continue;
    }
    cost += (v.Input - v.Cached) * rate[0] + v.Cached * rate[1] + v.Output * rate[2];
  }
  return { cost, missing };
}
const sum = (list) => list.reduce(add, zero());
const key = (g) =>
  sessionLabel(g) + " · " + stamp(g.Start) + " · " + g.ID.slice(-6);
const table = (headers, rows) =>
  "<table><thead><tr>" +
  headers.map((h) => "<th>" + h + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map(
      (row) =>
        "<tr>" + row.map((cell) => "<td>" + cell + "</td>").join("") + "</tr>",
    )
    .join("") +
  "</tbody></table>";
let data,
  minutes = 15,
  selected = location.hash.slice(1),
  agents = [],
  bins = [],
  start,
  step;
function options(el, list, value) {
  const markup = list
    .map(
      ([id, label]) =>
        '<option value="' + esc(id) + '">' + esc(label) + "</option>",
    )
    .join("");
  if (el.innerHTML !== markup) el.innerHTML = markup;
  el.value = value;
}
const updateScope = createSwitcher($("scope"), $("scopeTrigger"), true);
const updateComparison = createSwitcher($("other"), $("compareTrigger"), false);
let previousValues = new Map();
function render() {
  if (!data) return;
  const groups = data.Groups || [];
  if (!groups.length) $("comparison").hidden = true;
  if (!groups.some((g) => g.ID === selected) && selected !== "all")
    selected = groups[0]?.ID || "all";
  // Compare displayed values by identity, even when rows change rank.
  const values = new Map();
  const renderedAt = performance.now();
  function reading(key, value) {
    const id = JSON.stringify([selected, key]);
    const text = String(value);
    const number = Number(text.replaceAll(",", "").replace(/%$/, ""));
    const previous = previousValues.get(id);
    const gain = number - previous?.number;
    const entry = gain === 0 ? previous : { number, gain, until: renderedAt + 1000 };
    values.set(id, entry);
    if (!(entry.gain > 0) || entry.until <= renderedAt) return esc(text);

    const percent = text.endsWith("%");
    const amount = fmt(entry.gain) + (percent ? " pp" : "");
    const label = "Up " + fmt(entry.gain) + (percent ? " percentage points" : "") +
      " since the previous reading";
    return '<span class="reading">' + esc(text) + '<span class="gain" data-until="' + entry.until +
      '" title="' + label + '">↑ ' + amount + "</span></span>";
  }
  const items = groups.map((g) => [g.ID, key(g)]);
  options(
    $("scope"),
    [["all", "All sessions (" + groups.length + ")"], ...items],
    selected,
  );
  $("scopeTrigger").disabled = !groups.length;
  updateScope(groups, selected);
  const chosen = groups.filter((g) => selected === "all" || g.ID === selected);
  agents = chosen.flatMap((g) => g.Agents.map((a) => ({ ...a, group: g })));
  const c = sum(agents),
    active = agents.filter((a) =>
      ["Working", "Orchestrating"].includes(a.Status),
    ).length;
  $("notice").textContent = !groups.length
    ? "No session logs found. Waiting for Codex activity."
    : data.Errors
      ? data.Errors +
        " read or parsing errors in the latest scan. Totals may be incomplete."
      : "";
  const current = chosen[0];
  const activity = document.createElement("span");
  activity.className = active ? "agent-active" : "agent-count";
  activity.textContent = active + " active agent" + (active === 1 ? "" : "s");
  $("sessionMeta").replaceChildren(activity, ...[
    current && "Updated " + sessionAge(current.Updated),
    selected === "all" && groups.length + " sessions",
  ].filter(Boolean).map((part) => " · " + part));
  $("sessionMeta").classList.toggle("live", active > 0);
  document.title = (selected === "all" ? "All sessions" : sessionLabel(current)) + " · Codex Meter";
  $("rename").hidden = $("rename").disabled = selected === "all";
  $("export").disabled = !agents.length;
  $("compare").disabled = groups.length < 2;
  if (groups.length < 2) $("comparison").hidden = true;
  $("compare").textContent = $("comparison").hidden
    ? "Compare sessions"
    : "Close comparison";
  if (!$("comparison").hidden) {
    const choices = items.filter(([id]) => id !== selected);
    const id = choices.some(([id]) => id === $("other").value)
      ? $("other").value
      : choices[0][0];
    options($("other"), choices, id);
    updateComparison(groups.filter((g) => g.ID !== selected), id);
    const other = groups.find((g) => g.ID === id),
      b = sum(other.Agents);
    const vals = (x, g) => [
      x.Input - x.Cached,
      x.Cached,
      x.Output,
      total(x),
      g.Peak,
    ];
    const diff = vals(c, chosen[0]).map((v, i) => v - vals(b, other)[i]);
    const compareValue = (row) => (n, i) =>
      reading(["compare", id, row, i], (row === "delta" && n > 0 ? "+" : "") + fmt(n));
    $("diff").innerHTML = table(
      [
        "Session",
        "Uncached input",
        "Cached input",
        "Output tokens",
        "Total",
        "Peak agents",
      ],
      [
        [
          "Selected · " + esc(sessionLabel(chosen[0])),
          ...vals(c, chosen[0]).map(compareValue("selected")),
        ],
        ["Baseline · " + esc(sessionLabel(other)), ...vals(b, other).map(compareValue("baseline"))],
        ["Difference", ...diff.map(compareValue("delta"))],
      ],
    );
  }
  const now = Date.parse(data.Now) / 1000;
  const recent = {};
  for (const a of agents)
    for (const [k, v] of Object.entries(data.Recent[a.ID] || {}))
      add((recent[k] ??= zero()), v);
  const end = Math.floor(now / 10) + 1;
  const last = sum(agents.map((a) => a.Minute));
  const parts = [
    ["New input", c.Input - c.Cached, "blue"],
    ["Cached input", c.Cached, "cache"],
    ["Output", c.Output, "output"],
  ];
  const cacheRate = c.Input ? ((100 * c.Cached) / c.Input).toFixed(1) + "% of input reused" : "";
  step = minutes === 5 ? 1 : minutes === 15 ? 2 : 6;
  start = end - minutes * 6;
  bins = Array.from({ length: (minutes * 6) / step }, zero);
  for (const [k, v] of Object.entries(recent))
    if (k >= start && k < end) add(bins[Math.floor((k - start) / step)], v);
  chart();
  const l = data.Limits;
  $("limits").innerHTML =
    [l.Primary, l.Secondary]
      .map((w, i) => {
        if (!w) return "";
        const m = w.Minutes;
        const label = !m
          ? i
            ? "Secondary"
            : "Primary"
          : m % 1440 === 0
            ? m / 1440 + " day"
            : m % 60 === 0
              ? m / 60 + " hour"
              : m + " minute";
        const expired = w.Reset > 0 && w.Reset <= now;
        return (
          '<div class="window"><div class="row">' +
          label +
          " window <b>" +
          (expired ? "Expired" : reading(["limit", i, m], w.Used + "%") + " used") +
          '</b></div><div class="track"><div style="width:' +
          (expired ? 0 : Math.min(w.Used, 100)) +
          '%"></div></div><small>' +
          (expired
            ? "Waiting for next reading"
            : w.Reset
              ? "Resets " + stamp(w.Reset * 1000)
              : "Reset unknown") +
          "</small></div>"
        );
      })
      .join("") +
    (!l.Primary && !l.Secondary
      ? '<p class="muted">No allowance data reported.</p>'
      : "<small>Account-wide · updated " + stamp(l.At) + "</small>");
  const models = new Map();
  for (const a of agents)
    for (const [m, v] of Object.entries(a.Models))
      models.set(m, add(models.get(m) || zero(), v));
  const cells = (a, key) =>
    [a.Input - a.Cached, a.Cached, a.Output, total(a)].map((n, i) =>
      reading([key, i], fmt(n)),
    );
  const columns = ["Uncached input", "Cached input", "Output tokens", "Total"];
  const selectedCost = weight(Object.fromEntries(models));
  const window5h = [l.Primary, l.Secondary].find(
    (w) => w?.Minutes === 300 && w.Reset > now,
  );
  const windowCosts = new Map();
  let windowTotal = 0, incomplete = !!data.Errors;
  for (const g of groups) {
    for (const a of g.Agents) {
      if (!a.FiveHourModels) continue;
      const { cost, missing } = weight(a.FiveHourModels);
      windowCosts.set(a.ID, cost);
      windowTotal += cost;
      incomplete ||= missing;
    }
  }
  const canEstimate = window5h && windowTotal > 0 && !incomplete;
  function estimate(key, cost, denominator, scale) {
    if (!denominator || cost == null) return "—";
    const pct = scale * cost / denominator;
    if (pct > 0 && pct < 0.01) return "&lt;0.01%";
    return reading(key, pct.toFixed(2) + "%");
  }
  const sessionCost = agents.reduce((sum, a) => sum + (windowCosts.get(a.ID) || 0), 0);
  const percent = canEstimate ? window5h.Used * sessionCost / windowTotal : null;
  const quota = percent == null ? "—" : percent > 0 && percent < 0.01
    ? "&lt;0.01%" : percent.toFixed(2) + "%";
  $("metrics").innerHTML = `
    <div class="quota-summary">
      <h2>Estimated 5h allowance used</h2>
      <strong>${quota}</strong>
      <span>${selected === "all" ? "All sessions" : "This session"} · ${window5h ? "Resets " + clock(window5h.Reset * 1000) : "Waiting for a new window"}</span>
    </div>
    <div class="token-summary">
      <div class="row"><h2>Total tokens</h2><span>${cacheRate}</span></div>
      <strong>${fmt(total(c))}</strong>
      <div class="token-bar" aria-hidden="true">${parts.map(([, n, color]) =>
        `<span style="flex:${n};background:var(--${color})"></span>`).join("")}</div>
      <div class="token-parts">${parts.map(([label, n, color]) =>
        `<span><i style="background:var(--${color})"></i>${label} <b>${fmt(n)}</b></span>`).join("")}</div>
    </div>
    <div class="activity-summary">
      <span><b>${fmt(total(last))}</b> tokens in the last 60s · ${fmt(last.Output)} output</span>
      <span><b>${active} of ${agents.length}</b> agents active${chosen.length === 1 ? " · Peak " + chosen[0].Peak : ""}</span>
    </div>`;
  $("usageNote").textContent =
    "Est. usage is each agent’s share of selected work, weighted by model and token price. " +
    (selectedCost.missing ? "Unpriced models are excluded. " : "") +
    (canEstimate
      ? "Est. 5h allocates the reported " + window5h.Used + "% used across local sessions through " +
        stamp(l.At) + ". Activity elsewhere can inflate estimates."
      : "Est. 5h needs a current allowance reading and complete local pricing data.");
  $("count").innerHTML = reading("count", agents.length);
  $("agents").innerHTML = table(
    ["Agent", "Latest model", ...columns, "Est. usage", "Est. 5h", "Status"],
    agents.map((a) => [
      esc(a.Name) +
        (selected === "all"
          ? "<small>" +
            esc(sessionLabel(a.group)) +
            "</small>"
          : ""),
      model(a.Model),
      ...cells(a, ["agent", a.ID]),
      estimate(["usage", a.ID], weight(a.Models).cost || null, selectedCost.cost, 100),
      canEstimate
        ? estimate(["5h", window5h.Reset, a.ID], windowCosts.get(a.ID) || 0, windowTotal, window5h.Used)
        : "—",
      '<span class="status ' + esc(a.Status) + '">' + esc(a.Status) + "</span>",
    ]),
  );
  $("models").innerHTML = models.size
    ? table(
        ["Model", ...columns, "Token share"],
        [...models]
          .sort((a, b) => total(b[1]) - total(a[1]))
          .map(([m, v]) => [
            model(m),
            ...cells(v, ["model", m]),
            total(c) ? reading(["share", m], (100 * total(v) / total(c)).toFixed(1) + "%") : "—",
          ]),
      )
    : '<p class="muted">No tokens reported yet.</p>';
  previousValues = values;
  for (const badge of document.querySelectorAll(".gain")) {
    const remaining = Math.max(0, Number(badge.dataset.until) - performance.now());
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      badge.animate([{ opacity: 1 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }], remaining);
    setTimeout(() => badge.remove(), remaining);
  }
}
function chart() {
  const W = $("chart").clientWidth,
    H = 128,
    L = 48,
    w = W - L - 5,
    x = w / bins.length;
  const peak = Math.max(0, ...bins.map(total)),
    scale = Math.pow(10, Math.floor(Math.log10(peak || 1)));
  const max = Math.max(2, Math.ceil(peak / scale) * scale);
  const short = (n) =>
    Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);
  let svg =
    '<svg role="img" aria-label="Token counts per ' +
    step * 10 +
    ' seconds" font-size="11" fill="#69768b">';
  for (let i = 0; i <= 4; i++) {
    const y = 7 + (i * H) / 4;
    svg +=
      '<path stroke="#e8edf5" d="M' +
      L +
      " " +
      y +
      "h" +
      w +
      '"/><text x="0" y="' +
      (y + 4) +
      '">' +
      short((max * (4 - i)) / 4) +
      "</text>";
  }
  bins.forEach((b, i) => {
    let y = H + 7;
    [b.Input - b.Cached, b.Cached, b.Output].forEach((n, j) => {
      if (n <= 0) return;
      const h = (n * H) / max;
      y -= h;
      svg +=
        '<rect x="' +
        (L + i * x + 1) +
        '" y="' +
        y +
        '" width="' +
        Math.max(1, x * 0.79) +
        '" height="' +
        Math.max(1, h) +
        '" fill="' +
        ["#2856e6", "#a7c5ff", "#008677"][j] +
        '"/>';
    });
  });
  const ticks = W > 500 ? 5 : 2;
  for (let i = 0; i <= ticks; i++)
    svg +=
      '<text x="' +
      (L + (w * i) / ticks) +
      '" y="156" text-anchor="' +
      (!i ? "start" : i === ticks ? "end" : "middle") +
      '">' +
      (i === ticks
        ? "Now"
        : clock((start + (bins.length * step * i) / ticks) * 10000)) +
      "</text>";
  if (!peak)
    svg +=
      '<text x="' +
      (L + w / 2) +
      '" y="62" text-anchor="middle">No activity in this window</text>';
  $("chart").innerHTML = svg + "</svg>";
}
$("chart").onpointermove = (e) => {
  const rect = $("chart").getBoundingClientRect(),
    i = Math.floor(
      ((e.clientX - rect.left - 48) / (rect.width - 53)) * bins.length,
    ),
    v = bins[i],
    t = $("tip");
  t.hidden = !v;
  if (!v) return;
  t.innerHTML =
    new Date((start + i * step) * 10000).toLocaleTimeString() +
    " · " +
    step * 10 +
    "s<br>Uncached " +
    fmt(v.Input - v.Cached) +
    "<br>Cached " +
    fmt(v.Cached) +
    "<br>Output " +
    fmt(v.Output);
  t.style.left =
    Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 12) + "px";
  t.style.top = Math.max(0, e.clientY - t.offsetHeight - 6) + "px";
};
$("chart").onpointerleave = () => ($("tip").hidden = true);
window.onresize = () => {
  if (data) chart();
};
$("ranges").onclick = (e) => {
  if (!e.target.dataset.range) return;
  minutes = +e.target.dataset.range;
  for (const b of $("ranges").children)
    b.setAttribute("aria-pressed", +b.dataset.range === minutes);
  render();
};
function select(id) {
  selected = id;
  history.replaceState(null, "", "#" + id);
  render();
}
$("scope").onchange = (e) => {
  if (e.target.value === "all") $("comparison").hidden = true;
  select(e.target.value);
};
$("rename").onclick = () => {
  const group = data?.Groups?.find((g) => g.ID === selected);
  if (group && editSessionLabel(group)) render();
};
$("other").onchange = render;
$("compare").onclick = () => {
  $("comparison").hidden = !$("comparison").hidden;
  select(selected === "all" ? data.Groups[0].ID : selected);
};
$("export").onclick = () => {
  const rows = [
    [
      "session",
      "agent_id",
      "agent",
      "model",
      "input",
      "cached_input",
      "output",
      "status",
      "uncached_input",
    ],
  ];
  for (const a of agents)
    for (const [m, v] of Object.entries(
      Object.keys(a.Models).length ? a.Models : { [a.Model]: zero() },
    ))
      rows.push([
        a.group.ID,
        a.ID,
        a.Name,
        m,
        v.Input,
        v.Cached,
        v.Output,
        a.Status,
        v.Input - v.Cached,
      ]);
  const csv = rows
    .map((r) =>
      r
        .map(
          (v) =>
            '"' +
            String(v)
              .replace(/^[\s=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "codex-" + selected + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
async function poll() {
  try {
    const res = await fetch("/api/snapshot");
    if (!res.ok)
      throw Error(res.status === 503 ? "Indexing sessions…" : "Offline");
    data = await res.json();
    render();
    $("sync").textContent = "Live · " + new Date(data.Now).toLocaleTimeString();
    $("sync").className = "live";
  } catch (e) {
    $("sync").className = "";
    $("sync").textContent = e.message.startsWith("Indexing")
      ? e.message
      : "Disconnected · retrying";
    if (data) console.error(e);
  }
  setTimeout(poll, 2000);
}
poll();
