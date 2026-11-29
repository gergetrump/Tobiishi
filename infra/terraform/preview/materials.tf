resource "aws_s3_bucket" "materials" {
  bucket        = "${local.prefix}-materials-216740421823"
  force_destroy = var.stack_name != "production"
}

resource "aws_s3_bucket_public_access_block" "materials" {
  bucket                  = aws_s3_bucket.materials.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_iam_role_policy" "material_objects" {
  name = "${local.prefix}-material-objects"
  role = aws_iam_role.function["api"].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
      Resource = ["${aws_s3_bucket.materials.arn}/materials/*", "${aws_s3_bucket.materials.arn}/uploads/*"]
    }]
  })
}

resource "aws_iam_role_policy" "pipeline_materials" {
  name = "${local.prefix}-pipeline-materials"
  role = aws_iam_role.function["pipeline"].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:GetObject"]
      Resource = "${aws_s3_bucket.materials.arn}/materials/*"
    }]
  })
}

resource "aws_s3_bucket_cors_configuration" "materials" {
  bucket = aws_s3_bucket.materials.id

  cors_rule {
    allowed_headers = ["content-type", "x-amz-checksum-sha256", "if-none-match"]
    allowed_methods = ["PUT", "POST", "GET", "HEAD"]
    allowed_origins = [var.stack_name == "production" ? var.site_url : "https://${aws_cloudfront_distribution.preview[0].domain_name}"]
    expose_headers  = ["ETag", "x-amz-checksum-sha256"]
    max_age_seconds = 300
  }
}

data "aws_prefix_list" "s3" {
  name = "com.amazonaws.eu-west-1.s3"
}

resource "aws_vpc_security_group_egress_rule" "s3" {
  security_group_id = aws_security_group.app.id
  prefix_list_id    = data.aws_prefix_list.s3.id
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id          = aws_vpc.preview.id
  service_name    = "com.amazonaws.eu-west-1.s3"
  route_table_ids = [aws_route_table.lambda.id]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = "*"
      Action    = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
      Resource  = ["${aws_s3_bucket.materials.arn}/materials/*", "${aws_s3_bucket.materials.arn}/uploads/*"]
      Condition = { ArnEquals = { "aws:PrincipalArn" = aws_iam_role.function["api"].arn } }
      }, {
      Effect    = "Allow"
      Principal = "*"
      Action    = ["s3:GetObject"]
      Resource  = "${aws_s3_bucket.materials.arn}/materials/*"
      Condition = { ArnEquals = { "aws:PrincipalArn" = aws_iam_role.function["pipeline"].arn } }
      }, {
      Effect      = "Allow"
      Principal   = "*"
      Action      = "s3:*"
      NotResource = [aws_s3_bucket.materials.arn, "${aws_s3_bucket.materials.arn}/*"]
      Condition   = { ArnNotEquals = { "aws:PrincipalArn" = [aws_iam_role.function["api"].arn, aws_iam_role.function["pipeline"].arn] } }
    }]
  })
  tags = { Name = "${local.prefix}-s3" }
}

resource "aws_lambda_permission" "material_created" {
  statement_id   = "team15-material-created"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.function["pipeline"].function_name
  principal      = "s3.amazonaws.com"
  source_arn     = aws_s3_bucket.materials.arn
  source_account = "216740421823"
}

resource "aws_s3_bucket_notification" "materials" {
  bucket = aws_s3_bucket.materials.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.function["pipeline"].arn
    events              = ["s3:ObjectCreated:Put", "s3:ObjectCreated:Copy"]
    filter_prefix       = "materials/"
    filter_suffix       = ".pdf"
  }

  depends_on = [aws_lambda_permission.material_created]
}

resource "aws_s3_bucket_lifecycle_configuration" "staging_uploads" {
  bucket = aws_s3_bucket.materials.id

  rule {
    id     = "team15-expire-staging-uploads"
    status = "Enabled"
    filter {
      prefix = "uploads/"
    }
    expiration {
      days = 1
    }
  }
}
