# AgentCRM — VS Code setup

This package contains the React/Vite frontend, FastAPI backend, and the supplied production frontend build.

## 1. Open the project
Open the `agentcrm` folder in Visual Studio Code.

## 2. Backend (PowerShell terminal)
```powershell
cd backend
py -3 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
# Optional: use SQLite for a quick local trial by leaving DATABASE_URL unset.
# Copy .env.example to .env if you need custom settings.
uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

## 3. Frontend (second VS Code terminal)
```powershell
cd frontend
npm install
npm run dev
```
Open the Vite URL shown in the terminal (normally http://localhost:5173). Vite proxies `/api` requests to the backend on port 8000.

## 4. Production build
From `frontend`: `npm run build`. The backend serves `frontend/dist` automatically when running in production.

## Notes
- Node.js and Python must be installed.
- PostgreSQL is optional for local testing; the backend defaults to SQLite when `DATABASE_URL` is not set. For PostgreSQL/Docker deployment, see `POSTGRESQL_GUIDE.md`.
- Do not commit `.env`, `.secret_key`, database files, or credentials.
