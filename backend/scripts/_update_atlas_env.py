"""Private helper called by configure_atlas_env.ps1 to update backend/.env safely.

Reads Atlas credentials from ephemeral environment variables (_NR_ATLAS_USER,
_NR_ATLAS_PASS, _NR_ATLAS_HOST, _NR_ENV_FILE), URL-encodes username and password
via urllib.parse.quote_plus, preserves any existing strong SECRET_KEY, removes
duplicate conflicting entries for managed keys, and prints NO secrets.
"""

import os
import re
import secrets
from pathlib import Path
from urllib.parse import quote_plus

_PLACEHOLDER_SECRET = "replace-with-a-secure-random-secret-key"


def update_env_file(
    env_path: Path,
    username: str,
    password: str,
    atlas_host: str,
    db_name: str = "nextride_ai",
    allow_fallback: str = "false",
) -> dict:
    user_enc = quote_plus(username.strip())
    pass_enc = quote_plus(password)
    if not user_enc or not pass_enc:
        raise ValueError("Database username and password must be non-empty.")

    mongo_uri = f"mongodb+srv://{user_enc}:{pass_enc}@{atlas_host}/?retryWrites=true&w=majority"

    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []

    existing_secret = ""
    for line in lines:
        m = re.match(r"^\s*SECRET_KEY\s*=(.*)$", line)
        if m:
            candidate = m.group(1).strip()
            if candidate and candidate != _PLACEHOLDER_SECRET and len(candidate) >= 32:
                existing_secret = candidate
                break

    if existing_secret:
        secret_action = "preserved existing SECRET_KEY"
        managed = {
            "MONGO_URI": mongo_uri,
            "MONGO_DB_NAME": db_name,
            "ALLOW_IN_MEMORY_FALLBACK": allow_fallback,
            "SECRET_KEY": existing_secret,
        }
    else:
        secret_action = "generated new 64-hex-char SECRET_KEY"
        managed = {
            "MONGO_URI": mongo_uri,
            "MONGO_DB_NAME": db_name,
            "ALLOW_IN_MEMORY_FALLBACK": allow_fallback,
            "SECRET_KEY": secrets.token_hex(32),
        }

    updated = []
    seen = set()
    duplicates_removed = 0

    for line in lines:
        matched_key = None
        for key in managed:
            if re.match(rf"^\s*{re.escape(key)}\s*=", line):
                matched_key = key
                break
        if matched_key is None:
            updated.append(line)
        elif matched_key not in seen:
            updated.append(f"{matched_key}={managed[matched_key]}")
            seen.add(matched_key)
        else:
            duplicates_removed += 1

    for key, value in managed.items():
        if key not in seen:
            updated.append(f"{key}={value}")

    env_path.write_text("\n".join(updated) + "\n", encoding="utf-8")
    return {
        "secret_action": secret_action,
        "duplicates_removed": duplicates_removed,
        "db_name": db_name,
        "allow_fallback": allow_fallback,
    }


def main() -> int:
    env_file = os.environ.get("_NR_ENV_FILE", "").strip()
    username = os.environ.get("_NR_ATLAS_USER", "")
    password = os.environ.get("_NR_ATLAS_PASS", "")
    atlas_host = os.environ.get("_NR_ATLAS_HOST", "").strip()

    if not env_file or not atlas_host:
        raise RuntimeError("Missing required environment parameters (_NR_ENV_FILE / _NR_ATLAS_HOST).")

    result = update_env_file(
        env_path=Path(env_file),
        username=username,
        password=password,
        atlas_host=atlas_host,
    )
    dup_note = (
        f"; removed {result['duplicates_removed']} duplicate key(s)"
        if result["duplicates_removed"]
        else ""
    )
    print(
        f"[OK] Updated backend/.env ({result['secret_action']}; "
        f"MONGO_DB_NAME={result['db_name']}; "
        f"ALLOW_IN_MEMORY_FALLBACK={result['allow_fallback']}; "
        f"MONGO_URI URL-encoded{dup_note}; values hidden)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
