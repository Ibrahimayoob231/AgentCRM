"""Company accounts, roles, products, orders, tickets, reports and the AI analyst."""
import threading

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.database import engine
from app.main import app
from tests.helpers import Client


def add_member(admin, role="sales", name="Ravi"):
    email = f"{role}-{admin.email}"
    r = admin.post("/api/team", json=dict(name=name, email=email, role=role, password="temporary-1"))
    assert r.status_code == 201, r.text
    c = Client(app)
    assert c.post("/api/auth/login", json=dict(email=email, password="temporary-1")).json()["must_change_password"]
    assert c.get("/api/contacts").status_code == 403  # nothing works until the temporary password is replaced
    assert c.post("/api/auth/password", json=dict(current_password="temporary-1", new_password="my-own-pass-2")).status_code == 200
    c.uid, c.email = r.json()["id"], email
    return c


def product(c, sku="P1", stock=10, price=100, cost=60, **kw):
    r = c.post("/api/products", json=dict(sku=sku, name=f"Product {sku}", price=price, cost=cost, stock=stock, **kw))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def contact(c, email="buyer@corp.in", **kw):
    r = c.post("/api/contacts", json=dict(name="Buyer", email=email, company="Acme", region="South", **kw))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def order(c, cid, pid, qty=1, **line):
    return c.post("/api/orders", json=dict(contact_id=cid, items=[dict(product_id=pid, qty=qty, **line)]))


def stock(c, pid):
    return next(p for p in c.get("/api/products").json() if p["id"] == pid)["stock"]


def status(c, oid, s):
    return c.patch(f"/api/orders/{oid}/status", json=dict(status=s))


def test_signup_creates_a_company_with_an_admin(make_client):
    c = make_client()
    me = c.get("/api/auth/me").json()
    assert me["role"] == "admin" and me["company"] == "Tester's company"
    assert "password" not in c.get("/api/team").text.replace("pending_password", "")


def test_roles_limit_what_people_can_do(client):
    rep, mgr = add_member(client), add_member(client, "manager", "Mina")
    for path in ("/api/team", "/api/audit"):
        assert rep.get(path).status_code == 403 and mgr.get(path).status_code == 403
    assert rep.get("/api/reports").status_code == 403 and mgr.get("/api/reports").status_code == 200
    assert rep.post("/api/analyst/ask", json=dict(message="briefing")).status_code == 403
    assert rep.post("/api/products", json=dict(sku="X", name="X")).status_code == 403
    assert rep.post("/api/sample-data").status_code == 403
    assert rep.patch("/api/org", json=dict(name="Mine now")).status_code == 403
    product(mgr)
    assert "cost" not in rep.get("/api/products").json()[0] and "cost" in mgr.get("/api/products").json()[0]


def test_sales_reps_only_see_their_own_customers(client):
    rep = add_member(client)
    boss_cid = contact(client, "boss-buyer@corp.in")
    rep_cid = contact(rep, "rep-buyer@corp.in")
    pid = product(client, stock=50)
    boss_order = order(client, boss_cid, pid).json()["id"]
    assert [x["id"] for x in rep.get("/api/contacts").json()["items"]] == [rep_cid]
    assert rep.get(f"/api/contacts/{boss_cid}").status_code == 404
    assert rep.get(f"/api/orders/{boss_order}").status_code == 404
    assert order(rep, boss_cid, pid).status_code == 404
    assert rep.post("/api/tickets", json=dict(contact_id=boss_cid, subject="x")).status_code == 404
    assert client.get("/api/contacts").json()["total"] == 2  # the admin sees everything
    # handing the customer over moves visibility with it
    assert client.patch(f"/api/contacts/{boss_cid}", json=dict(owner_id=rep.uid)).status_code == 200
    assert rep.get(f"/api/orders/{boss_order}").status_code == 200
    assert rep.patch(f"/api/contacts/{boss_cid}", json=dict(owner_id=rep.uid)).status_code == 403


def test_deactivation_and_password_change_end_sessions(client):
    rep = add_member(client)
    assert rep.get("/api/contacts").status_code == 200
    assert client.patch(f"/api/team/{rep.uid}", json=dict(active=False)).status_code == 200
    assert rep.get("/api/contacts").status_code == 401
    assert Client(app).post("/api/auth/login", json=dict(email=rep.email, password="my-own-pass-2")).status_code == 401
    other = Client(app)
    other.post("/api/auth/login", json=dict(email=client.email, password="correct-horse-9"))
    assert client.post("/api/auth/password", json=dict(current_password="wrong-one", new_password="brand-new-99")).status_code == 400
    assert client.post("/api/auth/password", json=dict(current_password="correct-horse-9", new_password="brand-new-99")).status_code == 200
    assert client.get("/api/contacts").status_code == 200 and other.get("/api/contacts").status_code == 401


def test_a_company_cannot_lose_its_last_admin(client):
    me = client.get("/api/auth/me").json()["id"]
    assert client.patch(f"/api/team/{me}", json=dict(role="sales")).status_code == 400
    assert client.patch(f"/api/team/{me}", json=dict(active=False)).status_code == 400


def test_companies_are_isolated(make_client):
    a, b = make_client(), make_client()
    cid, pid = contact(a), product(a)
    oid = order(a, cid, pid).json()["id"]
    assert b.get("/api/products").json() == [] and b.get("/api/orders").json()["total"] == 0
    assert b.patch(f"/api/products/{pid}", json=dict(price=1)).status_code == 404
    assert status(b, oid, "Confirmed").status_code == 404
    assert b.patch(f"/api/team/{a.get('/api/auth/me').json()['id']}", json=dict(name="x")).status_code == 404
    assert b.get("/api/reports").json()["kpis"]["revenue"] == 0
    assert order(b, contact(b), pid).status_code == 404  # can't sell another company's product


def test_order_flow_moves_stock_and_numbers_orders(client):
    cid, pid = contact(client), product(client, stock=10)
    r = order(client, cid, pid, qty=4, discount=10)
    assert r.status_code == 201 and r.json()["total"] == 360 and r.json()["number"] == "SO-00001"
    oid = r.json()["id"]
    assert stock(client, pid) == 10  # a draft reserves nothing
    assert status(client, oid, "Shipped").status_code == 409
    assert status(client, oid, "Confirmed").status_code == 200 and stock(client, pid) == 6
    assert status(client, oid, "Confirmed").status_code == 409 and stock(client, pid) == 6
    assert client.delete(f"/api/orders/{oid}").status_code == 409
    assert client.delete(f"/api/products/{pid}").status_code == 409
    assert client.delete(f"/api/contacts/{cid}").status_code == 409  # sales history is kept
    assert status(client, oid, "Cancelled").status_code == 200 and stock(client, pid) == 10
    big = order(client, cid, pid, qty=11).json()
    assert big["number"] == "SO-00002"
    bad = status(client, big["id"], "Confirmed")
    assert bad.status_code == 409 and "Not enough stock" in bad.json()["detail"] and stock(client, pid) == 10


def test_same_product_on_two_lines_is_checked_together(client):
    cid, pid = contact(client), product(client, stock=5)
    o = client.post("/api/orders", json=dict(contact_id=cid, items=[dict(product_id=pid, qty=3), dict(product_id=pid, qty=3)])).json()
    assert status(client, o["id"], "Confirmed").status_code == 409 and stock(client, pid) == 5


def test_sales_rep_pricing_rules(client):
    rep = add_member(client)
    cid, pid = contact(rep, "r@corp.in"), product(client, price=100)
    assert order(rep, cid, pid, unit_price=1).json()["total"] == 100  # list price is enforced
    assert order(rep, cid, pid, discount=40).status_code == 403
    assert order(client, cid, pid, discount=40).status_code == 201


def test_concurrent_confirmations_cannot_oversell(client):
    """Row locks are a PostgreSQL feature; SQLite serialises writers differently, so this only runs on Postgres."""
    if engine.dialect.name != "postgresql":
        return
    cid, pid = contact(client), product(client, stock=5)
    ids = [order(client, cid, pid, qty=2).json()["id"] for _ in range(6)]
    codes = []

    def confirm(oid):
        c = Client(app, cookies=client.cookies)
        codes.append(status(c, oid, "Confirmed").status_code)

    threads = [threading.Thread(target=confirm, args=(i,)) for i in ids]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(codes) == [200, 200, 409, 409, 409, 409], codes
    assert stock(client, pid) == 1


def test_concurrent_orders_get_unique_numbers(client):
    if engine.dialect.name != "postgresql":
        return
    cid, pid = contact(client), product(client, stock=100)
    out = []
    threads = [threading.Thread(target=lambda: out.append(order(Client(app, cookies=client.cookies), cid, pid).json().get("number")))
               for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(set(out)) == 8 and None not in out, out


def test_validation(client):
    cid, pid = contact(client), product(client)
    assert client.post("/api/products", json=dict(sku="p1", name="dup")).status_code == 409
    assert client.post("/api/products", json=dict(sku="Z", name="   ")).status_code == 422
    assert client.post("/api/products", json=dict(sku="Z", name="Z", price=-1)).status_code == 422
    assert order(client, cid, pid, qty=0).status_code == 422
    assert client.post("/api/orders", json=dict(contact_id=cid, items=[])).status_code == 422
    assert client.post("/api/orders", json=dict(contact_id=cid, items=[dict(product_id=pid, qty=1)], order_date="2999-01-01")).status_code == 400
    assert client.post(f"/api/products/{pid}/stock", json=dict(delta=-99)).status_code == 409


def test_tickets(client):
    cid = contact(client)
    t = client.post("/api/tickets", json=dict(contact_id=cid, subject="Not syncing", priority="High")).json()
    assert t["number"] == "TK-00001"
    assert client.patch(f"/api/tickets/{t['id']}", json=dict(status="Resolved")).status_code == 200
    assert client.get("/api/tickets").json()[0]["resolved"]


def test_report_numbers_add_up(client):
    cid = contact(client)
    pid = product(client, price=1000, cost=600, stock=100, category="Hardware")
    soft = product(client, sku="S1", price=500, cost=50, track_stock=False, category="Software")
    for p, q in ((pid, 3), (soft, 2)):
        status(client, order(client, cid, p, qty=q).json()["id"], "Confirmed")
    order(client, cid, pid, qty=50)  # a draft is not revenue
    r = client.get("/api/reports").json()
    k = r["kpis"]
    assert (k["revenue"], k["margin"], k["orders"], k["units"], k["aov"]) == (4000, 2100, 2, 5, 2000)
    assert sum(x["revenue"] for x in r["by_category"]) == 4000 == sum(x["revenue"] for x in r["trend"])
    f = client.get("/api/reports?category=Software").json()
    assert f["kpis"]["revenue"] == 1000 and len(f["by_category"]) == 2  # the filtered chart still offers the other choices
    assert client.get("/api/reports?region=North").json()["kpis"]["revenue"] == 0
    assert client.get("/api/reports?start=2001-01-01&end=1999-01-01").status_code == 200  # nonsense range doesn't crash
    with engine.connect() as c:  # the Power BI / Tableau view agrees with the API
        org = c.execute(text("select max(org_id) from orders")).scalar()
        assert float(c.execute(text("select sum(revenue) from vw_sales_lines where org_id=:o"), dict(o=org)).scalar()) == 4000


def test_sample_data_report_and_briefing(demo):
    r = demo.get("/api/reports").json()
    assert r["kpis"]["revenue"] > 0 and len(r["forecast"]) == 3 and r["cube"]["values"] and len(r["by_rep"]) == 3
    out = demo.post("/api/analyst/ask", json=dict(message="Give me the full business briefing")).json()
    assert out["mode"] == "offline" and len(out["report"]["findings"]) >= 6 and len(out["report"]["charts"]) >= 4
    assert any(f["severity"] == "critical" for f in out["report"]["findings"])  # a sample product is out of stock
    pending = demo.get("/api/actions").json()
    assert pending and all(a["tool"] == "create_task" for a in pending) and len(demo.get("/api/tasks").json()) == 2
    assert demo.post("/api/actions/approve-all").json() == {"approved": len(pending), "failed": 0}
    assert len(demo.get("/api/tasks").json()) == 2 + len(pending)
    assert demo.get("/api/analyst/history").json()[0]["report"]["findings"]
    for q in ("low stock", "forecast next month", "sales by region", "what about the weather"):
        assert demo.post("/api/analyst/ask", json=dict(message=q)).status_code == 200


def test_analyst_on_an_empty_company(client):
    r = client.post("/api/analyst/ask", json=dict(message="full briefing"))
    assert r.status_code == 200 and r.json()["answer"]


def test_analyst_cannot_use_tools_outside_its_set(demo, monkeypatch):
    from app import agent
    calls = []

    class Block:
        def __init__(self, **kw): self.__dict__.update(kw)

    class Fake:
        def __init__(self): self.messages = self
        def create(self, **kw):
            calls.append(kw)
            if len(calls) == 1:
                return Block(stop_reason="tool_use", content=[Block(type="tool_use", id="a", name="send_email", input=dict(contact_id=1, subject="s", body="b")),
                                                              Block(type="tool_use", id="b", name="inventory_risk", input={})])
            return Block(stop_reason="end_turn", content=[Block(type="text", text="Restock soon.")])

    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    monkeypatch.setattr(agent, "_client", lambda: Fake())
    r = demo.post("/api/analyst/ask", json=dict(message="what should I do?")).json()
    assert r["mode"] == "llm" and "unknown tool" in r["steps"][0]["result"]["error"] and r["report"]["charts"]
    assert demo.get("/api/actions").json() == []


def test_admin_actions_are_audited(client):
    add_member(client)
    product(client)
    actions = {a["action"] for a in client.get("/api/audit").json()}
    assert {"company.created", "user.created", "product.created", "auth.password_changed"} <= actions
