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

variable "frontend_urls" {
  type        = list(string)
  description = "Exact frontend landing URLs. Use HTTPS for shared sites and localhost for development."
  default     = ["http://localhost:5173/"]
}

variable "testing_url" {
  type        = string
  description = "Exact HTTPS callback and logout URL for the testing site."
  default     = null
}

variable "domain_prefix" {
  type        = string
  description = "Available Cognito domain prefix beginning with team15-."
  default     = "team15-tobiishi-auth"

  validation {
    condition     = startswith(var.domain_prefix, "team15-")
    error_message = "The domain prefix must start with team15-."
  }
}

resource "aws_cognito_user_pool" "app" {
  name                     = "team15-tobiishi-users"
  user_pool_tier           = "LITE"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  username_configuration {
    case_sensitive = false
  }

  admin_create_user_config {
    allow_admin_create_user_only = false
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  password_policy {
    minimum_length    = 8
    require_lowercase = false
    require_uppercase = false
    require_numbers   = false
    require_symbols   = false
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name                                 = "team15-tobiishi-web"
  user_pool_id                         = aws_cognito_user_pool.app.id
  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = var.frontend_urls
  logout_urls                          = var.frontend_urls
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  access_token_validity                = 15
  id_token_validity                    = 15

  token_validity_units {
    access_token = "minutes"
    id_token     = "minutes"
  }
}

resource "aws_cognito_user_pool_client" "testing" {
  count                                = var.testing_url == null ? 0 : 1
  name                                 = "team15-tobiishi-testing-web"
  user_pool_id                         = aws_cognito_user_pool.app.id
  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = [var.testing_url]
  logout_urls                          = [var.testing_url]
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  access_token_validity                = 15
  id_token_validity                    = 15

  token_validity_units {
    access_token = "minutes"
    id_token     = "minutes"
  }
}

resource "aws_cognito_user_pool_domain" "web" {
  domain                = var.domain_prefix
  user_pool_id          = aws_cognito_user_pool.app.id
  managed_login_version = 1
}

resource "aws_cognito_user_group" "demo" {
  name         = "team15-tobiishi-demo-study"
  user_pool_id = aws_cognito_user_pool.app.id
  description  = "Optional manually assigned demo cohort"
}

locals {
  frontend_env = <<-ENV
    VITE_COGNITO_AUTHORITY=https://cognito-idp.eu-west-1.amazonaws.com/${aws_cognito_user_pool.app.id}
    VITE_COGNITO_CLIENT_ID=${aws_cognito_user_pool_client.web.id}
    VITE_COGNITO_DOMAIN=https://${aws_cognito_user_pool_domain.web.domain}.auth.eu-west-1.amazoncognito.com
  ENV
}

output "frontend_env" {
  value = local.frontend_env
}

output "testing_frontend_env" {
  value = var.testing_url == null ? null : replace(
    local.frontend_env,
    aws_cognito_user_pool_client.web.id,
    aws_cognito_user_pool_client.testing[0].id
  )
}
