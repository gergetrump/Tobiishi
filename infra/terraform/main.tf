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

variable "vpc_id" {
  type        = string
  description = "Organizer-approved VPC ID."
}

variable "subnet_id" {
  type        = string
  description = "Subnet in the selected VPC with outbound access to Systems Manager."
}

variable "instance_profile_name" {
  type        = string
  description = "Existing organizer-approved EC2 instance profile with Session Manager access."
}

variable "bucket_name" {
  type        = string
  description = "Globally unique staging bucket name beginning with team15-."

  validation {
    condition     = startswith(var.bucket_name, "team15-")
    error_message = "The bucket name must start with team15-."
  }
}

variable "associate_public_ip_address" {
  type        = bool
  description = "Enable only if the organizer permits public IPv4 and the subnet routes through an internet gateway."
  default     = false
}

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_security_group" "staging" {
  name        = "team15-tobiishi-staging"
  description = "Tobiishi staging with no inbound access"
  vpc_id      = var.vpc_id

  egress {
    description = "Outbound HTTPS for AWS services and package downloads"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "staging" {
  ami                         = nonsensitive(data.aws_ssm_parameter.al2023.value)
  instance_type               = "t3.micro"
  subnet_id                   = var.subnet_id
  vpc_security_group_ids      = [aws_security_group.staging.id]
  iam_instance_profile        = var.instance_profile_name
  associate_public_ip_address = var.associate_public_ip_address

  metadata_options {
    http_tokens = "required"
  }

  root_block_device {
    encrypted = true
  }

  tags = {
    Name = "team15-tobiishi-staging"
  }
}

resource "aws_s3_bucket" "uploads" {
  bucket = var.bucket_name
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

output "instance_id" {
  value = aws_instance.staging.id
}

output "uploads_bucket_name" {
  value = aws_s3_bucket.uploads.id
}
