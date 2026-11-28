import json
import os
from io import BytesIO
from unittest import TestCase
from unittest.mock import Mock,patch
from uuid import uuid4

from pydantic import ValidationError
from app.bedrock import Budget,LimitReached,embed,structured,web_search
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

    def test_generated_item_title_stays_in_tool_schema_and_invalid_output_is_retried(self):
        aws=Mock()
        def response(value):
            return {'stopReason':'tool_use','output':{'message':{'content':[{'toolUse':{
                'name':'submit','input':value}}]}}}
        aws.converse.side_effect=[
            response({'transcription':'','classification':'administrative','items':[], 'links':[]}),
            response({'transcription':'','classification':'administrative','items':[], 'links':[], 'notices':[]}),
        ]
        with patch.dict(os.environ,{'BEDROCK_MODEL_ID':'test'}),patch('app.bedrock.client',return_value=aws):
            result=structured(GeneratedPage,'Classify page',{},budget=Budget(calls=2,tokens=30000),max_tokens=500)
        self.assertEqual(result.classification,'administrative')
        self.assertEqual(aws.converse.call_count,2)
        schema=aws.converse.call_args.kwargs['toolConfig']['tools'][0]['toolSpec']['inputSchema']['json']
        self.assertIn('title',schema['properties']['items']['items']['properties'])
        self.assertIn('invalid',aws.converse.call_args.kwargs['messages'][0]['content'][-1]['text'])

    def test_generated_item_accepts_only_explicit_absent_target_placeholders(self):
        source=uuid4()
        item={'temp_id':'a','kind':'definition','title':'A','content':'A is a method.',
              'citations':[{'source_id':str(source),'quote':'A is a method.'}]}
        for placeholder in ('', 'none', 'null', 'n/a'):
            generated=GeneratedPage.model_validate({
                'transcription':'A is a method.','classification':'substantive',
                'items':[{**item,'target_id':placeholder,'solution':placeholder}],
                'links':[],'notices':[]}).items[0]
            self.assertIsNone(generated.target_id)
            self.assertIsNone(generated.solution)
        with self.assertRaises(ValidationError):
            GeneratedPage.model_validate({'transcription':'A is a method.','classification':'substantive',
                'items':[{**item,'target_id':'invented'}],'links':[],'notices':[]})

    def test_administrative_page_excludes_conflicting_model_items_with_notice(self):
        page=GeneratedPage.model_validate({'transcription':'Course requirements',
            'classification':'administrative','items':[{'unexpected':'untrusted'}],
            'links':[],'notices':[]})
        self.assertEqual(page.items,[])
        self.assertIn('review its classification',page.notices[0])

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

    def test_page_generation_uses_larger_output_only_after_truncation(self):
        material,source=uuid4(),uuid4()
        generated=GeneratedPage(transcription='',classification='administrative',items=[],links=[],notices=[])
        with patch('app.services.generation.structured',side_effect=[
            ValueError('Model output was truncated; page or answer requires retry/review.'),generated]) as call:
            _,proposal=generate_page(material,1,source,'Course logistics',b'image',[],Budget())
        self.assertEqual([entry.kwargs['max_tokens'] for entry in call.call_args_list],[2000,4000])
        self.assertEqual(proposal.items,[])

    def test_draft_reference_id_cannot_be_overwritten_by_model_temp_id(self):
        material,source,reference=uuid4(),uuid4(),uuid4()
        evidence=[{'source_id':str(source),'quote':'A supports B.'}]
        generated=GeneratedPage.model_validate({'transcription':'A supports B.','classification':'substantive',
            'items':[{'temp_id':str(reference),'target_id':str(reference),'kind':'claim','title':'A','content':'A supports B.',
                      'citations':evidence},
                     {'temp_id':'new','kind':'claim','title':'B','content':'B follows A.',
                      'citations':evidence}],
            'links':[{'source':str(reference),'target':'new','type':'related_to','inferred':True,
                      'rationale':'Shared support','citations':evidence}], 'notices':[]})
        refs=[{'id':reference,'kind':'claim','title':'Existing A','content':'Existing A.'}]
        with patch('app.services.generation.structured',return_value=generated):
            _,proposal=generate_page(material,4,source,'A supports B.',b'image',[],Budget(),draft_references=refs)
        self.assertNotEqual(proposal.items[0].id,reference)
        self.assertEqual(proposal.links[0].source_id,reference)
        self.assertEqual(proposal.links[0].target_id,proposal.items[1].id)
        self.assertIn('reused an existing item ID',' '.join(proposal.notices))
        self.assertIsNone(proposal.items[0].target_id)
        self.assertIn('merge into an earlier draft',' '.join(proposal.notices))

    def test_no_uncited_or_unsourced_official_solutions(self):
        item={'id':str(uuid4()),'kind':'exercise','title':'Task','content':'Calculate','solution':'42',
              'citations':[{'source_id':str(uuid4()),'quote':'Calculate'}]}
        with self.assertRaises(ValidationError):ItemProposal.model_validate(item)
        with self.assertRaises(ValidationError):
            GeneratedPage.model_validate({'transcription':'','classification':'unreadable','items':[],'links':[],'notices':[]})
