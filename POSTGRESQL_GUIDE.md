# Connect AgentCRM to PostgreSQL (step by step)

AgentCRM creates and upgrades its own tables on start (Alembic migrations). You only create an empty database.

## 1. Install PostgreSQL 16
* **Windows**: download the installer from https://www.postgresql.org/download/windows/ . Remember the password you set for the `postgres` user. Keep port 5432.
* **macOS**: `brew install postgresql@16 && brew services start postgresql@16`
* **Ubuntu/Debian**: `sudo apt install postgresql && sudo systemctl start postgresql`
* **No install (Docker)**: skip to section 6.

## 2. Create the database and a user
Open a SQL shell (Windows: *SQL Shell (psql)*; Linux: `sudo -u postgres psql`; macOS: `psql postgres`) and run:

```sql
CREATE USER agentcrm WITH PASSWORD 'choose-a-strong-password';
CREATE DATABASE agentcrm OWNER agentcrm ENCODING 'UTF8' TEMPLATE template0;
```

## 3. Tell the backend where it is
```bash
cd backend
cp .env.example .env
```
Edit `backend/.env`:
```
DATABASE_URL=postgresql://agentcrm:choose-a-strong-password@localhost:5432/agentcrm
SECRET_KEY=<run: python -c "import secrets; print(secrets.token_urlsafe(48))">
```
If your password has special characters (`@ : / # %`), URL-encode them (`@` becomes `%40`).

## 4. Install, check the connection, create the tables
```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m app.manage check-db        # should print: Connected. Tables are up to date.
```
`check-db` prints a plain-language reason if it cannot connect (wrong password, server not running, database missing).

## 5. Create your admin and start
```bash
python -m app.manage create-admin    # asks for company, your name, email, password
uvicorn app.main:app --reload --port 8000
# second terminal:
cd frontend && npm install && npm run dev      # open http://localhost:5173
```
Or just open the app and use **Register company**: the first person to register a company becomes its admin. Tick *sample data* to see products, a year of orders, reports and the AI analyst working.

## 6. One command with Docker (PostgreSQL included)
```bash
cp .env.example .env     # set POSTGRES_PASSWORD and SECRET_KEY
docker compose up --build
```
Open http://localhost:8000 . Data lives in the `pgdata` volume.

## Look at your data
`psql "postgresql://agentcrm:PASSWORD@localhost:5432/agentcrm"` then `\dt` lists the tables. pgAdmin or DBeaver work with the same URL.

## Power BI / Tableau on the same database
The migrations add three read-only, flat views: `vw_sales_lines`, `vw_pipeline`, `vw_tickets` (each has `org_id`, your company's id; filter on it, because the database holds every company).
* **Power BI**: Get data → PostgreSQL database → server `localhost:5432`, database `agentcrm` → pick the `vw_` views → Import.
* **Tableau**: Connect → PostgreSQL → same details → drag the views in.
Create a **read-only** login for them:
```sql
CREATE USER reporting WITH PASSWORD 'another-strong-password';
GRANT CONNECT ON DATABASE agentcrm TO reporting;
GRANT USAGE ON SCHEMA public TO reporting;
GRANT SELECT ON vw_sales_lines, vw_pipeline, vw_tickets TO reporting;
```
The built-in **Reports** page does the same job inside the CRM, with no extra licence.

## Back up and restore
```bash
pg_dump -Fc agentcrm > agentcrm.backup
pg_restore -d agentcrm_new agentcrm.backup
```

## Troubleshooting
| Message | Fix |
|---|---|
| `password authentication failed` | Wrong password in `DATABASE_URL`, or special characters not URL-encoded |
| `connection refused` | PostgreSQL isn't running, or a different port |
| `database "agentcrm" does not exist` | Run the `CREATE DATABASE` line from step 2 |
| `This database belongs to AgentCRM 2.0` | Use a new empty database (export contacts to CSV from the old version, import here) |
| Locked out | `python -m app.manage reset-password` |

## Before real customers
HTTPS in front (set `COOKIE_SECURE=true`), `ALLOW_SIGNUP=false` once your company exists (admins then add people under **Team**), a real `SECRET_KEY`, and scheduled `pg_dump` backups.
