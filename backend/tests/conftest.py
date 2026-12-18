import os
import tempfile

# Configure BEFORE the app imports: temp database, fixed secret, no real integrations.
_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ["SECRET_KEY"] = "test-secret-key-test-secret-key-test"
for k in ("ANTHROPIC_API_KEY", "SMTP_HOST", "SMTP_FROM", "SMTP_USER"):
    os.environ.pop(k, None)

import itertools  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from tests.helpers import Client  # noqa: E402

from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.security import throttle  # noqa: E402


_n = itertools.count(1)


@pytest.fixture(scope="session", autouse=True)
def _fresh_schema():
    with engine.begin() as c:  # start from an empty schema, also on a reused Postgres test database
        for view in ("vw_sales_lines", "vw_pipeline", "vw_tickets"):
            c.exec_driver_sql(f"DROP VIEW IF EXISTS {view}")
        c.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
    Base.metadata.drop_all(engine)
    yield


@pytest.fixture()
def make_client():
    clients = []

    def _make(sample=False, name="Tester"):
        c = Client(app)
        clients.append(c)
        c.email = f"user{next(_n)}@corp.in"
        r = c.post("/api/auth/register", json=dict(name=name, email=c.email, password="correct-horse-9", sample_data=sample))
        assert r.status_code == 201, r.text
        return c

    with TestClient(app):  # runs lifespan (create tables)
        yield _make
    throttle.fails.clear()


@pytest.fixture()
def client(make_client):
    return make_client()


@pytest.fixture()
def demo(make_client):
    return make_client(sample=True, name="Asha Nair")
