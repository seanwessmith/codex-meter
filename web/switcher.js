// Session picker shared by the main scope and comparison controls.
function sessionAge(timestamp) {
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time)) return "Unknown time";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return seconds + "s ago";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  if (seconds < 604800) return Math.floor(seconds / 86400) + "d ago";
  return new Date(time).toLocaleDateString([], { month: "short", day: "numeric" });
}

const compactTokens = new Intl.NumberFormat("en-US", {
  notation: "compact", maximumFractionDigits: 1,
});

function createSwitcher(select, trigger, isMain) {
  const storageKey = "codex-meter:session-favorites";
  let favorites = new Set();
  let groups = [], selected = "all", open = false, order = [], highlighted = 0;
  const sections = ["Active", "Favorites", "Recent", "Yesterday", "Older"];
  const popup = document.createElement("div");
  popup.className = "session-popup";
  popup.hidden = true;
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", isMain ? "Choose session" : "Choose comparison session");
  const search = document.createElement("input");
  search.className = "session-search";
  search.type = "search";
  search.placeholder = "Search sessions…";
  search.autocomplete = "off";
  search.setAttribute("aria-label", "Search sessions");
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-autocomplete", "list");
  search.setAttribute("aria-expanded", "false");
  const list = document.createElement("div");
  list.className = "session-list";
  list.id = select.id + "-session-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Sessions");
  search.setAttribute("aria-controls", list.id);
  const footer = document.createElement("div");
  footer.className = "session-footer";
  popup.append(search, list);
  if (isMain) popup.append(footer);
  trigger.parentElement.append(popup);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  select.hidden = true;

  function activeCount(g) {
    return (g.Agents || []).filter((a) => ["Working", "Orchestrating"].includes(a.Status)).length;
  }
  function section(g) {
    if (activeCount(g)) return "Active";
    if (favorites.has(g.ID)) return "Favorites";
    const date = new Date(g.Updated);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date >= today) return "Recent";
    if (date >= yesterday) return "Yesterday";
    return "Older";
  }
  function sortedEntries() {
    return groups.map((g) => ({ id: g.ID, section: section(g), time: new Date(g.Updated).getTime() || 0 }))
      .sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section) ||
        b.time - a.time || a.id.localeCompare(b.id));
  }
  function matches(g, query) {
    if (!query) return true;
    const normalize = (s) => String(s || "").toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    const fields = [sessionLabel(g), g.Project, g.ID].map(normalize);
    return query.split(/\s+/).every((word) => fields.some((field) => {
      let i = 0;
      for (const char of field) if (char === word[i]) i++;
      return i === word.length;
    }));
  }
  function close(restore = false) {
    if (!open) return;
    open = false;
    popup.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    search.setAttribute("aria-expanded", "false");
    search.removeAttribute("aria-activedescendant");
    if (restore) trigger.focus();
  }
  function choose(id) {
    if (id !== selected) {
      select.value = id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close(true);
  }
  function pin(id) {
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    try { localStorage.setItem(storageKey, JSON.stringify([...favorites])); } catch (_) {}
    order = sortedEntries();
    draw(id);
  }
  let visible = [];
  function element(tag, className, value) {
    const node = document.createElement(tag);
    node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }
  function draw(focusPin) {
    const scroll = list.scrollTop;
    const focused = document.activeElement;
    if (!focusPin && focused?.classList.contains("session-pin") && popup.contains(focused))
      focusPin = focused.dataset.id;
    const query = search.value.trim().toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    const byID = new Map(groups.map((g) => [g.ID, g]));
    const entries = order.filter((e) => byID.has(e.id) && matches(byID.get(e.id), query));
    visible = entries.map((e) => e.id);
    if (isMain && matchesAll(query)) visible.push("all");
    highlighted = Math.max(0, Math.min(highlighted, visible.length - 1));
    list.replaceChildren();
    footer.replaceChildren();
    let currentSection = "";
    let pinTarget;
    function makeRow(id, g, index) {
      const row = element("div", "session-row");
      row.classList.toggle("is-highlighted", index === highlighted);
      row.classList.toggle("is-selected", id === selected);
      row.classList.toggle("is-active", !!g && activeCount(g) > 0);
      const option = element("button", "session-option");
      option.type = "button";
      option.id = select.id + "-session-option-" + index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(id === selected));
      const title = element("span", "session-title-row");
      const tokens = total(sum(g ? g.Agents : groups.flatMap((group) => group.Agents)));
      const amount = element("span", "session-tokens", compactTokens.format(tokens).replace("K", "k"));
      amount.title = fmt(tokens) + " tokens";
      amount.setAttribute("aria-label", amount.title);
      title.append(element("span", "session-name", g ? sessionLabel(g) : "All sessions"), amount);
      option.append(title);
      if (g) {
        const count = (g.Agents || []).length;
        const active = activeCount(g);
        option.append(element("span", "agent-count", count + (count === 1 ? " agent" : " agents")));
        if (active) option.append(element("span", "agent-active", active + " active"));
        option.append(element("span", "session-time", sessionAge(g.Updated)));
      } else {
        option.append(element("span", "session-meta", groups.length + " sessions"));
      }
      option.addEventListener("click", () => choose(id));
      option.addEventListener("pointermove", () => highlight(index));
      row.append(option);
      if (g) {
        const button = element("button", "session-pin", favorites.has(id) ? "★" : "☆");
        button.type = "button";
        button.dataset.id = id;
        button.setAttribute("aria-label", (favorites.has(id) ? "Remove favorite " : "Favorite ") + sessionLabel(g));
        button.setAttribute("aria-pressed", String(favorites.has(id)));
        button.title = favorites.has(id) ? "Remove favorite" : "Favorite session";
        button.addEventListener("click", () => pin(id));
        row.append(button);
        if (focusPin === id) pinTarget = button;
      }
      return row;
    }
    entries.forEach((e, index) => {
      if (e.section !== currentSection) {
        currentSection = e.section;
        list.append(element("div", "session-section", currentSection));
      }
      list.append(makeRow(e.id, byID.get(e.id), index));
    });
    if (!entries.length) list.append(element("div", "session-empty", "No matching sessions"));
    if (isMain && matchesAll(query)) footer.append(makeRow("all", null, entries.length));
    footer.hidden = !isMain || !matchesAll(query);
    list.scrollTop = scroll;
    if (pinTarget) pinTarget.focus({ preventScroll: true });
    syncHighlight();
  }
  function matchesAll(query) {
    return !query || "all sessions".includes(query);
  }
  function syncHighlight() {
    const rows = popup.querySelectorAll(".session-row");
    rows.forEach((row, index) => row.classList.toggle("is-highlighted", index === highlighted));
    const option = rows[highlighted]?.querySelector(".session-option");
    if (option) search.setAttribute("aria-activedescendant", option.id);
    else search.removeAttribute("aria-activedescendant");
  }
  function highlight(index, scroll = false) {
    if (index < 0 || index >= visible.length || index === highlighted) return;
    highlighted = index;
    syncHighlight();
    if (scroll) popup.querySelectorAll(".session-row")[index]?.scrollIntoView({ block: "nearest" });
  }
  function show() {
    if (open) { close(true); return; }
    // Only one picker can be open at a time.
    document.dispatchEvent(new CustomEvent("session-switcher-open", { detail: popup }));
    // Both pickers share favorites, including changes made in the other picker.
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(saved)) favorites = new Set(saved.filter((id) => typeof id === "string"));
    } catch (_) {}
    open = true;
    order = sortedEntries();
    search.value = "";
    highlighted = 0;
    popup.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    search.setAttribute("aria-expanded", "true");
    list.scrollTop = 0;
    draw();
    search.focus();
  }
  trigger.addEventListener("click", show);
  search.addEventListener("input", () => { highlighted = 0; list.scrollTop = 0; draw(); });
  popup.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.target === search && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      highlight(Math.max(0, Math.min(visible.length - 1, highlighted + (event.key === "ArrowDown" ? 1 : -1))), true);
    } else if (event.target === search && event.key === "Enter" && visible[highlighted]) {
      event.preventDefault();
      choose(visible[highlighted]);
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (open && !popup.contains(event.target) && !trigger.contains(event.target)) close();
  });
  document.addEventListener("focusin", (event) => {
    if (open && !popup.contains(event.target) && !trigger.contains(event.target)) close();
  });
  document.addEventListener("session-switcher-open", (event) => {
    if (event.detail !== popup) close();
  });
  if (isMain) document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (open) search.focus();
      else show();
    }
  });
  return function update(nextGroups, selectedID) {
    groups = nextGroups || [];
    selected = selectedID;
    const group = groups.find((g) => g.ID === selected);
    trigger.textContent = group ? sessionLabel(group) : isMain ? "All sessions" : "Choose session";
    trigger.title = isMain ? "Switch session (⌘K)" : "Choose comparison session";
    if (!open) return;
    // Keep focus and click targets stable during polling. Refresh on reopen.
    const available = new Set(groups.map((g) => g.ID));
    if (order.some((entry) => !available.has(entry.id))) {
      order = order.filter((entry) => available.has(entry.id));
      draw();
    }
  };
}
