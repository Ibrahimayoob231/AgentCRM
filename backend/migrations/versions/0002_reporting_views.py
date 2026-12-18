"""Flat, read-only views so Power BI, Tableau or Excel can report without knowing the table layout."""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

VIEWS = {
    "vw_sales_lines": """
        SELECT o.org_id, o.number AS order_number, o.order_date, o.status, u.name AS sales_rep,
               c.name AS contact, co.name AS customer, co.region, co.industry, c.source AS lead_source,
               p.category, p.sku, p.name AS product, i.qty, i.unit_price, i.discount AS discount_pct,
               ROUND(i.qty * i.unit_price * (100 - i.discount) / 100.0, 2) AS revenue,
               ROUND(i.qty * i.unit_cost, 2) AS cost,
               ROUND(i.qty * i.unit_price * (100 - i.discount) / 100.0 - i.qty * i.unit_cost, 2) AS margin
        FROM order_items i
        JOIN orders o ON o.id = i.order_id
        JOIN products p ON p.id = i.product_id
        JOIN contacts c ON c.id = o.contact_id
        LEFT JOIN companies co ON co.id = c.company_id
        LEFT JOIN users u ON u.id = o.owner_id
        WHERE o.status IN ('Confirmed', 'Shipped', 'Delivered')""",
    "vw_pipeline": """
        SELECT d.org_id, d.name AS deal, d.stage, d.value, d.created, d.updated, c.name AS contact,
               co.name AS customer, co.region, u.name AS owner
        FROM deals d
        JOIN contacts c ON c.id = d.contact_id
        LEFT JOIN companies co ON co.id = c.company_id
        LEFT JOIN users u ON u.id = c.owner_id""",
    "vw_tickets": """
        SELECT t.org_id, t.number, t.subject, t.priority, t.status, t.created, t.resolved, c.name AS contact,
               co.name AS customer, p.name AS product
        FROM tickets t
        JOIN contacts c ON c.id = t.contact_id
        LEFT JOIN companies co ON co.id = c.company_id
        LEFT JOIN products p ON p.id = t.product_id""",
}


def upgrade():
    for name, body in VIEWS.items():
        op.execute(f"CREATE VIEW {name} AS {body}")


def downgrade():
    for name in VIEWS:
        op.execute(f"DROP VIEW {name}")
