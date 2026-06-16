import json
import re
import sys
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import parse_qs, quote_plus, unquote, urlparse


class DuckDuckGoResultParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.results = []
        self.current = None
        self.capture = None

    def handle_starttag(self, tag, attrs):
        attrs_dict = dict(attrs)
        class_name = attrs_dict.get("class", "")
        if tag == "a" and "result__a" in class_name:
            self.current = {"title": "", "url": attrs_dict.get("href", ""), "snippet": ""}
            self.capture = "title"
        elif self.current is not None and "result__snippet" in class_name:
            self.capture = "snippet"

    def handle_data(self, data):
        if self.current is not None and self.capture:
            self.current[self.capture] += data

    def handle_endtag(self, tag):
        if self.current is not None and self.capture == "title" and tag == "a":
            self.capture = None
            return
        if self.current is not None and tag in {"div", "a"}:
            title = clean_text(self.current.get("title"))
            url = resolve_duckduckgo_url(self.current.get("url"))
            if title and url:
                self.results.append({
                    "title": title,
                    "url": url,
                    "snippet": clean_text(self.current.get("snippet")),
                    "source": source_name_from_url(url),
                    "publishedAt": "",
                })
            self.current = None
            self.capture = None


def clean_text(value):
    return re.sub(r"\s+", " ", str(value or "")).strip()


def resolve_duckduckgo_url(value):
    raw = str(value or "").strip()
    if not raw:
        return ""
    try:
        parsed = urlparse(raw)
        query = parse_qs(parsed.query)
        if "uddg" in query and query["uddg"]:
            return unquote(query["uddg"][0])
    except Exception:
        return raw
    return raw


def source_name_from_url(value):
    try:
        host = urlparse(value).netloc.replace("www.", "")
        return f"Scrapling · {host}" if host else "Scrapling"
    except Exception:
        return "Scrapling"


def infer_symbol_result(text, url):
    haystack = clean_text(text)
    symbol_match = re.search(r"\b([A-Z]{1,5}|[0-9]{4,6})(?:\.(TW|TWO))?\b", haystack)
    if not symbol_match:
        return None
    symbol = symbol_match.group(1).upper()
    suffix = symbol_match.group(2)
    market = "tw" if symbol.isdigit() or suffix in {"TW", "TWO"} else "us"
    yahoo_symbol = f"{symbol}.{suffix or 'TW'}" if market == "tw" and not symbol.endswith((".TW", ".TWO")) else symbol
    name = re.sub(r"\b[A-Z]{1,5}\b|\b[0-9]{4,6}(?:\.(?:TW|TWO))?\b", "", haystack).strip(" -｜|:：")
    return {
        "symbol": symbol,
        "yahooSymbol": yahoo_symbol,
        "name": name[:80] or symbol,
        "market": market,
        "exchange": "TWSE" if yahoo_symbol.endswith(".TW") else "",
        "type": "EQUITY",
        "sector": "",
        "url": url,
    }


def load_input():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw or "{}")
    except json.JSONDecodeError as error:
        return {}, {"status": "error", "error": f"stdin JSON 解析失敗：{error}"}
    return payload, {}


def emit(status, results=None, diagnostics=None):
    print(json.dumps({
        "source": "Scrapling",
        "status": status,
        "results": results or [],
        "diagnostics": diagnostics or {},
    }, ensure_ascii=False))


def main():
    payload, input_error = load_input()
    if input_error:
        emit("error", diagnostics=input_error)
        return 0

    try:
        from scrapling.fetchers import Fetcher
    except Exception as error:
        emit("unavailable", diagnostics={
            "status": "unavailable",
            "error": f"Scrapling is not installed or cannot be imported: {error}",
        })
        return 0

    query = clean_text(payload.get("query"))
    mode = clean_text(payload.get("mode")) or "news"
    symbol = clean_text(payload.get("symbol"))
    name = clean_text(payload.get("name"))
    market = clean_text(payload.get("market")) or "tw"
    limit = max(1, min(int(payload.get("limit") or 6), 12))
    days = max(1, min(int(payload.get("days") or 14), 30))
    if not query:
        query = f"{symbol} {name} 股票 新聞 最新" if market == "tw" else f"{symbol} {name} stock news latest"

    search_url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}&kl=tw-tzh&df=w"
    diagnostics = {
        "status": "ok",
        "query": query,
        "days": days,
        "searchedAt": datetime.now(timezone.utc).isoformat(),
    }

    try:
        page = Fetcher.get(search_url, headers={
            "User-Agent": "Mozilla/5.0 Project-Golem-Scrapling/1.0",
            "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.6,en;q=0.4",
        })
        html = str(page.body) if hasattr(page, "body") else str(page)
        parser = DuckDuckGoResultParser()
        parser.feed(html)
        if mode == "symbol-search":
            seen = set()
            symbol_results = []
            for item in parser.results:
                candidate = infer_symbol_result(f"{item.get('title', '')} {item.get('snippet', '')}", item.get("url", ""))
                if not candidate or candidate["yahooSymbol"] in seen:
                    continue
                seen.add(candidate["yahooSymbol"])
                symbol_results.append(candidate)
                if len(symbol_results) >= limit:
                    break
            emit("ok", symbol_results, diagnostics)
        else:
            emit("ok", parser.results[:limit], diagnostics)
        return 0
    except Exception as error:
        emit("error", diagnostics={**diagnostics, "error": str(error)})
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
