#!/usr/bin/env python3
"""Local Python backend server for Fitness Tracker (port 8765).

Supports:
- Static file serving from the repository root
- GET  /api/ping
- POST /api/user/create
- GET  /api/user/<id>
- PUT  /api/user/<id>
- POST /api/user/<id>/rename
- POST /api/exercises/apply-edits  (bakes exerciseNotes, deletedRefs, resourceEdits into data/exercises.json & data/exercises.js)
"""

import json
import os
import re
import secrets
import string
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
USERDATA_DIR = ROOT_DIR / "userdata"
EXERCISES_JSON_PATH = DATA_DIR / "exercises.json"
EXERCISES_JS_PATH = DATA_DIR / "exercises.js"

USER_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{6,16}$")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8765"))

_FILE_LOCK = threading.Lock()


def _atomic_write_text(path: Path, text: str) -> None:
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp_path, path)


def _generate_user_id(length: int = 8) -> str:
    alphabet = string.ascii_letters + string.digits
    USERDATA_DIR.mkdir(parents=True, exist_ok=True)
    for _ in range(100):
        uid = "".join(secrets.choice(alphabet) for _ in range(length))
        if not (USERDATA_DIR / f"{uid}.json").exists():
            return uid
    raise RuntimeError("Không thể tạo mã userdata mới.")


def _apply_exercise_edits(payload: dict) -> dict:
    exercise_notes = payload.get("exerciseNotes") or {}
    deleted_refs = payload.get("deletedRefs") or {}
    resource_edits = payload.get("resourceEdits") or {}

    if not isinstance(exercise_notes, dict) or not isinstance(deleted_refs, dict) or not isinstance(resource_edits, dict):
        raise ValueError("Dữ liệu chỉnh sửa không hợp lệ.")

    with _FILE_LOCK:
        if not EXERCISES_JSON_PATH.exists():
            raise FileNotFoundError(f"Không tìm thấy {EXERCISES_JSON_PATH}")

        with open(EXERCISES_JSON_PATH, "r", encoding="utf-8") as f:
            db = json.load(f)

        stats = {
            "notesApplied": 0,
            "deletedYoutube": 0,
            "deletedResources": 0,
            "resourceEditsApplied": 0,
        }

        for ex in db.get("exercises", []):
            ex_id = ex.get("id")
            if not ex_id:
                continue

            if ex_id in exercise_notes and isinstance(exercise_notes[ex_id], str):
                new_desc = exercise_notes[ex_id].strip()
                if new_desc and new_desc != (ex.get("description") or "").strip():
                    ex["description"] = exercise_notes[ex_id]
                    stats["notesApplied"] += 1

            del_entry = deleted_refs.get(ex_id)
            if isinstance(del_entry, dict) and isinstance(ex.get("refs"), dict):
                del_yt = set(del_entry.get("youtube") or [])
                if del_yt and isinstance(ex["refs"].get("youtube"), list):
                    before = len(ex["refs"]["youtube"])
                    ex["refs"]["youtube"] = [
                        v for v in ex["refs"]["youtube"] if v.get("url") not in del_yt
                    ]
                    stats["deletedYoutube"] += before - len(ex["refs"]["youtube"])

                del_res = set(del_entry.get("resources") or [])
                if del_res and isinstance(ex["refs"].get("resources"), list):
                    before = len(ex["refs"]["resources"])
                    ex["refs"]["resources"] = [
                        r for r in ex["refs"]["resources"] if r.get("url") not in del_res
                    ]
                    stats["deletedResources"] += before - len(ex["refs"]["resources"])

        if resource_edits:
            articles = db.setdefault("resourceArticles", {})
            for url, edit in resource_edits.items():
                if not isinstance(edit, dict):
                    continue
                target = articles.setdefault(url, {"summary": [], "fullTranslation": ""})
                changed = False
                if isinstance(edit.get("summary"), list):
                    target["summary"] = edit["summary"]
                    changed = True
                if isinstance(edit.get("fullTranslation"), str):
                    target["fullTranslation"] = edit["fullTranslation"]
                    changed = True
                if changed:
                    stats["resourceEditsApplied"] += 1

        json_text = json.dumps(db, ensure_ascii=False, indent=2) + "\n"
        js_text = "window.EXERCISES_DATA = " + json.dumps(db, ensure_ascii=False) + ";\n"

        _atomic_write_text(EXERCISES_JSON_PATH, json_text)
        _atomic_write_text(EXERCISES_JS_PATH, js_text)

    return stats


class FitnessHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def _send_cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, status: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self) -> None:
        path = unquote(urlparse(self.path).path)
        if path == "/api/ping":
            self._send_json(200, {"ok": True})
            return

        if path.startswith("/api/user/"):
            uid = path[len("/api/user/"):].strip("/")
            if not USER_ID_RE.match(uid):
                self._send_json(400, {"ok": False, "error": "Mã userdata không hợp lệ."})
                return
            user_file = USERDATA_DIR / f"{uid}.json"
            if not user_file.exists():
                self._send_json(404, {"ok": False, "error": f"Không tìm thấy userdata '{uid}'."})
                return
            try:
                with open(user_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                self._send_json(200, {"ok": True, "id": uid, "data": data})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        super().do_GET()

    def do_PUT(self) -> None:
        path = unquote(urlparse(self.path).path)
        if path.startswith("/api/user/"):
            uid = path[len("/api/user/"):].strip("/")
            if not USER_ID_RE.match(uid):
                self._send_json(400, {"ok": False, "error": "Mã userdata không hợp lệ."})
                return
            try:
                body = self._read_json_body()
                data = body.get("data") if isinstance(body, dict) and "data" in body else body
                USERDATA_DIR.mkdir(parents=True, exist_ok=True)
                with _FILE_LOCK:
                    _atomic_write_text(
                        USERDATA_DIR / f"{uid}.json",
                        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                    )
                self._send_json(200, {"ok": True})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        path = unquote(urlparse(self.path).path)

        if path == "/api/user/create":
            try:
                body = self._read_json_body()
                data = body.get("data") if isinstance(body, dict) and "data" in body else {}
                with _FILE_LOCK:
                    uid = _generate_user_id()
                    _atomic_write_text(
                        USERDATA_DIR / f"{uid}.json",
                        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                    )
                self._send_json(200, {"ok": True, "id": uid, "data": data})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path.startswith("/api/user/") and path.endswith("/rename"):
            old_uid = path[len("/api/user/"):-len("/rename")].strip("/")
            if not USER_ID_RE.match(old_uid):
                self._send_json(400, {"ok": False, "error": "Mã userdata cũ không hợp lệ."})
                return
            try:
                body = self._read_json_body()
                new_uid = str((body or {}).get("newId") or "").strip()
                if not USER_ID_RE.match(new_uid):
                    self._send_json(400, {"ok": False, "error": "Tên mới phải dài 6-16 ký tự (a-z, A-Z, 0-9, -, _)."})
                    return
                with _FILE_LOCK:
                    old_file = USERDATA_DIR / f"{old_uid}.json"
                    new_file = USERDATA_DIR / f"{new_uid}.json"
                    if not old_file.exists():
                        self._send_json(404, {"ok": False, "error": "Không tìm thấy userdata hiện tại."})
                        return
                    if new_uid != old_uid and new_file.exists():
                        self._send_json(409, {"ok": False, "error": f"Tên '{new_uid}' đã tồn tại."})
                        return
                    if new_uid != old_uid:
                        os.replace(old_file, new_file)
                self._send_json(200, {"ok": True, "id": new_uid})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path == "/api/exercises/apply-edits":
            try:
                body = self._read_json_body()
                stats = _apply_exercise_edits(body if isinstance(body, dict) else {})
                self._send_json(200, {"ok": True, "stats": stats})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})


def main() -> None:
    USERDATA_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), FitnessHandler)
    print(f"Fitness Tracker local server running at http://{HOST}:{PORT}/fitness_tracker.html")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
