# Backend runtime evaluation

28 November 2026. Runtime recommendation for the agreed knowledge graph feature.

## Recommendation

Keep the existing Lambda API for the MVP and implement PDF processing as durable, bounded asynchronous jobs. No agreed requirement currently makes a move to EC2 clearly better. The current HTTP request path does need a decision for long-running chat research.

The strongest alternative is a FastAPI container service plus a separate worker on ECS Fargate. Prefer that alternative if sustained live chat responses become a firm requirement or realistic PDF processing proves awkward to divide into bounded jobs. Fargate runs containers without requiring the team to manage EC2 hosts, so managed containers are also a serverless option. [AWS Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html)

This recommendation weighs the agreed workload and existing infrastructure. Representative processing, latency, and cost measurements are still needed before calling any runtime ideal.

## Existing implementation

At inspected `testing` commit `6eeb378`, FastAPI runs through Mangum on Lambda behind an API Gateway HTTP API. The API and pipeline functions have ten-second timeouts and 256 MB memory. Upload intake already creates durable queued records and supports polling, but the pipeline is a placeholder. Its trigger, database configuration, service permissions, and network access remain implementation work. [Backend infrastructure](https://github.com/gergetrump/Tobiishi/blob/6eeb378/infra/terraform/backend/main.tf), [Upload routes](https://github.com/gergetrump/Tobiishi/blob/6eeb378/backend/app/routes/materials.py)

These are repository definitions and recorded implementation, rather than an independent inspection of live AWS resources. RDS, S3, and Cognito can remain in place under every option below.

## Alternatives

| Option | Benefit for this app | Tradeoff | Assessment |
|---|---|---|---|
| Lambda API and asynchronous Lambda jobs | Reuses the current deployment and handles intermittent requests and bounded document batches | Requires explicit job dispatch, retry state, and a suitable chat transport | Best incremental MVP choice |
| Lambda API plus container chat or worker | Moves only the workload needing a different runtime | Introduces two compute and deployment models, plus routing between them | Useful when a specific workload demonstrates the need |
| FastAPI service and worker on ECS Fargate | Standard ASGI development, streaming, and longer-running processing | Adds container deployment, load balancing, health checks, and running-capacity cost | Strongest competing architecture |
| EC2 host for API and worker | Full machine control and a familiar long-running process model | Team operates the OS, processes, capacity, recovery, and deployments | No current requirement justifies the additional operations |

The Fargate design is attractive for a new application whose central requirement is continuously streaming chat. For this existing MVP, its migration and deployment work must earn a benefit over the Lambda implementation.

## Chat is the main decision

API Gateway HTTP APIs have a fixed maximum integration timeout of 30 seconds. Research across graph items, source passages, and the web may take longer. Lambda itself now supports invocations up to 30 minutes, but a longer function timeout does not extend its caller's deadline. [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html), [Lambda timeout](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html)

There are three viable approaches:

1. Accept the question, return a job ID, show progress, and fetch the completed answer.
2. Change to an appropriate streaming integration. API Gateway REST APIs support response streaming for up to 15 minutes; the existing HTTP API and Mangum setup does not provide that path automatically.
3. Serve chat through a container service with appropriate request and idle-timeout settings.

A chatbox is agreed, but token streaming is not required. Asynchronous chat is therefore a feasible MVP proposal, not an accepted product decision. The team should choose the experience rather than assume it solely to preserve Lambda. [API Gateway streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html)

Moving to containers also needs authentication work. The current application reads claims already verified by API Gateway. A replacement ingress or the application must perform the equivalent Cognito token verification; running the same code under Uvicorn alone is insufficient. [Current authentication boundary](https://github.com/gergetrump/Tobiishi/blob/6eeb378/backend/app/auth.py)

Containers still have ingress constraints. An ALB's default idle timeout is 60 seconds and can be configured up to 4,000 seconds. App Runner has a 120-second total request timeout, so moving there would not automatically solve long research requests. [ALB attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html), [App Runner limits](https://docs.aws.amazon.com/apprunner/latest/dg/develop.html)

## PDF processing and reliability

PDF ingestion needs asynchronous processing under every option. Persist job status and progress, retry failed units, and prevent retries from creating duplicate proposals. A container alone does not supply those guarantees.

Start with representative page batches. Measure execution time, memory, temporary storage, and dependency packaging before choosing the worker's settings. A complete document workflow can span several Lambda invocations. Prefer a container worker if useful work units consistently exceed Lambda limits, native processing dependencies become difficult to package, or sustained processing makes containers simpler and more economical. [Lambda limits](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)

Keep durable dispatch and PostgreSQL job state. Requesting work and returning an HTTP response must not rely on background code continuing in the API invocation.

## Networking and database access

Private workers need access to both RDS and model/search services. Bedrock and AgentCore Web Search support private endpoints, so NAT is not inherently necessary just to call those AWS APIs. Fetching arbitrary public websites needs an appropriate outbound route. These networking requirements also apply to containers. [Bedrock PrivateLink](https://docs.aws.amazon.com/bedrock/latest/userguide/vpc-interface-endpoints.html), [Search PrivateLink](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/web-search-api-privatelink.html)

Bound Lambda concurrency to protect the small RDS instance. Direct connections can fit a simple workload; RDS Proxy is an option when connection churn warrants it. Container services also need bounded connection pools. [Lambda and RDS](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html)

Optional MCP can initially expose authenticated, stateless, bounded retrieval operations. Validate any selected client's need for persistent sessions or streaming separately.

## Proposed MVP topology

```text
Frontend → existing HTTP API → FastAPI Lambda → RDS
         → authorized direct S3 uploads

Durable dispatch → bounded PDF-processing Lambda → S3, RDS, Bedrock

If asynchronous chat is accepted:
Question → research job → bounded execution → progress and result retrieval

Optional MCP → authenticated retrieval endpoints → published graph and sources
```

If asynchronous chat is unacceptable and live responses are essential, compare the supported Lambda streaming path against a FastAPI service and worker on Fargate before implementing chat. Avoid adding a second runtime merely to work around an unmeasured concern.

## Cost and evidence for the decision

Event Lambda bills allocated memory and execution duration, including waiting for model calls. Fargate bills provisioned task resources while tasks run; concurrent requests can share that capacity. RDS, storage, networking, and model costs remain under either approach. Neither option is universally cheaper. [Lambda pricing](https://aws.amazon.com/lambda/pricing/), [Fargate pricing](https://aws.amazon.com/fargate/pricing/)

Before committing the worker runtime, measure representative scanned-document batches, end-to-end research latency, recovery after interrupted processing without duplicate proposals, and database pressure and cost under plausible pilot concurrency. These results can justify a focused migration.

Lambda Web Functions are a candidate for later review: native HTTP streaming is promising, but Python support is currently public preview and uses Python 3.15 rather than this application's Python 3.12. Authentication and networking would also change. They should not be the default for this implementation without compatibility validation. [AWS Python runtime announcement](https://aws.amazon.com/about-aws/whats-new/2026/11/aws-lambda-python-315/)
