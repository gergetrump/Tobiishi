resource "aws_vpc" "preview" {
  cidr_block           = "10.0.0.0/24"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = local.prefix }
}

resource "aws_security_group" "app" {
  name        = "${local.prefix}-app"
  description = "Testing Lambda network access"
  vpc_id      = aws_vpc.preview.id

  # Keep Lambda's ENI cleanup permission attached until this group can be deleted.
  depends_on = [aws_iam_role_policy_attachment.vpc]
}

resource "aws_security_group" "database" {
  name        = "${local.prefix}-db"
  description = "Testing PostgreSQL access from Lambda"
  vpc_id      = aws_vpc.preview.id
}

resource "aws_vpc_security_group_ingress_rule" "postgres" {
  security_group_id            = aws_security_group.database.id
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "postgres" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.database.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_db_subnet_group" "testing" {
  name       = "${local.prefix}-db"
  subnet_ids = [for subnet in aws_subnet.lambda : subnet.id]
}

resource "aws_db_instance" "testing" {
  identifier                          = "${local.prefix}-db"
  engine                              = "postgres"
  engine_version                      = "16"
  instance_class                      = "db.t4g.micro"
  allocated_storage                   = 20
  storage_type                        = "gp3"
  storage_encrypted                   = true
  publicly_accessible                 = false
  db_name                             = "tobiishi"
  username                            = "tobiishi_admin"
  manage_master_user_password         = true
  iam_database_authentication_enabled = true
  db_subnet_group_name                = aws_db_subnet_group.testing.name
  vpc_security_group_ids              = [aws_security_group.database.id]
  backup_retention_period             = 1
  deletion_protection                 = var.stack_name == "production"
  skip_final_snapshot                 = var.stack_name != "production"
  final_snapshot_identifier           = var.stack_name == "production" ? "${local.prefix}-db-final" : null
}

resource "aws_security_group" "secrets" {
  name        = "${local.prefix}-secrets"
  description = "Testing Lambda access to the Secrets Manager endpoint"
  vpc_id      = aws_vpc.preview.id
}

resource "aws_vpc_security_group_ingress_rule" "secrets" {
  security_group_id            = aws_security_group.secrets.id
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "secrets" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.secrets.id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_endpoint" "secrets" {
  vpc_id              = aws_vpc.preview.id
  vpc_endpoint_type   = "Interface"
  service_name        = "com.amazonaws.eu-west-1.secretsmanager"
  subnet_ids          = [aws_subnet.lambda["eu-west-1a"].id]
  security_group_ids  = [aws_security_group.secrets.id]
  private_dns_enabled = false
  tags                = { Name = "${local.prefix}-secrets" }
}

resource "aws_iam_role_policy_attachment" "vpc" {
  for_each   = toset(["api", "pipeline", "migrate"])
  role       = aws_iam_role.function[each.value].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

resource "aws_iam_role_policy" "database_access" {
  for_each = toset(["api", "pipeline"])
  name     = "${local.prefix}-db-connect"
  role     = aws_iam_role.function[each.value].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "rds-db:connect"
      Resource = "arn:aws:rds-db:eu-west-1:216740421823:dbuser:${aws_db_instance.testing.resource_id}/tobiishi_app"
    }]
  })
}

resource "aws_iam_role_policy" "migration_secret" {
  name = "${local.prefix}-migration-secret"
  role = aws_iam_role.function["migrate"].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "secretsmanager:GetSecretValue"
      Resource = aws_db_instance.testing.master_user_secret[0].secret_arn
    }]
  })
}
