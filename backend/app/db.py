import json
import os
from functools import cache
from pathlib import Path

import boto3
import psycopg
from botocore.config import Config
from psycopg.rows import dict_row

CA_BUNDLE = Path(__file__).with_name("rds-ca.pem")
APP_USER = "tobiishi_app"


@cache
def aws_client(service: str):
    endpoint = os.getenv("SECRETS_ENDPOINT") if service == "secretsmanager" else None
    config = Config(signature_version="s3v4", s3={"addressing_style": "virtual"}) if service == "s3" else None
    return boto3.client(service, endpoint_url=endpoint, config=config)


def connect():
    if local_url := os.getenv("DATABASE_URL"):
        return psycopg.connect(local_url, row_factory=dict_row, connect_timeout=5)

    host = os.environ["DB_HOST"]
    token = aws_client("rds").generate_db_auth_token(
        DBHostname=host, Port=5432, DBUsername=APP_USER,
    )
    return psycopg.connect(
        host=host, port=5432, dbname="tobiishi", user=APP_USER, password=token,
        sslmode="verify-full", sslrootcert=str(CA_BUNDLE), row_factory=dict_row,
        connect_timeout=5,
    )


def migrate(event: dict, context: object) -> dict[str, int]:
    secret = aws_client("secretsmanager").get_secret_value(SecretId=os.environ["DB_ADMIN_SECRET_ARN"])
    credentials = json.loads(secret["SecretString"])
    with psycopg.connect(
        host=os.environ["DB_HOST"], port=5432, dbname="tobiishi",
        user=credentials["username"], password=credentials["password"],
        sslmode="verify-full", sslrootcert=str(CA_BUNDLE), connect_timeout=5,
    ) as conn:
        conn.execute("SELECT pg_advisory_xact_lock(74151)")
        conn.execute("CREATE TABLE IF NOT EXISTS schema_revisions (revision integer PRIMARY KEY)")
        current = conn.execute("SELECT COALESCE(MAX(revision), 0) FROM schema_revisions").fetchone()[0]
        if current == 0:
            conn.execute("""
                DO $$ BEGIN
                    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tobiishi_app') THEN
                        CREATE ROLE tobiishi_app LOGIN;
                    END IF;
                END $$;
                GRANT rds_iam TO tobiishi_app;
            """)
        for script in sorted(Path(__file__).with_name("sql").glob("*.sql")):
            revision = int(script.name.split("_", 1)[0])
            if revision > current:
                conn.execute(script.read_text())
                current = revision
    return {"schema_revision": current}
