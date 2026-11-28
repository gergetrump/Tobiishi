# Tobiishi AWS architecture

**Status:** Proposed deployment for the current repository scaffold. The backend, worker, authentication, adapters and migrations are placeholders. Start with staging and promote a tested build to the demo environment if the sponsor permits both.

## Deployment diagram

```mermaid
flowchart LR
    Student["Student browser"]
    Client["External MCP client"]
    Login["Amazon Cognito user pool · if approved"]
    S3["Private Amazon S3 · original PDFs"]
    AI["Amazon Bedrock · EU inference profile"]
    Logs["Amazon CloudWatch Logs"]
    Admin["Deployer · Systems Manager"]
    Role["EC2 instance profile · scoped IAM role"]

    subgraph VPC["AWS VPC · eu-west-1"]
        subgraph Host["Small EC2 instance · one per environment"]
            Proxy["Nginx · HTTPS and React/Vite assets"]
            API["FastAPI / Uvicorn · HTTP API and read-only MCP"]
            Worker["Python worker · extraction and proposal generation"]
            Proxy --> API
        end
        DB["Private Amazon RDS PostgreSQL"]
        LocalAuth["FastAPI seeded-account sign-in · fallback"]
        API -.-> LocalAuth
        LocalAuth -.-> DB
        API -->|"Membership, jobs, review and published content"| DB
        Worker -->|"Claim jobs and write drafts"| DB
    end

    Student -->|"Sign in"| Login
    Student -->|"HTTPS"| Proxy
    Client -->|"HTTPS · supported user authentication"| Proxy
    API -->|"Fetch signing keys for local token verification"| Login
    API -->|"Store or authorize access to originals"| S3
    Worker -->|"Read PDFs"| S3
    Worker -->|"Extracted text and structured generation requests"| AI
    Role -.-> Host
    Admin -.-> Host
    Host -.-> Logs
```

The browser uses one HTTPS origin for the frontend and API. EC2 allows HTTPS from the intended audience. FastAPI listens on localhost. RDS stays private and accepts PostgreSQL connections from the app security group. Use the approved VPC and subnet layout. The host needs outbound access to its AWS services. Use Systems Manager for administration if the lab permits it. [AWS infrastructure access guidance](https://docs.aws.amazon.com/config/latest/developerguide/operational-best-practices-for-mas-trmg.html)

## Systems and ownership

| System | Purpose | First build |
| --- | --- | --- |
| VPC, subnets and security groups | Separate the web entry point from the database. RDS needs a DB subnet group across availability zones. | Reuse approved networking where available. Confirm HTTPS and outbound connectivity before deployment. |
| EC2, Nginx and systemd | Serve the Vite build and run the API and worker as separate services on one small CPU host per environment. | Deploy one staging host. Confirm the certificate and hostname before enabling external sign-in. |
| IAM and Systems Manager | Give the host access to the app's S3 bucket, approved Bedrock profile and optional logs. Provide a team admin path. | Confirm the sponsor can create or supply the required instance profile and grant Session Manager access. |
| Cognito user pool | Student authentication. FastAPI verifies the token and uses PostgreSQL for group membership and roles. | Confirm event permissions. Prove two users can sign in and are scoped to their groups. External MCP sign-in requires client compatibility testing. [Cognito token guidance](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-security-best-practices.html) |
| S3 | Store one immutable source object per upload, shared among authorized members. | Enable Block Public Access. Generate object keys server-side, check membership for every download and use short-lived URLs if returning signed downloads. |
| RDS PostgreSQL | Store users, memberships, material metadata, job state, draft proposals, published revisions, knowledge links and island levels. | Run migrations and add transactional job claims with retry limits. Use the same published queries for HTTP and MCP. |
| Bedrock | Produce draft source-backed knowledge items and proposed island or exercise levels from bounded extracted text or topic summaries. | Test the event-approved EU inference profile with synthetic input. Verify output structure and page references before publication. [AWS inference profile guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/security-reference-architecture-generative-ai/model-inference.html) |
| CloudWatch Logs | Collect API and worker status and failures. | Log document, job and revision IDs. If log delivery permissions are pending, start with service logs on EC2. |
| GitHub and infrastructure as code | Review code, define environment resources and deploy versioned builds. | Choose Terraform or CDK before creating stacks. Keep secrets and state files out of Git. |

## Basic account creation

An administrator provisions demo accounts. Public self-registration can wait. Create a group owner, a second member and a third account with no membership for the access test.

- **If Cognito is approved**, create test users in the user pool through the AWS console, or seed them using the admin API if the organizer grants access. FastAPI links each Cognito identity to an application user. Group membership and roles stay in PostgreSQL. Cognito users are distinct from the team's AWS IAM users.
- **If Cognito is unavailable**, seed accounts with a server-side management command. Store password hashes in PostgreSQL and have FastAPI authenticate users and issue expiring sessions over HTTPS. Supply seed passwords at setup time and keep them out of source and logs. Use the same application user IDs and group permission checks in either mode. Confirm external MCP sign-in separately before exposing it.

## Upload, review and publication

1. A user creates a group, adds or drafts topics, and invites members. The API verifies membership when handling material uploads and reads. It checks the uploader before accepting a deletion.
2. The API stores the source in S3 and records a material and processing job in PostgreSQL. The worker claims the job, extracts page-indexed text and calls Bedrock. Version jobs and verify that the source is still active before saving results.
3. Lecture, exercise and exam processing use the same worker with separate handlers. Lectures propose knowledge items and levels. Exercises propose practice levels and links to relevant knowledge. Exams may suggest gaps against a compact coverage summary. Confirm exam-gap presentation and progress features before implementing them.
4. The review API lets an authorized reviewer edit and approve the proposal. Publication commits the graph and island revision together. HTTP and read-only MCP expose only published records in the caller's group. MCP deployment is contingent on successful authenticated client testing.

## Build and verification order

- **AWS:** Check permissions, instance sizes and quota. Work in `eu-west-1` and prefix resources with `team15-`. Start with staging EC2, S3 and RDS. Confirm the identity provider and Bedrock with minimal tests. Follow the [event guidelines](../AWS_GUIDELINES.md).
- **Backend:** Run PostgreSQL migrations, verify membership and uploader-only deletion, then implement one upload and job flow. Keep draft generation separate from publication. Test cross-group access through both HTTP and MCP.
- **Frontend:** Build group, material status, review, and island views against fixtures. Integrate one lecture from upload through review to a published level.
- **Release:** If a second environment is approved, isolate its writable data and credentials. Promote the same tested build and keep the prior demo build available. If EC2 quota is limited, test locally and reserve the cloud host for the demo.

**Scope decisions still open:** IaC tool, network and HTTPS entry point, Cognito and MCP client support, Bedrock profile permissions, and whether to fund separate staging resources. Start with one PostgreSQL-backed worker. Add SQS when workload or operational needs justify a separate queue. Personal knowledge graphs are outside the current MVP.
