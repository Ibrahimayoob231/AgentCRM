"""Tools the agents can call. Every query is scoped to the signed-in user.
READ tools run immediately. WRITE tools are validated, then queued as pending actions; they only execute on human approval."""
import inspect
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import emailer, scoring
from .models import (PROB, STAGES, Activity, Company, Contact, Deal, Email, Order, Product, Task, Ticket, User, utcnow)


class ToolError(Exception):
    """A problem the model (or the approval step) should be told about in plain words."""


@dataclass
class Ctx:
    db: Session
    user: User

    @property
    def uid(self) -> int:
        return self.user.id

    @property
    def org(self) -> int:
        return self.user.org_id

    def mine(self, model) -> list:
        """WHERE clauses for the rows this user may see. Always company-scoped; sales reps only their own customers."""
        conds = [model.org_id == self.org]
        if self.user.role == "sales":
            if model is Contact:
                conds.append(Contact.owner_id == self.uid)
            elif model is Task:
                conds.append(Task.owner_id == self.uid)
            elif hasattr(model, "contact_id"):
                conds.append(model.contact_id.in_(select(Contact.id).where(Contact.org_id == self.org, Contact.owner_id == self.uid)))
        return conds


def _int(v, name):
    try:
        return int(v)
    except (TypeError, ValueError):
        raise ToolError(f"{name} must be an integer")


def _contact(ctx: Ctx, cid) -> Contact:
    c = ctx.db.scalar(select(Contact).where(Contact.id == _int(cid, "contact_id"), *ctx.mine(Contact)))
    if not c:
        raise ToolError(f"contact {cid} not found")
    return c


def _deal(ctx: Ctx, did) -> Deal:
    d = ctx.db.scalar(select(Deal).where(Deal.id == _int(did, "deal_id"), *ctx.mine(Deal)))
    if not d:
        raise ToolError(f"deal {did} not found")
    return d


def _company_name(ctx: Ctx, c: Contact) -> str | None:
    return ctx.db.scalar(select(Company.name).where(Company.id == c.company_id)) if c.company_id else None


def like(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _brief(c: Contact, company):
    return dict(id=c.id, name=c.name, title=c.title, company=company, email=c.email)


# ---------------------------------------------------------------- READ tools
def search_contacts(ctx: Ctx, query: str):
    p = like(str(query))
    rows = ctx.db.execute(
        select(Contact, Company.name).outerjoin(Company, Company.id == Contact.company_id)
        .where(*ctx.mine(Contact))
        .where(Contact.name.ilike(p, escape="\\") | Company.name.ilike(p, escape="\\") | Contact.title.ilike(p, escape="\\"))
        .order_by(Contact.name).limit(8)).all()
    return [_brief(c, co) for c, co in rows]


def get_contact(ctx: Ctx, contact_id: int):
    c = _contact(ctx, contact_id)
    co = ctx.db.get(Company, c.company_id) if c.company_id else None
    deals = ctx.db.scalars(select(Deal).where(Deal.contact_id == c.id, *ctx.mine(Deal))).all()
    acts = ctx.db.scalars(select(Activity).where(Activity.contact_id == c.id, *ctx.mine(Activity))
                          .order_by(Activity.created.desc()).limit(6)).all()
    return dict(contact=dict(id=c.id, name=c.name, title=c.title, email=c.email, phone=c.phone, source=c.source,
                             company=co.name if co else None, company_id=c.company_id, industry=co.industry if co else None,
                             created=c.created.isoformat()),
                deals=[dict(id=d.id, name=d.name, value=d.value, stage=d.stage) for d in deals],
                activities=[dict(id=a.id, type=a.type, note=a.note, created=a.created.isoformat()) for a in acts],
                score=scoring.score_one(ctx, c.id))


def list_deals(ctx: Ctx, stage: str = "", min_value: float = 0):
    q = (select(Deal, Contact.name).join(Contact, Contact.id == Deal.contact_id)
         .where(*ctx.mine(Deal), Deal.value >= float(min_value or 0)))
    if stage:
        q = q.where(Deal.stage == stage)
    return [dict(id=d.id, name=d.name, value=d.value, stage=d.stage, contact=n)
            for d, n in ctx.db.execute(q.order_by(Deal.value.desc()).limit(15))]


def pipeline_summary(ctx: Ctx):
    rows = {s: (n, float(v)) for s, n, v in ctx.db.execute(
        select(Deal.stage, func.count(), func.coalesce(func.sum(Deal.value), 0)).where(*ctx.mine(Deal)).group_by(Deal.stage))}
    stages = {s: dict(deals=rows.get(s, (0, 0))[0], value=rows.get(s, (0, 0))[1]) for s in STAGES}
    forecast = sum(stages[s]["value"] * PROB[s] for s in STAGES if s not in ("Won", "Lost"))
    return dict(stages=stages, weighted_forecast=round(forecast))


def stale_deals(ctx: Ctx, days: int = 7, limit: int = 10):
    last = (select(Activity.contact_id, func.max(Activity.created).label("t")).where(*ctx.mine(Activity))
            .group_by(Activity.contact_id).subquery())
    rows = ctx.db.execute(
        select(Deal, Contact, last.c.t).join(Contact, Contact.id == Deal.contact_id)
        .outerjoin(last, last.c.contact_id == Contact.id)
        .where(*ctx.mine(Deal), Deal.stage.notin_(["Won", "Lost"]))).all()
    now, out = datetime.now(timezone.utc), []
    for d, c, t in rows:
        t = t.replace(tzinfo=timezone.utc) if t is not None and t.tzinfo is None else t
        silent = (now - t).days if t else None          # None = never contacted. Never expose a sentinel number.
        if silent is None or silent >= int(days):
            out.append(dict(deal_id=d.id, deal=d.name, value=d.value, stage=d.stage, contact_id=c.id, contact=c.name,
                            email=c.email, days_silent=silent, never_contacted=silent is None))
    return sorted(out, key=lambda x: -x["value"])[:limit]


def top_leads(ctx: Ctx, limit: int = 5):
    s = scoring.score_many(ctx).values()
    return sorted(s, key=lambda x: -x["score"])[: max(1, min(int(limit), 25))]


def score_lead(ctx: Ctx, contact_id: int):
    _contact(ctx, contact_id)
    return scoring.score_one(ctx, int(contact_id))


def search_products(ctx: Ctx, query: str = ""):
    p = like(str(query))
    rows = ctx.db.scalars(select(Product).where(Product.org_id == ctx.org, Product.active.is_(True),
                                                Product.name.ilike(p, escape="\\") | Product.category.ilike(p, escape="\\")
                                                | Product.sku.ilike(p, escape="\\")).order_by(Product.name).limit(15))
    return [dict(id=x.id, sku=x.sku, name=x.name, category=x.category, price=x.price,
                 stock=x.stock if x.track_stock else None) for x in rows]


def low_stock(ctx: Ctx):
    rows = ctx.db.scalars(select(Product).where(Product.org_id == ctx.org, Product.active.is_(True), Product.track_stock.is_(True),
                                                Product.stock <= Product.reorder_level).order_by(Product.stock).limit(20))
    return [dict(id=x.id, sku=x.sku, name=x.name, stock=x.stock, reorder_level=x.reorder_level) for x in rows]


def open_tickets(ctx: Ctx):
    rows = ctx.db.execute(select(Ticket, Contact.name).join(Contact, Contact.id == Ticket.contact_id)
                          .where(*ctx.mine(Ticket), Ticket.status != "Resolved").order_by(Ticket.created).limit(20))
    return [dict(number=t.number, subject=t.subject, priority=t.priority, status=t.status, contact=n,
                 age_days=(utcnow() - t.created).days) for t, n in rows]


# ---------------------------------------------------------------- WRITE tools
# Each has a prepare step (validate + describe, used when queuing) and an execute step (used on approval).
def prep_send_email(ctx, a):
    c = _contact(ctx, a.get("contact_id"))
    subject, body = str(a.get("subject", "")).strip()[:300], str(a.get("body", "")).strip()[:8000]
    if not subject or not body:
        raise ToolError("subject and body are required")
    return ({"contact_id": c.id, "subject": subject, "body": body}, f"Email {c.name}: {subject}",
            {"to": c.name, "email": c.email, "company": _company_name(ctx, c)})


def prep_create_task(ctx, a):
    c = None if a.get("contact_id") in (None, "") else _contact(ctx, a.get("contact_id"))
    title = str(a.get("title", "")).strip()[:240]
    if not title:
        raise ToolError("title is required")
    days = max(0, min(_int(a.get("due_in_days", 2), "due_in_days"), 365))
    who = c.name if c else "your team"
    return ({"contact_id": c.id if c else None, "title": title, "due_in_days": days}, f"Task for {who}: {title}",
            {"to": who, "company": _company_name(ctx, c) if c else None, "due_in_days": days})


def prep_update_deal_stage(ctx, a):
    d = _deal(ctx, a.get("deal_id"))
    stage = a.get("stage")
    if stage not in STAGES:
        raise ToolError(f"stage must be one of {STAGES}")
    c = ctx.db.get(Contact, d.contact_id)
    return ({"deal_id": d.id, "stage": stage}, f"Move “{d.name}” from {d.stage} to {stage}",
            {"deal": d.name, "contact": c.name if c else None, "value": d.value, "from": d.stage, "to": stage})


def prep_log_note(ctx, a):
    c = _contact(ctx, a.get("contact_id"))
    note = str(a.get("note", "")).strip()[:2000]
    if not note:
        raise ToolError("note is required")
    return ({"contact_id": c.id, "note": note}, f"Note on {c.name}: {note[:70]}", {"to": c.name, "company": _company_name(ctx, c)})


def send_email(ctx: Ctx, contact_id: int, subject: str, body: str):
    c = _contact(ctx, contact_id)
    err, status, detail = "", "failed", ""
    try:
        status, detail = emailer.deliver(c.email, subject, body, ctx.user.name, ctx.user.email)
    except emailer.EmailError as e:
        err = str(e)
    em = Email(org_id=ctx.org, contact_id=c.id, subject=subject, body=body, status=status, error=err or detail)
    ctx.db.add(em)
    if status == "failed":
        ctx.db.commit()  # keep the failed attempt on record
        raise ToolError(err)
    note = f"Sent: {subject}" if status == "sent" else f"Email recorded, not delivered ({detail}): {subject}"
    ctx.db.add(Activity(org_id=ctx.org, contact_id=c.id, type="email", note=note))
    ctx.db.flush()
    return {"email_id": em.id, "status": status, "delivered": status == "sent", "detail": detail}


def create_task(ctx: Ctx, title: str, contact_id: int | None = None, due_in_days: int = 2):
    c = None if contact_id is None else _contact(ctx, contact_id)
    t = Task(org_id=ctx.org, owner_id=ctx.uid, contact_id=c.id if c else None, title=title,
             due=utcnow() + timedelta(days=int(due_in_days)), by_agent=True)
    ctx.db.add(t)
    ctx.db.flush()
    return {"task_id": t.id}


def update_deal_stage(ctx: Ctx, deal_id: int, stage: str):
    d = _deal(ctx, deal_id)
    if stage not in STAGES:
        raise ToolError(f"stage must be one of {STAGES}")
    d.stage, d.updated = stage, utcnow()
    return {"deal_id": d.id, "stage": stage}


def log_note(ctx: Ctx, contact_id: int, note: str):
    c = _contact(ctx, contact_id)
    ctx.db.add(Activity(org_id=ctx.org, contact_id=c.id, type="note", note=note))
    return {"logged": True}


READ = dict(search_contacts=search_contacts, get_contact=get_contact, list_deals=list_deals, pipeline_summary=pipeline_summary,
            stale_deals=stale_deals, top_leads=top_leads, score_lead=score_lead, search_products=search_products,
            low_stock=low_stock, open_tickets=open_tickets)
WRITE = dict(send_email=send_email, create_task=create_task, update_deal_stage=update_deal_stage, log_note=log_note)
PREPARE = dict(send_email=prep_send_email, create_task=prep_create_task, update_deal_stage=prep_update_deal_stage, log_note=prep_log_note)
ALL = {**READ, **WRITE}


def call_read(ctx: Ctx, fn, args: dict):
    allowed = set(inspect.signature(fn).parameters) - {"ctx"}
    return fn(ctx, **{k: v for k, v in (args or {}).items() if k in allowed})


def _s(name, desc, props, req):
    return dict(name=name, description=desc, input_schema=dict(type="object", properties=props, required=req))


I, S, N = {"type": "integer"}, {"type": "string"}, {"type": "number"}
SPECS = [
    _s("search_contacts", "Find contacts by name, company or job title.", {"query": S}, ["query"]),
    _s("get_contact", "Full profile: deals, recent activity and lead score.", {"contact_id": I}, ["contact_id"]),
    _s("list_deals", "List deals, optionally by stage and minimum value.", {"stage": {"type": "string", "enum": STAGES}, "min_value": N}, []),
    _s("pipeline_summary", "Deal count and value per stage plus weighted forecast.", {}, []),
    _s("stale_deals", "Open deals with no activity for N days (default 7), highest value first.", {"days": I}, []),
    _s("top_leads", "Highest-scoring contacts.", {"limit": I}, []),
    _s("score_lead", "Explainable lead score for one contact.", {"contact_id": I}, ["contact_id"]),
    _s("search_products", "Find products by name, category or SKU, with price and stock.", {"query": S}, []),
    _s("low_stock", "Products at or below their reorder level.", {}, []),
    _s("open_tickets", "Unresolved support tickets, oldest first.", {}, []),
    _s("send_email", "Draft an email to a contact. Queued for human approval; nothing is sent until approved.", {"contact_id": I, "subject": S, "body": S}, ["contact_id", "subject", "body"]),
    _s("create_task", "Create a follow-up task. Queued for human approval.", {"contact_id": I, "title": S, "due_in_days": I}, ["title"]),
    _s("update_deal_stage", "Move a deal to another stage. Queued for human approval.", {"deal_id": I, "stage": {"type": "string", "enum": STAGES}}, ["deal_id", "stage"]),
    _s("log_note", "Add a note to a contact's timeline. Queued for human approval.", {"contact_id": I, "note": S}, ["contact_id", "note"]),
]
