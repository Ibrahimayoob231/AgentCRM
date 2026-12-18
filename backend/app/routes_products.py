"""Product-company modules: catalog and stock, sales orders, support tickets."""
import csv
import io
from datetime import datetime, time, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from .audit import record
from .deps import get_ctx, managers
from .models import (REVENUE_STATUSES, Activity, Company, Contact, Order, OrderItem, Organization, Product, Ticket, User,
                     utcnow)
from .schemas import OrderIn, OrderStatusIn, ProductIn, ProductPatch, StockAdjust, TicketIn, TicketPatch
from .tools import Ctx

router = APIRouter(prefix="/api")


def money(x: float) -> float:
    return round(float(x) + 1e-9, 2)


def line_total(qty: int, unit_price: float, discount: float) -> float:
    return money(qty * unit_price * (1 - discount / 100))


def next_number(ctx: Ctx, attr: str, prefix: str) -> str:
    """Per-company sequence. The row lock stops two people getting the same number."""
    org = ctx.db.scalar(select(Organization).where(Organization.id == ctx.org).with_for_update()
                        .execution_options(populate_existing=True))
    n = getattr(org, attr) + 1
    setattr(org, attr, n)
    return f"{prefix}-{n:05d}"


def _commit(ctx: Ctx, msg: str):
    try:
        ctx.db.commit()
    except IntegrityError:
        ctx.db.rollback()
        raise HTTPException(409, msg)


def _contact(ctx: Ctx, cid: int) -> Contact:
    c = ctx.db.scalar(select(Contact).where(Contact.id == cid, *ctx.mine(Contact)))
    if not c:
        raise HTTPException(404, "Contact not found")
    return c


# ------------------------------------------------------------------ products
def _product(p: Product, ctx: Ctx, sold: int = 0):
    d = dict(id=p.id, sku=p.sku, name=p.name, category=p.category, description=p.description, price=p.price, stock=p.stock,
             reorder_level=p.reorder_level, track_stock=p.track_stock, active=p.active, sold=sold,
             low=p.active and p.track_stock and p.stock <= p.reorder_level)
    if ctx.user.role != "sales":  # cost and margin are for admins and managers
        d["cost"] = p.cost
        d["margin_pct"] = round(100 * (p.price - p.cost) / p.price, 1) if p.price else 0
    return d


def _own_product(ctx: Ctx, pid: int, lock: bool = False) -> Product:
    q = select(Product).where(Product.id == pid, Product.org_id == ctx.org)
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    p = ctx.db.scalar(q)
    if not p:
        raise HTTPException(404, "Product not found")
    return p


def _sold(ctx: Ctx) -> dict[int, int]:
    return dict(ctx.db.execute(select(OrderItem.product_id, func.sum(OrderItem.qty)).join(Order, Order.id == OrderItem.order_id)
                               .where(Order.org_id == ctx.org, Order.status.in_(REVENUE_STATUSES))
                               .group_by(OrderItem.product_id)).all())


@router.get("/products")
def list_products(ctx: Ctx = Depends(get_ctx)):
    sold = _sold(ctx)
    rows = ctx.db.scalars(select(Product).where(Product.org_id == ctx.org).order_by(Product.category, Product.name))
    return [_product(p, ctx, int(sold.get(p.id, 0))) for p in rows]


@router.post("/products", status_code=201)
def create_product(b: ProductIn, ctx: Ctx = Depends(managers)):
    p = Product(org_id=ctx.org, **{**b.model_dump(), "sku": b.sku.upper()})
    ctx.db.add(p)
    record(ctx.db, ctx.user, "product.created", f"{p.sku} {p.name}")
    _commit(ctx, "A product with this SKU already exists")
    return _product(p, ctx)


@router.patch("/products/{pid}")
def patch_product(pid: int, b: ProductPatch, ctx: Ctx = Depends(managers)):
    p = _own_product(ctx, pid)
    changed = {k: v for k, v in b.model_dump(exclude_unset=True).items() if v is not None}
    if "sku" in changed:
        changed["sku"] = changed["sku"].upper()
    if "price" in changed and changed["price"] != p.price:
        record(ctx.db, ctx.user, "product.price", f"{p.sku}: {p.price:,.2f} → {changed['price']:,.2f}")
    for k, v in changed.items():
        setattr(p, k, v)
    _commit(ctx, "A product with this SKU already exists")
    return _product(p, ctx)


@router.post("/products/{pid}/stock")
def adjust_stock(pid: int, b: StockAdjust, ctx: Ctx = Depends(managers)):
    p = _own_product(ctx, pid, lock=True)
    if p.stock + b.delta < 0:
        raise HTTPException(409, f"Only {p.stock} in stock")
    p.stock += b.delta
    record(ctx.db, ctx.user, "stock.adjusted", f"{p.sku} {b.delta:+d} → {p.stock}. {b.reason}".strip())
    ctx.db.commit()
    return _product(p, ctx)


@router.delete("/products/{pid}", status_code=204)
def delete_product(pid: int, ctx: Ctx = Depends(managers)):
    p = _own_product(ctx, pid)
    if ctx.db.scalar(select(func.count()).select_from(OrderItem).where(OrderItem.product_id == pid)):
        raise HTTPException(409, "This product appears on orders. Mark it inactive instead of deleting it.")
    record(ctx.db, ctx.user, "product.deleted", f"{p.sku} {p.name}")
    ctx.db.execute(delete(Product).where(Product.id == pid, Product.org_id == ctx.org))
    ctx.db.commit()


@router.get("/products/export.csv")
def export_products(ctx: Ctx = Depends(managers)):
    safe = lambda v: "'" + v if isinstance(v, str) and v[:1] in "=+-@\t\r" else v
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["sku", "name", "category", "price", "cost", "stock", "reorder_level", "active"])
    for p in ctx.db.scalars(select(Product).where(Product.org_id == ctx.org).order_by(Product.sku)):
        w.writerow([safe(p.sku), safe(p.name), safe(p.category), p.price, p.cost, p.stock, p.reorder_level, p.active])
    return Response(out.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="products.csv"'})


# ------------------------------------------------------------------ orders
NEXT = {"Draft": ["Confirmed", "Cancelled"], "Confirmed": ["Shipped", "Cancelled"], "Shipped": ["Delivered", "Cancelled"],
        "Delivered": [], "Cancelled": []}


def _order(o: Order, contact: str, company: str | None, rep: str | None, items: list | None = None):
    d = dict(id=o.id, number=o.number, status=o.status, order_date=o.order_date, total=o.total, notes=o.notes,
             contact_id=o.contact_id, contact=contact, company=company, rep=rep, next=NEXT[o.status])
    if items is not None:
        d["items"] = items
    return d


def _order_query(ctx: Ctx):
    return (select(Order, Contact.name, Company.name, User.name).join(Contact, Contact.id == Order.contact_id)
            .outerjoin(Company, Company.id == Contact.company_id).outerjoin(User, User.id == Order.owner_id)
            .where(*ctx.mine(Order)))


@router.get("/orders")
def list_orders(status: str = "", limit: int = 100, offset: int = 0, ctx: Ctx = Depends(get_ctx)):
    q = _order_query(ctx)
    if status:
        q = q.where(Order.status == status)
    total = ctx.db.scalar(select(func.count()).select_from(q.subquery()))
    rows = ctx.db.execute(q.order_by(Order.order_date.desc(), Order.id.desc())
                          .limit(max(1, min(limit, 500))).offset(max(0, offset))).all()
    return dict(total=total, items=[_order(*r) for r in rows])


@router.get("/orders/{oid}")
def get_order(oid: int, ctx: Ctx = Depends(get_ctx)):
    row = ctx.db.execute(_order_query(ctx).where(Order.id == oid)).first()
    if not row:
        raise HTTPException(404, "Order not found")
    items = [dict(product_id=i.product_id, sku=p.sku, name=p.name, qty=i.qty, unit_price=i.unit_price, discount=i.discount,
                  total=line_total(i.qty, i.unit_price, i.discount))
             for i, p in ctx.db.execute(select(OrderItem, Product).join(Product, Product.id == OrderItem.product_id)
                                        .where(OrderItem.order_id == oid).order_by(OrderItem.id))]
    return _order(*row, items=items)


@router.post("/orders", status_code=201)
def create_order(b: OrderIn, ctx: Ctx = Depends(get_ctx)):
    c = _contact(ctx, b.contact_id)
    when = utcnow()
    if b.order_date and b.order_date != when.date():
        if b.order_date > when.date():
            raise HTTPException(400, "The order date can't be in the future")
        when = datetime.combine(b.order_date, time(12), tzinfo=timezone.utc)
    lines = []
    for ln in b.items:
        p = _own_product(ctx, ln.product_id)
        if not p.active:
            raise HTTPException(409, f"{p.name} is no longer sold")
        price = p.price if ln.unit_price is None else ln.unit_price
        if ctx.user.role == "sales":  # reps can give a discount, but can't rewrite the price list
            price = p.price
            if ln.discount > 25:
                raise HTTPException(403, "Discounts above 25% need a manager")
        lines.append(OrderItem(product_id=p.id, qty=ln.qty, unit_price=money(price), unit_cost=p.cost, discount=ln.discount))
    o = Order(org_id=ctx.org, number=next_number(ctx, "order_seq", "SO"), contact_id=c.id, owner_id=c.owner_id or ctx.uid,
              order_date=when, notes=b.notes.strip(), total=money(sum(line_total(x.qty, x.unit_price, x.discount) for x in lines)))
    ctx.db.add(o)
    ctx.db.flush()
    for x in lines:
        x.order_id = o.id
        ctx.db.add(x)
    record(ctx.db, ctx.user, "order.created", f"{o.number} for {c.name}: {o.total:,.2f}")
    ctx.db.commit()
    return dict(id=o.id, number=o.number, total=o.total, status=o.status)


@router.patch("/orders/{oid}/status")
def set_order_status(oid: int, b: OrderStatusIn, ctx: Ctx = Depends(get_ctx)):
    """Confirming takes stock; cancelling a confirmed or shipped order puts it back. Rows are locked so stock can't go negative."""
    o = ctx.db.scalar(select(Order).where(Order.id == oid, *ctx.mine(Order)).with_for_update()
                      .execution_options(populate_existing=True))
    if not o:
        raise HTTPException(404, "Order not found")
    if b.status not in NEXT[o.status]:
        raise HTTPException(409, f"A {o.status.lower()} order can't be changed to {b.status.lower()}")
    takes = o.status == "Draft" and b.status == "Confirmed"
    returns = o.status in ("Confirmed", "Shipped") and b.status == "Cancelled"
    if takes or returns:
        need: dict[int, int] = {}
        for i in ctx.db.scalars(select(OrderItem).where(OrderItem.order_id == o.id)):
            need[i.product_id] = need.get(i.product_id, 0) + i.qty
        for pid in sorted(need):  # fixed lock order prevents deadlocks
            p = _own_product(ctx, pid, lock=True)
            if not p.track_stock:
                continue
            if takes and p.stock < need[pid]:
                ctx.db.rollback()
                raise HTTPException(409, f"Not enough stock of {p.name}: {p.stock} left, {need[pid]} needed")
            p.stock += -need[pid] if takes else need[pid]
    if takes:
        ctx.db.add(Activity(org_id=ctx.org, contact_id=o.contact_id, type="note", note=f"Order {o.number} confirmed ({o.total:,.0f})"))
    record(ctx.db, ctx.user, "order.status", f"{o.number}: {o.status} → {b.status}")
    o.status = b.status
    ctx.db.commit()
    return dict(id=o.id, status=o.status, next=NEXT[o.status])


@router.delete("/orders/{oid}", status_code=204)
def delete_order(oid: int, ctx: Ctx = Depends(get_ctx)):
    o = ctx.db.scalar(select(Order).where(Order.id == oid, *ctx.mine(Order)).with_for_update())
    if not o:
        raise HTTPException(404, "Order not found")
    if o.status != "Draft":
        raise HTTPException(409, "Only draft orders can be deleted. Cancel it instead.")
    record(ctx.db, ctx.user, "order.deleted", o.number)
    ctx.db.execute(delete(Order).where(Order.id == oid))
    ctx.db.commit()


# ------------------------------------------------------------------ tickets
@router.get("/tickets")
def list_tickets(ctx: Ctx = Depends(get_ctx)):
    rows = ctx.db.execute(select(Ticket, Contact.name, Product.name).join(Contact, Contact.id == Ticket.contact_id)
                          .outerjoin(Product, Product.id == Ticket.product_id).where(*ctx.mine(Ticket))
                          .order_by(Ticket.id.desc()).limit(300))
    return [dict(id=t.id, number=t.number, subject=t.subject, description=t.description, priority=t.priority, status=t.status,
                 created=t.created, resolved=t.resolved, contact_id=t.contact_id, contact=c, product=p) for t, c, p in rows]


@router.post("/tickets", status_code=201)
def create_ticket(b: TicketIn, ctx: Ctx = Depends(get_ctx)):
    c = _contact(ctx, b.contact_id)
    if b.product_id is not None:
        _own_product(ctx, b.product_id)
    t = Ticket(org_id=ctx.org, number=next_number(ctx, "ticket_seq", "TK"), contact_id=c.id, product_id=b.product_id,
               subject=b.subject, description=b.description.strip(), priority=b.priority)
    ctx.db.add(t)
    ctx.db.commit()
    return dict(id=t.id, number=t.number)


@router.patch("/tickets/{tid}")
def patch_ticket(tid: int, b: TicketPatch, ctx: Ctx = Depends(get_ctx)):
    t = ctx.db.scalar(select(Ticket).where(Ticket.id == tid, *ctx.mine(Ticket)))
    if not t:
        raise HTTPException(404, "Ticket not found")
    if b.priority:
        t.priority = b.priority
    if b.status and b.status != t.status:
        t.status = b.status
        t.resolved = utcnow() if b.status == "Resolved" else None
    ctx.db.commit()
    return dict(id=t.id, status=t.status, priority=t.priority)
