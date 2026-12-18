# AgentCRM 3.0: CRM for product companies

Customers, products and stock, orders, support tickets, a Power BI style report page, an AI analyst and approval-gated AI agents. FastAPI + PostgreSQL, React + three.js.

**Start here: [POSTGRESQL_GUIDE.md](POSTGRESQL_GUIDE.md)** (database setup, admin creation, Docker, Power BI/Tableau).

## What's inside
* **Companies and roles**: each signup creates a company workspace and its admin. Admins add team members (Team page) as *admin*, *manager* or *sales*. Sales reps see only their own customers; costs and margins are hidden from them. Deactivating a user or changing a password ends their sessions. Activity log for admins.
* **Product company modules**: catalog with SKUs, cost, margin, stock and reorder levels; orders (draft → confirmed → shipped → delivered, stock taken and returned atomically, row-locked so stock never goes negative); support tickets; customer regions.
* **Reports**: executive, sales, products/stock, team/support tabs; click-to-filter; date ranges; 3D sales cube; 3-month forecast; monthly target gauge; table view for every chart; CSV and print/PDF. PostgreSQL views for Power BI and Tableau.
* **AI analyst**: investigates sales, stock, churn, pipeline and support, produces findings and charts from database numbers, and proposes tasks that wait for approval. Rule-based without an API key; Claude with `ANTHROPIC_API_KEY`.
* **Look**: 4 colour themes (2 dark), 6 animated backgrounds, 3D tilt cards, page transitions, animated counters. "Calm" mode (also follows OS reduced-motion) turns motion off.
* **Backend**: Alembic migrations (run automatically), argon2 passwords, login throttling, CSRF header, company isolation on every query, audit log.

## Run locally
```bash
cd backend && pip install -r requirements.txt && python -m app.manage check-db && uvicorn app.main:app --reload --port 8000
cd frontend && npm install && npm run dev      # http://localhost:5173
```
Tests: `cd backend && pip install -r requirements-dev.txt && pytest` (SQLite) or `TEST_DATABASE_URL=postgresql://user:pass@localhost/test pytest`. 40 tests pass on both.

## Honest limits
* Not verified: a live Claude API call (no key was available; the loop is tested with a mocked client), real SMTP delivery to a real inbox, Docker build (Docker was not available).
* Version 2.0 databases are not upgraded in place; use a new database and CSV export/import.
* Login throttling is in memory (use Redis for several server processes). No password-reset email or email verification yet; admins reset passwords.
* Reports aggregate in Python, fine for tens of thousands of order lines. Beyond that, move sums into SQL.
* The forecast is a straight-line trend, a guide only.
