"""Small, real AWS adapters. No model is allowed to execute application tools."""
import json
import math
import os
import time
from dataclasses import dataclass, field
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from pydantic import ValidationError


class LimitReached(Exception):
    pass


class StructuredOutputError(ValueError):
    """The model answered, but not with a usable result. `reason` is a content-free code for logs."""

    def __init__(self, reason, message):
        super().__init__(message)
        self.reason = reason


@dataclass
class Budget:
    seconds: float = 20
    calls: int = 8
    tokens: int = 12000
    started: float = field(default_factory=time.monotonic)
    used_calls: int = 0
    used_tokens: int = 0

    def remaining(self):
        return self.seconds - (time.monotonic() - self.started)

    def reserve(self, tokens=0):
        if self.remaining() < 1.5 or self.used_calls >= self.calls or self.used_tokens + tokens > self.tokens:
            raise LimitReached('Research budget reached; the remaining evidence was not assessed.')
        self.used_calls += 1
        self.used_tokens += tokens
        return max(1, min(90, int(self.remaining() - 0.5)))


@lru_cache(maxsize=32)
def client(service, timeout):
    # No hidden SDK retries outside the worker's durable retry policy/time budget.
    return boto3.client(service, config=Config(connect_timeout=min(5, timeout), read_timeout=timeout,
                                               retries={'total_max_attempts': 1}))


def structured(schema, instructions, payload, *, image=None, budget=None, max_tokens=3000, model_error_retries=0):
    budget = budget or Budget(seconds=100, calls=1, tokens=150000)
    encoded = json.dumps(payload, ensure_ascii=False, default=str)
    input_bound = len(encoded.encode()) + len(instructions.encode()) + len(json.dumps(schema.model_json_schema()).encode())
    input_bound += 6000 if image else 0
    blocks = [{'text': encoded}]
    if image:
        blocks.append({'image': {'format': 'png', 'source': {'bytes': image}}})
    original = schema.model_json_schema()
    definitions = original.get('$defs', {})
    def inline(value):
        if isinstance(value, list):
            return [inline(v) for v in value]
        if isinstance(value, dict):
            if '$ref' in value:
                return inline(definitions[value['$ref'].rsplit('/', 1)[-1]])
            return {k: inline(v) for k, v in value.items() if k not in ('$defs', 'title')}
        return value
    resolved = inline(original)
    tool_schema = {key: resolved[key] for key in ('type', 'properties', 'required') if key in resolved}
    request = dict(
        modelId=os.environ['BEDROCK_MODEL_ID'],
        system=[{'text': instructions}],
        messages=[{'role': 'user', 'content': blocks}],
        toolConfig={'tools': [{'toolSpec': {'name': 'submit', 'description': 'Submit the structured result.',
                                           'inputSchema': {'json': tool_schema}}}],
                    'toolChoice': {'tool': {'name': 'submit'}}},
    )
    attempt = 0
    while True:
        timeout = budget.reserve(input_bound + max_tokens)
        # A retry after an invalid model output uses a little randomness so it does not repeat the same output.
        request['inferenceConfig'] = {'temperature': 0.3 if attempt else 0, 'maxTokens': max_tokens}
        try:
            response = client('bedrock-runtime', timeout).converse(**request)
        except ClientError as exc:
            # The model occasionally returns output Bedrock rejects (ModelErrorException); try again within the budget.
            if exc.response.get('Error', {}).get('Code') != 'ModelErrorException' or attempt >= model_error_retries:
                raise
            attempt += 1
            continue
        usage = response.get('usage', {})
        if 'inputTokens' in usage and 'outputTokens' in usage:
            actual = usage['inputTokens'] + usage['outputTokens']
            budget.used_tokens += actual - (input_bound + max_tokens)
        try:
            return _parse(schema, response)
        except StructuredOutputError:
            if attempt >= model_error_retries:
                raise
            attempt += 1


def _parse(schema, response):
    if response.get('stopReason') == 'max_tokens':
        raise StructuredOutputError('truncated', 'Model output was truncated; page or answer requires retry/review.')
    outputs = [block['toolUse'] for block in response['output']['message']['content'] if 'toolUse' in block]
    if len(outputs) != 1 or outputs[0]['name'] != 'submit':
        raise StructuredOutputError('no_tool', 'Model did not return exactly the required structured result.')
    try:
        return schema.model_validate(outputs[0]['input'])
    except ValidationError as exc:
        raise StructuredOutputError('schema', 'Model result did not match the schema.') from exc


def embed(text, budget=None):
    budget = budget or Budget(seconds=30, calls=1, tokens=60000)
    text = text.strip()
    if not text:
        raise ValueError('Embedding text must be nonempty.')
    # Bound individual passages/item inputs below Titan's 8192 token limit.
    text = text[:6000]
    timeout = budget.reserve(len(text.encode()))
    response = client('bedrock-runtime', timeout).invoke_model(
        modelId=os.environ['EMBEDDING_MODEL_ID'], contentType='application/json', accept='application/json',
        body=json.dumps({'inputText': text, 'dimensions': 1024, 'normalize': True}),
    )
    vector = json.loads(response['body'].read())['embedding']
    if len(vector) != 1024 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in vector):
        raise ValueError('Embedding model must return 1024 finite values.')
    if not any(vector):
        raise ValueError('Embedding model returned a zero vector.')
    return vector


def web_search(query, budget):
    timeout = budget.reserve()
    response = client('bedrock-agentcore', timeout).invoke_web_search(
        webSearchId=os.getenv('WEB_SEARCH_ID', 'web-search.v1'), searchQuery=query.strip()[:200], maxResults=5,
    )
    from urllib.parse import urlsplit
    results = []
    for row in response.get('results', []):
        url = row.get('url', '')
        parsed = urlsplit(url)
        if parsed.scheme in ('http', 'https') and parsed.hostname and row.get('text'):
            results.append({'url': url, 'title': row.get('title', url)[:240], 'text': row['text'][:4000],
                            'origin': 'external'})
    return results
