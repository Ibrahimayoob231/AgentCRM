from alembic import context

from app import models  # noqa: F401  (registers tables)
from app.database import Base, engine


def run(connection):
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=connection.dialect.name == "sqlite",
                      compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


existing = context.config.attributes.get("connection")
if existing is not None:
    run(existing)
else:
    with engine.connect() as connection:
        run(connection)
