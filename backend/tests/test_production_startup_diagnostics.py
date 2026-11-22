import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]

HARNESS = """
import sys
from unittest.mock import MagicMock, patch

from scripts import check_production_startup as startup

stage = sys.argv[1]
engine = MagicMock()
connection = engine.connect.return_value.__enter__.return_value
connection.scalar.return_value = "180007"
revision_query = connection.execute.return_value.scalars.return_value
revision_query.all.return_value = [startup.EXPECTED_REVISION]
inspection = MagicMock()
inspection.get_table_names.return_value = startup.EXPECTED_TABLES

with (
    patch.object(startup, "get_engine", return_value=engine) as get_engine,
    patch.object(startup, "payment_environment",
                 return_value=startup.PRODUCTION_ENVIRONMENT) as payment_env,
    patch.object(startup, "get_payment_config") as payment_config,
    patch.object(startup, "verify_driver_security") as tls_check,
    patch.object(startup, "inspect", return_value=inspection),
):
    failures = {
        "PAYMENT_ENVIRONMENT": payment_env,
        "INTEGRATION_CONFIG": payment_config,
        "DATABASE_CONFIG": get_engine,
        "DATABASE_CONNECT": engine.connect,
        "READ_ONLY_TRANSACTION": connection.execute,
        "DATABASE_IDENTITY_TLS": tls_check,
        "SCHEMA": connection.scalar,
    }
    if stage != "SUCCESS":
        failures[stage].side_effect = RuntimeError("SYNTHETIC_SECRET_MUST_NOT_APPEAR")

    startup.main()
    assert str(connection.execute.call_args_list[0].args[0]) == "SET TRANSACTION READ ONLY"
    tls_check.assert_called_once_with(
        connection.connection.driver_connection, engine.url.host, engine.url.database
    )
    revision_query.all.assert_called_once()
    inspection.get_table_names.assert_called_once_with(schema="public")
    payment_config.assert_not_called()
"""


def run_startup(stage):
    return subprocess.run(
        [sys.executable, "-c", HARNESS, stage],
        cwd=BACKEND,
        env={
            "PATH": os.defpath,
            "EMAIL_TRANSPORT": "gmail_api" if stage == "INTEGRATION_CONFIG" else "disabled",
            "ECPAY_PAYMENT_ENV": "production",
            "ECPAY_PRODUCTION_CHECKOUT_ENABLED": "0",
        },
        capture_output=True,
        text=True,
        timeout=15,
    )


@pytest.mark.parametrize(
    "stage",
    [
        "PAYMENT_ENVIRONMENT",
        "INTEGRATION_CONFIG",
        "DATABASE_CONFIG",
        "DATABASE_CONNECT",
        "READ_ONLY_TRANSACTION",
        "DATABASE_IDENTITY_TLS",
        "SCHEMA",
    ],
)
def test_startup_failure_emits_only_fixed_code_and_exits_nonzero(stage):
    result = run_startup(stage)
    assert result.returncode == 1
    assert result.stdout == ""
    assert result.stderr == f"Production startup check failed [{stage}]\n"


def test_success_preserves_existing_startup_output():
    result = run_startup("SUCCESS")
    assert result.returncode == 0, result.stderr
    assert result.stdout == "Production startup check passed\n"
    assert result.stderr == ""
