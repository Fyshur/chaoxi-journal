"""Generate an offline RFC 5545 snapshot of the journal's all-day occasions."""
from datetime import datetime, timezone

from product import PRODUCT


def text_value(value):
    return (value.replace("\\", "\\\\").replace("\r\n", "\n").replace("\r", "\n")
            .replace("\n", "\\n").replace(";", "\\;").replace(",", "\\,"))


def folded(line):
    segment = bytearray()
    for char in line:
        encoded = char.encode("utf-8")
        if len(segment) + len(encoded) > 75:
            yield bytes(segment)
            segment = bytearray(b" ")
        segment.extend(encoded)
    yield bytes(segment)


def calendar_bytes(days):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0",
             "PRODID:-//" + PRODUCT["id"] + "//Journal Calendar//ZH-CN",
             "CALSCALE:GREGORIAN", "X-WR-CALNAME:" + text_value(PRODUCT["name"])]
    for day in days:
        lines.extend(["BEGIN:VEVENT", "UID:" + day["id"] + "@" + PRODUCT["id"] + ".local",
                      "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + day["date"].replace("-", ""),
                      "SUMMARY:" + text_value(day["name"])])
        if day["repeat"] == "yearly":
            lines.append("RRULE:FREQ=YEARLY")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return b"\r\n".join(part for line in lines for part in folded(line)) + b"\r\n"
