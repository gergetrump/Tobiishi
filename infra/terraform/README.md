# First infrastructure slice

Terraform is the proposed tool for this starter. This stack creates one staging EC2 instance and one private S3 bucket in the sponsor account and region. It reuses approved networking and an existing Session Manager instance profile. The EC2 host starts with no inbound access. This slice verifies host access and storage provisioning before adding app permissions, RDS, Bedrock calls and the chosen login system.

## Plan

1. [Install Terraform](https://developer.hashicorp.com/terraform/install). Sign in using the sponsor's CLI workflow.
2. Confirm the VPC, subnet and EC2 instance profile with the organizer. The deployer needs permission to read the public AMI parameter and pass the supplied role. The instance needs outbound HTTPS to Systems Manager. With the default private IP, use a subnet with NAT or the required endpoints.
3. Run from `infra/terraform/` in the Tobiishi checkout. Use your actual profile name if it differs.

```sh
export AWS_PROFILE=ai-campus
aws sts get-caller-identity --region eu-west-1
cp staging.tfvars.example staging.tfvars
# Edit staging.tfvars with approved values, using lowercase for the bucket name.
terraform init
terraform fmt -check
terraform validate
terraform plan -var-file=staging.tfvars -out=staging.tfplan
terraform show staging.tfplan
```

## Apply and verify

After reviewing the plan with the team, the designated deployer can apply it with `terraform apply staging.tfplan`. Confirm the instance is reachable in the AWS console via Session Manager. Confirm the bucket blocks public access with `aws s3api get-public-access-block --bucket "$(terraform output -raw uploads_bucket_name)" --region eu-west-1`.

Commit the code and provider lock file after initialization. For the first staging run, keep local Terraform state with one designated deployer in a secure location. Agree on a shared state backend before multiple people apply changes. Keep local state, plans, and variable files out of Git. If the sponsor cannot supply an instance profile or suitable subnet, resolve that first. See the [full architecture](../docs/AWS_ARCHITECTURE.md) for the next slices.
