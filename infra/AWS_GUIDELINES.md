# Hackathon AWS guidelines

## Sign in

- Console: [AWS team sign-in](https://216740421823.signin.aws.amazon.com/console)
- Account: `216740421823`
- IAM username: `team15.user1`
- Required region: `eu-west-1`

Use the organizer's credential channel for the password. Never commit passwords, access keys, session tokens, or other secrets to Git, including private repositories.

## Resource rules

- Build in `eu-west-1`. The team's services are enabled there.
- Prefix every resource you create with `team15-`. Pay particular attention to global resources and names, including IAM roles and policies, S3 bucket names, and CloudFront.
- Use only small or mid-size EC2, SageMaker, and RDS instances. GPUs are excluded.
- Use RDS MySQL, MariaDB, or PostgreSQL for databases.
- Use only event-enabled Bedrock models in EU regions. Use an `eu.` inference profile such as `eu.amazon.nova-lite-v1:0`.
- Stop or delete resources you no longer need.
- Access ends with the event, and the organizers clean up the accounts afterward. Keep your code in your own Git repository.
