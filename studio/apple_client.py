"""Private, fixed-scope reporting adapter. Never return credentials or signed links to consumers."""

import base64
import datetime as dt
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time
import urllib.parse as url
import urllib.request as http
import urllib.error as errors

APP = "6822230720"
BUNDLE = "com.maksym1503.veil"
ROOT = Path.home() / ".config/veil-apple"
API = "https://api.appstoreconnect.apple.com"
TYPES = ("ONGOING", "ONE_TIME_SNAPSHOT")
LIMIT = 20_000_000


class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def secure(path, directory=False):
    mode = path.lstat()
    if (
        mode.st_uid != os.getuid()
        or mode.st_mode & 0o077
        or not (
            stat.S_ISDIR(mode.st_mode)
            if directory
            else stat.S_ISREG(mode.st_mode)
            and mode.st_nlink == 1
            and mode.st_size < 4096
        )
    ):
        raise PermissionError("Unsafe credential permissions")


def credentials(folder):
    secure(folder, True)

    def read(name, pattern):
        f = folder / name
        secure(f)
        v = f.read_text().strip()
        if not re.fullmatch(pattern, v):
            raise ValueError("Invalid reporting configuration")
        return v

    key = read("key_id", "[A-Z0-9]{10}")
    issuer = read("issuer_id", "(?i)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
    vendor = read("vendor_number", "[0-9]{6,12}")
    p = folder / ("AuthKey_" + key + ".p8")
    secure(p)
    return key, issuer, vendor, p


def enc(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token(key, issuer, path):
    # Use Node's standard crypto provider. Neither key nor JWT appears in exec arguments.
    now = int(time.time())
    head = {"alg": "ES256", "kid": key, "typ": "JWT"}
    claims = {
        "iss": issuer,
        "iat": now - 10,
        "exp": now + 600,
        "aud": "appstoreconnect-v1",
    }
    raw = ".".join(
        enc(json.dumps(x, separators=(",", ":")).encode()) for x in (head, claims)
    )
    code = """const c=require("node:crypto"),fs=require("node:fs");
    const [input,pem]=JSON.parse(fs.readFileSync(0,'utf8'));
    const key=c.createPrivateKey(pem);
    if(key.asymmetricKeyDetails.namedCurve!=='prime256v1')process.exit(1);
    process.stdout.write(c.sign('sha256',Buffer.from(input),{key,dsaEncoding:'ieee-p1363'}));"""
    node = next(
        (
            x
            for x in ("/usr/local/bin/node", "/opt/homebrew/bin/node")
            if Path(x).exists()
        ),
        None,
    )
    if not node:
        raise ValueError("Node unavailable")
    res = subprocess.run(
        [node, "-e", code],
        input=json.dumps([raw, path.read_text()]).encode(),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=8,
        env={},
        cwd="/",
    )
    if res.returncode or len(res.stdout) != 64:
        raise ValueError("Invalid Apple key")
    return raw + "." + enc(res.stdout)


class Client:
    def __init__(self, setup=False):
        self.setup = setup
        self.folder = ROOT
        if not setup:
            reporting = ROOT / "reports"
            try:
                reporting.lstat()
            except FileNotFoundError:
                pass
            else:
                secure(reporting, True)
                self.folder = reporting
        self._refresh()
        self.http = http.build_opener(http.ProxyHandler({}), NoRedirect())
        app = self._json("/v1/apps/" + APP, {"fields[apps]": "bundleId"})["data"]
        if app.get("id") != APP or app.get("attributes", {}).get("bundleId") != BUNDLE:
            raise PermissionError("Wrong app")

    def _refresh(self):
        key, issuer, self.vendor, path = credentials(self.folder)
        self.bearer = token(key, issuer, path)
        self.created = time.monotonic()

    def _fetch(self, link, *, external=False, body=None):
        headers = {
            "Accept-Encoding": "identity",
            "Accept": (
                "*/*"
                if external
                else (
                    "application/a-gzip"
                    if link.startswith(
                        (API + "/v1/salesReports?", API + "/v1/financeReports?")
                    )
                    else "application/json"
                )
            ),
        }
        if not external:
            if time.monotonic() - self.created > 450:
                self._refresh()
            headers["Authorization"] = "Bearer " + self.bearer
        if body:
            headers["Content-Type"] = "application/json"
        req = http.Request(link, data=body, headers=headers)
        try:
            with self.http.open(req, timeout=22) as r:
                data = r.read(LIMIT + 1)
                if len(data) > LIMIT:
                    raise ValueError("Report too large")
                return data
        except errors.HTTPError as e:
            if e.code in (401, 403):
                raise PermissionError("Provider denied access") from None
            if e.code in (400, 404):
                # Translate only known business states. Never retain error response bodies.
                detail = e.read(16384).lower()
                if b"invalid vendor number" in detail:
                    raise ValueError("Vendor rejected") from None
                if b"there were no sales" in detail:
                    raise FileNotFoundError("No sales") from None
                if e.code == 404:
                    raise FileNotFoundError("No report") from None
            raise ValueError("Provider status " + str(e.code)) from None
        except (OSError, errors.URLError, TimeoutError):
            raise ValueError("Provider unavailable") from None

    def _json(self, path, params=None):
        return json.loads(
            self._fetch(
                API + path + ("?" + url.urlencode(params, doseq=True) if params else "")
            )
        )

    def get(self, path, params=None):
        if not re.fullmatch(
            r"/v1/(?:apps/"
            + APP
            + r"/analyticsReportRequests|analyticsReportRequests/[A-Za-z0-9_-]+/reports|analyticsReports/[A-Za-z0-9_-]+/instances|analyticsReportInstances/[A-Za-z0-9_-]+/segments)",
            path,
        ):
            raise ValueError("Unsupported report route")
        result = self._json(path, params)
        page = result
        for _ in range(50):
            nxt = page.get("links", {}).get("next")
            if not nxt:
                result.pop("links", None)
                return result
            if not nxt.startswith(API + path + "?"):
                raise ValueError("Unexpected pagination")
            page = json.loads(self._fetch(nxt))
            result["data"].extend(page["data"])
        raise ValueError("Incomplete pagination")

    def segment(self, link):
        part = url.urlsplit(link)
        if (
            part.scheme != "https"
            or part.username
            or part.password
            or part.port not in (443, None)
            or not (part.hostname or "").endswith(
                (".apple.com", ".icloud.com", ".mzstatic.com")
            )
        ):
            raise ValueError("Untrusted segment host")
        return self._fetch(link, external=True)

    def sales(self, kind, subtype, frequency, date, version=None):
        if kind not in (
            "SALES",
            "SUBSCRIPTION",
            "SUBSCRIPTION_EVENT",
        ) or frequency not in ("DAILY", "WEEKLY", "MONTHLY", "YEARLY"):
            raise ValueError("Unsupported sales report")
        args = dict(
            vendorNumber=self.vendor,
            reportType=kind,
            reportSubType=subtype,
            frequency=frequency,
            reportDate=date,
            version=version,
        )
        return self._fetch(
            API
            + "/v1/salesReports?"
            + url.urlencode({"filter[" + k + "]": v for k, v in args.items() if v})
        )

    def finance(self, region, month):
        return self._fetch(
            API
            + "/v1/financeReports?"
            + url.urlencode(
                {
                    "filter[vendorNumber]": self.vendor,
                    "filter[reportType]": "FINANCIAL",
                    "filter[regionCode]": region,
                    "filter[reportDate]": month,
                }
            )
        )

    def requests(self):
        return self.get("/v1/apps/" + APP + "/analyticsReportRequests")["data"]

    def create(self, kind):
        if not self.setup or kind not in TYPES:
            raise PermissionError("Setup required")
        data = {
            "type": "analyticsReportRequests",
            "attributes": {"accessType": kind},
            "relationships": {"app": {"data": {"type": "apps", "id": APP}}},
        }
        return json.loads(
            self._fetch(
                API + "/v1/analyticsReportRequests",
                body=json.dumps({"data": data}).encode(),
            )
        )["data"]


def configure(db, client):
    from actions import get, put
    from memory import now

    for kind in TYPES:
        existing = [
            x for x in client.requests() if x["attributes"]["accessType"] == kind
        ]
        key = "apple-request:" + kind
        prior = get(db, key, None)
        if not existing:
            # Unknown POST outcomes require reconciliation. Never repeat a possibly sent request.
            if prior:
                raise ValueError(
                    "Unconfirmed request. Reconcile with Apple before retry."
                )
            with db:
                put(db, key, dict(state="Attempted", at=now()))
            result = client.create(kind)
            if result["attributes"]["accessType"] != kind:
                raise ValueError("Unexpected report type")
            existing = [result]
        with db:
            put(
                db,
                key,
                dict(state="Registered", at=now(), ids=[r["id"] for r in existing]),
            )
    return [x["attributes"]["accessType"] for x in client.requests()]


if __name__ == "__main__":
    import sys, fcntl
    from memory import HOME, connect

    if sys.argv[1:] != ["setup"]:
        sys.exit("Only the explicit setup operation is supported.")
    db = connect()
    try:
        with (HOME / "calendar.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            print("Veil · verified requests", configure(db, Client(setup=True)))
    except Exception as e:
        sys.exit(
            "Apple setup incomplete · "
            + type(e).__name__
            + " · reconcile before retry."
        )
