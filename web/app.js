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
function render() {
  if (!data) return;
  const groups = data.Groups || [];
  if (!groups.length) $("comparison").hidden = true;
  if (!groups.some((g) => g.ID === selected) && selected !== "all")
    selected = groups[0]?.ID || "all";
  const items = groups.map((g) => [g.ID, key(g)]);
  options(
    $("scope"),
    [["all", "All sessions (" + groups.length + ")"], ...items],
    selected,
  );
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
  $("rename").disabled = selected === "all";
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
          ...vals(c, chosen[0]).map(fmt),
        ],
        ["Baseline · " + esc(sessionLabel(other)), ...vals(b, other).map(fmt)],
        ["Difference", ...diff.map((n) => (n > 0 ? "+" : "") + fmt(n))],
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
  const metrics = [
    [
      "Uncached input",
      fmt(c.Input - c.Cached),
      fmt(total(c)) + " total processed",
    ],
    [
      "Cached input",
      fmt(c.Cached),
      c.Input
        ? ((100 * c.Cached) / c.Input).toFixed(1) + "% of input cached"
        : "No input recorded",
    ],
    ["Output tokens", fmt(c.Output), fmt(last.Output) + " output / min"],
    ["Tokens / min", fmt(total(last)), "Last 60 seconds"],
    [
      "Active agents",
      active,
      (chosen.length === 1 ? "Peak " + chosen[0].Peak + " · " : "") +
        agents.length +
        " tracked",
    ],
  ];
  $("metrics").innerHTML = metrics
    .map(
      ([k, v, s]) =>
        '<div class="metric">' +
        k +
        "<strong>" +
        v +
        "</strong>" +
        s +
        "</div>",
    )
    .join("");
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
          (expired ? "Expired" : w.Used + "% used") +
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
  const cells = (a) =>
    [a.Input - a.Cached, a.Cached, a.Output, total(a)].map(fmt);
  const columns = ["Uncached input", "Cached input", "Output tokens", "Total"];
  $("count").textContent = agents.length;
  $("agents").innerHTML = table(
    ["Agent", "Latest model", ...columns, "Status"],
    agents.map((a) => [
      esc(a.Name) +
        (selected === "all"
          ? "<small>" +
            esc(sessionLabel(a.group)) +
            " · " +
            esc(a.group.ID.slice(-6)) +
            "</small>"
          : ""),
      model(a.Model),
      ...cells(a),
      '<span class="status ' + esc(a.Status) + '">' + esc(a.Status) + "</span>",
    ]),
  );
  $("models").innerHTML = models.size
    ? table(
        ["Model", ...columns, "Share"],
        [...models]
          .sort((a, b) => total(b[1]) - total(a[1]))
          .map(([m, v]) => [
            model(m),
            ...cells(v),
            ((100 * total(v)) / total(c)).toFixed(1) + "%",
          ]),
      )
    : '<p class="muted">No tokens reported yet.</p>';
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
