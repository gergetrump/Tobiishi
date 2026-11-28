from fastapi import HTTPException, Request


def verified_claims(request: Request, token_use: str) -> dict:
    """Read claims verified by the API Gateway JWT authorizer."""
    event = request.scope.get("aws.event", {})
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    if claims.get("token_use") != token_use or not claims.get("sub"):
        raise HTTPException(status_code=401, detail=f"A Cognito {token_use} token is required.")
    return claims


def access_claims(request: Request) -> dict:
    return verified_claims(request, "access")


def identity_claims(request: Request) -> dict:
    return verified_claims(request, "id")
