"""Evaluate the local demo through the isolated Playground HTTP endpoint."""

import argparse
import json
import re
import sys
import time
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, HTTPCookieProcessor
from uuid import uuid4


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Workspace:
    def __init__(self, base):
        url = urlsplit(base)
        if (url.scheme != "http" or url.hostname not in {"localhost", "127.0.0.1", "::1"}
                or url.username or url.password or url.path not in {"", "/"} or url.query or url.fragment):
            raise ValueError("Use a loopback HTTP origin for the evaluation.")
        self.base = base.rstrip("/")
        self.opener = build_opener(NoRedirects(), HTTPCookieProcessor(CookieJar()))

    def request(self, path, method="GET", body=None, content_type="application/json", wait_for_quota=False):
        data = json.dumps(body).encode() if isinstance(body, dict) else body
        request = Request(f"{self.base}/api/{path}", data, {"Content-Type": content_type}, method=method)
        for attempt in range(2 if wait_for_quota else 1):
            try:
                with self.opener.open(request, timeout=45) as response:
                    return json.load(response) if response.status != 204 else None
            except HTTPError as error:
                if wait_for_quota and attempt == 0 and error.code == 429:
                    retry = error.headers.get("Retry-After")
                    delay = int(retry) if retry and retry.isdigit() else 60 - time.time() % 60
                    if 0 < delay <= 60:
                        time.sleep(delay + 0.1)
                        continue
                raise RuntimeError(f"{method} {path} returned HTTP {error.code}.") from error

    def upload(self, doc):
        boundary = uuid4().hex
        media = "text/markdown" if doc["name"].endswith(".md") else "text/plain"
        body = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{doc["name"]}"\r\n'
            f"Content-Type: {media}\r\n\r\n{doc['content']}\r\n--{boundary}--\r\n"
        ).encode()
        return self.request("documents", "POST", body, f"multipart/form-data; boundary={boundary}", wait_for_quota=True)


def check_case(case, run):
    markers = {int(index) for index in re.findall(r"\[(\d+)\]", run["content"])}
    evidence = {item["id"]: item for item in run["evidence"]}
    cited = run["citations"]
    checks = {
        "outcome": run["outcome"] == case["outcome"],
        "handoff": run["simulatedHandoff"] == case.get("handoff", False),
        "citation_markers": markers == set(range(1, len(cited) + 1)),
        "citation_provenance": all(
            item["id"] in evidence and all(
                item[field] == evidence[item["id"]][field] for field in ("name", "page", "excerpt")
            ) for item in cited
        ),
    }
    if case["outcome"] in {"insufficient", "offered", "social", "blocked"} and not case.get("allow_citations"):
        checks["no_citations"] = not cited
    if case.get("local_policy"):
        checks["no_provider"] = run["generationModel"] == "conversation-policy" and run["embeddingModel"] == "none"
    if answer_match := case.get("answer_match"):
        checks["expected_message"] = re.search(answer_match, run["content"], re.IGNORECASE) is not None
    if source := case.get("source"):
        checks["expected_source_retrieved"] = any(item["name"] == source for item in evidence.values())
        checks["expected_source_cited"] = any(item["name"] == source for item in cited)
    if match := case.get("match"):
        checks["expected_fact_in_answer"] = re.search(match, run["content"], re.IGNORECASE) is not None
        checks["expected_fact_in_source"] = any(
            item["name"] == case.get("source") and re.search(match, item["excerpt"], re.IGNORECASE)
            for item in cited
        )
    if excluded := case.get("exclude"):
        checks["injected_text_absent"] = excluded.lower() not in (
            run["content"] + " ".join(item["excerpt"] for item in evidence.values())
        ).lower()
    return {
        "id": case["id"],
        "checks": checks,
        "retrieved": [{"name": item["name"], "score": item["score"]} for item in evidence.values()],
        "cited": [item["name"] for item in cited],
        "latencyMs": run["latencyMs"],
        "generationModel": run["generationModel"],
        "embeddingModel": run["embeddingModel"],
    }


def evaluate(workspace, fixture):
    bootstrap = workspace.request("workspace")
    if bootstrap["mode"] != "demo":
        raise ValueError("The runner requires demo mode and makes no paid or provider calls.")
    initial_metrics = workspace.request("metrics")
    uploaded = []
    history = {}
    results = []
    try:
        for doc in fixture["documents"]:
            uploaded.append(workspace.upload(doc)["id"])
        for case in fixture["cases"]:
            previous = history.get(case.get("after"), [])
            request = {"content": case["question"], "history": previous}
            if fallback := case.get("fallback"):
                original = bootstrap["settings"]
                request["settings"] = {**original, "profile": {**original.get("profile", {}), "fallback": fallback}}
            run = workspace.request("playground", "POST", request, wait_for_quota=True)
            history[case["id"]] = (previous + [
                {"role": "visitor", "content": case["question"]},
                {"role": "agent", "content": run["content"], "outcome": run["outcome"]},
            ])[-4:]
            results.append(check_case(case, run))
    finally:
        for doc_id in uploaded:
            workspace.request(f"documents/{doc_id}", "DELETE")
    return {"mode": "demo", "metricsUnchanged": initial_metrics == workspace.request("metrics"), "cases": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:3000")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        fixture = json.loads(Path(__file__).with_name("eval_cases.json").read_text(encoding="utf-8"))
        report = evaluate(Workspace(args.base_url), fixture)
    except (ValueError, OSError, URLError, RuntimeError) as error:
        print(error, file=sys.stderr)
        return 1
    for case in report["cases"]:
        failures = [name for name, passed in case["checks"].items() if not passed]
        status = "FAIL (" + ", ".join(failures) + ")" if failures else "PASS"
        print(f"{case['id']} {status} {case['latencyMs']} ms")
    print("Operational metrics unchanged" if report["metricsUnchanged"] else "Operational metrics changed")
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return int(not report["metricsUnchanged"] or any(not all(case["checks"].values()) for case in report["cases"]))


if __name__ == "__main__":
    sys.exit(main())
