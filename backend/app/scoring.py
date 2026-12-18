"""Transparent lead score (0-100) with reasons. Computed for many contacts in 3 queries, so it scales to real data."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import case, func, select

from .models import STAGES, Activity, Contact, Deal


def _days(ts: datetime, now: datetime) -> int:
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return max(0, (now - ts).days)


def score_many(ctx, contact_ids: list[int] | None = None) -> dict[int, dict]:
    db = ctx.db
    now = datetime.now(timezone.utc)
    cut30 = now - timedelta(days=30)

    cq = select(Contact).where(*ctx.mine(Contact))
    if contact_ids is not None:
        cq = cq.where(Contact.id.in_(contact_ids or [-1]))
    contacts = db.scalars(cq).all()

    aq = (select(Activity.contact_id, func.max(Activity.created), func.sum(case((Activity.created >= cut30, 1), else_=0)))
          .where(*ctx.mine(Activity)).group_by(Activity.contact_id))
    acts = {cid: (last, int(n or 0)) for cid, last, n in db.execute(aq)}

    dq = (select(Deal.contact_id, Deal.stage, func.sum(Deal.value))
          .where(*ctx.mine(Deal), Deal.stage.notin_(["Won", "Lost"])).group_by(Deal.contact_id, Deal.stage))
    open_deals: dict[int, list] = defaultdict(list)
    for cid, stage, total in db.execute(dq):
        open_deals[cid].append((stage, float(total or 0)))

    out = {}
    for c in contacts:
        last, n30 = acts.get(c.id, (None, 0))
        pts, why = 0, []
        d = _days(last, now) if last else 999
        r = 25 if d <= 3 else 18 if d <= 7 else 10 if d <= 14 else 3 if d <= 30 else 0
        pts += r
        why.append(f"Last touch {d} days ago (+{r})" if last else "No activity yet (+0)")
        e = min(20, n30 * 4)
        pts += e
        why.append(f"{n30} interactions in 30 days (+{e})")
        val = sum(v for _, v in open_deals[c.id])
        v = 20 if val >= 50000 else 14 if val >= 20000 else 8 if val >= 5000 else 3 if val else 0
        pts += v
        why.append(f"Open deal value ₹{val:,.0f} (+{v})")
        t = (c.title or "").lower()
        s = 15 if any(k in t for k in ["ceo", "cto", "vp", "head", "director", "founder"]) else 8 if "manager" in t else 3
        pts += s
        why.append(f"Seniority: {c.title or 'unknown'} (+{s})")
        stg = max((st for st, _ in open_deals[c.id]), key=STAGES.index, default=None)
        p = {"Proposal": 15, "Negotiation": 15, "Qualified": 9, "Lead": 4}.get(stg, 0)
        pts += p
        why.append(f"Stage: {stg or 'none'} (+{p})")
        so = {"Referral": 5, "Inbound": 4, "Event": 3, "Outbound": 1}.get(c.source, 0)
        pts += so
        why.append(f"Source: {c.source} (+{so})")
        band = "Hot" if pts >= 70 else "Warm" if pts >= 45 else "Cold"
        out[c.id] = dict(contact_id=c.id, name=c.name, score=pts, band=band, reasons=why, open_value=val,
                         days_silent=d if last else None)
    return out


def score_one(ctx, contact_id: int) -> dict | None:
    return score_many(ctx, [contact_id]).get(contact_id)
