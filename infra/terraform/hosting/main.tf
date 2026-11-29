terraform {
  required_version = ">= 1.6, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region              = "eu-west-1"
  allowed_account_ids = ["216740421823"]
}

variable "testing_api_origin" {
  type        = string
  description = "API Gateway DNS hostname for the testing API."
  default     = null

  validation {
    condition     = var.testing_api_origin == null || can(regex("^[a-z0-9]+[.]execute-api[.]eu-west-1[.]amazonaws[.]com$", var.testing_api_origin))
    error_message = "Use the regional API Gateway hostname without a scheme."
  }
}

variable "production_api_origin" {
  type        = string
  description = "API Gateway DNS hostname for the production API."

  validation {
    condition     = var.production_api_origin == null || can(regex("^[a-z0-9]+[.]execute-api[.]eu-west-1[.]amazonaws[.]com$", var.production_api_origin))
    error_message = "Use the regional API Gateway hostname without a scheme."
  }
}

locals {
  environments = toset(["testing", "production"])
  api_origins = {
    testing    = var.testing_api_origin
    production = var.production_api_origin
  }
}

resource "aws_s3_bucket" "site" {
  for_each = local.environments
  bucket   = "team15-tobiishi-${each.key}-216740421823"
}

resource "aws_s3_bucket_public_access_block" "site" {
  for_each = aws_s3_bucket.site
  bucket   = each.value.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "team15-tobiishi-sites"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "site" {
  for_each = aws_s3_bucket.site

  comment             = "team15-tobiishi-${each.key}"
  enabled             = true
  default_root_object = "index.html"
  price_class         = "PriceClass_100"
  wait_for_deployment = false

  origin {
    domain_name              = each.value.bucket_regional_domain_name
    origin_id                = each.value.id
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  dynamic "origin" {
    for_each = local.api_origins[each.key] != null ? [local.api_origins[each.key]] : []
    content {
      domain_name = origin.value
      origin_id   = "team15-tobiishi-${each.key}-api"

      custom_origin_config {
        http_port              = 80
        https_port             = 443
        origin_protocol_policy = "https-only"
        origin_ssl_protocols   = ["TLSv1.2"]
      }
    }
  }

  dynamic "ordered_cache_behavior" {
    for_each = local.api_origins[each.key] != null ? [local.api_origins[each.key]] : []
    content {
      path_pattern             = "/api/*"
      target_origin_id         = "team15-tobiishi-${each.key}-api"
      viewer_protocol_policy   = "https-only"
      allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"]
      cached_methods           = ["GET", "HEAD"]
      cache_policy_id          = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" # CachingDisabled
      origin_request_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac" # AllViewerExceptHostHeader
    }
  }

  default_cache_behavior {
    target_origin_id           = each.value.id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" # CachingDisabled
    response_headers_policy_id = "67f7725c-6f97-4210-82d7-5512b31e9d03" # SecurityHeadersPolicy
    compress                   = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_s3_bucket_policy" "site" {
  for_each = aws_s3_bucket_public_access_block.site
  bucket   = each.value.bucket
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.site[each.key].arn}/*"
      Condition = {
        StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site[each.key].arn }
      }
    }]
  })
}

output "sites" {
  value = {
    for name, distribution in aws_cloudfront_distribution.site : name => {
      url    = "https://${distribution.domain_name}/"
      bucket = aws_s3_bucket.site[name].bucket
    }
  }
}
