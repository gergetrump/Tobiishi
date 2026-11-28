"""Entry point reserved for the document-processing pipeline."""


def handler(event: dict, context: object) -> dict[str, str]:
    """Report the placeholder status without accepting or processing documents."""
    return {"status": "not_implemented"}
