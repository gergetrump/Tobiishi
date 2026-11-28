#!/usr/bin/env python3
"""Add the production API route to the existing CloudFront distribution config."""

import argparse
import json
import re
from pathlib import Path


def configure(current: dict, api_origin: str) -> dict:
    if not re.fullmatch(r"[a-z0-9]+\.execute-api\.eu-west-1\.amazonaws\.com", api_origin):
        raise ValueError("Expected an Ireland API Gateway hostname")

    config = current["DistributionConfig"]
    if config["Comment"] != "team15-tobiishi-production":
        raise ValueError("Unexpected CloudFront distribution")
    origin_id = "team15-tobiishi-production-api"
    existing_origin = next((item for item in config["Origins"]["Items"] if item["Id"] == origin_id), None)
    existing_behavior = next(
        (item for item in config["CacheBehaviors"].get("Items", []) if item["PathPattern"] == "/api/*"),
        None,
    )
    if (
        existing_origin is not None
        and existing_origin["DomainName"] == api_origin
        and existing_behavior is not None
        and existing_behavior["TargetOriginId"] == origin_id
        and existing_behavior["CachePolicyId"] == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
        and existing_behavior["OriginRequestPolicyId"] == "b689b0a8-53d0-40ab-baf2-68738e2966ac"
    ):
        return config
    origin = {
        "Id": origin_id,
        "DomainName": api_origin,
        "OriginPath": "",
        "CustomHeaders": {"Quantity": 0},
        "CustomOriginConfig": {
            "HTTPPort": 80,
            "HTTPSPort": 443,
            "OriginProtocolPolicy": "https-only",
            "OriginSslProtocols": {"Quantity": 1, "Items": ["TLSv1.2"]},
            "OriginReadTimeout": 30,
            "OriginKeepaliveTimeout": 5,
        },
        "ConnectionAttempts": 3,
        "ConnectionTimeout": 10,
        "OriginShield": {"Enabled": False},
        "OriginAccessControlId": "",
    }
    behavior = {
        "PathPattern": "/api/*",
        "TargetOriginId": origin_id,
        "TrustedSigners": {"Enabled": False, "Quantity": 0},
        "TrustedKeyGroups": {"Enabled": False, "Quantity": 0},
        "ViewerProtocolPolicy": "https-only",
        "AllowedMethods": {
            "Quantity": 7,
            "Items": ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
            "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]},
        },
        "SmoothStreaming": False,
        "Compress": False,
        "LambdaFunctionAssociations": {"Quantity": 0},
        "FunctionAssociations": {"Quantity": 0},
        "FieldLevelEncryptionId": "",
        "CachePolicyId": "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",  # CachingDisabled
        "OriginRequestPolicyId": "b689b0a8-53d0-40ab-baf2-68738e2966ac",  # AllViewerExceptHostHeader
        "GrpcConfig": {"Enabled": False},
    }

    origins = config["Origins"]
    origin_items = [item for item in origins["Items"] if item["Id"] != origin_id]
    origin_items.append(origin)
    origins.update(Quantity=len(origin_items), Items=origin_items)

    behaviors = config["CacheBehaviors"]
    behavior_items = [item for item in behaviors.get("Items", []) if item["PathPattern"] != "/api/*"]
    behavior_items.insert(0, behavior)
    behaviors.update(Quantity=len(behavior_items), Items=behavior_items)
    return config


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("current", type=Path)
    parser.add_argument("api_origin")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(configure(json.loads(args.current.read_text()), args.api_origin)) + "\n")
