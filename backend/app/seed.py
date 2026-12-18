"""Optional sample data for a product company (synthetic). Every address ends in .example, a reserved domain that can
never receive mail. The two sample sales reps are inactive accounts: they own data but nobody can sign in as them."""
import random
import secrets
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (Activity, Company, Contact, Deal, Order, OrderItem, Organization, Product, Task, Ticket, User, utcnow)
from .security import hash_password

COMPANIES = [("Kerala Spice Traders", "Retail", "South"), ("Technopark Labs", "Software", "South"), ("Malabar Logistics", "Logistics", "South"),
             ("Backwater Hospitality", "Travel", "South"), ("Coastal Agro Foods", "Food", "West"), ("Nila Healthcare", "Healthcare", "South"),
             ("Periyar Textiles", "Manufacturing", "West"), ("Vizhinjam Marine", "Shipping", "South"), ("Aravalli Steel Works", "Manufacturing", "North"),
             ("Yamuna Retail Group", "Retail", "North"), ("Sundarban Cold Chain", "Logistics", "East"), ("Deccan Auto Parts", "Manufacturing", "West"),
             ("Hooghly Pharma", "Healthcare", "East"), ("Sahyadri Farms", "Food", "West")]
# sku, name, category, price, cost, stock, reorder level, tracks stock
PRODUCTS = [("SEN-TMP", "Temperature sensor", "IoT hardware", 2400, 1350, 340, 80, True),
            ("SEN-HUM", "Humidity sensor", "IoT hardware", 2100, 1200, 46, 60, True),
            ("GW-4G", "4G edge gateway", "IoT hardware", 14500, 9100, 58, 20, True),
            ("GW-LORA", "LoRa gateway", "IoT hardware", 18900, 12200, 9, 12, True),
            ("TRK-GPS", "GPS asset tracker", "IoT hardware", 5200, 3100, 120, 40, True),
            ("BC-HH", "Handheld barcode scanner", "Devices", 7800, 5200, 75, 25, True),
            ("PR-LBL", "Label printer", "Devices", 11200, 7900, 0, 10, True),
            ("TAB-RG", "Rugged tablet", "Devices", 32500, 24800, 31, 10, True),
            ("ACC-BAT", "Battery pack", "Accessories", 950, 420, 510, 100, True),
            ("ACC-MNT", "Mounting kit", "Accessories", 450, 180, 640, 150, True),
            ("ACC-CBL", "Industrial cable set", "Accessories", 700, 310, 88, 100, True),
            ("SW-AN-Y", "Analytics suite (1 year)", "Software", 48000, 6000, 0, 0, False),
            ("SW-FM-Y", "Fleet manager (1 year)", "Software", 36000, 5000, 0, 0, False),
            ("SRV-INST", "On-site installation", "Services", 12000, 7000, 0, 0, False),
            ("SRV-AMC", "Annual maintenance", "Services", 24000, 11000, 0, 0, False)]
FIRST = ["Anjali", "Rahul", "Meera", "Arjun", "Divya", "Vishnu", "Sneha", "Kiran", "Nikhil", "Lakshmi", "Anand", "Priya", "Sreejith", "Neha", "Rohit", "Farah"]
LAST = ["Nair", "Menon", "Pillai", "Varma", "Krishnan", "Iyer", "Thomas", "George", "Kurup", "Panicker", "Sharma", "Das"]
TITLES = ["CEO", "CTO", "VP Operations", "Head of Procurement", "Director of IT", "Operations Manager", "Marketing Manager", "Purchase Executive", "Founder"]
SOURCES = ["Referral", "Inbound", "Event", "Outbound"]
STAGE_POOL = ["Lead", "Lead", "Qualified", "Qualified", "Proposal", "Negotiation", "Won", "Won", "Lost"]
NOTES = ["Discussed requirements", "Sent pricing", "Asked for demo", "Waiting on budget approval", "Intro call done", "Shared case study"]
ISSUES = ["Device not syncing", "Invoice correction needed", "Battery drains quickly", "Dashboard login problem", "Request for training",
          "Damaged on delivery", "Firmware update failed", "Report export is slow"]


def has_data(db: Session, org: int) -> bool:
    return any(db.scalar(select(func.count()).select_from(m).where(m.org_id == org)) for m in (Contact, Product, Order))


def seed_sample(db: Session, admin: User, n_contacts: int = 48) -> int:
    org_id = admin.org_id
    org = db.scalar(select(Organization).where(Organization.id == org_id).with_for_update().execution_options(populate_existing=True))
    if has_data(db, org_id):
        db.rollback()
        return 0
    rnd = random.Random(7)
    now = utcnow()
    org.monthly_target = 1_500_000

    reps = [admin]
    unusable = hash_password(secrets.token_urlsafe(32))
    for name in ("Sample rep: Devika", "Sample rep: Imran"):
        u = User(org_id=org_id, name=name, email=f"{name.split()[-1].lower()}.{org_id}@sample.example", role="sales",
                 active=False, password_hash=unusable)
        db.add(u)
        reps.append(u)

    products = []
    for sku, name, cat, price, cost, stock, level, tracked in PRODUCTS:
        p = Product(org_id=org_id, sku=sku, name=name, category=cat, price=price, cost=cost, stock=stock,
                    reorder_level=level, track_stock=tracked)
        db.add(p)
        products.append(p)

    comps = []
    for name, industry, region in COMPANIES:
        c = db.scalar(select(Company).where(Company.org_id == org_id, Company.name == name))
        if not c:
            c = Company(org_id=org_id, name=name, industry=industry, region=region, size=rnd.randint(40, 1500))
            db.add(c)
        comps.append(c)
    db.flush()

    contacts, used = [], set()
    while len(contacts) < n_contacts:
        nm = f"{rnd.choice(FIRST)} {rnd.choice(LAST)}"
        co = comps[len(contacts) % len(comps)]
        email = nm.lower().replace(" ", ".") + "@" + co.name.split()[0].lower() + ".example"
        if email in used:
            continue
        used.add(email)
        created = now - timedelta(days=rnd.randint(30, 420))
        ct = Contact(org_id=org_id, owner_id=rnd.choice(reps).id, company_id=co.id, name=nm, email=email,
                     title=rnd.choice(TITLES), source=rnd.choice(SOURCES), created=created)
        db.add(ct)
        contacts.append(ct)
    db.flush()

    for ct in contacts:
        co = next(c for c in comps if c.id == ct.company_id)
        stage = rnd.choice(STAGE_POOL)
        d = Deal(org_id=org_id, contact_id=ct.id, created=ct.created, updated=now - timedelta(days=rnd.randint(0, 60)),
                 name=f"{co.name} - {rnd.choice(['Sensor rollout', 'Fleet tracking', 'Warehouse upgrade', 'Analytics pilot'])}",
                 value=rnd.choice([15000, 40000, 90000, 150000, 240000, 400000]), stage=stage)
        db.add(d)
        db.flush()
        last_touch = rnd.choice([1, 2, 4, 6, 9, 12, 18, 25, 40])
        for k in range(rnd.randint(1, 5)):
            db.add(Activity(org_id=org_id, contact_id=ct.id, deal_id=d.id, type=rnd.choice(["call", "email", "meeting", "note"]),
                            note=rnd.choice(NOTES), created=now - timedelta(days=last_touch + k * rnd.randint(2, 6))))

    # ~14 months of orders with gentle growth, a festive-season bump and a few customers who stop buying
    buyers = contacts[:34]
    lapsed = {c.id for c in buyers[-6:]}
    orders = []
    for days_ago in range(425, -1, -1):
        when = now - timedelta(days=days_ago, minutes=rnd.randint(0, 600))
        rate = 0.55 + 0.5 * (1 - days_ago / 425) + (0.25 if when.month in (10, 11) else 0)
        for _ in range(int(rate) + (rnd.random() < rate % 1)):
            pool = [c for c in buyers if c.id not in lapsed or days_ago > 100]
            orders.append((when, rnd.choice(pool), days_ago))
    for when, ct, days_ago in orders:
        lines = []
        for p in rnd.sample(products, rnd.randint(1, 3)):
            qty = rnd.randint(2, 14) if p.price < 6000 else rnd.randint(1, 3)
            lines.append(dict(product_id=p.id, qty=qty, unit_price=p.price, unit_cost=p.cost, discount=rnd.choice([0, 0, 0, 5, 10])))
        total = round(sum(x["qty"] * x["unit_price"] * (1 - x["discount"] / 100) for x in lines), 2)
        status = "Delivered" if days_ago > 12 else rnd.choice(["Confirmed", "Shipped", "Draft"] if days_ago < 5 else ["Shipped", "Delivered"])
        if rnd.random() < 0.03:
            status = "Cancelled"
        org.order_seq += 1
        o = Order(org_id=org_id, number=f"SO-{org.order_seq:05d}", contact_id=ct.id, owner_id=ct.owner_id, status=status,
                  order_date=when, total=total, created=when)
        db.add(o)
        db.flush()
        for x in lines:
            db.add(OrderItem(order_id=o.id, **x))

    for i in range(26):
        ct, p = rnd.choice(buyers), rnd.choice(products)
        opened = now - timedelta(days=rnd.randint(0, 70), hours=rnd.randint(0, 20))
        status = "Resolved" if (now - opened).days > 14 or i % 3 == 0 else rnd.choice(["Open", "In progress"])
        org.ticket_seq += 1
        db.add(Ticket(org_id=org_id, number=f"TK-{org.ticket_seq:05d}", contact_id=ct.id, product_id=p.id,
                      subject=rnd.choice(ISSUES), priority=rnd.choice(["Low", "Medium", "Medium", "High", "Urgent"]),
                      status=status, created=opened,
                      resolved=min(now, opened + timedelta(hours=rnd.randint(3, 90))) if status == "Resolved" else None))

    for title, days in (("Prepare the monthly sales review", 2), ("Check supplier lead time for label printers", 1)):
        db.add(Task(org_id=org_id, owner_id=admin.id, title=title, due=now + timedelta(days=days)))
    db.commit()
    return len(contacts)
