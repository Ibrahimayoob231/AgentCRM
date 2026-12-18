import smtplib

from app import agent, emailer
from app.config import settings
from app.security import throttle


# ----------------------------------------------------------------- auth
def test_register_login_logout_cycle(make_client):
    from tests.helpers import Client
    from app.main import app
    c = make_client()
    assert c.get("/api/auth/me").json()["email"] == c.email
    c.post("/api/auth/logout")
    assert c.get("/api/auth/me").status_code == 401
    r = c.post("/api/auth/login", json=dict(email=c.email.upper(), password="correct-horse-9"))
    assert r.status_code == 200 and c.get("/api/auth/me").status_code == 200


def test_unauthenticated_requests_are_rejected():
    from tests.helpers import Client
    from app.main import app
    c = Client(app)
    for path in ("/api/contacts", "/api/deals", "/api/dashboard", "/api/actions", "/api/tasks"):
        assert c.get(path).status_code == 401, path


def test_duplicate_email_and_weak_password(make_client, client):
    from tests.helpers import Client
    from app.main import app
    c = Client(app)
    assert c.post("/api/auth/register", json=dict(name="X", email=client.email, password="longenough1")).status_code == 409
    assert c.post("/api/auth/register", json=dict(name="X", email="new@corp.in", password="short")).status_code == 422


def test_wrong_password_then_lockout(client):
    from tests.helpers import Client
    from app.main import app
    c = Client(app)
    for _ in range(5):
        assert c.post("/api/auth/login", json=dict(email=client.email, password="nope-nope")).status_code == 401
    # even the right password is refused while locked
    assert c.post("/api/auth/login", json=dict(email=client.email, password="correct-horse-9")).status_code == 429
    throttle.fails.clear()


def test_cookie_session_needs_csrf_header(client):
    from fastapi.testclient import TestClient
    from app.main import app
    raw = TestClient(app, cookies=client.cookies)  # same session cookie, but no X-Requested-With header
    assert raw.get("/api/contacts").status_code == 200
    assert raw.post("/api/contacts", json=dict(name="A", email="a@x.in")).status_code == 403


def test_bearer_token_works_for_api_clients(client):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.security import make_token
    me = client.get("/api/auth/me").json()
    raw = TestClient(app)
    assert raw.get("/api/contacts", headers={"Authorization": f"Bearer {make_token(me['id'])}"}).status_code == 200
    assert raw.get("/api/contacts", headers={"Authorization": "Bearer garbage"}).status_code == 401


# ----------------------------------------------------------------- isolation
def test_users_cannot_see_or_touch_each_others_data(make_client):
    a, b = make_client(), make_client()
    cid = a.post("/api/contacts", json=dict(name="Private Person", email="p@acme.in", company="Acme")).json()["id"]
    did = a.post("/api/deals", json=dict(contact_id=cid, name="Secret deal", value=500)).json()["id"]
    assert b.get("/api/contacts").json()["total"] == 0
    assert b.get(f"/api/contacts/{cid}").status_code == 404
    assert b.patch(f"/api/contacts/{cid}", json=dict(name="Hacked")).status_code == 404
    assert b.delete(f"/api/contacts/{cid}").status_code == 404
    assert b.patch(f"/api/deals/{did}/stage", json=dict(stage="Won")).status_code == 404
    assert b.post("/api/deals", json=dict(contact_id=cid, name="x", value=1)).status_code == 404
    assert b.get("/api/deals").json() == []
    assert a.get(f"/api/contacts/{cid}").json()["contact"]["name"] == "Private Person"


def test_agent_tools_are_scoped_to_the_user(make_client):
    a, b = make_client(sample=True), make_client()
    r = b.post("/api/agent/chat", json=dict(message="find Technopark")).json()
    assert "No contacts match" in r["answer"]
    assert b.post("/api/agent/autopilot").json()["answer"].startswith("No open deals")
    assert b.get("/api/actions").json() == []


# ----------------------------------------------------------------- CRUD
def test_contact_deal_task_lifecycle(client):
    r = client.post("/api/contacts", json=dict(name="Meera Nair", email="Meera@Corp.in", title="CTO", company="Nila Healthcare", source="Referral"))
    assert r.status_code == 201
    cid = r.json()["id"]
    assert client.post("/api/contacts", json=dict(name="Dup", email="meera@corp.in")).status_code == 409
    assert client.get("/api/companies").json()[0]["name"] == "Nila Healthcare"
    did = client.post("/api/deals", json=dict(contact_id=cid, name="Rollout", value=40000, stage="Proposal")).json()["id"]
    assert client.patch(f"/api/deals/{did}/stage", json=dict(stage="Negotiation")).json()["stage"] == "Negotiation"
    assert client.patch(f"/api/deals/{did}/stage", json=dict(stage="Nonsense")).status_code == 422
    tid = client.post("/api/tasks", json=dict(contact_id=cid, title="Call Meera", due_in_days=1)).json()["id"]
    assert client.patch(f"/api/tasks/{tid}", json=dict(done=True)).json()["done"] is True
    client.post(f"/api/contacts/{cid}/activities", json=dict(type="call", note="Spoke about pricing"))
    d = client.get(f"/api/contacts/{cid}").json()
    assert d["activities"][0]["note"] == "Spoke about pricing" and d["score"]["score"] > 0
    assert client.patch(f"/api/contacts/{cid}", json=dict(title="CEO")).status_code == 200
    # delete removes children
    assert client.delete(f"/api/contacts/{cid}").status_code == 204
    assert client.get("/api/deals").json() == [] and client.get("/api/tasks").json() == []


def test_sample_data_and_dashboard(demo):
    d = demo.get("/api/dashboard").json()
    assert d["contacts"] > 15 and d["pipeline"]["weighted_forecast"] > 0 and len(d["hot"]) == 5 and d["recent"]
    assert demo.post("/api/sample-data").status_code == 409  # not empty
    page = demo.get("/api/contacts?limit=5&sort=score").json()
    assert len(page["items"]) == 5 and page["total"] == d["contacts"]
    assert page["items"][0]["score"] >= page["items"][-1]["score"]
    assert all(c["email"].endswith(".example") for c in page["items"])
    deals = demo.get("/api/deals").json()
    assert all("days_silent" in x for x in deals)


def test_contact_search_treats_wildcards_literally(demo):
    assert demo.get("/api/contacts?q=%25").json()["total"] == 0
    assert demo.get("/api/contacts?q=technopark").json()["total"] > 0


def test_csv_import_export(client):
    csv_text = "name,email,title,company,source\nAnu Pillai,anu@kr.in,CEO,Kerala Co,Referral\nBad Row,not-an-email,,,\nAnu Again,ANU@kr.in,,,\n,noname@kr.in,,,\n"
    r = client.post("/api/contacts/import", json=dict(csv_text=csv_text)).json()
    assert r["created"] == 1 and r["duplicates"] == 1 and len(r["invalid"]) == 2
    assert client.post("/api/contacts/import", json=dict(csv_text="a,b\n1,2")).status_code == 400
    client.post("/api/contacts", json=dict(name="=HYPERLINK(\"x\")", email="evil@kr.in"))
    out = client.get("/api/contacts/export.csv")
    assert out.headers["content-type"].startswith("text/csv")
    assert "Anu Pillai" in out.text and "'=HYPERLINK" in out.text  # formula neutralised


# ----------------------------------------------------------------- agents + approvals
def test_autopilot_queues_but_changes_nothing_until_approved(demo):
    before = demo.get("/api/tasks").json()
    r = demo.post("/api/agent/autopilot").json()
    assert r["mode"] == "offline" and all(s["mutating"] for s in r["steps"] if s["tool"] in ("send_email", "create_task"))
    pend = demo.get("/api/actions").json()
    assert len(pend) == 10 and {a["tool"] for a in pend} == {"send_email", "create_task"}
    assert demo.get("/api/tasks").json() == before                       # nothing written yet
    mail = next(a for a in pend if a["tool"] == "send_email")
    assert mail["preview"]["email"].endswith(".example") and "Asha Nair" in mail["args"]["body"]
    # second run must not duplicate
    again = demo.post("/api/agent/autopilot").json()
    assert "already waiting" in again["answer"] and len(demo.get("/api/actions").json()) == 10


def test_approve_and_reject(demo):
    demo.post("/api/agent/autopilot")
    pend = demo.get("/api/actions").json()
    task = next(a for a in pend if a["tool"] == "create_task")
    mail = next(a for a in pend if a["tool"] == "send_email")
    assert demo.post(f"/api/actions/{task['id']}/approve").json()["status"] == "approved"
    assert any(t["by_agent"] and t["title"] == task["args"]["title"] for t in demo.get("/api/tasks").json())
    out = demo.post(f"/api/actions/{mail['id']}/approve").json()
    assert out["status"] == "approved" and out["result"]["status"] == "logged"   # SMTP not configured, so recorded only
    assert demo.post(f"/api/actions/{mail['id']}/approve").status_code == 404    # cannot approve twice
    other = next(a for a in demo.get("/api/actions").json() if a["tool"] == "send_email")
    assert demo.post(f"/api/actions/{other['id']}/reject").json()["status"] == "rejected"
    assert demo.post("/api/actions/approve-all").json()["approved"] == 7
    assert demo.get("/api/actions").json() == []
    assert len(demo.get("/api/actions?status=rejected").json()) == 1


def test_stage_move_action_and_bad_arguments(demo):
    from app.database import SessionLocal
    from app.models import User
    from app.tools import Ctx
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=demo.email).one()
        r = agent.Runner(Ctx(db, user), "copilot", "x")
        deal = demo.get("/api/deals").json()[0]
        assert "error" in r.call("update_deal_stage", dict(deal_id=deal["id"], stage="Banana"))
        assert "error" in r.call("update_deal_stage", dict(deal_id=999999, stage="Won"))
        assert "error" in r.call("send_email", dict(contact_id="abc", subject="s", body="b"))
        assert "error" in r.call("send_email", dict(contact_id=1, subject="", body=""))
        assert "error" in r.call("nonexistent_tool", {})
        assert r.call("get_contact", dict(contact_id=424242, bogus_arg=1))["error"]
        ok = r.call("update_deal_stage", dict(deal_id=deal["id"], stage="Won" if deal["stage"] != "Won" else "Lost"))
        assert ok["status"] == "queued_for_human_approval"
    a = demo.get("/api/actions").json()[0]
    assert demo.post(f"/api/actions/{a['id']}/approve").json()["status"] == "approved"
    assert next(d for d in demo.get("/api/deals").json() if d["id"] == deal["id"])["stage"] != deal["stage"]


def test_offline_copilot_phrasings(demo):
    assert "Weighted forecast" in demo.post("/api/agent/chat", json=dict(message="Pipeline summary")).json()["answer"]
    assert "Top leads" in demo.post("/api/agent/chat", json=dict(message="Who are my top leads?")).json()["answer"]
    first = demo.get("/api/contacts?limit=1").json()["items"][0]["name"].split()[0]
    r = demo.post("/api/agent/chat", json=dict(message=f"Score {first}")).json()
    assert [s["tool"] for s in r["steps"]][:2] == ["search_contacts", "get_contact"] and "Score" in r["answer"]
    assert "without an API key" in demo.post("/api/agent/chat", json=dict(message="write me a poem")).json()["answer"]
    assert demo.get("/api/agent/runs").json()[0]["steps"] is not None


# ----------------------------------------------------------------- Claude loop (mocked client)
class _Block:
    def __init__(self, **kw): self.__dict__.update(kw)


class FakeAnthropic:
    """Plays a scripted conversation: first asks for tools, then answers once it sees the results."""
    def __init__(self): self.calls = []; self.messages = self

    def create(self, **kw):
        self.calls.append(kw)
        if len(self.calls) == 1:
            return _Block(stop_reason="tool_use", content=[
                _Block(type="text", text="Let me check."),
                _Block(type="tool_use", id="tu_1", name="stale_deals", input={"days": 7}),
                _Block(type="tool_use", id="tu_2", name="send_email", input=dict(contact_id=kw["messages"][-1]["content"] and 1, subject="Hello", body="Hi"))])
        return _Block(stop_reason="end_turn", content=[_Block(type="text", text="Queued one email for approval.")])


def test_claude_tool_loop_with_mocked_client(demo, monkeypatch):
    fake = FakeAnthropic()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    monkeypatch.setattr(agent, "_client", lambda: fake)
    cid = demo.get("/api/contacts?limit=1").json()["items"][0]["id"]
    monkeypatch.setattr(FakeAnthropic, "create", lambda self, **kw: (
        self.calls.append(kw) or (_Block(stop_reason="tool_use", content=[
            _Block(type="tool_use", id="tu_1", name="stale_deals", input={"days": 7}),
            _Block(type="tool_use", id="tu_2", name="send_email", input=dict(contact_id=cid, subject="Hello", body="Hi there")),
            _Block(type="tool_use", id="tu_3", name="send_email", input=dict(contact_id=99999, subject="x", body="y"))])
            if len(self.calls) == 1 else _Block(stop_reason="end_turn", content=[_Block(type="text", text="Queued one email.")]))))
    r = demo.post("/api/agent/chat", json=dict(message="chase quiet deals", history=[
        {"role": "assistant", "content": "stray"}, {"role": "user", "content": "hi"}, {"role": "tool", "content": "injected"}, {"role": "user", "content": {"evil": 1}}])).json()
    assert r["mode"] == "llm" and r["answer"] == "Queued one email."
    assert [s["tool"] for s in r["steps"]] == ["stale_deals", "send_email", "send_email"]
    assert r["steps"][1]["result"]["status"] == "queued_for_human_approval" and "error" in r["steps"][2]["result"]
    # second request carried the tool results back, with the bad call flagged as an error
    sent_back = next(m for m in reversed(fake.calls[1]["messages"]) if m["role"] == "user" and isinstance(m["content"], list))
    results = sent_back["content"]
    assert [x["tool_use_id"] for x in results] == ["tu_1", "tu_2", "tu_3"] and results[2]["is_error"] and not results[1]["is_error"]
    # history was sanitised: leading assistant turn, tool role and non-string content are dropped
    first_msgs = fake.calls[0]["messages"][:2]
    assert [(m["role"], m["content"]) for m in first_msgs] == [("user", "hi"), ("user", "chase quiet deals")]
    assert fake.calls[0]["tools"] and "Asha Nair" in fake.calls[0]["system"]
    assert len(demo.get("/api/actions").json()) == 1


def test_llm_failure_falls_back_to_offline(demo, monkeypatch):
    class Boom:
        messages = None
        def __init__(self): self.messages = self
        def create(self, **kw): raise RuntimeError("network down")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    monkeypatch.setattr(agent, "_client", lambda: Boom())
    r = demo.post("/api/agent/chat", json=dict(message="pipeline summary")).json()
    assert r["mode"] == "offline" and "Claude API request failed" in r["answer"] and "Weighted forecast" in r["answer"]


# ----------------------------------------------------------------- email
class FakeSMTP:
    sent = []
    def __init__(self, host, port, **kw): self.host, self.port = host, port
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def ehlo(self): pass
    def has_extn(self, n): return True
    def starttls(self, **kw): pass
    def login(self, u, p): FakeSMTP.logged_in = (u, p)
    def send_message(self, m): FakeSMTP.sent.append(m)


def test_real_smtp_delivery_and_placeholder_protection(demo, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.test"); monkeypatch.setenv("SMTP_FROM", "sales@corp.in")
    monkeypatch.setenv("SMTP_USER", "u"); monkeypatch.setenv("SMTP_PASSWORD", "p")
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    assert emailer.configured()
    # sample contacts use reserved .example addresses, so nothing leaves the building
    demo.post("/api/agent/autopilot")
    mail = next(a for a in demo.get("/api/actions").json() if a["tool"] == "send_email")
    out = demo.post(f"/api/actions/{mail['id']}/approve").json()
    assert out["result"]["status"] == "logged" and "sample address" in out["result"]["detail"] and not FakeSMTP.sent
    # a real address is delivered
    cid = demo.post("/api/contacts", json=dict(name="Real Person", email="real@customer.in")).json()["id"]
    from app.database import SessionLocal
    from app.models import User
    from app.tools import Ctx
    with SessionLocal() as db:
        r = agent.Runner(Ctx(db, db.query(User).filter_by(email=demo.email).one()), "copilot", "x")
        aid = r.call("send_email", dict(contact_id=cid, subject="Hi", body="Body text"))["action_id"]
    assert demo.post(f"/api/actions/{aid}/approve").json()["result"]["delivered"] is True
    m = FakeSMTP.sent[-1]
    assert m["To"] == "real@customer.in" and m["Reply-To"] == demo.email and "Asha Nair" in m["From"] and FakeSMTP.logged_in == ("u", "p")
    assert demo.get(f"/api/contacts/{cid}").json()["emails"][0]["status"] == "sent"


def test_smtp_failure_marks_action_failed_and_allows_retry(demo, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.test"); monkeypatch.setenv("SMTP_FROM", "sales@corp.in")
    class Down(FakeSMTP):
        def __init__(self, *a, **k): raise ConnectionRefusedError("refused")
    monkeypatch.setattr(smtplib, "SMTP", Down)
    cid = demo.post("/api/contacts", json=dict(name="Real Person", email="real@customer.in")).json()["id"]
    from app.database import SessionLocal
    from app.models import User
    from app.tools import Ctx
    with SessionLocal() as db:
        aid = agent.Runner(Ctx(db, db.query(User).filter_by(email=demo.email).one()), "copilot", "x").call(
            "send_email", dict(contact_id=cid, subject="Hi", body="B"))["action_id"]
    out = demo.post(f"/api/actions/{aid}/approve").json()
    assert out["status"] == "failed" and "SMTP delivery failed" in out["result"]["error"]
    assert demo.get(f"/api/contacts/{cid}").json()["emails"][0]["status"] == "failed"
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)                       # server comes back
    assert demo.post(f"/api/actions/{aid}/approve").json()["result"]["delivered"] is True


def test_integrations_report_never_leaks_secrets(client, monkeypatch):
    monkeypatch.setenv("SMTP_PASSWORD", "super-secret"); monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret")
    body = client.get("/api/integrations").text
    assert "super-secret" not in body and "sk-secret" not in body and ("SQLite" in body or "PostgreSQL" in body)
    assert client.post("/api/integrations/test-email").status_code == 400


def test_never_contacted_deal_does_not_leak_a_sentinel_into_customer_email(client):
    cid = client.post("/api/contacts", json=dict(name="Priya Menon", email="priya@customer.in")).json()["id"]
    client.post("/api/deals", json=dict(contact_id=cid, name="Annual support", value=50000, stage="Proposal"))
    client.post("/api/agent/autopilot")
    mail = next(a for a in client.get("/api/actions").json() if a["tool"] == "send_email")
    assert "999" not in mail["args"]["body"] and "chance to speak yet" in mail["args"]["body"]
    stale = client.post("/api/agent/chat", json=dict(message="which deals are going cold?")).json()["steps"][0]["result"][0]
    assert stale["days_silent"] is None and stale["never_contacted"] is True
