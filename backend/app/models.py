"""Database tables. Every business row carries org_id (the company using the CRM), so companies never see each other's data.
Inside a company, the "sales" role additionally sees only the customers it owns (see tools.Ctx.mine)."""
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, String, Text,
                        UniqueConstraint)
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import TypeDecorator

from .database import Base

STAGES = ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]
PROB = {"Lead": .1, "Qualified": .25, "Proposal": .5, "Negotiation": .75, "Won": 1.0, "Lost": 0.0}
ROLES = ["admin", "manager", "sales"]
ORDER_STATUSES = ["Draft", "Confirmed", "Shipped", "Delivered", "Cancelled"]
REVENUE_STATUSES = ["Confirmed", "Shipped", "Delivered"]
TICKET_STATUSES = ["Open", "In progress", "Resolved"]
PRIORITIES = ["Low", "Medium", "High", "Urgent"]
REGIONS = ["South", "North", "West", "East"]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UTCDateTime(TypeDecorator):
    """Stores naive UTC, returns timezone-aware UTC. Behaves the same on SQLite and PostgreSQL."""
    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value, dialect):
        return value.replace(tzinfo=timezone.utc) if value else None


def Money():
    return Numeric(14, 2, asdecimal=False)


def _pk():
    return mapped_column(Integer, primary_key=True)


def _org():
    return mapped_column(Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True)


def _fk(target: str, ondelete: str = "CASCADE", nullable: bool = False):
    return mapped_column(Integer, ForeignKey(target, ondelete=ondelete), nullable=nullable, index=True)


def _now():
    return mapped_column(UTCDateTime, default=utcnow)


class Organization(Base):
    """The business that uses the CRM (not to be confused with `companies`, which are its customers)."""
    __tablename__ = "organizations"
    id: Mapped[int] = _pk()
    name: Mapped[str] = mapped_column(String(160))
    monthly_target: Mapped[float] = mapped_column(Money(), default=0)
    order_seq: Mapped[int] = mapped_column(Integer, default=0)
    ticket_seq: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[datetime] = _now()


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(20), default="sales")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    password_hash: Mapped[str] = mapped_column(String(255))
    created: Mapped[datetime] = _now()
    last_login: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    user_name: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(60))
    detail: Mapped[str] = mapped_column(String(400), default="")
    created: Mapped[datetime] = _now()


class Company(Base):
    """A customer account."""
    __tablename__ = "companies"
    __table_args__ = (UniqueConstraint("org_id", "name"),)
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    name: Mapped[str] = mapped_column(String(160))
    industry: Mapped[str] = mapped_column(String(80), default="")
    region: Mapped[str] = mapped_column(String(40), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)


class Contact(Base):
    __tablename__ = "contacts"
    __table_args__ = (UniqueConstraint("org_id", "email"),)
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    owner_id: Mapped[int | None] = _fk("users.id", "SET NULL", True)
    company_id: Mapped[int | None] = _fk("companies.id", "SET NULL", True)
    name: Mapped[str] = mapped_column(String(160), index=True)
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str] = mapped_column(String(40), default="")
    title: Mapped[str] = mapped_column(String(120), default="")
    source: Mapped[str] = mapped_column(String(40), default="Inbound")
    created: Mapped[datetime] = _now()


class Deal(Base):
    __tablename__ = "deals"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    contact_id: Mapped[int] = _fk("contacts.id")
    name: Mapped[str] = mapped_column(String(200))
    value: Mapped[float] = mapped_column(Money(), default=0)
    stage: Mapped[str] = mapped_column(String(20), default="Lead", index=True)
    created: Mapped[datetime] = _now()
    updated: Mapped[datetime] = _now()


class Activity(Base):
    __tablename__ = "activities"
    __table_args__ = (Index("ix_activities_org_contact_created", "org_id", "contact_id", "created"),)
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    contact_id: Mapped[int] = _fk("contacts.id")
    deal_id: Mapped[int | None] = _fk("deals.id", "SET NULL", True)
    type: Mapped[str] = mapped_column(String(20))
    note: Mapped[str] = mapped_column(Text, default="")
    created: Mapped[datetime] = _now()


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    owner_id: Mapped[int | None] = _fk("users.id", "SET NULL", True)
    contact_id: Mapped[int | None] = _fk("contacts.id", "CASCADE", True)  # empty for internal work such as restocking
    title: Mapped[str] = mapped_column(String(240))
    due: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    by_agent: Mapped[bool] = mapped_column(Boolean, default=False)
    created: Mapped[datetime] = _now()


class Email(Base):
    __tablename__ = "emails"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    contact_id: Mapped[int] = _fk("contacts.id")
    subject: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="logged")  # sent | logged | failed
    error: Mapped[str] = mapped_column(Text, default="")
    created: Mapped[datetime] = _now()


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("org_id", "sku"), CheckConstraint("stock >= 0", name="stock_not_negative"))
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    sku: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60), default="General")
    description: Mapped[str] = mapped_column(Text, default="")
    price: Mapped[float] = mapped_column(Money(), default=0)
    cost: Mapped[float] = mapped_column(Money(), default=0)
    stock: Mapped[int] = mapped_column(Integer, default=0)
    reorder_level: Mapped[int] = mapped_column(Integer, default=10)
    track_stock: Mapped[bool] = mapped_column(Boolean, default=True)  # off for services and licences
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created: Mapped[datetime] = _now()


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (UniqueConstraint("org_id", "number"),)
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    number: Mapped[str] = mapped_column(String(20))
    contact_id: Mapped[int] = _fk("contacts.id")
    owner_id: Mapped[int | None] = _fk("users.id", "SET NULL", True)  # salesperson credited with the sale
    status: Mapped[str] = mapped_column(String(20), default="Draft", index=True)
    order_date: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    total: Mapped[float] = mapped_column(Money(), default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    created: Mapped[datetime] = _now()


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (CheckConstraint("qty > 0", name="qty_positive"),)
    id: Mapped[int] = _pk()
    order_id: Mapped[int] = _fk("orders.id")
    product_id: Mapped[int] = _fk("products.id", "RESTRICT")  # a product that was ever sold cannot be deleted
    qty: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[float] = mapped_column(Money())
    unit_cost: Mapped[float] = mapped_column(Money())  # copied at sale time so margins don't change retroactively
    discount: Mapped[float] = mapped_column(Numeric(5, 2, asdecimal=False), default=0)


class Ticket(Base):
    __tablename__ = "tickets"
    __table_args__ = (UniqueConstraint("org_id", "number"),)
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    number: Mapped[str] = mapped_column(String(20))
    contact_id: Mapped[int] = _fk("contacts.id")
    product_id: Mapped[int | None] = _fk("products.id", "SET NULL", True)
    subject: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    status: Mapped[str] = mapped_column(String(20), default="Open", index=True)
    created: Mapped[datetime] = _now()
    resolved: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class Run(Base):
    __tablename__ = "runs"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    user_id: Mapped[int] = _fk("users.id")
    agent: Mapped[str] = mapped_column(String(30))
    prompt: Mapped[str] = mapped_column(Text)
    steps: Mapped[list] = mapped_column(JSON, default=list)
    answer: Mapped[str] = mapped_column(Text, default="")
    report: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # findings and charts from the analyst
    mode: Mapped[str] = mapped_column(String(20))
    created: Mapped[datetime] = _now()


class Action(Base):
    """A change an agent wants to make. Nothing is written to the CRM until a human approves it."""
    __tablename__ = "actions"
    id: Mapped[int] = _pk()
    org_id: Mapped[int] = _org()
    user_id: Mapped[int] = _fk("users.id")
    run_id: Mapped[int | None] = _fk("runs.id", "SET NULL", True)
    tool: Mapped[str] = mapped_column(String(40))
    args: Mapped[dict] = mapped_column(JSON, default=dict)
    preview: Mapped[dict] = mapped_column(JSON, default=dict)
    summary: Mapped[str] = mapped_column(String(400))
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)  # pending|approved|rejected|failed
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created: Mapped[datetime] = _now()
    decided: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
