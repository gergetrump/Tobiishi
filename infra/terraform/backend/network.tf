resource "aws_subnet" "lambda" {
  for_each = {
    "eu-west-1a" = "172.31.48.0/26"
    "eu-west-1b" = "172.31.48.64/26"
  }

  vpc_id                  = data.aws_vpc.testing.id
  availability_zone       = each.key
  cidr_block              = each.value
  map_public_ip_on_launch = false
  tags                    = { Name = "${local.prefix}-lambda-${each.key}" }
}

resource "aws_route_table" "lambda" {
  vpc_id = data.aws_vpc.testing.id
  tags   = { Name = "${local.prefix}-lambda" }
}

resource "aws_route_table_association" "lambda" {
  for_each       = aws_subnet.lambda
  subnet_id      = each.value.id
  route_table_id = aws_route_table.lambda.id
}
