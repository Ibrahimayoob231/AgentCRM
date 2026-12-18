"""Numbers behind the report page and the AI analyst. One place, so a chart and the agent can never disagree.
Aggregation is done in Python over one filtered query: identical on SQLite and PostgreSQL and fine for tens of thousands
of order lines. Beyond that, move these sums into SQL or materialised views."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select

from .models import (PROB, REVENUE_STATUSES, STAGES, Activity, Company, Contact, Deal, Order, OrderItem, Organization,
                     Product, Ticket, User, utcnow)
from .tools import Ctx

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def _start(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=timezone.utc)


def _add_months(d: date, n: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(y, m + 1, 1)


def _label(d: date) -> str:
    return f"{MONTHS[d.month - 1]} {d.year % 100:02d}"


def sales_lines(ctx: Ctx, since: datetime | None = None, until: datetime | None = None) -> list[dict]:
    q = (select(Order.id, Order.order_date, Order.owner_id, Order.contact_id, OrderItem.qty, OrderItem.unit_price,
                OrderItem.unit_cost, OrderItem.discount, Product.id, Product.name, Product.category,
                Company.id, Company.name, Company.region, Company.industry, Contact.source)
         .select_from(OrderItem).join(Order, Order.id == OrderItem.order_id).join(Product, Product.id == OrderItem.product_id)
         .join(Contact, Contact.id == Order.contact_id).outerjoin(Company, Company.id == Contact.company_id)
         .where(*ctx.mine(Order), Order.status.in_(REVENUE_STATUSES)))
    if since:
        q = q.where(Order.order_date >= since)
    if until:
        q = q.where(Order.order_date < until)
    out = []
    for (oid, when, owner, cid, qty, price, cost, disc, pid, pname, cat, coid, coname, region, industry, source) in ctx.db.execute(q):
        revenue = qty * price * (1 - disc / 100)
        out.append(dict(order=oid, date=when.date(), owner=owner, contact=cid, qty=qty, revenue=revenue, cost=qty * cost,
                        product=pid, product_name=pname, category=cat, company=coid, company_name=coname or "Individual",
                        region=region or "Unassigned", industry=industry or "Unassigned", source=source))
    return out


def _totals(lines: list[dict]) -> dict:
    revenue = sum(x["revenue"] for x in lines)
    cost = sum(x["cost"] for x in lines)
    orders = len({x["order"] for x in lines})
    return dict(revenue=round(revenue), margin=round(revenue - cost), orders=orders, units=sum(x["qty"] for x in lines),
                margin_pct=round(100 * (revenue - cost) / revenue, 1) if revenue else 0,
                aov=round(revenue / orders) if orders else 0, customers=len({x["contact"] for x in lines}))


def _group(lines: list[dict], key: str, label: str | None = None, top: int | None = None) -> list[dict]:
    acc: dict = defaultdict(lambda: dict(revenue=0.0, cost=0.0, qty=0, orders=set()))
    names = {}
    for x in lines:
        a = acc[x[key]]
        a["revenue"] += x["revenue"]
        a["cost"] += x["cost"]
        a["qty"] += x["qty"]
        a["orders"].add(x["order"])
        names[x[key]] = x[label] if label else x[key]
    rows = [dict(id=k, label=str(names[k]), revenue=round(a["revenue"]), margin=round(a["revenue"] - a["cost"]),
                 units=a["qty"], orders=len(a["orders"])) for k, a in acc.items()]
    rows.sort(key=lambda r: (-r["revenue"], r["label"]))
    return rows[:top] if top else rows


def forecast(monthly: list[tuple[date, float]], horizon: int = 3) -> list[dict]:
    """Straight-line (least squares) trend over complete months. Deliberately simple and explainable."""
    if len(monthly) < 3:
        return []
    ys = [v for _, v in monthly]
    n = len(ys)
    mx, my = (n - 1) / 2, sum(ys) / n
    slope = sum((i - mx) * (y - my) for i, y in enumerate(ys)) / sum((i - mx) ** 2 for i in range(n))
    # monthly[-1] is the last complete month, so step 1 is the current month
    return [dict(label=_label(_add_months(monthly[-1][0], k)), value=round(max(0, my + slope * (n - 1 + k - mx))))
            for k in range(1, horizon + 1)]


def monthly_history(lines: list[dict], today: date, months: int = 12) -> list[tuple[date, float]]:
    """Revenue for complete months only, starting at the first month that has sales."""
    totals: dict = defaultdict(float)
    for x in lines:
        totals[x["date"].replace(day=1)] += x["revenue"]
    this = today.replace(day=1)
    series = [(m, totals.get(m, 0.0)) for m in (_add_months(this, -k) for k in range(months, 0, -1))]
    while series and series[0][1] == 0:
        series.pop(0)
    return series


def build_report(ctx: Ctx, start: date | None = None, end: date | None = None, category: str = "", region: str = "",
                 owner_id: int | None = None) -> dict:
    today = utcnow().date()
    end = min(end or today, today)
    start = start or _add_months(end.replace(day=1), -11)
    start = max(date(2000, 1, 1), min(start, end))
    span = (end - start).days + 1
    prev_start = start - timedelta(days=span)

    history_from = _add_months(today.replace(day=1), -13)
    everything = sales_lines(ctx, _start(min(prev_start, history_from)), _start(today + timedelta(days=1)))

    filters = dict(category=category or None, region=region or None, owner=owner_id)

    def apply(rows, skip: str = ""):
        return [x for x in rows if all(v is None or k == skip or x[k] == v for k, v in filters.items())]

    in_period = [x for x in everything if start <= x["date"] <= end]
    cur = apply(in_period)
    prev = apply([x for x in everything if prev_start <= x["date"] < start])

    # trend: by day for short ranges, otherwise by month
    daily = span <= 45
    buckets: dict = {}
    if daily:
        for i in range(span):
            d = start + timedelta(days=i)
            buckets[d] = [f"{d.day} {MONTHS[d.month - 1]}", 0.0, 0.0]
    else:
        m = start.replace(day=1)
        while m <= end:
            buckets[m] = [_label(m), 0.0, 0.0]
            m = _add_months(m, 1)
    for x in cur:
        b = buckets[x["date"] if daily else x["date"].replace(day=1)]
        b[1] += x["revenue"]
        b[2] += x["revenue"] - x["cost"]
    trend = [dict(label=a, revenue=round(r), margin=round(m)) for a, r, m in buckets.values()]

    users = dict(ctx.db.execute(select(User.id, User.name).where(User.org_id == ctx.org)).all())
    by_rep = _group(apply(in_period, "owner"), "owner")
    for r in by_rep:
        r["label"] = users.get(r["id"], "Unassigned")

    # sales pipeline, win rate and support, filtered by the same region / owner
    def contact_conds():
        conds = []
        if owner_id:
            conds.append(Contact.owner_id == owner_id)
        if region:
            conds.append(Contact.company_id.in_(select(Company.id).where(
                Company.org_id == ctx.org, Company.region == ("" if region == "Unassigned" else region))))
        return conds

    deals = ctx.db.execute(select(Deal.stage, Deal.value, Deal.updated).join(Contact, Contact.id == Deal.contact_id)
                           .where(*ctx.mine(Deal), *contact_conds())).all()
    funnel = [dict(stage=s, count=sum(1 for d in deals if d[0] == s), value=round(sum(d[1] for d in deals if d[0] == s)))
              for s in STAGES if s not in ("Won", "Lost")]
    closed = [d for d in deals if d[0] in ("Won", "Lost") and start <= d[2].date() <= end]
    won = sum(1 for d in closed if d[0] == "Won")

    tickets = ctx.db.execute(select(Ticket.status, Ticket.priority, Ticket.created, Ticket.resolved)
                             .join(Contact, Contact.id == Ticket.contact_id).where(*ctx.mine(Ticket), *contact_conds())).all()
    open_t = [t for t in tickets if t[0] != "Resolved"]
    hours = [(t[3] - t[2]).total_seconds() / 3600 for t in tickets if t[3] and start <= t[3].date() <= end]

    pq = select(Product).where(Product.org_id == ctx.org, Product.active.is_(True), Product.track_stock.is_(True))
    if category:
        pq = pq.where(Product.category == category)
    stocked = ctx.db.scalars(pq).all()
    recent_qty: dict = defaultdict(int)
    for x in everything:
        if x["date"] > today - timedelta(days=90):
            recent_qty[x["product"]] += x["qty"]
    inventory = []
    for p in stocked:
        per_day = recent_qty.get(p.id, 0) / 90
        inventory.append(dict(id=p.id, sku=p.sku, name=p.name, category=p.category, stock=p.stock,
                              reorder_level=p.reorder_level, value=round(p.stock * p.cost), low=p.stock <= p.reorder_level,
                              days_left=int(p.stock / per_day) if per_day else None))
    inventory.sort(key=lambda r: (not r["low"], r["days_left"] if r["days_left"] is not None else 10**9))

    org = ctx.db.get(Organization, ctx.org)
    month_revenue = sum(x["revenue"] for x in everything if x["date"] >= today.replace(day=1))
    history = monthly_history(apply(everything), today)

    now_t, before = _totals(cur), _totals(prev)

    def delta(k):
        return round(100 * (now_t[k] - before[k]) / before[k], 1) if before[k] else None

    return dict(
        period=dict(start=start, end=end, previous_start=prev_start, grain="day" if daily else "month"),
        kpis=dict(**now_t, delta={k: delta(k) for k in ("revenue", "margin", "orders", "aov", "customers")},
                  win_rate=round(100 * won / len(closed)) if closed else None,
                  open_pipeline=sum(f["value"] for f in funnel),
                  weighted_forecast=round(sum(f["value"] * PROB[f["stage"]] for f in funnel))),
        target=dict(monthly=org.monthly_target, achieved=round(month_revenue),
                    pct=round(100 * month_revenue / org.monthly_target) if org.monthly_target else None),
        trend=trend,
        history=[dict(label=_label(m), value=round(v)) for m, v in history],
        forecast=forecast(history),
        by_category=_group(apply(in_period, "category"), "category"),
        by_region=_group(apply(in_period, "region"), "region"),
        by_rep=by_rep,
        by_source=_group(cur, "source"),
        by_industry=_group(cur, "industry", top=8),
        top_products=_group(cur, "product", "product_name", top=8),
        top_customers=_group(cur, "company", "company_name", top=8),
        cube=_cube(apply(in_period, "category"), today=end),
        funnel=funnel,
        inventory=inventory,
        support=dict(open=len(open_t), urgent=sum(1 for t in open_t if t[1] in ("High", "Urgent")),
                     resolved=len(hours), avg_resolution_hours=round(sum(hours) / len(hours), 1) if hours else None,
                     by_priority=[dict(label=p, value=sum(1 for t in open_t if t[1] == p)) for p in ("Low", "Medium", "High", "Urgent")]),
        options=dict(categories=sorted({x["category"] for x in everything}), regions=sorted({x["region"] for x in everything}),
                     reps=[dict(id=k, name=v) for k, v in sorted(users.items(), key=lambda kv: kv[1])]),
    )


def _cube(lines: list[dict], today: date, months: int = 6) -> dict:
    """Category x month revenue, for the 3D bar view."""
    ms = [_add_months(today.replace(day=1), -k) for k in range(months - 1, -1, -1)]
    cats = [r["label"] for r in _group(lines, "category")][:6]
    grid: dict = defaultdict(float)
    for x in lines:
        grid[(x["category"], x["date"].replace(day=1))] += x["revenue"]
    return dict(months=[_label(m) for m in ms], categories=cats,
                values=[[round(grid.get((c, m), 0)) for m in ms] for c in cats])


def at_risk_customers(ctx: Ctx, days: int = 60, limit: int = 10) -> list[dict]:
    """Customers who bought before but not in the last N days, biggest past spend first."""
    rows = ctx.db.execute(select(Contact.id, Contact.name, func.max(Order.order_date), func.sum(Order.total), func.count(Order.id))
                          .join(Order, Order.contact_id == Contact.id)
                          .where(*ctx.mine(Contact), Order.status.in_(REVENUE_STATUSES))
                          .group_by(Contact.id, Contact.name)).all()
    now = utcnow()
    out = []
    for cid, name, last, total, n in rows:
        last = last if last.tzinfo else last.replace(tzinfo=timezone.utc)
        gap = (now - last).days
        if gap >= days:
            out.append(dict(contact_id=cid, name=name, days_since_order=gap, lifetime_value=round(float(total)), orders=n))
    return sorted(out, key=lambda r: -r["lifetime_value"])[:limit]
