"""OAuth resource-server verification, independent of API Gateway's authorizer."""
import json
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlsplit

import jwt
from fastapi import HTTPException, Request

METADATA_PATH = "/api/.well-known/oauth-protected-resource"
_ISSUER = re.compile(r"https://cognito-idp\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?/[a-z0-9-]+_[A-Za-z0-9]+")


@dataclass(frozen=True)
class MCPConfig:
    resource: str
    issuer: str
    read_scope: str
    allowed_origins: frozenset[str]

    @property
    def metadata_url(self):
        url = urlsplit(self.resource)
        return f"{url.scheme}://{url.netloc}{METADATA_PATH}"


def config() -> MCPConfig:
    resource = os.getenv("MCP_RESOURCE_URI", "").strip()
    issuer = os.getenv("MCP_AUTHORIZATION_SERVER", "").strip()
    scope = os.getenv("MCP_READ_SCOPE", "").strip()
    try:
        url = urlsplit(resource)
    except ValueError as exc:
        raise HTTPException(503, "MCP OAuth resource URI is invalid.") from exc
    # These are deployment settings, never URLs or issuers supplied by callers.
    if (url.scheme != "https" or not url.hostname or url.username or url.password
            or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", url.netloc)
            or url.path != "/api/mcp" or url.query or url.fragment
            or not _ISSUER.fullmatch(issuer)
            or not re.fullmatch(r'[!#-\[\]-~]+', scope)):
        raise HTTPException(503, "MCP OAuth is unavailable: configure its resource URI, Cognito issuer, and read scope.")
    origin = f"{url.scheme}://{url.netloc}"
    origins = frozenset([origin, *[x.strip() for x in os.getenv("MCP_ALLOWED_ORIGINS", "").split(",") if x.strip()]])
    return MCPConfig(resource, issuer, scope, origins)


def check_origin(request: Request, settings: MCPConfig):
    origins = request.headers.getlist("origin")
    if origins and (len(origins) != 1 or origins[0] not in settings.allowed_origins):
        raise HTTPException(403, "Origin is not permitted.")


def challenge(settings: MCPConfig, *, error: str | None = None):
    fields = [f'resource_metadata="{settings.metadata_url}"', f'scope="{settings.read_scope}"']
    if error:
        fields.append(f'error="{error}"')
    return {"WWW-Authenticate": "Bearer " + ", ".join(fields), "Cache-Control": "no-store"}


@lru_cache(maxsize=4)
def jwks_client(issuer: str):
    # Only enabled where deployment owners explicitly provide HTTPS egress.
    return jwt.PyJWKClient(issuer + "/.well-known/jwks.json", lifespan=300, timeout=3)


@lru_cache(maxsize=4)
def trusted_keys(encoded: str):
    try:
        if len(encoded) > 65536:
            raise ValueError("JWKS exceeds configuration limit")
        data = json.loads(encoded)
        keys = jwt.PyJWKSet.from_dict(data).keys
        if (not keys or any(key.algorithm_name != "RS256" or key.public_key_use not in (None, "sig")
                            or not key.key_id for key in keys)
                or len({key.key_id for key in keys}) != len(keys)):
            raise ValueError("Only RSA signature keys are supported")
        return {key.key_id: key for key in keys if key.key_id}
    except (ValueError, TypeError, KeyError, jwt.PyJWTError) as exc:
        raise HTTPException(503, "MCP trusted signing-key configuration is invalid.") from exc


def signing_key(settings, token, kid):
    encoded = os.getenv("MCP_TRUSTED_JWKS", "").strip()
    if encoded:
        key = trusted_keys(encoded).get(kid)
        if key is not None:
            return key
        if os.getenv("MCP_JWKS_FETCH_ENABLED", "false").lower() != "true":
            raise jwt.InvalidTokenError("Unknown signing key")
    if os.getenv("MCP_JWKS_FETCH_ENABLED", "false").lower() == "true":
        return jwks_client(settings.issuer).get_signing_key_from_jwt(token)
    raise HTTPException(503, "MCP token verification is unavailable: configure trusted Cognito signing keys or HTTPS egress with JWKS fetching.")


def mcp_claims(request: Request) -> dict:
    settings = config()
    check_origin(request, settings)
    values = request.headers.getlist("authorization")
    if not values:
        raise HTTPException(401, "A resource-bound Cognito access token is required.", headers=challenge(settings))
    parts = values[0].split()
    if len(values) != 1 or len(parts) != 2 or parts[0].lower() != "bearer" or len(parts[1]) > 16384:
        raise HTTPException(401, "Invalid access token.", headers=challenge(settings, error="invalid_token"))
    try:
        header = jwt.get_unverified_header(parts[1])
        if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str) or not header["kid"]:
            raise jwt.InvalidTokenError("Invalid Cognito signing header")
        key = signing_key(settings, parts[1], header["kid"])
        claims = jwt.decode(
            parts[1], key.key, algorithms=["RS256"], issuer=settings.issuer, audience=settings.resource,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "client_id", "token_use", "scope"],
                     "strict_aud": True},
        )
        if (claims["token_use"] != "access" or not isinstance(claims["sub"], str) or not claims["sub"]
                or not isinstance(claims["client_id"], str) or not claims["client_id"]
                or not isinstance(claims["scope"], str)):
            raise jwt.InvalidTokenError("Invalid Cognito access-token claims")
    except jwt.PyJWKClientConnectionError as exc:
        raise HTTPException(503, "MCP authentication keys are temporarily unavailable.") from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(401, "Invalid access token.", headers=challenge(settings, error="invalid_token")) from exc
    if settings.read_scope not in claims["scope"].split():
        raise HTTPException(403, "The MCP read scope is required.", headers=challenge(settings, error="insufficient_scope"))
    # Never forward these tokens or claims to Bedrock, S3, or other APIs.
    return claims
