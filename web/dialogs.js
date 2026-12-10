"use strict";

let reading = null;

// The visual viewport shrinks when a phone's keyboard or browser toolbar opens.
function fitDialog() {
  const viewport = window.visualViewport;
  if (!modal.open || !viewport || Math.abs(viewport.scale - 1) > 0.02) return;
  const top = Math.max(0, viewport.offsetTop);
  const layoutHeight = document.documentElement.clientHeight;
  // Leave ordinary orientation changes to CSS. Only an overlaid keyboard or a
  // panned visual viewport needs a pixel override.
  if (top < 1 && viewport.height >= layoutHeight - 1) {
    for (const name of ["--visible-top", "--visible-h", "--visible-bottom"])
      modal.style.removeProperty(name);
    return;
  }
  modal.style.setProperty("--visible-top", Math.round(top) + "px");
  modal.style.setProperty("--visible-h", Math.round(Math.min(viewport.height, layoutHeight)) + "px");
  modal.style.setProperty(
    "--visible-bottom",
    Math.max(0, Math.round(layoutHeight - top - viewport.height)) + "px",
  );
}
window.visualViewport?.addEventListener("resize", fitDialog);
window.visualViewport?.addEventListener("scroll", fitDialog);
window.addEventListener("resize", fitDialog);
const dialogIcons = {
  editor: "pencil-square",
  reader: "journal-text",
  settings: "sliders",
  share: "people",
  calendar: "calendar3",
};

function shell(type, title, body, foot = "", extraClass = "") {
  const toastEl = $("#toast");
  if (toastEl && modal.contains(toastEl)) document.body.append(toastEl);
  clearInterval(shareTimer);
  if (!modal.open) lastFocus = document.activeElement;
  dialogType = type;
  delete modal.dataset.dayDirty;
  modal.className = extraClass;
  modal.dataset.kind = type;
  modal.innerHTML = `<div class="modal-head"><h2 id="modal-title">${dialogIcons[type] ? icon(dialogIcons[type]) : ""}${esc(title)}</h2><button class="icon-btn" data-act="close" aria-label="关闭窗口">${icon("x-lg")}</button></div>
    <div class="modal-content">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}`;
  if (!modal.open) modal.showModal();
  fitDialog();
  $(".modal-content", modal).scrollTop = 0;
  document.body.style.overflow = "hidden";
}
function releaseEditor() {
  if (editor) for (const f of editor.files) URL.revokeObjectURL(f.url);
  editor = null;
}
function closeDialog(force = false) {
  if (!force && (editor?.busy || modal.dataset.busy === "true")) return;
  if (
    !force &&
    (editor?.dirty || modal.dataset.dayDirty === "true") &&
    !confirm("放弃这次还没保存的修改吗？")
  )
    return;
  if (!force && dialogType === "viewer" && viewer?.backId) {
    const e = byId(viewer.backId);
    if (e) {
      viewer = null;
      openReader(e);
      return;
    }
  }
  releaseEditor();
  viewer = null;
  reading = null;
  clearInterval(shareTimer);
  const toastEl = $("#toast");
  if (toastEl && modal.contains(toastEl)) document.body.append(toastEl);
  dialogType = "";
  delete modal.dataset.dayDirty;
  delete modal.dataset.busy;
  if (modal.open) modal.close();
  modal.innerHTML = "";
  modal.className = "";
  delete modal.dataset.kind;
  document.body.style.overflow = "";
  if (lastFocus?.isConnected && lastFocus.getClientRects().length) {
    lastFocus.focus({ preventScroll: true });
  } else {
    $(".tabs [aria-current=page]")?.focus({ preventScroll: true });
  }
}
function openReader(e) {
  reading = e;
  const footer = `<button class="plain-btn" data-act="star" data-id="${e.id}">${icon(e.favorite ? "heart-fill" : "heart")}${e.favorite ? "已珍藏" : "珍藏"}</button><span class="spacer"></span>${ui.demo ? "" : `<button class="plain-btn" data-act="delete" data-id="${e.id}">${icon("trash3")}删除</button><button class="secondary" data-act="edit" data-id="${e.id}">${icon("pencil")}编辑手记</button>`}`;
  shell(
    "reader",
    ui.demo ? "示例手记" : "阅读手记",
    `<h3 class="reader-title">${esc(e.title)}</h3>
    <div class="reader-meta">${categoryTag(e.category)}<span>${humanDate(e.at)}　${e.at.slice(11, 16)}</span>${e.place ? `<span>${icon("geo-alt")} ${esc(e.place)}</span>` : ""}</div>
    ${e.people?.length ? `<p class="reader-people">${icon("people")} 一起的人　${e.people.map(esc).join("、")}</p>` : ""}
    ${e.body ? `<p class="reader-text">${esc(e.body)}</p>` : ""}
    ${e.photos.length ? `<div class="reader-photos ${e.photos.length === 1 ? "one" : ""}">${e.photos.map((p, i) => `<button data-act="photo" data-back="${e.id}" data-id="${p.id}" aria-label="放大第 ${i + 1} 张照片"><img src="${photoUrl(p, e.photos.length === 1 ? "display" : "thumb")}" alt="${esc(p.name)}"></button>`).join("")}</div>` : ""}`,
    footer,
  );
  modal.dataset.entry = e.id;
}
function openViewer(id, backId = "", sequence = null) {
  const hit = locatePhoto(id);
  if (!hit) return;
  let ids =
    sequence ||
    (backId
      ? byId(backId)?.photos.map((p) => p.id)
      : (ui.tab === "album" ? filtered() : entries()).flatMap((e) => e.photos.map((p) => p.id)));
  if (!ids?.includes(id)) ids = [id];
  const index = ids.indexOf(id);
  viewer = { ids, index, backId };
  const { e, p } = hit;
  shell(
    "viewer",
    e.title,
    `<img class="viewer-image" src="${photoUrl(p, "display")}" alt="${esc(p.name)}"><div class="viewer-info">${humanDate(e.at)}　${e.at.slice(11, 16)}　${esc(e.place)}</div>`,
    `<div class="pair-actions"><button class="icon-btn" data-act="photo-step" data-value="-1" aria-label="上一张照片" ${index === 0 ? "disabled" : ""}>${icon("chevron-left")}</button><span>${index + 1} / ${ids.length}</span><button class="icon-btn" data-act="photo-step" data-value="1" aria-label="下一张照片" ${index === ids.length - 1 ? "disabled" : ""}>${icon("chevron-right")}</button></div><div class="pair-actions"><button class="plain-btn" data-act="read" data-id="${e.id}">当天手记</button><a class="link-btn" href="${photoUrl(p, "original")}" download="${esc(p.name)}">${icon("download")} 原图</a></div>`,
    "viewer",
  );
}
function photoStep(direction) {
  const next = viewer?.ids[viewer.index + direction];
  if (next) openViewer(next, viewer.backId, viewer.ids);
}
function editEntry(e = null) {
  releaseEditor();
  let at = e?.at || stamp();
  if (!e && !ui.demo && ui.period.length === 10) at = ui.period + stamp().slice(10);
  editor = {
    id: e?.id || uuid(),
    rev: e?.rev ?? null,
    keep: e ? [...e.photos] : [],
    files: [],
    dirty: false,
    busy: false,
    suggestion: "",
  };
  const radio = categories
    .map(
      (c) =>
        `<label class="category-choice"><input type="radio" name="category" value="${c}" ${c === (e?.category || "日常") ? "checked" : ""}><span>${c}</span></label>`,
    )
    .join("");

  const body = `<form id="entry-form" class="form-grid">
    ${ui.demo ? '<div class="notice">这篇会保存到你们自己的手记。</div>' : ""}
    <div class="compose-grid">
      <label class="field compose-title"><span>标题 <em>选填</em></span><input name="title" maxlength="100" value="${esc(e?.title || "")}" placeholder="给这一天起个名字"></label>
      <label class="field compose-body"><span>发生了什么</span><textarea name="body" maxlength="20000" rows="4" placeholder="把想记住的那一刻写下来…">${esc(e?.body || "")}</textarea></label>
      <div class="compose-photos">
        <div class="field-label">照片 <em id="photo-count"></em></div><div id="drop-zone" class="upload"></div>
        <input id="photo-input" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/heic,image/heif,.heic,.heif" multiple hidden>
        <p class="file-note">保留原图，单张最多 30 MB。<span class="desktop-hint">也可以把照片拖到这里。</span></p>
        <button id="photo-time" type="button" class="link-btn" data-act="use-time" hidden></button>
      </div>
      <div class="two-fields compose-when">
        <label class="field"><span>发生时间</span><input name="at" type="datetime-local" step="60" required value="${at}"></label>
        <label class="field"><span>地点 <em>选填</em></span><input name="place" maxlength="100" value="${esc(e?.place || "")}" placeholder="在哪里？"></label>
      </div>
      <fieldset class="compose-category"><legend>分类</legend><div class="tags">${radio}</div></fieldset>
      ${peopleEditor(e)}
    </div>
    <p class="error" role="alert" id="form-error"></p>
  </form>`;
  shell(
    "editor",
    e ? "编辑手记" : "写手记",
    body,
    `<button class="plain-btn" data-act="close">取消</button><button id="save-entry" type="submit" form="entry-form" class="primary">${icon("check2")} 保存手记</button>`,
  );
  renderEditorPhotos();
  if (matchMedia("(min-width: 800px) and (pointer:fine)").matches) $('[name="title"]', modal).focus();
}
function renderEditorPhotos() {
  const count = editor.keep.length + editor.files.length;
  $("#photo-count").textContent = count + " / 12 张";
  const cards = [
    ...editor.keep.map((p) => ({ key: p.id, url: photoUrl(p), name: p.name })),
    ...editor.files,
  ];
  $("#drop-zone").innerHTML =
    cards
      .map(
        (p, i) =>
          `<div class="edit-thumb"><img src="${esc(p.url)}" alt="${esc(p.name)}"><button type="button" class="remove-photo" data-act="remove-photo" data-id="${p.key}" aria-label="移除第 ${i + 1} 张照片">${icon("x-lg")}</button></div>`,
      )
      .join("") +
    (count < 12
      ? `<button type="button" class="upload-add" data-act="add-photo">${icon("camera")}添加照片</button>`
      : "");
}
// Read a JPEG's capture time locally. The user decides whether to apply it.
async function captureTime(file) {
  const buf = await file.slice(0, 512 * 1024).arrayBuffer(),
    v = new DataView(buf);
  const u8 = (i) => v.getUint8(i),
    big = (i) => v.getUint16(i, false);
  if (buf.byteLength < 12 || big(0) !== 0xffd8) return "";
  try {
    for (let p = 2; p + 4 < buf.byteLength && u8(p) === 0xff; ) {
      const mark = u8(p + 1),
        len = big(p + 2);
      if (len < 2 || mark === 0xda || mark === 0xd9) break;
      if (mark === 0xe1 && len > 14 && v.getUint32(p + 4, false) === 0x45786966) {
        const t = p + 10,
          le = big(t) === 0x4949;
        const u16 = (i) => v.getUint16(i, le),
          u32 = (i) => v.getUint32(i, le);
        if (u16(t + 2) !== 42) break;
        const find = (pos, tag) => {
          const n = u16(pos);
          for (let i = 0; i < n; i++) {
            const f = pos + 2 + i * 12;
            if (u16(f) === tag) return f;
          }
          return 0;
        };
        const base = t + u32(t + 4),
          ex = find(base, 0x8769);
        const f = (ex && find(t + u32(ex + 8), 0x9003)) || find(base, 0x9003);
        if (!f || u16(f + 2) !== 2) return "";
        const addr = t + u32(f + 8),
          s = new TextDecoder().decode(buf.slice(addr, addr + 19));
        const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):\d{2}$/.exec(s);
        return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : "";
      }
      p += 2 + len;
    }
  } catch {
    /* Missing or truncated EXIF is valid for a photo. */
  }
  return "";
}
async function suggestTime() {
  const current = editor;
  if (!current) return;
  current.suggestion = "";
  const button = $("#photo-time");
  button.hidden = true;
  const first = current.files[0];
  if (!first) return;
  const at = await captureTime(first.file).catch(() => "");
  if (editor !== current || current.files[0] !== first || !at) return;
  current.suggestion = at;
  button.textContent = "采用首张新增照片的拍摄时间：" + at.replace("T", " ");
  button.hidden = false;
}
function addFiles(list) {
  if (!editor || editor.busy) return;
  const files = Array.from(list);
  const error = $("#form-error");
  error.textContent = "";
  if (editor.keep.length + editor.files.length + files.length > 12) {
    error.textContent = "每篇手记最多 12 张照片，请减少本次选择。";
    return;
  }
  if (files.some((f) => f.size > 30 * 1024 ** 2)) {
    error.textContent = "单张照片最多 30 MB，请选择较小的照片。";
    return;
  }
  const total = [...editor.files.map((x) => x.file), ...files].reduce((n, f) => n + f.size, 0);
  if (total > 96 * 1024 ** 2) {
    error.textContent = "一次新增的照片合计最多 96 MB，可以先保存一部分，再编辑补充。";
    return;
  }
  for (const file of files)
    editor.files.push({ file, key: uuid(), name: file.name, url: URL.createObjectURL(file) });
  editor.dirty = true;
  renderEditorPhotos();
  suggestTime();
}
async function saveEditor(form) {
  if (!editor || editor.busy) return;
  const get = (name) => form.elements.namedItem(name).value.trim();
  const error = $("#form-error");
  if (!get("title") && !get("body") && !editor.keep.length && !editor.files.length) {
    error.textContent = "写一句话，或选一张照片，再保存手记。";
    return;
  }
  const meta = {
    id: editor.id,
    rev: editor.rev,
    keep: editor.keep.map((p) => p.id),
    ...(product.family ? { people: parsePeople(get("people")) } : {}),
    title: get("title"),
    at: get("at"),
    place: get("place"),
    body: get("body"),
    category: get("category"),
  };
  const data = new FormData();
  data.append("meta", JSON.stringify(meta));
  for (const item of editor.files) data.append("photo", item.file, item.name);
  const button = $("#save-entry");
  editor.busy = true;
  button.disabled = true;
  button.textContent = "正在保存…";
  error.textContent = "";
  const controls = $$("input, textarea, button", form);
  controls.forEach((c) => (c.disabled = true));
  try {
    await request("/api/entry", { method: "POST", headers: { "X-Chaoxi": "1" }, body: data });
  } catch (e) {
    editor.busy = false;
    controls.forEach((c) => (c.disabled = false));
    button.disabled = false;
    button.textContent = "保存手记";
    error.textContent = e.message;
    error.scrollIntoView({ block: "nearest" });
    return;
  }
  remember("mode", "live");
  ui.demo = false;
  ui.tab = "timeline";
  resetFilters();
  let refreshMessage = "";
  try {
    await readState();
  } catch {
    refreshMessage = "手记已保存。连接恢复后会自动更新列表。";
  }
  ui.month = meta.at.slice(0, 7);
  renderApp();
  closeDialog(true);
  toast(refreshMessage || "手记已保存");
}
function openSettings() {
  const personal = model.host
    ? `<form id="settings-form" class="form-grid settings-block">
    <label class="field"><span>手记名称</span><input name="name" maxlength="24" value="${esc(model.settings.name)}" required></label>
    <label class="field"><span>${esc(product.sinceLabel)} <em>选填，填写后在封面显示天数</em></span><input type="date" name="since" value="${esc(model.settings.since)}"></label>
    <div><button class="secondary" type="submit">保存设置</button></div></form>`
    : "";
  const backup = model.host
    ? `<section class="settings-block"><h3>备份与迁移</h3><p class="hint">备份包含手记、重要日子、珍藏${product.family ? "、家人标签" : ""}和所有原图。导入会补充缺少的手记，相同编号保留本机版本。</p>
    <div class="settings-actions"><a class="secondary" href="/api/backup" download>${icon("download")}导出备份</a><button class="secondary" data-act="import">${icon("upload")}合并导入</button></div>
    <input type="file" id="import-file" accept=".zip,application/zip" hidden><p id="import-status" class="hint" role="status"></p>
    <span class="folder-path">保存位置　${esc(model.folder)}</span></section>`
    : "";
  const mode = ui.demo ? "打开我的手记" : "浏览示例手记";
  shell(
    "settings",
    "手记设置",
    `${personal}${backup}<section class="settings-block"><h3>${model.host ? "手记空间" : "连接状态"}</h3>
    <p class="hint">${model.host ? "示例仅供预览，导出的备份只包含你们自己的内容。" : "你正在使用电脑共享的手记，保存的文字和照片会写入那台电脑。"}</p>
    ${model.host ? `<div class="settings-actions"><button class="secondary" data-act="toggle-demo">${mode}</button><button class="plain-btn" data-act="quit">退出应用</button></div>` : ""}</section>`,
  );
}
async function importBackup(file) {
  if (!file || !confirm("将这份备份合并到当前手记？相同编号的记录会跳过。")) return;
  modal.dataset.busy = "true";
  const status = $("#import-status");
  status.textContent = "正在校验并导入备份，请保持窗口开启…";
  const inputs = $$("button,input", modal);
  inputs.forEach((x) => (x.disabled = true));
  try {
    const r = await request("/api/import", { method: "POST", headers: { "X-Chaoxi": "1" }, body: file });
    await readState();
    switchMode(false);
    closeDialog(true);
    toast(
      `已导入 ${r.added} 篇手记，跳过 ${r.skipped} 篇已有手记${r.addedDays || r.skippedDays ? `。重要日子新增 ${r.addedDays} 个，跳过 ${r.skippedDays} 个` : ""}`,
    );
  } catch (e) {
    status.textContent = e.message;
  } finally {
    delete modal.dataset.busy;
    inputs.forEach((x) => (x.disabled = false));
  }
}
function showShare(data) {
  let body = "";
  if (!data.enabled) {
    body = `<p class="hint">开启后，你们可以在同一 Wi-Fi 下用手机共同记录。电脑需要保持开机，并运行${esc(product.name)}。</p>
      ${data.addresses.length > 1 ? `<label class="field"><span>共享使用的电脑地址</span><select id="share-address">${data.addresses.map((ip) => `<option>${esc(ip)}</option>`).join("")}</select></label>` : ""}
      <p class="hint">共享使用家庭局域网的 HTTP 连接，请在信任的网络中开启。</p>
      <button class="primary" data-act="invite">${icon("person-plus")}开启共享并生成邀请</button>`;
  } else {
    const qr = data.link
      ? `<div class="share-box"><img src="/api/share/qr?t=${Date.now()}" alt="用手机相机扫描此邀请二维码"><p id="expiry" class="quiet"></p></div>
      <div class="copy-row"><input class="copy-field" id="invite-link" value="${esc(data.link)}" readonly aria-label="一次性邀请链接"><button class="secondary" data-act="copy">复制链接</button></div>`
      : '<p class="notice">当前邀请已使用或过期，可生成新的邀请。</p>';
    body = `<p class="hint">让${product.family ? "家人" : "爱人"}的手机连上同一 Wi-Fi，用系统相机扫码，或在浏览器中打开邀请链接。若 Windows 询问网络访问，请允许专用网络。</p>
      ${qr}<p class="hint">已配对 ${data.paired} 台设备。关闭共享或退出程序后，手机需要重新配对。</p>
      <div class="settings-actions"><button class="secondary" data-act="invite">重新生成邀请</button><button class="plain-btn" data-act="stop-share">关闭共享</button></div>`;
  }
  shell("share", product.invite, body);
  if (data.link) {
    const until = Date.now() + data.seconds * 1000;
    const update = () => {
      const sec = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      const el = $("#expiry");
      if (el)
        el.textContent = sec
          ? `邀请可使用一次，剩余 ${Math.floor(sec / 60)} 分 ${String(sec % 60).padStart(2, "0")} 秒`
          : "邀请已过期，请重新生成。";
    };
    update();
    shareTimer = setInterval(update, 1000);
  }
}
async function showShareDialog() {
  showShare(await request("/api/share"));
}
async function toggleStar(id) {
  const e = byId(id);
  if (!e) return;
  const value = !e.favorite;
  if (ui.demo) {
    e.favorite = value;
    remember("star." + id, value ? "1" : "0");
  } else {
    await send("/api/favorite", { id, value });
    await readState();
  }
  renderResults();
  if (dialogType === "reader" && byId(id)) openReader(byId(id));
  toast(value ? "已加入珍藏" : "已取消珍藏");
}
async function dispatch(button) {
  const { act, id, value } = button.dataset;
  if (act === "retry") {
    await start();
    return;
  }
  if (!ui.ready || ui.closed || button.disabled) return;
  switch (act) {
    case "home":
    case "tab":
      ui.tab = act === "home" ? "timeline" : value;
      resetFilters();
      renderApp();
      window.scrollTo(0, 0);
      break;
    case "toggle-demo":
      closeDialog();
      switchMode(!ui.demo);
      break;
    case "live":
      switchMode(false);
      window.scrollTo(0, 0);
      break;
    case "filter":
      ui.category = value;
      ui.limit = 18;
      updateFilters();
      break;
    case "clear":
      resetFilters();
      renderApp();
      break;
    case "sort":
      ui.reverse = !ui.reverse;
      ui.limit = 18;
      updateFilters();
      break;
    case "more":
      ui.limit += 18;
      renderResults();
      break;
    case "add-day":
      editDay();
      break;
    case "edit-day": {
      const day = model.specialDays.find((item) => item.id === id);
      if (day && !ui.demo) editDay(day);
      break;
    }
    case "delete-day":
      await writeDay($("#day-form"), true);
      break;
    case "memory-today":
      ui.memoryDate = "";
      $("#memory-date").value = stamp().slice(0, 10);
      $("#memory-list").innerHTML = memoryList($("#memory-date").value);
      break;
    case "pick-person": {
      const form = $("#entry-form"),
        input = form.elements.namedItem("people");
      const names = parsePeople(input.value);
      input.value = (names.includes(value) ? names.filter((n) => n !== value) : [...names, value]).join(
        "、",
      );
      editor.dirty = true;
      syncPeopleChoices(form);
      break;
    }
    case "calendar":
      shell("calendar", "手记日历", calendarHtml(true));
      break;
    case "archive":
      resetFilters();
      ui.tab = "timeline";
      ui.period = value;
      ui.month = value;
      renderApp();
      $(".feed-heading").scrollIntoView({ block: "start" });
      $(".feed-title > h2").focus({ preventScroll: true });
      break;
    case "month-jump": {
      const form = $(".jump-form", button.closest(".panel"));
      form.hidden = !form.hidden;
      button.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) form.elements.namedItem("year").focus();
      break;
    }
    case "month-shift": {
      const d = dayDate(ui.month + "-01");
      d.setMonth(d.getMonth() + Number(value));
      if (d.getFullYear() >= 1 && d.getFullYear() <= 9999) {
        ui.month = stamp(d).slice(0, 7);
        renderSide();
      }
      break;
    }
    case "date":
      ui.period = value;
      ui.limit = 18;
      if (dialogType === "calendar") closeDialog();
      renderResults();
      renderSide();
      break;
    case "period-clear":
      ui.period = "";
      renderResults();
      renderSide();
      break;
    case "new":
      editEntry();
      break;
    case "edit":
      if (reading?.id === id) editEntry(reading);
      break;
    case "read":
      if (byId(id)) openReader(byId(id));
      break;
    case "photo":
      openViewer(id, button.dataset.back || "");
      break;
    case "photo-step":
      photoStep(Number(value));
      break;
    case "star":
      await toggleStar(id);
      break;
    case "close":
      closeDialog();
      break;
    case "add-photo":
      $("#photo-input").click();
      break;
    case "remove-photo": {
      const f = editor.files.find((x) => x.key === id);
      if (f) URL.revokeObjectURL(f.url);
      editor.files = editor.files.filter((x) => x.key !== id);
      editor.keep = editor.keep.filter((p) => p.id !== id);
      editor.dirty = true;
      renderEditorPhotos();
      suggestTime();
      break;
    }
    case "use-time":
      if (editor.suggestion) {
        $('[name="at"]', modal).value = editor.suggestion;
        editor.dirty = true;
        $("#photo-time").hidden = true;
      }
      break;
    case "delete": {
      const e = reading?.id === id ? reading : null;
      if (e && confirm("删除《" + e.title + "》及其中的照片？此操作无法撤销。")) {
        await send("/api/delete", { id, rev: e.rev });
        closeDialog(true);
        await readState();
        renderApp();
        toast("手记已删除");
      }
      break;
    }
    case "settings":
      openSettings();
      break;
    case "import":
      $("#import-file").click();
      break;
    case "share":
      await showShareDialog();
      break;
    case "invite": {
      const original = button.textContent;
      button.disabled = true;
      button.textContent = "正在生成邀请…";
      try {
        showShare(await send("/api/share/invite", { address: $("#share-address")?.value || "" }));
      } finally {
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = original;
        }
      }
      break;
    }
    case "stop-share":
      if (confirm("关闭共享并断开已配对的设备吗？")) {
        await send("/api/share/stop");
        await showShareDialog();
      }
      break;
    case "copy": {
      const input = $("#invite-link");
      try {
        await navigator.clipboard.writeText(input.value);
        toast("邀请链接已复制");
      } catch {
        input.focus();
        input.select();
        if (document.execCommand("copy")) toast("邀请链接已复制");
        else toast("已选中链接，可以手动复制");
      }
      break;
    }
    case "quit":
      if (confirm("退出" + product.name + "？当前连接的设备将断开。")) {
        await send("/api/quit");
        ui.closed = true;
        ui.ready = false;
        closeDialog(true);
        $(".tabs").hidden = true;
        $(".top-tools").hidden = true;
        $("#archive").hidden = true;
        $("#app").innerHTML =
          `<section class="gate"><h1>${esc(product.name)}已退出</h1><p>可以关闭本页。下次双击电脑上的${esc(product.name)}，即可继续记录。</p></section>`;
      }
      break;
  }
}
document.addEventListener("click", (ev) => {
  const button = ev.target.closest("[data-act]");
  if (!button) return;
  dispatch(button).catch((e) => toast(e.message));
});
document.addEventListener("input", (ev) => {
  if (ev.target.id === "memory-date") changeMemoryDate(ev.target, false);
  if (ev.target.id === "search") {
    ui.search = ev.target.value;
    ui.limit = 18;
    renderResults();
  }
  if (editor && ev.target.closest("#entry-form")) editor.dirty = true;
  if (ev.target.name === "people" && editor) syncPeopleChoices($("#entry-form"));
  if (ev.target.closest("#day-form")) {
    modal.dataset.dayDirty = "true";
    updateLeapNote($("#day-form"));
  }
});
document.addEventListener("change", (ev) => {
  const el = ev.target;

  if (el.id === "person-filter") {
    ui.person = el.value;
    ui.limit = 18;
    renderResults();
  }
  if (el.id === "memory-date") changeMemoryDate(el, true);
  if (el.id === "photo-input") {
    addFiles(el.files);
    el.value = "";
  }
  if (el.id === "import-file") {
    const file = el.files[0];
    el.value = "";
    importBackup(file).catch((e) => toast(e.message));
  }
});
document.addEventListener("submit", async (ev) => {
  const form = ev.target;
  ev.preventDefault();
  try {
    if (form.classList.contains("jump-form")) {
      const inDialog = modal.contains(form);
      const year = form.elements.namedItem("year").valueAsNumber;
      const month = form.elements.namedItem("month").value;
      if (!Number.isInteger(year) || year < 1 || year > 9999) return;
      ui.month = String(year).padStart(4, "0") + "-" + month.padStart(2, "0");
      renderSide();
      $(".month-jump", inDialog ? modal : $("#calendar-panel")).focus({ preventScroll: true });
    }
    if (form.id === "day-form") await writeDay(form);
    if (form.id === "entry-form") await saveEditor(form);
    if (form.id === "settings-form") {
      await send("/api/settings", {
        name: form.elements.namedItem("name").value,
        since: form.elements.namedItem("since").value,
      });
      await readState();
      closeDialog(true);
      switchMode(false);
      toast("手记设置已保存");
    }
  } catch (e) {
    toast(e.message);
  }
});
for (const event of ["dragover", "dragleave", "drop"]) {
  document.addEventListener(event, (ev) => {
    const zone = ev.target.closest("#drop-zone");
    if (!zone) return;
    ev.preventDefault();
    zone.classList.toggle("drag", event === "dragover");
    if (event === "drop") addFiles(ev.dataTransfer.files);
  });
}
document.addEventListener(
  "error",
  (ev) => {
    const img = ev.target;
    if (img instanceof HTMLImageElement && img.closest(".edit-thumb")) {
      const fallback = document.createElement("span");
      fallback.className = "quiet";
      fallback.textContent = "原图";
      fallback.title = img.alt;
      img.replaceWith(fallback);
    }
  },
  true,
);
modal.addEventListener("cancel", (ev) => {
  ev.preventDefault();
  closeDialog();
});
modal.addEventListener("click", (ev) => {
  if (ev.target !== modal) return;
  const r = modal.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom)
    closeDialog();
});
// A deliberate single-finger horizontal swipe turns a page. Vertical movement
// and pinch gestures remain available to the browser.
let photoTouch = null;
modal.addEventListener(
  "touchstart",
  (event) => {
    photoTouch = null;
    if (
      dialogType !== "viewer" ||
      !event.target.matches(".viewer-image") ||
      event.touches.length !== 1 ||
      (window.visualViewport?.scale || 1) > 1.02
    )
      return;
    const touch = event.touches[0];
    photoTouch = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
  },
  { passive: true },
);
modal.addEventListener(
  "touchcancel",
  () => {
    photoTouch = null;
  },
  { passive: true },
);
modal.addEventListener(
  "touchend",
  (event) => {
    const start = photoTouch;
    photoTouch = null;
    if (
      !start ||
      dialogType !== "viewer" ||
      event.touches.length ||
      (window.visualViewport?.scale || 1) > 1.02
    )
      return;
    const touch = Array.from(event.changedTouches).find((point) => point.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x,
      dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 42 && Math.abs(dx) > 1.5 * Math.abs(dy)) photoStep(dx < 0 ? 1 : -1);
  },
  { passive: true },
);
document.addEventListener("keydown", (ev) => {
  if (dialogType === "viewer" && ["ArrowLeft", "ArrowRight"].includes(ev.key)) {
    ev.preventDefault();
    photoStep(ev.key === "ArrowLeft" ? -1 : 1);
  }
});
window.addEventListener("beforeunload", (ev) => {
  if (editor?.dirty || modal.dataset.dayDirty === "true" || modal.dataset.busy === "true") {
    ev.preventDefault();
    ev.returnValue = "";
  }
});
async function poll() {
  if (!ui.ready || ui.closed || document.hidden || networkPending) return;
  networkPending = true;
  try {
    const r = await request("/api/version");
    if (r.version !== model.version) {
      await readState();
      if (ui.demo && pref("mode") !== "demo" && (model.entries.length || model.specialDays.length)) {
        ui.demo = false;
        anchorMonth();
      }
      if (document.activeElement?.id === "search") {
        renderResults();
        renderSide();
      } else renderApp();
    }
    if (ui.tab === "dates" && renderedDay !== stamp().slice(0, 10)) renderApp();
    const note = $("#network-note");
    if (note) note.hidden = true;
  } catch (e) {
    const note = $("#network-note");
    if (note) {
      note.hidden = false;
      note.textContent = e.message;
    }
  } finally {
    networkPending = false;
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) poll();
});
window.addEventListener("focus", poll);
setInterval(poll, 6500);
start();
