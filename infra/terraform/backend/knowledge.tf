# PostgreSQL is the durable queue and lease authority. A periodic invocation also
# recovers expired leases after worker termination, without an API-side dispatch
# race or a second queue whose state must be reconciled.
resource "aws_cloudwatch_event_rule" "pipeline" {
  name                = "${local.prefix}-pipeline-poll"
  description         = "Process pending PDF/research jobs and recover expired leases"
  schedule_expression = "rate(1 minute)"
}

resource "aws_cloudwatch_event_target" "pipeline" {
  rule      = aws_cloudwatch_event_rule.pipeline.name
  target_id = "pipeline"
  arn       = aws_lambda_function.function["pipeline"].arn
  input     = jsonencode({ source = "tobiishi.jobs" })

  retry_policy {
    maximum_event_age_in_seconds = 120
    maximum_retry_attempts       = 2
  }
}

resource "aws_lambda_permission" "pipeline_schedule" {
  statement_id  = "team15-allow-pipeline-schedule"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function["pipeline"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.pipeline.arn
}

resource "aws_lambda_function_event_invoke_config" "pipeline" {
  function_name                = aws_lambda_function.function["pipeline"].function_name
  maximum_event_age_in_seconds = 120
  maximum_retry_attempts       = 0
}

resource "aws_security_group" "inference" {
  name        = "${local.prefix}-inference"
  description = "Private Bedrock and AgentCore access from Lambda"
  vpc_id      = data.aws_vpc.testing.id
}

resource "aws_vpc_security_group_ingress_rule" "inference" {
  security_group_id            = aws_security_group.inference.id
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "inference" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.inference.id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_endpoint" "bedrock" {
  vpc_id              = data.aws_vpc.testing.id
  vpc_endpoint_type   = "Interface"
  service_name        = "com.amazonaws.eu-west-1.bedrock-runtime"
  subnet_ids          = [aws_subnet.lambda["eu-west-1a"].id]
  security_group_ids  = [aws_security_group.inference.id]
  private_dns_enabled = true
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = "*"
      Action    = ["bedrock:InvokeModel"]
      Resource  = var.bedrock_model_resource_arns
      Condition = { ArnEquals = { "aws:PrincipalArn" = [aws_iam_role.function["api"].arn, aws_iam_role.function["pipeline"].arn] } }
    }]
  })
  tags = { Name = "${local.prefix}-bedrock-runtime" }
}

resource "aws_vpc_endpoint" "web_search" {
  vpc_id              = data.aws_vpc.testing.id
  vpc_endpoint_type   = "Interface"
  service_name        = "com.amazonaws.eu-west-1.bedrock-agentcore"
  subnet_ids          = [aws_subnet.lambda["eu-west-1a"].id]
  security_group_ids  = [aws_security_group.inference.id]
  private_dns_enabled = true
  # AWS owns this tool; the ARN account field is literally "aws".
  # https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/web-search-api-get-started.html
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = "*"
      Action    = ["bedrock-agentcore:InvokeWebSearch"]
      Resource  = "arn:aws:bedrock-agentcore:eu-west-1:aws:tool/web-search.v1"
      Condition = { ArnEquals = { "aws:PrincipalArn" = [aws_iam_role.function["api"].arn, aws_iam_role.function["pipeline"].arn] } }
    }]
  })
  tags = { Name = "${local.prefix}-web-search" }
}

resource "aws_iam_role_policy" "inference" {
  for_each = toset(["api", "pipeline"])
  name     = "${local.prefix}-inference"
  role     = aws_iam_role.function[each.value].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["bedrock:InvokeModel"]
      Resource = var.bedrock_model_resource_arns
      }, {
      Effect   = "Allow"
      Action   = ["bedrock-agentcore:InvokeWebSearch"]
      Resource = "arn:aws:bedrock-agentcore:eu-west-1:aws:tool/web-search.v1"
    }]
  })
}

moved {
  from = aws_iam_role_policy.database_access
  to   = aws_iam_role_policy.database_access["api"]
}
