"""SQLite persistence, original photos, and portable journal backups."""
from contextlib import contextmanager
from datetime import date, datetime
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
import sqlite3
import unicodedata
import uuid
import zipfile

from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener
from product import PRODUCT

register_heif_opener()
CATEGORIES = tuple(PRODUCT["categories"])
MAX_PHOTOS = 12
MAX_PHOTO = 30 * 1024**2
MAX_NEW = 96 * 1024**2
DEFAULTS = {"name": PRODUCT["defaultName"], "since": ""}
ID_RE = re.compile(r"[0-9a-f]{32}\Z")
FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp",
           "GIF": "image/gif", "HEIF": "image/heic", "AVIF": "image/avif"}


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def valid_id(value):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise Problem("记录编号无效。")
    return value


def field(obj, name, limit):
    value = obj.get(name, "")
    if not isinstance(value, str) or len(value) > limit:
        raise Problem("有一项内容过长或格式不正确。")
    return value.strip()


def entry_fields(obj, has_photos):
    if not isinstance(obj, dict):
        raise Problem("手记内容格式不正确。")
    title, body = field(obj, "title", 100), field(obj, "body", 20000)
    if not title and not body and not has_photos:
        raise Problem("写一句话，或选一张照片，再保存手记。")
    when = field(obj, "at", 16)
    try:
        if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d", when):
            raise ValueError
        datetime.fromisoformat(when)
    except ValueError:
        raise Problem("请填写有效的发生日期和时间。")
    category = obj.get("category", "日常")
    if category not in CATEGORIES:
        raise Problem("请选择有效的分类。")
    return (when, title or (body.splitlines()[0][:45] if body else "照片手记"),
            body, category, field(obj, "place", 100))


def clean_settings(obj):
    if not isinstance(obj, dict):
        raise Problem("手记设置格式不正确。")
    name, since = field(obj, "name", 24), field(obj, "since", 10)
    if since:
        try:
            if not re.fullmatch(r"\d{4}-\d\d-\d\d", since):
                raise ValueError
            date.fromisoformat(since)
        except ValueError:
            raise Problem("请检查纪念起点的日期。")
    return {"name": name or DEFAULTS["name"], "since": since}


def day_fields(obj):
    if not isinstance(obj, dict):
        raise Problem("重要日子的格式不正确。")
    name, when = field(obj, "name", 60), field(obj, "date", 10)
    if not name:
        raise Problem("请给这个日子起一个名字。")
    try:
        if date.fromisoformat(when).isoformat() != when:
            raise ValueError
    except ValueError:
        raise Problem("请选择有效的日期。")
    repeat = obj.get("repeat", "yearly")
    if repeat not in ("yearly", "once"):
        raise Problem("请选择每年重复或仅此一次。")
    return name, when, repeat


def people_names(names):
    if not isinstance(names, list) or len(names) > 24:
        raise Problem("每篇手记最多关联 24 位家人。")
    unique = []
    for raw in names:
        if not isinstance(raw, str):
            raise Problem("家人称呼格式不正确。")
        name = unicodedata.normalize("NFC", raw.strip())
        if not 1 <= len(name) <= 24 or any(c in name for c in ",，、;；\r\n"):
            raise Problem("每个称呼限 1 至 24 个字，可用顿号分隔多位家人。")
        if name not in unique:
            unique.append(name)
    return unique


def prepare_photo(data, name):
    if not 0 < len(data) <= MAX_PHOTO:
        raise Problem("单张照片最多支持 30 MB。", 413)
    try:
        with Image.open(BytesIO(data)) as src:
            mime = FORMATS.get(src.format)
            if not mime:
                raise Problem("请选择 JPG、PNG、WEBP、GIF、HEIC 或 AVIF 照片。")
            if src.width * src.height > 65_000_000:
                raise Problem("照片超过 6500 万像素，请先缩小后再添加。")
            # Keep all original bytes. Only the two viewing copies are resized.
            src.draft("RGB", (2000, 2000))
            frame = ImageOps.exif_transpose(src)
            if frame.mode in ("RGBA", "LA", "P") and ("A" in frame.mode or "transparency" in frame.info):
                rgba = frame.convert("RGBA")
                frame = Image.new("RGB", rgba.size, "#fffaf2")
                frame.paste(rgba, mask=rgba.getchannel("A"))
            else:
                frame = frame.convert("RGB")
            def jpeg(bound, quality):
                frame.thumbnail((bound, bound), Image.Resampling.LANCZOS)
                out = BytesIO()
                frame.save(out, "JPEG", quality=quality, optimize=True)
                return out.getvalue()
            display, thumb = jpeg(1920, 85), jpeg(640, 79)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise Problem("有一张照片无法读取，请换成有效的图片文件。")
    safe_name = str(name or "photo").replace("\\", "/").split("/")[-1][:180]
    return safe_name, mime, data, display, thumb


class Store:
    def __init__(self, folder):
        self.folder = Path(folder).resolve()
        self.folder.mkdir(parents=True, exist_ok=True)
        self.path = self.folder / "journal.sqlite3"
        with self.connect() as con:
            if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='config'").fetchone():
                identity = con.execute("SELECT value FROM config WHERE key='edition'").fetchone()
                if (identity[0] if identity else "chaoxi-journal") != PRODUCT["id"]:
                    raise Problem("这个数据目录属于另一款手记，请选择本软件的数据目录。")
            con.execute("PRAGMA journal_mode=WAL")
            con.executescript("""
                CREATE TABLE IF NOT EXISTS entries(
                    id TEXT PRIMARY KEY, at TEXT NOT NULL, title TEXT NOT NULL,
                    body TEXT NOT NULL, category TEXT NOT NULL, place TEXT NOT NULL,
                    favorite INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE IF NOT EXISTS photos(
                    id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    pos INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
                    original BLOB NOT NULL, display BLOB NOT NULL, thumb BLOB NOT NULL
                );
                CREATE INDEX IF NOT EXISTS photo_parent ON photos(entry_id, pos);
                CREATE TABLE IF NOT EXISTS special_days(
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL,
                    repeat TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE IF NOT EXISTS entry_people(
                    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    pos INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY(entry_id, name)
                );
                CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
                INSERT OR IGNORE INTO config VALUES('version','0');
            """)
            con.execute("INSERT OR IGNORE INTO config VALUES('edition',?)", (PRODUCT["id"],))

    @contextmanager
    def connect(self, write=False):
        con = sqlite3.connect(self.path, timeout=40)
        con.row_factory = sqlite3.Row
        try:
            con.execute("PRAGMA foreign_keys=ON")
            if write:
                con.execute("BEGIN IMMEDIATE")
            yield con
            con.commit()
        finally:
            con.close()

    @staticmethod
    def bump(con):
        con.execute("UPDATE config SET value=CAST(value AS INTEGER)+1 WHERE key='version'")

    @staticmethod
    def version_of(con):
        return int(con.execute("SELECT value FROM config WHERE key='version'").fetchone()[0])

    def version(self):
        with self.connect() as con:
            return self.version_of(con)

    @staticmethod
    def settings_of(con):
        settings = dict(DEFAULTS)
        settings.update(dict(con.execute("SELECT key,value FROM config WHERE key IN ('name','since')")))
        return settings

    @staticmethod
    def entries_of(con):
        entries = {}
        for row in con.execute("SELECT * FROM entries ORDER BY at DESC,id"):
            item = dict(row)
            item.update(favorite=bool(item["favorite"]), photos=[])
            entries[item["id"]] = item
        for row in con.execute("SELECT id,entry_id,name FROM photos ORDER BY entry_id,pos"):
            entries[row["entry_id"]]["photos"].append({"id": row["id"], "name": row["name"]})
        if PRODUCT["family"]:
            for item in entries.values():
                item["people"] = []
            for row in con.execute("SELECT entry_id,name FROM entry_people ORDER BY entry_id,pos"):
                entries[row["entry_id"]]["people"].append(row["name"])
        return list(entries.values())

    @staticmethod
    def days_of(con):
        return [dict(row) for row in con.execute("SELECT id,name,date,repeat,rev FROM special_days ORDER BY date,id")]

    @staticmethod
    def set_people(con, ident, names):
        people = people_names(names)
        con.execute("DELETE FROM entry_people WHERE entry_id=?", (ident,))
        con.executemany("INSERT INTO entry_people VALUES(?,?,?)",
                        ((ident, pos, name) for pos, name in enumerate(people)))

    def state(self):
        with self.connect() as con:
            con.execute("BEGIN")
            return {"entries": self.entries_of(con), "settings": self.settings_of(con),
                    "specialDays": self.days_of(con), "version": self.version_of(con)}

    def save_day(self, obj):
        ident = valid_id(obj.get("id"))
        fields = day_fields(obj)
        with self.connect(True) as con:
            if obj.get("rev") is None:
                changed = con.execute("INSERT OR IGNORE INTO special_days(id,name,date,repeat) VALUES(?,?,?,?)",
                                      (ident, *fields)).rowcount
            else:
                changed = con.execute("UPDATE special_days SET name=?,date=?,repeat=?,rev=rev+1 WHERE id=? AND rev=?",
                                      (*fields, ident, obj["rev"])).rowcount
            if not changed:
                raise Problem("这个日子已被其他人修改，请重新打开后查看。", 409)
            self.bump(con)

    def delete_day(self, obj):
        ident = valid_id(obj.get("id"))
        with self.connect(True) as con:
            if not con.execute("DELETE FROM special_days WHERE id=? AND rev=?", (ident,obj.get("rev"))).rowcount:
                raise Problem("这个日子已变更，请重新打开后查看。", 409)
            self.bump(con)

    def settings(self, values):
        values = clean_settings(values)
        with self.connect(True) as con:
            con.executemany("INSERT OR REPLACE INTO config VALUES(?,?)", values.items())
            self.bump(con)

    @staticmethod
    def current(con, ident, expected):
        row = con.execute("SELECT rev FROM entries WHERE id=?", (ident,)).fetchone()
        if not row:
            raise Problem("这篇手记已被删除。", 404)
        if row[0] != expected:
            raise Problem("这篇手记刚在另一台设备上改过。当前文字仍在编辑框中，请复制需要的内容，再重新打开手记。", 409)

    @staticmethod
    def add_photo(con, pid, ident, pos, photo):
        con.execute("INSERT INTO photos(id,entry_id,pos,name,mime,original,display,thumb) "
                    "VALUES(?,?,?,?,?,?,?,?)", (pid, ident, pos, *photo))

    def save(self, meta, files):
        ident = valid_id(meta.get("id"))
        keep = meta.get("keep", [])
        if not isinstance(keep, list) or len(keep) + len(files) > MAX_PHOTOS:
            raise Problem("每篇手记最多可以放 12 张照片。")
        keep = [valid_id(pid) for pid in keep]
        if len(set(keep)) != len(keep):
            raise Problem("照片列表中有重复的编号。")
        if sum(len(data) for _, data in files) > MAX_NEW:
            raise Problem("一次新增的照片总计最多 96 MB。", 413)
        fields = entry_fields(meta, bool(keep or files))
        prepared = [prepare_photo(data, name) for name, data in files]
        with self.connect(True) as con:
            if meta.get("rev") is None:
                if keep or con.execute("SELECT 1 FROM entries WHERE id=?", (ident,)).fetchone():
                    raise Problem("这篇手记已经存在，请刷新后查看。", 409)
                con.execute("INSERT INTO entries(id,at,title,body,category,place) VALUES(?,?,?,?,?,?)",
                            (ident, *fields))
            else:
                self.current(con, ident, meta["rev"])
                old = {r[0] for r in con.execute("SELECT id FROM photos WHERE entry_id=?", (ident,))}
                if not set(keep) <= old:
                    raise Problem("照片和手记不匹配。")
                con.executemany("DELETE FROM photos WHERE id=?", [(p,) for p in old - set(keep)])
                con.executemany("UPDATE photos SET pos=? WHERE id=?", enumerate(keep))
                con.execute("UPDATE entries SET at=?,title=?,body=?,category=?,place=?,rev=rev+1 WHERE id=?",
                            (*fields, ident))
            for pos, photo in enumerate(prepared, len(keep)):
                self.add_photo(con, uuid.uuid4().hex, ident, pos, photo)
            if PRODUCT["family"] and "people" in meta:
                self.set_people(con, ident, meta["people"])
            self.bump(con)
        return ident

    def delete(self, meta):
        ident = valid_id(meta.get("id"))
        with self.connect(True) as con:
            self.current(con, ident, meta.get("rev"))
            con.execute("DELETE FROM entries WHERE id=?", (ident,))
            self.bump(con)

    def favorite(self, meta):
        ident = valid_id(meta.get("id"))
        if not isinstance(meta.get("value"), bool):
            raise Problem("珍藏状态无效。")
        with self.connect(True) as con:
            if not con.execute("UPDATE entries SET favorite=? WHERE id=?", (int(meta["value"]), ident)).rowcount:
                raise Problem("这篇手记已被删除。", 404)
            self.bump(con)

    def photo(self, pid, size):
        valid_id(pid)
        if size not in ("thumb", "display", "original"):
            raise Problem("没有找到这张照片。", 404)
        with self.connect() as con:
            row = con.execute(f"SELECT {size},mime,name FROM photos WHERE id=?", (pid,)).fetchone()
            if not row:
                raise Problem("没有找到这张照片。", 404)
            return row[0], row[1] if size == "original" else "image/jpeg", row[2]

    def backup(self, target):
        with self.connect() as con, zipfile.ZipFile(target, "w", allowZip64=True) as z:
            con.execute("BEGIN")
            days = self.days_of(con)
            manifest = {"format": PRODUCT["id"], "version": 2 if days or PRODUCT["family"] else 1,
                        "settings": self.settings_of(con), "entries": self.entries_of(con), "specialDays": days}
            z.writestr("journal.json", json.dumps(manifest, ensure_ascii=False), zipfile.ZIP_DEFLATED)
            for row in con.execute("SELECT rowid,id FROM photos"):
                with con.blobopen("photos", "original", row[0], readonly=True) as blob:
                    with z.open("photos/" + row[1], "w", force_zip64=True) as out:
                        shutil.copyfileobj(blob, out, 1024**2)

    def restore(self, stream):
        try:
            with zipfile.ZipFile(stream) as z, self.connect(True) as con:
                info = z.getinfo("journal.json")
                if info.file_size > 128 * 1024**2:
                    raise Problem("备份的文字目录过大。")
                manifest = json.loads(z.read(info))
                if (not isinstance(manifest, dict) or manifest.get("format") != PRODUCT["id"]
                        or manifest.get("version") not in (1, 2) or not isinstance(manifest.get("entries"), list)
                        or not isinstance(manifest.get("specialDays", []), list)):
                    raise Problem("请选择由" + PRODUCT["name"] + "导出的兼容 ZIP 备份。")
                settings = clean_settings(manifest.get("settings", {}))
                empty = not con.execute("SELECT 1 FROM entries LIMIT 1").fetchone()
                adopt = empty and not con.execute("SELECT 1 FROM special_days LIMIT 1").fetchone() and self.settings_of(con) == DEFAULTS
                added = skipped = 0
                for item in manifest["entries"]:
                    ident = valid_id(item["id"])
                    if con.execute("SELECT 1 FROM entries WHERE id=?", (ident,)).fetchone():
                        skipped += 1
                        continue
                    photos = item.get("photos", [])
                    if not isinstance(photos, list) or len(photos) > MAX_PHOTOS:
                        raise Problem("备份中的照片列表无效。")
                    fields = entry_fields(item, bool(photos))
                    con.execute("INSERT INTO entries(id,at,title,body,category,place,favorite) "
                                "VALUES(?,?,?,?,?,?,?)", (ident, *fields, int(bool(item.get("favorite")))))
                    if PRODUCT["family"]:
                        self.set_people(con, ident, item.get("people", []))
                    for pos, ph in enumerate(photos):
                        pid = valid_id(ph["id"])
                        info = z.getinfo("photos/" + pid)
                        if info.file_size > MAX_PHOTO:
                            raise Problem("备份里有照片超过单张大小限制。")
                        photo = prepare_photo(z.read(info), ph.get("name"))
                        self.add_photo(con, pid, ident, pos, photo)
                    added += 1
                added_days = skipped_days = 0
                for day in manifest.get("specialDays", []):
                    day_id = valid_id(day["id"])
                    values = day_fields(day)
                    if con.execute("INSERT OR IGNORE INTO special_days(id,name,date,repeat) VALUES(?,?,?,?)",
                                   (day_id,*values)).rowcount:
                        added_days += 1
                    else:
                        skipped_days += 1
                if adopt:
                    con.executemany("INSERT OR REPLACE INTO config VALUES(?,?)", settings.items())
                if added or added_days or adopt:
                    self.bump(con)
                result = {"added": added, "skipped": skipped}
                if added_days or skipped_days:
                    result.update(addedDays=added_days, skippedDays=skipped_days)
                return result
        except (zipfile.BadZipFile, KeyError, ValueError, TypeError, AttributeError,
                RuntimeError, NotImplementedError, sqlite3.IntegrityError):
            raise Problem("备份内容不完整或格式不正确。本次导入已取消。")
