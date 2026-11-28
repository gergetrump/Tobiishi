resource "aws_subnet" "lambda" {
  for_each = {
    "eu-west-1a" = "10.0.0.0/26"
    "eu-west-1b" = "10.0.0.64/26"
  }

  vpc_id                  = aws_vpc.preview.id
  availability_zone       = each.key
  cidr_block              = each.value
  map_public_ip_on_launch = false
  tags                    = { Name = "${local.prefix}-lambda-${each.key}" }
}

resource "aws_route_table" "lambda" {
  vpc_id = aws_vpc.preview.id
  tags   = { Name = "${local.prefix}-lambda" }
}

resource "aws_route_table_association" "lambda" {
  for_each       = aws_subnet.lambda
  subnet_id      = each.value.id
  route_table_id = aws_route_table.lambda.id
}
