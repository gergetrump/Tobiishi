resource "aws_s3_bucket" "materials" {
  bucket = "${local.prefix}-materials-216740421823"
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
      Action   = ["s3:PutObject", "s3:GetObject"]
      Resource = "${aws_s3_bucket.materials.arn}/materials/*"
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
    allowed_methods = ["PUT", "GET", "HEAD"]
    allowed_origins = ["https://d2trqxtvcco5u3.cloudfront.net", "http://localhost:5173"]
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
  vpc_id          = data.aws_vpc.testing.id
  service_name    = "com.amazonaws.eu-west-1.s3"
  route_table_ids = [aws_route_table.lambda.id]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = "*"
      Action    = ["s3:PutObject", "s3:GetObject"]
      Resource  = "${aws_s3_bucket.materials.arn}/materials/*"
      Condition = { ArnEquals = { "aws:PrincipalArn" = [aws_iam_role.function["api"].arn, aws_iam_role.function["pipeline"].arn] } }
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
