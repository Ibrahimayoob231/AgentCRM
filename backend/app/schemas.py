"""Request bodies. Validation happens here so route code can trust its inputs."""
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints

Stage = Literal["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]
Source = Literal["Referral", "Inbound", "Event", "Outbound"]
Role = Literal["admin", "manager", "sales"]
OrderStatus = Literal["Draft", "Confirmed", "Shipped", "Delivered", "Cancelled"]
TicketStatus = Literal["Open", "In progress", "Resolved"]
Priority = Literal["Low", "Medium", "High", "Urgent"]
Region = Literal["", "South", "North", "West", "East"]


def Text_(max_length: int, min_length: int = 1):
    """A string that is trimmed first, so "   " doesn't pass as a name."""
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]


class Register(BaseModel):
    company_name: str = Field("", max_length=160)
    name: Text_(120)
    email: EmailStr
    password: Password
    sample_data: bool = False


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: Password


class UserIn(BaseModel):
    name: Text_(120)
    email: EmailStr
    role: Role = "sales"
    password: Password


class UserPatch(BaseModel):
    name: Text_(120) | None = None
    role: Role | None = None
    active: bool | None = None
    password: Password | None = None


class OrgPatch(BaseModel):
    name: Text_(160) | None = None
    monthly_target: float | None = Field(None, ge=0, le=1e11)


class ContactIn(BaseModel):
    name: Text_(160)
    email: EmailStr
    title: str = Field("", max_length=120)
    phone: str = Field("", max_length=40)
    source: Source = "Inbound"
    company: str = Field("", max_length=160)  # name; created if it doesn't exist yet
    region: Region = ""
    owner_id: int | None = None


class ContactPatch(BaseModel):
    name: Text_(160) | None = None
    email: EmailStr | None = None
    title: str | None = Field(None, max_length=120)
    phone: str | None = Field(None, max_length=40)
    source: Source | None = None
    company: str | None = Field(None, max_length=160)
    owner_id: int | None = None


class DealIn(BaseModel):
    contact_id: int
    name: Text_(200)
    value: float = Field(0, ge=0, le=1e11)
    stage: Stage = "Lead"


class DealPatch(BaseModel):
    name: Text_(200) | None = None
    value: float | None = Field(None, ge=0, le=1e11)
    stage: Stage | None = None


class StageIn(BaseModel):
    stage: Stage


class TaskIn(BaseModel):
    contact_id: int | None = None
    title: Text_(240)
    due_in_days: int = Field(2, ge=0, le=365)


class TaskPatch(BaseModel):
    done: bool | None = None
    title: Text_(240) | None = None


class ActivityIn(BaseModel):
    type: Literal["note", "call", "meeting", "email"] = "note"
    note: Text_(2000)


class ProductIn(BaseModel):
    sku: Text_(40)
    name: Text_(160)
    category: Text_(60) = "General"
    description: str = Field("", max_length=4000)
    price: float = Field(0, ge=0, le=1e9)
    cost: float = Field(0, ge=0, le=1e9)
    stock: int = Field(0, ge=0, le=10_000_000)
    reorder_level: int = Field(10, ge=0, le=10_000_000)
    track_stock: bool = True
    active: bool = True


class ProductPatch(BaseModel):
    sku: Text_(40) | None = None
    name: Text_(160) | None = None
    category: Text_(60) | None = None
    description: str | None = Field(None, max_length=4000)
    price: float | None = Field(None, ge=0, le=1e9)
    cost: float | None = Field(None, ge=0, le=1e9)
    reorder_level: int | None = Field(None, ge=0, le=10_000_000)
    track_stock: bool | None = None
    active: bool | None = None


class StockAdjust(BaseModel):
    delta: int = Field(ge=-1_000_000, le=1_000_000)
    reason: str = Field("", max_length=200)


class OrderLine(BaseModel):
    product_id: int
    qty: int = Field(gt=0, le=100_000)
    unit_price: float | None = Field(None, ge=0, le=1e9)  # defaults to the list price
    discount: float = Field(0, ge=0, le=100)


class OrderIn(BaseModel):
    contact_id: int
    items: list[OrderLine] = Field(min_length=1, max_length=100)
    notes: str = Field("", max_length=2000)
    order_date: date | None = None


class OrderStatusIn(BaseModel):
    status: OrderStatus


class TicketIn(BaseModel):
    contact_id: int
    product_id: int | None = None
    subject: Text_(200)
    description: str = Field("", max_length=4000)
    priority: Priority = "Medium"


class TicketPatch(BaseModel):
    status: TicketStatus | None = None
    priority: Priority | None = None


class ImportIn(BaseModel):
    csv_text: str = Field(max_length=2_000_000)


class Chat(BaseModel):
    message: Text_(4000)
    history: list = Field(default_factory=list, max_length=40)
