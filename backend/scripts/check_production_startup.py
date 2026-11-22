"""Read-only startup gate for the independently provisioned Production database."""
import os

from sqlalchemy import inspect, text

from app.database import get_engine
from app.services.ecpay_stage import (
    PRODUCTION_ENVIRONMENT, checkout_enabled, get_payment_config, payment_environment,
)
from app.services.email_delivery import get_email_config
from scripts.check_neon_readonly import EXPECTED_REVISION, EXPECTED_TABLES, verify_driver_security


def verify() -> None:
    environment = payment_environment()
    if environment != PRODUCTION_ENVIRONMENT:
        raise ValueError("Production configuration required")
    if checkout_enabled(environment) or os.environ.get("EMAIL_TRANSPORT") != "disabled":
        get_payment_config()
        if get_email_config().transport != "gmail_api":
            raise ValueError("Production Gmail configuration required")
    engine = get_engine()
    with engine.connect() as connection:
        connection.execute(text("SET TRANSACTION READ ONLY"))
        verify_driver_security(connection.connection.driver_connection, engine.url.host, engine.url.database)
        version = int(connection.scalar(text("SHOW server_version_num")))
        revisions = connection.execute(text("SELECT version_num FROM public.alembic_version")).scalars().all()
        tables = set(inspect(connection).get_table_names(schema="public"))
        if not 180000 <= version < 190000 or revisions != [EXPECTED_REVISION] or not EXPECTED_TABLES <= tables:
            raise RuntimeError("Production schema mismatch")


if __name__ == "__main__":
    try:
        verify()
    except Exception:
        raise SystemExit("Production startup check failed") from None
    print("Production startup check passed")
