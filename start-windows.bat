@echo off
REM Starts backend and frontend (after you did the one-time setup in POSTGRESQL_GUIDE.md)
start "AgentCRM backend" cmd /k "cd backend && .venv\Scripts\activate && uvicorn app.main:app --reload --port 8000"
start "AgentCRM frontend" cmd /k "cd frontend && npm run dev"
