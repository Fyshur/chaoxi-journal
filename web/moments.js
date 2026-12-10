"use strict";

function familyPeople(list) {
  return [...new Set(list.flatMap((entry) => entry.people || []))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
}
function parsePeople(value) {
  return [
    ...new Set(
      value
        .split(/[,，、;；\r\n]+/)
        .map((s) => s.trim().normalize("NFC"))
        .filter(Boolean),
    ),
  ];
}
function peopleFilter() {
  const names = familyPeople(entries());
  if (!names.includes(ui.person)) ui.person = "";
  if (!names.length) return "";
  return `<label class="people-filter">${icon("people")} 按家人查看
    <select id="person-filter"><option value="">全部家人</option>${names.map((name) => `<option value="${esc(name)}" ${ui.person === name ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>
  </label>`;
}
function peopleEditor(e) {
  if (!product.family) return "";
  const selected = e?.people || [];
  return `<div class="compose-people"><label class="field"><span>一起的人 <em>选填</em></span>
    <input name="people" maxlength="640" placeholder="多位家人用顿号分隔" value="${esc(selected.join("、"))}"></label>
    <div class="person-choices">${familyPeople(model.entries)
      .map(
        (name) =>
          `<button type="button" data-act="pick-person" data-value="${esc(name)}" aria-pressed="${selected.includes(name)}">${esc(name)}</button>`,
      )
      .join("")}</div></div>`;
}
function syncPeopleChoices(form) {
  const selected = parsePeople(form.elements.namedItem("people").value);
  for (const button of $$('[data-act="pick-person"]', form))
    button.setAttribute("aria-pressed", String(selected.includes(button.dataset.value)));
}

// Calendar arithmetic uses civil dates. A recurring February 29 falls on actual leap days.
function nextDay(day, today) {
  if (day.repeat === "once" || day.date >= today) return day.date;
  const monthDay = day.date.slice(5);
  for (let year = Number(today.slice(0, 4)); year <= 9999; year++) {
    if (monthDay === "02-29" && !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))) continue;
    const next = String(year).padStart(4, "0") + "-" + monthDay;
    if (next >= today) return next;
  }
  return null;
}
function dayDistance(a, b) {
  return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);
}
function sampleDays() {
  return product.family
    ? [
        { id: "example-birthday", name: "外婆生日", date: "1962-12-24", repeat: "yearly" },
        {
          id: "example-reunion",
          name: "全家团圆饭",
          date: stamp(new Date(Date.now() + 7 * 86400000)).slice(0, 10),
          repeat: "once",
        },
      ]
    : [
        { id: "example-first", name: "第一次见面的日子", date: "2020-05-20", repeat: "yearly" },
        {
          id: "example-trip",
          name: "周末出发去海边",
          date: stamp(new Date(Date.now() + 7 * 86400000)).slice(0, 10),
          repeat: "once",
        },
      ];
}
function occasionRow({ day, occurrence, diff }) {
  const element = ui.demo ? "div" : "button";
  const delta = diff === 0 ? "今天" : diff === null ? "—" : Math.abs(diff);
  return `<${element} class="occasion ${diff === 0 ? "is-today" : ""}" ${ui.demo ? "" : `data-act="edit-day" data-id="${day.id}" aria-label="编辑${esc(day.name)}"`}>
    <span class="count-tile"><b>${delta}</b>${diff === null || diff === 0 ? "" : `<small>${diff < 0 ? "天前" : "天后"}</small>`}</span>
    <span class="occasion-copy"><strong>${esc(day.name)}</strong><small>${occurrence ? occurrence.replaceAll("-", ".") : "超出可显示年份"} · ${day.repeat === "yearly" ? "每年" : "仅此一次"}</small></span>
    ${ui.demo ? "" : icon("pencil")}</${element}>`;
}
function memoryList(reference) {
  const list = entries()
    .filter((e) => e.at.slice(5, 10) === reference.slice(5) && e.at.slice(0, 4) < reference.slice(0, 4))
    .sort((a, b) => b.at.localeCompare(a.at));
  if (!list.length) return `<p class="memory-empty">这一天还没有往年手记，可以换个日期翻阅。</p>`;
  return list
    .map(
      (e) => `<button class="memory-row" data-act="read" data-id="${e.id}">
      <span class="memory-photo">${e.photos.length ? `<img src="${photoUrl(e.photos[0])}" alt="">` : icon("journal-text")}</span>
      <span><small>${Number(reference.slice(0, 4)) - Number(e.at.slice(0, 4))} 年前 · ${e.at.slice(0, 10)}</small><strong>${esc(e.title)}</strong></span>${icon("chevron-right")}</button>`,
    )
    .join("");
}
let renderedDay = "";
function changeMemoryDate(input, commit) {
  if (!input.value && commit) input.value = stamp().slice(0, 10);
  // WebKit can commit a text-style date on blur, between pointer-down and
  // click on a memory. Keep that button in the DOM when the date is unchanged.
  if (ui.memoryDate === input.value) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.value) || !input.validity.valid) return;
  const date = new Date(input.value + "T00:00:00Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input.value) return;
  ui.memoryDate = input.value;
  $("#memory-list").innerHTML = memoryList(ui.memoryDate);
}
function datesPage() {
  const today = stamp().slice(0, 10),
    reference = ui.memoryDate || today;
  renderedDay = today;
  const list = (ui.demo ? sampleDays() : model.specialDays)
    .map((day) => {
      const occurrence = nextDay(day, today);
      return { day, occurrence, diff: occurrence ? dayDistance(occurrence, today) : null };
    })
    .sort(
      (a, b) =>
        (a.occurrence || "9999").localeCompare(b.occurrence || "9999") ||
        a.day.name.localeCompare(b.day.name),
    );
  const upcoming = list.filter((o) => o.diff !== null && o.diff >= 0);
  const past = list.filter((o) => o.diff === null || o.diff < 0).reverse();
  return `<section class="dates-page"><div class="date-heading"><div><h1>日子</h1></div><div class="date-actions">${!ui.demo && list.length ? `<a class="secondary" href="/api/calendar.ics" download>${icon("download")}导出日历</a>` : ""}<button class="primary" data-act="add-day">${icon("plus-lg")}添加日子</button></div></div>
    <div class="date-columns"><section class="date-panel"><h2>${icon("calendar-heart")}重要日子</h2>
    ${upcoming.length ? upcoming.map(occasionRow).join("") : '<p class="memory-empty">还没有即将到来的日子。可以记一个生日或下一次出发的日期。</p>'}
    ${past.length ? `<details class="past-days"><summary>已经过去（${past.length}）</summary>${past.map(occasionRow).join("")}</details>` : ""}</section>
    <section class="date-panel"><h2>${icon("clock-history")}往年今日</h2><div class="memory-picker"><label>回看日期<input type="date" id="memory-date" value="${reference}" min="0001-01-01" max="9999-12-31"></label><button class="link-btn" data-act="memory-today">回到今天</button></div>
    <div id="memory-list" aria-live="polite">${memoryList(reference)}</div></section></div></section>`;
}
function editDay(day = null) {
  const id = day?.id || uuid();
  shell(
    "day",
    day ? "编辑重要日子" : "添加重要日子",
    `<form class="form-grid" id="day-form" data-id="${id}" data-rev="${day?.rev ?? ""}">
    ${ui.demo ? '<p class="notice">这个日子会保存到自己的手记。</p>' : ""}
    <label class="field"><span>名称</span><input name="name" required maxlength="60" placeholder="例如：外婆生日" value="${esc(day?.name || "")}"></label>
    <label class="field"><span>日期</span><input type="date" name="date" required min="0001-01-01" max="9999-12-31" value="${day?.date || stamp().slice(0, 10)}"></label>
    <label class="field"><span>重复方式</span><select name="repeat"><option value="yearly">每年重复</option><option value="once" ${day?.repeat === "once" ? "selected" : ""}>仅此一次</option></select></label>
    <p class="hint" id="leap-note" hidden>2 月 29 日的周年仅在闰年出现。</p><p id="day-error" class="error" role="alert"></p></form>`,
    `${day ? `<button class="plain-btn" data-act="delete-day">${icon("trash3")}删除</button><span class="spacer"></span>` : ""}<button class="plain-btn" data-act="close">取消</button><button type="submit" form="day-form" class="primary">保存日子</button>`,
  );
  updateLeapNote($("#day-form"));
}
function updateLeapNote(form) {
  $("#leap-note").hidden = !(
    form.elements.date.value.endsWith("02-29") && form.elements.repeat.value === "yearly"
  );
}
async function writeDay(form, remove = false) {
  if (modal.dataset.busy === "true") return;
  if (remove && !confirm("删除这个重要日子？相关手记和照片会保留。")) return;
  if (!remove && !form.reportValidity()) return;
  const payload = {
    id: form.dataset.id,
    rev: form.dataset.rev === "" ? null : Number(form.dataset.rev),
    name: form.elements.name.value.trim(),
    date: form.elements.date.value,
    repeat: form.elements.repeat.value,
  };
  modal.dataset.busy = "true";
  const buttons = $$("button,input,select", modal);
  buttons.forEach((b) => (b.disabled = true));
  try {
    await send(remove ? "/api/day/delete" : "/api/day", payload);
  } catch (error) {
    $("#day-error").textContent = error.message;
    delete modal.dataset.busy;
    buttons.forEach((b) => (b.disabled = false));
    return;
  }
  ui.demo = false;
  remember("mode", "live");
  ui.tab = "dates";
  let message = remove ? "日子已删除" : "日子已保存";
  try {
    await readState();
  } catch {
    message = "操作已保存，恢复连接后会更新列表。";
  }
  renderApp();
  closeDialog(true);
  toast(message);
}
