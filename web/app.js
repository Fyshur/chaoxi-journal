"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const esc = (value = "") =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const icon = (name) => `<i class="ic i-${name}" aria-hidden="true"></i>`;
const categories = product.categories;
const names = { timeline: "时光轴", album: "相册", favorites: "珍藏", dates: "日子" };
const days = ["日", "一", "二", "三", "四", "五", "六"];
function sampleDate(daysAgo, previousYear = false) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  if (previousYear) {
    const month = d.getMonth(),
      day = d.getDate();
    let year = d.getFullYear() - 1;
    while (new Date(year, month, day).getMonth() !== month) year--;
    d.setFullYear(year);
  }
  return stamp(d).slice(0, 10);
}
const sample = product.family
  ? [
      {
        id: "f1",
        at: sampleDate(1) + "T16:20",
        title: "外婆的饺子课",
        body: "外婆先把面皮的两头轻轻一捏，小禾跟着做了一个歪歪的小月亮。下锅前，她把自己的那只认了又认。",
        place: "外婆家",
        category: "团聚",
        favorite: true,
        people: ["外婆", "妈妈", "小禾"],
        photos: [{ id: "family-table", name: "一起包饺子.jpg" }],
      },
      {
        id: "f2",
        at: sampleDate(8) + "T08:30",
        title: "给阳台的花量身高",
        body: "小禾拿来尺子，比了比花茎和自己的手掌。外婆在纸上替她写下了今天的日期。",
        place: "阳台",
        category: "成长",
        favorite: false,
        people: ["外婆", "小禾"],
        photos: [{ id: "flowers", name: "窗边的花.jpg" }],
      },
      {
        id: "f3",
        at: sampleDate(16) + "T09:15",
        title: "爸爸买回来的早餐",
        body: "面包出炉时还有一点烫。我们把最大的一只掰成三份，一边吃一边商量周末去哪里。",
        place: "家里",
        category: "日常",
        favorite: false,
        people: ["爸爸", "妈妈", "小禾"],
        photos: [{ id: "brunch", name: "周末早餐.jpg" }],
      },
      {
        id: "f4",
        at: sampleDate(0, true) + "T18:10",
        title: "给外婆留的那个位置",
        body: "去年这一天，我们第一次把小餐桌拼到大桌边，一家人终于能围坐在一起。",
        place: "餐厅",
        category: "团聚",
        favorite: false,
        people: ["外婆", "爸爸", "妈妈", "小禾"],
        photos: [],
      },
    ]
  : [
      {
        id: "s1",
        at: "2026-10-18T17:42",
        title: "一起走到海风停下",
        body: "把鞋子拎在手里，沿着潮水的边缘慢慢走。回头的时候，刚才的脚印已经被海浪带走了。",
        category: "旅行",
        place: "海边步道",
        favorite: true,
        photos: [{ id: "shore", name: "海边散步.jpg" }],
      },
      {
        id: "s2",
        at: "2026-10-11T10:25",
        title: "周日的第二杯咖啡",
        body: "本来只打算坐十分钟。等可颂吃完，窗边的光已经从你的椅背挪到了桌角。",
        category: "约会",
        place: "街角咖啡馆",
        favorite: false,
        photos: [{ id: "brunch", name: "周日的早餐.jpg" }],
      },
      {
        id: "s3",
        at: "2026-10-06T08:15",
        title: "给餐桌添了一束花",
        body: "你说这个空瓶子先别扔。今天它有了新用处，连早餐都跟着亮了起来。",
        category: "日常",
        place: "家里",
        favorite: false,
        photos: [{ id: "flowers", name: "餐桌上的花.jpg" }],
      },
      {
        id: "s4",
        at: "2026-09-27T20:36",
        title: "绕一点远路回家",
        body: "晚饭后多走了一站路。交换了最近单曲循环的歌，刚好听到家门口。",
        category: "日常",
        place: "回家的路上",
        favorite: false,
        photos: [],
      },
    ];
const model = {
  entries: [],
  specialDays: [],
  settings: { name: product.defaultName, since: "" },
  version: -1,
  host: false,
};
const ui = {
  tab: "timeline",
  demo: false,
  person: "",
  memoryDate: "",
  category: "全部",
  search: "",
  period: "",
  reverse: false,
  limit: 18,
  month: "",
  ready: false,
  closed: false,
};
const modal = $("#modal");
let dialogType = "",
  editor = null,
  viewer = null,
  shareTimer = 0,
  toastTimer = 0,
  lastFocus = null;
let networkPending = false;

function pref(key, fallback = "") {
  try {
    return localStorage.getItem(product.pref + key) ?? fallback;
  } catch {
    return fallback;
  }
}
function remember(key, value) {
  try {
    localStorage.setItem(product.pref + key, value);
  } catch {
    /* Private browsing still works. */
  }
}
function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function dayDate(value) {
  return new Date(value.slice(0, 10) + "T12:00:00");
}
function monthLabel(month) {
  return `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5, 7))} 月`;
}
function humanDate(at) {
  return `${monthLabel(at.slice(0, 7))} ${Number(at.slice(8, 10))} 日 · 周${days[dayDate(at).getDay()]}`;
}
function uuid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
function entries() {
  return ui.demo ? sample : model.entries;
}
function byId(id) {
  return entries().find((e) => e.id === id);
}
function locatePhoto(id) {
  for (const e of entries()) {
    const p = e.photos.find((photo) => photo.id === id);
    if (p) return { e, p };
  }
  return null;
}
function photoUrl(p, size = "thumb") {
  return [product.cover, "brunch", "flowers", "shore"].includes(p.id)
    ? `/assets/${p.id}.jpg`
    : `/photo/${p.id}/${size}`;
}
function categoryTag(name) {
  return `<span class="category cat${categories.indexOf(name)}">${esc(name)}</span>`;
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(path, { cache: "no-store", ...options });
  } catch {
    throw new Error("暂时连不上保存手记的电脑。请确认应用正在运行，并检查网络。");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || "操作没有完成，请重试。");
    error.status = res.status;
    throw error;
  }
  return data;
}
function send(path, data = {}) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Chaoxi": "1" },
    body: JSON.stringify(data),
  });
}
function toast(message) {
  const el = $("#toast");
  // A native dialog lives in the browser's top layer.
  (modal.open ? modal : document.body).append(el);
  el.textContent = message;
  el.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("visible"), 3200);
}
function resetFilters() {
  Object.assign(ui, { person: "", category: "全部", search: "", period: "", limit: 18, reverse: false });
}
function anchorMonth() {
  ui.month = (entries()[0]?.at || stamp()).slice(0, 7);
}
async function readState() {
  const data = await request("/api/state");
  if (data.version >= model.version) Object.assign(model, data);
}
async function start() {
  try {
    const ticket = new URLSearchParams(location.hash.slice(1)).get("invite");
    if (ticket) {
      await send("/api/pair", { ticket });
      history.replaceState(null, "", location.pathname);
    }
    await readState();
    ui.ready = true;
    ui.demo =
      model.host &&
      (pref("mode") === "demo" ||
        (!model.entries.length && !model.specialDays.length && pref("mode") !== "live"));
    for (const e of sample) e.favorite = pref("star." + e.id, e.favorite ? "1" : "0") === "1";
    anchorMonth();
    renderApp();
  } catch (error) {
    ui.ready = false;
    $("#app").setAttribute("aria-busy", "false");
    $(".top-tools").hidden = true;
    $(".tabs").hidden = true;
    $("#archive").hidden = true;
    $("#app").innerHTML =
      `<section class="gate">${icon("journal-bookmark")}<h1>打开${esc(product.name)}</h1><p>${esc(error.message)}</p><button class="secondary" data-act="retry">重新连接</button></section>`;
  }
}
function switchMode(demo) {
  ui.demo = demo;
  remember("mode", demo ? "demo" : "live");
  resetFilters();
  ui.tab = "timeline";
  anchorMonth();
  renderApp();
}

function hero() {
  const list = entries();
  const photoCount = list.reduce((sum, entry) => sum + entry.photos.length, 0);
  const featured = list.find((entry) => entry.photos.length);
  const name = ui.demo ? product.defaultName : model.settings.name;
  let since = "";
  if (!ui.demo && model.settings.since) {
    const elapsed = Math.round(
      (Date.parse(stamp().slice(0, 10) + "T00:00:00Z") - Date.parse(model.settings.since + "T00:00:00Z")) /
        86400000,
    );
    since =
      elapsed >= 0
        ? `${product.family ? "家庭纪念第" : "相伴第"} ${elapsed + 1} 天`
        : `距纪念起点还有 ${-elapsed} 天`;
  }
  const context = ui.demo ? "示例手记" : since || humanDate(stamp());
  const coverSrc = featured ? photoUrl(featured.photos[0], "display") : `/assets/${product.cover}.jpg`;
  return `<section class="cover" aria-label="手记封面">
    <img class="cover-photo" src="${coverSrc}" alt="" fetchpriority="high">
    <div class="cover-ink">
      <div class="cover-top">
        <span class="cover-status">${icon(ui.demo ? "book" : since ? "heart" : "calendar3")}${esc(context)}</span>
        ${ui.demo ? `<button class="cover-switch" data-act="live">打开我的手记 ${icon("arrow-right")}</button>` : ""}
      </div>
      <div class="cover-title"><h1 class="${name === "我们的日常" ? "display-type" : ""}">${esc(name)}</h1></div>
      <div class="cover-bottom">
        <div class="cover-stats">
          <span><b>${list.length}</b> 篇手记</span><span><b>${photoCount}</b> 张照片</span>
        </div>
        ${
          featured
            ? `<button class="cover-story" data-act="read" data-id="${featured.id}" aria-label="翻开封面手记：${esc(featured.title)}" title="${esc(featured.title)}">
          ${icon(featured.place ? "geo-alt" : "journal-text")}<span>${esc(featured.place || featured.title)}</span><time>${featured.at.slice(0, 10).replaceAll("-", ".")}</time>${icon("arrow-up-right")}
        </button>`
            : `<span class="cover-default">${icon("image")} 默认封面</span>`
        }
      </div>
    </div>
  </section>`;
}
function renderArchive() {
  const archive = $("#archive");
  const totals = new Map();
  for (const entry of entries()) {
    const month = entry.at.slice(0, 7);
    totals.set(month, (totals.get(month) || 0) + 1);
  }
  archive.hidden = totals.size === 0 || !ui.ready;
  const months = Array.from(totals.keys()).sort().reverse().slice(0, 4);
  archive.innerHTML =
    `<h2>按月翻阅</h2>` +
    months
      .map(
        (month) =>
          `<button class="archive-month" data-act="archive" data-value="${month}" aria-pressed="${ui.period === month}" aria-label="${monthLabel(month)}，${totals.get(month)} 篇手记">
      <span>${month.slice(0, 4)}<em>/</em><b>${month.slice(5, 7)}</b></span><small>${totals.get(month)} 篇</small>
    </button>`,
      )
      .join("");
}
function updateFilters() {
  for (const button of $$(".filter")) {
    const active = button.dataset.value === ui.category;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  }
  const sort = $(".sort-btn");
  const label = ui.reverse ? "最早在前" : "最新在前";
  sort.innerHTML = `${icon(ui.reverse ? "sort-up" : "sort-down")}<span class="sort-full">${label}</span><span class="sort-short">${ui.reverse ? "最早" : "最新"}</span>`;
  sort.setAttribute("aria-label", `当前${label}，切换时间顺序`);
  sort.title = sort.getAttribute("aria-label");
  renderResults();
}
function renderApp() {
  $("#app").setAttribute("aria-busy", "false");
  $(".tabs").hidden = false;
  $(".top-tools").hidden = false;
  $('[data-act="share"]').hidden = !model.host;
  for (const tab of $$(".tabs .tab")) {
    const active = tab.dataset.value === ui.tab;
    tab.classList.toggle("active", active);
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  const timeline = ui.tab === "timeline";
  const heading = timeline ? "h2" : "h1";
  const context = `<div class="view-context"><button data-act="home">${icon("journal-bookmark")}${esc(ui.demo ? product.defaultName : model.settings.name)}</button>
    ${ui.demo ? `<span class="context-sample">示例手记</span><button class="context-switch" data-act="live">打开我的手记 ${icon("arrow-right")}</button>` : ""}
  </div>`;
  if (ui.tab === "dates") {
    $("#app").innerHTML =
      `<div id="network-note" class="notice" role="status" hidden></div>${context}${datesPage()}`;
    renderArchive();
    return;
  }
  $("#app").innerHTML =
    `<div id="network-note" class="notice" role="status" hidden></div>${timeline ? hero() : context}
    <div class="workspace" data-view="${ui.tab}">
      <section class="feed" aria-label="${names[ui.tab]}">
        <div class="feed-heading"><div class="feed-title"><${heading} tabindex="-1">${names[ui.tab]}</${heading}><span class="result-meta" role="status"></span></div>
          <div class="heading-tools"><label class="search">${icon("search")}<input id="search" type="search" autocomplete="off" enterkeyhint="search" value="${esc(ui.search)}" placeholder="搜索手记" aria-label="搜索手记或地点"></label>
          <button class="icon-btn mobile-cal" data-act="calendar" aria-label="按日期查看" title="按日期查看">${icon("calendar3")}</button></div>
        </div>
        <div class="toolbar"><div class="filters" aria-label="按分类筛选">${["全部", ...categories].map((c) => `<button class="filter" data-act="filter" data-value="${c}">${c}</button>`).join("")}</div>
        <button class="sort-btn" data-act="sort"></button></div>
        ${product.family ? peopleFilter() : ""}<div id="results"></div>
      </section><aside class="side" aria-label="日期和照片"><div id="calendar-panel"></div><div id="recent"></div></aside>
    </div>`;
  updateFilters();
  renderSide();
}
function filtered() {
  const query = ui.search.trim().toLocaleLowerCase();
  const list = entries().filter(
    (e) =>
      (ui.tab !== "favorites" || e.favorite) &&
      (!ui.person || (e.people || []).includes(ui.person)) &&
      (ui.category === "全部" || e.category === ui.category) &&
      (!ui.period || e.at.startsWith(ui.period)) &&
      (!query ||
        [e.title, e.body, e.place, e.category, ...(e.people || []), e.at.replace("T", " ")]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query)),
  );
  list.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  return ui.reverse ? list.reverse() : list;
}

function entryCard(e) {
  const hasPhoto = e.photos.length > 0;
  const dt = dayDate(e.at);
  return `<article class="entry ${hasPhoto ? "with-photo" : "text-entry"}">
    <button class="entry-open" data-act="read" data-id="${e.id}" aria-label="查看手记：${esc(e.title)}">
      ${
        hasPhoto
          ? `<span class="entry-photo"><img loading="lazy" decoding="async" src="${photoUrl(e.photos[0])}" alt="">
        ${e.photos.length > 1 ? `<span class="count-overlay">${icon("images")} ${e.photos.length}</span>` : ""}</span>`
          : ""
      }
      <span class="entry-copy">
        <span class="entry-meta"><time class="entry-date" datetime="${e.at}">${e.at.slice(5, 10).replace("-", ".")}</time><span>周${days[dt.getDay()]} · ${e.at.slice(11, 16)}</span></span>
        <strong class="entry-title">${esc(e.title)}</strong>
        ${e.body ? `<span class="entry-body">${esc(e.body)}</span>` : ""}
        <span class="entry-foot">${categoryTag(e.category)}${e.place ? `<span class="entry-place">${icon("geo-alt")}<span>${esc(e.place)}</span></span>` : ""}</span>
      </span></button>
      <button class="heart-button ${e.favorite ? "on" : ""}" data-act="star" data-id="${e.id}" aria-label="${e.favorite ? "取消珍藏" : "珍藏"}：${esc(e.title)}" aria-pressed="${e.favorite}" title="${e.favorite ? "取消珍藏" : "珍藏"}">${icon(e.favorite ? "heart-fill" : "heart")}</button>
    </article>`;
}
function albumCard({ e, p }) {
  return `<button class="album-item" data-act="photo" data-id="${p.id}" aria-label="查看照片：${esc(e.title)}">
    <img src="${photoUrl(p)}" loading="lazy" decoding="async" alt="">
    <span class="album-caption"><strong>${esc(e.title)}</strong><time>${e.at.slice(0, 10).replaceAll("-", ".")} · ${e.at.slice(11, 16)}</time></span>
  </button>`;
}
function emptyState() {
  const restricted = ui.search.trim() || ui.person || ui.period || ui.category !== "全部";
  const [title, desc] = restricted
    ? ["没有找到符合条件的记录", "可以换个关键词，或清除当前筛选。"]
    : ui.tab === "album"
      ? ["相册还是空的", "在手记里添加照片，就可以在这里翻看。"]
      : ui.tab === "favorites"
        ? ["还没有珍藏的手记", "轻点手记右上角的爱心，把想常看的日子留在这里。"]
        : ["从今天的第一篇手记开始", "写一件小事，或放一张照片，选好发生的时间就能保存。"];
  return `<div class="empty-state">${icon(ui.tab === "album" ? "images" : ui.tab === "favorites" ? "heart" : "journal-text")}<h3>${title}</h3><p>${desc}</p>
    ${restricted ? '<button class="secondary" data-act="clear">清除筛选</button>' : ui.tab === "favorites" ? '<button class="secondary" data-act="tab" data-value="timeline">去时光轴</button>' : '<button class="primary" data-act="new">写第一篇手记</button>'}</div>`;
}
function renderResults() {
  const result = $("#results");
  if (!result) return;
  const list = filtered(),
    album = ui.tab === "album";
  const items = album ? list.flatMap((e) => e.photos.map((p) => ({ e, p }))) : list.map((e) => ({ e }));
  $(".result-meta").textContent = items.length + (album ? " 张" : " 篇");
  let html = ui.period
    ? `<div class="active-filter">${icon("calendar3")}${esc(ui.period)} <button data-act="period-clear" aria-label="清除日期筛选">清除 ${icon("x-lg")}</button></div>`
    : "";
  if (!items.length) html += emptyState();
  const groups = new Map();
  for (const item of items.slice(0, ui.limit)) {
    const month = item.e.at.slice(0, 7);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month).push(item);
  }
  for (const [month, group] of groups) {
    html += `<h3 class="group-heading"><span class="month-mark" aria-hidden="true"></span><time datetime="${month}">${monthLabel(month)}</time></h3>`;
    html += album
      ? `<div class="album-grid">${group.map(albumCard).join("")}</div>`
      : `<div class="entries-grid">${group.map(({ e }) => entryCard(e)).join("")}</div>`;
  }
  if (items.length > ui.limit)
    html += `<div class="more-wrap"><button class="secondary" data-act="more">加载更多（剩余 ${items.length - ui.limit}）</button></div>`;
  result.innerHTML = html;
}
function calendarHtml(inDialog = false) {
  const dt = dayDate(ui.month + "-01"),
    offset = (dt.getDay() + 6) % 7;
  const lastDay = new Date(dt);
  lastDay.setMonth(dt.getMonth() + 1, 0);
  const last = lastDay.getDate();
  const marks = new Set(entries().map((e) => e.at.slice(0, 10)));
  const today = stamp().slice(0, 10);
  let cells = ["一", "二", "三", "四", "五", "六", "日"]
    .map((w) => `<span class="weekday">${w}</span>`)
    .join("");
  cells += '<span class="cal-blank"></span>'.repeat(offset);
  for (let d = 1; d <= last; d++) {
    const value = ui.month + "-" + String(d).padStart(2, "0"),
      marked = marks.has(value);
    cells += `<button class="cal-day ${marked ? "marked" : ""} ${value === today ? "today" : ""} ${ui.period === value ? "chosen" : ""}" data-act="date" data-value="${value}" aria-label="${value}${marked ? "，有手记" : ""}" aria-pressed="${ui.period === value}">${d}</button>`;
  }

  const months = Array.from(
    { length: 12 },
    (_, i) => `<option value="${i + 1}" ${i === dt.getMonth() ? "selected" : ""}>${i + 1} 月</option>`,
  ).join("");
  return `<section class="panel ${inDialog ? "calendar-modal" : ""}">${inDialog ? "" : `<div class="panel-heading"><h3>${icon("calendar3")}手记日历</h3></div>`}
    <div class="month-top">
      <button class="month-jump" data-act="month-jump" aria-label="选择年月，当前${monthLabel(ui.month)}" aria-expanded="false"><strong>${monthLabel(ui.month)}</strong>${icon("chevron-down")}</button>
      <div class="calendar-arrows"><button class="arrow-btn" data-act="month-shift" data-value="-1" aria-label="上个月">${icon("chevron-left")}</button><button class="arrow-btn" data-act="month-shift" data-value="1" aria-label="下个月">${icon("chevron-right")}</button></div>
    </div>
    <form class="jump-form" hidden><label>年份<input name="year" type="number" min="1" max="9999" step="1" inputmode="numeric" required value="${dt.getFullYear()}"></label>
      <label>月份<select name="month">${months}</select></label><button type="submit" class="secondary">前往</button></form>
    <div class="calendar">${cells}</div><div class="cal-foot"><span>有手记的日子</span><button class="link-btn" data-act="date" data-value="${ui.month}">查看整月 ${icon("arrow-right")}</button></div></section>`;
}
function renderSide() {
  if (!$("#calendar-panel")) return;
  renderArchive();
  $("#calendar-panel").innerHTML = calendarHtml();
  if (dialogType === "calendar") $(".modal-content", modal).innerHTML = calendarHtml(true);
  const photos = entries()
    .flatMap((e) => e.photos.map((p) => ({ e, p })))
    .slice(0, 3);
  $("#recent").innerHTML =
    photos.length && ui.tab !== "album"
      ? `<section class="panel"><div class="panel-heading"><h3>${icon("images")}最近照片</h3><button class="link-btn" data-act="tab" data-value="album">看相册 ${icon("arrow-right")}</button></div>
    <div class="recent-grid">${photos.map(({ e, p }) => `<button data-act="photo" data-id="${p.id}" aria-label="查看照片：${esc(e.title)}"><img loading="lazy" src="${photoUrl(p)}" alt=""></button>`).join("")}</div></section>`
      : "";
}
