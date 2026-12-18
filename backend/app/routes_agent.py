from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from . import agent, analyst, analytics
from .deps import get_ctx, managers
from .models import Action, Run
from .schemas import Chat, Region
from .tools import Ctx

router = APIRouter(prefix="/api")


def _action(a: Action):
    return dict(id=a.id, run_id=a.run_id, tool=a.tool, args=a.args, preview=a.preview, summary=a.summary, status=a.status,
                result=a.result, created=a.created, decided=a.decided)


@router.post("/agent/chat")
def chat(c: Chat, ctx: Ctx = Depends(get_ctx)):
    return agent.execute(ctx, "copilot", c.message, c.history)


@router.post("/agent/autopilot")
def autopilot(ctx: Ctx = Depends(get_ctx)):
    return agent.execute(ctx, "autopilot", agent.AUTOPILOT_PROMPT if agent.mode() == "llm" else "run follow-up autopilot")


@router.get("/agent/runs")
def runs(ctx: Ctx = Depends(get_ctx)):
    rs = ctx.db.scalars(select(Run).where(Run.user_id == ctx.uid).order_by(Run.id.desc()).limit(15)).all()
    return [dict(id=r.id, agent=r.agent, prompt=r.prompt, steps=r.steps, answer=r.answer, mode=r.mode, created=r.created) for r in rs]


@router.get("/actions")
def actions(status: str = "pending", ctx: Ctx = Depends(get_ctx)):
    q = select(Action).where(Action.user_id == ctx.uid).order_by(Action.id.desc()).limit(200)
    if status != "all":
        q = q.where(Action.status == status)
    return [_action(a) for a in ctx.db.scalars(q)]


@router.get("/actions/count")
def action_count(ctx: Ctx = Depends(get_ctx)):
    n = ctx.db.scalar(select(func.count()).select_from(Action).where(Action.user_id == ctx.uid, Action.status == "pending"))
    return dict(pending=n)


@router.post("/actions/approve-all")
def approve_all(ctx: Ctx = Depends(get_ctx)):
    ids = ctx.db.scalars(select(Action.id).where(Action.user_id == ctx.uid, Action.status == "pending").order_by(Action.id)).all()
    ok = failed = 0
    for i in ids:
        out = agent.decide(ctx, i, True)
        ok += bool(out and out["status"] == "approved")
        failed += bool(out and out["status"] == "failed")
    return dict(approved=ok, failed=failed)


@router.post("/actions/{aid}/{verb}")
def decide(aid: int, verb: str, ctx: Ctx = Depends(get_ctx)):
    if verb not in ("approve", "reject"):
        raise HTTPException(400, "verb must be approve or reject")
    out = agent.decide(ctx, aid, verb == "approve")
    if out is None:
        raise HTTPException(404, "No pending action with that id")
    return out


# ---- analytics and the AI analyst (admins and managers)
@router.get("/reports")
def reports(start: date | None = None, end: date | None = None, category: str = "", region: Region | str = "",
            owner: int | None = None, ctx: Ctx = Depends(managers)):
    return analytics.build_report(ctx, start, end, category, region, owner)


@router.post("/analyst/ask")
def ask_analyst(c: Chat, ctx: Ctx = Depends(managers)):
    return analyst.run(ctx, c.message)


@router.get("/analyst/history")
def analyst_history(ctx: Ctx = Depends(managers)):
    rows = ctx.db.scalars(select(Run).where(Run.user_id == ctx.uid, Run.agent == "analyst").order_by(Run.id.desc()).limit(10))
    return [dict(id=r.id, prompt=r.prompt, answer=r.answer, steps=r.steps, report=r.report, mode=r.mode, created=r.created) for r in rows]
