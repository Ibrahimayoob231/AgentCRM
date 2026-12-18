#!/usr/bin/env bash
# Starts backend and frontend (after the one-time setup in POSTGRESQL_GUIDE.md)
cd "$(dirname "$0")"
(cd backend && source .venv/bin/activate && uvicorn app.main:app --reload --port 8000) &
(cd frontend && npm run dev)
