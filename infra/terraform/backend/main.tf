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

variable "release_sha" {
  type        = string
  description = "Commit SHA of the packaged backend."

  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.release_sha))
    error_message = "Supply a full Git commit SHA."
  }
}

locals {
  prefix = "team15-tobiishi-testing"
  functions = {
    api      = "app.main.handler"
    pipeline = "app.worker.handler"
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
  for_each         = local.functions
  function_name    = "${local.prefix}-${each.key}"
  role             = aws_iam_role.function[each.key].arn
  handler          = each.value
  runtime          = "python3.12"
  filename         = local.archive
  source_code_hash = filebase64sha256(local.archive)
  memory_size      = 256
  timeout          = 10

  environment {
    variables = { RELEASE_SHA = var.release_sha }
  }

  depends_on = [aws_iam_role_policy.logs]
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
    audience = ["20shnbm2711p9ahh98mkf6u91e"]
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
