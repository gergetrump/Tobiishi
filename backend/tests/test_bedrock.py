import json
import os
from io import BytesIO
from unittest import TestCase
from unittest.mock import Mock,patch
from uuid import uuid4

from botocore.exceptions import ClientError
from pydantic import ValidationError
from app.bedrock import Budget,LimitReached,StructuredOutputError,embed,structured,web_search
from app.schemas import GeneratedPage,ItemProposal,Plan
from app.services.generation import generate_page


class BedrockTests(TestCase):
    def test_structured_converse_forces_schema_and_releases_unused_tokens(self):
        aws=Mock()
        aws.converse.return_value={'stopReason':'tool_use','output':{'message':{'content':[{'toolUse':{
            'name':'submit','input':{'sufficient':False,'follow_ids':[],'missing':['Definition']}}}]}},
            'usage':{'inputTokens':40,'outputTokens':20}}
        budget=Budget(tokens=20000)
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            result=structured(Plan,'Assess evidence',{},image=b'pngbytes',budget=budget,max_tokens=500)
        self.assertFalse(result.sufficient)
        self.assertEqual(budget.used_tokens,60)
        request=aws.converse.call_args.kwargs
        self.assertEqual(request['messages'][0]['content'][1]['image']['source']['bytes'],b'pngbytes')
        schema=request['toolConfig']['tools'][0]['toolSpec']['inputSchema']['json']
        self.assertFalse('$defs' in json.dumps(schema))
        self.assertEqual(set(schema),{'type','properties','required'})
        self.assertEqual(request['toolConfig']['toolChoice'],{'tool':{'name':'submit'}})

    def test_model_error_is_retried_once_with_randomness_within_budget(self):
        error=ClientError({'Error':{'Code':'ModelErrorException','Message':'x'}},'Converse')
        good={'stopReason':'tool_use','output':{'message':{'content':[{'toolUse':{
            'name':'submit','input':{'sufficient':True,'follow_ids':[],'missing':[]}}}]}}}
        aws=Mock()
        aws.converse.side_effect=[error,good]
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            self.assertTrue(structured(Plan,'x',{},budget=Budget(calls=2),model_error_retries=1).sufficient)
        self.assertEqual([c.kwargs['inferenceConfig']['temperature'] for c in aws.converse.call_args_list],[0,0.3])
        # Without a retry allowance, or after the allowance is spent, the error still surfaces.
        aws.converse.side_effect=[error,error]
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            with self.assertRaises(ClientError):
                structured(Plan,'x',{},budget=Budget(calls=2),model_error_retries=1)
        aws.converse.reset_mock(); aws.converse.side_effect=[error,good]
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            with self.assertRaises(ClientError):
                structured(Plan,'x',{},budget=Budget(calls=2))
        self.assertEqual(aws.converse.call_count,1)

    def test_invalid_output_is_retried_once_and_reported_with_a_reason_code(self):
        def reply(stop='tool_use',tool=None):
            content=[] if tool is None else [{'toolUse':{'name':'submit','input':tool}}]
            return {'stopReason':stop,'output':{'message':{'content':content}}}
        good=reply(tool={'sufficient':True,'follow_ids':[],'missing':[]})
        bad={'truncated':reply('max_tokens',{'sufficient':True}),'no_tool':reply(),
             'schema':reply(tool={'sufficient':'not a bool-ish thing','follow_ids':5,'missing':[]})}
        for reason,first in bad.items():
            aws=Mock(); aws.converse.side_effect=[first,good]
            with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
                self.assertTrue(structured(Plan,'x',{},budget=Budget(calls=2),model_error_retries=1).sufficient,reason)
            self.assertEqual([c.kwargs['inferenceConfig']['temperature'] for c in aws.converse.call_args_list],[0,0.3])
            aws=Mock(); aws.converse.side_effect=[first,first]
            with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
                with self.assertRaises(StructuredOutputError) as caught:
                    structured(Plan,'x',{},budget=Budget(calls=2),model_error_retries=1)
            self.assertEqual(caught.exception.reason,reason)
            self.assertIsInstance(caught.exception,ValueError)
            aws=Mock(); aws.converse.side_effect=[first,good]
            with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
                with self.assertRaises(StructuredOutputError):
                    structured(Plan,'x',{},budget=Budget(calls=2))
            self.assertEqual(aws.converse.call_count,1)

    def test_insight_answer_is_trimmed_to_the_stored_limits_instead_of_failing(self):
        from app.routes.lesson_insights import _ModelAnswer,_fit
        fitted=_fit(_ModelAnswer(heading='h'*300,paragraphs=[f'step {i}' for i in range(9)],corrected_question='q'*500))
        self.assertEqual((len(fitted.heading),len(fitted.corrected_question),len(fitted.paragraphs)),(160,400,6))
        self.assertEqual(fitted.paragraphs[:5],[f'step {i}' for i in range(5)])
        self.assertEqual(fitted.paragraphs[5],'step 5\n\nstep 6\n\nstep 7\n\nstep 8')
        self.assertEqual(_fit(_ModelAnswer(heading='H',paragraphs=['  '])).paragraphs,['H'])

    def test_other_client_errors_are_not_retried(self):
        aws=Mock()
        aws.converse.side_effect=ClientError({'Error':{'Code':'ThrottlingException','Message':'x'}},'Converse')
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            with self.assertRaises(ClientError):
                structured(Plan,'x',{},budget=Budget(calls=2),model_error_retries=1)
        self.assertEqual(aws.converse.call_count,1)

    def test_embed_is_real_titan_contract_and_rejects_invalid_vectors(self):
        aws=Mock()
        aws.invoke_model.return_value={'body':BytesIO(json.dumps({'embedding':[1.0]+[0.0]*1023}).encode())}
        with patch.dict(os.environ,{'EMBEDDING_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            self.assertEqual(len(embed('Probability')),1024)
        self.assertEqual(json.loads(aws.invoke_model.call_args.kwargs['body']),
                         {'inputText':'Probability','dimensions':1024,'normalize':True})
        aws.invoke_model.return_value={'body':BytesIO(b'{"embedding":[1]}')}
        with patch.dict(os.environ,{'EMBEDDING_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            with self.assertRaises(ValueError):embed('Probability')

    def test_web_search_uses_agentcore_and_ignores_unsafe_or_missing_urls(self):
        aws=Mock()
        aws.invoke_web_search.return_value={'results':[{'url':'https://example.org/method','text':'Method evidence'},
            {'url':'javascript:alert(1)','text':'Unsafe'}, {'text':'No URL'}]}
        with patch('app.bedrock.client',return_value=aws):
            rows=web_search('x'*300,Budget())
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['origin'],'external')
        self.assertEqual(len(aws.invoke_web_search.call_args.kwargs['searchQuery']),200)
        self.assertEqual(aws.invoke_web_search.call_args.kwargs['webSearchId'],'web-search.v1')

    def test_budget_stops_calls_tokens_and_time(self):
        for budget,tokens in [(Budget(calls=0),0),(Budget(tokens=1),2),(Budget(seconds=0),0)]:
            with self.assertRaises(LimitReached):budget.reserve(tokens)

    def test_generation_rejects_invented_source_and_maps_temporary_ids(self):
        material,source=uuid4(),uuid4()
        item={'temp_id':'a','kind':'definition','title':'A','content':'A supports B.',
              'citations':[{'source_id':str(source),'quote':'A supports B.'}]}
        generated=GeneratedPage(transcription='A supports B.',classification='substantive',items=[item],links=[],notices=[])
        with patch('app.services.generation.structured',return_value=generated):
            _,first=generate_page(material,1,source,'A supports B.',b'image',[],Budget())
            _,second=generate_page(material,1,source,'A supports B.',b'image',[],Budget())
        self.assertEqual(first.items[0].id,second.items[0].id)
        generated.items[0].citations[0].source_id=uuid4()
        with patch('app.services.generation.structured',return_value=generated):
            with self.assertRaisesRegex(ValueError,'provided uploaded page'):
                generate_page(material,1,source,'A supports B.',b'image',[],Budget())

    def test_no_uncited_or_unsourced_official_solutions(self):
        item={'id':str(uuid4()),'kind':'exercise','title':'Task','content':'Calculate','solution':'42',
              'citations':[{'source_id':str(uuid4()),'quote':'Calculate'}]}
        with self.assertRaises(ValidationError):ItemProposal.model_validate(item)
        with self.assertRaises(ValidationError):
            GeneratedPage.model_validate({'transcription':'','classification':'unreadable','items':[],'links':[],'notices':[]})
