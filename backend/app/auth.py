from fastapi import HTTPException, Request


def access_claims(request: Request) -> dict:
    """Read claims verified by the API Gateway JWT authorizer."""
    event = request.scope.get("aws.event", {})
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    if claims.get("token_use") != "access" or not claims.get("sub"):
        raise HTTPException(status_code=401, detail="A Cognito access token is required.")
    return claims
