terraform {
  required_version = ">= 1.6, < 2.0"

  backend "s3" {}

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

  default_tags {
    tags = {
      Application = var.stack_name == "production" ? "TobiishiProduction" : "TobiishiPreview"
      ManagedBy   = "Terraform"
    }
  }
}

variable "release_sha" {
  type        = string
  description = "Commit SHA of the packaged backend."

  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.release_sha))
    error_message = "Supply a full Git commit SHA."
  }
}

variable "pr_number" {
  type    = number
  default = null
  validation {
    condition     = var.stack_name == "production" || (var.pr_number != null ? var.pr_number >= 1 && var.pr_number <= 999999 : false)
    error_message = "Supply a GitHub pull request number for a preview."
  }
}

variable "stack_name" {
  type    = string
  default = "preview"
  validation {
    condition     = contains(["preview", "production"], var.stack_name)
    error_message = "Choose preview or production."
  }
}

variable "site_url" {
  type    = string
  default = ""
  validation {
    condition     = var.stack_name != "production" || var.site_url == "https://d3w0khtymfj2ih.cloudfront.net"
    error_message = "Production must use the existing production site."
  }
}

variable "cognito_client_id" {
  type = string
}

variable "bedrock_model_id" {
  type        = string
  description = "Multimodal Converse model/inference profile. Update bedrock_model_resource_arns when changing models."
  default     = "eu.amazon.nova-pro-v1:0"
}

variable "embedding_model_id" {
  type        = string
  description = "Text embedding model producing the schema's 1024 dimensions. Update bedrock_model_resource_arns when changing models."
  default     = "amazon.titan-embed-text-v2:0"
}

variable "bedrock_model_resource_arns" {
  type        = list(string)
  description = "Permitted inference profile and foundation models, including every destination of cross-region inference."
  default = [
    "arn:aws:bedrock:eu-west-1:216740421823:inference-profile/eu.amazon.nova-pro-v1:0",
    "arn:aws:bedrock:eu-central-1::foundation-model/amazon.nova-pro-v1:0",
    "arn:aws:bedrock:eu-north-1::foundation-model/amazon.nova-pro-v1:0",
    "arn:aws:bedrock:eu-west-1::foundation-model/amazon.nova-pro-v1:0",
    "arn:aws:bedrock:eu-west-3::foundation-model/amazon.nova-pro-v1:0",
    "arn:aws:bedrock:eu-west-1::foundation-model/amazon.titan-embed-text-v2:0",
  ]
}

variable "mcp_resource_uri" {
  type        = string
  description = "Optional canonical HTTPS MCP URI; leave empty until Cognito resource-bound access tokens are configured."
  default     = ""
}

variable "mcp_read_scope" {
  type        = string
  description = "Optional existing Cognito custom read scope for MCP. Empty disables the MCP transport."
  default     = ""
}

variable "mcp_allowed_origins" {
  type        = list(string)
  description = "Allowed MCP browser origins; requests without Origin are supported for native MCP clients."
  default     = ["https://d2trqxtvcco5u3.cloudfront.net", "http://localhost:5173"]
}

variable "mcp_trusted_jwks" {
  type        = string
  description = "Optional trusted Cognito public JWKS JSON for the no-internet API subnet. Refresh on Cognito signing-key rotation. Contains public keys only."
  default     = ""

  validation {
    condition     = var.mcp_trusted_jwks == "" || can(jsondecode(var.mcp_trusted_jwks).keys)
    error_message = "Supply a JWKS object containing keys, or leave empty to keep MCP disabled."
  }
}

locals {
  prefix = var.stack_name == "production" ? "team15-tobiishi-production" : "team15-tobiishi-pr-${var.pr_number}"
  functions = {
    api      = "app.main.handler"
    pipeline = "app.worker.handler"
    migrate  = "app.db.migrate"
  }
  archive = "${path.module}/../../../backend/.build/api.zip"
}

resource "aws_cloudwatch_log_group" "function" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.prefix}-${each.key}"
  retention_in_days = 7
}

resource "aws_iam_role" "function" {
  for_each = local.functions
  name     = "${local.prefix}-${each.key}"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "logs" {
  for_each = local.functions
  name     = "${local.prefix}-${each.key}-logs"
  role     = aws_iam_role.function[each.key].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.function[each.key].arn}:*"
    }]
  })
}

resource "aws_lambda_function" "function" {
  for_each                       = local.functions
  function_name                  = "${local.prefix}-${each.key}"
  role                           = aws_iam_role.function[each.key].arn
  handler                        = each.value
  runtime                        = "python3.12"
  filename                       = local.archive
  source_code_hash               = filebase64sha256(local.archive)
  memory_size                    = each.key == "pipeline" ? 1536 : 512
  timeout                        = each.key == "pipeline" ? 300 : (each.key == "migrate" ? 60 : 29)
  reserved_concurrent_executions = each.key == "pipeline" ? 1 : (each.key == "api" ? 5 : 1)

  ephemeral_storage {
    size = each.key == "pipeline" ? 1024 : 512
  }

  vpc_config {
    subnet_ids         = [for subnet in aws_subnet.lambda : subnet.id]
    security_group_ids = [aws_security_group.app.id]
  }

  environment {
    variables = merge(
      { RELEASE_SHA = var.release_sha },
      { DB_HOST = aws_db_instance.testing.address },
      each.key != "migrate" ? {
        MATERIALS_BUCKET   = aws_s3_bucket.materials.id
        BEDROCK_MODEL_ID   = var.bedrock_model_id
        EMBEDDING_MODEL_ID = var.embedding_model_id
        WEB_SEARCH_ID      = "web-search.v1"
        AWS_RETRY_MODE     = "standard"
        AWS_MAX_ATTEMPTS   = "2"
      } : {},
      each.key == "api" ? {
        MCP_RESOURCE_URI         = var.mcp_resource_uri
        MCP_AUTHORIZATION_SERVER = "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ImaKPs6Jl"
        MCP_READ_SCOPE           = var.mcp_read_scope
        MCP_ALLOWED_ORIGINS      = join(",", var.mcp_allowed_origins)
        MCP_TRUSTED_JWKS         = var.mcp_trusted_jwks
        MCP_JWKS_FETCH_ENABLED   = "false"
      } : {},
      each.key == "migrate" ? {
        DB_ADMIN_SECRET_ARN = aws_db_instance.testing.master_user_secret[0].secret_arn
        SECRETS_ENDPOINT    = "https://${aws_vpc_endpoint.secrets.dns_entry[0].dns_name}"
      } : {}
    )
  }

  depends_on = [aws_iam_role_policy.logs, aws_iam_role_policy_attachment.vpc]
}

resource "aws_apigatewayv2_api" "testing" {
  name          = "${local.prefix}-http"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_stage" "testing" {
  api_id      = aws_apigatewayv2_api.testing.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = 10
    throttling_rate_limit  = 5
  }
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.testing.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.function["api"].invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 29000
}

resource "aws_apigatewayv2_route" "health" {
  api_id    = aws_apigatewayv2_api.testing.id
  route_key = "GET /api/healthz"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_lambda_permission" "health" {
  statement_id  = "team15-allow-health-route"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function["api"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.testing.execution_arn}/*/GET/api/healthz"
}

output "api_origin" {
  value = aws_apigatewayv2_api.testing.api_endpoint
}

resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.testing.id
  name             = "${local.prefix}-cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    issuer   = "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ImaKPs6Jl"
    audience = [var.cognito_client_id]
  }
}

resource "aws_apigatewayv2_route" "me" {
  api_id             = aws_apigatewayv2_api.testing.id
  route_key          = "GET /api/me"
  target             = "integrations/${aws_apigatewayv2_integration.api.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_lambda_permission" "me" {
  statement_id  = "team15-allow-me-route"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function["api"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.testing.execution_arn}/*/GET/api/me"
}


locals {
  # MCP verifies resource-bound JWTs itself so its 401 response can carry the
  # standards-required OAuth protected-resource discovery challenge.
  public_routes = toset([
    "GET /api/readyz",
    "GET /api/.well-known/oauth-protected-resource",
    "GET /api/mcp",
    "POST /api/mcp",
    "DELETE /api/mcp",
  ])
  group_routes = toset([
    "GET /api/me/documents/{kind}",
    "PUT /api/me/documents/{kind}",
    "GET /api/groups",
    "POST /api/groups/{group_id}/invite-links",
    "GET /api/groups/{group_id}/configuration",
    "PUT /api/groups/{group_id}/configuration",
    "GET /api/groups/{group_id}/members",
    "GET /api/groups/{group_id}/members/{user_sub}/progress",
    "PUT /api/groups/{group_id}/topics/{topic_id}/completion",
    "GET /api/groups/{group_id}/topics/{topic_id}/insights",
    "POST /api/groups/{group_id}/topics/{topic_id}/insights",
    "POST /api/invites/accept",
    "POST /api/groups",
    "POST /api/groups/{group_id}/invites",
    "POST /api/groups/{group_id}/invites/accept",
    "DELETE /api/groups/{group_id}/members/{user_sub}",
    "GET /api/groups/{group_id}/materials",
    "POST /api/groups/{group_id}/materials",
    "POST /api/groups/{group_id}/materials/uploads",
    "POST /api/groups/{group_id}/materials/uploads/{upload_id}/complete",
    "DELETE /api/groups/{group_id}/materials/{material_id}",
    "GET /api/groups/{group_id}/materials/{material_id}",
    "GET /api/groups/{group_id}/courses",
    "POST /api/groups/{group_id}/courses",
    "ANY /api/groups/{group_id}/courses/{proxy+}",
  ])
}

resource "aws_apigatewayv2_route" "ready" {
  for_each  = local.public_routes
  api_id    = aws_apigatewayv2_api.testing.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_route" "groups" {
  for_each           = local.group_routes
  api_id             = aws_apigatewayv2_api.testing.id
  route_key          = each.value
  target             = "integrations/${aws_apigatewayv2_integration.api.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_lambda_permission" "backend_routes" {
  for_each      = setunion(local.public_routes, local.group_routes)
  statement_id  = "team15-route-${substr(sha256(each.key), 0, 12)}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function["api"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.testing.execution_arn}/*/${replace(replace(replace(each.key, " ", ""), "ANY/", "*/"), "/[{][^}]+[}]/", "*")}"
}
