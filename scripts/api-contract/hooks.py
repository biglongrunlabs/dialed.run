"""Schemathesis's hooks for the `/v1` contract, named in `schemathesis.toml`."""

import re
import secrets

import schemathesis

UPLOADS = {
    ("POST", "/v1/closet/pieces/{pieceId}/photo"),
    ("POST", "/v1/kits/{kitId}/photos"),
}
KEY = "Idempotency-Key"
# Crockford's alphabet, as a ULID is written. A real one starts at 7 or less.
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
ULID = re.compile(f"[{ALPHABET}]{{26}}")


@schemathesis.hook
def before_call(context, case, kwargs):
    """
    Gives every upload a key of its own. Schemathesis sends a request again
    in a later scenario, and a repeated key answers with the photo it first
    made, even once that photo is deleted (law 8b, design 393). It then
    reads "created", and a 404 where the photo was. The unit tests hold
    repeats (`test/api/photo-uploads.test.ts`). A key that is missing or
    malformed is left as it is: its refusal is what that request checks.
    """
    if (case.method.upper(), case.operation.path) not in UPLOADS:
        return
    key = (case.headers or {}).get(KEY)
    if isinstance(key, str) and ULID.fullmatch(key):
        # From the system, not `random`, which Hypothesis seeds alike for
        # every example.
        rest = "".join(secrets.choice(ALPHABET) for _ in range(25))
        case.headers[KEY] = secrets.choice(ALPHABET[:8]) + rest
